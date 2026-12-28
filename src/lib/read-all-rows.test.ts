import { describe, expect, it } from "vitest";
import { eachPage, mapInOrder, readAllRows, sharedStrings } from "./read-all-rows";

const source = (total: number) => {
  const asked: Array<[number, number]> = [];
  return {
    asked,
    page: async (from: number, to: number) => {
      asked.push([from, to]);
      // Like the database API: never more than 1000 rows a request.
      const end = Math.min(total, to + 1, from + 1000);
      return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null };
    },
  };
};

describe("readAllRows", () => {
  it.each([0, 1, 999, 1000, 1001, 2500])("returns all %i rows", async (total) => {
    const rows = await readAllRows<number>(source(total).page);
    expect(rows).toHaveLength(total);
    expect(rows.at(-1)).toBe(total ? total - 1 : undefined);
  });

  it("rejects instead of returning part of the answer when a later page fails", async () => {
    const good = source(2500);
    const page = async (from: number, to: number) =>
      from === 2000 ? { data: null, error: { message: "timeout" } } : good.page(from, to);
    await expect(readAllRows(page)).rejects.toThrow("timeout");
  });

  it("allows exactly the ceiling and rejects one row more", async () => {
    await expect(readAllRows(source(2000).page, { maxRows: 2000 })).resolves.toHaveLength(2000);
    await expect(readAllRows(source(2001).page, { maxRows: 2000, tooLarge: "too big" })).rejects.toThrow("too big");
  });

  it("hands pages over one at a time", async () => {
    const sizes: number[] = [];
    await eachPage<number>(source(2500).page, (rows) => sizes.push(rows.length));
    expect(sizes).toEqual([1000, 1000, 500]);
  });
});

describe("mapInOrder", () => {
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

  it("keeps the order of the items and never runs more than asked", async () => {
    let running = 0;
    let most = 0;
    const out = await mapInOrder([30, 1, 20, 2, 10, 3], 3, async (ms) => {
      most = Math.max(most, ++running);
      await wait(ms);
      running--;
      return ms;
    });
    expect(out).toEqual([30, 1, 20, 2, 10, 3]);
    expect(most).toBe(3);
  });

  it("starts nothing new after a failure", async () => {
    const started: number[] = [];
    await expect(
      mapInOrder([0, 1, 2, 3, 4, 5], 2, async (item) => {
        started.push(item);
        await wait(item === 0 ? 1 : 10);
        if (item === 0) throw new Error("timeout");
      }),
    ).rejects.toThrow("timeout");
    await wait(40);
    expect(started).toEqual([0, 1]);
  });
});

describe("sharedStrings", () => {
  it("leaves every value as it was", () => {
    const keep = sharedStrings();
    const rows = [1, 2].map((id) => keep({ event_id: `e${id}`, occurred_at: "2026-12-28T00:00:00Z", path: "/a", count: id, metadata: { a: 1 } }));
    expect(rows).toEqual([1, 2].map((id) => ({ event_id: `e${id}`, occurred_at: "2026-12-28T00:00:00Z", path: "/a", count: id, metadata: { a: 1 } })));
  });
});
