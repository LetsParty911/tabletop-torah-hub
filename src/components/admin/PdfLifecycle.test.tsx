// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import PdfLifecycle from "./PdfLifecycle";
import { buildPdfLifecycle } from "@/lib/pdf-lifecycle";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe("P42 PdfLifecycle panel", () => {
  it("shows redirects as being sent to the file, never as reads, and counts a retried action once", () => {
    const t = "2027-01-01T15:00:00.000Z";
    const rows = [
      { event_name: "publication_click", occurred_at: t, session_id: "s1", visitor_id: "v1", publication_id: "p1", user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", metadata: { action: "open_pdf", action_id: "a1" } },
      { event_name: "publication_click", occurred_at: t, session_id: "s1", visitor_id: "v1", publication_id: "p1", user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", metadata: { action: "open_pdf", action_id: "a1" } },
      { event_name: "pdf_route_result", occurred_at: t, session_id: "s1", visitor_id: "v1", publication_id: "p1", user_agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", metadata: { outcome: "redirect_issued", action_id: "a1" } },
    ];
    const lifecycle = buildPdfLifecycle(rows as any);
    const el = document.createElement("div");
    act(() => createRoot(el).render(<PdfLifecycle lifecycle={lifecycle} />));
    const text = el.textContent ?? "";
    expect(text).toContain("redirect, not a read");
    expect(text).toContain("iPhone");
    expect(text).not.toContain("PDFs read");
    expect(lifecycle.raw.open_attempt).toBe(1);
  });
});
