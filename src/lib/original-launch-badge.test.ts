import { describe, expect, it } from "vitest";
import { originalLaunchBadge } from "./original-launch-badge";
import { PARSHA_IN_PICTURES_PUBLICATION_ID as P } from "./tftt-originals";

const ed = (parsha_key: string, jewish_year = 5787, publication_id: string | null = P) => ({ publication_id, parsha_key, jewish_year });
const all = [ed("Vayeishev"), ed("Mikeitz"), ed("Vayigash"), ed("Vayechi")];

describe("NEW badge for new original series", () => {
  it("shows NEW on exactly the first three published editions", () => {
    expect(all.map((r) => originalLaunchBadge(r, null, all))).toEqual(["NEW", "NEW", "NEW", null]);
  });
  it("removes a stale stored NEW from the fourth edition but keeps other badges", () => {
    expect(originalLaunchBadge(all[3]!, "NEW", all)).toBeNull();
    expect(originalLaunchBadge(all[3]!, "Corrected", all)).toBe("Corrected");
  });
  it("leaves third-party rows untouched", () => {
    expect(originalLaunchBadge(ed("Vayechi", 5787, "third"), "NEW", all)).toBe("NEW");
  });
});
