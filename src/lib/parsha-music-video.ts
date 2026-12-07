// Publication gate: keep this pilot private until Torah, artwork, lyrics, audio,
 // distribution rights, and mobile playback have been reviewed and signed off.
export type ParshaMusicVideoDraft = {
  approved: boolean;
  id: string;
  title: string;
  description: string;
  featuredReadingDate: string | null;
  videoUrl: string | null;
  posterUrl: string | null;
  lyrics: string;
  relatedPublications: { title: string; resourceId: string }[];
};

export const MIKETZ_PILOT: ParshaMusicVideoDraft = {
  approved: false,
  id: "miketz-pilot",
  title: "Parshas Miketz in Song",
  description: "Journey through the extraordinary story of Yosef with music, storytelling and illustrations.",
  featuredReadingDate: null,
  videoUrl: null,
  posterUrl: null,
  lyrics: "",
  relatedPublications: [],
};

function isHttpsUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function publishedMusicVideo(draft: ParshaMusicVideoDraft = MIKETZ_PILOT) {
  if (!draft.approved || !isHttpsUrl(draft.videoUrl) || !isHttpsUrl(draft.posterUrl)
    || !draft.lyrics.trim() || !draft.featuredReadingDate
    || !/^\d{4}-\d{2}-\d{2}$/.test(draft.featuredReadingDate)) return null;
  return { ...draft, videoUrl: draft.videoUrl, posterUrl: draft.posterUrl,
    featuredReadingDate: draft.featuredReadingDate };
}
export type PublishedMusicVideo = NonNullable<ReturnType<typeof publishedMusicVideo>>;

export function featuredMusicVideo(
  reading: string | null | undefined,
  readingDate: string | null | undefined,
  draft: ParshaMusicVideoDraft = MIKETZ_PILOT,
): PublishedMusicVideo | null {
  const normalized = (reading ?? "").replace(/^(parshas|parashat)\s+/i, "").trim().toLowerCase();
  const video = publishedMusicVideo(draft);
  return video && ["miketz", "mikketz", "mikeitz", "mikaitz"].includes(normalized)
    && readingDate === video.featuredReadingDate ? video : null;
}
