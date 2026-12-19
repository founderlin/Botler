import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { inspectTeamFile, readTeamFile, saveTeamFile, teamExportFilename } from "./team-file-io.ts";

it("exports .botler and can still read earlier team archives", async () => {
  const dir = await mkdtemp(join(tmpdir(), "botler-team-"));
  const signal = new AbortController().signal;
  try {
    const name = teamExportFilename("team.pibot");
    expect(name).toEqual("team.botler");
    const current = join(dir, name);
    const legacy = join(dir, "team.pibot");
    await saveTeamFile(current, "archive", signal);
    await writeFile(legacy, "archive");
    for (const path of [current, legacy]) {
      const selected = await inspectTeamFile(path, signal);
      expect(Buffer.from(await readTeamFile(selected, signal), "base64").toString()).toBe(
        "archive",
      );
    }
    await expect(saveTeamFile(legacy, "overwrite", signal)).rejects.toThrow();
    await expect(inspectTeamFile(join(dir, "team.zip"), signal)).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
