import { lstat, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Store } from "../../packages/core/store.ts";
import type { SaveFile } from "../../packages/feishu/file-actions.ts";
import { docLink } from "../../packages/feishu/files.ts";
import { id, Problem, savedFile } from "../../packages/protocol/index.ts";

const stored = savedFile.extend({ url: docLink.optional(), filename: z.string().max(180).optional() });
const documentId = z.string().regex(/^[a-f0-9]{64}$/);
function safeName(name: string) {
  // The file is only revealed in Finder, never executed or opened automatically.
  const clean = Array.from(name.normalize("NFKC").replace(/[\p{C}\\/\s:*?"<>|]+/gu, "_"))
    .slice(0, 50)
    .join("")
    .replace(/^\.+|\.+$/g, "");
  return clean || "file";
}

export class DesktopFiles {
  constructor(
    private db: Store,
    private dir: string,
  ) {}
  list(project: string, page: number) {
    return this.db.savedFiles(id.parse(project), savedFile, page);
  }
  private async directory(project: string) {
    let path = this.dir;
    for (const part of ["Files", id.parse(project)]) {
      path = join(path, part);
      await mkdir(path, { recursive: true, mode: 0o700 });
      if (!(await lstat(path)).isDirectory()) throw new Problem("saveFailed");
    }
    return path;
  }
  save: SaveFile = async (project, hit, load) => {
    const key = documentId.parse(hit.fingerprint);
    const dbKey = `file:${id.parse(project)}:${key}`;
    const meta = { id: key, title: hit.title, at: hit.at };
    if (hit.resource.kind === "document") {
      this.db.put(dbKey, stored.parse({ ...meta, kind: "document", url: hit.resource.url }));
      return;
    }
    if (!("key" in hit.resource)) throw new Problem("denied");
    const folder = await this.directory(project);
    const suffix =
      hit.resource.kind === "image"
        ? "image.jpg"
        : hit.resource.kind === "video"
          ? "video.mp4"
          : "attachment";
    const filename = `${key.slice(0, 12)}-${safeName(hit.resource.filename || suffix)}`;
    const entry = stored.parse({ ...meta, kind: "file", filename });
    const path = join(folder, filename);
    const existing = this.db.get(dbKey, stored);
    if (existing?.filename === filename && (await lstat(path).catch(() => undefined))?.isFile()) return;
    const file = await open(path, "wx", 0o600);
    try {
      try {
        const stream = await load();
        const reader = stream.getReader();
        let bytes = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 100 * 1024 * 1024) throw new Problem("fileTooLarge");
            await file.writeFile(value);
          }
          if (!bytes) throw new Problem("sourceUnavailable");
        } finally {
          await reader.cancel();
        }
        await file.sync();
      } finally {
        await file.close();
      }
      this.db.put(dbKey, entry);
    } catch (error) {
      await unlink(path);
      throw error;
    }
  };
  async resolve(project: string, token: string) {
    const data = this.db.get(`file:${id.parse(project)}:${documentId.parse(token)}`, stored);
    if (!data || data.id !== token) throw new Problem("missing");
    if (data.kind === "document" && data.url) return { url: data.url };
    if (
      data.kind !== "file" ||
      !data.filename ||
      !data.filename.startsWith(`${token.slice(0, 12)}-`) ||
      safeName(data.filename.slice(13)) !== data.filename.slice(13)
    )
      throw new Problem("missing");
    const path = join(await this.directory(project), data.filename);
    if (!(await lstat(path).catch(() => undefined))?.isFile()) throw new Problem("missing");
    return { path };
  }
}
