import { createHash, createHmac, webcrypto } from "node:crypto";
import { signPrivateR2Get } from "./pdf-r2-signing.server";
import { describe, expect, it, vi } from "vitest";
import { probeSignedR2Download, resolvePilotDownload, selectVerifiedPdfMirror, validateSignedR2GetUrl, type SourceIdentity } from "./pdf-mirror-policy.server";

const publicationId = "11111111-2222-3333-4444-555555555555";
const digest = "a".repeat(64);
const source: SourceIdentity = {
  path: "Miketz/123_example.pdf",
  objectId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  version: "version-one",
  updatedAt: "2026-12-14T12:00:00Z",
  bytes: 123456,
};
const mirror = { publicationId, source: { ...source }, sha256: digest };
const input = {
  enabled: true,
  kind: "download" as const,
  published: true,
  publicationId,
  currentPath: source.path,
  currentSource: { ...source },
  verifiedMirrors: [mirror],
};
describe("verified PDF mirror policy (offline)", () => {
  it("selects the digest-derived key only for an exact live identity", () => {
    expect(selectVerifiedPdfMirror(input)).toEqual({
      objectKey: "sha256/" + digest + ".pdf", source,
    });
  });
  it("falls back if disabled, a preview, unpublished, or missing source", () => {
    expect(selectVerifiedPdfMirror({ ...input, enabled: false })).toBeNull();
    expect(selectVerifiedPdfMirror({ ...input, kind: "preview" })).toBeNull();
    expect(selectVerifiedPdfMirror({ ...input, published: false })).toBeNull();
    expect(selectVerifiedPdfMirror({ ...input, currentSource: null })).toBeNull();
  });
  it("rejects replacement paths and mismatched source identities", () => {
    expect(selectVerifiedPdfMirror({ ...input, currentPath: "Miketz/replaced.pdf" })).toBeNull();
    for (const change of [
      { objectId: "bbbbbbbb-cccc-dddd-eeee-ffffffffffff" },
      { version: "version-two" },
      { updatedAt: "2026-12-14T13:00:00Z" },
      { bytes: 123457 },
      { path: "Miketz/other.pdf" },
    ]) {
      expect(selectVerifiedPdfMirror({ ...input, currentSource: { ...source, ...change } })).toBeNull();
    }
  });
  it("rejects invalid, missing, unrelated and duplicate mirror rows", () => {
    for (const verifiedMirrors of [
      [],
      [mirror, mirror],
      [{ ...mirror, sha256: "not-a-digest" }],
      [{ ...mirror, publicationId: source.objectId }],
    ]) expect(selectVerifiedPdfMirror({ ...input, verifiedMirrors })).toBeNull();
  });
  it("rejects malformed paths even if the record agrees", () => {
    for (const path of ["../test.pdf", "Miketz//test.pdf", "a\\test.pdf", "a?test.pdf", "a#test.pdf"]) {
      const bad = { ...source, path };
      expect(selectVerifiedPdfMirror({
        ...input, currentPath: path, currentSource: bad,
        verifiedMirrors: [{ ...mirror, source: bad }],
      })).toBeNull();
    }
  });
});

const accountId = "b".repeat(32);
const bucket = "private-pdf-mirror";
const objectKey = "sha256/" + digest + ".pdf";
const base = "https://" + accountId + ".r2.cloudflarestorage.com/" + bucket + "/" + objectKey;
function fixture(expires = "300") {
  const url = new URL(base);
  url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  url.searchParams.set("X-Amz-Credential", "fake-key/20261214/auto/s3/aws4_request");
  url.searchParams.set("X-Amz-Date", "20261214T120000Z");
  url.searchParams.set("X-Amz-Expires", expires);
  url.searchParams.set("X-Amz-SignedHeaders", "host");
  url.searchParams.set("X-Amz-Signature", "c".repeat(64));
  return url;
}
function validate(url: URL | string) {
  return validateSignedR2GetUrl({
    signedUrl: String(url), accountId, bucket, objectKey, maxExpirySeconds: 300,
  });
}
describe("R2 signed URL structural checks (no live signature validation)", () => {
  it("preserves the exact input string for an expected endpoint and key", () => {
    expect(validate(fixture())).toBe(String(fixture()));
  });
  it("rejects unexpected origins, credentials, fragments, and wrong keys", () => {
    for (const raw of [
      String(fixture()).replace("https:", "http:"),
      String(fixture()).replace(".r2.cloudflarestorage.com", ".evil.example"),
      String(fixture()).replace("https://", "https://user@"),
      String(fixture()) + "#fragment",
      String(fixture()).replace(objectKey, "sha256/" + "d".repeat(64) + ".pdf"),
      String(fixture()).replace(bucket, "other-bucket"),
    ]) expect(validate(raw)).toBeNull();
  });
  it("rejects missing or duplicated signing fields", () => {
    for (const field of ["X-Amz-Signature", "X-Amz-Expires", "X-Amz-Date", "X-Amz-Credential", "X-Amz-SignedHeaders", "X-Amz-Algorithm"]) {
      const missing = fixture(); missing.searchParams.delete(field);
      const duplicate = fixture(); duplicate.searchParams.append(field, "bad");
      expect(validate(missing)).toBeNull();
      expect(validate(duplicate)).toBeNull();
    }
  });
  it("rejects invalid or excessive declared lifetimes", () => {
    for (const expiry of ["0", "301", "-1", "Infinity", "1.5", "3e2", ""]) {
      expect(validate(fixture(expiry))).toBeNull();
    }
  });
});


