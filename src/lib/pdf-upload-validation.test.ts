// @vitest-environment node
import { readFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { MAX_PDF_UPLOAD_BYTES, MAX_PDF_UPLOAD_BASE64_CHARS } from "./pdf-constants";
import { decodePdfUploadBase64, validatePdfUpload } from "./pdf-upload-validation.server";

describe("server-side PDF upload validation", () => {
  it.each([true, false])("accepts valid PDFs and preserves exact bytes (object streams: %s)", async (useObjectStreams) => {
    const doc = await PDFDocument.create();
    doc.addPage().drawText("Original Torah publication");
    doc.addPage();
    const original = Buffer.from(await doc.save({ useObjectStreams }));
    const result = await validatePdfUpload(original.toString("base64"));
    expect(result.pageCount).toBe(2);
    expect(result.bytes.equals(original)).toBe(true);
  });

  it("rejects non-PDF content even with valid base64", async () => {
    await expect(validatePdfUpload(Buffer.from("Not a PDF document").toString("base64")))
      .rejects.toThrow("valid PDF");
  });

  it("rejects a fake PDF header without a readable document", async () => {
    await expect(validatePdfUpload(Buffer.from("%PDF-1.7\nnot a document\n").toString("base64")))
      .rejects.toThrow("valid, readable PDF");
  });

  it.each(["", "AAAA=", "AA*A", "A=AA", "AAAA====", "AA\nA", "AA-A"])("rejects malformed base64: %j", (encoded) => {
    expect(() => decodePdfUploadBase64(encoded)).toThrow("Invalid PDF upload encoding");
  });

  it("enforces the actual decoded byte limit, even with equal padded lengths", () => {
    expect(MAX_PDF_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
    expect(MAX_PDF_UPLOAD_BASE64_CHARS).toBe(4 * Math.ceil(MAX_PDF_UPLOAD_BYTES / 3));
    const exact = Buffer.alloc(5, 1);
    const tooLarge = Buffer.alloc(6, 1);
    expect(exact.toString("base64").length).toBe(tooLarge.toString("base64").length);
    expect(decodePdfUploadBase64(exact.toString("base64"), 5).equals(exact)).toBe(true);
    expect(() => decodePdfUploadBase64(tooLarge.toString("base64"), 5)).toThrow("size limit");
    expect(() => decodePdfUploadBase64(Buffer.alloc(9).toString("base64"), 5)).toThrow("size limit");
  });

  it("keeps both admin endpoints bounded and validated before storage writes", () => {
    const source = readFileSync(new URL("../integrations/supabase/api.functions.ts", import.meta.url), "utf8");
    const functions = [
      source.slice(source.indexOf("export const adminUploadPdf ="), source.indexOf("export const adminUploadPdfThumb =")),
      source.slice(source.indexOf("export const adminReplacePdfFile ="), source.indexOf("export const adminRecompressExistingPdf =")),
    ];
    for (const fn of functions) {
      expect(fn).toContain("fileBase64: z.string().min(10).max(MAX_PDF_UPLOAD_BASE64_CHARS)");
      const auth = fn.indexOf("await requireAdmin(data.accessToken)");
      const validate = fn.indexOf("await validatePdfUpload(data.fileBase64)");
      const upload = fn.indexOf(".upload(path, buf");
      expect(auth).toBeGreaterThan(-1);
      expect(validate).toBeGreaterThan(auth);
      expect(upload).toBeGreaterThan(validate);
      expect(fn).not.toContain('Buffer.from(data.fileBase64, "base64")');
    }
  });
});
