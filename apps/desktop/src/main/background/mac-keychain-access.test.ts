import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSecureStorage } from "../host/secure-storage.ts";
import { macKeychainAccess } from "./mac-keychain-access.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "botler-access-"));
});
afterEach(async () => rm(dir, { recursive: true, force: true }));

it("defaults on without invoking macOS, remembers consent for this build and honors off even when warm", async () => {
  const access = await macKeychainAccess(dir, "test-build", vi.fn());
  const probe = vi.fn(async () => true);
  const decrypt = vi.fn(async () => ({ result: "test", shouldReEncrypt: false }));
  const store = createSecureStorage(
    {
      isAsyncEncryptionAvailable: probe,
      encryptStringAsync: async () => Buffer.from("probe"),
      decryptStringAsync: decrypt,
    },
    { info: vi.fn() },
    {
      platform: "darwin",
      permitted: access.permitted,
      health: { ready: () => true, healthy: access.healthy, failed: access.denied },
    },
  );
  try {
    expect(access.state()).toBe("pending");
    await expect(store.isAsyncEncryptionAvailable()).rejects.toThrow(
      "secure_storage_session_pending",
    );
    expect(probe).not.toHaveBeenCalled();
    await access.set(true);
    await expect(store.isAsyncEncryptionAvailable()).resolves.toBe(true);
    expect(access.state()).toBe("ready");
    await access.flushed();
    expect((await macKeychainAccess(dir, "test-build", vi.fn())).permitted()).toBe(true);
    expect((await macKeychainAccess(dir, "updated", vi.fn())).permitted()).toBe(false);
    await access.set(false);
    await expect(store.decryptStringAsync(Buffer.alloc(1))).rejects.toThrow();
    expect(decrypt).not.toHaveBeenCalled();
    expect((await macKeychainAccess(dir, "test-build", vi.fn())).state()).toBe("off");
    expect(JSON.parse(await readFile(join(dir, "keychain-preference.json"), "utf8"))).toEqual({
      enabled: false,
    });
  } finally {
    store.dispose();
  }
});

it("stops after denial and ignores late approval once switched off", async () => {
  const access = await macKeychainAccess(dir, "local", vi.fn());
  await access.set(true);
  access.denied();
  expect(access.permitted()).toBe(false);
  expect(access.state()).toBe("denied");
  await access.set(true);
  await access.set(false);
  access.healthy();
  expect(access.permitted()).toBe(false);
  await access.flushed();
  expect((await macKeychainAccess(dir, "local", vi.fn())).state()).toBe("off");
});