describe("offline gated download selection", () => {
  const filename = "Parshas-Miketz_Publication.pdf";
  const url = String(fixture("90"));
  const origin = "https://storage.example/approved.pdf";
  const candidate = { ...input, access: "allowed" as const, adminLink: false, filename, accountId, bucket };
  function dependencies() {
    return {
      originUrl: vi.fn(() => origin),
      signGet: vi.fn(async (_key: string, _filename: string, _expiry: number, _signal: AbortSignal) => url),
      probe: vi.fn(async (_url: string, _signal: AbortSignal) => ({
        status: 206, contentType: "application/pdf",
        contentRange: "bytes 0-4/" + source.bytes,
        contentDisposition: 'attachment; filename="' + filename + '"',
        prefix: "%PDF-",
      })),
    };
  }
  it("selects only the verified signed download with matching response metadata", async () => {
    const deps = dependencies();
    expect(await resolvePilotDownload(candidate, deps)).toEqual({provider: "r2", url});
    expect(deps.signGet).toHaveBeenCalledWith(objectKey, filename, 90, expect.any(AbortSignal));
    expect(deps.probe).toHaveBeenCalledWith(url, expect.any(AbortSignal));
    expect(deps.originUrl).not.toHaveBeenCalled();
  });
  it("does not expose either storage origin after denial or unpublication", async () => {
    for (const change of [{access: "denied" as const}, {published: false}, {currentPath: ""}]) {
      const deps = dependencies();
      expect(await resolvePilotDownload({...candidate, ...change}, deps)).toBeNull();
      expect(deps.originUrl).not.toHaveBeenCalled();
      expect(deps.signGet).not.toHaveBeenCalled();
      expect(deps.probe).not.toHaveBeenCalled();
    }
  });
  it("does not contact R2 for disabled, preview, changed, unlisted or admin-link requests", async () => {
    for (const change of [
      {enabled: false}, {kind: "preview" as const}, {adminLink: true},
      {currentPath: "Miketz/replaced.pdf"}, {verifiedMirrors: []},
      {currentSource: {...source, version: "changed"}}, {filename: "../wrong.pdf"},
    ]) {
      const deps = dependencies();
      expect(await resolvePilotDownload({...candidate, ...change}, deps)).toEqual({provider: "supabase", url: origin});
      expect(deps.signGet).not.toHaveBeenCalled();
      expect(deps.probe).not.toHaveBeenCalled();
    }
  });
  it("falls back on invalid signed URL or signing failure before probing", async () => {
    for (const broken of ["https://evil.example/file", String(fixture("91"))]) {
      const deps = dependencies();
      deps.signGet.mockResolvedValue(broken);
      expect(await resolvePilotDownload(candidate, deps)).toEqual({provider: "supabase", url: origin});
      expect(deps.probe).not.toHaveBeenCalled();
    }
    const deps = dependencies();
    deps.signGet.mockRejectedValue(new Error("signing failed"));
    expect(await resolvePilotDownload(candidate, deps)).toEqual({provider: "supabase", url: origin});
    expect(deps.probe).not.toHaveBeenCalled();
  });
  it("falls back on unavailable, non-PDF, wrong length, wrong filename or invalid prefix", async () => {
    for (const change of [
      {status: 403}, {status: 200}, {contentType: "text/html"},
      {contentRange: "bytes 0-4/123"}, {contentDisposition: "inline"},
      {contentDisposition: 'attachment; filename="wrong.pdf"'}, {prefix: "wrong"},
    ]) {
      const deps = dependencies();
      deps.probe.mockResolvedValue({...await deps.probe(url, new AbortController().signal), ...change});
      expect(await resolvePilotDownload(candidate, deps)).toEqual({provider: "supabase", url: origin});
    }
  });
  it("falls back and aborts a stalled signing attempt", async () => {
    const deps = dependencies();
    deps.signGet.mockImplementation(() => new Promise<string>(() => {}));
    expect(await resolvePilotDownload({...candidate, timeoutMs: 20}, deps)).toEqual({provider: "supabase", url: origin});
    expect(deps.probe).not.toHaveBeenCalled();
    expect(deps.signGet.mock.calls[0]?.[3].aborted).toBe(true);
  });
});


