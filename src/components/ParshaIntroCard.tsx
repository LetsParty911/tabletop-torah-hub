import type { ParshaIntro } from "@/lib/parsha-intros";

/** P27 part 2: this week's parsha in a minute. Theme and table question show; the rest opens on tap. */
export function ParshaIntroCard({ intro, label, showRefs = true }: { intro: ParshaIntro; label: string; showRefs?: boolean }) {
  return (
    <section aria-labelledby="parsha-intro-heading" data-parsha-intro="" className="rounded-xl border border-accent/35 bg-background/80 px-3 py-3 text-left sm:px-5">
      <p className="text-[13px] font-bold uppercase tracking-wide text-accent-readable">{label} in a minute</p>
      <h2 id="parsha-intro-heading" className="sr-only">{label} in a minute</h2>
      {showRefs && <p className="mt-0.5 text-sm font-semibold text-primary">{intro.refs}</p>}
      <p className="mt-2 text-base leading-relaxed text-foreground"><span className="font-semibold text-primary">Theme.</span> {intro.theme}</p>
      <p className="mt-2 rounded-lg bg-card/70 px-3 py-2 font-serif text-base font-semibold leading-snug text-primary">
        <span className="block font-sans text-[13px] font-bold uppercase tracking-wide text-accent-readable">A question for the table</span>
        {intro.question}
      </p>
      <details className="mt-2 group">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary underline underline-offset-2">What happens, and why it matters to families</summary>
        <p className="mt-1 text-base leading-relaxed text-foreground"><span className="font-semibold text-primary">What happens.</span> {intro.whatHappens}</p>
        <p className="mt-2 text-base leading-relaxed text-foreground"><span className="font-semibold text-primary">Why it matters to families.</span> {intro.forFamilies}</p>
      </details>
    </section>
  );
}
