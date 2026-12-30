// R5 mature engaged-reader notifications — PURE logic, mock sinks only.
// Not wired to any live sender. The live first-load path (visitor_alert_queue ->
// visitor-alert v11, including its Miami first-load suppression) is never read,
// written or replaced here; see docs/notifications/R5_MATURE_ALERTS_DESIGN.md.
import { classifySessions, type SessionEventRow } from "@/lib/human-sessions";
import {
  MAX_ATTEMPTS,
  LEASE_MS,
  backoffMs,
  campaignChannel,
  campaignKey,
  engagedEligible,
  engagedKey,
  engagedMessage,
  gate,
  type Category,
  type Confidence,
  type EngagedRow,
  type Settings,
} from "./core";

// ---------- Timing (measured read-only on December 2026 production data) ----------
/** Decide no earlier than this after the queue row: ingestion lag p99.9 was 62 s; bursts finished within 2 s. */
export const MATURE_AFTER_MS = 90_000;
/** No session events yet: keep looking this long, then record "missing_evidence" (never alert). */
export const MISSING_EVIDENCE_GIVE_UP_MS = 10 * 60_000;
/** Evidence cannot be read: keep retrying this long, then record "evidence_unreadable" (never alert). */
export const READ_FAILURE_GIVE_UP_MS = 24 * 60 * 60_000;
/** A reader alert first decided later than this is recorded, not sent (no flood after an outage). */
export const STALE_AFTER_MS = 6 * 60 * 60_000;
/** Most provider sends per category per rolling hour; the rest wait (held, never dropped). */
export const RATE_CAP_PER_HOUR = 20;
export const RATE_WINDOW_MS = 60 * 60_000;

export function evidenceRetryMs(checks: number): number {
  return Math.min(15 * 60_000, 30_000 * 2 ** Math.max(0, checks - 1));
}

// ---------- Candidates: one per engaged_visitor_alert_queue row (its PK is session_id) ----------
export type QueueRow = EngagedRow & {
  session_id: string;
  created_at: string;
  utm_source?: string | null;
  utm_medium?: string | null;
};
export type CandidateState = "waiting" | "queued" | "suppressed" | "unresolved";
export type Candidate = {
  sid: string;
  queuedAt: number;
  row: QueueRow;
  state: CandidateState;
  checks: number;
  nextCheckAt: number;
  reason: string | null;
};

/** Cursor = (created_at, session_id). Ties on created_at are never skipped. */
export type Cursor = { at: string; sid: string } | null;
export const afterCursor = (r: { created_at: string; session_id: string }, c: Cursor) =>
  c === null || r.created_at > c.at || (r.created_at === c.at && r.session_id > c.sid);

export class MemoryCandidates {
  rows = new Map<string, Candidate>();
  cursor: Cursor = null;
  /** Idempotent copy of new queue rows. Returns how many were new. */
  ingest(queue: QueueRow[]): number {
    const fresh = queue
      .filter((r) => r.session_id && afterCursor(r, this.cursor))
      .sort((a, b) =>
        a.created_at === b.created_at
          ? a.session_id < b.session_id
            ? -1
            : 1
          : a.created_at < b.created_at
            ? -1
            : 1,
      );
    let n = 0;
    for (const r of fresh) {
      if (!this.rows.has(r.session_id)) {
        const at = Date.parse(r.created_at);
        this.rows.set(r.session_id, {
          sid: r.session_id,
          queuedAt: at,
          row: r,
          state: "waiting",
          checks: 0,
          nextCheckAt: at + MATURE_AFTER_MS,
          reason: null,
        });
        n++;
      }
      this.cursor = { at: r.created_at, sid: r.session_id }; // advanced only after the copy
    }
    return n;
  }
  due(now: number, limit = 100): Candidate[] {
    return [...this.rows.values()]
      .filter((c) => c.state === "waiting" && c.nextCheckAt <= now)
      .slice(0, limit);
  }
  update(c: Candidate) {
    this.rows.set(c.sid, c);
  }
}

export type Decision =
  | { action: "wait"; reason: string; nextCheckAt: number }
  | { action: "suppress"; reason: string }
  | { action: "unresolved"; reason: string }
  | { action: "enqueue"; key: string; category: Category; title: string; message: string };

