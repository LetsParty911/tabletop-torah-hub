import { useEffect, useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { FeaturedSongPlayer } from "@/components/FeaturedSong";
import { SiteFooter } from "@/components/SiteFooter";
import { FEATURED_SONG, FEATURED_SONG_LYRICS } from "@/lib/featured-song";
import { SITE_URL } from "@/lib/site-url";
import { trackSong } from "@/lib/song-analytics-client";

const PAGE_TITLE = "Yesimcha Elokim — A Song for Parshas Vayechi | Torah For The Table";
const PAGE_DESCRIPTION = "Listen to Yesimcha Elokim, a song for Parshas Vayechi from Torah For The Table. Free to play and download.";

export const Route = createFileRoute("/parsha-in-song")({
  component: ParshaInSongPage,
  head: () => {
    const base = SITE_URL.replace(/\/$/, "");
    const url = base + "/parsha-in-song";
    const image = new URL(FEATURED_SONG.wideCoverUrl, base + "/").toString();
    return {
      meta: [
        { title: PAGE_TITLE },
        { name: "description", content: PAGE_DESCRIPTION },
        { property: "og:title", content: PAGE_TITLE },
        { property: "og:description", content: PAGE_DESCRIPTION },
        { property: "og:url", content: url },
        { property: "og:image", content: image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:image", content: image },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
});

function ParshaInSongPage() {
  const lyricsRecorded = useRef(false);
  useEffect(() => {
    // Waits one turn so the site has noted which page this is first.
    const timer = setTimeout(() => trackSong("song_page_view"), 0);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl space-y-5 px-3 py-4 sm:px-4 sm:py-8">
        <article className="overflow-hidden rounded-2xl bg-[#09213c] p-2 shadow-xl">
          <div className="overflow-hidden rounded-xl border border-[#c49a45]">
            <img
              src={FEATURED_SONG.wideCoverUrl}
              alt="Yaakov, with his arms crossed, blessing Ephraim and Menashe as Yosef looks on"
              width={1792}
              height={1008}
              className="block h-auto w-full"
            />
            <div className="space-y-5 px-4 pb-6 pt-5 sm:px-8">
              <header className="text-center">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#e0bd72]">Torah For The Table · Parsha in Song</p>
                <p lang="he" dir="rtl" className="mt-3 font-serif text-3xl text-[#f3d9a4] sm:text-4xl">יְשִׂמְךָ אֱלֹקִים</p>
                <h1 className="mt-1 font-serif text-3xl font-bold text-[#fdf9f3] sm:text-4xl">{FEATURED_SONG.title}</h1>
                <p className="mt-1 text-sm text-[#fdf9f3]/80">{FEATURED_SONG.parsha} {FEATURED_SONG.year}</p>
                <span aria-hidden="true" className="mx-auto mt-4 block h-px w-24 bg-[#c49a45]" />
              </header>
              <FeaturedSongPlayer />
            </div>
          </div>
        </article>

        <section aria-label="The blessing" className="rounded-2xl border border-accent/35 bg-card px-4 py-5 text-center">
          <p lang="he" dir="rtl" className="font-serif text-2xl leading-loose text-primary">יְשִׂמְךָ אֱלֹקִים כְּאֶפְרַיִם וְכִמְנַשֶּׁה</p>
          <p className="mt-1 font-serif text-base text-foreground">May God make you like Ephraim and Menashe.</p>
          <p className="mt-1 text-xs uppercase tracking-widest text-accent-readable">Bereishis 48:20</p>
        </section>

        <details
          className="group rounded-2xl border border-accent/35 bg-card px-4"
          onToggle={(event) => {
            if (!event.currentTarget.open || lyricsRecorded.current) return;
            lyricsRecorded.current = true;
            trackSong("song_lyrics_open");
          }}
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between font-serif text-lg font-bold text-primary">
            Read the lyrics
            <ChevronDown size={20} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-5 pb-6 text-center">
            {FEATURED_SONG_LYRICS.map((section, index) => (
              <div key={index}>
                {section.label && <p className="mb-1 text-[11px] font-semibold uppercase tracking-widest text-accent-readable">{section.label}</p>}
                {section.lines.map((line, lineIndex) => (
                  <p key={lineIndex} className="font-serif text-base leading-relaxed text-foreground">{line}</p>
                ))}
              </div>
            ))}
          </div>
        </details>

        <div className="text-center">
          <p className="font-serif text-base text-primary">New Divrei Torah on the Parsha every Thursday.</p>
          <Link to="/" className="mt-2 inline-flex min-h-11 items-center rounded-full bg-primary px-6 py-2 font-semibold text-primary-foreground hover:bg-primary/90">
            See this week's Divrei Torah
          </Link>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
