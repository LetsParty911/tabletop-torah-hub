import { useEffect, useId, useRef, useState } from "react";
import { Download } from "lucide-react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function installSteps() {
  const ua = navigator.userAgent;
  const isApple =
    /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (isApple) return 'Tap the Share button, then "Add to Home Screen".';
  if (/Android/.test(ua)) return 'Open your browser menu, then tap "Add to Home screen".';
  return 'Open your browser menu and look for "Install" or "Add to Dock". If you don\'t see it, bookmark this page.';
}

export function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [hidden, setHidden] = useState(true);
  const [help, setHelp] = useState<string | null>(null);
  const helpId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const closeHelp = () => {
    setHelp(null);
    trigger.current?.focus();
  };

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferred(null);
      setHidden(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    // Show only in a browser tab, not when already running as an installed app
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setHidden(standalone);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (hidden) return null;

  return (
    <div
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
        aria-expanded={deferred ? undefined : help !== null}
        aria-controls={help ? helpId : undefined}
        onClick={async () => {
          if (!deferred) {
            setHelp((current) => (current ? null : installSteps()));
            return;
          }
          try {
            await deferred.prompt();
            const choice = await deferred.userChoice;
            if (choice.outcome === "accepted") setHidden(true);
            setDeferred(null);
          } catch {
            /* ignore */
          }
        }}
        className={
          compact
            ? "inline-flex min-h-11 min-w-11 max-w-full items-center justify-center gap-1.5 rounded-full border-2 border-[#14243B] bg-white px-2.5 py-2 text-center text-sm font-bold leading-tight text-[#14243B] shadow-sm transition-colors hover:bg-[#E9EEF3] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary dark:border-white max-[479px]:w-11 max-[479px]:px-0"
            : "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border-2 border-[#D4AF37] bg-[#1A365D] px-4 py-2 text-sm font-semibold text-[#FAF6EC] shadow-lg shadow-black/30 ring-1 ring-black/10 transition-transform hover:scale-[1.03] hover:bg-[#22406F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
        }
      >
        <Download
          className={compact ? "h-4 w-4 shrink-0" : "h-4 w-4 shrink-0 text-[#D4AF37]"}
          aria-hidden="true"
        />
        <span className={compact ? "min-w-0 max-[479px]:sr-only" : "min-w-0"}>
          {compact ? "Install App" : "Add to Home Screen"}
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
