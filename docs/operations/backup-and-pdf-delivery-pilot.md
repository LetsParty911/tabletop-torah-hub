# Independent backup and R2 PDF delivery pilot

Status: preparation only. This document does not enable a service, move files, change a database, deploy code, or authorize costs.

## Preserve both backends

The external Supabase project holds catalogue, publication objects, analytics and associated settings. Lovable Cloud holds the app identity and maintenance controls, among other app data. A repository checkout and an external database backup alone do not constitute a complete site backup.

Supabase documents that database backups exclude Storage object bytes. Obtain independent logical exports (roles, schema, data, custom managed-schema policies/triggers, migration history as applicable) and separate binary backups. Include both backends, their configuration, and edge function sources. Preserve authentication configuration and recovery material in an owner-controlled secret manager. Do not reset passwords or retrieve secret values in chat. Do not put backup files, personal records, SQL dumps, credentials, or object manifests in GitHub or public CI artifacts.

References:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- https://supabase.com/docs/guides/storage/management/download-objects
- https://supabase.com/docs/guides/storage/s3/authentication
- https://developers.cloudflare.com/r2/examples/rclone/
- https://developers.cloudflare.com/r2/pricing/

## Independent backup acceptance

1. Confirm project identity, owner authorization, secure destination, and available storage before exporting. Use the supported Supabase CLI version's documented remote dump flags. Export database roles, schema, data and applicable managed-schema customizations/migration history. Export Lovable Cloud separately through supported owner-authorized mechanisms. Store exports encrypted outside the public repository.
2. Record object inventory (bucket, name, byte length, MIME, cache control, ETag/version, modified timestamp, bucket visibility) in the private backup. Do not interpret multipart ETags as content MD5.
3. Copy bytes for every bucket into an encrypted independent backup using supported Storage/S3 tooling. A directory for each bucket must retain the exact object names; private audio must remain private. Use copy, never sync/move/delete. Credentials must be supplied via a secure configuration outside source control. Do not enable S3 or generate credentials without separate owner approval.
4. Compare source and backup key sets and byte counts, and verify content with independent SHA-256 or a download comparison; account for concurrent changes by rereading the inventory. Record completion and exceptions privately. Validate logical export integrity and test a restore in an isolated authorized environment; do not create a paid project merely to test.
5. No downgrade, deletion, bulk replacement, access-policy change or delivery cutover until backup evidence and recovery procedure have been accepted.

## R2 pilot design

Start with a copy-only mirror of a small explicitly reviewed set of published PDFs. Use Standard storage. Keep the R2 bucket private, do not enable an unrestricted public endpoint, and do not introduce another storage origin until owner approval and a reviewed access design. Confirm account-wide quota and billing exposure before provisioning.

Keep external Supabase as authoritative for the catalogue and original objects. The PDF search index binds approved content to storage.objects id, version, updated_at, and the current published file path. Removing objects would invalidate search eligibility. Summary generation, upload/replacement workflows, and other internal readers also depend on the original storage. Preserve all of them during the pilot.

A future delivery adapter must:
- Maintain the canonical /view/:id/pdf and /view/:id/download URLs, friendly filename, existing action correlation and download logging.
- Perform all current publication, maintenance, country, VPN and geo checks before handing off to the selected storage. Do not provide a permanent bypass link or weaken existing checks. Review short-lived signed access and expiry/revocation limitations before use.
- Select a mirror only when the exact current path and verified content identity match; otherwise use the existing Supabase path. Avoid caching published state and avoid adding an object HEAD request on every normal click.
- Handle original replacement, unpublication, and deletion by invalidating mirror eligibility before delivery; new paths never reuse old cached bytes. Any future direct public-origin plan requires an independent review of access controls and cache invalidation.
- Keep thumbnails, private audio and unrelated services on their current paths. Preserve existing PDF range support, content type and disposition; verify real mobile/desktop open, print and download behavior.
- Stay off by default, with a server-side disable/rollback path that returns to Supabase without changing catalogue data.

## Pilot release gates

