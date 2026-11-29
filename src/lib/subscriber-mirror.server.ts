// Server-only mirror of the authoritative Sender.net mailing list.
// Call only after Sender confirms the explicit-consent signup.
// No subscriber PII is included in diagnostic logs.

export type LocalMirrorStatus =
  | "created"
  | "already_active"
  | "reactivated"
  | "lookup_failed"
  | "reactivation_failed"
  | "insert_failed"
  | "runtime_failed"
  | "duplicate";

export type LocalMirrorResult = {
  status: LocalMirrorStatus;
  existing: boolean | null;
};

function safeCode(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  return typeof code === "string" && /^[A-Z0-9]{5,12}$/.test(code) ? code : "unknown";
}

function failure(status: LocalMirrorStatus, existing: boolean | null, error?: unknown): LocalMirrorResult {
  console.warn("[subscriber-mirror]", status, safeCode(error));
  return { status, existing };
}

// The external Supabase client is intentionally untyped in ext.server.ts.
// Keeping the client factory injectable makes tests independent of credentials.
export async function mirrorLocalSubscriber(
  getAdmin: () => any,
  email: string,
  source?: string,
): Promise<LocalMirrorResult> {
  let existing: boolean | null = null;
  try {
    const admin = getAdmin();
    const lookup = await admin.from("subscribers").select("id, active").eq("email", email).maybeSingle();
    if (lookup.error) return failure("lookup_failed", null, lookup.error);
    existing = !!lookup.data;
    if (lookup.data) {
      if (lookup.data.active === true) return { status: "already_active", existing: true };
      // The production table has active but no unsubscribed_at column.
      const update = await admin.from("subscribers").update({ active: true }).eq("id", lookup.data.id);
      if (update.error) return failure("reactivation_failed", true, update.error);
      return { status: "reactivated", existing: true };
    }
    const insert = await admin.from("subscribers").insert({ email, source: source ?? null });
    if (insert.error) {
      // A concurrent signup may have inserted the same address. Do not
      // generate a second owner notification or overwrite the original source.
      if (safeCode(insert.error) === "23505") {
        const check = await admin.from("subscribers").select("id, active").eq("email", email).maybeSingle();
        if (check.error || !check.data) return failure("lookup_failed", null, check.error);
        if (check.data.active !== true) {
          existing = true;
          const update = await admin.from("subscribers").update({ active: true }).eq("id", check.data.id);
          if (update.error) return failure("reactivation_failed", true, update.error);
          return { status: "reactivated", existing: true };
        }
        return { status: "duplicate", existing: true };
      }
      return failure("insert_failed", false, insert.error);
    }
    return { status: "created", existing: false };
  } catch (error) {
    return failure("runtime_failed", existing, error);
  }
}
