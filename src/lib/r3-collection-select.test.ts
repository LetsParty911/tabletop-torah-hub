import { describe, expect, it } from "vitest";
import { selectCollectionReportWindows } from "./admin-reports";

const now = new Date("2026-12-29T15:00:00Z");
const windows = [
  {
    parsha: "shemos",
    key: "shemos:5787",
    start: "2026-12-29T06:35:55Z",
    end: "2026-12-29T15:01:00Z",
  },
  {
    parsha: "vayechi",
    key: "vayechi:5787",
    start: "2026-12-23T10:10:55Z",
    end: "2026-12-29T06:35:55Z",
  },
  {
    parsha: "shemos",
    key: "shemos:5786",
    start: "2026-01-06T12:00:00Z",
    end: "2026-01-13T12:00:00Z",
  },
];

describe("R3 completed-collection selection", () => {
  it("selects by year-safe key", () => {
    const s = selectCollectionReportWindows(windows, "shemos:5786", now);
    expect(s.current?.key).toBe("shemos:5786");
  });
  it("still accepts a parsha label (newest completed of that name)", () => {
    expect(selectCollectionReportWindows(windows, "vayechi", now).current?.key).toBe(
      "vayechi:5787",
    );
    expect(selectCollectionReportWindows(windows, "shemos", now).current?.key).toBe("shemos:5786");
  });
  it("falls back to the newest completed collection for an unknown request", () => {
    expect(selectCollectionReportWindows(windows, "nope", now).current?.key).toBe("vayechi:5787");
  });
});
