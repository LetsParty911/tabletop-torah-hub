import { afterEach, describe, expect, it, vi } from "vitest";
import { resetStoredFileCheckForTests, storedFileIsMissing } from "./pdf-object-check.server";

const url = "https://storage.example/pdfs/a.pdf";
const answer = (status: number) => vi.fn().mockResolvedValue(new Response(null, { status }));

afterEach(() => {
  resetStoredFileCheckForTests();
  vi.unstubAllGlobals();
});

describe("stored PDF check", () => {
  it.each([400, 404, 410])("treats %i as a missing file and asks again next time", async (status) => {
    const fetcher = answer(status);
    vi.stubGlobal("fetch", fetcher);
    expect(await storedFileIsMissing(url)).toBe(true);
    expect(await storedFileIsMissing(url)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: "HEAD" });
  });

  it.each([401, 403, 405, 429, 500, 503])("never blocks delivery on an uncertain %i", async (status) => {
    vi.stubGlobal("fetch", answer(status));
    expect(await storedFileIsMissing(url)).toBe(false);
  });

  it("never blocks delivery when the check itself fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    expect(await storedFileIsMissing(url)).toBe(false);
  });

  it("remembers a file that exists for five minutes", async () => {
    const fetcher = answer(200);
    vi.stubGlobal("fetch", fetcher);
    await storedFileIsMissing(url, 1_000);
    await storedFileIsMissing(url, 1_000 + 299_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await storedFileIsMissing(url, 1_000 + 301_000);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
