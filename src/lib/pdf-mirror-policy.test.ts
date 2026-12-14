import { describe, expect, it } from "vitest";
import { selectVerifiedPdfMirror, validateSignedR2GetUrl, type SourceIdentity } from "./pdf-mirror-policy.server";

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
