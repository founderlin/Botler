import { z } from "zod";
import { docLink, type FileHit } from "./files.ts";

const types = new Map([
  ["doc", "doc"],
  ["docs", "doc"],
  ["docx", "docx"],
  ["sheets", "sheet"],
  ["base", "bitable"],
  ["wiki", "wiki"],
  ["mindnotes", "mindnote"],
  ["file", "file"],
  ["slides", "slides"],
]);
const title = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .transform((value) => value.replace(/\s+/g, " ").slice(0, 240));
const metas = z.object({
  data: z.object({
    metas: z.array(
      z.object({
        doc_token: z.string(),
        title,
        request_doc_info: z.object({ doc_token: z.string() }).optional(),
      }),
    ),
  }),
});
const wiki = z.object({ data: z.object({ node: z.object({ node_token: z.string(), title }) }) });
type MetadataRequest = (path: string, method: "GET" | "POST", body?: unknown) => Promise<unknown>;

// Only send opaque document IDs from visible shares to fixed Feishu metadata
// endpoints. Never fetch a URL from a message, follow a redirect or read a body.
export async function fillTitles(hits: FileHit[], request: MetadataRequest) {
  const missing = new Map<string, { kind: string; hits: FileHit[] }>();
  for (const hit of hits) {
    if (
      !hit.untitled ||
      hit.resource.kind !== "document" ||
      !docLink.safeParse(hit.resource.url).success
    )
      continue;
    const parts = new URL(hit.resource.url).pathname.split("/").filter(Boolean);
    const token = parts.at(-1),
      kind = types.get(parts.at(-2) ?? "");
    if (!token || !kind || !/^[a-zA-Z0-9_-]{1,128}$/.test(token)) continue;
    const row = missing.get(token);
    if (row) row.hits.push(hit);
    else if (missing.size < 200) missing.set(token, { kind, hits: [hit] });
  }
  if (!missing.size) return;
  function apply(token: string, value: string) {
    const match = missing.get(token);
    if (!match) return;
    for (const hit of match.hits) {
      hit.title = value;
      hit.untitled = false;
    }
    missing.delete(token);
  }
  try {
    const data = metas.safeParse(
      await request("/drive/v1/metas/batch_query", "POST", {
        request_docs: [...missing].map(([doc_token, r]) => ({ doc_token, doc_type: r.kind })),
      }),
    ).data;
    for (const row of data?.data.metas ?? [])
      apply(row.request_doc_info?.doc_token ?? row.doc_token, row.title);
  } catch {
    // Drive metadata is optional. A tenant may grant only Wiki node read access.
  }
  const nodes = [...missing].filter(([, row]) => row.kind === "wiki").slice(0, 3);
  await Promise.all(
    nodes.map(async ([token]) => {
      try {
        const result = wiki.safeParse(
          await request(`/wiki/v2/spaces/get_node?token=${token}`, "GET"),
        ).data;
        if (result?.data.node.node_token === token) apply(token, result.data.node.title);
      } catch {
        // Keep the original link and the explicit unavailable-title state.
      }
    }),
  );
}
