// Browser-only: render page 1 of a PDF File to a PNG data-URL (~800px long edge).
// Used by the admin upload/replace flows so every row gets a first-page preview.
export async function renderFirstPageThumbBase64(file: File): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const pdfjs: any = await import("pdfjs-dist");
    const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

    const buf = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = 800 / Math.max(base.width, base.height);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // "print" draws without waiting for screen frames. The default waits for them,
    // so a cover stalled (and could be lost) when the admin left this tab mid-upload.
    await page.render({ canvasContext: ctx, viewport, canvas, intent: "print" }).promise;

    const dataUrl = canvas.toDataURL("image/png");
    const comma = dataUrl.indexOf(",");
    return comma > -1 ? dataUrl.slice(comma + 1) : null;
  } catch (e) {
    console.error("thumbnail render failed", e);
    return null;
  }
}

// Shrink in halving steps with high-quality smoothing (P34). One large
// low-quality step from 800 px blurred and aliased the small listing covers.
function drawDownscaled(
  image: HTMLImageElement,
  width: number,
  height: number,
): HTMLCanvasElement | null {
  let source: CanvasImageSource = image;
  let sourceWidth = image.width;
  let sourceHeight = image.height;
  while (sourceWidth / 2 >= width && sourceHeight / 2 >= height) {
    const step = document.createElement("canvas");
    step.width = Math.round(sourceWidth / 2);
    step.height = Math.round(sourceHeight / 2);
    const stepContext = step.getContext("2d");
    if (!stepContext) return null;
    stepContext.imageSmoothingEnabled = true;
    stepContext.imageSmoothingQuality = "high";
    stepContext.drawImage(source, 0, 0, step.width, step.height);
    source = step;
    sourceWidth = step.width;
    sourceHeight = step.height;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

async function derivedWebpBase64(
  pngBase64: string,
  maxWidth: number,
  maxHeight: number,
  maxBytes: number,
  qualities: number[],
): Promise<string | null> {
  try {
    const image = new Image();
    image.src = `data:image/png;base64,${pngBase64}`;
    await image.decode();
    const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
    const canvas = drawDownscaled(
      image,
      Math.max(1, Math.round(image.width * scale)),
      Math.max(1, Math.round(image.height * scale)),
    );
    if (!canvas) return null;
    for (const quality of qualities) {
      const result = canvas.toDataURL("image/webp", quality);
      const encoded = result.startsWith("data:image/webp;base64,")
        ? (result.split(",")[1] ?? null)
        : null;
      if (!encoded) return null;
      if (encoded.length * 0.75 <= maxBytes) return encoded;
    }
    return null;
  } catch {
    return null;
  }
}

// Derived from the already-rendered first page, without rendering the PDF twice.
export async function renderSmallThumbBase64(pngBase64: string): Promise<string | null> {
  return derivedWebpBase64(pngBase64, 160, 210, 24576, [0.86]);
}

// P34: 360 px copy for high-density screens, from the same rendered first page.
export async function renderMediumThumbBase64(pngBase64: string): Promise<string | null> {
  return derivedWebpBase64(pngBase64, 360, 466, 98304, [0.86, 0.78]);
}

// Browser-only manual cover upload. Normalize a chosen PDF or raster image to
// the same PNG format used by the existing per-issue thumbnail upload.
export async function renderManualCoverBase64(file: File): Promise<string | null> {
  if (file.size === 0 || file.size > 20 * 1024 * 1024) return null;
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return renderFirstPageThumbBase64(file);
  }
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return null;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) return null;
    const scale = Math.min(1, 800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png").split(",")[1] ?? null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
