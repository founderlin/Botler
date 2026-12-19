import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { WorkAccess, WorkPermission } from "@pibot/botler-contract";
import { CalendarRejected, FeishuScopes as scopes } from "@pibot/botler-contract";
import { z } from "zod";
import { workCalendar } from "./feishu-calendar.ts";
import { FeishuDesk, FeishuRejected } from "./feishu-desk.ts";
export interface FeishuIdentity {
  port?: {
    identity?(): Promise<
      { appId: string; appSecret: string; openId: string; account: string } | undefined
    >;
    active?(account: string): boolean;
  };
}

const accounts = "https://accounts.feishu.cn/oauth/";
const api = "https://open.feishu.cn/open-apis/";
type Grant = {
  id: string;
  status: WorkAccess;
  control: AbortController;
  owner?: string;
  openId?: string;
  name?: string;
  token?: string;
  expires?: number;
};
const field = z.string().min(1);
const device = z.object({
  verification_uri_complete: field,
  device_code: field,
  expires_in: z.number().positive().default(240),
  interval: z.number().positive().default(5),
});
const token = z.object({
  access_token: field,
  expires_in: z.number().positive(),
  scope: z.string().optional(),
});
const envelope = z.object({ code: z.number(), data: z.unknown().optional() });
function safeUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !(url.hostname === "feishu.cn" || url.hostname.endsWith(".feishu.cn"))
  )
    throw Error("invalid_domain");
  return url;
}
function selection(source: string) {
  try {
    const id = source.includes("/")
      ? safeUrl(source).pathname.match(/^\/minutes\/([\w-]+)\/?$/)?.[1]
      : source;
    return id && /^[\w-]{10,128}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export class FeishuWork {
  private readonly grants = new Map<WorkPermission, Grant>();
  readonly desk = new FeishuDesk(
    (permission, account, signal) => {
      const g = this.grants.get(permission);
      if (!g || this.status(permission) !== "connected" || g.owner !== account || !g.openId) return;
      return {
        authorization: g.control.signal,
        openId: g.openId,
        call: (action, path, method, body) => this.call(g, signal, path, method, body, action),
      };
    },
    (action) => this.audit(action),
  );
  constructor(
    private relay: FeishuIdentity,
    private fetchImpl: typeof fetch,
    private open: ((url: string, signal: AbortSignal) => Promise<unknown>) | undefined,
    private audit: (action: string) => void,
    private changed: () => void,
  ) {}
  idle() {
    return !this.desk.writing && ![...this.grants.values()].some((g) => g.status === "connecting");
  }
  stop() {
    this.desk.clear();
    for (const g of this.grants.values()) this.end(g, "offline");
    this.grants.clear();
  }
  private end(g: Grant, status: WorkAccess) {
    g.control.abort();
    this.desk.clear();
    g.token = undefined;
    g.status = status;
  }
  private active(g: Grant) {
    if (g.owner && !this.relay.port?.active?.(g.owner)) this.end(g, "unpaired");
    if (g.status === "connected" && g.expires && g.expires <= Date.now()) this.end(g, "expired");
    return !g.control.signal.aborted;
  }
  grant(permission: WorkPermission) {
    const value = this.grants.get(permission);
    if (!value?.owner || this.status(permission) !== "connected") return;
    return { id: value.id, account: value.owner };
  }
  status(p: WorkPermission): WorkAccess {
    const g = this.grants.get(p);
    if (g) {
      this.active(g);
      return g.status;
    }
    return "offline";
  }
  accessMany(permissions: WorkPermission[], action: "status" | "connect" | "disconnect") {
    const selected = [...new Set(permissions)];
    if (action === "disconnect") {
      for (const p of selected) {
        const old = this.grants.get(p);
        if (old) this.end(old, "offline");
        this.grants.delete(p);
      }
      this.changed();
    }
    if (action === "connect" && ![...this.grants.values()].some((g) => g.status === "connecting")) {
      const missing = selected.filter((p) => this.status(p) !== "connected");
      if (missing.length) {
        // A single device challenge can be cancelled as a unit. Once verified, each capability
        // gets its own lifetime so disconnecting one also aborts just its in-flight requests.
        const g: Grant = { id: randomUUID(), status: "connecting", control: new AbortController() };
        for (const p of missing) this.grants.set(p, g);
        void this.authorize(missing, g)
          .catch(() => {
            if (!g.control.signal.aborted) this.end(g, "failed");
          })
          .finally(() => {
            if (missing.some((p) => this.grants.has(p))) this.changed();
          });
      }
    }
    return selected.map((permission) => ({ permission, ...this.describe(permission) }));
  }
  access(p: WorkPermission, action: "status" | "connect" | "disconnect") {
    this.accessMany([p], action);
    return this.describe(p);
  }
  private describe(p: WorkPermission) {
    const status = this.status(p);
    const grant = this.grants.get(p);
    return status === "connected"
      ? { status, account: grant?.owner, name: grant?.name }
      : { status };
  }
  private async request(
    g: Grant,
    action: string,
    url: string,
    init: RequestInit,
    signal: AbortSignal,
  ) {
    if (!this.active(g)) throw Error("unavailable");
    signal.throwIfAborted();
    this.audit(action);
    const response = await this.fetchImpl(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.any([g.control.signal, signal, AbortSignal.timeout(10000)]),
    });
    if (!this.active(g)) throw Error("revoked");
    return response;
  }
  private async authorize(permissions: WorkPermission[], g: Grant) {
    const requested = [...new Set(permissions.flatMap((p) => scopes[p].split(" ")))].join(" ");
    const auditName = permissions.join("_");
    if (!this.open) return this.end(g, "unsupported");
    const client = await this.relay.port?.identity?.();
    if (!client) return this.end(g, "unpaired");
    g.owner = client.account;
    g.openId = client.openId;
    const signal = g.control.signal;
    const headers = {
      Authorization:
        "Basic " + Buffer.from(client.appId + ":" + client.appSecret).toString("base64"),
    };
    const challenge = await this.request(
      g,
      "authorize_" + auditName,
      accounts + "v1/device_authorization",
      {
        method: "POST",
        headers,
        body: new URLSearchParams({ client_id: client.appId, scope: requested }),
      },
      signal,
    );
    if (!challenge.ok) return this.end(g, "denied");
    const code = device.parse(await challenge.json());
    const until = Date.now() + Math.min(600, code.expires_in) * 1000;
    signal.throwIfAborted();
    await this.open(
      safeUrl(code.verification_uri_complete).href,
      AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    );
    let interval = Math.max(1, code.interval);
    while (Date.now() < until) {
      await delay(interval * 1000, undefined, { signal });
      if (Date.now() >= until) break;
      const body = new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        client_id: client.appId,
        client_secret: client.appSecret,
        device_code: code.device_code,
      });
      const result = await this.request(
        g,
        "check_" + auditName,
        accounts + "v3/token",
        { method: "POST", body },
        signal,
      );
      const value: unknown = await result.json();
      const { error } = z.object({ error: z.string().optional() }).parse(value);
      if (error === "authorization_pending") continue;
      if (error === "slow_down") {
        interval += 5;
        continue;
      }
      if (error || !result.ok) return this.end(g, "denied");
      const issued = token.parse(value);
      const granted = new Set((issued.scope ?? requested).split(/\s+/));
      g.token = issued.access_token;
      g.expires = Date.now() + issued.expires_in * 1000;
      const user = z
        .object({ open_id: field, name: z.string().max(256).optional() })
        .parse(await this.call(g, signal, "authen/v1/user_info"));
      if (user.open_id !== client.openId) return this.end(g, "denied");
      g.name = user.name;
      if (!this.active(g)) return;
      for (const p of permissions) {
        if (this.grants.get(p) !== g) continue;
        const individual: Grant = { ...g, id: randomUUID(), control: new AbortController() };
        this.grants.set(p, individual);
        if (!scopes[p].split(" ").every((scope) => granted.has(scope))) {
          this.end(individual, "denied");
        } else if (p !== "calendar") {
          individual.status = "connected";
        }
      }
      const calendar = permissions.includes("calendar") && this.grants.get("calendar");
      if (calendar && calendar.status === "connecting") {
        try {
          await this.port(calendar, calendar.control.signal);
          if (this.active(calendar)) calendar.status = "connected";
        } catch {
          if (!calendar.control.signal.aborted) this.end(calendar, "failed");
        }
      }
      return;
    }
    this.end(g, "expired");
  }
  private async call(
    g: Grant,
    signal: AbortSignal,
    path: string,
    method = "GET",
    body?: unknown,
    operation?: string,
  ) {
    if (!g.token) throw Error("no_token");
    const action =
      operation ??
      (path.startsWith("authen")
        ? "identity"
        : method === "PATCH"
          ? "move"
          : method === "POST" && path.includes("/events?")
            ? "create"
            : "calendar_read");
    const result = await this.request(
      g,
      action,
      api + path,
      {
        method,
        headers: { Authorization: "Bearer " + g.token, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      signal,
    );
    const data = envelope.parse(await result.json());
    if (result.status === 401 || [99991663, 99991668].includes(data.code)) this.end(g, "expired");
    if ((!operation && result.status === 403) || data.code === 99991672) this.end(g, "denied");
    if (
      (action === "create" || action === "move") &&
      (result.status === 403 ||
        result.status === 401 ||
        [99991663, 99991668, 99991672].includes(data.code))
    )
      throw new CalendarRejected();
    if (!result.ok || data.code !== 0 || !this.active(g)) {
      // Keep the numeric platform error, never the URL, message or response body.
      this.audit(action + "_failed_" + result.status + "_" + data.code);
      if (operation && data.code !== 0)
        throw new FeishuRejected(
          g.status === "expired"
            ? "expired"
            : result.status === 403 ||
                data.code === 99991672 ||
                [230002, 230027, 230032, 230001, 230004].includes(data.code)
              ? "denied"
              : "failed",
        );
      throw Error("request_failed");
    }
    return data.data;
  }
  private async port(g: Grant, signal: AbortSignal) {
    if (!g.owner || !g.openId) throw Error("unpaired");
    return workCalendar(g.owner, g.openId, (path, method, body) =>
      this.call(g, signal, path, method, body),
    );
  }
  async calendar(signal: AbortSignal) {
    const g = this.grants.get("calendar");
    if (!g || this.status("calendar") !== "connected") throw Error("unavailable");
    return this.port(g, signal);
  }
  async transcript(
    source: string,
    signal: AbortSignal,
  ): Promise<{ status: WorkAccess; body?: string }> {
    const id = selection(source);
    if (!id) return { status: "invalid" };
    const g = this.grants.get("minutes");
    const status = this.status("minutes");
    if (!g || status !== "connected") return { status };
    try {
      const response = await this.request(
        g,
        "minutes_export",
        api +
          "minutes/v1/minutes/" +
          id +
          "/transcript?file_format=txt&need_speaker=true&need_timestamp=true",
        { headers: { Authorization: "Bearer " + g.token } },
        signal,
      );
      const mime = response.headers.get("content-type") ?? "";
      if (response.status === 401) {
        this.end(g, "expired");
        return { status: "expired" };
      }
      if (!response.ok || mime.includes("json")) {
        if (response.status === 403) return { status: "denied" };
        const { code } = envelope.parse(await response.json());
        return {
          status:
            code === 2091003
              ? "notReady"
              : code === 2091005
                ? "denied"
                : code === 2091002 || code === 2091004
                  ? "missing"
                  : "failed",
        };
      }
      if (!response.body || mime.includes("html")) return { status: "failed" };
      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let text = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
          if (text.length > 500000) return { status: "busy" };
        }
      } finally {
        await reader.cancel();
      }
      const body = (text + decoder.decode()).trim();
      if (!this.active(g) || signal.aborted) return { status: "offline" };
      return body ? { status: "connected", body } : { status: "notReady" };
    } catch {
      return { status: "failed" };
    }
  }
}
