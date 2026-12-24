import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ track: vi.fn(), getPdfById: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: mocks.track }));
vi.mock("@/integrations/supabase/api.functions", () => ({ getPdfById: mocks.getPdfById }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a>,
}));

import { ShabbosTable, TableChoice, useShabbosTable } from "./ShabbosTable";
import { TABLE_KEY_V1, TABLE_KEY_V2 } from "@/lib/shabbos-table-store";

const lastWeek = [
  { id: "a", title: "Ramban Pearls", page_count: 2 },
  { id: "b", title: "Parsha Puzzles", page_count: 1 },
];
const thisWeek = [
  { id: "c", title: "In the Margins", page_count: 3 },
  { id: "d", title: "Chizkuni", page_count: 1 },
];

function Harness({ week, issues }: { week: string; issues: typeof thisWeek }) {
  const table = useShabbosTable(
    week,
    issues,
    week === "vayigash-5787" ? "Vayigash 5787" : "Vayechi 5787",
  );
  return (
    <>
      {issues.map((issue) => (
        <TableChoice key={issue.id} table={table} id={issue.id} title={issue.title} />
      ))}
      <ShabbosTable table={table} edition="Vayechi 5787" />
    </>
  );
}
const choose = (title: string) =>
  fireEvent.click(screen.getByRole("button", { name: `My Shabbos Table: ${title}` }));
const openTable = () =>
  fireEvent.click(screen.getByRole("button", { name: /^My Shabbos Table(?: \(\d+\))?$/ }));
const stored = () =>
  JSON.parse(localStorage.getItem(TABLE_KEY_V2)!).lists as Array<{
    week: string;
    items: Array<{ id: string }>;
  }>;
const idsFor = (week: string) =>
  stored()
    .find((l) => l.week === week)
    ?.items.map((i) => i.id);

beforeEach(() => {
  localStorage.clear();
  mocks.track.mockClear();
  mocks.getPdfById.mockReset();
});
afterEach(cleanup);

describe("My Shabbos Table persistence", () => {
  it("keeps last week's list through a new week, a new selection and a reload", () => {
    const first = render(<Harness week="vayigash-5787" issues={lastWeek} />);
    choose("Ramban Pearls");
    choose("Parsha Puzzles");
    first.rerender(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    expect(idsFor("vayigash-5787")).toEqual(["a", "b"]);
    expect(idsFor("vayechi-5787")).toEqual(["c"]);
    first.unmount();

    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    openTable();
    expect(screen.getByText("Earlier weeks (1)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Vayigash 5787/ }));
    const link = screen.getByRole("link", { name: "Ramban Pearls" });
    expect(link.getAttribute("href")).toBe("/view/a");
    expect(screen.getAllByRole("button", { name: /Prepare PDF to print/ })).toHaveLength(2);
  });

  it("shows a list saved by the earlier format and looks up its titles", async () => {
    localStorage.setItem(TABLE_KEY_V1, JSON.stringify({ week: "vayigash-5787", ids: ["a"] }));
    mocks.getPdfById.mockResolvedValue({ pdf: { title: "Ramban Pearls", page_count: 2 } });
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    openTable();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Vayigash 5787/ }));
    });
    expect(mocks.getPdfById).toHaveBeenCalledWith({ data: { id: "a" } });
    expect(screen.getByRole("link", { name: "Ramban Pearls" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue browsing" }));
    choose("Chizkuni");
    expect(idsFor("vayigash-5787")).toEqual(["a"]);
  });

  it("keeps a publication that is temporarily missing and lets the reader remove it", () => {
    const view = render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    choose("Chizkuni");
    view.rerender(<Harness week="vayechi-5787" issues={[thisWeek[0]!]} />);
    openTable();
    expect(screen.getByText(/1 saved publication is not available right now/)).toBeTruthy();
    // Changing the list must not silently drop the missing one.
    fireEvent.click(screen.getByRole("button", { name: "Remove In the Margins" }));
    expect(idsFor("vayechi-5787")).toEqual(["d"]);
    view.rerender(<Harness week="vayechi-5787" issues={thisWeek} />);
    expect(screen.getByRole("link", { name: "Chizkuni" })).toBeTruthy();
  });

  it("records where the table was opened from and how many are in it", () => {
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    openTable();
    expect(mocks.track).toHaveBeenCalledWith("my_table_open", {
      metadata: { feature: "shabbos_table", count: 1, placement: "collection_nav" },
    });
  });

  it("undoes Clear", () => {
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    choose("Chizkuni");
    openTable();
    fireEvent.click(screen.getByRole("button", { name: "Clear my table" }));
    expect(idsFor("vayechi-5787")).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(idsFor("vayechi-5787")).toEqual(["c", "d"]);
  });

  it("reorders and keeps the order after a reload", () => {
    const view = render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    choose("Chizkuni");
    openTable();
    fireEvent.click(screen.getByRole("button", { name: "Move Chizkuni up" }));
    view.unmount();
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    openTable();
    const order = within(screen.getByRole("list", { name: "Packet order" }))
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(order).toEqual(["Chizkuni", "In the Margins"]);
  });

  it("picks up a change made in another tab without overwriting it", () => {
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    const other = JSON.parse(localStorage.getItem(TABLE_KEY_V2)!);
    other.lists[0].items.push({ id: "d" });
    localStorage.setItem(TABLE_KEY_V2, JSON.stringify(other));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: TABLE_KEY_V2 }));
    });
    expect(screen.getByRole("button", { name: "My Shabbos Table (2)" })).toBeTruthy();
  });

  it("explains damaged data and still works", () => {
    localStorage.setItem(TABLE_KEY_V2, "{broken");
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    openTable();
    expect(screen.getByText(/couldn’t be read/)).toBeTruthy();
    expect(screen.getByText(/saved on this device/)).toBeTruthy();
    expect(idsFor("vayechi-5787")).toEqual(["c"]);
  });

  it("keeps working for the visit when storage is refused", () => {
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    choose("Chizkuni");
    openTable();
    expect(screen.getByText(/Storage is unavailable/)).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Packet order" })).getAllByRole("link"),
    ).toHaveLength(2);
    refuse.mockRestore();
  });
});
