import { describe, expect, it } from "vitest";
import { summarizePdfReachByDevice } from "./pdf-device-reach";

const row = (event_name: string, session_id: string, metadata: Record<string, unknown> = {}) => ({ event_name, session_id, metadata });

describe("summarizePdfReachByDevice", () => {
  it("counts a phone visit sent to a PDF by redirect as reaching a PDF without a viewer load", () => {
    const result = summarizePdfReachByDevice(
      [{ id: "m1", device: "mobile" }, { id: "m2", device: "mobile" }, { id: "d1", device: "desktop" }],
      [
        row("pdf_route_result", "m1", { http_status: 302, outcome: "redirect_issued" }),
        row("pdf_open", "d1"),
      ],
      new Set(["m1"]),
    );
    expect(result).toEqual([
      { device: "mobile", sessions: 2, attemptedOpen: 1, sentToPdf: 1, viewerLoaded: 0, reachedPdf: 1 },
      { device: "desktop", sessions: 1, attemptedOpen: 0, sentToPdf: 0, viewerLoaded: 1, reachedPdf: 1 },
    ]);
  });

  it("counts a visit with both a redirect and a viewer load once, and repeats once", () => {
    const [desktop] = summarizePdfReachByDevice(
      [{ id: "d1", device: "desktop" }],
      [
        row("pdf_route_result", "d1", { http_status: 302 }),
        row("pdf_route_result", "d1", { http_status: 302 }),
        row("pdf_open", "d1"),
      ],
      new Set(["d1"]),
    );
    expect(desktop).toMatchObject({ sentToPdf: 1, viewerLoaded: 1, reachedPdf: 1 });
  });

  it("ignores failed routes and rows from visits that were not kept", () => {
    const [mobile] = summarizePdfReachByDevice(
      [{ id: "m1", device: "mobile" }],
      [
        row("pdf_route_result", "m1", { http_status: 404, outcome: "not_found" }),
        row("pdf_route_result", "excluded", { http_status: 302 }),
      ],
      new Set(),
    );
    expect(mobile).toMatchObject({ sessions: 1, sentToPdf: 0, reachedPdf: 0 });
  });
});
