import { useEffect, useMemo, useRef, useState } from "react";
import { additions, greeting, HISTORY_KEY, localClock, makeSnapshot, mergeSnapshot, newPublicationsLine, readSnapshot, type Snapshot } from "@/lib/personal-welcome";

type Props = {
  readingDate: string | null;
  readingKey: string | null;
  publishedIds: string[];
  catalogueFresh: boolean;
  referenceTime: number | null;
  holidayCollection: boolean;
  yomKippur: boolean;
};

/** The existing homepage owns the Parsha title and publication status. No request or analytics is added. */
export function PersonalWelcome({ readingDate, readingKey, publishedIds, catalogueFresh, referenceTime, holidayCollection, yomKippur }: Props) {
  const [clock, setClock] = useState<ReturnType<typeof localClock>>(null);
  const prior = useRef<Snapshot | null>(null);
  const loaded = useRef(false);
  const [previous, setPrevious] = useState<Snapshot | null>(null);
  const [returning, setReturning] = useState(false);
  const [verifiedSignature, setVerifiedSignature] = useState<string | null>(null);
  const idsKey = JSON.stringify([...new Set(publishedIds)].sort());
  const current = useMemo(() => catalogueFresh ? makeSnapshot(readingDate, readingKey, JSON.parse(idsKey)) : null,
    [catalogueFresh, readingDate, readingKey, idsKey]);
  const currentSignature = current ? JSON.stringify(current) : null;

  useEffect(() => {
    let cancelled = false;
    const capture = () => {
      if (loaded.current) return;
      loaded.current = true;
      try {
        prior.current = readSnapshot(localStorage.getItem(HISTORY_KEY));
        const visited = localStorage.getItem(HISTORY_KEY + ".visited") === "1";
        setReturning(visited || prior.current !== null);
        localStorage.setItem(HISTORY_KEY + ".visited", "1");
      } catch { /* unavailable */ }
      setPrevious(prior.current);
    };
    const sync = () => {
      if (cancelled) return false;
      capture();
      if (!current || current.ids.length === 0) return false;
      try {
        const merged = mergeSnapshot(readSnapshot(localStorage.getItem(HISTORY_KEY)), current);
        if (!merged) return false;
        localStorage.setItem(HISTORY_KEY, JSON.stringify(merged));
        return true;
      } catch { return false; }
    };
    // Serialize read/merge/write across tabs. On browser/storage failure, the greeting
    // remains available but an exact count is deliberately not shown.
    try {
      if (typeof navigator.locks?.request === "function") {
        void navigator.locks.request(HISTORY_KEY, () => {
          if (cancelled) return;
          setVerifiedSignature(sync() ? currentSignature : null);
        }).catch(() => { if (!cancelled) { setVerifiedSignature(null); capture(); } });
      } else {
        capture();
      }
    } catch { setVerifiedSignature(null); capture(); }
    return () => { cancelled = true; };
  }, [current, currentSignature]);

  useEffect(() => {
    const started = performance.now();
    const update = () => setClock(localClock(new Date(), referenceTime === null ? null : referenceTime + (performance.now() - started)));
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [referenceTime]);

  const news = currentSignature && verifiedSignature === currentSignature ? newPublicationsLine(additions(previous, current)) : null;
  return (
    <div className="mx-auto mb-1 max-w-xl text-center print:hidden" role="region" aria-label="Welcome">
      <p className="min-h-[1rem] text-[11px] font-medium leading-tight text-muted-foreground sm:text-xs">
        {clock?.label ?? "Torah For The Table"}
      </p>
      <p className="mt-0.5 font-serif text-base font-bold leading-snug text-primary sm:text-lg">
        {greeting(clock, returning)}
      </p>
      {holidayCollection && <p className="text-xs text-muted-foreground sm:text-sm">{yomKippur ? "Wishing you a meaningful Yom Kippur." : "Wishing you a meaningful Yom Tov."}</p>}
      {news && <p className="text-xs font-semibold text-primary sm:text-sm">{news}</p>}
    </div>
  );
}
