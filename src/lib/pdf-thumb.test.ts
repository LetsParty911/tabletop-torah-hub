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

describe("P34 derived copies", () => {
  it("shrinks with high-quality smoothing and returns a 360 px WebP copy", async () => {
    const { renderMediumThumbBase64 } = await import("./pdf-thumb");
    const contexts: Record<string, unknown>[] = [];
    const sizes: [number, number][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const context: Record<string, unknown> = {
        drawImage: () => sizes.push([this.width, this.height]),
      };
      contexts.push(context);
      return context as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/webp;base64,bWVkaXVt",
    );
    Object.defineProperty(HTMLImageElement.prototype, "decode", {
      configurable: true,
      value: async () => undefined,
    });
    vi.spyOn(HTMLImageElement.prototype, "width", "get").mockReturnValue(618);
    vi.spyOn(HTMLImageElement.prototype, "height", "get").mockReturnValue(800);

    expect(await renderMediumThumbBase64("cG5n")).toBe("bWVkaXVt");
    expect(sizes.at(-1)).toEqual([360, 466]);
    expect(contexts.every((context) => context.imageSmoothingQuality === "high")).toBe(true);
  });
  it("keeps the small copy at 160 px wide, stepping down by halves first", async () => {
    const { renderSmallThumbBase64 } = await import("./pdf-thumb");
    const sizes: [number, number][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return {
        drawImage: () => sizes.push([this.width, this.height]),
      } as unknown as CanvasRenderingContext2D;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
      "data:image/webp;base64,c21hbGw=",
    );
    Object.defineProperty(HTMLImageElement.prototype, "decode", {
      configurable: true,
      value: async () => undefined,
    });
    vi.spyOn(HTMLImageElement.prototype, "width", "get").mockReturnValue(618);
    vi.spyOn(HTMLImageElement.prototype, "height", "get").mockReturnValue(800);

    expect(await renderSmallThumbBase64("cG5n")).toBe("c21hbGw=");
    expect(sizes).toEqual([
      [309, 400],
      [160, 207],
    ]);
  });
});
