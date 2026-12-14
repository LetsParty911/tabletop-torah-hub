import { useEffect, useState } from "react";
import { Download, ChevronDown, Smartphone } from "lucide-react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function InstallAppButton({ className, showInstructions = false }: { className?: string; showInstructions?: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [hidden, setHidden] = useState(false);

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
    // Hide if already running as installed app
    if (window.matchMedia?.("(display-mode: standalone)")?.matches || (navigator as Navigator & { standalone?: boolean }).standalone) setHidden(true);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (hidden) return null;

  const nativeButton = deferred ? (
    <button
      type="button"
      onClick={async () => {
        try {
          await deferred.prompt();
          const choice = await deferred.userChoice;
          if (choice.outcome === "accepted") setHidden(true);
          setDeferred(null);
        } catch {
          setDeferred(null);
        }
      }}
      className={
        className ??
        "inline-flex items-center gap-1.5 rounded-full border-2 border-[#D4AF37] bg-[#1A365D] px-4 py-2 text-sm font-semibold text-[#FAF6EC] shadow-lg shadow-black/30 ring-1 ring-black/10 transition-transform hover:scale-[1.03] hover:bg-[#22406F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
      }
      aria-label="Install Torah For The Table app"
    >
      <Download className="h-4 w-4 text-[#D4AF37]" />
      Install app
    </button>
  ) : null;

  if (!showInstructions) return nativeButton;

  return (
    <details className="mx-auto mt-2 max-w-xl text-sm">
      <summary className="mx-auto inline-flex min-h-11 cursor-pointer list-none items-center justify-center gap-2 rounded-full px-3 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
        Add to Home Screen
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
      </summary>
      <div className="mx-auto mt-1 rounded-xl border border-accent/30 bg-card/30 px-3 py-3 text-center">
        <p className="font-serif font-semibold text-primary">Your Shabbos table, one tap away</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Add a shortcut or install the website as an app. No app store or account required.</p>
        {nativeButton && <div className="mt-2">{nativeButton}</div>}
        <div className="mx-auto mt-3 max-w-md space-y-2 text-left text-sm text-muted-foreground">
          <p><strong className="text-primary">iPhone / iPad:</strong> Open this website in Safari, tap Share (in the page menu if needed), then Add to Home Screen. Enable Open as Web App if offered, then tap Add.</p>
          <p><strong className="text-primary">Android:</strong> Open this website in Chrome, tap the three-dot menu, then Add to Home screen or Install app.</p>
          <p><strong className="text-primary">Computer:</strong> In a supported browser, look for Install in the address bar or browser menu. You can also bookmark this website.</p>
        </div>
      </div>
    </details>
  );
}
