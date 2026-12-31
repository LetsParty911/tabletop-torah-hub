import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ track: vi.fn(), getPdfById: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: mocks.track }));
vi.mock("@/integrations/supabase/api.functions", () => ({ getPdfById: mocks.getPdfById }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#x">{children}</a>,
}));

import { ShabbosTable, SharedTableNotice, TableChoice, TableReview, useShabbosTable } from "./ShabbosTable";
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
  fireEvent.click(screen.getByRole("button", { name: `Add to My Shabbos Table: ${title}` }));
const openTable = () =>
  fireEvent.click(screen.getByRole("button", { name: /^Open My Shabbos Table(?: \(\d+\))?$/ }));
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
    expect(screen.getByRole("button", { name: "Open My Shabbos Table (2)" })).toBeTruthy();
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

type StoredTable = { lists: Array<{ week: string; updatedAt: number; items: Array<{ id: string }> }> };
const changeInAnotherTab = (edit: (saved: StoredTable) => void) => {
  const saved = JSON.parse(localStorage.getItem(TABLE_KEY_V2)!);
  edit(saved);
  localStorage.setItem(TABLE_KEY_V2, JSON.stringify(saved));
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: TABLE_KEY_V2 }));
  });
};
const order = () =>
  within(screen.getByRole("list", { name: "Packet order" })).getAllByRole("link").map((a) => a.textContent);

describe("two tabs", () => {
  it("Undo after Clear keeps what another tab added in between", () => {
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    openTable();
    fireEvent.click(screen.getByRole("button", { name: "Clear my table" }));
    changeInAnotherTab((saved) => saved.lists.push({ week: "vayechi-5787", updatedAt: 9, items: [{ id: "d" }] }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(idsFor("vayechi-5787")).toEqual(["c", "d"]);
  });

  it("moves the publication that was tapped even if storage was reordered first", () => {
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    choose("Chizkuni");
    openTable();
    const button = screen.getByRole("button", { name: "Move Chizkuni up" });
    const saved = JSON.parse(localStorage.getItem(TABLE_KEY_V2)!);
    saved.lists[0].items.reverse(); // no storage event yet: the screen is stale
    localStorage.setItem(TABLE_KEY_V2, JSON.stringify(saved));
    fireEvent.click(button);
    expect(idsFor("vayechi-5787")).toEqual(["d", "c"]); // already first: nothing else moves
  });
});

describe("full storage", () => {
  it("keeps unsaved selections when another tab's change arrives, then saves them once there is room", () => {
    render(<Harness week="vayechi-5787" issues={thisWeek} />);
    choose("In the Margins");
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    choose("Chizkuni");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: TABLE_KEY_V2 }));
    });
    expect(screen.getByRole("button", { name: "Open My Shabbos Table (2)" })).toBeTruthy();
    expect(idsFor("vayechi-5787")).toEqual(["c"]);
    refuse.mockRestore();
    choose("Chizkuni");
    choose("Chizkuni");
    expect(idsFor("vayechi-5787")).toEqual(["c", "d"]);
  });
});

describe("a shared list", () => {
  const ID1 = "00000000-0000-4000-8000-000000000001";
  const ID2 = "00000000-0000-4000-8000-000000000002";
  const ID3 = "00000000-0000-4000-8000-000000000003";
  const issues = [
    { id: ID1, title: "Mine One", page_count: 1 },
    { id: ID2, title: "Mine Two", page_count: 1 },
    { id: ID3, title: "From A Friend", page_count: 1 },
  ];
  function Shared() {
    const table = useShabbosTable("vayechi-5787", issues, "Vayechi 5787");
    return (
      <>
        {issues.map((issue) => <TableChoice key={issue.id} table={table} id={issue.id} title={issue.title} />)}
        <SharedTableNotice table={table} />
        <ShabbosTable table={table} edition="Vayechi 5787" />
        <TableReview table={table} />
      </>
    );
  }
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("can still be undone after a reload", () => {
    const first = render(<Shared />);
    choose("Mine One");
    choose("Mine Two");
    first.unmount();
    window.history.replaceState(null, "", `/?table=${ID3}`);
    const second = render(<Shared />);
    fireEvent.click(screen.getByRole("button", { name: "Use this list" }));
    expect(idsFor("vayechi-5787")).toEqual([ID3]);
    second.unmount();

    window.history.replaceState(null, "", "/");
    render(<Shared />);
    openTable();
    expect(screen.getByText("Your list was replaced.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(idsFor("vayechi-5787")).toEqual([ID1, ID2]);
    expect(screen.queryByText("Your list was replaced.")).toBeNull();
  });

  it("links to the publications when the shared list is from another week", async () => {
    mocks.getPdfById.mockImplementation(async ({ data }: { data: { id: string } }) =>
      ({ pdf: data.id.endsWith("9") ? null : { title: "Last Week Sheet", page_count: 2 } }));
    const old = "00000000-0000-4000-8000-000000000008";
    window.history.replaceState(null, "", `/?table=${old}.00000000-0000-4000-8000-000000000009`);
    render(<Shared />);
    const link = await screen.findByRole("link", { name: "Last Week Sheet" });
    expect(link.getAttribute("href")).toBe(`/view/${old}`);
    expect(screen.getAllByRole("link", { name: "Last Week Sheet" })).toHaveLength(1);
    expect(localStorage.getItem(TABLE_KEY_V2)).toBeNull();
  });

  it("returns focus to the button that opened the table", async () => {
    render(<Shared />);
    choose("Mine One");
    const review = screen.getByRole("button", { name: /Review my table/ });
    review.focus();
    fireEvent.click(review);
    fireEvent.click(screen.getByRole("button", { name: "Continue browsing" }));
    await vi.waitFor(() => expect(document.activeElement).toBe(review));
  });
});