- Independent database and object backups verified; no live changes until then.
- Test mirror object bytes and metadata; test authorized open/download, range requests, friendly filenames, analytics correlation and no stale replacement.
- Test maintenance, unpublished/nonexistent publications, blocked requests and expired access. Never disable gates to make the test pass.
- Record comparable pre/post traffic and response bytes, origin latency and failures. Evaluate Supabase uncached/cached egress separately, storage, database growth, logs, and projected weekly peak usage. R2 free allowances are not a guarantee of zero account charges.
- Rollback: disable mirror delivery, keep original objects and existing links. Do not delete originals while search and operational dependencies still exist.
- A production release, account/billing change, credential creation, or deletion requires explicit approval. Downgrade only when measured usage fits all Free limits with headroom and current billing obligations are resolved.

## Current status

Preparation complete only. No full independent backup, verified R2 bucket, copied object, or production delivery change is represented by this document. Existing production delivery remains authoritative.

## Isolated signing adapter

The draft includes an unmodified, MIT-licensed upstream aws4fetch source file (tag v1.0.20, Git blob ebc7212323ac9db1f8916c98fbc39cec37b26e76; license included) and a narrowly scoped GET-only wrapper. Vendoring avoids changing either existing dependency lockfile in this isolated pilot; replace it with a reviewed pinned package and regenerated lockfiles before production integration, or document and approve ongoing vendor maintenance. Cloudflare documents this signing library at https://developers.cloudflare.com/r2/examples/aws/aws4fetch/. Synthetic-credential tests independently verify the emitted signature, expiry, exact object and filename query. Actual R2 response-header override support must still be verified against the three approved private copies. Do not use the CI write credential in the delivery runtime. Require a separate bucket-scoped read-only key, owner-approved preview-only configuration, fresh storage object identity and an explicit production release decision. No credential or signed URL belongs in source or logs.

## Manual private download compatibility check

`tools/verify-private-r2-downloads.ts` is deliberately not called by a push workflow, a deployment build, or a live route. It imports the actual isolated signer and range probe; checks only the three previously approved immutable digest keys; validates representative friendly attachment names on both ranged and full GETs; checks exact full-byte SHA-256; and rejects unsigned and modified filename requests. No object writes or listing occur. A success proves compatibility for these three R2 copies at test time, not live route integration or instant revocation of a previously issued bearer URL. Run `bun tools/verify-private-r2-downloads.ts --approved-private-read-only` only in a secure runtime after approval of the exact reviewed commit, using `TFTT_R2_READ_ACCOUNT_ID`, `TFTT_R2_READ_ACCESS_KEY_ID` and `TFTT_R2_READ_SECRET_ACCESS_KEY` supplied through an owner-controlled secret manager. Use a separate Object Read Only token scoped to tftt-pdf-library. Do not reuse the pilot write token. Do not paste secrets into chat, export them as logs or enable an unreviewed secret-bearing push workflow. A failing response override is a stop condition; the fallback remains Supabase. Preserve all current delivery gates. This test has not yet run against the live private bucket.

## Owner-gated GitHub verification environment

The dedicated read-only test job runs only when its workflow file changes on the isolated pilot branch, or when an authorized operator reruns that specific run. It checks out the exact run commit using pinned actions, does not install project dependencies, and receives only its own bucket-scoped read-only credential in the verification step. It is not a production deployment. Before supplying credentials, configure the separate `tftt-r2-readonly` GitHub environment with required reviewers and a deployment branch restriction matching only `ops/backup-r2-pilot-20261214`. Never supply credentials to an unprotected environment. Store the Cloudflare account ID as environment variable `TFTT_R2_READ_ACCOUNT_ID` and the S3 Access Key ID and Secret Access Key as environment secrets `TFTT_R2_READ_ACCESS_KEY_ID` and `TFTT_R2_READ_SECRET_ACCESS_KEY`, not repository-wide secrets. Approve the exact run revision only after reviewing the workflow and referenced script, signer, vendor and probe. Initial runs without credentials fail safely. No automatic file modifications or production activation follow a pass. Keep the existing write credential and environment separate. Remove the test-only secrets and revoke the token when no longer needed.
