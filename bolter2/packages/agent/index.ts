export { registerLazyOAuthFlows as registerBundledLogin } from "@earendil-works/pi-ai/lazy-oauth";

import { readFileSync } from "node:fs";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-codex-responses";
import { openaiCodexProvider } from "@earendil-works/pi-ai/providers/openai-codex";
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import { z } from "zod";
import { day } from "../core/store.ts";
import { Problem, suggestion } from "../protocol/index.ts";

const prompt = readFileSync(new URL("./prompts/extract.md", import.meta.url), "utf8");
const answerPrompt = readFileSync(new URL("./prompts/answer.md", import.meta.url), "utf8");
export const credential = z.object({
  type: z.literal("oauth"),
  accountId: z.string().min(4),
  access: z.string().min(10),
  refresh: z.string().min(1),
  expires: z.number().positive(),
});
type Credential = z.infer<typeof credential>;
const result = z.strictObject({
  items: z
    .array(
      z.union([suggestion.options[0].strict(), suggestion.options[1].omit({ previous: true }).strict()]),
    )
    .max(5),
  pending: z.array(z.string().max(300)).max(3),
});
export type Analysis = z.infer<typeof result>;
export function parseAnalysis(text: string) {
  try {
    return result.parse(JSON.parse(text.trim()));
  } catch {
    throw new Problem("output");
  }
}
const reply = z.strictObject({ answer: z.string().trim().min(1).max(2000) });
export function parseAnswer(text: string) {
  try {
    return reply.parse(JSON.parse(text)).answer;
  } catch {
    throw new Problem("output");
  }
}
export function mapModelError(message: string) {
  if (/401|403|log.?in|expired|token|unauthorized/i.test(message)) return new Problem("login");
  if (/429|quota|rate.limit|usage.limit|insufficient/i.test(message)) return new Problem("quota");
  return new Problem("network");
}
export class Subscription {
  private provider = openaiCodexProvider();
  private catalog = this.provider
    .getModels()
    .filter(
      (m) => m.api === "openai-codex-responses" && m.baseUrl === "https://chatgpt.com/backend-api",
    );
  readonly models = this.catalog.map((m) => m.id);
  constructor(
    private read: () => Credential | undefined,
    private write: (data: Credential | undefined) => void,
    private open: (url: string) => Promise<void>,
    private transport: typeof fetch = fetch,
  ) {}
  get account() {
    const account = this.read();
    return account ? `ChatGPT · …${account.accountId.slice(-6)}` : undefined;
  }
  private get oauth() {
    const oauth = this.provider.auth.oauth;
    if (!oauth?.isSubscription || this.provider.auth.apiKey) throw new Problem("login");
    return oauth;
  }
  async login() {
    const cancel = new AbortController();
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(120000)]);
    try {
      const user = await this.oauth.login(
        {
          signal,
          prompt: async (input) => {
            if (input.type === "select") return "browser";
            if (input.type !== "manual_code") throw new Problem("login");
            return new Promise<string>((_, reject) => {
              const abort = AbortSignal.any([input.signal ?? signal, signal]);
              if (abort.aborted) reject(new Problem("login"));
              else abort.addEventListener("abort", () => reject(new Problem("login")), { once: true });
            });
          },
          notify: (event) => {
            if (event.type === "auth_url") {
              if (new URL(event.url).origin !== "https://auth.openai.com") throw new Problem("login");
              void this.open(event.url).catch(() => cancel.abort());
            }
          },
        },
        { agentName: "Bolter" },
      );
      this.write(credential.parse(user));
    } catch (err) {
      if (err instanceof Problem) throw err;
      throw new Problem(signal.aborted ? "timeout" : "login");
    } finally {
      cancel.abort();
    }
  }
  logout() {
    this.write(undefined);
  }
  async analyze(name: string, lines: string[], reserve: () => void): Promise<Analysis> {
    const result = await this.complete(name, prompt, lines, reserve);
    return parseAnalysis(result.text);
  }
  async answer(name: string, question: string, lines: string[], reserve: () => void) {
    const result = await this.complete(name, answerPrompt, lines, reserve, question);
    return { answer: parseAnswer(result.text), receipt: result.receipt };
  }
  private async complete(
    name: string,
    systemPrompt: string,
    lines: string[],
    reserve: () => void,
    question?: string,
  ) {
    const model = this.catalog.find((m) => m.id === name);
    if (!model) throw new Problem("invalid");
    let account = this.read();
    if (!account) throw new Problem("login");
    const signal = AbortSignal.timeout(45000);
    if (account.expires < Date.now() + 60000) {
      if (!account.refresh) throw new Problem("login");
      try {
        const refreshed = credential.parse(await this.oauth.refresh(account, signal));
        if (refreshed.accountId !== account.accountId) throw new Problem("login");
        this.write(refreshed);
        account = refreshed;
      } catch {
        throw new Problem(signal.aborted ? "timeout" : "login");
      }
    }
    const auth = await this.oauth.toAuth(account);
    if (!auth.apiKey || auth.apiKey !== account.access) throw new Problem("login");
    const query = question?.trim().slice(0, 8000);
    const excerpts = lines
      .slice(0, 40)
      .map((s) => s.slice(0, 500))
      .join("\n")
      .slice(0, 8000 - (query?.length ?? 0));
    if (!query && !excerpts.trim()) throw new Problem("history");
    reserve();
    const response = await streamSimple(
      model,
      normalizeContext({
        systemPrompt,
        messages: [
          {
            role: "user",
            content: JSON.stringify({ today: day(), question: query, excerpts }),
            timestamp: Date.now(),
          },
        ],
      }),
      {
        apiKey: auth.apiKey,
        signal,
        transport: "sse",
        cacheRetention: "none",
        maxRetries: 0,
        maxTokens: 1800,
        fetch: (url, init) => {
          if (String(url) !== "https://chatgpt.com/backend-api/codex/responses")
            throw new Problem("login");
          return this.transport(url, { ...init, redirect: "error" });
        },
      },
    ).result();
    if (signal.aborted || response.stopReason === "aborted") throw new Problem("timeout");
    if (response.stopReason === "error") throw mapModelError(response.errorMessage ?? "");
    if (response.stopReason !== "stop" || response.content.some((block) => block.type === "toolCall"))
      throw new Problem("output");
    // Never persist the raw response, prompt, account, response ID or estimated cost.
    const { totalTokens, output, reasoning } = response.usage;
    const actual = z
      .string()
      .regex(/^[\w.-]{1,96}$/)
      .safeParse(response.responseModel).data;
    return {
      text: response.content.map((v) => (v.type === "text" ? v.text : "")).join(""),
      receipt: {
        model: name,
        responseModel: actual,
        totalTokens: totalTokens > 0 ? totalTokens : undefined,
        outputTokens: output > 0 ? output : undefined,
        reasoningTokens: reasoning,
      },
    };
  }
}
