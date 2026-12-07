import {useEffect,useState} from "react";
import {adminVisitorFeedback,adminSaveVisitorFeedbackSettings,adminUpdateVisitorFeedback,adminTestVisitorFeedbackEmail} from "@/lib/visitor-feedback.functions";
import {SOURCE_LABELS,STATUSES,type FeedbackRow,type FeedbackSettings,type FeedbackSummary} from "@/lib/visitor-feedback";
type Data={emailProvider:"sender"|"resend"|null;emailConfigured:boolean;installed:boolean;settings:FeedbackSettings;summary:FeedbackSummary;rows:FeedbackRow[]};
export function VisitorFeedbackPanel({accessToken}:{accessToken:string}){
 const [data,setData]=useState<Data|null>(null);
 const [page,setPage]=useState(0);
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const [testStatus,setTestStatus]=useState("");
 const [version,setVersion]=useState(0);
 useEffect(()=>{let active=true;setError("");setData(null);void adminVisitorFeedback({data:{accessToken,page}}).then(r=>{if(active)setData(r);}).catch(()=>{if(active)setError("Unable to load visitor feedback.");});return()=>{active=false;};},[accessToken,page,version]);
 const change=async(status:typeof STATUSES[number]|"delete",id:string)=>{
 if(status==="delete"&&!confirm("Delete this feedback permanently?"))return;
 setBusy(true);setError("");
 try{await adminUpdateVisitorFeedback({data:{accessToken,id,status}});setVersion(v=>v+1);}catch{setError("Could not update feedback.");}finally{setBusy(false);}
 };
 return <section className="parchment-frame"><div className="parchment-panel">
 <h2 className="font-serif text-2xl font-semibold text-primary">Visitor Feedback — Welcome to Our Table</h2>
 {error&&<p role="alert" className="text-destructive">{error}</p>}
 {data&&<div className="mt-4 rounded border border-accent/40 p-3 space-y-2">
 <h3 className="font-semibold text-primary">Owner email notifications</h3>
 <p className="text-sm">Recipient: hello@torahforthetable.com</p>
 <p className="text-sm">{data.emailConfigured?(data.emailProvider==="sender"?"Sender.net":"Resend")+" credentials present; delivery not yet verified.":"Email provider not configured. Configure the existing Sender.net API token on the server, or configure Resend and a verified sender address."}</p>
 <button type="button" disabled={busy||!data.emailConfigured||!data.installed} className="rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50" onClick={async()=>{setBusy(true);setTestStatus("");try{const r=await adminTestVisitorFeedbackEmail({data:{accessToken,id:crypto.randomUUID()}});setTestStatus(r.status==="accepted"?"Provider accepted the test. Check your inbox and spam folder; acceptance is not proof of delivery.":r.status==="not_configured"?"Email provider is not configured.":r.status==="not_installed"?"Install the feedback database before testing.":r.status==="rate_limited"?"Too many tests. Please try again later.":"Test failed. Check the provider dashboard.");}catch{setTestStatus("Could not run the email test.");}finally{setBusy(false);}}}>Send test email</button>
 {testStatus&&<p role="status" className="text-sm">{testStatus}</p>}
 </div>}
 {!data?<p>{error?"Feedback unavailable.":"Loading feedback…"}</p>:!data.installed?<p>Feedback database not installed or unavailable. The public feature remains off.</p>:<>
 <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
 {([["Invitations",data.summary.events.invitation_shown??0],["Form opens",data.summary.events.form_opened??0],["Audio plays",data.summary.events.audio_played??0],["Messages",data.summary.total],["New",data.summary.new]] as const).map(([label,n])=><div className="rounded border p-2" key={label}>{label}: <strong>{n}</strong></div>)}
 </div>
 <p className="mt-2 text-xs text-muted-foreground">Lifetime event counts, not unique people. Deleted messages are excluded from message counts.</p>
 <h3 className="mt-4 font-semibold">How visitors found us</h3>
 {Object.entries(data.summary.sources).map(([source,count])=><p key={source} className="text-sm">{SOURCE_LABELS[source as keyof typeof SOURCE_LABELS]??source}: {count}</p>)}
 <form className="mt-4 space-y-2" onSubmit={async e=>{e.preventDefault();setBusy(true);setError("");try{await adminSaveVisitorFeedbackSettings({data:{accessToken,settings:data.settings}});setVersion(v=>v+1);}catch{setError("Could not save settings.");}finally{setBusy(false);}}}>
 {([["enabled","Enable feedback"],["invite_enabled","Show welcome invitation"],["email_alerts","Email owner on new feedback"],["audio_enabled","Enable recorded welcome (only after audio uploaded)"]] as const).map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={data.settings[key]} disabled={busy||(key==="email_alerts"&&!data.emailConfigured&&!data.settings.email_alerts)} onChange={e=>setData({...data,settings:{...data.settings,[key]:e.target.checked}})}/>{label}</label>)}
 <button disabled={busy} className="rounded bg-primary px-3 py-2 text-primary-foreground" type="submit">Save feedback settings</button>
 </form>
 <ul className="mt-5 space-y-3">{data.rows.map(r=><li className="rounded border p-3 break-words" key={r.id}>
 <p className="font-semibold">{r.name||"Anonymous"}{r.location?" — "+r.location:""}</p>
 <p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()} · {r.status} · Alert: {r.alert_status}</p>
 {r.source&&<p className="text-sm">{SOURCE_LABELS[r.source]}</p>}
 {r.email&&<a className="text-sm underline" href={"mailto:"+r.email}>{r.email}</a>}
 <p className="my-2 whitespace-pre-wrap text-sm">{r.message}</p>
 <div className="flex flex-wrap gap-3 text-sm">{STATUSES.filter(s=>s!==r.status).map(s=><button key={s} disabled={busy} type="button" className="underline" onClick={()=>void change(s,r.id)}>Mark {s}</button>)}<button disabled={busy} type="button" className="text-destructive underline" onClick={()=>void change("delete",r.id)}>Delete</button></div>
 </li>)}</ul>
 <div className="mt-3 flex gap-3"><button type="button" disabled={page===0||busy} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1}</span><button type="button" disabled={data.rows.length<50||busy} onClick={()=>setPage(p=>p+1)}>Next</button><button type="button" disabled={busy} onClick={()=>setVersion(v=>v+1)}>Refresh</button></div>
 </>}
 </div></section>;
}
