# Rollback: introductory video analytics (2026-12-24)

## State before the change
- Table `public.intro_video_events`: 11 columns (`id, created_at, event_id, occurred_at, visitor_id, session_id, video, action, placement, device_type, watched_seconds`), row security on, no policies.
- `intro_video_events_action_check`: impression, click, start, progress_25, progress_50, progress_75, complete, watch_time.
- 89 rows, newest `2026-12-24 00:14:36.400862+00`. Fingerprint `md5(string_agg(event_id||action||coalesce(watched_seconds::text,''), ',' order by event_id))` = `06c30ebffad73d9224aec5f07c83e2e6`.
- Backup: Project Files `backups/intro_video_events_before_2026-12-24.csv` (89 rows, sha256 `4cc6e7633c6c9862f25c04fbb7c199d264b9c3e0751bb035e7ca91551c3f4762`).

## Level 1 - code only (preferred, no data loss)
The update is additive, and both the earlier and the current site code work with the updated table. To undo the behaviour, restore the earlier site version from the project history and publish it. Leave the columns in place; earlier code ignores them and new rows default to `unknown`.

## Level 2 - remove the schema additions (needs owner approval: it discards the new details)
Run as one migration, only after Level 1 so nothing is still writing the new actions:

```sql
-- rows using actions the old rule does not allow must be removed first
DELETE FROM public.intro_video_events WHERE action IN ('ended_skipped','error');
ALTER TABLE public.intro_video_events DROP CONSTRAINT IF EXISTS intro_video_events_action_check;
ALTER TABLE public.intro_video_events ADD CONSTRAINT intro_video_events_action_check
  CHECK (action IN ('impression','click','start','progress_25','progress_50','progress_75','complete','watch_time'));
ALTER TABLE public.intro_video_events
  DROP CONSTRAINT IF EXISTS intro_video_events_traffic_class_check,
  DROP CONSTRAINT IF EXISTS intro_video_events_error_code_check,
  DROP CONSTRAINT IF EXISTS intro_video_events_play_id_check;
DROP INDEX IF EXISTS public.intro_video_events_class_occurred_idx;
ALTER TABLE public.intro_video_events
  DROP COLUMN IF EXISTS play_id, DROP COLUMN IF EXISTS traffic_class, DROP COLUMN IF EXISTS error_code;
```

## Level 3 - restore rows
Only if earlier rows were ever damaged (they were not: fingerprint re-checked after the change and after test clean-up). Compare with the CSV by `event_id` and re-insert any missing row; `event_id` is unique so re-inserting cannot duplicate. For a whole-database restore use Lovable Cloud's daily backups (More -> Database -> Manage -> Backups), which also reverts everything else written since the snapshot.
