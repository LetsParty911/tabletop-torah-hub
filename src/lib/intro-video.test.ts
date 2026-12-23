import { beforeEach, describe, expect, it } from "vitest";
import { accumulateWatched, claimOncePerSession, isGenuineCompletion, reachedMilestones } from "./intro-video";

describe("introduction video tracking rules", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("counts only real playback, not seeks or backward jumps", () => {
    expect(accumulateWatched(10, 10, 10.25)).toBeCloseTo(10.25);
    expect(accumulateWatched(10, 10, 80)).toBe(10);
    expect(accumulateWatched(10, 50, 20)).toBe(10);
  });

  it("reports 25/50/75 only when that share was played", () => {
    expect(reachedMilestones(22, 90)).toEqual([]);
    expect(reachedMilestones(22.5, 90)).toEqual(["progress_25"]);
    expect(reachedMilestones(46, 90)).toEqual(["progress_25", "progress_50"]);
    expect(reachedMilestones(70, 90)).toEqual(["progress_25", "progress_50", "progress_75"]);
    expect(reachedMilestones(70, 0)).toEqual([]);
    expect(reachedMilestones(70, Number.NaN)).toEqual([]);
  });

  it("does not call a skipped-to-the-end video complete", () => {
    expect(isGenuineCompletion(5, 90)).toBe(false);
    expect(isGenuineCompletion(85, 90)).toBe(true);
  });

  it("reports each action once per browser session, across reopenings", () => {
    const first = new Set<string>();
    expect(claimOncePerSession("start", first)).toBe(true);
    expect(claimOncePerSession("start", first)).toBe(false);
    expect(claimOncePerSession("start", new Set<string>())).toBe(false);
    expect(claimOncePerSession("progress_25", new Set<string>())).toBe(true);
  });
});
