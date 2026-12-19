import { oauthErrorHtml, oauthSuccessHtml } from "@earendil-works/pi-ai/utils/oauth-page";
import { expect, it } from "vitest";

it("returns to Botler after browser authorization and keeps failures on the page", () => {
  const success = oauthSuccessHtml("ChatGPT authorization received.");
  const failure = oauthErrorHtml("State mismatch.");
  for (const html of [success, failure]) {
    expect(html).toContain("Back to Botler");
    expect(html).toContain("回到 Botler");
    expect(html).not.toMatch(/pi[ -]?bot/i);
    expect(html).toContain("history.replaceState");
  }
  expect(success).toContain("botler://signed-in");
  expect(failure).toContain("botler://open");
  expect(failure).not.toContain("location.href =");
});
