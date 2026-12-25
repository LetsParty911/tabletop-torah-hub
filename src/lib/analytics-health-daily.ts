// Read-only daily tracking check for one completed New York day. It only reads
// rows already loaded. Volume is compared with the same weekday in earlier
// weeks, and is not judged on Shabbos, Yom Tov or a closure day.

import { addDaysToDayKey, newYorkDayWindow } from "./admin-reports";
import { classifySessions } from "./human-sessions";
import { isOpenPdfClick } from "./open-pdf-clicks";
import { rowsInWindow, type ReportRow } from "./engagement-report";

export type DayKind = "normal" | "shabbos" | "yom_tov" | "closure";

const YOM_TOV: Record<string, number[]> = {
  Tishri: [1, 2, 10, 15, 16, 22, 23],
  Nisan: [15, 16, 21, 22],
  Sivan: [6, 7],
};
const HEBREW = new Intl.DateTimeFormat("en-US-u-ca-hebrew", {
  timeZone: "UTC",
  month: "long",
  day: "numeric",
});

export function dayKind(dayKey: string, closedDays: readonly string[] = []): DayKind {
  if (closedDays.includes(dayKey)) return "closure";
  const noon = new Date(`${dayKey}T12:00:00Z`);
  if (noon.getUTCDay() === 6) return "shabbos";
  const parts = HEBREW.formatToParts(noon);
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = Number(parts.find((p) => p.type === "day")?.value);
  return YOM_TOV[month]?.includes(day) ? "yom_tov" : "normal";
}

export type DailyCheck = { name: string; status: "ok" | "attention" | "skipped"; detail: string };
export type DailyHealth = {
  dayKey: string;
  dayKind: DayKind;
  status: "ok" | "attention";
  baselineDays: string[];
  checks: DailyCheck[];
};

const CORE_EVENTS = [
  "session_start",
  "page_view",
  "publication_impression",
  "publication_click",
  "pdf_route_result",
];
const DEDUPED_EVENTS = new Set([
  "session_start",
  "page_view",
  "publication_click",
  "download",
  "pdf_route_result",
  "download_served",
]);
const BASELINE_WEEKS = 4;
const MIN_EVENT_BASELINE = 5;
const MIN_DECLINE_BASELINE = 20;
const DECLINE_RATIO = 0.4;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function daySnapshot(rows: readonly ReportRow[], dayKey: string) {
  const day = rowsInWindow(rows, newYorkDayWindow(dayKey));
  const classified = classifySessions(day);
  const usable: ReportRow[] = [];
  const human: ReportRow[] = [];
  for (const row of day) {
    const label = classified.confidence.get(text(row.session_id));
    if (label === "internal_test" || label === "suspected_automation") continue;
    usable.push(row);
    if (classified.humanIds.has(text(row.session_id))) human.push(row);
  }
  const events = new Map<string, number>();
  for (const row of usable)
    events.set(row.event_name ?? "", (events.get(row.event_name ?? "") ?? 0) + 1);
  return {
    total: day.length,
    usable,
    events,
    visitors: new Set(human.map((r) => text(r.visitor_id)).filter(Boolean)).size,
    pdfRequests: human.filter((r) => isOpenPdfClick(r) || r.event_name === "download").length,
  };
}

