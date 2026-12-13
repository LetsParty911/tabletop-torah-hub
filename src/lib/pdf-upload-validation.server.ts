import { Buffer } from "node:buffer";
import { MAX_PDF_UPLOAD_BYTES, MAX_PDF_UPLOAD_BASE64_CHARS } from "./pdf-constants";

/** Accept the standard padded base64 emitted by the existing admin browser.
 * Check the decoded size before allocating a buffer (including the case where
 * one extra byte fits in the same padded base64 length). */
export function decodePdfUploadBase64(encoded: string, maxBytes = MAX_PDF_UPLOAD_BYTES): Buffer {
  const maxEncoded = maxBytes === MAX_PDF_UPLOAD_BYTES
    ? MAX_PDF_UPLOAD_BASE64_CHARS
    : 4 * Math.ceil(maxBytes / 3);
  if (encoded.length > maxEncoded) throw new Error("PDF exceeds the upload size limit (25 MiB).");
  if (encoded.length === 0 || encoded.length % 4 !== 0) throw new Error("Invalid PDF upload encoding.");
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const payloadEnd = encoded.length - padding;
  if (/[^A-Za-z0-9+/]/.test(encoded.slice(0, payloadEnd))) throw new Error("Invalid PDF upload encoding.");
  const decodedLength = (encoded.length / 4) * 3 - padding;
  if (decodedLength > maxBytes) throw new Error("PDF exceeds the upload size limit (25 MiB).");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length !== decodedLength || bytes.length === 0) throw new Error("Invalid PDF upload encoding.");
  return bytes;
}

/** Validate both draft/public uploads and replacements before storage writes.
 * This is a bounded file-type/page validation, not a malware scanner. The
 * original bytes are returned unchanged; never serialize the parsed document. */
export async function validatePdfUpload(encoded: string): Promise<{ bytes: Buffer; pageCount: number }> {
  const bytes = decodePdfUploadBase64(encoded);
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Choose a valid PDF document.");
  }
  let pageCount: number;
  try {
    const { PDFDocument } = await import("pdf-lib");
    // Retain the existing parser's encryption compatibility; do not rewrite.
    const document = await PDFDocument.load(new Uint8Array(bytes), {
      updateMetadata: false,
      ignoreEncryption: true,
      throwOnInvalidObject: true,
    });
    pageCount = document.getPageCount();
  } catch {
    throw new Error("Choose a valid, readable PDF document.");
  }
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10000) {
    throw new Error("PDF must contain between 1 and 10,000 pages.");
  }
  return { bytes, pageCount };
}
