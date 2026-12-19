import { clipboard, safeStorage, shell } from "electron";
import { z } from "zod";
import { credential, Subscription } from "../../packages/agent/index.ts";
import { Project, sample } from "../../packages/core/project.ts";
import { type Store, uid } from "../../packages/core/store.ts";
import { config, Feishu } from "../../packages/feishu/adapter.ts";
import { Inbox, Pairing } from "../../packages/feishu/inbox.ts";
import { en, zh } from "../../packages/i18n/index.ts";
import {
  codeOf,
  type Fault,
  Problem,
  type Response,
  request,
  response,
  type Scope,
  type Snapshot,
  scope,
  transition,
} from "../../packages/protocol/index.ts";
import { localLogin } from "./local-login.ts";

function secure() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text")
  )
    throw new Problem("secure");
}
class Vault {
  constructor(private db: Store) {}
  read<T>(key: string, format: z.ZodType<T>) {
    const data = this.db.get(key, z.string());
    if (!data) return;
    secure();
    try {
      return format.parse(JSON.parse(safeStorage.decryptString(Buffer.from(data, "base64"))));
    } catch {
      throw new Problem("secure");
    }
  }
  save(key: string, value: unknown) {
    if (value === undefined) {
      this.db.put(key, undefined);
      return;
    }
    secure();
    this.db.put(key, safeStorage.encryptString(JSON.stringify(value)).toString("base64"));
  }
}

