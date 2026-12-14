/**
 * Offline R2 pilot policy. NOT imported by live delivery routes.
 * No credentials, network client, database access, or runtime activation here.
 * A future caller must first complete the existing maintenance, publication,
 * country, VPN and geographic gates. Scope the first pilot to downloads.
 * Source identity must be freshly verified by the trusted server; an operator
 * must independently verify copied bytes, and publish the allowlist privately.
 */
export type SourceIdentity = {
  path: string;
  objectId: string;
  version: string;
  updatedAt: string;
  bytes: number;
};

export type VerifiedMirror = {
  publicationId: string;
  source: SourceIdentity;
  sha256: string;
};

export type MirrorSelection = {
  objectKey: string;
  source: SourceIdentity;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = /^[0-9a-f]{64}$/;

function validSource(s: SourceIdentity | null | undefined): s is SourceIdentity {
  return !!s && typeof s.path === "string" &&
    s.path.length > 0 && s.path.length <= 1024 &&
    s.path.toLowerCase().endsWith(".pdf") &&
    !/[\\?#\x00-\x1f\x7f]/.test(s.path) &&
    s.path.split("/").every(part => part !== "" && part !== "." && part !== "..") &&
    typeof s.objectId === "string" && uuid.test(s.objectId) &&
    typeof s.version === "string" && s.version.trim().length > 0 &&
    typeof s.updatedAt === "string" && Number.isFinite(Date.parse(s.updatedAt)) &&
    Number.isSafeInteger(s.bytes) && s.bytes > 0;
}

/** Pure, fail-to-origin selection. Null means use existing Supabase delivery. */
export function selectVerifiedPdfMirror(input: {
  enabled: boolean;
  kind: "download" | "preview";
  publicationId: string;
  published: boolean;
  currentPath: string;
  currentSource: SourceIdentity | null;
  verifiedMirrors: readonly VerifiedMirror[];
}): MirrorSelection | null {
  if (input.enabled !== true || input.kind !== "download" ||
      input.published !== true || !uuid.test(input.publicationId) ||
      !validSource(input.currentSource) || input.currentSource.path !== input.currentPath) {
    return null;
  }
  const matches = input.verifiedMirrors.filter(m => m.publicationId === input.publicationId);
  if (matches.length !== 1) return null;
  const mirror = matches[0];
  const s = input.currentSource, m = mirror.source;
  if (!validSource(m) || typeof mirror.sha256 !== "string" || !hash.test(mirror.sha256) ||
      m.path !== s.path || m.objectId !== s.objectId || m.version !== s.version ||
      m.updatedAt !== s.updatedAt || m.bytes !== s.bytes) {
    return null;
  }
  // The operator uploads the verified content under its immutable digest.
  // Never accept a manifest-supplied URL, origin, bucket, or arbitrary key.
  return { objectKey: "sha256/" + mirror.sha256 + ".pdf", source: { ...s } };
}

/** Private, server-generated URL validation after signing with an S3 SDK.
 * Supports only the configured R2 S3 endpoint and exact selected key.
 * The signer itself is not provided here. Tests are offline, not R2 verification.
 */
export function validateSignedR2GetUrl(input: {
  signedUrl: string;
  accountId: string;
  bucket: string;
  objectKey: string;
  maxExpirySeconds: number;
}): string | null {
  if (!/^[a-f0-9]{32}$/.test(input.accountId) ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(input.bucket) ||
      !/^sha256\/[a-f0-9]{64}\.pdf$/.test(input.objectKey) ||
      !Number.isInteger(input.maxExpirySeconds) ||
      input.maxExpirySeconds < 1 || input.maxExpirySeconds > 900) return null;
  try {
    const u = new URL(input.signedUrl);
    const endpoint = input.accountId + ".r2.cloudflarestorage.com";
    const pathStyle = u.hostname === endpoint &&
      u.pathname === "/" + input.bucket + "/" + input.objectKey;
    const virtualStyle = u.hostname === input.bucket + "." + endpoint &&
      u.pathname === "/" + input.objectKey;
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.hash ||
        (!pathStyle && !virtualStyle)) return null;
    const fields = ["X-Amz-Algorithm", "X-Amz-Credential", "X-Amz-Date",
      "X-Amz-Expires", "X-Amz-SignedHeaders", "X-Amz-Signature"];
    if (fields.some(field => u.searchParams.getAll(field).length !== 1)) return null;
    if (u.searchParams.get("X-Amz-Algorithm") !== "AWS4-HMAC-SHA256" ||
        !hash.test(u.searchParams.get("X-Amz-Signature") ?? "") ||
        !u.searchParams.get("X-Amz-Credential") ||
        !/^\d{8}T\d{6}Z$/.test(u.searchParams.get("X-Amz-Date") ?? "") ||
        !u.searchParams.get("X-Amz-SignedHeaders")?.split(";").includes("host")) return null;
    const rawExpiry = u.searchParams.get("X-Amz-Expires") ?? "";
    if (!/^\d+$/.test(rawExpiry)) return null;
    const expiry = Number(rawExpiry);
    if (expiry < 1 || expiry > input.maxExpirySeconds) return null;
    return input.signedUrl; // Do not normalize/re-encode the signature.
  } catch {
    return null;
  }
}
