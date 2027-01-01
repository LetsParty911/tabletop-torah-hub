import { classifySessions, type SessionEventRow } from "@/lib/human-sessions";
import { canonicalInstallMetadata } from "@/lib/pwa-install-controller";
import { canonicalCalendarMetadata } from "@/lib/calendar-tracking";
import { CTA_IMPRESSION_EVENT, sanitizeCtaImpression } from "@/lib/cta-impression-contract";
import { parseUserAgent } from "@/lib/ua-parse";
import { songRanges, type SongRangeKey } from "@/lib/song-report";

// P23: Install App and Thursday calendar reminder report.
// Everything here is an observation of a tap or a browser signal on this site.
// Nothing proves that a calendar event was saved or that an app stays installed.

export type InstallCalendarRow = SessionEventRow & {
  event_id?: string | null;
  is_new_visitor?: boolean | null;
  utm_source?: string | null;
};

export type RangeKey = SongRangeKey;
export const INSTALL_CALENDAR_RANGES: readonly RangeKey[] = [
  "today",
  "yesterday",
  "week",
  "previousWeek",
  "all",
];

/** First day this report reads: the Google Calendar button went live Dec 25, 2026 ~12:43 PM ET. */
export const REPORT_START_ISO = "2026-12-25T05:00:00.000Z";
/** Google Calendar taps are visible since the button went live (outbound link record). */
export const GOOGLE_CLICKS_SINCE_ISO = "2026-12-25T17:43:00.000Z";
/** The same Google tap is recorded twice once this update is live; within this gap it is one tap. */
const SAME_TAP_MS = 10_000;
const GOOGLE_HOST = "calendar.google.com";
/** Visits that arrive from the link inside a calendar event (P23 tag). */
export const CALENDAR_RETURN_SOURCE = "calendar";

/** Report-only rename so a Google Calendar outbound tap counts as a deliberate action. */
const GOOGLE_OUTBOUND = "calendar_google_outbound";
const DELIBERATE = new Set(["app_install", "calendar_reminder", GOOGLE_OUTBOUND]);

type Kind =
  | { feature: "install"; step: string; placement: string | null }
  | {
      feature: "calendar";
      step: "seen" | "open" | "google" | "ics" | "return";
      placement: string | null;
      via?: "outbound" | "event";
    }
  | { feature: "install_seen"; placement: string };

const PLACEMENT_LABELS: Record<string, string> = {
  header: "Header button",
  homepage: "Homepage button",
  pdf_return: "Bar after a PDF",
};
const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const meta = (row: InstallCalendarRow) =>
  row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : {};

function isGoogleOutbound(row: InstallCalendarRow): boolean {
  return (
    row.event_name === "outbound_click" &&
    text(meta(row).target_host)
      ?.toLowerCase()
      .replace(/^www\./, "") === GOOGLE_HOST
  );
}

/** What one stored row means for this report, or null when it is not part of it. */
export function classifyRow(row: InstallCalendarRow): Kind | null {
  const m = meta(row);
  if (row.event_name === CTA_IMPRESSION_EVENT) {
    const clean = sanitizeCtaImpression(m);
    if (!clean) return null;
    return clean.feature === "install_app"
      ? { feature: "install_seen", placement: clean.placement }
      : { feature: "calendar", step: "seen", placement: clean.placement };
  }
  if (row.event_name === "app_install") {
    const clean = canonicalInstallMetadata(m);
    if (!clean) return null;
    return { feature: "install", step: String(clean.action), placement: text(clean.placement) };
  }
  if (row.event_name === "calendar_reminder") {
    const clean = canonicalCalendarMetadata(m);
    if (!clean) return null;
    if (clean.action === "click")
      return clean.state === "opening"
        ? { feature: "calendar", step: "open", placement: "homepage" }
        : null;
    if (clean.provider === "google" || clean.provider === "ics")
      return {
        feature: "calendar",
        step: clean.provider,
        placement: text(clean.placement),
        via: "event",
      };
    return null;
  }
  if (isGoogleOutbound(row))
    return { feature: "calendar", step: "google", placement: null, via: "outbound" };
  if (
    (row.event_name === "session_start" || row.event_name === "page_view") &&
    text(row.utm_source)?.toLowerCase() === CALENDAR_RETURN_SOURCE
  )
    return { feature: "calendar", step: "return", placement: null };
  return null;
}

type Tagged = { row: InstallCalendarRow; kind: Kind; at: number; visitor: string; session: string };

/** Drops the outbound record of a Google tap that the reminder event already recorded. */
export function dedupeGoogleTaps(items: Tagged[]): Tagged[] {
  const eventTimes = new Map<string, number[]>();
  for (const item of items)
    if (
      item.kind.feature === "calendar" &&
      item.kind.step === "google" &&
      item.kind.via === "event"
    )
      eventTimes.set(item.session, [...(eventTimes.get(item.session) ?? []), item.at]);
  return items.filter((item) => {
    if (
      !(
        item.kind.feature === "calendar" &&
        item.kind.step === "google" &&
        item.kind.via === "outbound"
      )
    )
      return true;
    return !(eventTimes.get(item.session) ?? []).some(
      (at) => Math.abs(at - item.at) <= SAME_TAP_MS,
    );
  });
}

