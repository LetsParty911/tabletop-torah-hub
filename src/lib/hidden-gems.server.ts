import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { hiddenGemEditionSchema, datedHiddenGem } from "./hidden-gems";
import { resolveHebcalParsha, resolveReadingForDate } from "./hebcal";
import { isOverrideCurrent } from "./parsha-override";
import { normalizeGemParsha, type HiddenGemEdition } from "./hidden-gems";

export function publicGemClient() {
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw new Error("Editorial content is temporarily unavailable");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
      headers.set("apikey", key);
      return fetch(input, { ...init, headers });
    } },
  });
}
export function parseGemRow(row: { content: unknown; reading_date: string; status: string; source_verified: boolean; question: string }) {
  return hiddenGemEditionSchema.parse({ content: row.content, readingDate: row.reading_date, status: row.status, sourceVerified: row.source_verified, question: row.question });
}
export async function editorialReading() {
  const reading = await resolveHebcalParsha();
  if (!reading.readingDate || reading.isStaticFallback) return reading;
  // Same explicit, week-bound override as the homepage. Never write settings here.
  const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
  const { data, error } = await getSupabaseAdmin().from("settings").select("parsha_override, updated_at").eq("id",1).maybeSingle();
  if (error) throw new Error("The current editorial reading could not be verified");
  if (data?.parsha_override && isOverrideCurrent(data.updated_at, reading.readingDate)) {
    return { ...reading, parshaKey: data.parsha_override, label: `Parshas ${data.parsha_override}` };
  }
  return reading;
}
export async function validateEditionCalendar(edition: HiddenGemEdition) {
  const reading = await resolveReadingForDate(edition.readingDate);
  if (!reading || reading.isStaticFallback || reading.readingDate !== edition.readingDate || !reading.parshaKey) throw new Error("Reading date could not be verified. Save a draft and try again.");
  if (normalizeGemParsha(reading.parshaKey) !== edition.content.parshaKey) throw new Error(`That Shabbos is ${reading.parshaKey}, not ${edition.content.parshaLabel}`);
}
export async function publishedGem(slug: string) {
  const { data, error } = await publicGemClient().from("hidden_gem_editions").select("content, reading_date, status, source_verified, question").eq("slug",slug).eq("status","published").abortSignal(AbortSignal.timeout(8000)).maybeSingle();
  if (error) throw new Error("Hidden Gems could not be loaded. Please try again.");
  return data ? datedHiddenGem(parseGemRow(data)) : null;
}
