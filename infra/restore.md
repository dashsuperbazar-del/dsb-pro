# Restore procedure

**Phase 6 design: two-layer DR.** Business data remains a provider-portable `public` PostgreSQL dump. Supabase Auth is protected by a separate encrypted artifact and is restored only into a fresh Supabase/GoTrue-compatible target. This avoids coupling the portable business-data backup to Supabase internals.

DW2c adds a third encrypted archive for the private `bill-documents` bucket, paired to the public
dump by its plaintext SHA-256. Nightly filenames include run ID and attempt; use the six recorded
destination/file/checksum entries and `manifest.artifactSet` to select one matching set. The file
archive also retains unposted uploads. Restore public/Auth with the existing procedure, then use
`scripts/bill-document-backup-cli.mjs restore-local <verified-directory> <matching-public-dump>
--disposable-target-only` with `DOCUMENT_TARGET_DB_URL`, `DOCUMENT_TARGET_URL` and server-only
`DOCUMENT_TARGET_KEY`. The CLI permits only loopback targets and re-establishes file RLS lost when
public was replaced. Hosted file restore, physical-key recovery and production document DR remain
unproven until attended evidence. Full contract: [BILL_DOCUMENT_BACKUP.md](../docs/BILL_DOCUMENT_BACKUP.md).

## Restore into fresh Supabase

1. Create an empty drill project and apply every migration in order.
2. Download the matching encrypted public dump and auth artifact from a checksum-verified destination.
3. Recreate the age private key from the physical recovery copy; decrypt both artifacts locally.
4. Restore the public custom-format dump with Postgres 17 `pg_restore`.
5. Restore the auth data artifact into the fresh Supabase project using an owner connection. Auth import is a separate step because it is provider-specific.
6. Point a preview deployment at the drill project.
7. Run pgTAP/Playwright plus `select check_invariants();`.
8. Compare sale invoice count/sum, payment count/sum, purchase count/sum and stock-movement count with the backup manifest.
9. Measure RPO from source backup timestamp to drill point and RTO from drill start until preview passes.

## Readable copy of every table

`exports/export-<date>.tar.gz.age` holds one `<table>.ndjson` per table (a JSON object per line, all from the same
moment) and `manifest.json` with the row counts. It needs no Supabase or PostgreSQL tool to read. Restore from the
main dump above; use this copy when that one cannot be read, or to look something up.

## Item photos

`itemphotos-<set>.tar.gz.age` (from 23 Dec 2026) holds the item photos and their checksums. Decrypt and unpack it,
then `ITEM_IMAGE_URL=… ITEM_IMAGE_KEY=… node scripts/item-image-backup.mjs restore <dir>`. It refuses a damaged
copy and never overwrites a photo that is already there. Restore the database first: photo paths live there.

## Restore into local Docker Postgres

1. Start Postgres 17.
2. Apply the public migrations.
3. Restore only the decrypted public business-data dump.
4. Run invariant/report checks. Auth is deliberately excluded from this provider-independence drill.

## Required evidence

- SHA-256 before/after download.
- B2 and R2 object names.
- Exact source and target row-count/totals manifest.
- `check_invariants()` result.
- Playwright result for fresh Supabase.
- RPO and RTO.
- Confirmation that the paper/private key, not a CI secret, decrypted the drill backup.

A restore is not considered proven until these artifacts are captured in the Phase 6 handover.