/** Decide one matured candidate from the complete session evidence read just now. */
export function decide(
  c: Candidate,
  evidence: SessionEventRow[] | "unreadable",
  confidence: Confidence | null,
  now: number,
): Decision {
  if (now < c.queuedAt + MATURE_AFTER_MS)
    return { action: "wait", reason: "maturing", nextCheckAt: c.queuedAt + MATURE_AFTER_MS };
  if (evidence === "unreadable") {
    if (now - c.queuedAt >= READ_FAILURE_GIVE_UP_MS)
      return { action: "unresolved", reason: "evidence_unreadable" };
    return {
      action: "wait",
      reason: "evidence_unreadable",
      nextCheckAt: now + evidenceRetryMs(c.checks + 1),
    };
  }
  if (!evidence.length) {
    if (now - c.queuedAt >= MISSING_EVIDENCE_GIVE_UP_MS)
      return { action: "unresolved", reason: "missing_evidence" };
    return {
      action: "wait",
      reason: "missing_evidence",
      nextCheckAt: now + evidenceRetryMs(c.checks + 1),
    };
  }
  const openPdf = evidence.some(
    (e) =>
      e.event_name === "publication_click" &&
      (e.metadata as { action?: unknown } | null)?.action === "open_pdf",
  );
  const row: EngagedRow = {
    ...c.row,
    trigger_action:
      c.row.trigger_action ??
      (c.row.trigger_event_name === "publication_click" && openPdf ? "open_pdf" : null),
  };
  const ok = engagedEligible(row, confidence);
  if (!ok.ok) return { action: "suppress", reason: ok.reason };
  if (now - c.queuedAt > STALE_AFTER_MS) return { action: "suppress", reason: "stale" };
  const first = evidence.find((e) => e.event_name === "page_view") as
    (SessionEventRow & { utm_source?: string | null; utm_medium?: string | null }) | undefined;
  const channel = campaignChannel(c.row.utm_source || c.row.utm_medium ? c.row : (first ?? {}));
  const m = engagedMessage(row, channel);
  return channel
    ? {
        action: "enqueue",
        key: campaignKey(channel, c.sid),
        category: "campaign_engaged",
        title: m.title,
        message: m.message,
      }
    : {
        action: "enqueue",
        key: engagedKey(c.sid),
        category: "engaged_reader",
        title: m.title,
        message: m.message,
      };
}

/**
 * One maturation pass. Reads the complete evidence of every due candidate in one
 * batch; a failed or partial read decides nothing (fail closed, retried later).
 */
export async function matureBatch(
  cands: MemoryCandidates,
  outbox: {
    enqueue(key: string, category: Category, title: string, message: string, now: number): boolean;
  },
  loadEvents: (sids: string[]) => Promise<SessionEventRow[]>,
  now: number,
): Promise<Record<"queued" | "duplicate" | "suppressed" | "unresolved" | "waiting", number>> {
  const tally = { queued: 0, duplicate: 0, suppressed: 0, unresolved: 0, waiting: 0 };
  const due = cands.due(now);
  if (!due.length) return tally;
  let events: SessionEventRow[] | "unreadable";
  try {
    events = await loadEvents(due.map((c) => c.sid));
  } catch {
    events = "unreadable";
  }
  const bySid = new Map<string, SessionEventRow[]>();
  if (events !== "unreadable")
    for (const e of events)
      if (e.session_id)
        (bySid.get(e.session_id) ?? bySid.set(e.session_id, []).get(e.session_id)!).push(e);
  const cls = events === "unreadable" ? null : classifySessions(events);
  for (const c of due) {
    const ev = events === "unreadable" ? "unreadable" : (bySid.get(c.sid) ?? []);
    const d = decide(c, ev, (cls?.confidence.get(c.sid) ?? null) as Confidence | null, now);
    const next: Candidate = { ...c, checks: c.checks + 1 };
    if (d.action === "wait") {
      next.nextCheckAt = d.nextCheckAt;
      next.reason = d.reason;
      tally.waiting++;
    } else if (d.action === "suppress") {
      next.state = "suppressed";
      next.reason = d.reason;
      tally.suppressed++;
    } else if (d.action === "unresolved") {
      next.state = "unresolved";
      next.reason = d.reason;
      tally.unresolved++;
    } else {
      next.state = "queued";
      next.reason = d.key;
      if (outbox.enqueue(d.key, d.category, d.title, d.message, now)) tally.queued++;
      else tally.duplicate++;
    }
    cands.update(next);
  }
  return tally;
}

