// Editorial approval is distinct from technical release readiness. Keep the pilot
// private until the download is anonymously accessible and playback is verified.
export type ParshaMusicVideoDraft = {
  approved: boolean;
  releaseReady: boolean;
  downloadUrl: string | null;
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
  approved: true, // Owner approved the supplied original MP4.
  releaseReady: false, // Flip only after public download and playback checks.
  downloadUrl: "https://drive.google.com/file/d/1Q40Urcq-tmZMBWQT0L4T-0rhNR82ow3-/view?usp=drivesdk",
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
  if (!draft.approved || !draft.releaseReady || !isHttpsUrl(draft.downloadUrl)
    || !isHttpsUrl(draft.videoUrl) || !isHttpsUrl(draft.posterUrl)
    || !draft.featuredReadingDate
    || !/^\d{4}-\d{2}-\d{2}$/.test(draft.featuredReadingDate)) return null;
  return { ...draft, videoUrl: draft.videoUrl, posterUrl: draft.posterUrl, downloadUrl: draft.downloadUrl,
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
