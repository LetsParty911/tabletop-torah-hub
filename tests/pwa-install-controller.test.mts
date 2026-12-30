import test from "node:test";
import assert from "node:assert/strict";
import { createInstallController, installSteps, sanitizeInstallMetadata, type InstallMetadata } from "../src/lib/pwa-install-controller.ts";
const fixture = () => { const events: InstallMetadata[] = []; const c = createInstallController(m => events.push(m)); c.activate(false); return {c,events}; };
const actions = (events: InstallMetadata[]) => events.map(e=>e.action);
const choice = (outcome:"accepted"|"dismissed") => ({prompt: async()=>{},userChoice:Promise.resolve({outcome})});
test("SSR hidden and inert",async()=>{const e:InstallMetadata[]=[];const c=createInstallController(m=>e.push(m));assert.equal(c.serverSnapshot().hidden,true);await c.click("header");assert.equal(e.length,0);});
test("manual header opens with explicit event and toggles closed without counting twice",async()=>{const {c,events}=fixture();await c.click("header");assert.equal(c.snapshot().help,"header");assert.deepEqual(actions(events),["button_click","instructions_shown"]);await c.click("header");assert.equal(c.snapshot().help,null);assert.equal(events.length,2);});
test("manual signup routes to correct placement and one active help",async()=>{const {c,events}=fixture();await c.click("header");await c.click("signup");assert.equal(c.snapshot().help,"signup");assert.equal(events.at(-1)?.placement,"signup");c.close();assert.equal(c.snapshot().help,null);});
test("native accept distinct from confirmed install",async()=>{const {c,events}=fixture();c.receivePrompt(choice("accepted"));await c.click("header");assert.equal(c.snapshot().hidden,true);assert.deepEqual(actions(events),["button_click","prompt_shown","prompt_accepted"]);c.installed();c.installed();assert.deepEqual(actions(events),["button_click","prompt_shown","prompt_accepted","installed"]);assert.equal(events.at(-1)?.placement,undefined);});
test("dismiss remains visible and shows fallback",async()=>{const {c,events}=fixture();c.receivePrompt(choice("dismissed"));await c.click("signup");assert.equal(c.snapshot().hidden,false);assert.equal(c.snapshot().help,"signup");assert.equal(c.snapshot().hasPrompt,false);assert.deepEqual(actions(events),["button_click","prompt_shown","prompt_dismissed","instructions_shown"]);});
test("expired prompt error recovery clears consumed prompt",async()=>{const {c,events}=fixture();c.receivePrompt({prompt:async()=>{throw Error("private")},userChoice:Promise.resolve({outcome:"accepted"})});await c.click("header");assert.equal(c.snapshot().hasPrompt,false);assert.equal(c.snapshot().help,"header");assert.deepEqual(actions(events),["button_click","prompt_error","instructions_shown"]);assert.ok(!JSON.stringify(events).includes("private"));});
test("simultaneous header and footer clicks cannot invoke same native prompt twice",async()=>{const {c,events}=fixture();let count=0;let done!:()=>void;const gate=new Promise<void>(r=>done=r);c.receivePrompt({prompt:()=>{count++;return gate},userChoice:Promise.resolve({outcome:"accepted"})});const p=c.click("header");assert.equal(count,1);await c.click("signup");assert.equal(count,1);assert.equal(c.snapshot().busy,true);done();await p;assert.equal(events.filter(e=>e.action==="button_click").length,1);});
test("standalone hides without install count; remount does not duplicate app-open event",async()=>{const events:InstallMetadata[]=[];const c=createInstallController(m=>events.push(m));c.activate(true);await c.click("header");c.deactivate();c.activate(true);assert.equal(c.snapshot().hidden,true);assert.deepEqual(actions(events),["opened_from_app"]);});
test("display mode change is not confirmation",()=>{const {c,events}=fixture();c.displayMode(true);assert.equal(c.snapshot().hidden,true);assert.equal(events.length,0);c.displayMode(false);assert.equal(c.snapshot().hidden,false);});
test("appinstalled without deferred prompt counts once with unknown placement",()=>{const {c,events}=fixture();c.installed();c.installed();assert.deepEqual(actions(events),["installed"]);assert.equal(events[0].placement,undefined);});
test("appinstalled while prompt resolves preserves confirmed state",async()=>{const {c,events}=fixture();let resolve!:(v:{outcome:"dismissed"})=>void;c.receivePrompt({prompt:async()=>{},userChoice:new Promise(r=>resolve=r)});const p=c.click("header");c.installed();resolve({outcome:"dismissed"});await p;assert.equal(c.snapshot().hidden,true);assert.equal(c.snapshot().help,null);assert.equal(events.filter(e=>e.action==="installed").length,1);});
test("deactivate ignores stale native prompt resolution",async()=>{const {c,events}=fixture();let done!:()=>void;c.receivePrompt({prompt:()=>new Promise(r=>done=r),userChoice:Promise.resolve({outcome:"accepted"})});const p=c.click("header");c.deactivate();c.activate(false);done();await p;assert.equal(c.snapshot().hidden,false);assert.deepEqual(actions(events),["button_click"]);});
test("analytics exceptions must not stop manual or native flow",async()=>{const c=createInstallController(()=>{throw Error("blocked")});c.activate(false);await c.click("header");assert.equal(c.snapshot().help,"header");c.receivePrompt(choice("accepted"));await c.click("header");assert.equal(c.snapshot().hidden,true);});
test("subscriber responds and unsubscribe works",async()=>{const {c}=fixture();let updates=0;const stop=c.subscribe(()=>updates++);await c.click("header");assert.ok(updates>0);stop();let before=updates;c.close();assert.equal(updates,before);});
test("instructions iOS, iPad desktop UA, Android, computer",()=>{assert.match(installSteps("iPhone",1),/Safari/);assert.match(installSteps("Macintosh",2),/Safari/);assert.match(installSteps("Android",3),/Chrome/);assert.match(installSteps("Windows",0),/bookmark/);});
test("metadata accepts existing actions, drops unbounded fields and invalid enums",()=>{assert.deepEqual(sanitizeInstallMetadata({action:"installed",placement:"illegal",variant:"fake",email:"x"}),{action:"installed"});assert.deepEqual(sanitizeInstallMetadata({action:"button_click",placement:"header",variant:"navy_a",raw:"x"}),{action:"button_click",placement:"header",variant:"navy_a"});assert.equal(sanitizeInstallMetadata({action:"pdf_open"}),null);});
test("confirmed state survives provider reactivation",()=>{const {c,events}=fixture();c.installed();c.deactivate();c.activate(false);assert.equal(c.snapshot().hidden,true);assert.deepEqual(actions(events),["installed"]);});

test("new white/navy variant is distinct; historical navy remains recognized", async()=>{
 const {c,events}=fixture(); await c.click("header");
 assert.equal(events[0].variant,"white_navy_a");
 assert.deepEqual(sanitizeInstallMetadata({action:"button_click",variant:"white_navy_a"}),{action:"button_click",variant:"white_navy_a"});
 assert.deepEqual(sanitizeInstallMetadata({action:"button_click",variant:"navy_a"}),{action:"button_click",variant:"navy_a"});
});
test("one native event shared by placements after dismissal; second placement uses instructions", async()=>{
 const {c,events}=fixture(); let prompts=0;
 c.receivePrompt({prompt:async()=>{prompts++},userChoice:Promise.resolve({outcome:"dismissed"})});
 await c.click("header"); await c.click("signup");
 assert.equal(prompts,1); assert.equal(c.snapshot().help,"signup");
 assert.equal(events.filter(e=>e.action==="prompt_shown").length,1);
});
