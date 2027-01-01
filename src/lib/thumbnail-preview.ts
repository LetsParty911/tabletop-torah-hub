/** Storage URLs must come from the server's verified, version-matched inventory. */
export function smallThumbnailUrl(source: string | null | undefined, verified?: string | null): string | null {
  if (!source) return null;
  if (source === "/publication-covers/torah-wellsprings-plaque-v2.jpg") return "/publication-covers/torah-wellsprings-small.webp";
  if (source === "/publication-covers/mi-kaamcha-yisroel-logo-v1.webp") return "/publication-covers/mi-kaamcha-yisroel-logo-small-v1.webp";
  if (verified) {
    try {
      const original = new URL(source);
      const small = new URL(verified);
      const match = /\/storage\/v1\/object\/public\/pdf-thumbs\/([a-f0-9-]{36})\.png$/.exec(original.pathname);
      if (match && original.protocol === "https:" && small.origin === original.origin &&
          (!original.search || (/^\?v=[a-f0-9]{32}$/.test(original.search) && small.pathname.includes(`.${original.searchParams.get("v")}.small.webp`))) &&
          new RegExp(`^/storage/v1/object/public/pdf-thumbs/${match[1]}\\.[a-f0-9]{32}\\.small\\.webp$`).test(small.pathname) && !small.search && !small.hash) return verified;
    } catch { /* Original-only on malformed or mismatched input. */ }
  }
  return null;
}
/**
 * P34: sharper copy for high-density screens, used only next to a small copy that
 * smallThumbnailUrl already accepted. Storage copies must be the same verified
 * version (`<id>.<v>.medium.webp`); bundled covers map to their own larger file.
 */
export function mediumThumbnailUrl(
  source: string | null | undefined,
  small: string | null,
  verifiedMedium?: string | null,
): string | null {
  if (!source || !small) return null;
  if (source === "/publication-covers/mi-kaamcha-yisroel-logo-v1.webp") return source;
  if (!verifiedMedium) return null;
  try {
    const smallUrl = new URL(small);
    const medium = new URL(verifiedMedium);
    const match =
      /^\/storage\/v1\/object\/public\/pdf-thumbs\/([a-f0-9-]{36})\.([a-f0-9]{32})\.small\.webp$/.exec(
        smallUrl.pathname,
      );
    if (
      match &&
      medium.protocol === "https:" &&
      medium.origin === smallUrl.origin &&
      !medium.search &&
      !medium.hash &&
      medium.pathname === `/storage/v1/object/public/pdf-thumbs/${match[1]}.${match[2]}.medium.webp`
    )
      return verifiedMedium;
  } catch {
    /* Small copy only on malformed or mismatched input. */
  }
  return null;
}

/** Real pixel widths of each copy, so the browser picks by displayed size and screen density. */
export function thumbnailSrcSet(small: string, medium: string | null): string | undefined {
  if (!medium) return undefined;
  const widths: Record<string, [number, number]> = {
    "/publication-covers/mi-kaamcha-yisroel-logo-small-v1.webp": [240, 512],
  };
  const [smallWidth, mediumWidth] = widths[small] ?? [160, 360];
  return `${small} ${smallWidth}w, ${medium} ${mediumWidth}w`;
}