export function evaluateDailyHealth(
  rows: readonly ReportRow[],
  dayKey: string,
  options: { closedDays?: readonly string[] } = {},
): DailyHealth {
  const closed = options.closedDays ?? [];
  const kind = dayKind(dayKey, closed);
  const today = daySnapshot(rows, dayKey);

  // Same weekday, ordinary weeks only, and only weeks the loaded rows cover.
  const earliest = rows.reduce((min, r) => (r.occurred_at < min ? r.occurred_at : min), "9999");
  const baselineDays: string[] = [];
  for (let week = 1; week <= BASELINE_WEEKS; week += 1) {
    const key = addDaysToDayKey(dayKey, -7 * week);
    if (dayKind(key, closed) === "normal" && earliest < newYorkDayWindow(key).end)
      baselineDays.push(key);
  }
  const baseline = baselineDays.map((key) => daySnapshot(rows, key));
  const checks: DailyCheck[] = [];

  const skip =
    kind !== "normal"
      ? `Not judged: ${kind.replace("_", " ")} day.`
      : baseline.length < 2
        ? "Not judged: fewer than two comparable earlier weeks."
        : null;

  if (skip) {
    checks.push({ name: "Missing events", status: "skipped", detail: skip });
    checks.push({ name: "Unexpected decline", status: "skipped", detail: skip });
  } else {
    const missing = CORE_EVENTS.filter(
      (name) =>
        !today.events.get(name) &&
        median(baseline.map((d) => d.events.get(name) ?? 0)) >= MIN_EVENT_BASELINE,
    );
    checks.push({
      name: "Missing events",
      status: missing.length ? "attention" : "ok",
      detail: missing.length
        ? `No ${missing.join(", ")} recorded, although earlier weeks had them.`
        : "Every usual event type arrived.",
    });
    const drops: string[] = [];
    for (const [label, pick] of [
      ["visitors", (d: typeof today) => d.visitors],
      ["PDF opens and download requests", (d: typeof today) => d.pdfRequests],
    ] as const) {
      const usual = median(baseline.map(pick));
      if (usual >= MIN_DECLINE_BASELINE && pick(today) < usual * DECLINE_RATIO) {
        drops.push(`${label}: ${pick(today)} against a usual ${usual}`);
      }
    }
    checks.push({
      name: "Unexpected decline",
      status: drops.length ? "attention" : "ok",
      detail: drops.length
        ? drops.join("; ")
        : `${today.visitors} visitors; within the usual range for this weekday.`,
    });
  }

  const seen = new Set<string>();
  let considered = 0;
  let duplicates = 0;
  for (const row of today.usable) {
    if (!DEDUPED_EVENTS.has(row.event_name ?? "")) continue;
    considered += 1;
    const key = [
      row.session_id,
      row.event_name,
      row.publication_id,
      row.path,
      row.metadata?.["action"],
      row.metadata?.["action_id"],
      row.occurred_at.slice(0, 19),
    ].join("|");
    if (seen.has(key)) duplicates += 1;
    seen.add(key);
  }
  const tooMany = duplicates >= 5 && duplicates > considered * 0.02;
  checks.push({
    name: "Duplicate events",
    status: tooMany ? "attention" : "ok",
    detail: `${duplicates} of ${considered} repeat another event within the same second.`,
  });

  const missingPaths = new Map<string, number>();
  let routeFailures = 0;
  for (const row of today.usable) {
    if (row.event_name === "error" && row.metadata?.["error_code"] === "not_found") {
      const path = text(row.path) || "(unknown)";
      missingPaths.set(path, (missingPaths.get(path) ?? 0) + 1);
    }
    if (row.event_name === "pdf_route_result" && Number(row.metadata?.["http_status"]) >= 400)
      routeFailures += 1;
  }
  const notFound = [...missingPaths.values()].reduce((a, b) => a + b, 0);
  const repeated = [...missingPaths.entries()]
    .filter(([, count]) => count >= 3)
    .map(([path]) => path);
  checks.push({
    name: "Broken routes",
    status: repeated.length || notFound >= 10 || routeFailures >= 3 ? "attention" : "ok",
    detail: `Page-not-found views: ${notFound}${repeated.length ? ` (repeated: ${repeated.slice(0, 5).join(", ")})` : ""}; ${routeFailures} failed PDF requests.`,
  });

  const scriptErrors = today.usable.filter(
    (row) =>
      row.event_name === "error" &&
      ["js_error", "chunk_load_failed"].includes(String(row.metadata?.["error_code"])),
  );
  const affected = new Set(scriptErrors.map((row) => row.session_id)).size;
  checks.push({
    name: "Browser script errors",
    status: affected >= 5 ? "attention" : "ok",
    detail: `${scriptErrors.length} script errors in ${affected} visits.`,
  });

  const answered = new Set<string>();
  for (const row of today.usable) {
    if (row.event_name === "pdf_route_result" || row.event_name === "download_served") {
      answered.add(text(row.metadata?.["action_id"]));
    }
  }
  const requests = new Set(
    today.usable
      .filter((r) => r.event_name === "download")
      .map((r) => text(r.metadata?.["action_id"]))
      .filter(Boolean),
  );
  const unanswered = [...requests].filter((id) => !answered.has(id)).length;
  const printFailed = new Set<string>();
  const printReady = new Set<string>();
  for (const row of today.usable) {
    if (row.event_name !== "my_table_pdf") continue;
    const attempt = text(row.metadata?.["attempt_id"]);
    if (row.metadata?.["action"] === "failed") printFailed.add(attempt);
    if (row.metadata?.["action"] === "ready") printReady.add(attempt);
  }
  const downloadsBad = unanswered >= 5 && unanswered > requests.size * 0.25;
  const printBad =
    printFailed.size >= 3 && printFailed.size > (printFailed.size + printReady.size) * 0.2;
  checks.push({
    name: "Delivery failures",
    status: downloadsBad || printBad ? "attention" : "ok",
    detail: `${unanswered} of ${requests.size} download requests have no server response on record; ${printFailed.size} print copies failed, ${printReady.size} ready.`,
  });

  if (kind === "normal" && today.total === 0) {
    checks.unshift({
      name: "Ingestion",
      status: "attention",
      detail: "No events at all were stored for this day.",
    });
  }

  return {
    dayKey,
    dayKind: kind,
    status: checks.some((c) => c.status === "attention") ? "attention" : "ok",
    baselineDays,
    checks,
  };
}
