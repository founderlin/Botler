import { clipboard, safeStorage, shell } from "electron";
import { z } from "zod";
import { credential, Subscription } from "../../packages/agent/index.ts";
import { Project, sample } from "../../packages/core/project.ts";
import { type Store, uid } from "../../packages/core/store.ts";
import { config, Feishu } from "../../packages/feishu/adapter.ts";
import { Feedback } from "../../packages/feishu/feedback.ts";
import { Inbox, Pairing } from "../../packages/feishu/inbox.ts";
import { bindingCommand, permissionJson } from "../../packages/feishu/setup.ts";
import { en, zh } from "../../packages/i18n/index.ts";
import {
  codeOf,
  type Fault,
  Problem,
  projectLabels,
  projects,
  type Response,
  request,
  response,
  type Scope,
  type Snapshot,
  scope,
  transition,
} from "../../packages/protocol/index.ts";
import { DesktopFiles } from "./files.ts";
import { localLogin } from "./local-login.ts";

function secure() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text")
  )
    throw new Problem("secure");
}
class Vault {
  constructor(
    private db: Store,
    private profile?: string,
  ) {}
  get access(): Snapshot["keychain"] {
    if (!this.profile) return undefined;
    if (this.db.get("keychainProfile", z.string()) === this.profile) return "automatic";
    if (this.db.get("feishu", z.string()) || this.db.get("oauth", z.string())) return "pending";
    return "unused";
  }
  read<T>(key: string, format: z.ZodType<T>, fromSettings = false) {
    const data = this.db.get(key, z.string());
    if (!data) return;
    if (!fromSettings && this.access === "pending") throw new Problem("secure");
    try {
      secure();
      const value = format.parse(JSON.parse(safeStorage.decryptString(Buffer.from(data, "base64"))));
      if (this.profile && fromSettings) this.db.put("keychainProfile", this.profile);
      return value;
    } catch {
      // A denied keychain request must not be retried by polling or on relaunch.
      if (this.profile) this.db.put("keychainProfile", undefined);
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
    if (this.profile) this.db.put("keychainProfile", this.profile);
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
  private checkedAt?: number;
  private notice?: Fault;
  private model: string;
  private pending = Promise.resolve();
  private closed = false;
  private page = 1;
  private filePage = 1;
  private files?: DesktopFiles;
  constructor(
    private db: Store,
    private language: "zh" | "en",
    private version: string,
    private update: () => void,
    keychainProfile?: string,
    dir?: string,
  ) {
    if (dir) this.files = new DesktopFiles(db, dir);
    this.vault = new Vault(db, keychainProfile);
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
      () => this.db.audit("inference"),
    );
    const model = db.get("model", z.string());
    this.model = model && this.bot.models.includes(model) ? model : (this.bot.models.at(-1) ?? "");
    if (this.demo) this.project.seed(language === "en");
  }
  private get demo() {
    return this.scope.key === "example";
  }
  private get selected() {
    return projects(this.scope).find((p) => p.key === this.scope.desktopKey) ?? this.scope;
  }
  private get project() {
    return new Project(this.db, this.selected, this.link);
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
    if (this.demo || this.vault.access === "pending") return;
    this.connection = "connecting";
    void this.enqueue(() => this.reconnect()).catch((err) => {
      this.connection = "failed";
      this.notice = codeOf(err);
      this.update();
    });
  }
  private async reconnect(fromSettings = false) {
    const data = this.vault.read("feishu", config, fromSettings);
    if (!data || data.appId !== this.appId) throw new Problem("secure");
    await this.attach(data, this.scope, false);
  }
  private async attach(data: z.infer<typeof config>, next: Scope, save: boolean) {
    const link = new Feishu(data, next);
    try {
      this.db.audit(save ? "connect" : "reconnect");
      const bot = await link.identify();
      if (this.closed) throw new Problem("busy");
      this.db.transaction(() => {
        if (save) {
          this.vault.save("feishu", data);
          this.db.put("appId", data.appId);
        }
        this.db.put("scope", { ...next, bot });
      });
      next.bot = bot;
    } catch (error) {
      link.close();
      throw error;
    }
    this.scope = next;
    this.appId = data.appId;
    this.checkedAt = undefined;
    const cleanup = !save && !this.link ? Feedback.recover(this.db, link, next.key) : undefined;
    this.listen(link);
    await cleanup;
  }
  private async checkConnection() {
    if (this.demo) throw new Problem("pairing");
    this.checkedAt = undefined;
    if (!this.link || this.connection === "failed") return this.reconnect();
    this.db.audit("check-connection");
    const bot = await this.link.identify();
    const selected = this.selected;
    if (selected.group) {
      const group = await this.link.groupInfo(selected.group);
      if (!group.members.some((m) => m.id === this.scope.owner)) throw new Problem("denied");
      Object.assign(selected, group);
    }
    this.scope.bot = bot;
    this.checkedAt = Date.now();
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
      (lines) => this.bot.analyze(this.model, lines),
      async (question, lines) => {
        const { answer, receipt } = await this.bot.answer(this.model, question, lines);
        this.db.audit("answered", JSON.stringify(receipt));
        return answer;
      },
      () => {
        this.persist();
        this.update();
      },
      undefined,
      undefined,
      this.files?.save,
    );
    link.start(
      (event) => {
        if (this.closed || link !== this.link) return;
        void inbox
          .receive(event, (processMessage) =>
            this.enqueue(async () => {
              if (link !== this.link) return;
              await processMessage();
              if (event.actor === this.scope.owner) this.notice = undefined;
              this.persist();
              this.update();
            }),
          )
          .catch((error) => {
            if (this.closed || link !== this.link) return;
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
    const localLogin = this.db.get("localLogin", z.boolean());
    try {
      if (localLogin || this.vault.access !== "pending") account = this.bot.account;
    } catch (error) {
      this.notice = codeOf(error);
    }
    const size = this.page * 60;
    const all = this.db.list(this.selected.key, size + 1);
    return {
      demo: this.demo,
      project: this.selected,
      projects: projectLabels(this.scope),
      entries: all.slice(0, size),
      files: this.files?.list(this.selected.key, this.filePage),
      more: all.length > size,
      localLogin,
      keychain: this.vault.access,
      appId: this.appId,
      checkedAt: this.checkedAt,
      pin: this.pair.current,
      connection: this.connection,
      account,
      models: this.bot.models,
      model: this.model,
      used: this.db.usage(),
      notice: this.notice,
      version: this.version,
      language: this.language,
    };
  }
  async run(raw: unknown): Promise<Response> {
    try {
      const req = request.parse(raw);
      if (req.op === "read") {
        this.page = req.page;
        return response.parse({ ok: true, value: this.view() });
      }
      return await this.enqueue(async () => {
        this.notice = undefined;
        const s = this.selected;
        switch (req.op) {
          case "listFiles": {
            if (!this.files || s.key !== req.key) throw new Problem("stale");
            this.filePage = req.page;
            break;
          }
          case "openFile": {
            if (this.demo || !this.files || s.key !== req.key || !s.group) throw new Problem("stale");
            const item = await this.files.resolve(s.key, req.id);
            this.db.audit("open-file", s.key);
            if (item.url) await shell.openExternal(item.url);
            else if (item.path) shell.showItemInFolder(item.path);
            break;
          }
          case "selectProject": {
            if (this.demo || !projects(this.scope).some((p) => p.group && p.key === req.key))
              throw new Problem("missing");
            this.scope.desktopKey = req.key;
            this.checkedAt = undefined;
            this.page = 1;
            this.filePage = 1;
            break;
          }
          case "save": {
            if (!s.group || req.group !== s.group || req.proposal.type === "remind")
              throw new Problem("stale");
            const p = req.proposal;
            const old = "previous" in p && p.previous ? this.db.lookup(s.key, p.previous) : undefined;
            // A private decision stays private through replacements and expiry.
            const shared = old?.shared ?? p.type === "decision";
            await this.project.commit(p, req.notify, (this.language === "zh" ? zh : en).desktop, shared);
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
          case "setup": {
            if (req.action === "console") {
              this.db.audit("feishu-console");
              await shell.openExternal("https://open.feishu.cn/app");
            } else if (req.action === "binding") {
              if (!this.pair.current || this.demo || s.owner) throw new Problem("stale");
              await clipboard.writeText(bindingCommand(this.pair.current));
            } else await clipboard.writeText(permissionJson(req.action === "history"));
            break;
          }
          case "connect":
          case "rotateSecret": {
            if ((req.op === "connect") !== this.demo) throw new Problem("denied");
            secure();
            const secret = (await clipboard.readText()).trim();
            if (!/^[a-zA-Z0-9_-]{8,256}$/.test(secret)) throw new Problem("clipboard");
            const data = config.parse({ appId: req.op === "connect" ? req.appId : this.appId, secret });
            await this.attach(data, this.demo ? { key: uid(), members: [] } : this.scope, true);
            break;
          }
          case "unlink": {
            this.link?.close();
            this.link = undefined;
            this.db.transaction(() => {
              this.db.audit("disconnect");
              this.db.put(`verify:${this.scope.key}`, undefined);
              this.vault.save("feishu", undefined);
              this.db.put("scope", undefined);
              this.db.put("appId", undefined);
            });
            this.pair = new Pairing();
            this.checkedAt = undefined;
            this.connection = "offline";
            this.appId = undefined;
            this.scope = sample(this.language === "en");
            this.project.seed(this.language === "en");
            break;
          }
          case "sync":
            await this.checkConnection();
            break;
          case "authorizeKeychain": {
            if (this.vault.access !== "pending") throw new Problem("stale");
            this.db.audit("keychain-request");
            if (this.demo) this.vault.read("oauth", credential, true);
            else await this.reconnect(true);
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
            const analysis = await this.bot.analyze(this.model, req.text.match(/[\s\S]{1,500}/g) ?? []);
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
            this.db.put("model", req.name);
            this.model = req.name;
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
    // Abort in-flight requests before closing storage used by their cleanup.
    void this.pending.then(() => this.db.close());
  }
}
