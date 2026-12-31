import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import PdfHeadlineNumbers from "./PdfHeadlineNumbers";
import { etWindowLabel } from "./CountedPdfOpens";
import { summarizePdfDeliveryStages } from "@/lib/pdf-delivery-stages";

afterEach(cleanup);

const tap = (sid: string, a: string) => ({
  event_name: "publication_click",
  event_id: `t-${a}`,
  session_id: sid,
  visitor_id: `v-${sid}`,
  publication_id: "p1",
  metadata: { action: "open_pdf", action_id: a },
});
const redirect = (sid: string, a: string) => ({
  event_name: "pdf_route_result",
  event_id: `pdf-outcome-${a}`,
  session_id: sid,
  visitor_id: `v-${sid}`,
  publication_id: "p1",
  metadata: { action_id: a, http_status: 302 },
});

describe("PDF headline numbers", () => {
  it("shows Open PDF taps and successful redirects as two separate numbers, never added", () => {
    const stages = summarizePdfDeliveryStages(
      [
        { id: "s1", device: "mobile", source: "WhatsApp", visitorId: "v-s1" },
        { id: "s2", device: "desktop", source: "Direct", visitorId: "v-s2" },
      ],
      // 3 taps (one repeated record of the same action), 2 with a redirect, plus 1 redirect with no tap
      [
        tap("s1", "a1"),
        tap("s1", "a1"),
        redirect("s1", "a1"),
        tap("s1", "a2"),
        tap("s2", "a3"),
        redirect("s2", "a3"),
        redirect("s2", "a9"),
      ],
      new Set(),
    );
    render(
      <PdfHeadlineNumbers
        totals={stages.totals}
        windowLabel="Dec 30, 12:00 AM – Dec 31, 4:25 AM ET"
      />,
    );
    expect(screen.getByTestId("headline-open-pdf-taps").textContent).toBe("3");
    expect(screen.getByTestId("headline-successful-redirects").textContent).toBe("3");
    expect(
      screen.getByText(/2 of 3 taps had one · 1 with no recorded tap \(not added\)/),
    ).toBeTruthy();
    expect(screen.getByText(/Dec 31, 4:25 AM ET/)).toBeTruthy();
  });

  it("a Download PDF press with its redirect never inflates the Open PDF match", () => {
    const stages = summarizePdfDeliveryStages(
      [{ id: "d", device: "desktop", source: "Direct", visitorId: "v-d" }],
      [
        tap("d", "o1"),
        {
          event_name: "download",
          event_id: "dl",
          session_id: "d",
          visitor_id: "v-d",
          publication_id: "p1",
          metadata: { action: "download", action_id: "d1" },
        },
        {
          event_name: "download_served",
          event_id: "served-d1",
          session_id: "d",
          visitor_id: "v-d",
          publication_id: "p1",
          metadata: { action_id: "d1" },
        },
      ],
      new Set(),
    );
    render(<PdfHeadlineNumbers totals={stages.totals} />);
    expect(screen.getByText(/0 of 1 taps had one/)).toBeTruthy();
  });

  it("only counts visits the report keeps (internal/test visits are already removed upstream)", () => {
    const stages = summarizePdfDeliveryStages(
      [{ id: "kept", device: "mobile", source: "Direct", visitorId: "v-kept" }],
      [tap("kept", "k1"), tap("darka-test", "x1"), redirect("darka-test", "x1")],
      new Set(),
    );
    render(<PdfHeadlineNumbers totals={stages.totals} />);
    expect(screen.getByTestId("headline-open-pdf-taps").textContent).toBe("1");
    expect(screen.getByTestId("headline-successful-redirects").textContent).toBe("0");
  });

  it("labels the report window in New York time", () => {
    expect(etWindowLabel("2026-12-31T05:00:00.000Z", "2026-12-31T09:25:00.000Z")).toBe(
      "Dec 31, 12:00 AM – Dec 31, 4:25 AM ET",
    );
    expect(etWindowLabel("bad", "2026-12-31T09:25:00.000Z")).toBeUndefined();
  });
});
