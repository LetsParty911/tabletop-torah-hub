import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { DEFAULT_FEEDBACK_SETTINGS, EMPTY_FEEDBACK_SUMMARY, METRICS, STATUSES, feedbackSchema, type FeedbackSettings, type FeedbackRow, type FeedbackSummary } from "./visitor-feedback";

async function db() {
  const { getSupabaseAdmin } = await import("@/integrations/supabase/ext.server");
  return getSupabaseAdmin();
}
async function readSettings(): Promise<FeedbackSettings | null> {
  const admin=await db();
  const { data,error }=await admin.from("visitor_feedback_settings").select("enabled,invite_enabled,email_alerts,audio_enabled").eq("id",1).maybeSingle();
  if (error || !data) return null;
  return { enabled:data.enabled===true, invite_enabled:data.invite_enabled===true, email_alerts:data.email_alerts===true, audio_enabled:data.audio_enabled===true };
}
async function requireAdmin(token:string) {
  const { verifyAdminAccessToken }=await import("./admin-auth.server");
  await verifyAdminAccessToken(token);
}
async function allow(scope:string, tracking=false) {
  const {checkRateLimit}=await import("./rate-limit.server");
  if (!(await checkRateLimit(getRequest(),scope,tracking?"TRACKING_RATE_LIMITER":"PUBLIC_FORM_RATE_LIMITER"))) return false;
  // Durable cross-instance quota: missing database/RPC or an error fails closed.
  // Never rely solely on Cloudflare bindings when deployed on Vercel.
  try {
    const admin=await db();
    const {data,error}=await admin.rpc("take_visitor_feedback_quota",{p_scope:scope});
    return !error&&data===true;
  } catch {return false;}
}
export const getVisitorFeedbackConfig=createServerFn({method:"GET"}).handler(async()=>{
  try {const s=await readSettings();return {enabled:s?.enabled===true,inviteEnabled:s?.invite_enabled===true,audioEnabled:s?.audio_enabled===true};}
  catch {return {enabled:false,inviteEnabled:false,audioEnabled:false};}
});
export const submitVisitorFeedback=createServerFn({method:"POST"})
  .inputValidator((input:unknown)=>feedbackSchema.parse(input))
  .handler(async({data})=>{
    try {
      if (data.website) return {ok:false,error:"Could not submit your message."};
      const s=await readSettings();
      if (!s?.enabled) return {ok:false,error:"Feedback is currently unavailable."};
      if (!(await allow("visitor-feedback"))) return {ok:false,error:"Feedback is temporarily unavailable. Please try again later."};
      const admin=await db();
      const {error}=await admin.from("visitor_feedback").insert({id:data.id,location:data.location||null,source:data.source||null,message:data.message||null,name:data.name||null,email:data.email?data.email.toLowerCase():null,alert_status:s.email_alerts?"pending":"disabled"});
      if(error?.code==="23505") return {ok:true,error:null};
      if(error) return {ok:false,error:"Could not send your message. Please try again."};
      if(s.email_alerts) {
        const {sendOwnerFeedbackEmail}=await import("./visitor-feedback-email.server");
        const result=await sendOwnerFeedbackEmail(data.id,"feedback");
        // A provider or status-update failure cannot invalidate saved feedback.
        try {await admin.from("visitor_feedback").update({alert_status:result}).eq("id",data.id);} catch {/* saved */}
      }
      return {ok:true,error:null};
    } catch {return {ok:false,error:"Could not send your message. Please try again."};}
  });
export const recordVisitorFeedbackMetric=createServerFn({method:"POST"})
  .inputValidator((i:unknown)=>z.object({id:z.string().uuid(),kind:z.enum(METRICS)}).parse(i))
  .handler(async({data})=>{
    try {
      const s=await readSettings();
      if (!s?.enabled) return {ok:false};
      if (!(await allow("visitor-feedback-metric",true))) return {ok:false};
      const admin=await db();
      const {error}=await admin.from("visitor_feedback_events").insert(data);
      return {ok:!error||error.code==="23505"};
    }catch{return {ok:false};}
  });
const tokenOnly=z.object({accessToken:z.string().min(10)});
export const adminTestVisitorFeedbackEmail=createServerFn({method:"POST"})
  .inputValidator((i:unknown)=>tokenOnly.extend({id:z.string().uuid()}).parse(i))
  .handler(async({data})=>{
    await requireAdmin(data.accessToken);
    if (!(await readSettings())) return {status:"not_installed" as const};
    if (!(await allow("visitor-feedback-email-test"))) return {status:"rate_limited" as const};
    const {sendOwnerFeedbackEmail}=await import("./visitor-feedback-email.server");
    return {status:await sendOwnerFeedbackEmail(data.id,"test")};
  });
export const adminVisitorFeedback=createServerFn({method:"POST"})
  .inputValidator((i:unknown)=>tokenOnly.extend({page:z.number().int().min(0).max(10000).default(0)}).parse(i))
  .handler(async({data})=>{
    await requireAdmin(data.accessToken);
    const {ownerEmailProvider}=await import("./visitor-feedback-email.server");
    const emailProvider=ownerEmailProvider();
    const emailConfigured=emailProvider!==null;
    const s=await readSettings();
    if(!s) return {emailProvider,emailConfigured,installed:false,settings:DEFAULT_FEEDBACK_SETTINGS,summary:EMPTY_FEEDBACK_SUMMARY,rows:[] as FeedbackRow[]};
    const admin=await db();
    const [summary,rows]=await Promise.all([
      admin.rpc("visitor_feedback_summary"),
      admin.from("visitor_feedback").select("id,created_at,location,source,message,name,email,status,alert_status").order("created_at",{ascending:false}).order("id",{ascending:false}).range(data.page*50,data.page*50+49),
    ]);
    if(summary.error||rows.error) throw new Error("Could not load visitor feedback.");
    return {emailProvider,emailConfigured,installed:true,settings:s,summary:summary.data as FeedbackSummary,rows:(rows.data??[]) as FeedbackRow[]};
  });
export const adminSaveVisitorFeedbackSettings=createServerFn({method:"POST"})
  .inputValidator((i:unknown)=>tokenOnly.extend({settings:z.object({enabled:z.boolean(),invite_enabled:z.boolean(),email_alerts:z.boolean(),audio_enabled:z.boolean()})}).parse(i))
  .handler(async({data})=>{
    await requireAdmin(data.accessToken);
    const admin=await db();
    const {ownerEmailConfigured}=await import("./visitor-feedback-email.server");
    if(data.settings.email_alerts&&!ownerEmailConfigured()) throw new Error("Email provider is not configured.");
    const {data:row,error}=await admin.from("visitor_feedback_settings").update(data.settings).eq("id",1).select("id").maybeSingle();
    if(error||!row) throw new Error("Could not save feedback settings.");
    return {ok:true};
  });
export const adminUpdateVisitorFeedback=createServerFn({method:"POST"})
  .inputValidator((i:unknown)=>tokenOnly.extend({id:z.string().uuid(),status:z.enum(STATUSES).or(z.literal("delete"))}).parse(i))
  .handler(async({data})=>{
    await requireAdmin(data.accessToken);
    const admin=await db();
    const q=admin.from("visitor_feedback");
    const {error}=await (data.status==="delete"?q.delete():q.update({status:data.status})).eq("id",data.id);
    if(error) throw new Error("Could not update feedback.");
    return {ok:true};
  });
