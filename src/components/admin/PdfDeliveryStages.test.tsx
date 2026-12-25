import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import PdfDeliveryStages from "./PdfDeliveryStages";
import { summarizePdfDeliveryStages } from "@/lib/pdf-delivery-stages";

afterEach(cleanup);

const stages = summarizePdfDeliveryStages(
  [{ id: "m1", device: "mobile", source: "WhatsApp", visitorId: "v1" }, { id: "d1", device: "desktop", source: "Direct", visitorId: "v2" }],
  [
    { event_name: "publication_click", event_id: "e1", session_id: "m1", visitor_id: "v1", publication_id: "p1", publication_title: "Parsha Puzzles", metadata: { action: "open_pdf", action_id: "a1" } },
    { event_name: "pdf_route_result", event_id: "pdf-outcome-a1", session_id: "m1", visitor_id: "v1", publication_id: "p1", publication_title: "Parsha Puzzles", metadata: { action_id: "a1", http_status: 302 } },
    { event_name: "pdf_open", event_id: "e2", session_id: "d1", visitor_id: "v2", publication_id: "p1", publication_title: "Parsha Puzzles" },
  ],
  new Set(["v2"]),
);

describe("PdfDeliveryStages", () => {
  it("shows requests, redirects and automatic loads as separate figures and says what cannot be observed", () => {
    render(<PdfDeliveryStages stages={stages} windowStart="2026-12-24T00:00:00Z" />);
    expect(screen.getByText(/Saved files and printing cannot be observed/)).toBeTruthy();
    const row = screen.getByRole("row", { name: /Parsha Puzzles/ });
    expect(within(row).getByText("1 of 1")).toBeTruthy();
  });

  it("switches between publication, device, reader and source breakdowns", () => {
    render(<PdfDeliveryStages stages={stages} windowStart="2026-12-24T00:00:00Z" />);
    fireEvent.click(screen.getByRole("button", { name: "By device" }));
    expect(screen.getByRole("row", { name: /^mobile/ })).toBeTruthy();
    expect(screen.getByRole("row", { name: /^desktop/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New or returning" }));
    expect(screen.getByRole("row", { name: /^New readers/ })).toBeTruthy();
    expect(screen.getByRole("row", { name: /^Returning readers/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "By source" }));
    expect(screen.getByRole("row", { name: /^WhatsApp/ })).toBeTruthy();
  });
});
