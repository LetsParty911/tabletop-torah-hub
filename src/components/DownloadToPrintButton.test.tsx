import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({
  track: vi.fn(),
  identity: { visitorId: "visitor-abc123", sessionId: "session-abc123" },
}));
const track = mocks.track;
vi.mock("@/lib/first-party-analytics", () => ({
  // The old identity getters would return stale values after a cross-tab
  // rotation. The button must only use the actual wire-event identity.
  getSessionId: () => "stale-session",
  getVisitorId: () => "stale-visitor",
  trackFp: (name: string, payload: unknown, onIdentity?: (id: typeof mocks.identity) => void) => {
    mocks.track(name, payload);
    onIdentity?.(mocks.identity);
  },
}));
import { DownloadToPrintButton } from "./DownloadToPrintButton";

const ID = "16c4aa36-b60c-4801-9edb-49eece0cfcb0";
afterEach(() => {
  cleanup(); track.mockClear();
  mocks.identity = { visitorId: "visitor-abc123", sessionId: "session-abc123" };
});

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

  it("records a middle-button open in a new tab once, with the link's own action ID", () => {
    renderReader();
    const read = screen.getByRole("link", { name: /^Open PDF in a new tab/i }) as HTMLAnchorElement;
    fireEvent(read, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
    expect(track).toHaveBeenCalledTimes(1);
    const [name, payload] = track.mock.calls[0]!;
    expect(name).toBe("publication_click");
    expect(payload.metadata.action).toBe("open_pdf");
    expect(payload.metadata.action_id).toBe(new URL(read.href, "https://x.test").searchParams.get("a"));
  });

  it("ignores a right-button press, which opens a menu and not the PDF", () => {
    renderReader();
    const read = screen.getByRole("link", { name: /^Open PDF in a new tab/i }) as HTMLAnchorElement;
    fireEvent(read, new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 2 }));
    expect(track).not.toHaveBeenCalled();
    expect(new URL(read.href, "https://x.test").searchParams.get("a")).toBeNull();
  });

  it("keeps exactly two reader PDF actions and expandable native viewer instructions", () => {
    renderReader();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(screen.getByRole("link", { name: /^Open PDF in a new tab/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /download/i })).toBeTruthy();
    const help = screen.getByText("Saving or printing on iPhone or iPad?");
    expect(help.closest("details")?.open).toBe(false);
    expect(screen.getByText(/tap Share, then choose Save to Files or Print/i)).toBeTruthy();
    expect(track).not.toHaveBeenCalled();
  });

  it("shows only the explicit Open PDF action on a collection card", () => {
    render(<DownloadToPrintButton href={`/view/${ID}/pdf`} publicationId={ID} publicationTitle="Against All Odds" />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /^Open PDF in a new tab/i }).textContent?.trim()).toBe("Open PDF");
    expect(screen.queryByText(/Saving or printing on iPhone or iPad/i)).toBeNull();
  });
});

describe("engagement with a saved Favorites series is labelled, not counted twice", () => {
  const button = <DownloadToPrintButton href={`/view/${ID}/pdf`} publicationId={ID} publicationTitle="Against All Odds" />;

  it("adds the Favorites flags to the one existing click event", () => {
    render(<div data-favorite-series="true" data-favorites-view="true">{button}</div>);
    fireEvent.click(screen.getByRole("link", { name: /^Open PDF in a new tab/i }));
    expect(track).toHaveBeenCalledTimes(1);
    expect(track.mock.calls[0]![1].metadata).toMatchObject({ action: "open_pdf", favorite_series: true, favorites_view: true });
  });

  it("adds nothing for a card that is not a favorite", () => {
    render(<div>{button}</div>);
    fireEvent.click(screen.getByRole("link", { name: /^Open PDF in a new tab/i }));
    const { metadata } = track.mock.calls[0]![1];
    expect(metadata).not.toHaveProperty("favorite_series");
    expect(metadata).not.toHaveProperty("favorites_view");
  });
});

describe("repeat taps on Download are one request", () => {
  const download = () => screen.getByRole("link", { name: /download/i }) as HTMLAnchorElement;
  const actionOf = (link: HTMLAnchorElement) => new URL(link.href, "https://x.test").searchParams.get("a");
  const tap = () => { fireEvent.pointerDown(download()); fireEvent.click(download()); return actionOf(download()); };

  it("reuses the first action ID and sends one event for three quick taps", () => {
    vi.useFakeTimers();
    try {
      renderReader();
      const first = tap();
      vi.advanceTimersByTime(1000);
      mocks.identity = { visitorId: "visitor-abc123", sessionId: "new-session" };
      const second = tap();
      expect(new URL(download().href).searchParams.get("s")).toBe("session-abc123");
      vi.advanceTimersByTime(2000);
      const third = tap();
      expect(first).toBeTruthy();
      expect([second, third]).toEqual([first, first]);
      expect(track).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it("counts a later tap as a new request", () => {
    vi.useFakeTimers();
    try {
      renderReader();
      const first = tap();
      vi.advanceTimersByTime(3500);
      expect(tap()).not.toBe(first);
      expect(track).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("leaves Open PDF clicks alone", () => {
    renderReader();
    const open = screen.getByRole("link", { name: /^Open PDF in a new tab/i });
    fireEvent.click(open);
    fireEvent.click(open);
    expect(track).toHaveBeenCalledTimes(2);
  });
});

describe("TFTT's own save/print help is counted as a press, never blocks", () => {
  it("opening 'Saving or printing on iPhone or iPad?' sends one pdf_options_click with no new personal data; closing sends nothing", () => {
    renderReader();
    const details = screen.getByText(/Saving or printing on iPhone or iPad\?/).closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(track).toHaveBeenCalledTimes(1);
    const [name, payload] = track.mock.calls[0]!;
    expect(name).toBe("pdf_options_click");
    expect(payload).toEqual({ publication_id: ID, publication_title: "Against All Odds", metadata: { action: "save_print_help", placement: "publication_page" } });
    details.open = false;
    fireEvent(details, new Event("toggle"));
    expect(track).toHaveBeenCalledTimes(1);
  });

  it("the help still opens when tracking throws", () => {
    track.mockImplementationOnce(() => { throw new Error("analytics down"); });
    renderReader();
    const details = screen.getByText(/Saving or printing on iPhone or iPad\?/).closest("details") as HTMLDetailsElement;
    details.open = true;
    expect(() => fireEvent(details, new Event("toggle"))).not.toThrow();
    expect(details.open).toBe(true);
  });
});
