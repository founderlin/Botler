import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { localServer } from "../packages/core/loopback.ts";
import type { Request, Response } from "../packages/protocol/index.ts";

async function serve(
  approval: boolean,
  check: (
    url: string,
    run: ReturnType<typeof vi.fn<(r: Request) => Promise<Response>>>,
    grant: ReturnType<typeof vi.fn<() => Promise<boolean>>>,
  ) => Promise<void>,
) {
  const run = vi.fn(async (_: Request): Promise<Response> => ({ ok: false, code: "missing" }));
  const grant = vi.fn(async () => approval);
  const server = localServer("https://private.example", run, grant);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("server missing");
    await check(`http://127.0.0.1:${addr.port}`, run, grant);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
const origin = "https://private.example";
const headers = { "Content-Type": "application/json", "X-Bolter-Session": randomUUID(), Origin: origin };
it("accepts only explicit local consent, exact origin and one paired session", async () => {
  await serve(true, async (url, run, grant) => {
    const method = "POST",
      body = JSON.stringify({ op: "read" });
    const pre = await fetch(`${url}/run`, { method: "OPTIONS", headers: { Origin: origin } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-origin")).toBe(origin);
    expect(
      (await fetch(`${url}/pair`, { method, headers: { ...headers, Origin: "https://other.example" } }))
        .status,
    ).toBe(403);
    expect(grant).not.toHaveBeenCalled();
    expect((await fetch(`${url}/run`, { method, body, headers })).status).toBe(401);
    expect((await fetch(`${url}/pair`, { method, headers })).status).toBe(204);
    expect(
      (
        await fetch(`${url}/run`, {
          method,
          body,
          headers: { ...headers, "X-Bolter-Session": randomUUID() },
        })
      ).status,
    ).toBe(401);
    expect((await fetch(`${url}/run`, { method, body: '{"op":"execute"}', headers })).status).toBe(400);
    expect(run).not.toHaveBeenCalled();
    expect((await fetch(`${url}/run`, { method, body, headers })).status).toBe(200);
    expect(run).toHaveBeenCalledWith({ op: "read", page: 1 });
  });
});
it("never establishes a browser session on denied consent", async () => {
  await serve(false, async (url, run) => {
    expect((await fetch(`${url}/pair`, { method: "POST", headers })).status).toBe(403);
    expect((await fetch(`${url}/run`, { method: "POST", headers, body: '{"op":"read"}' })).status).toBe(
      401,
    );
    expect(run).not.toHaveBeenCalled();
  });
});
