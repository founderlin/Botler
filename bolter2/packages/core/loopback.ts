import { createServer, type IncomingMessage } from "node:http";
import { z } from "zod";
import { type Request, type Response, request } from "../protocol/index.ts";

async function parse(req: IncomingMessage) {
  const buffers: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 48000) throw Error("request too large");
    buffers.push(chunk);
  }
  return request.parse(JSON.parse(Buffer.concat(buffers).toString("utf8")));
}
// The private Site can only use the same typed operations as the desktop.
// Every new browser tab needs a local confirmation. No cookies or remote relay.
export function localServer(
  origin: string,
  run: (r: Request) => Promise<Response>,
  approve: () => Promise<boolean>,
) {
  let session: { key: string; until: number } | undefined;
  let prompting = false;
  let lastAttempt = 0;
  const server = createServer({ requestTimeout: 15000, headersTimeout: 5000 }, async (req, res) => {
    const addr = server.address();
    if (
      !addr ||
      typeof addr === "string" ||
      req.headers.host !== `127.0.0.1:${addr.port}` ||
      req.headers.origin !== origin ||
      !["/run", "/pair"].includes(req.url ?? "")
    ) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    res.setHeader("Access-Control-Allow-Methods", "POST");
    res.setHeader("Access-Control-Allow-Headers", "content-type,x-bolter-session");
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const token = z.uuid().safeParse(req.headers["x-bolter-session"]);
    if (req.method !== "POST" || req.headers["content-type"] !== "application/json" || !token.success) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (req.url === "/pair") {
        if (prompting || Date.now() - lastAttempt < 3000) {
          res.writeHead(429).end();
          return;
        }
        prompting = true;
        lastAttempt = Date.now();
        try {
          if (!(await approve())) {
            res.writeHead(403).end();
            return;
          }
          session = { key: token.data, until: Date.now() + 12 * 3600000 };
        } finally {
          prompting = false;
        }
        res.writeHead(204).end();
        return;
      }
      if (session?.key !== token.data || session.until < Date.now()) {
        res.writeHead(401).end();
        return;
      }
      const input = await parse(req);
      const result = await run(input);
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
    } catch {
      res.writeHead(400).end();
    }
  });
  return server;
}
