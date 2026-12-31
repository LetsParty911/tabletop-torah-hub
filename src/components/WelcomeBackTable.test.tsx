import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({ Link: (p: { children: unknown }) => <a href="#">{p.children as never}</a> }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn() }));
vi.mock("@/integrations/supabase/api.functions", () => ({ getPdfById: vi.fn(async () => ({ pdf: null })) }));

import { WelcomeBackTable } from "./WelcomeBackTable";
import { SERIES_KEY } from "@/lib/welcome-back";
import type { Table } from "./ShabbosTable";

const earlier = [{ week: "shemos-5787", label: "Parshas Shemos 5787", updatedAt: Date.now() - 5 * 864e5,
  items: [{ id: "q1", title: "Parsha Questions & Answers" }, { id: "s1", title: "Stories for the Shabbos Table" }, { id: "r1", title: "Parsha Pearls from the Ramban – Shemos 5787" }] }];
const thisWeek = [
  { id: "q2", title: "Parsha Questions & Answers", publication_id: "pq", page_count: 2 },
  { id: "s2", title: "Stories for the Shabbos Table", publication_id: "ps", page_count: 3 },
];
const makeTable = (over: Partial<Table> = {}) => ({ ready: true, ids: [] as string[], earlier, addSelection: vi.fn(), ...over }) as unknown as Table;
beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("Your table last week (P27 part 4)", () => {
  it("lists last week's table, marks which series have a new issue, and adds them in one tap", () => {
    localStorage.setItem(SERIES_KEY, JSON.stringify({ s1: "ps" }));
    const table = makeTable();
    render(<WelcomeBackTable table={table} week="vaeira-5787" thisWeek={thisWeek} />);
    expect(screen.getByText("Your table last week (Parshas Shemos 5787)")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "You saved 3 publications" })).toBeTruthy();
    expect(screen.getAllByText("new issue ✓")).toHaveLength(2);
    expect(screen.getByText("no new issue yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add this week's issues of the same 2" }));
    expect(table.addSelection).toHaveBeenCalledWith([{ id: "q2", title: "Parsha Questions & Answers", page_count: 2 }, { id: "s2", title: "Stories for the Shabbos Table", page_count: 3 }], "last_week_series");
  });
  it("says so when this week's issues are already on the table", () => {
    render(<WelcomeBackTable table={makeTable({ ids: ["q2", "s2"] })} week="vaeira-5787" thisWeek={thisWeek} />);
    expect(screen.getByText(/This week's issues are on your table/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add this week's/ })).toBeNull();
  });
  it("shows nothing on a first visit (no earlier list) or before the table has loaded", () => {
    const { container, rerender } = render(<WelcomeBackTable table={makeTable({ earlier: [] })} week="vaeira-5787" thisWeek={thisWeek} />);
    expect(container.innerHTML).toBe("");
    rerender(<WelcomeBackTable table={makeTable({ ready: false })} week="vaeira-5787" thisWeek={thisWeek} />);
    expect(container.innerHTML).toBe("");
  });
  it("× hides it for the rest of the week", () => {
    const { unmount } = render(<WelcomeBackTable table={makeTable()} week="vaeira-5787" thisWeek={thisWeek} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide your table from last week" }));
    expect(screen.queryByText(/Your table last week/)).toBeNull();
    unmount();
    render(<WelcomeBackTable table={makeTable()} week="vaeira-5787" thisWeek={thisWeek} />);
    expect(screen.queryByText(/Your table last week/)).toBeNull();
  });
});
