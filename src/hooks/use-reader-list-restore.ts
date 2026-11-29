import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { currentListOrigin, type ReaderListState } from "@/lib/reader-origin";

/** Restore filters before restoring the saved scroll offset on the next committed render. */
export function useReaderListRestore<K extends ReaderListState["kind"]>(
  kind: K,
  apply: (list: Extract<ReaderListState, { kind: K }>) => void,
  edition?: string,
) {
  const entry = useRouterState({ select: (s) => s.location.state?.__TSR_key ?? s.location.state?.key });
  const applyRef = useRef(apply);
  const applied = useRef<string | null>(null);
  const [scroll, setScroll] = useState<{ key: string; y: number } | null>(null);
  useEffect(() => { applyRef.current = apply; }, [apply]);
  useEffect(() => {
    const origin = currentListOrigin(kind, edition);
    if (!origin) {
      applied.current = null;
      setScroll(null);
      return;
    }
    if (applied.current === origin.sourceKey) return;
    applied.current = origin.sourceKey;
    applyRef.current(origin.list as Extract<ReaderListState, { kind: K }>);
    setScroll({ key: origin.sourceKey, y: origin.scrollY });
  }, [entry, kind, edition]);
  useEffect(() => {
    if (!scroll || scroll.key !== entry) return;
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: scroll.y, left: 0, behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [scroll, entry]);
}
