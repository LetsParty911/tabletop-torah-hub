import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true,args:['--hide-scrollbars']})
const page=await browser.newPage({reducedMotion:'reduce',serviceWorkers:'block'})
await page.route('**/*',route=>{
 const u=new URL(route.request().url())
 return ['127.0.0.1','localhost'].includes(u.hostname)?route.continue():route.abort()
})
page.setDefaultTimeout(16000)
page.on('pageerror',e=>console.log('Browser failure',e.name,e.message.replace(/https?:\/\/\S+/g,'[url]').slice(0,130)))
page.on('response',r=>{if(r.status()>=400&&r.url().startsWith('http://127.0.0.1:5189/')) console.log("HTTP status",r.status(),new URL(r.url()).pathname.slice(0,90))})
page.on('console',m=>{if(m.type()==='error' && !/key|token|secret|auth|password|supabase/i.test(m.text())) console.log("UI error",m.text().replace(/https?:\/\/\S+/g,'[url]').slice(0,135))})
const failures=[]
const results=[]
try{
 const visit=async path=>{
 const res=await page.goto('http://127.0.0.1:5189'+path,{waitUntil:'domcontentloaded',timeout:90000})
 await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--site-header-height').length>0,null,{timeout:45000}).catch(()=>console.log('Missing hydration'))
 await page.waitForTimeout(800)
 const body=await page.locator('body').innerText()
 console.log('page',path,res.status(),body.slice(0,450).replace(/\s+/g,' '))
 assert.equal(res.status(),200)
 assert(!body.includes('Closed for Maintenance'))
 for(const width of [390,1440]){
 await page.setViewportSize({width,height:width===390?844:900})
 await page.waitForTimeout(200)
 await page.screenshot({path:'qa289/'+(path.slice(1)||'home')+'-'+width+'.png'})
 }
 return body
 }
 const setup=await browser.newPage({viewport:{width:320,height:414}})
 await setup.setContent('<body style="margin:10px;border:4px solid #ae8132;color:#11274b;text-align:center;height:380px"><h1>Sample edition</h1><p>Layout test</p></body>')
 const png=await setup.screenshot()
 await setup.close()
 const {createClient}=await import('@supabase/supabase-js')
 const local=process.env.EXT_SUPABASE_URL
 assert(['localhost','127.0.0.1'].includes(new URL(local).hostname))
 const db=createClient(local,process.env.EXT_SUPABASE_SERVICE_ROLE_KEY)
 const records=await db.from('pdfs').select('id');assert.equal(records.data?.length,11)
 const bucket=await db.storage.createBucket('pdf-thumbs',{public:true})
 assert.equal(bucket.error?.message,undefined)
 for(const record of records.data){
 const upload=await db.storage.from('pdf-thumbs').upload(record.id+'.png',png,{contentType:'image/png'})
 assert.equal(upload.error?.message,undefined)
 }
 const home=await visit('/')
 const weekly=page.locator('#weekly-publication-list')
 await weekly.waitFor()
 assert.equal(await weekly.locator('h4').count(),10)
 assert(home.includes('Vayigash') && home.includes('Mikeitz') && home.includes('10 selections available'))
 assert.equal(await page.locator('#our-originals').count(),1)
 assert.equal(await page.locator('#our-originals h2').count(),0)
 const widths=[320,360,375,390,412,430,768,1024,1366,1440]
 async function measure(path){
 for (const width of widths){
 await page.setViewportSize({width,height:width>700?900:844})
 await page.evaluate(()=>window.scrollTo(0,0))
 await page.waitForTimeout(140)
 const row=await page.evaluate(()=>{
 const root=document.documentElement
 const h=document.querySelector('header:has(nav[aria-label="Primary"])')
 const box=e=>e.getBoundingClientRect()
 const rest=box(document.querySelector('main h1')).top-box(h).bottom
 const anchors=[...document.querySelectorAll('main h1,#filters,#this-weeks-collection,#weekly-original-publications,#weekly-additional-publications,#homepage-weekly-reminders,main h4 a,main h2 button,main article h3,main a[href*="/view/"]')].filter(t=>t.offsetWidth>0)
 const gaps=anchors.map(t=>{t.scrollIntoView({block:'start',behavior:'instant'});return box(t).top-box(h).bottom})
 return [innerWidth,root.scrollWidth-root.clientWidth,rest,anchors.length,Math.min(...gaps)]
 })
 console.log('LAYOUT',path,JSON.stringify(row));results.push(row)
 }}
 await measure('home')
 for(const width of [390,1440]){
 await page.setViewportSize({width,height:844})
 const card=weekly.locator('h4').first()
 await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
 await page.waitForTimeout(700)
 const sizes=await weekly.locator('img').evaluateAll(els=>els.filter(i=>i.naturalWidth>0).map(i=>[i.clientWidth,i.clientHeight,getComputedStyle(i).objectFit]))
 console.log('COVERS',width,sizes.length,JSON.stringify(sizes.slice(0,2)))
 if(!sizes.some(([w,h,fit])=>w>=100 && h>=130 && fit==='contain')) failures.push('covers '+width)
 await page.screenshot({path:'qa289/cards-'+width+'.png'})
 }
 const quick=page.getByRole('group',{name:'Quick filters'})
 for (const width of [390,1440]) for (const name of ['Children','Families','Deeper Learning','All']){
 await page.setViewportSize({width,height:844})
 const b=quick.getByRole('button',{name,exact:true})
 const count=Number((await b.innerText()).match(/\((\d+)\)/)[1])
 await b.click()
 await page.waitForFunction(n=>document.querySelectorAll('#weekly-publication-list h4').length===n,count,{timeout:2000}).catch(()=>failures.push(name))
 console.log('FILTER',width,name,count,await weekly.locator('h4').count())
 
 }
 const archive=await visit('/archive')
 if(!archive.toLowerCase().includes('11 pdfs across all weeks')) failures.push('archive count')
 if(await page.getByText('Yamim Noraim',{exact:true}).count()) failures.push('empty holiday filters')
 await measure('archive')
 const brief=await visit('/brief-insights')
 if(!brief.includes('Brief Insights for Parshas Vayigash will appear here when published.')) failures.push('brief label')
 await measure('brief')
 console.log("FAILURES",failures);assert.equal(failures.length,0);assert(results.every(([w,o,r,n,g])=>o===0&&r>=0&&n>0&&g>=0))
 console.log('PASS',results.length)
}finally{await browser.close()}
