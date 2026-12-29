# Self-review — 0114 aierrmask (AI RPC error masking, F1 / CWE-209)

## What the change adds or alters (before-code list)

1. New rule: AI-RPC error handler returns a caller-safe string, not raw `SQLERRM`.
2. New function `dsb_client_error(text,text)` — passes `DSB_*` messages through, masks and server-logs the rest.
3. Altered: 7 AI RPCs (`ai_catalog`, `ai_draft_photo`, `ai_draft_upsert`, `ai_drafts_mine`, `ai_hint_save`,
   `ai_learned`, `ai_suppliers`) — handler now calls the helper.
4. New rule: a draft line with no item name is a plain `DSB_AI_INVALID` error (added in `dsb_draft_lines`),
   not a raw `purchase_draft_lines_check` constraint violation.

## Silent data-corruption / security / sync risks (flagged before code)

- Security (the fix): raw Postgres text (column, constraint, cast detail) reached any AI-key holder — a schema oracle.
- Data: **none**. No table, column, ledger, balance, stock or money path is touched. Only error _strings_ change.
- Behaviour risk considered: masking must not swallow the _intentional_ `DSB_*` validation messages the AI
  integration relies on → helper keys off the `DSB_` prefix; verified end-to-end (checks 6, 8 below).

## Checks (evidence)

1. **Every state** — n/a to records; the only new "state" is which message a failing call returns. Both branches
   covered: `DSB_` passthrough and internal-mask, unit + end-to-end (`remaining_ai_error_mask.sql` t5–t8).
2. **Every place** — searched every function that returned `left(SQLERRM,300)` via the live catalog
   (`pg_get_functiondef`), not the source (source lied: `ai_catalog`'s latest was 0110, not 0108). 7 hits, all fixed;
   drift guard asserts exactly 7 route through the helper and 0 still leak (`remaining_ai_error_mask.sql` t3–t4).
3. **Old versions** — forward-only migration 0114, own group `aierrmask`, anchors require objects to EXIST
   (missing ⇒ false). Inspector: applied ⇒ recognised; tamper (anon grant) ⇒ refuses (`t/1`). Pure `create or
replace` + one new helper; no schema/column change, so old app ↔ new DB is unaffected.
4. **Who may do it** — helper is `revoke all ... from public, anon, authenticated`; callable only inside the
   definer chain. pgTAP asserts anon cannot execute it directly (`remaining_ai_error_mask.sql` t2). The 7 RPCs keep
   their existing `dsb_ai_auth` gate (unchanged).
5. **Two at once** — n/a: error formatting is per-call and stateless; no locks, rows or ordering touched.
6. **When it fails** — the whole point. An internal fault now returns one generic message **and** is `raise log`-ged
   server-side (sqlstate + message) so ops keep the detail. Legit `DSB_*` failures still reach the caller verbatim
   (`ai_catalog('')` ⇒ `DSB_AI_INVALID: search 1 to 60 characters`, t7). No failure is silent to ops; none doubles.
7. **Money and quantity** — n/a: no paise, qty, total, discount, GST or comparison is touched.
8. **Odd input** — forced an internal cast error (`bill_date:'notadate'`) ⇒ masked generic, no `date`/`syntax`
   leak (t8). A no-name line ⇒ `DSB_AI_INVALID: line 1 has no item name` (t26 in `remaining_bill_names.sql`, and
   smoke-tested live). Guard mirrors `purchase_draft_lines_check` exactly; the constraint remains as backstop.
9. **Whole lists** — n/a (no list/pagination change).
10. **Dates** — n/a.
11. **Build and size** — SQL + types only; no bundle change. `pnpm lint`, `format:check`, `typecheck`,
    `pnpm test` (1458 admin + 279 adapters) all green. pgTAP full suite: 103 files / 2831 tests PASS (reset + disposable-receipt
    bootstrap + `supabase test db`, mirroring CI). `verify-migration-manifest.mjs` exit 0.
12. **Words match facts** — numbers above copied from the actual runs; nothing deployed, so STATE stays "live 0113,
    0114 in review". `types.ts` regenerated (`--local`) and committed; diff is exactly the `dsb_client_error` entry.

## Break-it-on-purpose

Reverted the 7 functions + `dsb_draft_lines` to their pre-fix definitions and dropped the helper:
`remaining_ai_error_mask.sql` t1–t4 fail; `remaining_bill_names.sql` t26 fails (old code emits
`%purchase_draft_lines_check%`). Re-applied 0114 ⇒ all green. So the tests prove the fix, not nothing.

## Search for the same cause elsewhere

Grepped every test `->>'error'` assertion: only t26 asserted a raw constraint name; all others match `DSB_` message
substrings (preserved by the mask). No function returns `left(SQLERRM,300)` any more (catalog-verified, 0 remain).

**Correction (fresh review, 28 Dec):** the whole-app claim above was initially overstated. Grepping only
`left(SQLERRM,300)` missed the `v_error := sqlerrm` idiom. Authoritative live-catalog search
(`prosrc ~* 'sqlerrm' and prosrc !~ 'dsb_client_error'`) finds the same CWE-209 class in **`set_sale_prices`**
(0111): `when ... then v_error:=sqlerrm` returned as `{error:v_error}` — e.g. an out-of-range `price_paise` leaks
the bigint cast message. It is **pre-existing** (not touched by this diff) and **staff-gated** (`MANAGE_MASTER_DATA`,
same tenant), so lower severity. `send_bill_scan` was checked and is safe (its `sqlerrm` is an internal `P0D01`
control signal re-parsed to a uuid, never returned to the caller). `create_tenant`'s bare `raise;` re-raises the
original error — negligible. **Owner chose to fold `set_sale_prices` into this packet:** its handler is split so
`raise_exception` (the intentional per-line messages, including the ones `billSalePrices.isPermanentPriceError`
matches — `invalid price`, `item not in tenant`, `not permitted`, `DSB_INVALID_PACK`) still reach the caller, while
`data_exception`/`integrity_constraint_violation` are masked + logged. Price logic is untouched. Two pgTAP asserts
added to `remaining_price_batch.sql` (leak masked; intentional message preserved), seen failing on pre-fix code.

## Known gaps for the owner

- Not deployed. Migration packet ⇒ needs the live `phase6_db_upgrade` + `workflow_dispatch operation=validate`.
- "state 0 on a DB without the objects" is assured structurally (anchors use `to_regprocedure ... is not null` /
  `count(...)=7`), not rebuilt on a 0113-only DB; the tamper test exercises the same anchor mechanism.
