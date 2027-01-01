/** Storage metadata is read in batches, never probed for individual images. */
export type ThumbnailObject = { name: string; metadata?: { eTag?: string; size?: number; mimetype?: string } | null };
export function thumbnailVersion(etag: string | undefined): string | null {
  const value = etag?.replaceAll('"', "").toLowerCase();
  return value && /^[a-f0-9]{32}$/.test(value) ? value : null;
}
export function derivativePath(id: string, version: string): string {
  return `${id}.${version}.small.webp`;
}
/** Sharper copy for high-density screens (P34): same immutable version, 360 px wide. */
export function mediumDerivativePath(id: string, version: string): string {
  return `${id}.${version}.medium.webp`;
}
export const SMALL_THUMB_MAX_BYTES = 24576;
export const MEDIUM_THUMB_MAX_BYTES = 98304;
export const SMALL_THUMB_WIDTH = 160;
export const MEDIUM_THUMB_WIDTH = 360;
/** Build a public URL only for a confirmed, current-version derivative.
 * No remote probes or guesses; original covers remain the fallback. */
export function verifiedSmallThumbnailUrl(
  originalUrl: string | null | undefined,
  pdfId: string,
  available: ReadonlyMap<string, string>,
): string | null {
  return verifiedDerivativeUrl(originalUrl, pdfId, available, "small");
}
/** Same rules as the small copy; null whenever the 360 px copy is not confirmed. */
export function verifiedMediumThumbnailUrl(
  originalUrl: string | null | undefined,
  pdfId: string,
  available: ReadonlyMap<string, string>,
): string | null {
  return verifiedDerivativeUrl(originalUrl, pdfId, available, "medium");
}
function verifiedDerivativeUrl(
  originalUrl: string | null | undefined,
  pdfId: string,
  available: ReadonlyMap<string, string>,
  kind: "small" | "medium",
): string | null {
  const path = available.get(pdfId);
  if (!originalUrl || !path || !/^[a-f0-9-]{36}$/.test(pdfId)) return null;
  if (
    !path.startsWith(`${pdfId}.`) ||
    !new RegExp(`^[a-f0-9]{32}\\.${kind}\\.webp$`).test(path.slice(pdfId.length + 1))
  )
    return null;
  try {
    const url = new URL(originalUrl);
    if (url.protocol !== "https:" || url.search || url.hash ||
      url.pathname !== `/storage/v1/object/public/pdf-thumbs/${pdfId}.png`) return null;
    url.pathname = `/storage/v1/object/public/pdf-thumbs/${path}`;
    return url.href;
  } catch {
    return null;
  }
}

export function verifiedThumbnailPaths(objects: ThumbnailObject[]): Map<string, string> {
  return verifiedPaths(objects, derivativePath, SMALL_THUMB_MAX_BYTES);
}
/** 360 px copies matched to the CURRENT original version, from the same batched listing. */
export function verifiedMediumThumbnailPaths(objects: ThumbnailObject[]): Map<string, string> {
  return verifiedPaths(objects, mediumDerivativePath, MEDIUM_THUMB_MAX_BYTES);
}
function verifiedPaths(
  objects: ThumbnailObject[],
  pathFor: (id: string, version: string) => string,
  maxBytes: number,
): Map<string, string> {
  const byName = new Map(objects.map(object => [object.name, object]));
  const result = new Map<string, string>();
  for (const object of objects) {
    const match = /^([a-f0-9-]{36})\.png$/.exec(object.name);
    const version = thumbnailVersion(object.metadata?.eTag);
    if (!match || !version) continue;
    const path = pathFor(match[1], version);
    const copy = byName.get(path)?.metadata;
    if (
      copy?.mimetype === "image/webp" &&
      typeof copy.size === "number" &&
      copy.size > 0 &&
      copy.size <= maxBytes
    )
      result.set(match[1], path);
  }
  return result;
}