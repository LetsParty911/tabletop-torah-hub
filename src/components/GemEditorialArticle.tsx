import { ExternalLink } from "lucide-react";
import { GematriaMotif } from "./HiddenGem";
import { HIDDEN_GEMS_NAME, HIDDEN_GEMS_TAGLINE, type DatedHiddenGem, formatGemReadingDate } from "@/lib/hidden-gems";
export function GemEditorialArticle({ gem }: { gem: DatedHiddenGem }) {
 return (
        <article className="hidden-gem-print">
          <header className="border-b border-accent/30 pb-5 text-center">
            <p className="text-sm font-semibold text-accent-readable">Torah For The Table · {HIDDEN_GEMS_NAME}</p>
            <p className="mt-1 text-xs text-muted-foreground">{HIDDEN_GEMS_TAGLINE}</p>
            <p className="mt-4 text-sm text-accent-readable">{gem.subseries}</p>
            <h1 className="mt-2 font-serif text-3xl font-bold leading-tight text-primary sm:text-4xl">{gem.title}</h1>
            <p className="mt-3 text-sm text-muted-foreground">{gem.subheading} · {formatGemReadingDate(gem.readingDate)}</p>
          </header>
          <div className="gem-body mt-5 space-y-4 text-base leading-relaxed text-foreground">
            <p>{gem.opening}</p>
            {gem.detailParagraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </div>
          <GematriaMotif gem={gem} />
          <p className="text-center text-sm font-semibold text-accent-readable">{gem.bridgeLine}</p>
          <p className="gem-explanation mt-5 text-base leading-relaxed text-foreground">{gem.explanation}</p>
          <section aria-labelledby="gem-reflection-heading" className="gem-reflection mt-6 border-l-2 border-accent/60 pl-5">
            <h2 id="gem-reflection-heading" className="text-sm font-semibold text-accent-readable">A Shabbos-table reflection from Torah For The Table</h2>
            <p className="mt-2 font-serif text-xl leading-relaxed text-primary">{gem.reflection}</p>
          </section>
          <section aria-label="Baal HaTurim source" className="gem-source mt-6 border-t border-accent/30 pt-4">
            <p lang="he" dir="rtl" className="gem-hebrew text-right font-serif text-lg text-primary">{gem.sourceLine}</p>
            <blockquote lang="he" dir="rtl" className="gem-hebrew mt-2 text-right font-serif text-lg leading-relaxed text-foreground">{gem.sourceText}</blockquote>
            <a href={gem.sourceUrl} target="_blank" rel="noopener noreferrer" className="gem-screen-controls mt-3 inline-flex items-center gap-1 text-sm text-accent-readable underline hover:text-primary">{gem.sourceLinkLabel} <ExternalLink className="h-3 w-3" aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></a>
          </section>
          <p className="mt-5 text-center text-xs text-muted-foreground">torahforthetable.com/hidden-gems</p>
        </article>
 );
}
