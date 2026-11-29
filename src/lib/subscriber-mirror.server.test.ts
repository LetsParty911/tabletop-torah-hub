import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mirrorLocalSubscriber } from "./subscriber-mirror.server";

const email = "reader@example.com";
function mockDb(
  lookup: { data: { id: string; active: boolean } | null; error?: unknown },
  updateError: unknown = null,
  insertError: unknown = null,
) {
  const maybeSingle = vi.fn().mockResolvedValue(lookup);
  const updateEq = vi.fn().mockResolvedValue({ error: updateError });
  const selectEq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq: selectEq }));
  const update = vi.fn(() => ({ eq: updateEq }));
  const insert = vi.fn().mockResolvedValue({ error: insertError });
  const from = vi.fn(() => ({ select, update, insert }));
  return { getAdmin: () => ({ from }), maybeSingle, update, insert, selectEq, updateEq, from };
}

afterEach(() => vi.restoreAllMocks());

describe("best-effort subscriber mirror", () => {
  it("inserts a new subscriber after Sender accepts", async () => {
    const db = mockDb({ data: null });
    expect(await mirrorLocalSubscriber(db.getAdmin, email, "homepage")).toEqual({ status: "created", existing: false });
    expect(db.insert).toHaveBeenCalledWith({ email, source: "homepage" });
  });

  it("reactivates an existing inactive record using only the actual active column", async () => {
    const db = mockDb({ data: { id: "test-id", active: false } });
    expect(await mirrorLocalSubscriber(db.getAdmin, email, "view")).toEqual({ status: "reactivated", existing: true });
    expect(db.update).toHaveBeenCalledWith({ active: true });
    expect(db.updateEq).toHaveBeenCalledWith("id", "test-id");
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("leaves an existing active record and original attribution untouched", async () => {
    const db = mockDb({ data: { id: "test-id", active: true } });
    expect(await mirrorLocalSubscriber(db.getAdmin, email)).toEqual({ status: "already_active", existing: true });
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("distinguishes a failed lookup from a new subscriber and never attempts a blind insert", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = mockDb({ data: null, error: { code: "PGRST204", message: email } });
    expect(await mirrorLocalSubscriber(db.getAdmin, email)).toEqual({ status: "lookup_failed", existing: null });
    expect(db.insert).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("[subscriber-mirror]", "lookup_failed", "PGRST204");
    expect(JSON.stringify(log.mock.calls)).not.toContain(email);
  });

  it("reports an update failure rather than claiming reactivation", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = mockDb({ data: { id: "test-id", active: false } }, { code: "42501" });
    expect(await mirrorLocalSubscriber(db.getAdmin, email)).toEqual({ status: "reactivation_failed", existing: true });
  });

  it("reports an insert failure without throwing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = mockDb({ data: null }, null, { code: "42501" });
    expect(await mirrorLocalSubscriber(db.getAdmin, email)).toEqual({ status: "insert_failed", existing: false });
  });

  it("contains initialization and runtime failures after Sender accepts", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await mirrorLocalSubscriber(() => { throw new Error(email); }, email)).toEqual({ status: "runtime_failed", existing: null });
    expect(JSON.stringify(log.mock.calls)).not.toContain(email);
  });

  it("handles a concurrent insert without rewriting source or duplicating notification", async () => {
    const db = mockDb({ data: null }, null, { code: "23505" });
    db.maybeSingle.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { id: "racing-id", active: true } });
    expect(await mirrorLocalSubscriber(db.getAdmin, email)).toEqual({ status: "duplicate", existing: true });
    expect(db.update).not.toHaveBeenCalled();
  });

  it("reactivates an inactive record after a concurrent insert", async () => {
    const db = mockDb({ data: null }, null, { code: "23505" });
    db.maybeSingle.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: { id: "racing-id", active: false } });
    expect(await mirrorLocalSubscriber(db.getAdmin, email)).toEqual({ status: "reactivated", existing: true });
    expect(db.update).toHaveBeenCalledWith({ active: true });
  });

  it("keeps Sender authoritative and surfaces only coarse diagnostic codes in signup analytics", () => {
    const api = readFileSync("src/integrations/supabase/api.functions.ts", "utf8");
    const signup = api.slice(api.indexOf("export const subscribeEmail ="), api.indexOf("// ---------- Public: active subscriber count"));
    expect(signup.indexOf("if (!sender.ok)")).toBeLessThan(signup.indexOf("await mirrorLocalSubscriber("));
    expect(signup).toContain("localMirrorStatus: mirror.status");
    expect(signup).not.toContain("unsubscribed_at");
    expect(signup).toContain("consent: z.literal(true");
    const form = readFileSync("src/components/WeeklyEmailSignup.tsx", "utf8");
    expect(form).toContain("local_mirror_status: r.localMirrorStatus");
    expect(form).toContain("failure_reason: r.failureReason");
  });
});
