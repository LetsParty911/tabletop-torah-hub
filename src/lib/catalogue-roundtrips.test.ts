import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  pdfSelections: [] as string[],
  failCatalogue: false,
  detailIds: [] as string[][],
  unpublishOnDetails: [] as string[],
  calendar: vi.fn(async () => ({
    items: [{ date: "2026-10-31", hdate: "20 Cheshvan 5787" }],
  })),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (input: unknown) => input;
    const chain = {
      inputValidator: (fn: typeof validate) => { validate = fn; return chain; },
      handler: (fn: (args: { data: unknown }) => unknown) =>
        (args?: { data: unknown }) => fn({ data: validate(args?.data) }),
    };
    return chain;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("https://example.test"),
}));
vi.mock("@/integrations/supabase/ext.server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      let rows = table === "pdfs" ? [...state.rows] : [];
      let selectedColumns: string[] = [];
      const project = (row: Record<string, unknown>) => Object.fromEntries(
        selectedColumns.filter(key => key in row).map(key => [key, row[key]]),
      );
      const query = {
        select: (columns: string) => {
          if (table === "pdfs") state.pdfSelections.push(columns);
          selectedColumns = columns.split(",").map(column => column.trim());
          return query;
        },
        eq: (column: string, value: unknown) => {
          rows = rows.filter(row => row[column] === value);
          return query;
        },
        in: (column: string, values: string[]) => {
          if (table === "pdfs" && column === "id") {
            state.detailIds.push(values);
            if (state.unpublishOnDetails.length) {
              const removed = state.unpublishOnDetails.splice(0);
              state.rows = state.rows.filter(row => !removed.includes(String(row.id)));
              rows = rows.filter(row => !removed.includes(String(row.id)));
            }
          }
          rows = rows.filter(row => values.includes(String(row[column])));
          return query;
        },
        order: () => query, // fixture already follows newest-first catalogue order
        range: async (from: number, to: number) => state.failCatalogue && table === "pdfs"
          ? { data: null, error: { message: "Temporary read failure" } }
          : { data: rows.slice(from, to + 1).map(project), error: null },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      return query;
    },
  }),
  getSupabaseForUser: vi.fn(),
}));
vi.mock("@/lib/hebcal", () => ({
  fetchHebcalShabbatData: state.calendar,
  resolveReadingFromHebcal: () => ({ parshaKey: "Vayeira", readingDate: "2026-10-31" }),
}));
vi.mock("@/lib/verified-thumbnails.server", () => ({
  readThumbnailInventory: async () => ({
    originalIds: null, smallPaths: new Map(), originalVersions: new Map(),
  }),
}));
vi.mock("@/lib/pdf-edge-cache", () => ({ purgePdfEdgeCache: vi.fn(), warmPdfEdgeCache: vi.fn() }));
vi.mock("@/lib/rate-limit.server", () => ({ checkRateLimit: vi.fn() }));

import { listHomepageWeek, listPublishedPdfs } from "@/integrations/supabase/api.functions";
import { TFTT_ORIGINAL_SERIES } from "@/lib/tftt-originals";

const series = TFTT_ORIGINAL_SERIES[0];
function edition(id: string, parsha: string, published = true, publicationId: string | null = series.id) {
  return {
    id, parsha_key: parsha, jewish_year: 5787, published,
    title: publicationId === series.id ? series.title : "Independent publication",
    publication_id: publicationId, file_path: id + ".pdf", badge: "NEW",
    summary_quick: "Summary for " + id, description: "Description for " + id,
  };
}
const home = (parshaKey = "Vayeira") => listHomepageWeek({ data: { parshaKey } });

beforeEach(() => {
  state.rows = [
    edition("fourth", "Vayeira"),
    edition("third", "Lech-Lecha"),
    edition("duplicate-third", "Lech-Lecha"),
    edition("second", "Noach"),
    edition("first", "Bereishis"),
    edition("draft", "Vayeira", false),
    edition("independent", "Vayeira", true, null),
  ];
  state.pdfSelections = [];
  state.detailIds = [];
  state.unpublishOnDetails = [];
  state.failCatalogue = false;
  state.calendar.mockClear();
});

describe("fresh catalogue round trips", () => {
  it("uses a lean historical index and fetches rich fields only for displayed homepage PDFs", async () => {
    const result = await home();
    expect(result.isFallback).toBe(false);
    expect(result.resources.map(r => r.id)).toEqual(["fourth", "independent"]);
    expect(result.resources.find(r => r.id === "fourth")?.badge).toBeNull();
    expect(result.resources.find(r => r.id === "independent")?.badge).toBe("NEW");
    expect(result.resources.find(r => r.id === "fourth")?.summary_quick).toBe("Summary for fourth");
    expect(state.pdfSelections).toHaveLength(2);
    expect(state.pdfSelections[0]).not.toContain("summary_quick");
    expect(state.pdfSelections[0]).not.toContain("description");
    expect(state.pdfSelections[1]).toContain("summary_quick");
    expect(state.detailIds).toEqual([["fourth", "independent"]]);
  });

  it("retains NEW for the third distinct edition despite duplicate rows and excludes drafts", async () => {
    const result = await listPublishedPdfs({ data: { parshaKey: "Lech-Lecha" } });
    expect(result.resources.map(r => r.badge)).toEqual(["NEW", "NEW"]);
    expect(state.pdfSelections).toHaveLength(1);
  });

  it("rechecks the published catalogue after an unpublish and resolves a fresh fallback", async () => {
    expect((await home()).resources.some(r => r.id === "fourth")).toBe(true);
    state.rows = state.rows.filter(r => r.id !== "fourth" && r.id !== "independent");
    const result = await home();
    expect(result.isFallback).toBe(true);
    expect(result.fallbackParshaKey).toBe("Lech-Lecha");
    expect(result.resources.map(r => r.id)).toEqual(["third", "duplicate-third"]);
    expect(result.resources.every(r => r.badge === "NEW")).toBe(true);
    expect(state.pdfSelections).toHaveLength(4);
  });

  it("retries a fresh selection when an edition is unpublished between index and details", async () => {
    state.unpublishOnDetails = ["fourth", "independent"];
    const result = await home();
    expect(result.isFallback).toBe(true);
    expect(result.fallbackParshaKey).toBe("Lech-Lecha");
    expect(result.resources.map(r => r.id)).toEqual(["third", "duplicate-third"]);
    expect(state.detailIds).toEqual([["fourth", "independent"], ["third", "duplicate-third"]]);
  });
  it("rejects failed catalogue reads and backoff instead of reporting an empty collection", async () => {
    state.failCatalogue = true;
    const now = vi.spyOn(Date, "now");
    const start = Date.now();
    now.mockReturnValue(start);
    try {
      await expect(home()).rejects.toThrow("Published catalogue temporarily unavailable");
      const attempts = state.pdfSelections.length;
      state.failCatalogue = false;
      await expect(home()).rejects.toThrow("Published catalogue temporarily unavailable");
      expect(state.pdfSelections).toHaveLength(attempts);
      now.mockReturnValue(start + 16_000);
      expect((await home()).resources.map(r => r.id)).toEqual(["fourth", "independent"]);
    } finally {
      now.mockRestore();
    }
  });
});
