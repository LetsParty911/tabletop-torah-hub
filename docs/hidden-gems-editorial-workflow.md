# Weekly editorial Hidden Gems

Open **Admin → Hidden Gems**. The current reading date and missing/draft/published status are shown.

1. Create an edition. Set its Shabbos reading date and regular parsha, unique permanent slug, title, text, exact Hebrew excerpt, primary source citation/link, two equations, reflection, and question.
2. Check the primary commentary yourself. The editor checks required fields, valid Shabbos dates, parsha names, and numerical Hebrew values. On publication the shared Diaspora calendar verifies the parsha/date. Chanukah maftir does not replace a regular parsha.
3. Save draft, preview the existing reading/print layout, then explicitly confirm source verification and Publish edition.
4. Published text is available immediately from the database on the existing live site; no code change, deploy, agent request, or AI generation is involved. Normal hosting/database usage still applies; this does not promise zero running cost.
5. Existing slugs cannot be renamed. Saving a published edition as draft asks for confirmation and removes it from public view. Edits require source verification again.

**Structured paste:** Select an existing edition, open “Paste a verified structured entry,” and use “Copy selected entry into template.” Copy that JSON, supply verified replacement content and a new unique slug/date, then Load as new draft. Import never publishes or marks a source verified. All fields remain editable in the form; no code editing is necessary.

## Authority and safety

`public.hidden_gem_editions` is the sole runtime content source. There is no stale static fallback. The five initial editions are migrated, with the original Chayei Sarah and Toldos URLs unchanged. Archive pages are newest-first, 50 per page. Current labels and homepage teasers require an exact current reading-date/parsha match. Editorial availability is independent of whether this week's PDFs have arrived.

This installation's actual admin authorization is server-validated Lovable Cloud identity plus the existing `ADMIN_EMAILS` allowlist, **not** the unused legacy roles SQL. We reuse that boundary without creating or changing roles. Anonymous/authenticated browsers have SELECT only, through published-and-source-verified RLS. Draft access and mutations are privileged server operations only after existing admin verification. No service key reaches the browser.

The separate PDF quick-start “Hidden Gem,” PDF ordering, analytics, maintenance, subscriptions and storage are unchanged. There is no scheduler, AI generator or auto-publication.