export class Controller {
  private scope: Scope;
  private vault: Vault;
  private bot: Subscription;
  private link?: Feishu;
  private pair = new Pairing();
  private connection: Snapshot["connection"] = "offline";
  private appId?: string;
  private notice?: Fault;
  private model: string;
  private limit: number;
  private pending = Promise.resolve();
  private closed = false;
  private page = 1;
  constructor(
    private db: Store,
    private language: "zh" | "en",
    private version: string,
    private update: () => void,
  ) {
    this.vault = new Vault(db);
    this.scope = db.get("scope", scope) ?? sample(language === "en");
    this.appId = db.get("appId", z.string());
    this.bot = new Subscription(
      () => {
        if (!this.db.get("localLogin", z.boolean())) return this.vault.read("oauth", credential);
        const current = localLogin();
        if (current.accountId !== this.db.get("localAccount", z.string())) throw new Problem("login");
        return current;
      },
      (v) => {
        this.vault.save("oauth", v);
        this.db.put("localLogin", false);
        this.db.put("localAccount", undefined);
      },
      (url) => shell.openExternal(url),
    );
    const model = db.get("model", z.string());
    this.model = model && this.bot.models.includes(model) ? model : (this.bot.models.at(-1) ?? "");
    this.limit = db.get("limit", z.number().int().min(1).max(50)) ?? 10;
    if (this.demo) this.project.seed(language === "en");
  }
  private get demo() {
    return this.scope.key === "example";
  }
  private get project() {
    return new Project(this.db, this.scope, this.link);
  }
  private persist() {
    if (!this.demo) this.db.put("scope", this.scope);
  }
  private enqueue<T>(job: () => Promise<T>) {
    const next = this.pending.then(() => {
      if (this.closed) throw new Problem("busy");
      return job();
    });
    this.pending = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  start() {
    if (this.demo) return;
    this.connection = "connecting";
    void this.enqueue(async () => {
      const data = this.vault.read("feishu", config);
      if (!data) throw new Problem("secure");
      const link = new Feishu(data, this.scope);
      await link.identify();
      this.listen(link);
    }).catch((err) => {
      this.connection = "failed";
      this.notice = codeOf(err);
      this.update();
    });
  }
  private listen(link: Feishu) {
    if (this.closed) {
      link.close();
      return;
    }
    this.link?.close();
    this.link = link;
    this.connection = "connecting";
    this.pair = new Pairing();
    if (!this.scope.owner) this.pair.create();
    const inbox = new Inbox(
      this.db,
      this.scope,
      link,
      this.pair,
      (lines) => this.bot.analyze(this.model, lines, () => this.db.reserve(this.limit)),
      () => {
        this.persist();
        this.update();
      },
    );
    link.start(
      (event) => {
        void this.enqueue(async () => {
          if (link !== this.link) return;
          await inbox.receive(event);
          this.persist();
          this.update();
        }).catch((error) => {
          this.notice = codeOf(error);
          this.update();
        });
      },
      (status) => {
        if (this.link === link) {
          this.connection = status;
          this.update();
        }
      },
    );
  }
  private view(): Snapshot {
    let account: string | undefined;
    try {
      account = this.bot.account;
    } catch (error) {
      this.notice = codeOf(error);
    }
    const size = this.page * 60;
    const all = this.db.list(this.scope.key, size + 1);
    return {
      demo: this.demo,
      project: this.scope,
      entries: all.slice(0, size),
      more: all.length > size,
      localLogin: this.db.get("localLogin", z.boolean()),
      appId: this.appId,
      pin: this.pair.current,
      connection: this.connection,
      account,
      models: this.bot.models,
      model: this.model,
      limit: this.limit,
      used: this.db.usage(),
      notice: this.notice,
      version: this.version,
      language: this.language,
    };
  }
  async run(raw: unknown, site = false): Promise<Response> {
    try {
      const req = request.parse(raw);
      if (req.op === "read") {
        this.page = req.page;
        return response.parse({ ok: true, value: this.view() });
      }
      return await this.enqueue(async () => {
        this.notice = undefined;
        const s = this.scope;
        switch (req.op) {
          case "save": {
            if (!s.group || req.group !== s.group || req.proposal.type === "remind")
              throw new Problem("stale");
            const p = req.proposal;
            const old = "previous" in p && p.previous ? this.db.lookup(s.key, p.previous) : undefined;
            // A private decision stays private through replacements and expiry.
            const shared = old?.shared ?? p.type === "decision";
            await this.project.commit(
              p,
              req.notify,
              site ? "Bolter Site" : (this.language === "zh" ? zh : en).desktop,
              shared,
            );
            break;
          }
          case "act": {
            const row = this.db.lookup(s.key, req.button.id);
            if (row?.type !== "task" || !s.owner) throw new Problem("missing");
            const simulated =
              this.demo &&
              transition.safeParse(req.button.action).success &&
              req.button.action !== "accept";
            await this.project.act(
              req.button,
              simulated ? row.assignee.id : s.owner,
              undefined,
              req.reason,
            );
            break;
          }
          case "connect": {
            if (!this.demo) throw new Problem("denied");
            secure();
            const secret = (await clipboard.readText()).trim();
            if (!/^[a-zA-Z0-9_-]{8,256}$/.test(secret)) throw new Problem("clipboard");
            const data = config.parse({ appId: req.appId, secret });
            const next: Scope = { key: uid(), members: [] };
            const link = new Feishu(data, next);
            this.db.audit("connect");
            try {
              await link.identify();
              this.db.transaction(() => {
                this.vault.save("feishu", data);
                this.db.put("appId", data.appId);
                this.db.put("scope", next);
              });
            } catch (error) {
              link.close();
              throw error;
            }
            this.scope = next;
            this.appId = data.appId;
            this.listen(link);
            break;
          }
          case "unlink": {
            this.link?.close();
            this.link = undefined;
            this.db.transaction(() => {
              this.db.audit("disconnect");
              this.vault.save("feishu", undefined);
              this.db.put("scope", undefined);
              this.db.put("appId", undefined);
            });
            this.pair = new Pairing();
            this.connection = "offline";
            this.appId = undefined;
            this.scope = sample(this.language === "en");
            this.project.seed(this.language === "en");
            break;
          }
          case "sync": {
            if (this.connection === "failed" && !this.demo) {
              const data = this.vault.read("feishu", config);
              if (!data) throw new Problem("secure");
              const link = new Feishu(data, s);
              await link.identify();
              this.listen(link);
            } else await this.project.refresh();
            break;
          }
          case "pair":
            if (s.owner || this.demo) throw new Problem("denied");
            this.pair.create();
            break;
          case "localLogin": {
            const current = localLogin();
            this.db.transaction(() => {
              this.vault.save("oauth", undefined);
              this.db.put("localLogin", true);
              this.db.put("localAccount", current.accountId);
              this.db.audit("local-login");
            });
            break;
          }
          case "analyze": {
            const analysis = await this.bot.analyze(
              this.model,
              req.text.match(/[\s\S]{1,500}/g) ?? [],
              () => this.db.reserve(this.limit),
            );
            return response.parse({ ok: true, value: { ...this.view(), analysis } });
          }
          case "login":
            secure();
            this.db.audit("login");
            await this.bot.login();
            break;
          case "logout":
            this.bot.logout();
            this.db.audit("logout");
            break;
          case "model": {
            if (!this.bot.models.includes(req.name)) throw new Problem("invalid");
            this.db.transaction(() => {
              this.db.put("model", req.name);
              this.db.put("limit", req.limit);
            });
            this.model = req.name;
            this.limit = req.limit;
          }
        }
        this.persist();
        return response.parse({ ok: true, value: this.view() });
      });
    } catch (err) {
      const code = codeOf(err);
      console.warn(JSON.stringify({ module: "bolter", code }));
      return { ok: false, code };
    }
  }
  close() {
    this.closed = true;
    this.link?.close();
    this.db.close();
  }
}
