import { describe, expect, it } from "vitest";
import { parshaIntroFor } from "./parsha-intros";

describe("parsha intros", () => {
  it("finds the approved Shemos 5787 intro by reading name or slug", () => {
    expect(parshaIntroFor("Shemos", 5787)?.refs).toContain("Exodus 1:1–6:1");
    expect(parshaIntroFor("Parshas Shemos", 5787)?.question).toContain("turned aside to look");
    expect(parshaIntroFor("shemos", 5787)).not.toBeNull();
  });
  it("shows nothing for an unapproved week or another year", () => {
    expect(parshaIntroFor("Va'eira", 5787)).toBeNull();
    expect(parshaIntroFor("Shemos", 5788)).toBeNull();
    expect(parshaIntroFor(null, 5787)).toBeNull();
  });
  it("cites only verses inside the reading's range", () => {
    const intro = parshaIntroFor("Shemos", 5787)!;
    const refs = [...`${intro.whatHappens} ${intro.theme}`.matchAll(/\((\d+):(\d+)/g)].map(m => [Number(m[1]), Number(m[2])]);
    expect(refs.length).toBeGreaterThan(5);
    for (const [ch, v] of refs) expect(ch < 6 || (ch === 6 && v === 1)).toBe(true);
  });
});
