import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { X, MessageCircle } from "lucide-react";
import { getVisitorFeedbackConfig, recordVisitorFeedbackMetric } from "@/lib/visitor-feedback.functions";
import { canInvite, isWelcomePath, WELCOME_SEEN_KEY, WELCOME_SCROLL_PX, WELCOME_MAX_MS, type FeedbackMetric } from "@/lib/visitor-feedback";
import { isNewVisitor } from "@/lib/first-party-analytics";

// Only consume the existing first-session boolean. Never associate feedback
// or feature metrics with the site's visitor ID or analytics session.
export function feedbackMetric(kind: FeedbackMetric) {
  try { void recordVisitorFeedbackMetric({data:{id:crypto.randomUUID(),kind}}).catch(()=>{}); } catch { /* optional metric */ }
}
function competingUi(): boolean {
  return Boolean(document.querySelector('[role="dialog"], [aria-modal="true"], [data-state="open"][role="menu"], [aria-label="Weekly Torah reminder"], [role="alert"].fixed')) ||
    Boolean(document.activeElement?.matches("input,textarea,select,[contenteditable=true]"));
}
// The homepage content is capped at 64rem. At 1440px the 11rem invitation
// fits in the outer gutter without covering cards or controls. Other layouts
// retain the permanent Say Hello link rather than an obstructive overlay.
function hasWelcomeRoom(path: string): boolean {
  return path === "/" && window.innerWidth >= 1440;
}
function pdfAction(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const anchor = target.closest("a[href]");
  if (!anchor) return false;
  try {
    const url = new URL(anchor.getAttribute("href") ?? "", location.origin);
    return url.origin === location.origin && /^\/(view|pdf|download)(\/|$)/.test(url.pathname);
  } catch { return false; }
}
export function VisitorWelcome() {
  const path=useRouterState({select:s=>s.location.pathname});
  const [shownPath,setShownPath]=useState<string|null>(null);
  const open=shownPath===path;
  useEffect(()=>{
    setShownPath(null);
    if(!isWelcomePath(path)) return;
    let cancelled=false, timer:number|undefined;
    const start=Date.now();
    let engaged=false;
    try { if(localStorage.getItem(WELCOME_SEEN_KEY)||!isNewVisitor()) return; } catch { return; }
    const onScroll=()=>{if(window.scrollY>=WELCOME_SCROLL_PX) engaged=true;};
    const onPdf=(event:MouseEvent)=>{
      if(!pdfAction(event.target))return;
      cancelled=true;clearInterval(timer);setShownPath(null);
      // PDF access takes priority over the welcome, including a new tab.
      try{localStorage.setItem(WELCOME_SEEN_KEY,"1");}catch{/* storage unavailable */}
    };
    window.addEventListener("scroll",onScroll,{passive:true});
    document.addEventListener("click",onPdf,true);
    void getVisitorFeedbackConfig().then(config=>{
      if(cancelled||!config.enabled||!config.inviteEnabled) return;
      timer=window.setInterval(()=>{
        const elapsed=Date.now()-start;
        if(cancelled||elapsed>WELCOME_MAX_MS){clearInterval(timer);return;}
        let seen=true;
        try {seen=Boolean(localStorage.getItem(WELCOME_SEEN_KEY))||!isNewVisitor();} catch { /* fail closed */ }
        if(seen){clearInterval(timer);return;}
        if(!hasWelcomeRoom(path)||!canInvite({elapsed,engaged,seen,visible:document.visibilityState==="visible",busy:competingUi()})) return;
        try {localStorage.setItem(WELCOME_SEEN_KEY,"1");}catch{return;}
        clearInterval(timer);
        setShownPath(path);
        feedbackMetric("invitation_shown");
      },1000);
    }).catch(()=>{});
    return()=>{cancelled=true;clearInterval(timer);window.removeEventListener("scroll",onScroll);document.removeEventListener("click",onPdf,true);};
  },[path]);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(e:KeyboardEvent)=>{if(e.key==="Escape")setShownPath(null);};
    const check=()=>{if(!hasWelcomeRoom(path)||competingUi()||document.visibilityState!=="visible")setShownPath(null);};
    window.addEventListener("keydown",dismiss);
    window.addEventListener("resize",check);
    document.addEventListener("visibilitychange",check);
    const observer=new MutationObserver(check);
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["aria-modal","data-state","role"]});
    document.addEventListener("focusin",check);
    check();
    return()=>{window.removeEventListener("keydown",dismiss);window.removeEventListener("resize",check);document.removeEventListener("visibilitychange",check);document.removeEventListener("focusin",check);observer.disconnect();};
  },[open,path]);
  if(!open||!isWelcomePath(path)) return null;
  return <aside aria-label="Welcome to our table" className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-30 hidden w-44 rounded-xl border border-accent bg-primary p-2.5 text-primary-foreground shadow-lg min-[1440px]:block print:hidden">
    <div className="flex items-start gap-1">
      <MessageCircle className="h-5 w-5 shrink-0 text-accent" aria-hidden="true"/>
      <div className="min-w-0 flex-1">
        <h2 className="font-serif text-sm font-bold leading-snug">Welcome to our table.</h2>
        <p className="mt-1 text-xs leading-snug">We'd love to hear from you.</p>
      </div>
      <button type="button" aria-label="Dismiss welcome" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-accent" onClick={()=>setShownPath(null)}><X size={18}/></button>
    </div>
    <Link to="/contact" hash="visitor-feedback" onClick={()=>setShownPath(null)} className="mt-1 inline-flex min-h-11 items-center rounded-full bg-accent px-4 py-2 text-sm font-semibold text-primary">Say Hello</Link>
  </aside>;
}
