import { describe, expect, it, vi } from "vitest";
import { fetchAllRows, ROWS_PER_REQUEST } from "./fetch-all-rows";

const table = Array.from({ length: 2345 }, (_, i) => i);
const slice = async (from: number, to: number) => ({ data: table.slice(from, to + 1), error: null });

describe("fetchAllRows", () => {
  it("returns every row past the 1000-row response cap, once", async () => {
    const page = vi.fn(slice);
    expect((await fetchAllRows(page)).data).toEqual(table);
    expect(page.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("asks once more when the last page is exactly full", async () => {
    const page = vi.fn(async (from: number) => ({ data: from ? [] : table.slice(0, ROWS_PER_REQUEST), error: null }));
    expect((await fetchAllRows(page)).data).toHaveLength(ROWS_PER_REQUEST);
    expect(page).toHaveBeenCalledTimes(2);
  });

  it("reports a failed later page instead of a partial catalogue", async () => {
    const result = await fetchAllRows(async (from, to) =>
      from ? { data: null, error: { message: "timeout" } } : slice(from, to));
    expect(result).toEqual({ data: null, error: { message: "timeout" } });
  });
});
