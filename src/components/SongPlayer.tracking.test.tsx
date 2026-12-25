// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const sent = vi.hoisted(() => [] as Array<{ name: string; parsha?: string; metadata: Record<string, unknown> }>);
vi.mock("@/lib/first-party-analytics", () => ({
  newActionId: () => "play-1",
  trackFp: (name: string, input: { parsha?: string; metadata: Record<string, unknown> }) => sent.push({ name, ...input }),
}));
vi.mock("@tanstack/react-router", () => ({ Link: () => null, useRouterState: () => false }));

import { SongPlayerProvider } from "@/components/SongPlayer";
import { FeaturedSongPlayer } from "@/components/FeaturedSong";

afterEach(() => { cleanup(); sent.length = 0; vi.restoreAllMocks(); });

describe("featured song tracking on the live player", () => {
  it("records the play tap, the listening and the download tap", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    render(<SongPlayerProvider><FeaturedSongPlayer /></SongPlayerProvider>);
    const audio = screen.getByTestId("featured-song-audio") as HTMLAudioElement;
    let at = 0;
    Object.defineProperty(audio, "currentTime", { configurable: true, get: () => at });

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Play/ })); });
    fireEvent.playing(audio);
    for (at = 0.25; at <= 20; at += 0.25) fireEvent.timeUpdate(audio);
    fireEvent.pause(audio);
    const link = screen.getByRole("link", { name: /Download the song/ });
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);

    const names = sent.map((event) => event.name);
    expect(names).toEqual(expect.arrayContaining(["song_play_click", "song_play_start", "song_qualified", "song_listen", "song_download_click"]));
    expect(sent.filter((event) => event.name === "song_listen").at(-1)?.metadata["listened_seconds"]).toBe(20);
    expect(sent[0]).toMatchObject({ parsha: "Parshas Vayechi", metadata: { song_id: "yesimcha-elokim-vayechi-5787" } });
  });
});
