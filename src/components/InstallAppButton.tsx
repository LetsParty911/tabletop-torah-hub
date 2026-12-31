import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Download } from "lucide-react";
import { peekActiveSessionId, trackFp } from "@/lib/first-party-analytics";
import { claimCtaImpression, useCtaImpression } from "@/lib/cta-impression";
import { createInstallController, installSteps, type InstallPrompt } from "@/lib/pwa-install-controller";

type BeforeInstallPromptEvent = Event & InstallPrompt;
/** Owner wording (30 Dec 2026): shown in the install window on every platform. */
const INSTALL_SUBLINE = "Adds Torah For The Table to your home screen. Free, no account needed.";
const Context = createContext<ReturnType<typeof createInstallController> | null>(null);

/** Own browser listeners once across the header and signup placements.
 * P16/R5: telemetry wired to the R4 ingest contract (app_install); requires
 * labeled guest emission verification before release.
 */
/** One launch per visit; storage failures fall back to the in-memory claim. */
function claimLaunch(sessionId: string | null): boolean {
  if (!sessionId) return true;
  let storage: Storage | null = null;
  try {
    storage = window.sessionStorage;
  } catch {
    storage = null;
  }
  return claimCtaImpression(sessionId, "install_app:launch", storage);
}

/** P23: a home-screen launch counts once per visit, not once per page load. */
function sendLaunch(metadata: Record<string, unknown>) {
  const before = peekActiveSessionId();
  if (before && !claimLaunch(before)) return;
  trackFp("app_install", { metadata });
  // The launch started the visit itself: claim it now so later page loads skip it.
  if (!before) claimLaunch(peekActiveSessionId());
}

export function InstallAppProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [controller] = useState(() =>
    createInstallController((metadata) => {
      if (metadata.action === "opened_from_app") return sendLaunch(metadata);
      trackFp("app_install", { metadata });
    }),
  );
  useEffect(() => {
    if (!enabled) return;
    const media = window.matchMedia?.("(display-mode: standalone)");
    const standalone = () => Boolean(media?.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      controller.receivePrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => controller.installed();
    const onMode = () => controller.displayMode(standalone());
    controller.activate(standalone());
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    media?.addEventListener?.("change", onMode);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media?.removeEventListener?.("change", onMode);
      controller.deactivate();
    };
  }, [controller, enabled]);
  return <Context.Provider value={enabled ? controller : null}>{children}</Context.Provider>;
}

export function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const controller = useContext(Context);
  if (!controller) return null;
  return <InstallControl controller={controller} compact={compact} />;
}

function InstallControl({ controller, compact }: { controller: ReturnType<typeof createInstallController>; compact: boolean }) {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.serverSnapshot);
  const placement = compact ? "header" : "signup";
  const help = state.help === placement ? installSteps(navigator.userAgent, navigator.maxTouchPoints) : null;
  const helpId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const seen = useCtaImpression<HTMLDivElement>(
    "install_app",
    compact ? "header" : "homepage",
    state.ready && !state.hidden,
  );
  const closeHelp = () => {
    controller.close();
    trigger.current?.focus();
  };

  if (!state.ready || state.hidden) return null;

  return (
    <div
      ref={seen}
      className={
        compact
          ? "ml-auto max-w-full shrink-0 lg:relative lg:ml-0"
          : "flex flex-col items-center gap-2 text-center"
      }
      onKeyDown={(event) => {
        if (help && event.key === "Escape") {
          event.stopPropagation();
          closeHelp();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={compact ? "Install App" : "Add to Home Screen"}
        disabled={state.busy}
        aria-expanded={state.hasPrompt ? undefined : help !== null}
        aria-controls={help ? helpId : undefined}
        onClick={() => { void controller.click(placement); }}
        className={
          compact
            ? "inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-1.5 rounded-full border-2 border-[#14243B] bg-white px-2.5 py-2 text-center text-sm font-bold leading-tight text-[#14243B] shadow-sm transition-colors hover:bg-[#E9EEF3] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-70 dark:border-white max-sm:border max-sm:gap-1 max-sm:px-2 max-sm:text-xs"
            : "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border-2 border-[#D4AF37] bg-[#1A365D] px-4 py-2 text-sm font-semibold text-[#FAF6EC] shadow-lg shadow-black/30 ring-1 ring-black/10 transition-transform hover:scale-[1.03] hover:bg-[#22406F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] disabled:opacity-70"
        }
      >
        <Download
          className={compact ? "h-4 w-4 shrink-0" : "h-4 w-4 shrink-0 text-[#D4AF37]"}
          aria-hidden="true"
        />
        <span className="min-w-0">
          {compact ? <>Install{" "}<span className="max-sm:sr-only">App</span></> : "Add to Home Screen"}
        </span>
      </button>
      {help && (
        <div
          id={helpId}
          className={
            compact
              ? "absolute inset-x-3 top-full z-50 mt-1 rounded-lg border border-accent/40 bg-background p-3 text-sm text-foreground shadow-lg sm:left-auto sm:w-64 lg:right-0"
              : "max-w-sm text-sm text-foreground"
          }
        >
          <p className="mb-1 font-semibold text-primary">{INSTALL_SUBLINE}</p>
          <p role="status">{help}</p>
          <button
            type="button"
            onClick={closeHelp}
            className="mt-1 inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-primary underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}
