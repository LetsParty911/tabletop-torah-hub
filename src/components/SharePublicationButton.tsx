import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Share2, Link2, Check } from "lucide-react";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { trackEvent } from "@/lib/analytics";
import { trackFp } from "@/lib/first-party-analytics";
import { absoluteUrl } from "@/lib/site-url";
import { withUtm } from "@/lib/utm";

type Props = {
  pdfId: string;
  title: string;
  parsha?: string | null;
  /** Jewish year, so the same series in another year reads differently to screen readers. */
  year?: number | string | null;
  /** Edition year for analytics only (never shown or read aloud). Falls back to a numeric `year`. */
  jewishYear?: number | null;
  /** "menu" = compact share menu, "card" = subordinate actions, "inline" = reader actions */
  variant?: "card" | "inline" | "menu";
  className?: string;
  /** Where the button sits, recorded with share_click (e.g. "homepage_weekly", "archive"). */
  placement?: string;
};

/** A positive whole edition year, or null; never guessed from today's date. */
export function analyticsJewishYear(jewishYear?: number | null, year?: number | string | null): number | null {
  for (const candidate of [jewishYear, year]) {
    const n = typeof candidate === "string" ? Number(candidate.trim()) : candidate;
    if (typeof n === "number" && Number.isInteger(n) && n > 0) return n;
  }
  return null;
}

// Always the canonical public origin — preview hosts are access-gated.
function buildViewUrl(pdfId: string) {
  return absoluteUrl(`/view/${pdfId}`);
}

export function SharePublicationButton({
  pdfId,
  title,
  parsha,
  year,
  jewishYear,
  variant = "card",
  className = "",
  placement,
}: Props) {
  const [copied, setCopied] = useState(false);

  const parshaLabel = parsha
    ? parsha.startsWith("Parshas")
      ? parsha
      : `Parshas ${parsha}`
    : "";

  // Screen readers hear which week this is, so 40 cards never repeat the same name.
  const which = [parshaLabel, year ? String(year) : ""].filter(Boolean).join(" ");
  const labelTitle = which ? `${title}, ${which}` : title;

  const viewUrl = buildViewUrl(pdfId);

  const shareContext = {
    publication_id: pdfId,
    publication_title: title,
    parsha: parsha ?? null,
    jewish_year: analyticsJewishYear(jewishYear, year),
  };

  // Shared links carry attribution; copied links stay canonical and untagged.
  const shareUrl = withUtm(viewUrl, {
    source: "whatsapp",
    medium: "share",
    campaign: "publication-share",
  });

  const handleShare = () => {
    const message = `${title}${parshaLabel ? ` — ${parshaLabel}` : ""}, ready to read or print: ${shareUrl}`;
    trackEvent("share_whatsapp", {
      file_id: pdfId,
      file_title: title,
      parsha: parsha ?? undefined,
      placement,
    });
    trackFp("share_click", { ...shareContext, metadata: { share_method: "whatsapp", ...(placement ? { placement } : {}) } });
    window.open(
      `https://wa.me/?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(viewUrl);
      setCopied(true);
      trackEvent("copy_link", {
        file_id: pdfId,
        file_title: title,
        parsha: parsha ?? undefined,
        placement,
      });
      trackFp("share_click", { ...shareContext, metadata: { share_method: "copy_link", ...(placement ? { placement } : {}) } });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: do nothing if clipboard is unavailable.
    }
  };

  if (variant === "menu") {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className={`min-h-11 min-w-11 shrink-0 rounded-full border border-accent/50 text-primary hover:bg-accent/10 hover:text-primary ${className}`}
            aria-label={`Share ${title}`}
            title="Share"
          >
            {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
            <span className="text-xs">Share</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onSelect={handleShare} className="min-h-11 cursor-pointer">
            <Share2 className="h-4 w-4" aria-hidden="true" /> Share on WhatsApp
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { void handleCopy(); }} className="min-h-11 cursor-pointer">
            <Link2 className="h-4 w-4" aria-hidden="true" /> Copy link
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  if (variant === "inline") {
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className}`}>
        <Button variant="ghost"
          type="button"
          onClick={handleShare}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-accent/60 px-4 py-2.5 text-sm font-semibold text-primary hover:bg-accent/10 hover:text-primary transition-colors"
          aria-label={`Share on WhatsApp: ${labelTitle}`}
        >
          <Share2 className="h-4 w-4" />
          Share on WhatsApp
        </Button>
        <Button variant="ghost"
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-accent/60 px-4 py-2.5 text-sm font-semibold text-primary hover:bg-accent/10 hover:text-primary transition-colors"
          aria-label={`Copy link to ${labelTitle}`}
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" />
              Copied
            </>
          ) : (
            <>
              <Link2 className="h-4 w-4" />
              Copy link
            </>
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <button
        type="button"
        onClick={handleShare}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 px-2 text-xs font-medium text-muted-foreground hover:text-primary transition-colors"
        aria-label={`Share on WhatsApp: ${labelTitle}`}
      >
        <Share2 className="h-3.5 w-3.5" />
        Share
      </button>
      <span className="text-accent/40" aria-hidden>
        |
      </span>
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 px-2 text-xs font-medium text-muted-foreground hover:text-primary transition-colors"
        aria-label={`Copy link to ${labelTitle}`}
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5" />
            Copied
          </>
        ) : (
          <>
            <Link2 className="h-3.5 w-3.5" />
            Copy link
          </>
        )}
      </button>
    </div>
  );
}
