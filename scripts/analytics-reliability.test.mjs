import { test } from "node:test";
import assert from "node:assert/strict";
import { createPdfActionId, correlatedPdfHref } from "../src/lib/pdf-action-correlation.ts";
import { summarizeFeatureAdoption } from "../src/lib/feature-adoption.ts";

const origin = "https://example.test", issue = "12345678-1234-1234-1234-123456789abc";
const action = "12345678-1234-4234-9234-123456789abc";
test("uses a native action id when available", () => {
  assert.equal(createPdfActionId({ randomUUID: () => action }), action);
});
test("falls back to cryptographic bytes with correct UUID v4 bits", () => {
  assert.equal(createPdfActionId({ getRandomValues: bytes => bytes.fill(255) }), "ffffffff-ffff-4fff-bfff-ffffffffffff");
});
test("crypto failure leaves the action untagged", () => {
  assert.equal(createPdfActionId(undefined), null);
  assert.equal(createPdfActionId({ randomUUID: () => { throw Error(); }, getRandomValues: () => { throw Error(); } }), null);
});
test("native open and explicit download both retain route and action identity", () => {
  for (const path of ["pdf", "download"]) {
    const href = correlatedPdfHref(`/view/${issue}/${path}?x=keep&a=old#fragment`, origin, action, "visitor", "session");
    const url = new URL(href, origin);
    assert.equal(url.pathname, `/view/${issue}/${path}`);
    assert.equal(url.searchParams.get("a"), action);
    assert.equal(url.searchParams.get("s"), "session");
    assert.equal(url.searchParams.get("v"), "visitor");
    assert.equal(url.searchParams.get("x"), "keep");
    assert.equal(url.hash, "#fragment");
  }
});
test("does not leak correlation to external targets, invalid routes or incomplete IDs", () => {
  const valid = `/view/${issue}/pdf`;
  for (const href of ["https://external.test"+valid, "//external.test"+valid, "/view/"+issue, "/api/events"]) {
    assert.equal(correlatedPdfHref(href, origin, action, "visitor", "session"), null);
  }
  assert.equal(correlatedPdfHref(valid, origin, "bad", "visitor", "session"), null);
  assert.equal(correlatedPdfHref(valid, origin, action, "", "session"), null);
});
const e = (event_name, session_id, metadata = {}, event_id = undefined) => ({event_name, session_id, metadata, event_id});
test("counts qualified feature exposure and usage independently, deduped by session", () => {
  const result = summarizeFeatureAdoption([
    e("section_impression","s1",{section_id:"my_shabbos_table"}),e("section_impression","s1",{section_id:"my_shabbos_table"}),
    e("section_impression","s2",{section_id:"weekly_collection"}),e("my_table_add","s1"),e("my_table_add","s1"),
    e("my_table_open","s1",{count:2}),e("my_table_open","s2",{count:0}),e("my_table_open","s3"),
    e("pdf_options_click","s2"),e("pdf_options_click","s2"),e("publication_click","s3",{action:"open_pdf"}),
  ]);
  assert.deepEqual(result.tableUse,{exposedSessions:1,addSessions:1,openSessions:3,nonemptyOpenSessions:1,pdfOptionsSessions:1});
});
test("legacy packet and favorite counters unchanged, no invented completed downloads", () => {
  const rows=[e("my_table_pdf","s1",{action:"prepare",attempt_id:"a"},"1"),e("my_table_pdf","s1",{action:"ready",attempt_id:"a"},"2"),
    e("my_table_pdf","s1",{action:"save",attempt_id:"a"},"3"),e("my_table_pdf","s1",{action:"save",attempt_id:"a"},"4"),
    e("my_table_pdf","s1",{action:"constructor"},"5"),e("filter_change","s1",{filter:"favorites",action:"save_series"},"6")];
  const result=summarizeFeatureAdoption(rows);
  assert.deepEqual(result.tablePdf,{attempts:1,ready:1,failed:0,opened:0,saved:1,sessions:1});
  assert.deepEqual(result.favorites,{saves:1,removes:0,viewOpens:0,sessions:1});
  assert.equal(result.tableUse.exposedSessions,0);
});
