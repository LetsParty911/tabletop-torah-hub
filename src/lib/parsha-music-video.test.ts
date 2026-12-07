import { describe, expect, it } from "vitest";
import { featuredMusicVideo, MIKETZ_PILOT, publishedMusicVideo, type ParshaMusicVideoDraft } from "./parsha-music-video";

const approved: ParshaMusicVideoDraft = {
  ...MIKETZ_PILOT, approved: true, videoUrl: "https://example.test/video.mp4",
  posterUrl: "https://example.test/poster.webp", lyrics: "Test fixture only",
  featuredReadingDate: "2026-12-12",
};
describe("Miketz editorial gate", () => {
  it("keeps the actual pilot private", () => {
    expect(publishedMusicVideo()).toBeNull();
    expect(featuredMusicVideo("Mikeitz", "2026-12-12")).toBeNull();
  });
  it("requires approval, HTTPS media, lyrics and a reading date", () => {
    for (const patch of [{ approved: false }, { videoUrl: null }, { posterUrl: null },
      { videoUrl: "http://example.test/video.mp4" }, { posterUrl: "javascript:alert(1)" },
      { lyrics: " " }, { featuredReadingDate: null }]) {
      expect(publishedMusicVideo({ ...approved, ...patch })).toBeNull();
    }
    expect(publishedMusicVideo(approved)?.videoUrl).toBe(approved.videoUrl);
  });
  it("only promotes the approved pilot for the intended reading week", () => {
    for (const name of ["Mikeitz", "Miketz", "Mikketz", "Parshas Mikaitz"]) {
      expect(featuredMusicVideo(name, "2026-12-12", approved)?.id).toBe(approved.id);
    }
    expect(featuredMusicVideo("Vayeishev", "2026-12-12", approved)).toBeNull();
    expect(featuredMusicVideo("Mikeitz", "2027-12-12", approved)).toBeNull();
  });
});
