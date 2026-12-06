import { useEffect, useState, useRef } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { X, MessageCircle } from "lucide-react";
import { getVisitorFeedbackConfig, recordVisitorFeedbackMetric } from "@/lib/visitor-feedback.functions";
import { canInvite, isWelcomePath, WELCOME_SEEN_KEY, WELCOME_SCROLL_PX, WELCOME_TRANSCRIPT } from "@/lib/visitor-feedback";

export function feedbackMetric(kind: "invitation_shown"|"form_opened"|"audio_played") {
  try { void recordVisitorFeedbackMetric({data:{id:crypto.randomUUID(),kind}}).catch(()=>{}); } catch { /* optional metric */ }
}
export function VisitorWelcome() {
  const path=useRouterState({select:s=>s.location.pathname});
  const [open,setOpen]=useState(false);
  const [audio,setAudio]=useState(false);
  const played=useRef(false);
  const [blocked,setBlocked]=useState(false);
  useEffect(()=>{
    setOpen(false);
    if(!isWelcomePath(path)) return;
    let cancelled=false, timer:number|undefined;
    const start=Date.now();
    let engaged=false;
    try { if(localStorage.getItem(WELCOME_SEEN_KEY)) return; } catch { return; }
    const onScroll=()=>{if(window.scrollY>=WELCOME_SCROLL_PX) engaged=true;};
    window.addEventListener("scroll",onScroll,{passive:true});
    void getVisitorFeedbackConfig().then(config=>{
      if(cancelled||!config.enabled||!config.inviteEnabled) return;
      setAudio(config.audioEnabled);
      timer=window.setInterval(()=>{
        const busy=Boolean(document.querySelector('[role="dialog"], [aria-modal="true"], [data-state="open"][role="menu"]')) || Boolean(document.activeElement?.matches("input,textarea,select,[contenteditable=true]"));
        let seen=true;
        try {seen=Boolean(localStorage.getItem(WELCOME_SEEN_KEY));} catch { /* fail closed */ }
        if(!canInvite({elapsed:Date.now()-start,engaged,seen,visible:document.visibilityState==="visible",busy})) return;
        try {localStorage.setItem(WELCOME_SEEN_KEY,"1");}catch{return;}
        clearInterval(timer);
        setOpen(true);
        feedbackMetric("invitation_shown");
      },1000);
    }).catch(()=>{});
    return()=>{cancelled=true;clearInterval(timer);window.removeEventListener("scroll",onScroll);};
  },[path]);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(e:KeyboardEvent)=>{if(e.key==="Escape")setOpen(false);};
    window.addEventListener("keydown",dismiss);
    return()=>window.removeEventListener("keydown",dismiss);
  },[open]);
  useEffect(()=>{
    if(!open)return;
    const check=()=>setBlocked(Boolean(document.querySelector('[role="dialog"], [aria-modal="true"], [data-state="open"][role="menu"]')) || Boolean(document.activeElement?.matches("input,textarea,select,[contenteditable=true]")));
    check();
    const t=window.setInterval(check,250);
    return()=>clearInterval(t);
  },[open]);
  if(!open||blocked||!isWelcomePath(path)) return null;
  return <aside aria-label="Welcome to our table" className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-3 z-30 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-accent bg-primary p-3 text-primary-foreground shadow-lg sm:bottom-5 sm:right-5 sm:p-4 print:hidden">
    <button type="button" aria-label="Dismiss welcome" className="absolute right-2 top-2 p-2 rounded-full focus-visible:ring-2 focus-visible:ring-accent" onClick={()=>setOpen(false)}><X size={18}/></button>
    <MessageCircle className="mb-2 text-accent" aria-hidden="true"/>
    <h2 className="font-serif text-xl font-bold pr-6">Welcome to Our Table</h2>
    <p className="mt-2 text-sm">Shalom Aleichem! New here? We'd love to hear how you found us, where you're from, or what you think.</p>
    <Link to="/contact" hash="visitor-feedback" onClick={()=>setOpen(false)} className="mt-3 inline-flex rounded-full bg-accent px-4 py-2 font-semibold text-primary">Say Hello</Link>
    {audio&&<details className="mt-3 text-sm"><summary className="cursor-pointer">A personal welcome from Daniel</summary><audio className="mt-2 w-full" controls preload="none" src="/audio/personal-welcome.mp3" onPlay={()=>{if(!played.current){played.current=true;feedbackMetric("audio_played");}}}/><p className="mt-2 max-h-24 overflow-auto">{WELCOME_TRANSCRIPT}</p></details>}
  </aside>;
}
