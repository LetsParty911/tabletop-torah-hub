import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
const out = "isolated-preview-dist";
await mkdir(join(out,"test-pdfs"),{recursive:true});
await mkdir(join(out,"test-covers"),{recursive:true});
await mkdir(join(out,"brand","f3-v2"),{recursive:true});
await copyFile("public/brand/f3-v2/logo-horizontal.svg",join(out,"brand","f3-v2","logo-horizontal.svg"));
await writeFile(join(out,"robots.txt"),"User-agent: *\nDisallow: /\n");
for (const [prefix,count] of [["a",37],["b",12]]) {
  for(let i=1;i<=count;i++){
    const id=prefix+"0000000-0000-4000-8000-"+String(i).padStart(12,"0");
    const doc=await PDFDocument.create();const font=await doc.embedFont(StandardFonts.Helvetica);
    for(let pageNum=1;pageNum<=i%4+1;pageNum++){
      const page=doc.addPage([612,792]);page.drawText("ISOLATED TEST ONLY - SAMPLE "+i,{x:50,y:700,size:18,font,color:rgb(.15,.2,.35)});
      page.drawText("No publication content. Page "+pageNum,{x:50,y:650,size:14,font});
    }
    doc.setTitle("Synthetic test sheet "+i);
    await writeFile(join(out,"test-pdfs",id+".pdf"),await doc.save());
    await writeFile(join(out,"test-covers",id+".svg"),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect fill="#fffdf6" width="120" height="160"/><rect fill="#09213c" width="120" height="38"/><text x="60" y="16" fill="#fff" text-anchor="middle" font-size="9">ISOLATED TEST</text><text x="60" y="29" fill="#f3d996" text-anchor="middle" font-size="10">SAMPLE '+i+'</text><path stroke="#d3ba82" stroke-width="2" d="M12 57h96M12 70h96M12 83h96M12 96h96M12 109h96M12 122h96"/><text x="60" y="147" fill="#09213c" text-anchor="middle" font-size="9">PLACEHOLDER</text></svg>');
  }
}