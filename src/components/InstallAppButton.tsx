import { useEffect, useId, useState } from "react";
import { Download } from "lucide-react";
import { SITE_URL } from "@/lib/site-url";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const defaultButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-accent/50 bg-background px-4 py-2 text-sm font-semibold text-primary hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Native install when offered; otherwise explain the browser's manual shortcut flow. */
export function InstallAppButton({ className }: { className?: string }) {
  const helpId = useId();
  const [ready, setReady] = useState(false);
  const [canInstallHere, setCanInstallHere] = useState(false);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [hidden, setHidden] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [prompting, setPrompting] = useState(false);

  useEffect(() => {
    const canonical = new URL(SITE_URL);
    const here = new URL(window.location.href);
    const canonicalOrigin = here.origin === canonical.origin ||
      (here.protocol === canonical.protocol && here.hostname === "www." + canonical.hostname && here.port === canonical.port);
    const allowed = canonicalOrigin && window.self === window.top && here.searchParams.get("sw") !== "off";
    setCanInstallHere(allowed);
    const standalone = window.matchMedia?.("(display-mode: standalone)");
    const alreadyInstalled = () =>
      Boolean(standalone?.matches || (navigator as Navigator & { standalone?: boolean }).standalone);
    setHidden(alreadyInstalled());
    setReady(true);
    if (!allowed) return;

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferred(null);
      setShowHelp(false);
      setHidden(true);
    };
    const onDisplayMode = () => {
      if (alreadyInstalled()) onInstalled();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    standalone?.addEventListener?.("change", onDisplayMode);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      standalone?.removeEventListener?.("change", onDisplayMode);
    };
  }, []);

  // Avoid claiming availability on the server before browser capabilities are known.
  if (!ready || hidden) return null;
  if (!canInstallHere) {
    return (
      <a href={SITE_URL + "/"} className={className ?? defaultButtonClass}>
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        Open the live site to install TFTT
      </a>
    );
  }

  const onClick = async () => {
    if (prompting) return;
    if (!deferred) {
      setShowHelp((open) => !open);
      return;
    }
    const event = deferred;
    setDeferred(null);
    setPrompting(true);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === "accepted") {
        setHidden(true);
        setShowHelp(false);
      } else {
        setShowHelp(true);
      }
    } catch {
      // Some browsers reject an expired or already-used prompt.
      setShowHelp(true);
    } finally {
      setPrompting(false);
    }
  };

  return (
    <div className="text-center">
      <button
        type="button"
        onClick={onClick}
        disabled={prompting}
        className={className ?? defaultButtonClass}
        aria-expanded={deferred ? undefined : showHelp}
        aria-controls={deferred ? undefined : helpId}
        aria-label="Install Torah For The Table app"
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        Add TFTT to your home screen
      </button>
      <div id={helpId} hidden={!showHelp} className="mx-auto mt-2 max-w-lg rounded-lg border border-accent/30 bg-card/30 p-3 text-left text-sm leading-relaxed text-muted-foreground">
        <p className="font-semibold text-primary">Keep Torah For The Table one tap away.</p>
        <p className="mt-2"><strong className="text-primary">iPhone / iPad:</strong> Open TFTT in Safari. Tap Share (or Page Menu, then Share), choose Add to Home Screen, enable Open as Web App if offered, and tap Add.</p>
        <p className="mt-2"><strong className="text-primary">Android:</strong> Open TFTT in Chrome. Open the three-dot menu and look for Install app, Install and create shortcut, or Add to Home screen. Follow the prompts.</p>
        <p className="mt-2"><strong className="text-primary">Computer:</strong> If your browser offers Install in the address bar or menu, use it. Otherwise, bookmark the site.</p>
        <p className="mt-2 text-xs">No app-store download or TFTT account is required. Internet access is needed for current Divrei Torah and PDFs.</p>
      </div>
    </div>
  );
}
