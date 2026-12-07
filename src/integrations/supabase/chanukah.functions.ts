import { createServerFn } from "@tanstack/react-start";
import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { chanukahRelevance, CHANUKAH_CANDIDATE_FILTER } from "@/lib/chanukah-content";
import { cleanUploadedDisplayTitle } from "@/lib/pdf-display-title";
import { renameLegacySeriesText } from "@/lib/tftt-originals";
import { standardizeCopy } from "@/lib/standardize-copy";

export type ChanukahResource = {
  id: string;
  title: string;
  description: string | null;
  parsha_key: string | null;
  jewish_year: number | null;
  page_count: number | null;
  relevance: "dedicated" | "related";
};

export const listChanukahResources = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ resources: ChanukahResource[]; unavailable: boolean }> => {
    try {
      const admin = getSupabaseAdmin();
      const resources: ChanukahResource[] = [];
      const batch = 200;
      for (let offset = 0; ; offset += batch) {
        // Only already-published metadata. Do not expose storage paths, credentials,
        // unpublished PDFs or any private record. No client-supplied filter.
        const { data, error } = await admin.from("pdfs")
          .select("id,title,subtitle,description,parsha_key,jewish_year,page_count")
          .eq("published", true)
          .or(CHANUKAH_CANDIDATE_FILTER)
          .order("id", { ascending: true })
          .range(offset, offset + batch - 1);
        if (error) throw error;
        for (const row of data ?? []) {
          const relevance = chanukahRelevance(row);
          if (!relevance) continue;
          resources.push({
            id: row.id as string,
            title: cleanUploadedDisplayTitle(renameLegacySeriesText(row.title as string)),
            description: standardizeCopy(row.description ?? row.subtitle ?? null),
            parsha_key: row.parsha_key ?? null,
            jewish_year: row.jewish_year ?? null,
            page_count: row.page_count ?? null,
            relevance,
          });
        }
        if ((data ?? []).length < batch) break;
      }
      resources.sort((a, b) => (b.jewish_year ?? 0) - (a.jewish_year ?? 0)
        || Number(b.relevance === "dedicated") - Number(a.relevance === "dedicated")
        || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
      return { resources, unavailable: false };
    } catch (error) {
      console.error("listChanukahResources error", error);
      // The verified evergreen Torah content remains readable even when the
      // publication database is temporarily unavailable.
      return { resources: [], unavailable: true };
    }
  },
);