// ---------- Delivery with an explicit ambiguous state ----------
export type Status2 =
  "pending" | "sending" | "sent" | "failed" | "dead" | "unknown" | "dry_run" | "skipped";
export type Outbox2Row = {
  id: string;
  event_key: string;
  category: Category;
  title: string;
  message: string;
  status: Status2;
  attempts: number;
  lease_until: number | null;
  next_attempt_at: number;
  provider_attempted_at: number | null;
  provider_request_id: string | null;
  sent_at: number | null;
  last_error: string | null;
};

/** Provider outcome, classified so that a send that may have reached the phone is never repeated. */
export type ProviderResult =
  | { kind: "accepted"; requestId: string | null }
  | { kind: "rejected"; error: string } // permanent (4xx except 429): dead-letter now
  | { kind: "retryable"; error: string } // 5xx, 429, connection refused before sending
  | { kind: "ambiguous"; error: string }; // timeout / reset after the request left: never auto-resend

export function classifyPushoverResponse(status: number, body: unknown): ProviderResult {
  const b = (body && typeof body === "object" ? body : {}) as {
    status?: unknown;
    request?: unknown;
  };
  if (status >= 200 && status < 300 && b.status === 1)
    return { kind: "accepted", requestId: typeof b.request === "string" ? b.request : null };
  if (status >= 200 && status < 300) return { kind: "ambiguous", error: "unexpected_body" };
  if (status === 429 || status >= 500) return { kind: "retryable", error: "http_" + status };
  return { kind: "rejected", error: "http_" + status };
}

export class MemoryOutbox2 {
  rows = new Map<string, Outbox2Row>();
  private seq = 0;
  enqueue(key: string, category: Category, title: string, message: string, now: number): boolean {
    for (const r of this.rows.values()) if (r.event_key === key) return false; // UNIQUE(event_key)
    const id = String(++this.seq);
    this.rows.set(id, {
      id,
      event_key: key,
      category,
      title,
      message,
      status: "pending",
      attempts: 0,
      lease_until: null,
      next_attempt_at: now,
      provider_attempted_at: null,
      provider_request_id: null,
      sent_at: null,
      last_error: null,
    });
    return true;
  }
  /** Atomic claim. An expired lease after a provider attempt becomes "unknown", never a resend. */
  claim(limit: number, now: number): Outbox2Row[] {
    const out: Outbox2Row[] = [];
    for (const r of this.rows.values()) {
      if (r.status === "sending" && (r.lease_until ?? 0) < now) {
        if (r.provider_attempted_at !== null) {
          r.status = "unknown";
          r.lease_until = null;
          r.last_error = "lease_expired_after_provider_attempt";
          continue;
        }
        if (r.attempts >= MAX_ATTEMPTS) {
          r.status = "dead";
          r.lease_until = null;
          r.last_error = "lease_expired_max_attempts";
          continue;
        }
      } else if (!(
        (r.status === "pending" || r.status === "failed") &&
        r.next_attempt_at <= now &&
        r.attempts < MAX_ATTEMPTS
      ))
        continue;
      if (out.length >= limit) continue;
      r.status = "sending";
      r.attempts += 1;
      r.lease_until = now + LEASE_MS;
      r.provider_attempted_at = null;
      out.push({ ...r });
    }
    return out;
  }
  /** Written durably BEFORE the provider request. */
  markAttempt(id: string, now: number): boolean {
    const r = this.rows.get(id);
    if (!r || r.status !== "sending") return false;
    r.provider_attempted_at = now;
    return true;
  }
  finish(
    id: string,
    status: Status2 | "hold",
    now: number,
    error: string | null = null,
    requestId: string | null = null,
    holdUntil?: number,
  ) {
    const r = this.rows.get(id);
    if (!r || r.status !== "sending") return;
    r.lease_until = null;
    r.last_error = error;
    if (status === "failed") {
      r.status = r.attempts >= MAX_ATTEMPTS ? "dead" : "failed";
      r.next_attempt_at = now + backoffMs(r.attempts);
      r.provider_attempted_at = null;
    } else if (status === "hold") {
      r.status = "pending";
      r.attempts = Math.max(0, r.attempts - 1);
      r.provider_attempted_at = null;
      r.next_attempt_at = holdUntil ?? now + 15 * 60_000;
    } else {
      r.status = status;
      if (status === "sent") {
        r.sent_at = now;
        r.provider_request_id = requestId;
      }
    }
  }
  sentSince(category: Category, since: number): number[] {
    return [...this.rows.values()]
      .filter((r) => r.category === category && r.sent_at !== null && r.sent_at > since)
      .map((r) => r.sent_at!);
  }
}

