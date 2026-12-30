import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const track = vi.fn();
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: (...args: unknown[]) => track(...args) }));
vi.mock("@/lib/shabbos-table", async (original) => ({
  ...(await original<typeof import("@/lib/shabbos-table")>()),
  prepareTable: vi.fn(async () => ({ blob: new Blob(["%PDF"], { type: "application/pdf" }), pages: 4 })),
}));

import { ShabbosTable, type Table } from "@/components/ShabbosTable";

const items = [{ id: "a", title: "Sheet A", page_count: 4 }];
const table = {
  items, ids: ["a"], open: true, setOpen: () => {}, persistent: true, announcement: "",
  move: () => {}, toggle: () => {}, clear: () => {}, unavailable: [], earlier: [], lists: [],
  // Match the real hook contract; the dialog restores focus on teardown.
  returnFocus: { current: null },
} as unknown as Table;

async function prepare(userAgent: string) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
  render(<ShabbosTable table={table} edition="Vayechi 5787" />);
  fireEvent.click(screen.getByRole("button", { name: "Prepare PDF to print" }));
  await screen.findByText(/4 pages\)/);
  return screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("blob:"));
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:https://torahforthetable.com/test");
  URL.revokeObjectURL = vi.fn();
  track.mockClear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Shabbos Table print copy", () => {
  it("leads with saving the file on Android and still offers opening it", async () => {
    const [first, second] = await prepare("Mozilla/5.0 (Linux; Android 10; K) Chrome/159.0 Mobile Safari/537.36");
    expect(first!.textContent).toContain("Save PDF to print");
    expect(first!.getAttribute("download")).toBe("My Shabbos Table - Vayechi 5787.pdf");
    expect(first!.getAttribute("target")).toBeNull();
    expect(second!.textContent).toContain("Open without saving");
    fireEvent.click(first!);
    expect(track.mock.calls.at(-1)?.[1].metadata).toMatchObject({ action: "save", pages: 4 });
  });

  it.each([
    ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1"],
    ["desktop", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0 Safari/537.36"],
  ])("keeps opening first on %s", async (_name, ua) => {
    const [first, second] = await prepare(ua);
    expect(first!.textContent).toContain("Open print copy");
    expect(first!.getAttribute("target")).toBe("_blank");
    expect(second!.getAttribute("download")).toBe("My Shabbos Table - Vayechi 5787.pdf");
  });
});
