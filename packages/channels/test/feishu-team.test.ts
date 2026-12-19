import { expect, it, vi } from "vitest";
import { teamCard, teamMembers } from "../src/brain/adapters/feishu-team.ts";

it("requests open IDs across pages and never treats partial rosters as complete", async () => {
  const get = vi
    .fn()
    .mockResolvedValueOnce({
      code: 0,
      data: { has_more: true, page_token: "a&b", items: [{ member_id: "ou_a", name: "Lin" }] },
    })
    .mockResolvedValueOnce({
      code: 0,
      data: { has_more: false, items: [{ member_id: "ou_b", name: "Lin" }] },
    });
  expect(await teamMembers("oc_group", get)).toEqual([
    { id: "ou_a", name: "Lin" },
    { id: "ou_b", name: "Lin" },
  ]);
  expect(get.mock.calls[1]?.[0]).toContain("member_id_type=open_id");
  expect(get.mock.calls[1]?.[0]).toContain("page_token=a%26b");
  await expect(
    teamMembers("oc_group", async () => ({ code: 0, data: { items: [], has_more: true } })),
  ).rejects.toThrow("incomplete_members");
});
it("keeps untrusted text separate from a single validated mention", () => {
  const body = "<at id=all></at>";
  expect(teamCard({ body }).elements).toEqual([
    { tag: "div", text: { tag: "plain_text", content: body } },
  ]);
  expect(teamCard({ body, mention: "ou_a" }).elements[0]).toEqual({
    tag: "markdown",
    content: "<at id=ou_a></at>",
  });
  expect(() => teamCard({ body, mention: "all" })).toThrow();
});
