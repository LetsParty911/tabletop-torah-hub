import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { trackFp, trackCtaClick } from "@/lib/first-party-analytics";
import { trackEvent } from "@/lib/analytics";
import { SharePublicationButton } from "./SharePublicationButton";
import { BackToTop } from "./BackToTop";
import { ParshaIntroCard } from "./ParshaIntroCard";

vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), trackCtaClick: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const read = (p: string) => readFileSync(p, "utf8");
const intro = { refs: "Exodus 1:1", theme: "Theme text", question: "Question?", whatHappens: "Happens", forFamilies: "Families" } as never;

describe("P30 F2: share placement", () => {
  it("records placement with WhatsApp share_click and the GA4 event", () => {
    vi.stubGlobal("open", vi.fn());
    render(<SharePublicationButton pdfId="p1" title="Parsha Q&A" parsha="Shemos" placement="archive" />);
    fireEvent.click(screen.getAllByRole("button", { name: /Share/i })[0]!);
    expect(trackFp).toHaveBeenCalledWith("share_click", expect.objectContaining({ metadata: { share_method: "whatsapp", placement: "archive" } }));
    expect(trackEvent).toHaveBeenCalledWith("share_whatsapp", expect.objectContaining({ placement: "archive" }));
  });
  it("records placement with copy_link share_click", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    render(<SharePublicationButton pdfId="p1" title="Parsha Q&A" placement="pdf_viewer" variant="inline" />);
    fireEvent.click(screen.getByRole("button", { name: /copy/i }));
    await waitFor(() => expect(trackFp).toHaveBeenCalledWith("share_click", expect.objectContaining({ metadata: { share_method: "copy_link", placement: "pdf_viewer" } })));
  });
  it("leaves metadata unchanged when no placement is given", () => {
    vi.stubGlobal("open", vi.fn());
    render(<SharePublicationButton pdfId="p1" title="T" />);
    fireEvent.click(screen.getAllByRole("button", { name: /Share/i })[0]!);
    expect(trackFp).toHaveBeenCalledWith("share_click", expect.objectContaining({ metadata: { share_method: "whatsapp" } }));
  });
  it("every public SharePublicationButton passes a placement", () => {
    for (const [file, placement] of [["src/routes/index.tsx", "homepage_weekly"], ["src/routes/archive.tsx", "archive"], ["src/routes/view.$id.tsx", "pdf_viewer"], ["src/components/ReadingCollectionView.tsx", "reading_library_item"]]) {
      const src = read(file!);
      const uses = src.split("<SharePublicationButton").slice(1).map(s => s.split("/>")[0]!);
      expect(uses.length).toBeGreaterThan(0);
      for (const u of uses) expect(u).toContain(`placement="${placement}"`);
    }
  });
});

describe("P30 F3: cta_click", () => {
  it("back to top records its placement", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("scrollTo", vi.fn());
    render(<BackToTop collectionId="x" placement="archive" />);
    fireEvent.click(screen.getAllByRole("button", { name: /Back to top/i, hidden: true })[0]!);
    expect(trackCtaClick).toHaveBeenCalledWith("back_to_top", "archive");
  });
  it("read more and read less record expand and collapse", () => {
    render(<ParshaIntroCard intro={intro} label="Parshas Shemos" compactOnPhone placement="homepage" />);
    fireEvent.click(screen.getByRole("button", { name: "Read more" }));
    fireEvent.click(screen.getByRole("button", { name: "Read less" }));
    expect(trackCtaClick).toHaveBeenNthCalledWith(1, "read_more", "homepage", { action: "expand" });
    expect(trackCtaClick).toHaveBeenNthCalledWith(2, "read_more", "homepage", { action: "collapse" });
  });
  it("the details summary records one event per tap", () => {
    render(<ParshaIntroCard intro={intro} label="Parshas Shemos" placement="parsha_page" />);
    fireEvent.click(screen.getByText("What happens, and why it matters to families"));
    expect(trackCtaClick).toHaveBeenCalledTimes(1);
    expect(trackCtaClick).toHaveBeenCalledWith("parsha_intro_details", "parsha_page", { action: "expand" });
  });
  it("homepage sponsor and About links, and both placements of intro and back to top, are wired", () => {
    const index = read("src/routes/index.tsx");
    expect(index).toMatch(/to="\/about" onClick=\{\(\) => trackCtaClick\("more_about_us", "homepage"/);
    expect(index).toMatch(/to="\/contact" hash="contact-form" onClick=\{\(\) => trackCtaClick\("sponsor_week", "homepage"/);
    expect(index).toContain('placement="homepage" />');
    expect(read("src/routes/archive.tsx")).toContain('<BackToTop collectionId="archive-results" placement="archive" />');
    expect(read("src/routes/parsha.$slug.tsx")).toContain('placement="parsha_page"');
  });
  it("cta_click is allowed on the server, typed on the client, sent immediately", () => {
    expect(read("src/routes/api/events.ts").split("ALLOWED_EVENTS = new Set([")[1]!.split("]);")[0]).toContain('"cta_click"');
    const client = read("src/lib/first-party-analytics.ts");
    expect(client.split("export type FpEventName =")[1]!.split(";")[0]).toContain('"cta_click"');
    expect(client.split("const IMMEDIATE")[1]!.split("]);")[0]).toContain('"cta_click"');
  });
  it("cta_click does not count as meaningful intent or deliberate action", () => {
    for (const f of ["src/lib/human-sessions.ts", "src/lib/notifications/core.ts", "src/lib/seven-week-audience.ts", "src/lib/install-calendar-report.ts"]) expect(read(f)).not.toContain("cta_click");
  });
});

describe("P30 F1: no page_view on hash-only change", () => {
  it("PageViewTracker depends on pathname and query, not the full href", () => {
    const root = read("src/routes/__root.tsx");
    const body = root.split("function PageViewTracker()")[1]!.split("function SiteNav")[0]!;
    expect(body).toContain("s.location.searchStr");
    expect(body).not.toContain("s.location.href");
    expect(body).toContain("}, [pathname, searchStr]);");
  });
});
