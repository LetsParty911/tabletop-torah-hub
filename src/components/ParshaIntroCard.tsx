import { useId, useState } from "react";
import type { ParshaIntro } from "@/lib/parsha-intros";
import { trackCtaClick } from "@/lib/first-party-analytics";

/** P27 part 2: this week's parsha in a minute. Theme and table question show; the rest opens on tap. */
export function ParshaIntroCard({ intro, label, showRefs = true, compactOnPhone = false, placement = "unknown" }: { intro: ParshaIntro; label: string; showRefs?: boolean; compactOnPhone?: boolean; placement?: string }) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  return (
    <section aria-labelledby="parsha-intro-heading" data-parsha-intro="" className={`rounded-xl border border-accent/35 bg-background/80 px-3 text-left sm:px-5 sm:py-3 ${compactOnPhone ? "py-2" : "py-3"}`}>
      <p className="text-[13px] font-bold uppercase tracking-wide text-accent-readable">{label} in a minute</p>
      <h2 id="parsha-intro-heading" className="sr-only">{label} in a minute</h2>
      {compactOnPhone && <div className="sm:hidden">
        {!expanded && <p className="mt-0.5 line-clamp-2 text-base leading-snug text-foreground">{intro.theme}</p>}
        <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={() => { trackCtaClick("read_more", placement, { action: expanded ? "collapse" : "expand" }); setExpanded(value => !value); }} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-2">{expanded ? "Read less" : "Read more"}</button>
      </div>}
      <div id={contentId} className={compactOnPhone && !expanded ? "hidden sm:block" : undefined}>
      {showRefs && <p className="mt-0.5 text-sm font-semibold text-primary">{intro.refs}</p>}
      <p className="mt-2 text-base leading-relaxed text-foreground"><span className="font-semibold text-primary">Theme.</span> {intro.theme}</p>
      <p className="mt-2 rounded-lg bg-card/70 px-3 py-2 font-serif text-base font-semibold leading-snug text-primary">
        <span className="block font-sans text-[13px] font-bold uppercase tracking-wide text-accent-readable">A question for the table</span>
        {intro.question}
      </p>
      <details className="mt-2 group" open={compactOnPhone && expanded ? true : undefined}>
        <summary onClick={(e) => { const open = (e.currentTarget.parentElement as HTMLDetailsElement | null)?.open; trackCtaClick("parsha_intro_details", placement, { action: open ? "collapse" : "expand" }); }} className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary underline underline-offset-2">What happens, and why it matters to families</summary>
        <p className="mt-1 text-base leading-relaxed text-foreground"><span className="font-semibold text-primary">What happens.</span> {intro.whatHappens}</p>
        <p className="mt-2 text-base leading-relaxed text-foreground"><span className="font-semibold text-primary">Why it matters to families.</span> {intro.forFamilies}</p>
      </details>
      </div>
    </section>
  );
}
