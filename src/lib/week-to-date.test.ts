import { expect, it } from "vitest";
import { weekToDatePair } from "./admin-reports";

it("matches P44 across the year boundary", () => {
  const pair = weekToDatePair(new Date("2027-01-01T21:36Z"));
  expect(pair.current.start).toBe("2026-12-27T05:00:00.000Z");
  expect(pair.previous).toEqual({start:"2026-12-20T05:00:00.000Z",end:"2026-12-25T21:36:00.000Z"});
});
it("omits a zero length comparison and never overlaps spring weeks", () => {
  expect(weekToDatePair(new Date("2026-03-15T04:00Z")).previous).toBeNull();
  expect(weekToDatePair(new Date("2026-03-22T03:59Z")).previous).toBeNull();
});
it("preserves elapsed time over fall DST", () => {
  const pair = weekToDatePair(new Date("2026-11-06T21:36Z"));
  expect(pair.previous?.end).toBe("2026-10-30T21:36:00.000Z");
});
