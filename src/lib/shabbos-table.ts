export type TableIssue = { id: string; title: string; page_count: number | null };

export function pageSummary(items: TableIssue[]) {
  const count = items.reduce((n, r) => n + (r.page_count && r.page_count > 0 ? r.page_count : 0), 0);
  if (items.some(r => !r.page_count || r.page_count < 1)) return count ? count + "+ pages" : "Page count pending";
  return count + (count === 1 ? " page" : " pages");
}

// Do not synthesize Open PDF clicks or reuse the retired bundle metrics.
// A fresh public route request checks availability for each issue.
export async function prepareTable(items: TableIssue[], edition: string, signal: AbortSignal,
  progress: (message: string) => void) {
  if (!items.length) throw new Error("Choose a publication first.");
  const { PDFDocument } = await import("pdf-lib");
  const output = await PDFDocument.create();
  for (const [i, item] of items.entries()) {
    signal.throwIfAborted();
    progress(`Preparing ${i + 1} of ${items.length} · ${item.title}`);
    const request = new AbortController();
    const stop = () => request.abort();
    signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, 45000);
    try {
      const response = await fetch("/view/" + encodeURIComponent(item.id) + "/pdf", {
        credentials: "same-origin", cache: "no-store", signal: request.signal,
      });
      if (!response.ok) throw new Error();
      const bytes = await response.arrayBuffer();
      signal.throwIfAborted();
      const source = await PDFDocument.load(bytes);
      if (!source.getPageCount()) throw new Error();
      const pages = await output.copyPages(source, source.getPageIndices());
      pages.forEach(page => output.addPage(page));
    } catch {
      signal.throwIfAborted();
      throw new Error(`Couldn’t prepare “${item.title}”. Try again, open it individually, or remove it from your list.`);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  }
  signal.throwIfAborted();
  progress("Finishing your print copy…");
  output.setTitle("My Shabbos Table — " + edition);
  const bytes = new Uint8Array(await output.save());
  signal.throwIfAborted();
  return { blob: new Blob([bytes.buffer], { type: "application/pdf" }), pages: output.getPageCount() };
}
