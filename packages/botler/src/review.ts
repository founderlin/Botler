import type { MeetingReview } from "@pibot/botler-contract";

// Intentionally narrow: the decision is only valid for explicitly comparable body dimensions.
// Never infer the owner of a shoot, or that a downstream milestone has already slipped.
export function reviewMeetings(records: (string | null)[]): MeetingReview {
  const active = records
    .filter((value): value is string => value !== null)
    .map((value) => value.normalize("NFKC"));
  const sample = (text: string) =>
    /(?:A\s*样机|prototype\s*A|sample\s*A)\s*[-·,，]?\s*R2(?!\d)/i.test(text) &&
    !/(?:B\s*样机|prototype\s*B|sample\s*B|\bR(?!2\b)\d+)/i.test(text);
  const drawing = active.some(
    (s) =>
      sample(s) &&
      /冻结后.{0,15}出图|drawings?.{0,56}(?:freeze|frozen)|freeze.{0,56}drawings?/i.test(s),
  );
  const shoot = active.some(
    (s) =>
      sample(s) && /DEMO/i.test(s) && /(实拍|拍摄|shoot)/i.test(s) && /冻结|freeze|frozen/i.test(s),
  );
  const assess = (
    result: MeetingReview["result"],
    depth: number | null = null,
    limit: number | null = null,
  ): MeetingReview => ({
    result,
    depth,
    limit,
    delta: depth !== null && limit !== null ? Math.round((depth - limit) * 1000) / 1000 : null,
    drawing,
    shoot,
  });
  if (active.length !== 3) return assess("revoked");
  const size = active.filter((s) => /\bC1\b/i.test(s) && /机身深|body depth/i.test(s));
  const space = active.filter(
    (s) => /上限|最多|最大|limit|maximum|max\b/i.test(s) && /机身|安装|body|mount/i.test(s),
  );
  const body = size[0],
    mount = space[0];
  if (size.length !== 1 || space.length !== 1 || !body || !mount || body === mount)
    return assess("uncertain");
  if (!sample(body) || !sample(mount)) return assess("mismatch");
  const measure = (text: string) => {
    if (
      !/不含接头|接头另计|不计接头|(?:excluding|excludes?|without) (?:the )?connector|connector (?:extra|separate)/i.test(
        text,
      )
    )
      return null;
    if (/(?:含接头|包括接头|including (?:the )?connector)/i.test(text.replaceAll("不含接头", "")))
      return null;
    const values = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:mm\b|毫米|mm(?=[\u3400-\u9fff]))/gi)];
    if (values.length !== 1 || !values[0]) return null;
    const number = Number(values[0][1]);
    return number > 0 && number < 10000 ? number : null;
  };
  const depth = measure(body),
    limit = measure(mount);
  if (depth === null || limit === null) return assess("uncertain");
  return assess(depth > limit ? "gap" : "fits", depth, limit);
}
