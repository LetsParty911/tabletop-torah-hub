/**
 * MANUAL ONLY: verify the three previously approved private R2 copies.
 * No object writes, deletes, bucket listing, source downloads or live route calls.
 * Use a dedicated bucket-scoped Object Read Only credential in a reviewed,
 * owner-approved secure runtime. Do not use the existing CI write credential.
 * Never log signed URLs, keys, response bodies or raw provider exceptions.
 */
import { createHash } from "node:crypto";
import { signPrivateR2Get } from "../src/lib/pdf-r2-signing.server.ts";
import { probeSignedR2Download, validateSignedR2GetUrl } from "../src/lib/pdf-mirror-policy.server.ts";

const copies = [
  { size: 1336085, sha256: "2fcbda8c43d293dc9f05f139ba47e61a5d6dad83cbcb48013e480719a0c44880" },
  { size: 927897, sha256: "2e03ef746df5683df09ea6530937ceb70ee5a1c0854e46175b29c9bb0bba929c" },
  { size: 1310104, sha256: "df4ecaf7f19303fbec35460fd3a309224061fe374b6659223432df7b1f6e8205" },
] as const;
const bucket = "tftt-pdf-library";
const timeoutMs = 15000;
const requestOptions = (signal: AbortSignal): RequestInit => ({
  method: "GET", redirect: "manual", credentials: "omit", cache: "no-store", signal,
  headers: { "Accept-Encoding": "identity" },
});
function check(condition: unknown, stage: string): asserts condition {
  if (!condition) throw new Error(stage);
}
function exactDisposition(value: string | null, filename: string): boolean {
  return value === 'attachment; filename="' + filename + '"' ||
    value === "attachment; filename=" + filename;
}
async function rejectUnauthorized(url: string) {
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, {
    ...requestOptions(signal),
    headers: { "Accept-Encoding": "identity", Range: "bytes=0-4" },
  });
  const denied = [400, 401, 403].includes(response.status);
  await response.body?.cancel().catch(() => {});
  check(denied, "unauthorized-read-not-rejected");
}
async function verifyFull(url: string, bytes: number, digest: string, filename: string) {
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, requestOptions(signal));
  const valid = response.status === 200 &&
    response.headers.get("content-length") === String(bytes) &&
    response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/pdf" &&
    (response.headers.get("content-encoding") ?? "identity").toLowerCase() === "identity" &&
    exactDisposition(response.headers.get("content-disposition"), filename);
  if (!valid || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error("full-download-headers");
  }
  const reader = response.body.getReader();
  const hash = createHash("sha256");
  let count = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      count += result.value.length;
      check(count <= bytes, "full-download-overrun");
      hash.update(result.value);
    }
    check(count === bytes && hash.digest("hex") === digest, "full-download-digest");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function main() {
  check(process.argv.length === 3 && process.argv[2] === "--approved-private-read-only",
    "explicit-run-approval-required");
  const accountId = process.env.TFTT_R2_READ_ACCOUNT_ID ?? "";
  const accessKeyId = process.env.TFTT_R2_READ_ACCESS_KEY_ID ?? "";
  const secretAccessKey = process.env.TFTT_R2_READ_SECRET_ACCESS_KEY ?? "";
  const config = { accountId, bucket, accessKeyId, secretAccessKey };
  check(/^[a-f0-9]{32}$/.test(accountId) &&
    accessKeyId.length > 0 && secretAccessKey.length > 0, "read-only-configuration-missing");
  for (const [i, copy] of copies.entries()) {
    // Distinct representative friendly names test the signed response override,
    // not the current catalogue's filename builder (tested separately).
    const filename = "Parshas-Miketz_R2-Pilot-" + (i + 1) + ".pdf";
    const objectKey = "sha256/" + copy.sha256 + ".pdf";
    let stage = "signing";
    try {
      const url = await signPrivateR2Get(config, objectKey, filename, 90, AbortSignal.timeout(timeoutMs));
      const expected = { signedUrl: url, accountId, bucket, objectKey, maxExpirySeconds: 90 };
      check(validateSignedR2GetUrl(expected) === url, "signed-url-structure");
      stage = "range-and-filename";
      const probe = await probeSignedR2Download(expected, AbortSignal.timeout(timeoutMs));
      check(probe.status === 206 && probe.prefix === "%PDF-" &&
        probe.contentType?.split(";")[0].trim().toLowerCase() === "application/pdf" &&
        probe.contentRange === "bytes 0-4/" + copy.size &&
        exactDisposition(probe.contentDisposition, filename), "range-or-filename");
      stage = "full-byte-integrity-and-filename";
      await verifyFull(url, copy.size, copy.sha256, filename);
      stage = "unsigned-rejection";
      await rejectUnauthorized(url.split("?")[0]);
      stage = "tampered-filename-rejection";
      const tampered = new URL(url);
      tampered.searchParams.set("response-content-disposition", 'attachment; filename="Changed.pdf"');
      await rejectUnauthorized(tampered.toString());
      console.log("PASS pilot object " + (i + 1) + ": range, filename, SHA-256, unsigned and tampered rejection.");
    } catch {
      // Never print the underlying exception: fetch errors may carry bearer URLs.
      console.error("FAIL pilot object " + (i + 1) + " at " + stage + ".");
      process.exitCode = 1;
      return;
    }
  }
  console.log("PASS: all three approved private copies verified; no objects changed.");
}
main().catch(() => {
  console.error("STOP: configuration or explicit approval missing; no completion marker.");
  process.exitCode = 1;
});
