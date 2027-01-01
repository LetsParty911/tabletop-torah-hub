import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ORIGINAL_PROMOTION_SERIES } from "./originals-promotion";
import {
  editionPageShareImage,
  publicationShareImages,
  publicationShareImageMeta,
} from "./publication-share-image";
import { SITE_URL } from "./site-url";

function webpDimensions(path: string) {
  const bytes = readFileSync(new URL(`../../public${path}`, import.meta.url));
  expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
  expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
  expect(bytes.length).toBeLessThan(600_000);
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8X") return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (chunk === "VP8 ") return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  if (chunk === "VP8L") {
    const value = bytes.readUInt32LE(21);
    return [(value & 0x3fff) + 1, ((value >>> 14) & 0x3fff) + 1];
  }
  throw new Error("Unsupported WebP header");
}

describe("publication-specific sharing images", () => {
  it("uses each original's approved permanent cover when available and safe fallbacks otherwise", () => {
    for (const series of ORIGINAL_PROMOTION_SERIES) {
      expect(series.publicationId).toBeTruthy();
      const images = publicationShareImages({
        publicationId: series.publicationId,
        title: series.title,
      });
      if (series.coverSrc) {
        expect(images[0].url).toBe(SITE_URL + series.coverSrc);
        expect(webpDimensions(series.coverSrc)).toEqual([images[0].width, images[0].height]);
        expect(images[1].mime).toBe("image/png");
        expect(new URL(images[1].url).searchParams.get("title")).toBe(series.title);
      } else {
        expect(images[0].mime).toBe("image/png");
        expect(new URL(images[0].url).searchParams.get("title")).toBe(series.title);
        expect(images[1]).toMatchObject({
          url: SITE_URL + "/brand/f3-v2/social-share.jpg",
          mime: "image/jpeg",
        });
      }
    }
  });

  it("uses the independent Mi Ka'amcha logo only for its registered publication", () => {
    const logo = "/publication-covers/mi-kaamcha-yisroel-logo-v1.webp";
    const input = {
      title: "Mi Ka'amcha Yisroel",
      publicationId: "bd544c49-a810-478d-bf5c-38b94a81bc31",
    };
    const [image] = publicationShareImages(input);
    expect(image.url).toBe(SITE_URL + logo);
    expect(webpDimensions(logo)).toEqual([image.width, image.height]);
    expect(publicationShareImages({ title: input.title })[0].url).not.toBe(image.url);
  });

  it("uses safely encoded title-specific PNGs for other publications and preserves holiday labels", () => {
    const images = publicationShareImages({
      title: "Torah & reflections",
      readingLabel: "Pesach",
      jewishYear: 5787,
    });
    const url = new URL(images[0].url);
    expect(url.pathname).toBe("/og/image.png");
    expect(url.searchParams.get("title")).toBe("Torah & reflections");
    expect(url.searchParams.get("reading")).toBe("Pesach 5787");
    expect(images[0]).toMatchObject({ width: 1200, height: 630, mime: "image/png" });
    expect(images[1].url).toBe(SITE_URL + "/brand/f3-v2/social-share.jpg");
  });

  it("retains the brand fallback if the title is missing, and keeps image metadata grouped", () => {
    expect(publicationShareImages({})[0].url).toBe(SITE_URL + "/brand/f3-v2/social-share.jpg");
    const withArt = ORIGINAL_PROMOTION_SERIES.find((series) => series.coverSrc)!;
    const images = publicationShareImages({
      title: withArt.title,
      publicationId: withArt.publicationId,
    });
    const tags = publicationShareImageMeta(images, "Example title");
    expect(tags[0]).toEqual({ property: "og:image", content: images[0].url });
    expect(tags[2]).toEqual({ property: "og:image:width", content: "320" });
    expect(tags[3]).toEqual({ property: "og:image:height", content: "400" });
    // P40: only the preferred image is emitted (the router keeps the last tag per property).
    expect(tags).toHaveLength(5);
    expect(tags.filter((t) => t.property === "og:image")).toEqual([
      { property: "og:image", content: images[0].url },
    ]);
  });

  it("P40: an edition's own first page leads when its verified picture exists", () => {
    const thumb =
      "https://kwdeyzumetmjcvtbqnzl.supabase.co/storage/v1/object/public/pdf-thumbs/e8413368-0317-4ede-91b0-e99e30d546cd.png?v=0123456789abcdef0123456789abcdef";
    const images = publicationShareImages({
      title: "Reb Nosson Tzvi",
      readingLabel: "Parshas Vayigash",
      jewishYear: 5787,
      editionThumbUrl: thumb,
    });
    expect(images[0]).toEqual({ url: thumb, width: 618, height: 800, mime: "image/png" });
    expect(new URL(images[1].url).pathname).toBe("/og/image.png");
    const withArt = ORIGINAL_PROMOTION_SERIES.find((series) => series.coverSrc)!;
    expect(
      publicationShareImages({
        title: withArt.title,
        publicationId: withArt.publicationId,
        editionThumbUrl: thumb,
      })[0].url,
    ).toBe(thumb);
  });

  it("P40: never trusts an unversioned, foreign or permanent-cover thumbnail as the page picture", () => {
    for (const bad of [
      "https://kwdeyzumetmjcvtbqnzl.supabase.co/storage/v1/object/public/pdf-thumbs/e8413368-0317-4ede-91b0-e99e30d546cd.png",
      "https://evil.example/storage/v1/object/public/pdf-thumbs/e8413368-0317-4ede-91b0-e99e30d546cd.png?v=0123456789abcdef0123456789abcdef",
      "/publication-covers/torah-wellsprings-plaque-v2.jpg",
      "",
      null,
    ]) {
      expect(editionPageShareImage(bad), String(bad)).toBeNull();
      expect(publicationShareImages({ title: "X", editionThumbUrl: bad })[0].url).not.toBe(bad);
    }
  });

  it("P40: the picture that survives the router's one-tag-per-property rule is the preferred one", () => {
    const thumb =
      "https://kwdeyzumetmjcvtbqnzl.supabase.co/storage/v1/object/public/pdf-thumbs/e8413368-0317-4ede-91b0-e99e30d546cd.png?v=0123456789abcdef0123456789abcdef";
    const root = [{ property: "og:image", content: SITE_URL + "/brand/f3-v2/social-share.jpg" }];
    const page = publicationShareImageMeta(
      publicationShareImages({ title: "X", editionThumbUrl: thumb }),
      "X",
    );
    // Same rule as the router: walk from the last tag back, keep the first seen per property.
    const seen = new Map<string, string>();
    for (const tag of [...root, ...page].reverse())
      if (!seen.has(tag.property)) seen.set(tag.property, tag.content);
    expect(seen.get("og:image")).toBe(thumb);
    expect(seen.get("og:image:width")).toBe("618");
  });

  it("ships the F3 PNG fallback and correctly sized maskable home-screen icon", () => {
    function pngSize(path: string) {
      const bytes = readFileSync(new URL(`../../public${path}`, import.meta.url));
      expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(bytes.toString("ascii", 12, 16)).toBe("IHDR");
      return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    }
    const manifest = JSON.parse(
      readFileSync(new URL("../../public/manifest.webmanifest", import.meta.url), "utf8"),
    );
    const maskable = manifest.icons.find(
      (icon: { purpose: string }) => icon.purpose === "maskable",
    );
    expect(maskable).toMatchObject({
      src: "/brand/f3-v2/icon-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
    });
    expect(pngSize(maskable.src)).toEqual([512, 512]);
    expect(pngSize("/icon-maskable-512.png")).toEqual([512, 512]);
    expect(pngSize("/og-image.png")).toEqual([1200, 630]);
    expect(publicationShareImages({})[0].mime).toBe("image/jpeg");
  });
});
