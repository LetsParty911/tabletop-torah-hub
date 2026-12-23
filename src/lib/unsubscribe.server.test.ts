import { describe, expect, it } from "vitest";
import { markUnsubscribed } from "./unsubscribe.server";

function table(results: Array<{ error: { code?: string; message?: string } | null }>) {
  const writes: Record<string, unknown>[] = [];
  const filters: Array<[string, unknown]> = [];
  const api = {
    update(values: Record<string, unknown>) {
      writes.push(values);
      const result = results[writes.length - 1] ?? { error: null };
      const chain = {
        eq(column: string, value: unknown) { filters.push([column, value]); return chain; },
        then(resolve: (r: typeof result) => unknown) { return Promise.resolve(result).then(resolve); },
      };
      return chain;
    },
  };
  return { api: api as never, writes, filters };
}

describe("unsubscribing a reader", () => {
  it("still turns the address off when the unsubscribed_at column does not exist", async () => {
    const t = table([{ error: { code: "PGRST204", message: "Could not find the 'unsubscribed_at' column" } }, { error: null }]);
    const result = await markUnsubscribed(t.api, "id", "row-1");
    expect(result.error).toBeNull();
    expect(t.writes).toHaveLength(2);
    expect(t.writes[1]).toEqual({ active: false });
  });

  it("records the time in one write when the column exists", async () => {
    const t = table([{ error: null }]);
    await markUnsubscribed(t.api, "unsubscribe_token", "tok", { onlyActive: true });
    expect(t.writes).toHaveLength(1);
    expect(t.writes[0]).toMatchObject({ active: false });
    expect(t.writes[0]).toHaveProperty("unsubscribed_at");
    expect(t.filters).toEqual([["unsubscribe_token", "tok"], ["active", true]]);
  });

  it("does not retry or hide an unrelated failure", async () => {
    const t = table([{ error: { code: "08006", message: "connection failure" } }]);
    const result = await markUnsubscribed(t.api, "id", "row-1");
    expect(result.error?.code).toBe("08006");
    expect(t.writes).toHaveLength(1);
  });
});
