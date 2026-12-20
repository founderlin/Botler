import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Store } from "../core/store.ts";
import { zh } from "../i18n/index.ts";
import { type Button, codeOf, id, Problem, type Scope } from "../protocol/index.ts";
import type { Channel } from "./adapter.ts";
import type { Card } from "./cards.ts";
import type { FileSearch } from "./file-request.ts";
import { type FileHit, reference } from "./files.ts";

const offer = reference.extend({
  card: id,
  expires: z.number(),
  owner: id,
  group: id,
  forwarded: z.boolean().optional(),
  saved: z.boolean().optional(),
});
const offerKey = (project: string, token: string) => `fileOffer:${project}:${token}`;
export type SaveFile = (
  project: string,
  hit: FileHit,
  load: () => Promise<ReadableStream<Uint8Array>>,
) => Promise<void>;
export function ownsOffer(db: Store, s: Scope, token: string, card: string) {
  const state = db.get(offerKey(s.key, token), offer);
  return (
    state &&
    state.group === s.group &&
    state.owner === s.owner &&
    state.card === card &&
    state.expires > Date.now()
  );
}
type Send = (chat: string, card: Card) => Promise<string>;
export async function offerFiles(
  db: Store,
  channel: Channel,
  s: Scope,
  send: Send,
  chat: string,
  exclude: string,
  query: FileSearch,
  canSave: boolean,
) {
  if (!s.group || !s.dm || !s.owner) throw new Problem("denied");
  db.audit("find-files", s.key);
  const result = await channel.searchFiles(s.group, query, exclude);
  const partial = [result.partial && zh.incompleteFiles, result.missingTitles && zh.unindexedTitles]
    .filter(Boolean)
    .join("\n");
  if (!result.hits.length) {
    await send(chat, {
      text: [query.label, query.kind === "message" ? zh.noMessage : zh.noFile, partial]
        .filter(Boolean)
        .join(" · "),
    });
    return;
  }
  for (const h of result.hits) {
    const token = randomUUID();
    const at = new Date(h.at + 28800000).toISOString().slice(0, 16).replace("T", " ");
    const author = s.members.find((m) => m.id === h.sender)?.name;
    const lines = [
      h.resource.kind === "message" && query.kind !== "message" ? zh.onlyMention : undefined,
      h.title,
      h.untitled ? zh.missingTitle : undefined,
      h.adjacent ? zh.nearbyFile : undefined,
      h.resource.kind === "link" ? h.resource.url : undefined,
      [at, author].filter(Boolean).join(" · "),
      partial,
    ];
    const links: NonNullable<Card["links"]> = [];
    if (h.resource.kind === "document") links.push({ label: zh.openDocument, url: h.resource.url });
    if (h.source) links.push({ label: zh.viewSource, url: h.source });
    const buttons: NonNullable<Card["buttons"]> = [
      { label: zh.forwardFile, value: { action: "forwardFile", id: token, rev: 1 } },
    ];
    if (canSave && h.resource.kind !== "message" && h.resource.kind !== "link")
      buttons.push({ label: zh.saveFile, value: { action: "saveFile", id: token, rev: 1 } });
    const card = await send(s.dm, { text: lines.filter(Boolean).join("\n"), buttons, links });
    db.put(offerKey(s.key, token), {
      owner: s.owner,
      group: s.group,
      card,
      expires: Date.now() + 30 * 60000,
      message: h.message,
      fingerprint: h.fingerprint,
    });
  }
  if (chat !== s.dm) {
    const first = result.hits[0];
    const source = first?.source;
    const links = source ? [{ label: zh.viewSource, url: source }] : [];
    const when = first && new Date(first.at + 28800000).toISOString().slice(5, 16).replace("T", " ");
    await send(chat, {
      text: [
        when && [when, s.members.find((m) => m.id === first?.sender)?.name].filter(Boolean).join(" · "),
        zh.filesSent,
        partial,
      ]
        .filter(Boolean)
        .join("\n"),
      links,
    });
  }
}

export async function takeFile(
  db: Store,
  channel: Channel,
  s: Scope,
  button: Button,
  card: string,
  save?: SaveFile,
) {
  const key = offerKey(s.key, button.id);
  const state = db.get(key, offer);
  const forward = button.action === "forwardFile";
  if (
    !state ||
    !s.group ||
    !s.owner ||
    button.rev !== 1 ||
    button.choice !== undefined ||
    !ownsOffer(db, s, button.id, card) ||
    (!forward && button.action !== "saveFile")
  )
    throw new Problem("stale");
  const flag = forward ? "forwarded" : "saved";
  if (state[flag]) return zh.fileAlreadyHandled;
  // Reserve before the network operation. Never replay an ambiguous forward on restart.
  db.put(key, { ...state, [flag]: true });
  db.audit(forward ? "file-forward" : "file-save", s.key);
  try {
    const h = await channel.originalFile(s.group, state);
    if (forward) {
      await channel.forwardFile(s.group, h.message, s.owner, button.id);
      db.audit("file-forwarded", s.key);
      return;
    }
    if (!save || h.resource.kind === "message" || h.resource.kind === "link")
      throw new Problem("denied");
    await save(s.key, h, () => channel.downloadFile(s.group ?? "", h));
    db.audit("file-saved", s.key);
    return h.resource.kind === "document" ? zh.linkSaved : zh.fileSaved;
  } catch (err) {
    const code = codeOf(err);
    db.audit(forward ? "file-forward-failed" : "file-save-failed", code);
    if (forward && (code === "unknown" || code === "timeout")) return zh.checkForward;
    db.put(key, state);
    if (code === "sourceUnavailable" || code === "fileTooLarge" || code === "denied") throw err;
    throw new Problem(forward ? "forwardFailed" : "saveFailed");
  }
}
