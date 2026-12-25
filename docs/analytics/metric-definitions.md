# Metric definitions (added 2026-12-25)

Report days are New York (America/New_York) dates. PDF events are defined in `pdf/metric-dictionary.md`.

| Metric | Source | Meaning, and what it does not show |
|---|---|---|
| Publication card click | `publication_click` without `metadata.action` | A tap through to the reader page |
| Intentional PDF open | `publication_click`, `action=open_pdf` | A tap on Open PDF |
| Reader viewer load | `pdf_open` | The embedded viewer loaded by itself. Not a tap |
| Download request / delivery | `download` / `download_served` | A tap / a redirect issued. Neither shows a saved file |
| Favorites | `filter_change`, `filter=favorites` | Save, remove and view open. There is no separate favorites event name |
| Song play, listen, completion | `song_*` | See `src/lib/song-report.ts`. Song downloads are taps only |
| Shabbos Table closed | `my_table_close` | The reader closed the list. Leaving the page is not counted |
| Print copy | `my_table_pdf`, once per `attempt_id` | `duration_ms` is build time. Printing itself cannot be seen |
| Script error | `error`, `error_code=js_error` or `chunk_load_failed` | The site's own scripts only, at most 3 per page load, no messages |
| Page not found | `error`, `error_code=not_found` | |
