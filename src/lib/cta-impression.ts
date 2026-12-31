import { useEffect, useRef } from "react";
import { peekActiveSessionId, trackFp } from "@/lib/first-party-analytics";
import {
  CTA_IMPRESSION_EVENT,
  sanitizeCtaImpression,
  type CtaFeature,
  type CtaPlacement,
} from "@/lib/cta-impression-contract";
export {
  CTA_IMPRESSION_EVENT,
  sanitizeCtaImpression,
  type CtaFeature,
  type CtaPlacement,
  type CtaImpressionMetadata,
} from "@/lib/cta-impression-contract";

// P23: one passive "was seen" signal for the Install App and calendar reminder
// buttons. Seen = at least half of the button in view, in the foreground, for
// one second. Counted once per visit for each button placement, only inside a
// visit that is already running, and stamped with its page view's time, so it
// never creates, lengthens or reclassifies a visit. Not proof of anything else.

const VISIBLE_RATIO = 0.5;
const DWELL_MS = 1000;
const STORAGE_KEY = "tftt:cta-impressions:v1";

type Store = Pick<Storage, "getItem" | "setItem">;
const memory = new Set<string>();

/** True the first time this visit claims this button placement. Storage failures fall back to memory. */
export function claimCtaImpression(sessionId: string, key: string, storage: Store | null): boolean {
  const id = `${sessionId}:${key}`;
  if (memory.has(id)) return false;
  memory.add(id);
  if (!storage) return true;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as { sid?: string; keys?: string[] }) : null;
    const keys = parsed?.sid === sessionId && Array.isArray(parsed.keys) ? parsed.keys : [];
    if (keys.includes(key)) return false;
    storage.setItem(STORAGE_KEY, JSON.stringify({ sid: sessionId, keys: [...keys, key] }));
  } catch {
    /* private mode or full storage: memory de-duplication still applies */
  }
  return true;
}

function tabStorage(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Never throws; never starts a visit. */
export function recordCtaImpression(feature: CtaFeature, placement: CtaPlacement): void {
  try {
    const metadata = sanitizeCtaImpression({ feature, placement });
    if (!metadata) return;
    const sessionId = peekActiveSessionId();
    if (!sessionId) return;
    if (!claimCtaImpression(sessionId, `${feature}:${placement}`, tabStorage())) return;
    trackFp(CTA_IMPRESSION_EVENT, { metadata, pageViewTime: true });
  } catch {
    /* analytics never affects the button */
  }
}

/** Ref for the button: records one impression after 50% visibility for one second. */
export function useCtaImpression<T extends HTMLElement>(
  feature: CtaFeature,
  placement: CtaPlacement,
  enabled = true,
) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    let observer: IntersectionObserver | null = null;
    try {
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries.some(
            (entry) =>
              entry.target === element &&
              entry.isIntersecting &&
              entry.intersectionRatio >= VISIBLE_RATIO,
          );
          if (!visible || document.visibilityState === "hidden") {
            clear();
            return;
          }
          if (timer !== null) return;
          timer = setTimeout(() => {
            timer = null;
            if (document.visibilityState === "hidden") return;
            recordCtaImpression(feature, placement);
            observer?.disconnect();
          }, DWELL_MS);
        },
        { threshold: [0, VISIBLE_RATIO] },
      );
      observer.observe(element);
    } catch {
      return;
    }
    return () => {
      clear();
      observer?.disconnect();
    };
  }, [feature, placement, enabled]);
  return ref;
}
