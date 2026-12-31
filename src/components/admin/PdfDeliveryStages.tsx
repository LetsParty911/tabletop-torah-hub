import { useState } from "react";
import { csvCell } from "@/lib/open-pdf-clicks";
import { pdfDeliveryStagesCsv, type PdfDeliveryStages as Stages, type StageGroup } from "@/lib/pdf-delivery-stages";

type View = "publication" | "device" | "reader" | "source";
const VIEWS: Array<{ id: View; label: string; column: string }> = [
  { id: "publication", label: "By publication", column: "Publication" },
  { id: "device", label: "By device", column: "Device" },
  { id: "reader", label: "New or returning", column: "Reader" },
  { id: "source", label: "By source", column: "Source" },
];

function groupsFor(stages: Stages, view: View): StageGroup[] {
  if (view === "publication") return stages.byPublication;
  if (view === "device") return stages.byDevice;
  if (view === "reader") return stages.byVisitorType;
  return stages.bySource;
}

function exportCsv(groups: StageGroup[], view: View, windowStart: string) {
  const blob = new Blob([pdfDeliveryStagesCsv(groups, view, csvCell)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pdf-requests-and-redirects-by-${view}-${windowStart.slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * PDF activity in the stages the website can observe. Requests, redirects,
 * automatic loads and assembled print copies are separate facts; a request and
 * its redirect share one action ID and are never added as two actions.
 */
export default function PdfDeliveryStages({ stages, windowStart }: { stages: Stages; windowStart: string }) {
  const [view, setView] = useState<View>("publication");
  const groups = groupsFor(stages, view);
  const t = stages.totals;
  const column = VIEWS.find((v) => v.id === view)?.column ?? "";
  return (
    <div>
      <h4 className="text-sm font-semibold">PDF requests, redirects and loads — what the website can observe</h4>
      <p className="mt-1 text-xs text-muted-foreground">
        A <strong>request</strong> is a reader pressing Open PDF or Download PDF. A <strong>redirect</strong> is the server checking the publication and sending the browser on to the file; it is not a finished transfer. A <strong>viewer load</strong> happens automatically on a publication’s own page on larger screens, without a press, so phones never show one. Download PDF is offered only on a publication’s own page, so its numbers are small beside Open PDF. Saved files and printing cannot be observed. Presses of TFTT’s own Save PDF, Print and save/print help buttons are counted as presses only.
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <Stat label="Open PDF requests" value={t.openRequests} />
        <Stat label="Download PDF requests" value={t.downloadRequests} />
        <Stat label="Requests with a recorded redirect" value={t.requestsWithRedirect} note={`${t.requestsWithoutRedirect} without`} />
        <Stat label="Redirects without a recorded request" value={t.redirectsWithoutRequest} note="Not added to requests" />
        <Stat label="Open redirects issued" value={t.openRedirects} />
        <Stat label="Download redirects issued" value={t.downloadRedirects} />
        <Stat label="Viewer loads (automatic)" value={t.viewerLoads} />
        <Stat label="Print copies assembled" value={t.printCopiesReady} note={`${t.printCopySavePresses} Save PDF presses`} />
        <Stat label="Print copy opened" value={t.printCopyOpens} note="Open on an assembled copy" />
        <Stat label="Print button presses" value={t.printClicks} note="A press, not a confirmed print" />
        <Stat label="Save/print help opened" value={t.saveHelpOpens} note="iPhone/iPad help under Download PDF" />
      </dl>
      <div role="group" aria-label="Break down PDF stages" className="mt-3 flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}
            className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${view === v.id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-primary"}`}>
            {v.label}
          </button>
        ))}
      </div>
      {groups.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No PDF activity from counted visits in this period.</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">{column}</th><th className="pr-2">Open PDF requests</th><th className="pr-2">Download PDF requests</th>
                <th className="pr-2">Open redirects</th><th className="pr-2">Download redirects</th><th className="pr-2">Requests with redirect</th>
                <th className="pr-2">Viewer loads (automatic)</th>{view !== "publication" && <th className="pr-2">Print copies assembled</th>}
                <th className="pr-2">Route failures</th><th className="pr-2">Visits</th><th>Readers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {groups.map((g) => (
                <tr key={g.key}>
                  <td className={`py-1 pr-2 ${view === "device" ? "capitalize" : ""}`}>{g.label}</td>
                  <td className="pr-2 font-semibold">{g.openRequests}</td><td className="pr-2 font-semibold">{g.downloadRequests}</td>
                  <td className="pr-2">{g.openRedirects}</td><td className="pr-2">{g.downloadRedirects}</td>
                  <td className="pr-2">{g.requestsWithRedirect} of {g.openRequests + g.downloadRequests}</td>
                  <td className="pr-2">{g.viewerLoads}</td>{view !== "publication" && <td className="pr-2">{g.printCopiesReady}</td>}
                  <td className="pr-2">{g.routeFailures}</td><td className="pr-2">{g.visits}</td><td>{g.visitors}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        Counted visits only: owner, preview, test, automated and uncertain visits are left out, as everywhere in this report. A request without a recorded redirect usually means the browser opened the link somewhere that did not carry the reader’s identifier (for example an in-app browser handing off to another browser). A print copy is one combined file from My Shabbos Table and is not tied to a single publication.
        {stages.missingPublicationId > 0 ? ` ${stages.missingPublicationId} requests or redirects name no publication and appear only in the totals.` : ""}
        {groups.length > 0 && <> <button type="button" className="underline" onClick={() => exportCsv(groups, view, windowStart)}>Export this table (CSV)</button></>}
      </p>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="rounded-md border border-border bg-background/50 p-2">
      <dt className="text-[11px] font-semibold uppercase text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-serif text-xl font-bold text-primary">{value}</dd>
      {note && <dd className="text-[11px] text-muted-foreground">{note}</dd>}
    </div>
  );
}
