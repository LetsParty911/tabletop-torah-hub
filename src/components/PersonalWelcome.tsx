import { useEffect, useMemo, useRef, useState } from "react";
import { displayReadingName } from "@/lib/parshiyos";
import { additions, crossWeekAdditions, greeting, newForReadingLine, HISTORY_KEY, localClock, makeSnapshot, mergeSnapshot, newPublicationsLine, readSnapshot, type Snapshot } from "@/lib/personal-welcome";

type Props = {
  readingDate: string | null;
  readingKey: string | null;
  publishedIds: string[];
  catalogueFresh: boolean;
  referenceTime: number | null;
  holidayCollection: boolean;
  yomKippur: boolean;
  /** Server-stable: a count could appear for this collection, so its line height is reserved from first paint. */
  countPossible?: boolean;
};

/** The existing homepage owns the Parsha title and publication status. No request or analytics is added. */
export function PersonalWelcome({ readingDate, readingKey, publishedIds, catalogueFresh, referenceTime, holidayCollection, yomKippur, countPossible = false }: Props) {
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
    // localStorage has no cross-tab transaction: a tab opened at the same instant can
    // read the history before this tab's locked write becomes visible to it, and then
    // write its own IDs without ours. When another tab's history arrives (storage
    // event), and once more after a short delay, re-merge our IDs under the same lock.
    // Writes only when IDs are missing, so tabs settle on the union and stop.
    const heal = () => {
      if (cancelled || !current || current.ids.length === 0) return;
      try {
        if (typeof navigator.locks?.request !== "function") return;
        void navigator.locks.request(HISTORY_KEY, () => {
          if (cancelled) return;
          try {
            const stored = readSnapshot(localStorage.getItem(HISTORY_KEY));
            const merged = mergeSnapshot(stored, current);
            if (merged && JSON.stringify(merged) !== JSON.stringify(stored)) localStorage.setItem(HISTORY_KEY, JSON.stringify(merged));
          } catch { /* unavailable */ }
        }).catch(() => {});
      } catch { /* unavailable */ }
    };
    const onStorage = (event: StorageEvent) => { if (event.key === HISTORY_KEY || event.key === null) heal(); };
    window.addEventListener("storage", onStorage);
    const recheck = window.setTimeout(heal, 1000);
    return () => { cancelled = true; window.removeEventListener("storage", onStorage); window.clearTimeout(recheck); };
  }, [current, currentSignature]);

  useEffect(() => {
    const started = performance.now();
    const update = () => setClock(localClock(new Date(), referenceTime === null ? null : referenceTime + (performance.now() - started)));
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [referenceTime]);

  const verified = !!currentSignature && verifiedSignature === currentSignature;
  // Same week: "N new publications since your last visit". Last visit in an earlier week (P27 part 4):
  // "N new publications for Va'eira since your last visit". Both only once the stored history is verified.
  const news = verified
    ? newPublicationsLine(additions(previous, current)) ?? newForReadingLine(crossWeekAdditions(previous, current), readingKey ? displayReadingName(readingKey) : null)
    : null;
  return (
    <div className="mx-auto mb-1 max-w-xl text-center print:hidden" role="region" aria-label="Welcome">
      <p className="min-h-[1rem] text-[13px] font-medium leading-tight text-muted-foreground">
        {clock?.label ?? "Torah For The Table"}
      </p>
      <p className="mt-0.5 font-serif text-sm font-semibold leading-snug text-primary sm:text-base">
        {greeting(clock, returning)}
      </p>
      {holidayCollection && <p className="text-xs text-muted-foreground sm:text-sm">{yomKippur ? "Wishing you a meaningful Yom Kippur." : "Wishing you a meaningful Yom Tov."}</p>}
      {/* Reserve the count line (one line: 1rem / sm 1.25rem) so a returning visitor's late count does not move the page. */}
      {countPossible && !holidayCollection
        ? <div className="min-h-[1rem] sm:min-h-[1.25rem]" data-welcome-count-slot="">{news && <p className="text-xs font-semibold leading-4 text-primary sm:text-sm sm:leading-5">{news}</p>}</div>
        : news && <p className="text-xs font-semibold text-primary sm:text-sm">{news}</p>}
    </div>
  );
}
