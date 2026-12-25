import {useEffect,useRef,useState} from "react";
import {useRouterState} from "@tanstack/react-router";
import {getVisitorFeedbackConfig,submitVisitorFeedback} from "@/lib/visitor-feedback.functions";
import {feedbackSchema,SOURCES,SOURCE_LABELS,isFeedbackHash,WELCOME_TRANSCRIPT} from "@/lib/visitor-feedback";
import {feedbackMetric} from "./VisitorWelcome";
export function VisitorFeedbackForm(){
 const hash=useRouterState({select:s=>s.location.hash});
 const [enabled,setEnabled]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const [audioEnabled,setAudioEnabled]=useState(false);
 const [audioFailed,setAudioFailed]=useState(false);
 const played=useRef(false);
 const counted=useRef(false);
 const [open,setOpen]=useState(false);
 const [busy,setBusy]=useState(false);
 const [sent,setSent]=useState(false);
 const [error,setError]=useState("");
 const id=useRef<string|null>(null);
 useEffect(()=>{let active=true;void getVisitorFeedbackConfig().then(c=>{if(active){setEnabled(c.enabled);setAudioEnabled(c.audioEnabled);setLoaded(true);}}).catch(()=>{if(active)setLoaded(true);});return()=>{active=false;};},[]);
 useEffect(()=>{if(loaded&&enabled&&isFeedbackHash(hash))setOpen(true);},[loaded,enabled,hash]);
 useEffect(()=>{if(enabled&&open&&!counted.current){counted.current=true;feedbackMetric("form_opened");}},[enabled,open]);
 useEffect(()=>{if(loaded&&isFeedbackHash(hash))document.getElementById(enabled?"visitor-feedback":"contact-form")?.scrollIntoView({block:"start"});},[loaded,enabled,hash,open]);
 const field="w-full rounded-md border border-accent/40 bg-background px-3 py-2 text-base";
 if(!enabled)return null;
 return <section className="parchment-frame scroll-mt-24">
 <div className="parchment-panel">
 <h2 className="font-serif text-2xl font-semibold text-primary">Welcome to Our Table</h2>
 <p className="mt-2 text-sm text-muted-foreground">We'd love to hear from you. Tell us how you discovered Torah For The Table or share a suggestion.</p>
 {audioEnabled&&<details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">A personal welcome from Daniel</summary>{!audioFailed&&<audio className="mt-2 w-full" controls preload="none" src="/audio/personal-welcome.mp3" onError={()=>setAudioFailed(true)} onPlay={()=>{if(!played.current){played.current=true;feedbackMetric("audio_played");}}}/>}<p className="mt-2">{WELCOME_TRANSCRIPT}</p></details>}
 {!open&&!sent&&<button type="button" className="mt-3 rounded-full bg-primary px-5 py-2 text-primary-foreground" onClick={()=>setOpen(true)}>Say Hello</button>}
 {sent?<p role="status" className="mt-4 text-primary">Thank you for taking a moment to write to us. We appreciate hearing from you!</p>:open&&<form className="mt-4 space-y-4" aria-label="Visitor feedback" onSubmit={async e=>{
 e.preventDefault();if(busy)return;
 const form=new FormData(e.currentTarget);
 id.current??=crypto.randomUUID();
 const parsed=feedbackSchema.safeParse({id:id.current,location:form.get("location"),source:form.get("source"),message:form.get("message"),name:form.get("name"),email:form.get("email"),website:form.get("website")});
 if(!parsed.success){setError(parsed.error.issues[0]?.message||"Please check your answers.");return;}
 setBusy(true);setError("");
 try{const r=await submitVisitorFeedback({data:parsed.data});if(r.ok)setSent(true);else setError(r.error||"Could not send your message.");}catch{setError("Could not send your message. Please try again.");}finally{setBusy(false);}
 }}>
 <p className="text-sm">All questions are optional; share at least one answer. No subscription or account required. If you are a child, please ask a parent or guardian to send feedback for you.</p>
 <label className="block text-sm">Where are you visiting from?<input className={field} name="location" maxLength={160} placeholder="City, state or country"/></label>
 <label className="block text-sm">How did you discover us?<select className={field} name="source" defaultValue=""><option value="">Choose an answer (optional)</option>{SOURCES.map(s=><option value={s} key={s}>{SOURCE_LABELS[s]}</option>)}</select></label>
 <label className="block text-sm">Anything you'd like to share?<textarea className={field} name="message" rows={4} maxLength={2000}/></label>
 <label className="block text-sm">Name (optional)<input className={field} name="name" maxLength={120} autoComplete="name"/></label>
 <label className="block text-sm">Email (optional, if you'd like a response)<input className={field} name="email" type="email" maxLength={254} autoComplete="email"/></label>
 <div hidden aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off"/></label></div>
 <p className="text-xs text-muted-foreground">Your answers are private and used to improve Torah For The Table. Please do not include sensitive information, your street address or a child’s personal details. See our <a className="underline" href="/privacy" target="_blank" rel="noopener noreferrer">privacy policy</a>.</p>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 <button disabled={busy} className="rounded-full bg-primary px-5 py-2 text-primary-foreground disabled:opacity-50" type="submit">{busy?"Sending…":"Send My Message"}</button>
 </form>}
 </div></section>;
}