describe("bounded R2 range probe", () => {
  const signed = String(fixture("90"));
  const config = { signedUrl: signed, accountId, bucket, objectKey, maxExpirySeconds: 90 };
  const signal = new AbortController().signal;
  const headers = {
    "Content-Length": "5", "Content-Range": "bytes 0-4/123456",
    "Content-Type": "application/pdf",
    "Content-Disposition": 'attachment; filename="Parshas-Miketz_Publication.pdf"',
  };
  it("sends only an unsigned range header to the exact verified signed URL", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("%PDF-", {status: 206, headers}));
    expect(await probeSignedR2Download(config, signal, fetcher)).toEqual({
      status: 206, contentType: "application/pdf", contentRange: "bytes 0-4/123456",
      contentDisposition: headers["Content-Disposition"], prefix: "%PDF-",
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith(signed, {
      method: "GET", headers: {Range: "bytes=0-4", "Accept-Encoding": "identity"},
      redirect: "manual", credentials: "omit", cache: "no-store", signal,
    });
  });
  it("does not contact a different origin or an already aborted request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(probeSignedR2Download({...config, signedUrl: "https://evil.example/file"}, signal, fetcher)).rejects.toThrow("R2 probe rejected");
    const controller = new AbortController(); controller.abort();
    await expect(probeSignedR2Download(config, controller.signal, fetcher)).rejects.toThrow("R2 probe rejected");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects redirects, ignored range requests, compressed and malformed responses", async () => {
    for (const response of [
      new Response(null, {status: 302, headers: {Location: "https://evil.example/file"}}),
      new Response("not a range", {status: 200}),
      new Response("%PDF-", {status: 206, headers: {...headers, "Content-Length": "6"}}),
      new Response("%PDF-", {status: 206, headers: {...headers, "Content-Range": "bytes 0-5/123456"}}),
      new Response("%PDF-", {status: 206, headers: {...headers, "Content-Encoding": "gzip"}}),
      new Response("short", {status: 206, headers: {...headers, "Content-Length": "4"}}),
      new Response("bad", {status: 206, headers}),
      new Response("%PDF-too long", {status: 206, headers}),
    ]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
      await expect(probeSignedR2Download(config, signal, fetcher)).rejects.toThrow();
      expect(fetcher).toHaveBeenCalledOnce();
    }
  });
});


describe("private R2 signing adapter (synthetic credentials only)", () => {
  const config = {
    accountId: "b".repeat(32), bucket: "tftt-pdf-library",
    accessKeyId: "DUMMYACCESSKEYONLY123456",
    secretAccessKey: "d".repeat(64),
  };
  const name = "Parshas-Miketz_Publication.pdf";
  const signal = new AbortController().signal;
  it("signs the exact GET path, expiry and friendly filename using upstream SigV4", async () => {
    vi.stubGlobal("crypto", webcrypto);
    try {
      const result = await signPrivateR2Get(config, objectKey, name, 90, signal);
      const url = new URL(result);
      expect(url.origin).toBe("https://" + config.accountId + ".r2.cloudflarestorage.com");
      expect(url.pathname).toBe("/" + config.bucket + "/" + objectKey);
      expect(url.searchParams.get("response-content-disposition")).toBe('attachment; filename="' + name + '"');
      expect(url.searchParams.get("X-Amz-Expires")).toBe("90");
      expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
      expect(url.searchParams.get("X-Amz-Credential")).toMatch(/\/\d{8}\/auto\/s3\/aws4_request$/);
      expect(result).not.toContain(config.secretAccessKey);

      // Independently reconstruct the signature from the actual emitted URL
      // with Node's HMAC/SHA256 instead of the upstream WebCrypto functions.
      const date = url.searchParams.get("X-Amz-Date")!;
      const scope = date.slice(0, 8) + "/auto/s3/aws4_request";
      const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
      const query = [...url.searchParams].filter(([k]) => k !== "X-Amz-Signature")
        .map(([k,v]) => enc(k) + "=" + enc(v)).sort().join("&");
      const canonical = ["GET", url.pathname, query, "host:" + url.host + "\n", "host", "UNSIGNED-PAYLOAD"].join("\n");
      const message = ["AWS4-HMAC-SHA256", date, scope, createHash("sha256").update(canonical).digest("hex")].join("\n");
      const hmac = (key: string | Buffer, value: string) => createHmac("sha256", key).update(value).digest();
      const key = hmac(hmac(hmac(hmac("AWS4" + config.secretAccessKey, date.slice(0, 8)), "auto"), "s3"), "aws4_request");
      expect(url.searchParams.get("X-Amz-Signature")).toBe(hmac(key, message).toString("hex"));
    } finally { vi.unstubAllGlobals(); }
  });
  it("rejects invalid keys, filenames, bucket, account, expiry and missing credentials", async () => {
    for (const [settings, key, filename, expiry] of [
      [config, "../file.pdf", name, 90],
      [config, objectKey, "bad\r\nname.pdf", 90],
      [config, objectKey, name, 91],
      [{...config, bucket: "unapproved"}, objectKey, name, 90],
      [{...config, accountId: "evil.example"}, objectKey, name, 90],
      [{...config, secretAccessKey: ""}, objectKey, name, 90],
    ] as const) {
      await expect(signPrivateR2Get(settings, key, filename, expiry, signal)).rejects.toThrow("R2 GET signing rejected");
    }
    const c = new AbortController(); c.abort();
    await expect(signPrivateR2Get(config, objectKey, name, 90, c.signal)).rejects.toThrow("R2 GET signing rejected");
  });
});
