import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
const { chromium } = await import(pathToFileURL(process.env.FIXTURE_PLAYWRIGHT_MODULE).href);
const root=path.resolve("isolated-preview-dist");
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://127.0.0.1");
    let file=url.pathname;
    const match=file.match(/^\/view\/([a-f0-9-]+)\/(pdf|download)$/);
    if(match)file="/test-pdfs/"+match[1]+".pdf";
    else if(file==="/"||/^\/view\/[^/]+$/.test(file)||file==="/brief-insights")file="/index.html";
    const location=path.resolve(root,"."+decodeURIComponent(file));
    if(!location.startsWith(root+path.sep))throw new Error("bad path");
    const suffix=path.extname(location);
    const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".pdf":"application/pdf",".svg":"image/svg+xml",".txt":"text/plain"}[suffix]||"application/octet-stream";
    const bytes=await readFile(location);
    res.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store","X-Robots-Tag":"noindex","Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; font-src 'self' data:; object-src 'none'; frame-src 'self' blob:; form-action 'none'; base-uri 'none'"});
    res.end(bytes);
  }catch{res.writeHead(404);res.end("Not found");}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true});
await mkdir("isolated-preview-evidence",{recursive:true});
try {
  for(const [kind,viewport] of [["desktop",{width:1280,height:900}],["mobile",{width:390,height:844}]]) {
    const context=await browser.newContext({viewport,acceptDownloads:true});
    const external=[], errors=[];
    await context.route("**/*",route=>{
      if(route.request().url().startsWith(origin+"/"))return route.continue();
      external.push(route.request().url());return route.abort();
    });
    const page=await context.newPage();
    page.on("pageerror",e=>errors.push(String(e)));
    await page.goto(origin+"/?scenario=pending");
    await page.getByRole("heading",{level:1,name:/Vayigash.*Weekly Divrei Torah/}).waitFor();
    await page.getByText(/37 selections available for Parshas Vayigash/).waitFor();
    await page.getByText(/Coming next: Parshas Vayechi/).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true,"homepage horizontal overflow");
    await page.screenshot({path:"isolated-preview-evidence/"+kind+"-homepage.png",animations:"disabled"});
    await page.getByRole("button",{name:"Browse Children selections"}).click();
    const list=page.locator("#weekly-publication-list");
    const selected=await list.getByRole("button",{name:/^My Shabbos Table:/}).count();
    assert.ok(selected>0&&selected<37,"actual audience filter");
    const title=await list.locator("h4 a").first().textContent();
    await list.locator("h4 a").first().click();
    await page.getByRole("link",{name:"Back to Homepage Results"}).first().waitFor();
    await page.getByRole("link",{name:"Back to Homepage Results"}).first().click();
    await page.getByRole("group",{name:"Quick filters"}).getByRole("button",{name:"Children"}).waitFor();
    assert.equal(await page.getByRole("group",{name:"Quick filters"}).getByRole("button",{name:"Children"}).getAttribute("aria-pressed"),"true");
    assert.ok(await list.getByRole("link",{name:title.trim(),exact:true}).count());
    await page.getByRole("button",{name:/Browse Latest Collection/}).click();
    const choices=list.getByRole("button",{name:/^My Shabbos Table:/});
    await choices.nth(1).click();await choices.nth(0).click();
    await page.getByRole("button",{name:/Review my table.*2 selected/}).click();
    const dialog=page.getByRole("dialog");
    await dialog.getByRole("button",{name:"Prepare PDF to print"}).click();
    const open=dialog.getByRole("link",{name:/Open print copy/});
    await open.waitFor();
    const blob=await open.getAttribute("href");
    assert.ok(blob.startsWith("blob:"));
    const bytes=await page.evaluate(async url=>Array.from(new Uint8Array(await(await fetch(url)).arrayBuffer())),blob);
    const pdf=await PDFDocument.load(Uint8Array.from(bytes));
    assert.equal(pdf.getPageCount(),5,"generated PDF has both documents' pages");
    assert.match(pdf.getTitle(),/My Shabbos Table/);
    const downloadPromise=page.waitForEvent("download");
    await dialog.getByRole("link",{name:"Save PDF"}).click();
    const download=await downloadPromise;
    assert.match(download.suggestedFilename(),/My Shabbos Table.*\.pdf/);
    await page.screenshot({path:"isolated-preview-evidence/"+kind+"-print.png",animations:"disabled"});
    await page.goto(origin+"/?scenario=live");
    await page.getByRole("heading",{level:1,name:/Vayechi.*Weekly Divrei Torah/}).waitFor();
    await page.getByText(/12 selections available for Parshas Vayechi/).waitFor();
    await page.goto(origin+"/brief-insights?scenario=live");
    await page.getByText(/No online vorts are currently available/).waitFor();
    await page.getByRole("heading",{name:"Printable Brief Insights editions"}).waitFor();
    assert.deepEqual(errors,[],"no browser exceptions");
    assert.deepEqual(external,[],"no external requests");
    console.log(kind+": audience, reader return, two-PDF merge, save, release rollover, Brief Insights verified");
    await context.close();
  }
}finally{await browser.close();server.close();}
