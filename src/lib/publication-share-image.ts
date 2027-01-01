import { promotionSeriesById } from "./originals-promotion";
import { absoluteUrl } from "./site-url";

type ShareImage = {
  url: string;
  width: number;
  height: number;
  mime: "image/png" | "image/webp" | "image/jpeg";
};

type PublicationShareInput = {
  publicationId?: string | null;
  title?: string | null;
  readingLabel?: string | null;
  jewishYear?: number | null;
  /** P40: the edition's own first-page picture (storage pdf-thumbs PNG with its verified ?v= version). */
  editionThumbUrl?: string | null;
};

// P40: first-page pictures are 618 x 800 PNGs in the public pdf-thumbs bucket.
// Only a URL carrying the inventory's verified version is trusted to exist.
const EDITION_THUMB =
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/pdf-thumbs\/[a-f0-9-]{36}\.png\?v=[a-f0-9]{32}$/;

/** The edition's own first page, when its picture is known to exist. */
export function editionPageShareImage(url: string | null | undefined): ShareImage | null {
  if (!url || !EDITION_THUMB.test(url)) return null;
  return { url, width: 618, height: 800, mime: "image/png" };
}

const BRAND_IMAGE: ShareImage = {
  url: absoluteUrl("/brand/f3-v2/social-share.jpg"),
  width: 1200,
  height: 630,
  mime: "image/jpeg",
};

// These are existing, verified permanent assets, not inferred from titles.
const MI_KAAMCHA_ID = "bd544c49-a810-478d-bf5c-38b94a81bc31";

/** Prefer permanent covers, with a PNG alternative for clients that cannot
 * display WebP. Other publications use a title-specific PNG, with no extra
 * database queries or PDF storage requests. */
export function publicationShareImages(input: PublicationShareInput): ShareImage[] {
  const page = editionPageShareImage(input.editionThumbUrl);
  const rest = shareImagesWithoutPage(input);
  return page ? [page, ...rest] : rest;
}

function shareImagesWithoutPage(input: PublicationShareInput): ShareImage[] {
  const title = input.title?.trim();
  if (!title) return [BRAND_IMAGE];

  const query = new URLSearchParams({ title, v: "publication-f3-v2" });
  const reading = [input.readingLabel?.trim(), input.jewishYear].filter(Boolean).join(" ");
  if (reading) query.set("reading", reading);
  const titleImage: ShareImage = {
    url: absoluteUrl(`/og/image.png?${query.toString()}`),
    width: 1200,
    height: 630,
    mime: "image/png",
  };

  const series = promotionSeriesById(input.publicationId);
  if (series?.coverSrc) {
    return [
      { url: absoluteUrl(series.coverSrc), width: 320, height: 400, mime: "image/webp" },
      titleImage,
    ];
  }
  if (input.publicationId === MI_KAAMCHA_ID) {
    return [
      {
        url: absoluteUrl("/publication-covers/mi-kaamcha-yisroel-logo-v1.webp"),
        width: 512,
        height: 512,
        mime: "image/webp",
      },
      titleImage,
    ];
  }
  // The existing Wellsprings listing thumbnail is only 80 x 104, so do not
  // advertise it as a social card. The title-specific PNG is the fallback.
  return [titleImage, BRAND_IMAGE];
}

/**
 * The preferred image only. The router keeps just ONE tag per property and keeps
 * the LAST one it is given, so listing fallbacks here made every page show the
 * last fallback (the brand card) instead of the preferred picture (P40).
 */
export function publicationShareImageMeta(images: ShareImage[], alt: string) {
  return images.slice(0, 1).flatMap((image) => [
    { property: "og:image", content: image.url },
    { property: "og:image:type", content: image.mime },
    { property: "og:image:width", content: String(image.width) },
    { property: "og:image:height", content: String(image.height) },
    { property: "og:image:alt", content: alt },
  ]);
}
