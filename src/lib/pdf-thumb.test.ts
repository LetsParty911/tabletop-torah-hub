import { afterEach, describe, expect, it, vi } from "vitest";

const render = vi.fn(() => ({ promise: Promise.resolve() }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render }),
    }),
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker.js" }));

import { renderFirstPageThumbBase64 } from "./pdf-thumb";

afterEach(() => vi.restoreAllMocks());

describe("cover rendering", () => {
  it("does not depend on the tab drawing frames", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {} } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,abc");
    const file = { arrayBuffer: async () => new ArrayBuffer(1) } as unknown as File;

    expect(await renderFirstPageThumbBase64(file)).toBe("abc");
    expect(render).toHaveBeenCalledWith(expect.objectContaining({ intent: "print" }));
  });
});
