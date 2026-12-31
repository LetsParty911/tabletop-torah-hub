import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/first-party-analytics", () => ({ trackFp: () => {} }));
const prepareTable = vi.fn(async () => ({ blob: new Blob(["%PDF"], { type: "application/pdf" }), pages: 3 }));
vi.mock("@/lib/shabbos-table", async (original) => ({ ...(await original<typeof import("@/lib/shabbos-table")>()), prepareTable: (...a: unknown[]) => prepareTable(...(a as [])) }));

import { ShabbosTable, TableChoice, TableReview, type Table } from "@/components/ShabbosTable";

afterEach(() => { cleanup(); vi.useRealTimers(); prepareTable.mockClear(); });
const items = [{ id: "a", title: "Sheet A", page_count: 1 }, { id: "b", title: "Sheet B", page_count: 2 }];

describe("picks feedback (P25)", () => {
  it("review bar keeps its count and adds a Print shortcut", () => {
    const openToPrint = vi.fn();
    render(<TableReview table={{ items, reviewDismissed: false, setOpen: () => {}, dismissReview: () => {}, openToPrint } as unknown as Table} />);
    expect(screen.getByText("2 selected · 3 pages").getAttribute("aria-live")).toBe("polite");
    fireEvent.click(screen.getByRole("button", { name: "Print my table: 2 selections as one PDF" }));
    expect(openToPrint).toHaveBeenCalledOnce();
  });
  it("opening from Print starts the print copy at once, only once", async () => {
    URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
    const clearPrintIntent = vi.fn();
    const t = { items, ids: ["a", "b"], open: true, setOpen: () => {}, persistent: true, announcement: "", move: () => {}, toggle: () => {}, clear: () => {}, unavailable: [], earlier: [], returnFocus: { current: null }, printIntent: true, clearPrintIntent } as unknown as Table;
    render(<ShabbosTable table={t} edition="Shemos 5787" />);
    await screen.findByText(/3 pages\)/);
    expect(prepareTable).toHaveBeenCalledOnce();
    expect(clearPrintIntent).toHaveBeenCalledOnce();
  });
  it("shows ✓ Added for as long as it is on the table, with one accessible name", () => {
    vi.useFakeTimers();
    let ids: string[] = [];
    const table = () => ({ ids, toggle: (id: string) => { ids = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]; } }) as unknown as Table;
    const { rerender } = render(<TableChoice table={table()} id="a" title="Sheet A" />);
    const btn = screen.getByRole("button", { name: "Add to My Shabbos Table: Sheet A" });
    fireEvent.click(btn); rerender(<TableChoice table={table()} id="a" title="Sheet A" />);
    expect(btn.textContent).toBe("Added");
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    act(() => { vi.advanceTimersByTime(1700); });
    expect(btn.textContent).toBe("Added");
    fireEvent.click(btn); rerender(<TableChoice table={table()} id="a" title="Sheet A" />);
    expect(btn.textContent).toBe("Add to My Shabbos Table");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });
});