export type Tally2 = Record<Status2 | "held", number>;
/** Dispatch with quiet hours / dry run (core.gate), rate cap, attempt marker and outcome classes. */
export async function dispatchMature(
  store: MemoryOutbox2,
  settings: Settings,
  sink: (title: string, message: string) => Promise<ProviderResult>,
  now: () => number,
  limit = 20,
): Promise<Tally2> {
  const t: Tally2 = {
    pending: 0,
    sending: 0,
    sent: 0,
    failed: 0,
    dead: 0,
    unknown: 0,
    dry_run: 0,
    skipped: 0,
    held: 0,
  };
  for (const r of store.claim(limit, now())) {
    const g = gate(settings, r.category, new Date(now()));
    if (g === "skip") {
      store.finish(r.id, "skipped", now());
      t.skipped++;
      continue;
    }
    if (g === "hold") {
      store.finish(r.id, "hold", now());
      t.held++;
      continue;
    }
    if (g === "dry_run") {
      store.finish(r.id, "dry_run", now());
      t.dry_run++;
      continue;
    }
    const recent = store.sentSince(r.category, now() - RATE_WINDOW_MS).sort((a, b) => a - b);
    if (recent.length >= RATE_CAP_PER_HOUR) {
      store.finish(
        r.id,
        "hold",
        now(),
        "rate_cap",
        null,
        recent[recent.length - RATE_CAP_PER_HOUR]! + RATE_WINDOW_MS + 1,
      );
      t.held++;
      continue;
    }
    if (!store.markAttempt(r.id, now())) continue;
    let res: ProviderResult;
    try {
      res = await sink(r.title, r.message);
    } catch {
      res = { kind: "ambiguous", error: "sink_threw" };
    }
    if (res.kind === "accepted") {
      store.finish(r.id, "sent", now(), null, res.requestId);
      t.sent++;
    } else if (res.kind === "retryable") {
      store.finish(r.id, "failed", now(), res.error);
      const s = store.rows.get(r.id)!.status;
      t[s === "dead" ? "dead" : "failed"]++;
    } else if (res.kind === "rejected") {
      store.finish(r.id, "dead", now(), res.error);
      t.dead++;
    } else {
      store.finish(r.id, "unknown", now(), res.error);
      t.unknown++;
    }
  }
  return t;
}

// ---------- Mock sink (never the network) ----------
export class MockPushover {
  calls: { title: string; message: string }[] = [];
  constructor(private script: ProviderResult[] = []) {}
  send = async (title: string, message: string): Promise<ProviderResult> => {
    this.calls.push({ title, message });
    return this.script.shift() ?? { kind: "accepted", requestId: "mock-" + this.calls.length };
  };
}

// ---------- Exactly one engaged sender ----------
export type EngagedSenderConfig = { directWebhookEnabled: boolean; matureOutboxLive: boolean };
/** Engaged alerts must have exactly one live sender; first-load alerts stay on visitor-alert v11. */
export function engagedSenders(c: EngagedSenderConfig): { ok: boolean; active: string[] } {
  const active = [
    c.directWebhookEnabled ? "engaged_visitor_push -> visitor-alert" : null,
    c.matureOutboxLive ? "mature outbox" : null,
  ].filter(Boolean) as string[];
  return { ok: active.length === 1, active };
}
