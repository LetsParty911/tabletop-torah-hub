import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { adminListHiddenGems, adminSaveHiddenGem } from "@/lib/hidden-gems.functions";
import { datedHiddenGem, hiddenGemEditionSchema, normalizeGemParsha, type HiddenGemEdition } from "@/lib/hidden-gems";
import { GemEditorialArticle } from "@/components/GemEditorialArticle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { PARSHIYOS_54 } from "@/lib/parshiyos";

type Listing = Awaited<ReturnType<typeof adminListHiddenGems>>;
function blankEdition(parshaLabel: string, readingDate: string): HiddenGemEdition {
  return { readingDate, status: "draft", sourceVerified: false, question: "", content: {
    slug: "", parshaKey: normalizeGemParsha(parshaLabel), parshaLabel, subseries: "The Baal HaTurim Corner", title: "",
    subheading: `Parshas ${parshaLabel} | A Gematria from the Baal HaTurim`, opening: "", detailParagraphs: [], explanation: "", reflection: "",
    equations: [{ hebrew: "", value: 0, label: "" }, { hebrew: "", value: 0, label: "" }], finalValue: "", finalLabel: "The shared gematria", bridgeLine: "",
    sourceLine: "", sourceText: "", sourceUrl: "", sourceLinkLabel: "",
  } };
}
const fields = [
  ["title", "Title"], ["subseries", "Subseries"], ["subheading", "Subheading"], ["opening", "Opening"],
  ["explanation", "Explanation"], ["reflection", "Torah For The Table reflection"], ["finalValue", "Final value"], ["finalLabel", "Final value label"],
  ["bridgeLine", "Connection line"], ["sourceLine", "Source citation"], ["sourceText", "Exact Hebrew source excerpt"], ["sourceUrl", "Primary source URL"], ["sourceLinkLabel", "Source link label"],
] as const;
export function HiddenGemsEditor({ accessToken }: { accessToken: string }) {
  const list = useServerFn(adminListHiddenGems);
  const save = useServerFn(adminSaveHiddenGem);
  const [listing, setListing] = useState<Listing | null>(null);
  const [page, setPage] = useState(0);
  const [edition, setEdition] = useState<HiddenGemEdition | null>(null);
  const [existingSlug, setExistingSlug] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [paste, setPaste] = useState("");
  async function refresh() { setListing(await list({ data: { accessToken, page } })); }
  useEffect(() => {
    let active = true;
    void list({ data: { accessToken, page } }).then(result => { if (active) setListing(result); }).catch(() => { if (active) setMessage("Could not load editions. Try again."); });
    return () => { active = false; };
  }, [accessToken, page, list]);
  function edit(row: HiddenGemEdition, slug: string | null) { setEdition(structuredClone(row)); setExistingSlug(slug); setPreview(false); setMessage(""); }
  async function persist(status: "draft" | "published") {
    if (!edition) return;
    if (status === "draft" && edition.status === "published" && !window.confirm("Saving as draft removes this edition from public view. Continue?")) return;
    const parsed = hiddenGemEditionSchema.safeParse({ ...edition, status });
    if (!parsed.success) { setMessage(parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ")); return; }
    setBusy(true); setMessage("");
    try {
      const result = await save({ data: { accessToken, edition: parsed.data, existingSlug } });
      setExistingSlug(result.slug); setEdition(parsed.data); await refresh();
      setMessage(status === "published" ? "Published. The public page is updated without a deployment." : "Draft saved. Only administrators can see it.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save edition"); }
    finally { setBusy(false); }
  }
  const checked = edition ? hiddenGemEditionSchema.safeParse({ ...edition, status: "draft" }) : null;
  return <section className="space-y-6" aria-labelledby="editorial-gems-title">
    <header><h2 id="editorial-gems-title" className="font-serif text-2xl font-semibold text-primary">Hidden Gems of the Parsha</h2>
      {listing && <p className="mt-2 text-sm text-muted-foreground">{listing.reading.label} · {listing.reading.readingDate ?? "Reading date unavailable"} — {listing.currentStatus === "published" ? "Current edition published" : listing.currentStatus === "draft" ? "Current edition is a draft" : "Current-week edition missing"}</p>}
      <p className="mt-2 text-sm text-muted-foreground">Verify the commentary and gematria, save a draft, preview, then publish. This is the editorial feature, not the PDF recommendation.</p>
    </header>
    <div className="flex flex-wrap gap-3"><Button disabled={busy || !listing} onClick={() => edit(blankEdition(listing?.reading.parshaKey ?? "", listing?.reading.readingDate ?? ""), null)}>Create edition</Button><Button variant="outline" disabled={busy} onClick={() => void refresh().catch(() => setMessage("Could not refresh editions"))}>Refresh editions</Button></div>
    {message && <p role="status" className="break-words text-sm text-primary">{message}</p>}
    {!listing && <p role="status">Loading editorial editions…</p>}
    <ul className="divide-y divide-border">{listing?.editions.map(row => <li key={row.content.slug} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">{row.readingDate} · {row.content.parshaLabel} · {row.content.title} · {row.status}</span><Button variant="outline" onClick={() => edit(row,row.content.slug)} aria-label={`Edit ${row.content.title}`}>Edit</Button></li>)}</ul>
    <div className="flex gap-3">{page > 0 && <Button variant="outline" onClick={() => setPage(page-1)}>Newer editions</Button>}{listing?.hasMore && <Button variant="outline" onClick={() => setPage(page+1)}>Older editions</Button>}</div>
    <details><summary className="cursor-pointer text-sm font-semibold text-primary">Paste a verified structured entry</summary>
      <Textarea aria-label="Structured edition JSON" value={paste} onChange={event => setPaste(event.target.value)} className="mt-3 min-h-40 font-mono" />
      <div className="mt-3 flex flex-wrap gap-3"><Button variant="outline" onClick={() => {
        try { const input: unknown = JSON.parse(paste); const parsed = hiddenGemEditionSchema.parse({ ...(typeof input === "object" && input !== null ? input : {}), status: "draft", sourceVerified: false }); edit(parsed,null); }
        catch { setMessage("Invalid entry. Include all editorial fields, readingDate, question, and two correct equations."); }
      }}>Load as new draft</Button><Button variant="outline" disabled={!edition} onClick={() => edition && setPaste(JSON.stringify({ ...edition, status:"draft", sourceVerified:false },null,2))}>Copy selected entry into template</Button></div>
    </details>
    {edition && <div className="space-y-4 border-t border-border pt-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div><Label htmlFor="gem-date">Shabbos reading date</Label><Input id="gem-date" type="date" value={edition.readingDate} onChange={event => setEdition({ ...edition,readingDate:event.target.value,sourceVerified:false })} /></div>
        <div><Label htmlFor="gem-parsha">Parsha</Label><select id="gem-parsha" value={edition.content.parshaLabel} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" onChange={event => setEdition({ ...edition, sourceVerified:false, content:{ ...edition.content, parshaLabel:event.target.value,parshaKey:normalizeGemParsha(event.target.value) } })}>{PARSHIYOS_54.map(parsha => <option key={parsha}>{parsha}</option>)}</select></div>
      </div>
      <div><Label htmlFor="gem-slug">Permanent link slug</Label><Input id="gem-slug" readOnly={existingSlug !== null} value={edition.content.slug} onChange={event => setEdition({ ...edition,content:{ ...edition.content,slug:event.target.value } })} /></div>
      {fields.map(([key,label]) => <div key={key}><Label htmlFor={`gem-${key}`}>{label}</Label><Textarea id={`gem-${key}`} lang={key === "sourceText" || key === "sourceLine" ? "he" : "en"} dir={key === "sourceText" || key === "sourceLine" ? "rtl" : "ltr"} value={edition.content[key]} onChange={event => setEdition({ ...edition, sourceVerified:false, content:{ ...edition.content,[key]:event.target.value } })} /></div>)}
      <div><Label htmlFor="gem-details">Detail paragraphs (one per line)</Label><Textarea id="gem-details" value={edition.content.detailParagraphs.join("\n")} onChange={event => setEdition({ ...edition,sourceVerified:false,content:{ ...edition.content,detailParagraphs:event.target.value.split("\n").filter(Boolean) } })} /></div>
      <div><Label htmlFor="gem-question">Shabbos-table question</Label><Textarea id="gem-question" value={edition.question} onChange={event => setEdition({ ...edition,question:event.target.value })} /></div>
      <fieldset className="space-y-3"><legend className="text-sm font-semibold">Gematria equations</legend>{edition.content.equations.map((eq,index) => <div key={index} className="grid gap-3 sm:grid-cols-3">{(["hebrew","value","label"] as const).map(key => <div key={key}><Label htmlFor={`gem-eq-${index}-${key}`}>Equation {index+1} {key}</Label><Input id={`gem-eq-${index}-${key}`} type={key === "value" ? "number" : "text"} dir={key === "hebrew" ? "rtl" : "ltr"} value={eq[key]} onChange={event => setEdition({ ...edition,sourceVerified:false,content:{ ...edition.content,equations:edition.content.equations.map((row,i) => i === index ? { ...row,[key]:key === "value" ? Number(event.target.value) : event.target.value } : row) } })} /></div>)}</div>)}</fieldset>
      <div className="flex items-start gap-3"><Checkbox id="gem-verified" checked={edition.sourceVerified} onCheckedChange={value => setEdition({ ...edition,sourceVerified:value === true })} /><Label htmlFor="gem-verified">I verified the primary source, exact Hebrew, explanation, and gematria.</Label></div>
      <div className="flex flex-wrap gap-3"><Button variant="outline" disabled={busy} onClick={() => void persist("draft")}>Save draft</Button><Button variant="outline" disabled={busy || !checked?.success} onClick={() => setPreview(!preview)}>Preview edition</Button><Button disabled={busy || !edition.sourceVerified} onClick={() => void persist("published")}>Publish edition</Button></div>
      {preview && checked?.success && <div className="hidden-gem-page border-t border-border pt-6"><GemEditorialArticle gem={datedHiddenGem(checked.data)} /></div>}
    </div>}
  </section>;
}
