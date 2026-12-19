import { expect, it } from "vitest";
import {
  parseSkillFile,
  renderSkillFile,
  storedName,
  storedParams,
  storedVersion,
} from "./skill-file.ts";
import { parseSkillMarkdown } from "./skill-markdown.ts";

it("roundtrips saved and legacy metadata through the skill editor", () => {
  const params = [{ name: "topic", default: "Botler" }];
  const text = renderSkillFile("review", {
    name: "Review",
    description: "Review notes",
    body: "Review {topic}.",
    version: 3,
    params,
  });
  expect(text).toContain("botler-params:");
  expect(text).not.toContain("pibot-");
  for (const source of [text, text.replaceAll("botler-", "pibot-")]) {
    const parsed = parseSkillFile(source);
    expect(storedName(parsed)).toBe("Review");
    expect(storedVersion(parsed)).toBe(3);
    expect(storedParams(parsed)).toEqual(params);
    expect(parseSkillMarkdown(source)).toEqual(parseSkillMarkdown(text));
    expect(parseSkillMarkdown(source).ok).toBe(true);
  }
});
