import { Project, sample } from "../../packages/core/project.ts";
import {
  type Bridge,
  codeOf,
  type Entry,
  entry,
  Problem,
  type Request,
  type Response,
  request,
  response,
  type Snapshot,
  transition,
} from "../../packages/protocol/index.ts";

declare global {
  interface Window {
    bolter?: Bridge;
  }
}
const base = "http://127.0.0.1:43827";
const sessionKey = "bolter.tab",
  demoKey = "bolter.example.v2";
export const native = Boolean(window.bolter);
export function connected() {
  return native || !!sessionStorage.getItem(sessionKey);
}
export async function pair() {
  if (native) return;
  const key = crypto.randomUUID();
  try {
    const r = await fetch(`${base}/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Bolter-Session": key },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) throw new Problem("denied");
    sessionStorage.setItem(sessionKey, key);
  } catch (e) {
    throw e instanceof Problem ? e : new Problem("bridge");
  }
}
function browserDemo() {
  const scope = sample(false);
  const previous = localStorage.getItem(demoKey);
  let records: Entry[] = previous ? entry.array().parse(JSON.parse(previous)) : [];
  const project = new Project(
    {
      save(_key, item) {
        records = [entry.parse(item), ...records.filter((r) => r.id !== item.id)];
      },
      lookup(_key, id) {
        return records.find((r) => r.id === id);
      },
      list() {
        return records;
      },
      audit() {},
      preview() {
        return undefined;
      },
      discard() {},
      transaction<T>(op: () => T) {
        const before = records;
        try {
          return op();
        } catch (err) {
          records = before;
          throw err;
        }
      },
    },
    scope,
    undefined,
  );
  project.seed(false);
  return async (raw: Request): Promise<Response> => {
    const input = request.parse(raw);
    if (input.op === "save") {
      if (input.group !== "example") throw new Problem("stale");
      await project.commit(input.proposal, input.notify, "浏览器示例", true);
    } else if (input.op === "act") {
      const b = input.button;
      const row = records.find((r) => r.id === b.id);
      if (row?.type !== "task") throw new Problem("missing");
      await project.act(
        b,
        transition.safeParse(b.action).success && b.action !== "accept" ? row.assignee.id : "me",
        undefined,
        input.reason,
      );
    } else if (input.op !== "read") throw new Problem("bridge");
    records.sort((a, b) => b.created - a.created);
    localStorage.setItem(demoKey, JSON.stringify(records));
    const view: Snapshot = {
      demo: true,
      project: scope,
      entries: records,
      more: false,
      language: "zh",
      version: "v0.2.0",
      connection: "offline",
      models: [],
      model: "demo",
      limit: 10,
      used: 0,
    };
    return response.parse({ ok: true, value: view });
  };
}
let example: ReturnType<typeof browserDemo> | undefined;
export async function invoke(input: Request): Promise<Response> {
  try {
    if (window.bolter) return await window.bolter.run(input);
    const key = sessionStorage.getItem(sessionKey);
    if (!key) {
      example ??= browserDemo();
      return await example(input);
    }
    const r = await fetch(`${base}/run`, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Bolter-Session": key },
      body: JSON.stringify(request.parse(input)),
      signal: AbortSignal.timeout(input.op === "login" ? 130000 : 60000),
    });
    if (!r.ok) throw new Problem("bridge");
    return response.parse(await r.json());
  } catch (e) {
    return { ok: false, code: e instanceof Problem ? codeOf(e) : "bridge" };
  }
}
export function detach() {
  sessionStorage.removeItem(sessionKey);
}
