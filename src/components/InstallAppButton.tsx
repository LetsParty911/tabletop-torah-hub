import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Download } from "lucide-react";
import { trackFp } from "@/lib/first-party-analytics";
import { createInstallController, installSteps, type InstallPrompt } from "@/lib/pwa-install-controller";

type BeforeInstallPromptEvent = Event & InstallPrompt;
const Context = createContext<ReturnType<typeof createInstallController> | null>(null);

/** Own browser listeners once across header and signup placements. */
export function InstallAppProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [controller] = useState(() => createInstallController((metadata) => {
    trackFp("app_install", { metadata });
  }));
  useEffect(() => {
    if (!enabled) return;
    const media = window.matchMedia?.("(display-mode: standalone)");
    const standalone = () => Boolean(media?.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      controller.receivePrompt(e as BeforeInstallPromptEvent);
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
  return <Context.Provider value={controller}>{children}</Context.Provider>;
}
export function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const controller = useContext(Context);
  if (!controller) return null;
  return <InstallControl controller={controller} compact={compact} />;
}
function InstallControl({ controller, compact }: {
  controller: ReturnType<typeof createInstallController>; compact: boolean;
}) {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.serverSnapshot);
  const placement = compact ? "header" : "signup";
  const help = state.help === placement;
  const helpId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const dismiss = () => { controller.close(); button.current?.focus(); };
  if (!state.ready || state.hidden) return null;
  return (
    <div className={compact ? "ml-auto shrink-0 lg:ml-0" : "flex flex-col items-center gap-2 text-center"}
      onKeyDown={(e) => { if (help && e.key === "Escape") { e.stopPropagation(); dismiss(); } }}>
      <button
        ref={button}
        type="button"
        disabled={state.busy}
        aria-expanded={state.hasPrompt ? undefined : help}
        aria-controls={state.hasPrompt ? undefined : helpId}
        onClick={() => { void controller.click(placement); }}
        className={compact
          ? "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#103058] px-3 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#22406F] focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#103058] disabled:opacity-70"
          : "inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-full border-2 border-[#D4AF37] bg-[#1A365D] px-4 py-2 text-sm font-semibold text-[#FAF6EC] shadow-lg shadow-black/30 ring-1 ring-black/10 hover:bg-[#22406F] focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#103058] disabled:opacity-70"}
      >
        <Download className={compact ? "h-4 w-4 shrink-0" : "h-4 w-4 shrink-0 text-[#D4AF37]"} aria-hidden="true" />
        {compact ? "Install App" : "Add to Home Screen"}
      </button>
      <div id={helpId} hidden={!help} className={compact
        ? "absolute inset-x-3 top-full z-50 ml-auto max-w-sm rounded-lg border border-accent/40 bg-background p-3 text-sm text-foreground shadow-lg"
        : "max-w-sm rounded-lg border border-accent/40 bg-background p-3 text-sm text-foreground"}>
        {help && <>
          <p role="status">{installSteps(navigator.userAgent, navigator.maxTouchPoints)}</p>
          <p className="mt-2">No app store or account is required. Open in a supported browser if using an in-app browser.</p>
          <button type="button" onClick={dismiss}
            className="mt-2 min-h-11 min-w-11 rounded-md border border-primary px-3 text-sm font-semibold focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#103058]">Done</button>
        </>}
      </div>
    </div>
  );
}
