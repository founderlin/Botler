import type { TeamCard } from "@pibot/botler-contract";
import { z } from "zod";

const memberId = z.string().regex(/^ou_[\w-]+$/);
const page = z.object({
  code: z.literal(0),
  data: z.object({
    has_more: z.boolean(),
    page_token: z.string().max(4096).optional(),
    items: z.array(z.object({ member_id: memberId, name: z.string().max(200).nullish() })).max(100),
  }),
});
export async function teamMembers(group: string, get: (path: string) => Promise<unknown>) {
  const members = new Map<string, string>();
  const params = new URLSearchParams({ member_id_type: "open_id", page_size: "100" });
  for (let i = 0; i < 5; i++) {
    const { data } = page.parse(
      await get("/open-apis/im/v1/chats/" + encodeURIComponent(group) + "/members?" + params),
    );
    for (const item of data.items) members.set(item.member_id, item.name?.trim() || item.member_id);
    if (!data.has_more) return [...members].map(([id, name]) => ({ id, name }));
    if (!data.page_token) break;
    params.set("page_token", data.page_token);
  }
  // A partial list could turn a duplicate display name into a false unique match.
  throw Error("incomplete_members");
}
export function teamCard(card: TeamCard) {
  return {
    config: { wide_screen_mode: true, enable_forward: false },
    elements: [
      ...(card.mention
        ? [{ tag: "markdown", content: "<at id=" + memberId.parse(card.mention) + "></at>" }]
        : []),
      // Text coming from history, a member or the model can never manufacture a mention.
      { tag: "div", text: { tag: "plain_text", content: card.body } },
      ...(card.buttons ?? []).map((row) => ({
        tag: "action",
        actions: row.map(({ label, data }) => ({
          tag: "button",
          text: { tag: "plain_text", content: label },
          value: { pibot_action: data },
        })),
      })),
    ],
  };
}
