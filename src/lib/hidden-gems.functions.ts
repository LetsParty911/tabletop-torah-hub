import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { datedHiddenGem, hiddenGemEditionSchema, type HiddenGemEdition } from "./hidden-gems";
const tokenSchema = z.object({ accessToken: z.string().min(10) });
const noStore = () => setResponseHeader("Cache-Control", "private, no-store, max-age=0");
export const getHiddenGem = createServerFn({ method: "GET" })
  .inputValidator((input: { slug: string }) => z.object({ slug: z.string().max(120) }).parse(input))
  .handler(async ({ data }) => {
    noStore();
    const { publishedGem } = await import("./hidden-gems.server");
    return publishedGem(data.slug);
  });
export const listHiddenGems = createServerFn({ method: "GET" })
  .inputValidator((input: { page: number }) => z.object({ page: z.number().int().min(0).max(10000) }).parse(input))
  .handler(async ({ data }) => {
    noStore();
    const { publicGemClient, parseGemRow, editorialReading } = await import("./hidden-gems.server");
    const readingPromise = editorialReading();
    const { data: rows, error } = await publicGemClient().from("hidden_gem_editions")
      .select("content, reading_date, status, source_verified, question").eq("status","published")
      .order("reading_date", { ascending: false }).order("slug").range(data.page * 50, data.page * 50 + 50).abortSignal(AbortSignal.timeout(8000));
    if (error) throw new Error("Hidden Gems could not be loaded. Please try again.");
    return { editions: (rows ?? []).slice(0,50).map(row => datedHiddenGem(parseGemRow(row))), hasMore: (rows?.length ?? 0) > 50, reading: await readingPromise, now: Date.now() };
  });
export const getCurrentHiddenGem = createServerFn({ method: "GET" })
  .inputValidator((input: { parshaKey: string | null; readingDate: string | null }) => z.object({ parshaKey: z.string().nullable(), readingDate: z.string().nullable() }).parse(input))
  .handler(async ({ data }) => {
    noStore();
    if (!data.parshaKey || !data.readingDate) return null;
    const { publicGemClient, parseGemRow } = await import("./hidden-gems.server");
    const { normalizeGemParsha } = await import("./hidden-gems");
    const { data: row, error } = await publicGemClient().from("hidden_gem_editions").select("content, reading_date, status, source_verified, question")
      .eq("parsha_key",normalizeGemParsha(data.parshaKey)).eq("reading_date",data.readingDate).eq("status","published").abortSignal(AbortSignal.timeout(8000)).maybeSingle();
    if (error) throw new Error("Hidden Gems could not be loaded");
    return row ? datedHiddenGem(parseGemRow(row)) : null;
  });
export const adminListHiddenGems = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; page?: number }) => tokenSchema.extend({ page: z.number().int().min(0).max(10000).default(0) }).parse(input))
  .handler(async ({ data }) => {
    noStore();
    const { verifyAdminAccessToken } = await import("./admin-auth.server");
    await verifyAdminAccessToken(data.accessToken);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { parseGemRow, editorialReading } = await import("./hidden-gems.server");
    const readingPromise = editorialReading();
    const { data: rows, error } = await supabaseAdmin.from("hidden_gem_editions").select("content, reading_date, status, source_verified, question")
      .order("reading_date", { ascending: false }).order("slug").range(data.page*50,data.page*50+50).abortSignal(AbortSignal.timeout(8000));
    if (error) throw new Error("Editorial editions could not be loaded");
    const reading = await readingPromise;
    const { data: current, error: currentError } = await supabaseAdmin.from("hidden_gem_editions").select("status")
      .eq("reading_date", reading.readingDate ?? "0001-01-01").eq("parsha_key", (reading.parshaKey ?? "").toLowerCase()).maybeSingle();
    if (currentError) throw new Error("Current edition status could not be checked");
    return { editions: (rows??[]).slice(0,50).map(parseGemRow), hasMore: (rows?.length??0)>50, reading, currentStatus: current?.status ?? null };
  });
export const adminSaveHiddenGem = createServerFn({ method: "POST" })
  .inputValidator((input: { accessToken: string; edition: HiddenGemEdition; existingSlug: string | null }) => tokenSchema.extend({ edition: hiddenGemEditionSchema, existingSlug: z.string().nullable() }).parse(input))
  .handler(async ({ data }) => {
    noStore();
    const { verifyAdminAccessToken } = await import("./admin-auth.server");
    const email = await verifyAdminAccessToken(data.accessToken);
    const { validateEditionCalendar } = await import("./hidden-gems.server");
    if (data.edition.status === "published") await validateEditionCalendar(data.edition);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const e = data.edition;
    if (data.existingSlug && data.existingSlug !== e.content.slug) throw new Error("Existing edition links cannot be renamed");
    const row = { slug: e.content.slug, parsha_key: e.content.parshaKey, reading_date: e.readingDate, status: e.status, source_verified: e.sourceVerified, question: e.question, content: e.content, updated_at: new Date().toISOString(), updated_by: email };
    const query = data.existingSlug ? supabaseAdmin.from("hidden_gem_editions").update(row).eq("slug",data.existingSlug) : supabaseAdmin.from("hidden_gem_editions").insert(row);
    const { data: saved, error } = await query.select("slug").single();
    if (error || !saved) throw new Error("Could not save. Check for an existing slug or edition for this reading date.");
    return { slug: saved.slug };
  });
