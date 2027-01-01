import {
  thumbnailVersion,
  verifiedMediumThumbnailPaths,
  verifiedThumbnailPaths,
  type ThumbnailObject,
} from "./verified-thumbnails";

// The public catalogue is read on many independent page renders. A full
// Storage listing is expensive (hundreds of KB); share it briefly per isolate.
// Administrative uploads remain visible when this small TTL expires.
const SUCCESS_TTL_MS = 2 * 60 * 1000;
const FAILURE_TTL_MS = 20 * 1000;
export type ThumbnailInventory = {
  // null means the listing failed; do not mistake a failed listing for an empty bucket.
  originalIds: ReadonlySet<string> | null;
  smallPaths: Map<string, string>;
  /** Optional 360 px copies (P34); absent until generated, then matched like smallPaths. */
  mediumPaths?: Map<string, string>;
  originalVersions: ReadonlyMap<string, string>;
};
let cached: { value: ThumbnailInventory; expiresAt: number } | null = null;
let generation = 0;

export function clearVerifiedThumbnailCache(): void {
  generation++;
  cached = null;
}

export async function readThumbnailInventory(admin: any): Promise<ThumbnailInventory> {
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  // Each request reads for itself: an in-progress read is never shared across
  // requests, because the runtime cannot settle another request's promise.
  const startedGeneration = generation;
  {
    let result: ThumbnailInventory = {
      originalIds: null,
      smallPaths: new Map(),
      mediumPaths: new Map(),
      originalVersions: new Map(),
    };
    let ttl = FAILURE_TTL_MS;
    try {
      const objects: ThumbnailObject[] = [];
      for (let offset = 0; offset < 10000; offset += 1000) {
        const { data, error } = await admin.storage.from("pdf-thumbs").list("", {
          limit: 1000, offset, sortBy: { column: "name", order: "asc" },
        });
        if (error || !data) break;
        objects.push(...data);
        if (data.length < 1000) {
          result = {
            originalIds: new Set(objects.flatMap((object) => {
              const match = /^([a-f0-9-]{36})\.png$/.exec(object.name);
              return match ? [match[1]] : [];
            })),
            smallPaths: verifiedThumbnailPaths(objects),
            mediumPaths: verifiedMediumThumbnailPaths(objects),
            originalVersions: new Map(objects.flatMap((object): [string, string][] => {
              const match = /^([a-f0-9-]{36})\.png$/.exec(object.name);
              const version = thumbnailVersion(object.metadata?.eTag);
              return match && version ? [[match[1], version]] : [];
            })),
          };
          ttl = SUCCESS_TTL_MS;
          break;
        }
      }
    } catch {
      // Missing inventory is not fatal: use the original thumbnail URLs.
    } finally {
      // Cache only a successful listing, or a short unavailable sentinel when
      // no fresh success exists. An admin invalidation wins over old I/O.
      if (startedGeneration === generation &&
          (result.originalIds !== null || !cached || cached.expiresAt <= Date.now())) {
        cached = { value: result, expiresAt: Date.now() + ttl };
      }
    }
    return result;
  }
}

/** Preserve the existing derivative-only interface for weekly/archive cards. */
export async function readVerifiedThumbnails(admin: any): Promise<Map<string, string>> {
  return (await readThumbnailInventory(admin)).smallPaths;
}
