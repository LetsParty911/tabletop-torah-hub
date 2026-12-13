import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { CONTENT_SEARCH_PILOT, verifiedPdfSearchCoverage, CONTENT_SEARCH_MAX_LENGTH, CONTENT_SEARCH_MAX_RESULTS, normalizePdfContentQuery, publicPdfContentHits, type PdfContentSearchResult } from "./pdf-content-search";

async function admin() {
  const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
  return getSupabaseAdmin();
}
export const getPdfContentSearchConfig = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const db = await admin();
    const { data, error } = await db.from("tftt_pdf_search_pilot_config").select("enabled").eq("id", 1).maybeSingle();
    if (error || data?.enabled !== true) return { enabled: false, searchableCount: null };
    try {
      const coverage = await db.rpc("tftt_pdf_search_pilot_coverage", { p_pdf_ids: Object.keys(CONTENT_SEARCH_PILOT) });
      return { enabled: true, searchableCount: coverage.error ? null : verifiedPdfSearchCoverage(coverage.data) };
    } catch {
      return { enabled: true, searchableCount: null };
    }
  } catch {
    return { enabled: false, searchableCount: null };
  }
});
export const searchPdfContent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ query: z.string().max(CONTENT_SEARCH_MAX_LENGTH) }).strict().parse(input))
  .handler(async ({ data }): Promise<PdfContentSearchResult> => {
    const query = normalizePdfContentQuery(data.query);
    if (query.status !== "ok") return { status: query.status, hits: [] };
    try {
      const { checkRateLimit } = await import("./rate-limit.server");
      if (!(await checkRateLimit(getRequest(), "pdf-content-search", "PUBLIC_FORM_RATE_LIMITER"))) return { status: "unavailable", hits: [] };
      const db = await admin();
      // Atomic cross-instance quota is also the release switch. Missing configuration,
      // RPC error, or disabled state must never fall through to the privileged match.
      const gate = await db.rpc("tftt_take_pdf_search_pilot_quota");
      if (gate.error || gate.data !== true) return { status: "unavailable", hits: [] };
      const result = await db.rpc("tftt_match_pdf_search_english_v2", {
        p_tokens: query.tokens,
        p_reviewed_only: true,
        p_limit: CONTENT_SEARCH_MAX_RESULTS,
      });
      if (result.error) return { status: "unavailable", hits: [] };
      return { status: "ok", hits: publicPdfContentHits(result.data) };
    } catch {
      return { status: "unavailable", hits: [] };
    }
  });