const visitorsOf = (items: Tagged[], test: (kind: Kind) => boolean) =>
  new Set(items.filter((i) => test(i.kind)).map((i) => i.visitor));
const countOf = (items: Tagged[], test: (kind: Kind) => boolean) =>
  items.filter((i) => test(i.kind)).length;
const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const isInstall = (step: string) => (kind: Kind) =>
  kind.feature === "install" && kind.step === step;
const isCal = (step: string, placement?: string) => (kind: Kind) =>
  kind.feature === "calendar" &&
  kind.step === step &&
  (placement === undefined || kind.placement === placement);
const isInstallSeen = (placement?: string) => (kind: Kind) =>
  kind.feature === "install_seen" && (placement === undefined || kind.placement === placement);

function metrics(items: Tagged[]) {
  const choice = (kind: Kind) =>
    kind.feature === "calendar" && (kind.step === "google" || kind.step === "ics");
  // Conversions must follow an observed exposure in the same visit.
  // Historical outbound taps and fast taps still count, but never inflate rates.
  const converted = (exposure: (k: Kind) => boolean, action: (k: Kind) => boolean) => {
    const first = new Map<string, number>();
    for (const i of items) {
      if (exposure(i.kind)) first.set(i.session, Math.min(i.at, first.get(i.session) ?? Infinity));
    }
    return new Set(
      items
        .filter((i) => action(i.kind) && i.at >= (first.get(i.session) ?? Infinity))
        .map((i) => i.visitor),
    ).size;
  };
  const installSeen = visitorsOf(items, isInstallSeen()).size;
  const installTapped = visitorsOf(items, isInstall("click")).size;
  const calendarSeen = visitorsOf(items, isCal("seen")).size;
  const calendarChose = visitorsOf(items, choice).size;
  return {
    install: {
      seenVisitors: installSeen,
      seenHeader: visitorsOf(items, isInstallSeen("header")).size,
      seenHomepage: visitorsOf(items, isInstallSeen("homepage")).size,
      tapVisitors: installTapped,
      taps: countOf(items, isInstall("click")),
      instructionsVisitors: visitorsOf(items, isInstall("instructions_open")).size,
      promptShown: countOf(items, isInstall("prompt_shown")),
      promptAccepted: countOf(items, isInstall("prompt_accepted")),
      promptDismissed: countOf(items, isInstall("prompt_dismissed")),
      promptErrors: countOf(items, isInstall("prompt_error")),
      browserInstalled: countOf(items, isInstall("browser_installed")),
      launchVisitors: visitorsOf(items, isInstall("opened_from_app")).size,
      launchVisits: new Set(
        items.filter((i) => isInstall("opened_from_app")(i.kind)).map((i) => i.session),
      ).size,
      tapRate: rate(converted(isInstallSeen(), isInstall("click")), installSeen),
    },
    calendar: {
      seenVisitors: calendarSeen,
      seenHomepage: visitorsOf(items, isCal("seen", "homepage")).size,
      seenPdfReturn: visitorsOf(items, isCal("seen", "pdf_return")).size,
      openVisitors: visitorsOf(items, isCal("open")).size,
      googleVisitors: visitorsOf(items, isCal("google")).size,
      googleTaps: countOf(items, isCal("google")),
      icsVisitors: visitorsOf(items, isCal("ics")).size,
      icsTaps: countOf(items, isCal("ics")),
      icsHomepage: countOf(items, isCal("ics", "homepage")),
      icsPdfReturn: countOf(items, isCal("ics", "pdf_return")),
      choiceVisitors: calendarChose,
      returnVisitors: visitorsOf(items, isCal("return")).size,
      returnVisits: new Set(items.filter((i) => isCal("return")(i.kind)).map((i) => i.session))
        .size,
      choiceRate: rate(converted(isCal("seen"), choice), calendarSeen),
    },
  };
}

export type InstallCalendarMetrics = ReturnType<typeof metrics>;

/**
 * @param featureRows the report's own rows (impressions, install and calendar
 *   records, Google Calendar outbound taps, calendar-tagged arrivals)
 * @param sessionRows every row of the visits those rows belong to, so the shared
 *   classifier can set aside internal, test and automated visits
 */
