import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ShabbosTable, useShabbosTable } from "./ShabbosTable";
import { tableShareLink } from "@/lib/shabbos-table-selection";
import { trackFp } from "@/lib/first-party-analytics";
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn() }));

const issues = [{ id: "a", title: "Alpha", page_count: 1 }, { id: "b", title: "Beta", page_count: 2 }, { id: "c", title: "Gamma", page_count: 1 }];
const storageKey = "tftt.shabbos-table.v1";
const week = "vayechi-5787";
function Fixture() {
  const table = useShabbosTable(week, issues);
  return <ShabbosTable table={table} edition="Vayechi 5787" />;
}
const seed = (ids: string[]) => localStorage.setItem(storageKey, JSON.stringify({ week, ids }));
const order = () => within(screen.getByRole("dialog")).getAllByRole("link").map(link => link.textContent);
const open = () => fireEvent.click(screen.getByRole("button", { name: /My Shabbos Table/ }));
beforeEach(() => { localStorage.clear(); history.replaceState({}, "", "/"); vi.clearAllMocks(); });
afterEach(cleanup);
describe("My Shabbos Table reader controls", () => {
  it("reorders existing print selections, persists the order and emits no fake PDF or add/remove events", () => {
    seed(["a", "b", "c"]);
    const rendered = render(<Fixture />);
    open();
    expect((screen.getByRole("button", { name: "Move Alpha up" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Move Gamma down" }) as HTMLButtonElement).disabled).toBe(true);
    vi.mocked(trackFp).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Move Beta up" }));
    expect(order()).toEqual(["Beta", "Alpha", "Gamma"]);
    expect(JSON.parse(localStorage.getItem(storageKey)!).ids).toEqual(["b", "a", "c"]);
    expect(trackFp).not.toHaveBeenCalled();
    rendered.unmount();
    render(<Fixture />);
    open();
    expect(order()).toEqual(["Beta", "Alpha", "Gamma"]);
  });
  it("does not replace saved selections until the recipient explicitly confirms", () => {
    seed(["a"]);
    history.replaceState({}, "", tableShareLink(location.origin, week, ["c", "b"])!);
    render(<Fixture />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(storageKey)!).ids).toEqual(["a"]);
    fireEvent.click(screen.getByRole("button", { name: "Replace my table" }));
    expect(JSON.parse(localStorage.getItem(storageKey)!).ids).toEqual(["c", "b"]);
    expect(order()).toEqual(["Gamma", "Beta"]);
  });
  it("appends only valid available items and keeps the existing order", () => {
    seed(["b"]);
    render(<Fixture />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Share or import a table" }));
    fireEvent.change(screen.getByLabelText("Import a shared table"), { target: { value: tableShareLink(location.origin, week, ["a", "b", "gone", "c"]) } });
    expect(screen.getByText(/1 unavailable/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to my table" }));
    expect(JSON.parse(localStorage.getItem(storageKey)!).ids).toEqual(["b", "a", "c"]);
  });
  it("refuses stale-edition links and leaves the saved table alone", () => {
    seed(["a"]);
    render(<Fixture />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Share or import a table" }));
    fireEvent.change(screen.getByLabelText("Import a shared table"), { target: { value: tableShareLink(location.origin, "other", ["b"]) } });
    expect(screen.getByText(/different edition/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Replace my table" })).toBeNull();
    expect(JSON.parse(localStorage.getItem(storageKey)!).ids).toEqual(["a"]);
  });
});
