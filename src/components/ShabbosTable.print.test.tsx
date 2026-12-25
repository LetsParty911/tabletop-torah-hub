import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShabbosTable, type Table } from "./ShabbosTable";

const mocks = vi.hoisted(() => ({ trackFp: vi.fn(), prepareTable: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: mocks.trackFp }));
vi.mock("@/lib/shabbos-table", async (load) => ({
  ...(await load<typeof import("@/lib/shabbos-table")>()),
  prepareTable: mocks.prepareTable,
}));
vi.mock("@tanstack/react-router", () => ({ Link: () => null }));

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";

const item = { id: "a1", title: "Sample", page_count: 4 };
const table = {
  items: [item], ids: [item.id], open: true, setOpen: vi.fn(), persistent: true,
  announcement: "", toggle: vi.fn(), move: vi.fn(), clear: vi.fn(),
} as unknown as Table;

const actions = () => mocks.trackFp.mock.calls
  .filter(([name]) => name === "my_table_pdf")
  .map(([, payload]) => (payload as { metadata: { action: string } }).metadata.action);

async function prepareOn(userAgent: string) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
  render(<ShabbosTable table={table} edition="Parshas Vayechi" />);
  fireEvent.click(screen.getByRole("button", { name: /Prepare PDF to print/ }));
}

describe("My Shabbos Table print copy", () => {
  beforeEach(() => {
    mocks.trackFp.mockClear();
    mocks.prepareTable.mockResolvedValue({ blob: new Blob(["%PDF-"]), pages: 4 });
    URL.createObjectURL = vi.fn(() => "blob:https://torahforthetable.com/test");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("downloads on Android and never opens the temporary address in a new tab", async () => {
    await prepareOn(ANDROID);
    const link = await screen.findByRole("link", { name: /Download print copy \(4 pages\)/ });
    expect(link.getAttribute("download")).toBe("My Shabbos Table - Parshas Vayechi.pdf");
    expect(link.getAttribute("target")).toBeNull();
    const blobLinks = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("blob:"));
    expect(blobLinks).toHaveLength(1);
    fireEvent.click(link);
    expect(actions()).toEqual(["prepare", "ready", "save"]);
  });

  it("keeps Open and Save on iPhone and desktop", async () => {
    await prepareOn(IPHONE);
    const open = await screen.findByRole("link", { name: /Open print copy \(4 pages\)/ });
    expect(open.getAttribute("target")).toBe("_blank");
    const save = screen.getByRole("link", { name: "Save PDF" });
    expect(save.getAttribute("download")).toBe("My Shabbos Table - Parshas Vayechi.pdf");
    fireEvent.click(open);
    fireEvent.click(save);
    expect(actions()).toEqual(["prepare", "ready", "open", "save"]);
  });
});
