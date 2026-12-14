/**
 * Isolated private R2 GET signing adapter. No live route imports this module.
 * Uses upstream aws4fetch SigV4, not application-authored cryptography.
 * Credentials must be supplied only in a trusted server context, using a
 * dedicated read-only, bucket-scoped R2 credential. Never log the result.
 */
import { AwsV4Signer } from "./vendor/aws4fetch.server.js";
import { validateSignedR2GetUrl } from "./pdf-mirror-policy.server.ts";

export type PrivateR2ReadConfig = {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export async function signPrivateR2Get(
  config: PrivateR2ReadConfig,
  objectKey: string,
  filename: string,
  expiresIn: number,
  signal: AbortSignal,
): Promise<string> {
  const reject = () => new Error("R2 GET signing rejected");
  if (signal.aborted ||
      !/^[a-f0-9]{32}$/.test(config.accountId) ||
      config.bucket !== "tftt-pdf-library" ||
      !/^[A-Za-z0-9]{16,128}$/.test(config.accessKeyId) ||
      !/^[A-Za-z0-9/+_=.-]{32,256}$/.test(config.secretAccessKey) ||
      !/^sha256\/[a-f0-9]{64}\.pdf$/.test(objectKey) ||
      !/^[A-Za-z0-9_-]{1,240}\.pdf$/.test(filename) ||
      !Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > 90) {
    throw reject();
  }
  const disposition = 'attachment; filename="' + filename + '"';
  const url = new URL("https://" + config.accountId + ".r2.cloudflarestorage.com/" + config.bucket + "/" + objectKey);
  // The disposition must be part of the original signed query, not appended
  // after signing. Live compatibility must be proven by the range probe.
  url.searchParams.set("response-content-disposition", disposition);
  url.searchParams.set("X-Amz-Expires", String(expiresIn));
  try {
    const signed = await new AwsV4Signer({
      url: url.toString(),
      method: "GET",
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      service: "s3",
      region: "auto",
      signQuery: true,
    }).sign();
    const candidate = signed.url.toString();
    if (signal.aborted || signed.method !== "GET" ||
        signed.url.searchParams.get("X-Amz-SignedHeaders") !== "host" ||
        signed.url.searchParams.getAll("response-content-disposition").length !== 1 ||
        signed.url.searchParams.get("response-content-disposition") !== disposition ||
        signed.url.searchParams.get("X-Amz-Expires") !== String(expiresIn) ||
        !validateSignedR2GetUrl({
          signedUrl: candidate, accountId: config.accountId, bucket: config.bucket,
          objectKey, maxExpirySeconds: expiresIn,
        })) throw reject();
    return candidate;
  } catch {
    // Provider errors can include signed query parameters or credential data.
    throw reject();
  }
}
