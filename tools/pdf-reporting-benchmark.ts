import { readFileSync } from "node:fs";
import { attributePdfAccessRows, possibleLegacyOverlapRedirectIds, summarizePdfAccess, type PdfAccessRow } from "../src/lib/pdf-access";

// Read-only local benchmark. Input is a protected local raw-event projection;
// output contains counts/timing only, never visitor IDs, titles or metadata.
const path = process.argv[2];
const beforePath = process.argv[3];
if (!path || !beforePath) throw new Error("Provide local event JSON and baseline module paths");
const rows = JSON.parse(readFileSync(path, "utf8")) as PdfAccessRow[];
const before = await import(beforePath);
function median(fn: () => unknown, repeats = 21) {
  fn();
  const samples = Array.from({ length: repeats }, () => { const start = performance.now(); fn(); return performance.now() - start; }).sort((a, b) => a - b);
  return Number((samples[Math.floor(samples.length / 2)] ?? 0).toFixed(3));
}
const end = Date.parse("2026-12-03T23:45:00Z");
const output = [7, 30, 90].map(days => {
  const inWindow = rows.filter(r => Date.parse(r.occurred_at) >= end - days * 86400000 && Date.parse(r.occurred_at) < end);
  const kept = new Set(inWindow.map(r => r.session_id).filter((s): s is string => Boolean(s)));
  return { days, downloadEvidenceRows: inWindow.length,
    beforeMatchingMs: median(() => before.possibleLegacyOverlapRedirectIds(inWindow)),
    afterMatchingMs: median(() => possibleLegacyOverlapRedirectIds(inWindow)),
    attributionAndSummaryMs: median(() => summarizePdfAccess(attributePdfAccessRows(inWindow, rows), kept)),
  };
});
// Adversarial same-context bucket: separated clicks and redirects prevent early
// matches, exposing the former quadratic scan rather than friendly short hits.
const dense = Array.from({ length: 20000 }, (_, i): PdfAccessRow => ({
  event_name: i < 10000 ? "download" : "download_served", event_id: `stress-${i}`,
  occurred_at: new Date(Date.UTC(2026, 8, 1) + i * 60000).toISOString(),
  visitor_id: "stress", session_id: "stress", publication_id: "stress",
  metadata: i < 10000 ? {} : { action_id: `stress-${i}` },
}));
console.log(JSON.stringify({ realistic: output, stress: { rows: dense.length,
  beforeMatchingMs: median(() => before.possibleLegacyOverlapRedirectIds(dense), 5),
  afterMatchingMs: median(() => possibleLegacyOverlapRedirectIds(dense), 5),
} }, null, 2));