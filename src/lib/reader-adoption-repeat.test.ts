import { describe, expect, it } from "vitest";
import { summarizeReaderAdoption } from "./feature-adoption";

const row = (event_name: string, session_id: string, occurred_at: string, metadata = {}) =>
  ({ event_name, session_id, visitor_id: "v1", occurred_at, metadata });

describe("repeat use and print-copy timing", () => {
  it("counts New York dates, not UTC dates", () => {
    // 11pm and 1am UTC are the same New York evening.
    const same = summarizeReaderAdoption([
      row("my_table_add", "a", "2026-12-20T23:00:00Z"),
      row("my_table_close", "b", "2026-12-21T01:00:00Z"),
    ]);
    expect(same.table).toMatchObject({ repeatSessionUsers: 1, repeatDayUsers: 0, listCloses: 1 });
  });
  it("reports one duration and reason per attempt", () => {
    const at = "2026-12-20T15:00:00Z";
    const result = summarizeReaderAdoption([
      row("my_table_pdf", "a", at, { action: "ready", attempt_id: "1", duration_ms: 2000 }),
      row("my_table_pdf", "a", at, { action: "ready", attempt_id: "1", duration_ms: 2000 }),
      row("my_table_pdf", "a", at, { action: "failed", attempt_id: "2", reason: "assembly_failed" }),
    ]);
    expect(result.table.medianReadyMs).toBe(2000);
    expect(result.table.failureReasons).toEqual([{ reason: "assembly_failed", attempts: 1 }]);
  });
});
