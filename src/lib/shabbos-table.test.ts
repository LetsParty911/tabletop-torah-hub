// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { prepareTable } from "./shabbos-table";
import { moveTableIssue } from "./shabbos-table-selection";

const items = [{ id: "first", title: "First", page_count: 2 }, { id: "second", title: "Second", page_count: 1 }];
async function makePdf(widths: number[]) {
  const pdf = await PDFDocument.create();
  widths.forEach(width => pdf.addPage([width, 720]));
  return new Uint8Array(await pdf.save());
}
afterEach(() => vi.unstubAllGlobals());
describe("Shabbos Table print copy", () => {
  it("combines genuine PDFs while preserving selection and page order", async () => {
    const first = await makePdf([300, 400]);
    const second = await makePdf([500]);
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(first.buffer)).mockResolvedValueOnce(new Response(second.buffer));
    vi.stubGlobal("fetch", fetchMock);
    const result = await prepareTable(items, "Vayigash", new AbortController().signal, vi.fn());
    expect(result.blob.type).toBe("application/pdf");
    expect(result.pages).toBe(3);
    const output = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(output.getPages().map(page => page.getWidth())).toEqual([300, 400, 500]);
    expect(output.getTitle()).toBe("My Shabbos Table — Vayigash");
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual(["/view/first/pdf", "/view/second/pdf"]);
  });
  it("prepares the genuine PDF pages in the reordered list sequence", async () => {
    const ordered = moveTableIssue(items.map(item => item.id), "second", -1).map(id => items.find(item => item.id === id)!);
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response((await makePdf([500])).buffer)).mockResolvedValueOnce(new Response((await makePdf([300, 400])).buffer));
    vi.stubGlobal("fetch", fetchMock);
    const result = await prepareTable(ordered, "Vayechi", new AbortController().signal, vi.fn());
    const pdf = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(pdf.getPages().map(page => page.getWidth())).toEqual([500, 300, 400]);
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual(["/view/second/pdf", "/view/first/pdf"]);
  });
  it("does not return a partial print copy if the next document fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response((await makePdf([300, 400])).buffer)).mockResolvedValueOnce(new Response("", { status: 404 })));
    await expect(prepareTable(items, "Vayigash", new AbortController().signal, vi.fn())).rejects.toThrow("Second");
  });
  it("honors cancellation before fetching any publication", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(prepareTable(items, "Vayigash", controller.signal, vi.fn())).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});