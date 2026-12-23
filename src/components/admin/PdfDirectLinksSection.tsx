import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { adminPdfDirectRoutes } from "@/lib/pdf-direct-routes.functions";

type Report = Awaited<ReturnType<typeof adminPdfDirectRoutes>>;

function nyDay(offsetDays = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(Date.now() + offsetDays * 86400_000));
}

export default function PdfDirectLinksSection({ accessToken }: { accessToken: string }) {
  const fetchReport = useServerFn(adminPdfDirectRoutes);
  const [from, setFrom] = useState(nyDay(-6));
  const [to, setTo] = useState(nyDay());
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      setReport(await fetchReport({ data: { accessToken, from, to } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [accessToken]);

  const s = report?.summary;
  return (
    <section id="pdf-direct-links" className="rounded-lg border bg-card p-4 sm:p-6 space-y-4">
      <div>
        <h2 className="font-serif text-2xl font-bold text-primary">Direct PDF links</h2>
        <p className="text-sm text-muted-foreground">
          PDF and download links requested without the site’s own click tracking, such as a pasted or forwarded link.
          These are request counts only: not visitors, not deliberate clicks, and not proof that a file finished
          downloading or was read. They are kept apart from every visitor and PDF figure above. Known bots, link
          previews, browser preloading, admin and preview requests are left out where they can be recognised. Counting
          began when this tally was introduced; days are New York (Eastern).
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border px-2 py-1 bg-background" /></label>
        <label className="flex flex-col">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border px-2 py-1 bg-background" /></label>
        <button onClick={load} disabled={loading} className="rounded-md border px-3 py-1.5 hover:bg-muted">{loading ? "Loading…" : "Apply"}</button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {report && s && (s.totalRequests === 0 ? (
        <p className="text-sm text-muted-foreground">No direct PDF link requests recorded in this range.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {([
              ["All direct requests", s.totalRequests],
              ["Open links issued", s.openLinksIssued],
              ["Download links issued", s.downloadLinksIssued],
              ["Not found", s.notFound],
              ["Failed", s.failed],
              ["Unverified tracking details", s.unverifiedLinks],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-md border p-3"><div className="text-xs text-muted-foreground">{label}</div><div className="text-2xl font-bold tabular-nums">{value.toLocaleString()}</div></div>
            ))}
          </div>
          {report.titlesUnavailable && <p className="text-xs text-muted-foreground">Publication titles could not be loaded; counts are complete.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b"><th scope="col" className="py-1 pr-3">Publication</th><th scope="col" className="py-1 pr-3">Reading</th><th scope="col" className="py-1 pr-3 text-right">Open</th><th scope="col" className="py-1 pr-3 text-right">Download</th><th scope="col" className="py-1 pr-3 text-right">Not found</th><th scope="col" className="py-1 text-right">Failed</th></tr>
              </thead>
              <tbody>
                {s.publications.slice(0, 100).map((p) => (
                  <tr key={p.publicationId} className="border-b align-top">
                    <td className="py-1 pr-3 break-words">{p.title}</td>
                    <td className="py-1 pr-3 whitespace-nowrap">{p.parsha ? `${p.parsha}${p.year ? ` ${p.year}` : ""}` : "—"}</td>
                    <td className="py-1 pr-3 text-right tabular-nums">{p.openLinksIssued}</td>
                    <td className="py-1 pr-3 text-right tabular-nums">{p.downloadLinksIssued}</td>
                    <td className="py-1 pr-3 text-right tabular-nums">{p.notFound}</td>
                    <td className="py-1 text-right tabular-nums">{p.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ))}
    </section>
  );
}
