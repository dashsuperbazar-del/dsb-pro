# Shop reset — design (owner request, 4 Dec 2026)

Owner: one "Reset everything" (type CONFIRM + owner password) empties the app; for 30 days any reset
date can be restored, all or nothing; after 30 days the old data is erased everywhere (DB, photos,
online shop, cloud backups, CI artifacts) for good. A backup download is offered first, optional.

## Core idea: swap the shop, never copy or delete money rows on reset

A reset does NOT delete or move a single financial row. It creates a fresh tenant (with copies of the
shop name, settings and staff logins only), points every membership at it, and archives the old tenant
untouched. Because RLS scopes every read and write to the caller's membership, the old data becomes
invisible at once and nothing can be written to it.

- Restore = point the memberships back at the archived tenant. Ledgers, stock, balances and document
  numbers are exactly as they were: there is no re-import, so no money record can change. The data
  entered between reset and restore is archived the same way (its own 30-day restore point), never lost
  silently.
- "Date-wise restore": each reset is a restore point (date, counts). The owner picks one; it is all or
  nothing (one tenant as a whole).
- Phones: the local database name already contains the tenant id (`packages/sync/src/db.ts`). After a
  reset the phone opens a new empty local DB; the old one (including any unsent offline entries) stays
  on the phone and comes back intact on restore. Unsent old-shop entries can never post into the new
  shop: every RPC checks the shop belongs to the caller's tenant, and the new shop has new ids.

## Safety gates (server-enforced unless noted)

1. Owner only (role = owner). Typed text must be exactly `CONFIRM`.
2. Password: the app signs in again with the owner's password; the server accepts the reset only if
   the JWT `amr` shows a password sign-in within the last 5 minutes.
3. Refused while online orders are open (NEW…OUT_FOR_DELIVERY): customers would be left waiting.
4. App (client) gate: this phone must have no unsent entries; other devices are listed with their last
   sync time and a warning that their unsent entries stay with the old shop.
5. Caution screen with counts (bills, sales, payments, items, parties) and the backup offer
   (download the business export JSON; bill photos listed separately), then CONFIRM + password.

## Erase after 30 days (purge)

- `tenant_resets(old_tenant, new_tenant, reset_at, purge_after = reset_at + 30 days, status)`.
- Scheduled workflow `shop-purge.yml` (daily + manual), as the database owner:
  1. `reset_purge_storage_paths()` lists every stored photo of due archived tenants → deleted from
     Supabase Storage with the service key.
  2. `purge_due_resets()` in one transaction with `session_replication_role = replica` (immutability
     and FK triggers off ONLY inside it) deletes every row in every public table with that `tenant_id`
     (found from the catalog, so a future table cannot be missed), then the tenant/shop rows; the reset
     row keeps only dates + `status='purged'`. A pgTAP test proves zero rows remain for the purged tenant
     and the live tenant is untouched (same counts before/after).
  3. Cloud backups: a fresh encrypted backup is taken and verified first; only then are the older
     backup files in B2 and R2 deleted, and old CI artifacts holding exports. Never the other order.
- Phones: on start the app asks which tenants are still restorable and deletes local databases of any
  other tenant of this user.
- The archived shop's online storefront is closed at reset (re-opened on restore if it was open);
  public order tracking/lookups answer "not found" for archived tenants.

## Not changed

Posting, ledgers, sync and every existing RPC are untouched (apart from the public order lookups
gaining an "active tenant" check). Invoice numbers restart in the new shop (owner accepted the wipe).
