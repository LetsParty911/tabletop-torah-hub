import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";
import { sendOwnerFeedbackEmail } from "./visitor-feedback-email.server";

export async function drainAlerts(ticket: string) {
  if (!/^[a-f0-9]{64}$/.test(ticket)) return new Response(null,{status:403});
  const db = getSupabaseAdmin();
  const {data,error} = await db.rpc("claim_owner_alerts",{ticket});
  if (error || !data) return new Response(null,{status:503});
  let failed = 0;
  for (const {kind,message_id} of data) {
    if (kind !== "contact" && kind !== "feedback") continue;
    const status = await sendOwnerFeedbackEmail(message_id,kind);
    if (status !== "accepted") { failed++; continue; }
    const update = kind === "contact"
      ? db.from("contact_messages").update({owner_accepted_at:new Date().toISOString()})
      : db.from("visitor_feedback").update({alert_status:"accepted"});
    const saved = await update.eq("id",message_id).select("id").single();
    if (saved.error) failed++;
  }
  return new Response(null,{status:failed ? 503 : 204});
}
