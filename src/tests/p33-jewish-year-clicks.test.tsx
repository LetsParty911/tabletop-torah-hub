import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), getVisitorId: () => "v", getSessionId: () => "s" }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/hooks/use-publication-impression", () => ({ usePublicationImpression: () => ({ current: null }) }));
import { trackFp } from "@/lib/first-party-analytics";
import { PublicationCardTracker } from "@/components/PublicationCardTracker";
import { SharePublicationButton, analyticsJewishYear } from "@/components/SharePublicationButton";
import { DownloadToPrintButton } from "@/components/DownloadToPrintButton";

const S87 = "11111111-1111-4111-8111-111111111111";
const S88 = "22222222-2222-4222-8222-222222222222";
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe("P33 publication clicks carry jewish_year", () => {
  it("card clicks report the card's own year, so Shemos 5787 and 5788 stay apart", () => {
    render(<>
      <PublicationCardTracker publication_id={S87} publication_title="Shemos A" parsha="Shemos" jewish_year={5787}><a href={`/view/${S87}`}>5787</a></PublicationCardTracker>
      <PublicationCardTracker publication_id={S88} publication_title="Shemos A" parsha="Shemos" jewish_year={5788}><a href={`/view/${S88}`}>5788</a></PublicationCardTracker>
    </>);
    fireEvent.click(screen.getByText("5787"));
    fireEvent.click(screen.getByText("5788"));
    expect(trackFp).toHaveBeenNthCalledWith(1, "publication_click", expect.objectContaining({ publication_id: S87, jewish_year: 5787 }));
    expect(trackFp).toHaveBeenNthCalledWith(2, "publication_click", expect.objectContaining({ publication_id: S88, jewish_year: 5788 }));
  });

  it("share clicks emit jewish_year from jewishYear without changing what screen readers hear", () => {
    vi.stubGlobal("open", vi.fn());
    render(<SharePublicationButton pdfId={S88} title="Shemos A" parsha="Shemos" jewishYear={5788} />);
    const share = screen.getByRole("button", { name: "Share on WhatsApp: Shemos A, Parshas Shemos" });
    fireEvent.click(share);
    expect(trackFp).toHaveBeenCalledWith("share_click", expect.objectContaining({ publication_id: S88, jewish_year: 5788, metadata: { share_method: "whatsapp" } }));
  });

  it("copy-link shares use the archive's year prop when no jewishYear is given", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    render(<SharePublicationButton pdfId={S87} title="Shemos A" parsha="Shemos" year={5787} />);
    fireEvent.click(screen.getByRole("button", { name: /Copy link/ }));
    await waitFor(() => expect(trackFp).toHaveBeenCalledWith("share_click", expect.objectContaining({ jewish_year: 5787, metadata: { share_method: "copy_link" } })));
  });

  it("never invents a year", () => {
    expect(analyticsJewishYear(null, null)).toBeNull();
    expect(analyticsJewishYear(undefined, "5788")).toBe(5788);
    expect(analyticsJewishYear(undefined, "Shemos")).toBeNull();
    expect(analyticsJewishYear(0, 5787.5)).toBeNull();
    expect(analyticsJewishYear(5787, 5788)).toBe(5787);
  });

  it("Brief Insights Open PDF passes its edition year", () => {
    render(<DownloadToPrintButton href={`/view/${S88}/pdf`} publicationId={S88} publicationTitle="Brief" parsha="Shemos" jewishYear={5788} />);
    fireEvent.click(screen.getByRole("link", { name: /Open/ }));
    expect(trackFp).toHaveBeenCalledWith("publication_click", expect.objectContaining({ publication_id: S88, jewish_year: 5788 }));
  });
});
