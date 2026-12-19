import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { Problem } from "../../packages/protocol/index.ts";

// Read only a current ChatGPT OAuth token. Never import a user API key or
// rotate another application's refresh token. Re-read on every inference.
export function localLogin() {
  try {
    const login = z
      .object({
        auth_mode: z.literal("chatgpt"),
        tokens: z.object({ account_id: z.string().min(4), access_token: z.string().min(10) }),
      })
      .parse(JSON.parse(readFileSync(join(homedir(), ".codex", "auth.json"), "utf8")));
    const data = login.tokens.access_token.split(".")[1] ?? "";
    const claims = z
      .object({
        exp: z.number(),
        "https://api.openai.com/auth": z.object({ chatgpt_account_id: z.string() }),
      })
      .parse(JSON.parse(Buffer.from(data, "base64url").toString("utf8")));
    if (
      claims["https://api.openai.com/auth"].chatgpt_account_id !== login.tokens.account_id ||
      claims.exp * 1000 < Date.now() + 60000
    )
      throw new Problem("login");
    return {
      type: "oauth" as const,
      access: login.tokens.access_token,
      accountId: login.tokens.account_id,
      expires: claims.exp * 1000,
      refresh: "",
    };
  } catch {
    throw new Problem("login");
  }
}
