import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  pdfSelections: [] as string[],
  failCatalogue: false,
  failCode: "503",
  failRemaining: 0,
  failVerification: false,
  snapshotRows: [] as Record<string, unknown>[],
  snapshotReads: 0,
  maintenance: false,
  readingKey: "Vayeira",
  readingDate: "2026-10-31",
  thumbnailStalls: false,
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
      let rows = table === "pdfs" ? [...state.rows] : table === "weekly_catalogue_snapshot" ? [...state.snapshotRows] : [];
      if (table === "weekly_catalogue_snapshot") state.snapshotReads++;
      let selectedColumns: string[] = [];
      let isVerification = false;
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
            isVerification = !selectedColumns.includes("summary_quick");
            if (!isVerification) state.detailIds.push(values);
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
        abortSignal: () => query,
        range: async (from: number, to: number) => {
          if (table === "pdfs" && (state.failCatalogue || state.failRemaining > 0) && (!isVerification || state.failVerification)) {
            if (state.failRemaining > 0) state.failRemaining--;
            return { data: null, error: { message: "Temporary read failure" }, status: Number(state.failCode) };
          }
          return { data: rows.slice(from, to + 1).map(project), error: null, status: 200 };
        },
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
  resolveReadingFromHebcal: () => ({ parshaKey: state.readingKey, readingDate: state.readingDate }),
}));
vi.mock("@/lib/verified-thumbnails.server", () => ({
  readThumbnailInventory: async () => state.thumbnailStalls ? new Promise(() => {}) : ({
    originalIds: null, smallPaths: new Map(), originalVersions: new Map(),
  }),
}));
vi.mock("@/lib/maintenance.server", () => ({ defaultMaintenanceReader: async () => state.maintenance }));
vi.mock("@/lib/weekly-diagnostics.server", () => ({ weeklyDiagnostic: vi.fn() }));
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
  state.failCode = "503";
  state.failRemaining = 0;
  state.failVerification = false;
  state.snapshotRows = [];
  state.snapshotReads = 0;
  state.maintenance = false;
  state.readingKey = "Vayeira";
  state.readingDate = "2026-10-31";
  state.thumbnailStalls = false;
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
  it("recovers a transient failure without losing publications", async () => {
    state.failRemaining = 1;
    const result = await home();
    expect(result.resources.map(r => r.id)).toEqual(["fourth", "independent"]);
    expect(state.pdfSelections).toHaveLength(3);
    expect(state.snapshotReads).toBe(0);
  });

  it("coalesces simultaneous catalogue index and details reads", async () => {
    const [first, second] = await Promise.all([home(), home()]);
    expect(first).toEqual(second);
    expect(state.pdfSelections).toHaveLength(2);
  });

  it("never retries or falls back on authorization failures", async () => {
    state.failCatalogue = true;
    state.failCode = "403";
    state.snapshotRows = state.rows.filter(r => r.published);
    await expect(home()).rejects.toThrow("Published catalogue temporarily unavailable");
    expect(state.pdfSelections).toHaveLength(1);
    expect(state.snapshotReads).toBe(0);
  });

  it("never retries quota restriction", async () => {
    state.failCatalogue = true;
    state.failCode = "402";
    await expect(home()).rejects.toThrow("Published catalogue temporarily unavailable");
    expect(state.pdfSelections).toHaveLength(1);
    expect(state.snapshotReads).toBe(0);
  });

  it("uses a durable snapshot on a transient failure, excluding withdrawn and draft IDs", async () => {
    state.failCatalogue = true;
    state.snapshotRows = state.rows.filter(r => r.published && r.id !== "fourth");
    const result = await home();
    expect(result.resources.map(r => r.id)).toEqual(["independent"]);
    expect(state.snapshotReads).toBe(2);
    expect(state.pdfSelections).toHaveLength(4);
    // Expired cooldown: a live read must resume automatically.
    state.failCatalogue = false;
    const original = Date.now;
    const clock = vi.spyOn(Date, "now").mockReturnValue(original() + 2000);
    try {
      expect((await home()).resources.map(r => r.id)).toEqual(["fourth", "independent"]);
    } finally { clock.mockRestore(); }
  });

  it("rejects a stale snapshot whose publication was withdrawn", async () => {
    state.failCatalogue = true;
    state.snapshotRows = state.rows.filter(r => r.published);
    state.rows = state.rows.filter(r => r.id !== "fourth");
    try {
      await expect(home()).rejects.toThrow("Published catalogue temporarily unavailable");
      expect(state.snapshotReads).toBe(2);
    } finally {
      state.failCatalogue = false;
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
      try { await home(); } finally { clock.mockRestore(); }
    }
  });

  it("fails closed rather than recovering during maintenance", async () => {
    state.failCatalogue = true;
    state.maintenance = true;
    state.snapshotRows = state.rows.filter(r => r.published);
    try {
      await expect(home()).rejects.toThrow("Published catalogue temporarily unavailable");
      expect(state.snapshotReads).toBe(0);
    } finally {
      state.failCatalogue = false;
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
      try { await home(); } finally { clock.mockRestore(); }
    }
  });

  it("rejects a stale requested reading rather than recovering the wrong week", async () => {
    state.failCatalogue = true;
    state.snapshotRows = state.rows.filter(r => r.published);
    try {
      await expect(home("Noach")).rejects.toThrow("Published catalogue temporarily unavailable");
      expect(state.snapshotReads).toBe(0);
    } finally {
      state.failCatalogue = false;
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
      try { await home(); } finally { clock.mockRestore(); }
    }
  });

  it("recovers a combined Yom Tov collection without borrowing a prior Jewish year", async () => {
    state.readingKey = "Sukkos";
    state.rows = [
      edition("sukkos", "Sukkos"),
      edition("simchas", "Simchas Torah"),
      edition("shemini", "Shemini Atzeres"),
      {...edition("last-year", "Sukkos"), jewish_year: 5786},
      edition("draft", "Simchas Torah", false),
    ];
    state.snapshotRows = state.rows.filter(r => r.published);
    state.failCatalogue = true;
    try {
      const result = await home("Sukkos");
      expect(result.isFallback).toBe(false);
      expect(result.resources.map(r => r.id).sort()).toEqual(["shemini", "simchas", "sukkos"]);
      expect(result.resources.every(r => r.jewish_year === 5787)).toBe(true);
      expect(result.recoveredFromSnapshot).toBe(true);
    } finally {
      state.failCatalogue = false;
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
      try { await home("Sukkos"); } finally { clock.mockRestore(); }
    }
  });

  it("labels the actual previous collection during a rollover with no current publications", async () => {
    state.readingKey = "Chayei Sarah";
    state.snapshotRows = state.rows.filter(r => r.published);
    state.failCatalogue = true;
    try {
      const result = await home("Chayei Sarah");
      expect(result.isFallback).toBe(true);
      expect(result.fallbackParshaKey).toBe("Vayeira");
      expect(result.resources.every(r => r.parsha_key === "Vayeira" && r.jewish_year === 5787)).toBe(true);
    } finally {
      state.failCatalogue = false;
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
      try { await home("Chayei Sarah"); } finally { clock.mockRestore(); }
    }
  });

  it("fails closed when even the live verification read is unavailable", async () => {
    state.failCatalogue = true;
    state.snapshotRows = state.rows.filter(r => r.published);
    state.failVerification = true;
    try {
      await expect(home()).rejects.toThrow("Published catalogue temporarily unavailable");
      expect(state.snapshotReads).toBe(2);
    } finally {
      state.failCatalogue = false;
      state.failVerification = false;
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2000);
      try { await home(); } finally { clock.mockRestore(); }
    }
  });

  it("does not fail a valid homepage when thumbnail inventory stalls", async () => {
    state.thumbnailStalls = true;
    expect((await home()).resources.map(r => r.id)).toEqual(["fourth", "independent"]);
  });
});
