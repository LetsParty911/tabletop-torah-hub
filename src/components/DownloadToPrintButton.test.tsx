import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/first-party-analytics", () => ({
  trackFp: track,
  getSessionId: () => "session-abc123",
  getVisitorId: () => "visitor-abc123",
}));
import { DownloadToPrintButton } from "./DownloadToPrintButton";

const ID = "16c4aa36-b60c-4801-9edb-49eece0cfcb0";
afterEach(() => { cleanup(); track.mockClear(); });

function renderReader() {
  render(<DownloadToPrintButton href={`/view/${ID}/pdf`} publicationId={ID} showDownload publicationTitle="Against All Odds" parsha="Vayishlach" labelYear={5787} />);
}

describe("reader PDF actions share one action ID with the server route", () => {
  it("Download PDF sends download with metadata.action_id equal to the link's ?a= and the catalogue year", () => {
    renderReader();
    const link = screen.getByRole("link", { name: /download/i }) as HTMLAnchorElement;
    fireEvent.click(link);
    const url = new URL(link.href, "https://x.test");
    expect(url.pathname).toBe(`/view/${ID}/download`);
    expect(url.searchParams.get("s")).toBe("session-abc123");
    expect(url.searchParams.get("v")).toBe("visitor-abc123");
    expect(track).toHaveBeenCalledTimes(1);
    const [name, payload] = track.mock.calls[0]!;
    expect(name).toBe("download");
    expect(payload.metadata.action_id).toBe(url.searchParams.get("a"));
    expect(payload.metadata.action).toBe("download");
    expect(payload.jewish_year).toBe(5787);
    expect(payload.parsha).toBe("Vayishlach");
  });

  it("Open PDF stays a separate open_pdf click with its own action ID", () => {
    renderReader();
    fireEvent.click(screen.getByRole("link", { name: /download/i }));
    const read = screen.getByRole("link", { name: /^Open PDF in a new tab/i }) as HTMLAnchorElement;
    expect(read.textContent?.trim()).toBe("Open PDF");
    expect(read.getAttribute("target")).toBe("_blank");
    fireEvent.click(read);
    const [name, payload] = track.mock.calls[1]!;
    expect(name).toBe("publication_click");
    expect(payload.metadata.action).toBe("open_pdf");
    expect(new URL(read.href, "https://x.test").pathname).toBe(`/view/${ID}/pdf`);
    expect(payload.metadata.action_id).toBe(new URL(read.href, "https://x.test").searchParams.get("a"));
    expect(payload.metadata.action_id).not.toBe(track.mock.calls[0]![1].metadata.action_id);
  });

  it("keeps three distinct reader PDF actions and expandable native viewer instructions", () => {
    renderReader();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    expect(screen.getByRole("link", { name: /^Open PDF to print in a new tab/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Open PDF in a new tab/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /download/i })).toBeTruthy();
    const help = screen.getByText("Saving or printing on iPhone or iPad?");
    expect(help.closest("details")?.open).toBe(false);
    expect(screen.getByText(/tap Share, then choose Save to Files or Print/i)).toBeTruthy();
    expect(track).not.toHaveBeenCalled();
  });

  it("records reader print intent without creating an open or download event", () => {
    renderReader();
    const print = screen.getByRole("link", { name: /^Open PDF to print in a new tab/i }) as HTMLAnchorElement;
    expect(print.textContent?.trim()).toBe("Open to print");
    expect(print.target).toBe("_blank");
    fireEvent.click(print);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("print_click", expect.objectContaining({
      publication_id: ID, publication_title: "Against All Odds", parsha: "Vayishlach", jewish_year: 5787,
      metadata: { action: "print", entry_point: "reader_print_button" },
    }));
    expect(new URL(print.href).pathname).toBe(`/view/${ID}/pdf`);
    expect(new URL(print.href).search).toBe("");
  });

  it("keeps one primary Open PDF action plus separate print intent on a collection card", () => {
    const onRead = vi.fn();
    render(<DownloadToPrintButton href={`/view/${ID}/pdf`} publicationId={ID} publicationTitle="Against All Odds" onClick={onRead} />);
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /^Open PDF in a new tab/i }).textContent?.trim()).toBe("Open PDF");
    expect(screen.queryByRole("link", { name: /^Download PDF/i })).toBeNull();
    expect(screen.queryByText(/Saving or printing on iPhone or iPad/i)).toBeNull();
    const print = screen.getByRole("link", { name: /^Open PDF to print in a new tab/i });
    fireEvent.click(print);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("print_click", expect.objectContaining({
      publication_id: ID, metadata: { action: "print", entry_point: "collection_print_button" },
    }));
    expect(onRead).not.toHaveBeenCalled();
  });

  it("preserves the printable PDF link when analytics fails", () => {
    renderReader();
    track.mockImplementationOnce(() => { throw new Error("offline"); });
    const print = screen.getByRole("link", { name: /^Open PDF to print in a new tab/i }) as HTMLAnchorElement;
    expect(fireEvent.click(print)).toBe(true);
    expect(new URL(print.href).pathname).toBe(`/view/${ID}/pdf`);
  });

  it("does not show print for an unidentified publication", () => {
    render(<DownloadToPrintButton href="/some-pdf.pdf" />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /^Open PDF to print/i })).toBeNull();
  });
});
