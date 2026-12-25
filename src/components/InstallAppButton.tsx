import { useEffect, useState } from "react";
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
          ? "relative ml-auto shrink-0 md:ml-0"
          : "flex flex-col items-center gap-2 text-center"
      }
    >
      <button
        type="button"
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
            ? "inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[#D4AF37] px-3 text-xs font-bold text-[#09213C] shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1A365D]"
            : "inline-flex items-center gap-1.5 rounded-full border-2 border-[#D4AF37] bg-[#1A365D] px-4 py-2 text-sm font-semibold text-[#FAF6EC] shadow-lg shadow-black/30 ring-1 ring-black/10 transition-transform hover:scale-[1.03] hover:bg-[#22406F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
        }
      >
        <Download className={compact ? "h-4 w-4" : "h-4 w-4 text-[#D4AF37]"} aria-hidden="true" />
        {compact ? <>Install<span className="max-sm:sr-only"> App</span></> : "Add to Home Screen"}
      </button>
      {help && (
        <p
          role="status"
          onClick={() => setHelp(null)}
          className={
            compact
              ? "absolute right-0 top-11 z-50 w-64 rounded-lg border border-accent/40 bg-background p-3 text-sm text-foreground shadow-lg"
              : "max-w-sm text-sm text-foreground"
          }
        >
          {help}
        </p>
      )}
    </div>
  );
}
