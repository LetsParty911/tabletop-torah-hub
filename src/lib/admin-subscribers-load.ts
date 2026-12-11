// Pure helpers that keep the admin Subscribers list independent of every
// other dashboard request. A failure elsewhere (PDF list, banners, progress,
// checklist sources…) must never stop the subscriber rows from being applied,
// and a subscriber failure must surface as an error — never as an empty list.

export type SubscriberAcquisition = {
  attribution_method: "signup_context" | "missing_context" | "historical_timestamp_match";
  first_channel: string;
  conversion_channel: string;
  conversion_utm_campaign: string | null;
  visitor_status: "first_time_browser" | "returning_browser" | "unknown";
  sender_already_subscribed: boolean | null;
  seconds_from_first_visit: number | null;
  signup_publication_path: string | null;
  last_publication_id: string | null;
  publication_title?: string | null;
};

export type SubscriberRow = {
  id: string;
  email: string;
  created_at: string;
  source?: string | null;
  // null = no saved attribution; undefined = reporting unavailable.
  acquisition?: SubscriberAcquisition | null;
};

export type AcquisitionRange = "week" | "30days" | "all";

function etDayKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return [part("year"), part("month"), part("day")].join("-");
}

export function acquisitionSummary(rows: SubscriberRow[], range: AcquisitionRange, now = new Date()) {
  const today = etDayKey(now);
  const start = new Date(today + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - (range === "week" ? start.getUTCDay() : 29));
  const startKey = start.toISOString().slice(0, 10);
  const selected = rows.filter((row) => {
    if (range === "all") return true;
    const date = new Date(row.created_at);
    if (!Number.isFinite(date.getTime())) return false;
    const day = etDayKey(date);
    return day >= startKey && day <= today;
  });
  const counts = new Map<string, { local: number; senderNew: number; senderExisting: number; senderUnknown: number }>();
  for (const row of selected) {
    const channel = row.acquisition === undefined ? "Unavailable" : row.acquisition?.conversion_channel ?? "Unknown";
    const c = counts.get(channel) ?? { local: 0, senderNew: 0, senderExisting: 0, senderUnknown: 0 };
    c.local++;
    if (row.acquisition?.sender_already_subscribed === false) c.senderNew++;
    else if (row.acquisition?.sender_already_subscribed === true) c.senderExisting++;
    else c.senderUnknown++;
    counts.set(channel, c);
  }
  return { total: selected.length, channels: [...counts].sort((a,b) => b[1].local - a[1].local || a[0].localeCompare(b[0])) };
}

export type SubscribersLoadStatus = "idle" | "loading" | "ready" | "error";

export type SubscriberFetchResult =
  | { ok: true; subscribers: SubscriberRow[] }
  | { ok: false; error: string };

/** Runs the (already access-checked) server fetch and never throws. */
export async function fetchSubscriberList(
  fetcher: () => Promise<{ subscribers: unknown }>,
): Promise<SubscriberFetchResult> {
  try {
    const res = await fetcher();
    if (!res || !Array.isArray(res.subscribers)) {
      return { ok: false, error: "Unexpected response while loading subscribers." };
    }
    return { ok: true, subscribers: res.subscribers as SubscriberRow[] };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message ? e.message : "Could not load subscribers." };
  }
}

/**
 * Starts the subscriber load and the rest of the dashboard load side by side
 * and waits for both to settle. The subscriber load is self-contained (it
 * applies its own state), so another request rejecting cannot block it. A
 * rejection from the rest of the dashboard is re-thrown afterwards so
 * existing callers keep their current error handling.
 */
export async function refreshAdminDashboard(opts: {
  loadSubscribers: () => Promise<void>;
  loadOthers: () => Promise<void>;
}): Promise<void> {
  const [, others] = await Promise.allSettled([opts.loadSubscribers(), opts.loadOthers()]);
  if (others.status === "rejected") throw others.reason;
}
