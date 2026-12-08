import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Download, ExternalLink, Minus, Plus, Printer } from "lucide-react";
import { getSessionId, getVisitorId, trackFp, type PublicationContext } from "@/lib/first-party-analytics";
import { pdfActionHrefs } from "@/lib/collection-status";
import { pilotActionId, readerCanvasScale } from "@/lib/integrated-reader-pilot";
import { recordPdfAction } from "@/components/DownloadToPrintButton";
import { SharePublicationButton } from "@/components/SharePublicationButton";

type Props = {
  publicationId: string;
  title: string;
  parsha?: string | null;
  jewishYear?: number | null;
  publisher?: string | null;
  series?: string | null;
  search: string;
};

const control = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-accent/50 bg-background px-2.5 text-sm font-semibold text-primary hover:bg-accent/10 disabled:opacity-40";

export function IntegratedPdfReader(props: Props) {
  const { publicationId, title, parsha, jewishYear, publisher, series, search } = props;
  const urls = pdfActionHrefs(publicationId);
  const context: PublicationContext = { publication_id: publicationId, publication_title: title, publication_series: series ?? null, publisher: publisher ?? null, parsha: parsha ?? null, jewish_year: jewishYear ?? null };
  const contextRef = useRef(context);
  contextRef.current = context;
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(320);
  const [pageInput, setPageInput] = useState("1");
  const [status, setStatus] = useState<"loading" | "rendering" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const openedRef = useRef(false);
  const pagesSeenRef = useRef(new Set<number>());
  const visibleRef = useRef(false);
  const pageVisibleRef = useRef(false);
  const latestInteractionRef = useRef(Date.now());
  const actionId = pilotActionId(search);
  const emit = (action: string, metadata: Record<string, unknown> = {}) => {
    trackFp("pdf_reader_engagement", { ...contextRef.current, metadata: { viewer: "integrated", action, ...metadata } });
  };

  // Browser-only PDF.js/worker import; the homepage bundle never loads it.
  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setDoc(null);
    setPage(1);
    setPageInput("1");
    setStatus("loading");
    const fail = () => {
      if (cancelled) return;
      cancelled = true;
      setStatus("failed");
      emit("load_failed");
      void loadingTask?.destroy().catch(() => {});
    };
    timer = setTimeout(fail, 30_000);
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        const url = new URL(urls.open, window.location.origin);
        // Only correlate a deliberate opening. Never put visitor/session IDs in the reader URL.
        if (actionId) {
          url.searchParams.set("a", actionId);
          url.searchParams.set("v", getVisitorId());
          url.searchParams.set("s", getSessionId());
        }
        loadingTask = pdfjs.getDocument({ url: url.toString(), isEvalSupported: false });
        const loaded = await loadingTask.promise;
        if (cancelled) return;
        clearTimeout(timer);
        setDoc(loaded);
        setStatus("rendering");
      } catch { clearTimeout(timer); fail(); }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void loadingTask?.destroy().catch(() => {});
    };
    // The route keys this component by publication ID.
  }, [publicationId, attempt, actionId]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const update = () => setWidth(Math.max(1, Math.floor(frame.clientWidth - 16)));
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!doc || !surface) return;
    let cancelled = false;
    let task: RenderTask | undefined;
    let canvas: HTMLCanvasElement | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setStatus("rendering");
    pageVisibleRef.current = false;
    const fail = () => {
      if (cancelled) return;
      cancelled = true;
      task?.cancel();
      surface.replaceChildren();
      setStatus("failed");
      emit("render_failed", { page, page_count: doc.numPages });
    };
    timer = setTimeout(fail, 30_000);
    void (async () => {
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const { displayScale, renderScale } = readerCanvasScale(base.width, base.height, width, zoom, window.devicePixelRatio || 1);
        const viewport = pdfPage.getViewport({ scale: renderScale });
        canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.width = Math.round(base.width * displayScale) + "px";
        canvas.style.height = Math.round(base.height * displayScale) + "px";
        canvas.style.display = "block";
        canvas.style.maxWidth = "none";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `${title}, page ${page} of ${doc.numPages}`);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable");
        task = pdfPage.render({ canvas, canvasContext: ctx, viewport, background: "#ffffff" });
        await task.promise;
        if (cancelled) return;
        clearTimeout(timer);
        surface.replaceChildren(canvas);
        setStatus("ready");
        if (!openedRef.current) {
          openedRef.current = true;
          trackFp("pdf_open", { ...contextRef.current, metadata: { viewer: "integrated", page_count: doc.numPages, first_render: true } });
        }
      } catch { clearTimeout(timer); fail(); }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      task?.cancel();
      surface.replaceChildren();
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    };
  }, [doc, page, width, zoom, title]);

  // Count a page only after rendering and actual foreground visibility.
  // Intersection + a short dwell avoids counting rapid page flipping as reading.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (status !== "ready" || !surface || !doc || typeof IntersectionObserver === "undefined") return;
    let dwell: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(dwell);
      if (visibleRef.current && document.visibilityState === "visible" && !pagesSeenRef.current.has(page)) {
        dwell = setTimeout(() => {
          if (!visibleRef.current || document.visibilityState !== "visible" || pagesSeenRef.current.has(page)) return;
          pagesSeenRef.current.add(page);
          emit("page_visible", { page, page_count: doc.numPages });
        }, 750);
      }
    };
    const io = new IntersectionObserver(entries => {
      const entry = entries[0];
      visibleRef.current = !!entry?.isIntersecting && entry.intersectionRect.height >= Math.min(120, entry.boundingClientRect.height / 2);
      pageVisibleRef.current = visibleRef.current;
      check();
    }, { threshold: [0, .02, .05, .1, .2, .5, 1] });
    io.observe(surface);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(dwell); io.disconnect();
      visibleRef.current = false; pageVisibleRef.current = false;
      document.removeEventListener("visibilitychange", check);
    };
  }, [status, page, doc]);

  // Sample foreground viewer time; pause when hidden, out of view or idle.
  useEffect(() => {
    if (status !== "ready") return;
    let last = performance.now();
    let seconds = 0;
    let previouslyActive = false;
    const flush = () => {
      if (seconds > 0) emit("foreground_time", { page, active_seconds: seconds });
      seconds = 0;
    };
    const active = () => pageVisibleRef.current && document.visibilityState === "visible" && document.hasFocus() && Date.now() - latestInteractionRef.current < 90_000;
    const tick = () => {
      const now = performance.now();
      const currentlyActive = active();
      // Do not credit intervals which start or end inactive, or throttled timers.
      if (currentlyActive && previouslyActive && now - last >= 700 && now - last <= 1500) seconds++;
      last = now;
      previouslyActive = currentlyActive;
      if (seconds >= 10) flush();
    };
    const onVisibility = () => { last = performance.now(); previouslyActive = false; flush(); };
    const onInteraction = () => { latestInteractionRef.current = Date.now(); };
    const interval = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    window.addEventListener("blur", onVisibility);
    const frame = frameRef.current;
    frame?.addEventListener("scroll", onInteraction, { passive: true });
    frame?.addEventListener("pointerdown", onInteraction, { passive: true });
    frame?.addEventListener("keydown", onInteraction);
    return () => {
      clearInterval(interval);
      flush();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
      window.removeEventListener("blur", onVisibility);
      frame?.removeEventListener("scroll", onInteraction);
      frame?.removeEventListener("pointerdown", onInteraction);
      frame?.removeEventListener("keydown", onInteraction);
    };
  }, [status, page]);

  const go = (next: number) => {
    latestInteractionRef.current = Date.now();
    const target = Math.max(1, Math.min(doc?.numPages ?? 1, next));
    setPage(target);
    setPageInput(String(target));
    frameRef.current?.scrollTo?.({ top: 0, left: 0 });
  };
  const changeZoom = (next: number) => {
    latestInteractionRef.current = Date.now();
    const z = Math.max(.75, Math.min(3, next));
    if (z === zoom) return;
    setZoom(z);
    emit("zoom", { page, zoom_percent: Math.round(z * 100) });
  };

  return (
    <section aria-label={`TFTT PDF reader: ${title}`} className="rounded-xl border border-accent/40 bg-background">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-accent/30 bg-background p-2 sm:p-3">
        <div className="flex flex-wrap gap-2">
          <a className={control} href={urls.open} target="_blank" rel="nofollow noopener noreferrer"
            onClick={() => trackFp("print_click", { ...contextRef.current, metadata: { viewer: "integrated", entry_point: "reader_toolbar", method: "original_pdf", page } })}
            aria-label={`Print original PDF: ${title}`} title="Opens the original PDF for printing">
            <Printer className="h-4 w-4" aria-hidden="true" /> Print
          </a>
          <a className={control} href={urls.download}
            onClick={event => recordPdfAction(event, "download", urls.open, { publicationId, publicationTitle: title, publicationName: series ?? undefined, publicationSeries: series, parsha, publisher, jewishYear })}
            aria-label={`Download original PDF: ${title}`}>
            <Download className="h-4 w-4" aria-hidden="true" /> Download
          </a>
          <SharePublicationButton pdfId={publicationId} title={title} parsha={parsha} variant="menu" />
          <a className={control} href={urls.open} target="_blank" rel="nofollow noopener noreferrer"
            onClick={() => emit("native_fallback", { page })}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Original
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" className={control} disabled={!doc || page <= 1} onClick={() => go(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          <label className="flex items-center gap-1 text-sm"><span className="sr-only">Page number</span><input className="w-12 rounded border border-accent/40 bg-background px-1 py-2 text-center" type="number" min={1} max={doc?.numPages ?? 1} value={pageInput} disabled={!doc} onChange={e => setPageInput(e.target.value)} onBlur={() => { const n = Number(pageInput); if (Number.isInteger(n) && n > 0) go(n); else setPageInput(String(page)); }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} /> / {doc?.numPages ?? "–"}</label>
          <button type="button" className={control} disabled={!doc || page >= doc.numPages} onClick={() => go(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
          <button type="button" className={control} disabled={!doc || zoom <= .75} onClick={() => changeZoom(zoom - .25)} aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
          <button type="button" className={control} disabled={!doc || zoom >= 3} onClick={() => changeZoom(zoom + .25)} aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
          <button type="button" className={control} disabled={!doc || zoom === 1} onClick={() => changeZoom(1)}>Fit width</button>
        </div>
        <p className="w-full text-xs text-muted-foreground">Print opens the original PDF; choose Print in your device's PDF viewer. Download also preserves the original file.</p>
      </div>
      <div ref={frameRef} className="min-h-[220px] overflow-auto bg-muted p-2" tabIndex={0} aria-label="PDF page display">
        {status !== "ready" && status !== "failed" && <p role="status" className="py-8 text-center text-sm text-muted-foreground">{status === "loading" ? "Loading publication…" : "Preparing page…"}</p>}
        {status === "failed" && <div role="alert" className="space-y-3 py-6 text-center">
          <p>The integrated reader could not display this PDF. You can still open or download the original.</p>
          <button type="button" className={control} onClick={() => setAttempt(n => n + 1)}>Try again</button>
          <a className={control} href={urls.open} target="_blank" rel="noopener noreferrer" onClick={() => emit("native_fallback", { page })}>Open original PDF</a>
        </div>}
        <div ref={surfaceRef} className={`mx-auto w-max max-w-none bg-white shadow-sm ${status === "ready" ? "" : "hidden"}`} />
      </div>
      <p className="p-2 text-xs text-muted-foreground">For selectable text, assistive technology or device-specific PDF tools, use Original.</p>
    </section>
  );
}
