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


/** Offline download-selection harness. Never call before the existing route
 * and middleware have completed their access checks. This is deliberately
 * not imported by any live route. Only the eventual trusted server adapter
 * can supply source identity, sign a GET, and perform a real range probe.
 */
export type PilotProbe = {
  status: number;
  contentType: string | null;
  contentRange: string | null;
  contentDisposition: string | null;
  prefix: string;
};

export async function resolvePilotDownload(
  input: Parameters<typeof selectVerifiedPdfMirror>[0] & {
    access: "allowed" | "denied";
    adminLink: boolean;
    filename: string;
    accountId: string;
    bucket: string;
    timeoutMs?: number;
  },
  deps: {
    originUrl: () => string;
    signGet: (key: string, filename: string, expiresIn: number, signal: AbortSignal) => Promise<string>;
    probe: (url: string, signal: AbortSignal) => Promise<PilotProbe>;
  },
): Promise<{ provider: "supabase" | "r2"; url: string } | null> {
  // A denial or unpublished/missing row is not a reason to reveal the origin.
  if (input.access !== "allowed" || input.published !== true || !input.currentPath) return null;
  const fallback = () => ({ provider: "supabase" as const, url: deps.originUrl() });
  if (input.adminLink || !/^[A-Za-z0-9_-]{1,240}\.pdf$/.test(input.filename)) return fallback();
  const mirror = selectVerifiedPdfMirror(input);
  if (!mirror || mirror.source.bytes < 5) return fallback();

  // Bound the optional mirror work; cancellation must be respected by a
  // future network adapter. No network or signing occurs for other files.
  const budget = input.timeoutMs ?? 1000;
  if (!Number.isInteger(budget) || budget < 1 || budget > 1000) return fallback();
  const expiresIn = 90;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let selected: string | null = null;
  try {
    const timeout = new Promise<null>(resolve => {
      timer = setTimeout(() => { abort.abort(); resolve(null); }, budget);
    });
    const attempt = async (): Promise<string | null> => {
      const candidate = await deps.signGet(mirror.objectKey, input.filename, expiresIn, abort.signal);
      if (abort.signal.aborted) return null;
      const url = validateSignedR2GetUrl({
        signedUrl: candidate, accountId: input.accountId, bucket: input.bucket,
        objectKey: mirror.objectKey, maxExpirySeconds: expiresIn,
      });
      if (!url) return null;
      const probe = await deps.probe(url, abort.signal);
      if (abort.signal.aborted) return null;
      // Probe the very same signed GET using Range: bytes=0-4, with redirects
      // disabled. The eventual adapter must limit the response body to 5 bytes.
      // This proves availability and download metadata before redirect, NOT
      // full content identity (verified separately) or later transfer success.
      if (probe.status !== 206 ||
          probe.contentType?.split(";")[0].trim().toLowerCase() !== "application/pdf" ||
          probe.contentRange !== "bytes 0-4/" + mirror.source.bytes ||
          (probe.contentDisposition !== 'attachment; filename="' + input.filename + '"' &&
           probe.contentDisposition !== "attachment; filename=" + input.filename) ||
          probe.prefix !== "%PDF-") return null;
      return url;
    };
    selected = await Promise.race([attempt(), timeout]);
  } catch {
    // Never log exceptions from the signer/probe: they can contain bearer URLs.
    selected = null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    abort.abort();
  }
  return selected ? { provider: "r2", url: selected } : fallback();
}


/** Real, bounded HTTP probe for the isolated pilot. The caller must first
 * validate the exact configured R2 endpoint and signed object key.
 * Never follow redirects, attach credentials, or log the signed URL.
 */
export async function probeSignedR2Download(
  input: Parameters<typeof validateSignedR2GetUrl>[0],
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<PilotProbe> {
  const url = validateSignedR2GetUrl(input);
  if (!url || signal.aborted) throw new Error("R2 probe rejected");
  const response = await fetcher(url, {
    method: "GET",
    headers: { Range: "bytes=0-4", "Accept-Encoding": "identity" },
    redirect: "manual",
    credentials: "omit",
    cache: "no-store",
    signal,
  });
  const reject = async () => {
    try { await response.body?.cancel(); } catch { /* cancellation only */ }
    throw new Error("R2 probe rejected");
  };
  if (response.status !== 206 || !response.body ||
      response.headers.get("content-length") !== "5" ||
      !/^bytes 0-4\/[1-9]\d*$/.test(response.headers.get("content-range") ?? "") ||
      (response.headers.get("content-encoding") ?? "identity").toLowerCase() !== "identity") return reject();
  const reader = response.body.getReader();
  const bytes = new Uint8Array(5);
  let offset = 0;
  try {
    while (offset < bytes.length) {
      if (signal.aborted) throw new Error("R2 probe cancelled");
      const part = await reader.read();
      if (part.done || part.value.byteLength > bytes.length - offset) {
        throw new Error("R2 probe body mismatch");
      }
      bytes.set(part.value, offset);
      offset += part.value.byteLength;
    }
  } finally {
    // Never drain an unexpected response or fetch a complete PDF.
    try { await reader.cancel(); } catch { /* cancellation only */ }
    reader.releaseLock();
  }
  return {
    status: response.status,
    contentType: response.headers.get("content-type"),
    contentRange: response.headers.get("content-range"),
    contentDisposition: response.headers.get("content-disposition"),
    prefix: new TextDecoder().decode(bytes),
  };
}