export function buildInstallCalendarReport(
  featureRows: InstallCalendarRow[],
  sessionRows: InstallCalendarRow[],
  now: number,
) {
  const forClassifier = sessionRows.map((row) =>
    isGoogleOutbound(row) ? { ...row, event_name: GOOGLE_OUTBOUND } : row,
  );
  const { confidence, humanIds, ruleFlagged } = classifySessions(forClassifier, {
    extraIntent: DELIBERATE,
  });

  const seen = new Set<string>();
  const tagged: Tagged[] = [];
  for (const row of featureRows) {
    const id = text(row.event_id);
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    const kind = classifyRow(row);
    const at = Date.parse(row.occurred_at);
    const session = text(row.session_id);
    if (!kind || !session || Number.isNaN(at) || at < Date.parse(REPORT_START_ISO)) continue;
    tagged.push({ row, kind, at, session, visitor: text(row.visitor_id) ?? `session:${session}` });
  }
  const all = dedupeGoogleTaps(tagged);

  const newSessions = new Set(
    sessionRows
      .filter((row) => row.is_new_visitor)
      .map((row) => text(row.session_id))
      .filter(Boolean),
  );
  const firstOf = (test: (kind: Kind) => boolean) => {
    const times = all.filter((i) => test(i.kind)).map((i) => i.at);
    return times.length ? new Date(times.reduce((a, b) => Math.min(a, b))).toISOString() : null;
  };
  const trackingSince = {
    googleTaps: GOOGLE_CLICKS_SINCE_ISO,
    installTaps: firstOf((k) => k.feature === "install"),
    calendarChoices: firstOf((k) => isCal("ics")(k)),
    impressions: firstOf(
      (k) => k.feature === "install_seen" || (k.feature === "calendar" && k.step === "seen"),
    ),
    calendarReturns: firstOf(isCal("return")),
    // P42: the calendar button's own first impression. The combined
    // "impressions" date above starts with the older Install App card, so a
    // "since 24 Dec" calendar comparison was wrong: the calendar button has
    // only been measured since its first impression.
    calendarButtonSeen: firstOf(isCal("seen")),
  };

  const ranges = songRanges(now);
  const reportFor = (key: RangeKey) => {
    const { start, end } = ranges[key];
    const inRange = all.filter((i) => (start === null || i.at >= start) && i.at < end);
    const counted = inRange.filter((i) => humanIds.has(i.session));
    const newVisitors = new Set(
      counted.filter((i) => newSessions.has(i.session)).map((i) => i.visitor),
    );
    const countedVisitors = new Set(counted.map((i) => i.visitor));
    const setAside = {
      internal: new Set<string>(),
      automated: new Set<string>(),
      unverified: new Set<string>(),
    };
    for (const item of inRange) {
      if (countedVisitors.has(item.visitor)) continue;
      const level = confidence.get(item.session);
      if (level === "internal_test") setAside.internal.add(item.visitor);
      else if (level === "suspected_automation" || ruleFlagged.has(item.session))
        setAside.automated.add(item.visitor);
      else setAside.unverified.add(item.visitor);
    }
    const group = (label: (item: Tagged) => string) => {
      const groups = new Map<string, Tagged[]>();
      for (const item of counted) {
        const name = label(item);
        const bucket = groups.get(name);
        if (bucket) bucket.push(item);
        else groups.set(name, [item]);
      }
      return [...groups]
        .map(([name, list]) => {
          const m = metrics(list);
          return {
            label: name,
            installSeen: m.install.seenVisitors,
            installTapped: m.install.tapVisitors,
            calendarSeen: m.calendar.seenVisitors,
            calendarChose: m.calendar.choiceVisitors,
          };
        })
        .sort(
          (a, b) =>
            b.installTapped + b.calendarChose - (a.installTapped + a.calendarChose) ||
            b.installSeen + b.calendarSeen - (a.installSeen + a.calendarSeen) ||
            a.label.localeCompare(b.label),
        );
    };
    const ua = (item: Tagged) => parseUserAgent(item.row.user_agent, item.row.device_type);
    return {
      start: start === null ? REPORT_START_ISO : new Date(start).toISOString(),
      end: new Date(Math.min(end, now)).toISOString(),
      totals: metrics(counted),
      setAside: {
        internal: setAside.internal.size,
        automated: setAside.automated.size,
        unverified: setAside.unverified.size,
      },
      rawRecords: tagged.filter((i) => (start === null || i.at >= start) && i.at < end).length,
      byVisitorType: group((i) => (newVisitors.has(i.visitor) ? "New" : "Returning")),
      byDevice: group((i) => capital(text(i.row.device_type) ?? "unknown")),
      byOs: group((i) => ua(i).os),
      byBrowser: group((i) => ua(i).browser),
      byPlacement: group((i) =>
        i.kind.placement
          ? (PLACEMENT_LABELS[i.kind.placement] ?? i.kind.placement)
          : i.kind.feature === "calendar" && i.kind.step === "google"
            ? "Google tap (link record only)"
            : "Not a button (app launch or calendar link visit)",
      ),
    };
  };

  return {
    generatedAt: new Date(now).toISOString(),
    trackingSince,
    ranges: Object.fromEntries(
      INSTALL_CALENDAR_RANGES.map((key) => [key, reportFor(key)]),
    ) as Record<RangeKey, ReturnType<typeof reportFor>>,
  };
}

export type InstallCalendarReport = ReturnType<typeof buildInstallCalendarReport>;
