# DSB Pro — STATE (read this first; the full history is in docs/STATE_HISTORY.md)

Process: `docs/SINGLE_BUILDER_PLAN.md` v2.0. Design/invariants: `docs/COMPLETE_REMAINING_BUILD_PLAN.md` v1.1.
Never trust a SHA written here: check `git log origin/main -1`. Keep this file under 120 lines; put detail in PRs.

## Live (24 Dec 2026)

- Database: migrations through **0105** live (billnames 0105 applied 24 Dec, owner-approved, post-preflight empty; dbguard 0103 + billscan 0104 applied 22 Dec; repackfifo 0101 + stockclose 0102 applied 19 Dec, all owner-approved; itemalias + aientries 18 Dec, aiphoto 19 Dec, owner-approved); (quickedit applied 7 Dec; quickbill 6 Dec, user-approved; post-preflight shows nothing pending).
- Apps (Cloudflare Pages, deployed by `ci.yml` operation `deploy_production` from main):
  - Shop app (staff): https://dsb-pro.pages.dev/ (GitHub Pages fallback https://dashsuperbazar-del.github.io/dsb-pro/)
  - Public shop: https://dsb-shop.pages.dev/?shop=<slug> (project `dsb-shop`, `apps/storefront`)
  - Public item photos: `apps/admin/functions/api/shop-image.js` (served only for published items)

## What exists (short map)

- Admin app `apps/admin` (Preact PWA): POS, purchases (fast bill, batch, quick bill, photos, edit/void), inventory,
  suppliers/customers ledgers + statements, returns, expenses, reports (day book, FIFO profit, GST), sync review,
  offline sales/purchases/new items/bill edits/supplier payments, audit log, team/devices, settings, online shop
  settings, online orders.
- Packages: `core` (money/units, integer paise), `adapters` (all Supabase calls), `sync` (Dexie outbox), `db` (types).
- Storefront `apps/storefront` (~14 KB gz): shelves, photos, basket, pickup/delivery + slots, Pay by UPI link,
  confirmation, step tracking, shareable tracking link (#/t/REF.TOKEN), find my order, my orders, order again.
- Orders: NEW → CONFIRMED → PREPARING → READY → (OUT_FOR_DELIVERY) → DELIVERED via `fulfil_order` (one normal
  sale through `post_sale`), or CANCELLED. Stock is HELD (stock_current.reserved) from placement; holds expire
  after the shop's minutes (not while out for delivery).

## Old-DSB layout rebuild (owner, 10–11 Nov) — done through PR #200

Plan: `docs/OLD_LAYOUT_REBUILD_PLAN.md`. Layout only, money logic untouched. Kit: `components/Kit.tsx`, `kit.css`.

- Nav Home/Bills/Sales/Ledger/Orders (cashier: More, Sales=POS). Popups: New Bill (`main.bill-sheet`), bill detail
  (`.doc-sheet`), supplier/customer (`.party-sheet`, role=dialog, NOT a section: tests scope sections by heading).
- `lib/searchSelect.ts`: party/customer/item <select>s become type-to-search boxes; the real select stays
  (visually hidden, FIRST control in its label) so `selectOption` tests still work.
- `lib/infoNotes.ts`: `p.hint` / `small.hint field` hidden; ⓘ on the heading/field shows a floating note.

## Shop reset (owner, 4 Dec) — live via #204, design `docs/SHOP_RESET_DESIGN.md`

- Settings (owner): Reset everything (CONFIRM + password, blocked by open orders / unsent on this phone,
  optional backup ZIP, choice: erase or keep old cloud backups) and Recover old data (date-wise, all or nothing).
- Reset swaps the tenant (fresh tenant, memberships moved, old one archived untouched); restore swaps back.
- `current_membership()` now trusts a JWT tenant claim only while the user's active membership is in that
  same active tenant (old tokens can never reach an archived shop).
- `shop-purge.yml` (daily) erases shops 30 days after reset: photos -> rows -> (if owner chose erase) fresh
  backup+export, then older B2/R2 copies. Phones drop local copies of erased shops.

## Decisions that must not be undone silently

- Money is integer paise; ledgers are immutable; corrections are new rows/voids; no client DELETE.
- The server prices every online order and every hand-over; a price/GST difference at hand-over is refused
  (DSB_ORDER_REQUOTE_REQUIRED), never hidden as a discount. Order line changes may only REDUCE (0083).
- POLICY (owner, Dec 2026, 0086): one stock per product. A counter sale may sell stock held for an online
  order (checked against stock on hand + the negative-stock setting); the hold stays, so handing over an order
  whose stock was sold is refused unless negative stock is allowed. Counts/adjustments still cannot go below held.
- Online payment: free UPI deep link only (owner, 9 Nov); staff verify in their UPI app before hand-over as UPI.
- Customer messages: one-tap WhatsApp from the staff phone (owner, 9 Nov); no Business API / SMS.
- Item photos are public only for published items; the tracking link shows order/status, never contact data.
- Bundle gates (`scripts/check-bundle-size.mjs`): initial ≤ 220 KiB gz (was 260; Inventory/Suppliers moved to the
  on-demand `workScreens` chunk), total ≤ 420 KiB. Rare screens live in `rareScreens`.
- Owner 5 Dec: purchase price ignored for sale checks (0088); staff cannot sell an item with no sale price (0089).
- Owner 5 Dec: legal checks are WARN ONLY — B2C bill ≥ ₹50,000, cash ≥ ₹2 lakh (per bill, not per day), above MRP.
- K2 quick pay always goes as sale v2 (server confirms the exact total). Old DSB is retired: no legacy import.

## How to add a migration (cheapest path)

1. Failing pgTAP test in `supabase/tests/remaining_<name>.sql`, then `supabase/migrations/00NN_<name>.sql`.
2. `scripts/add-upgrade-group.py ...` (see its header) wires manifest, ALLOWED_GROUPS, GROUP_ORDER, apply wrapper,
   inspector probe, CI proof + live apply. Every anchor must require its objects to exist.
3. If it adds a table: add it to `phase6_export_tenant` (re-issue the whole function), to
   `supabase/tests/remaining_d3a_export_coverage.sql` and to `scripts/export-tables.json` (restore map).
4. Re-issuing an order function: copy the latest body from its newest migration and change only what you must.
   Avoid `case … end` inside an `if` condition (the Supabase CLI statement splitter cuts there).
5. Regenerate `packages/db/src/types.ts` ONLY from a running local DB (an empty file was pushed once).
6. Before pushing: `FORMAT_BASE=$(git merge-base origin/main HEAD) node scripts/check-format.mjs`, lint,
   typecheck, touched unit tests, the new pgTAP file; CI runs the rest.

## CI notes

- `phase6-performance.yml` (opt-in, not a merge gate; lockfile PRs + weekly): was red 9–18 Dec — bisected to #217's
  Overview "No sale price" panel downloading the whole catalog during first sync; now reads the device copy after
  sync (22.4 s again). Local pgTAP "receipt for 0044" fails without CI's bootstrap: not a defect. `pnpm audit` gate: vite pinned ~8.3.7 (GHSA-p4f5-76q4-ffq7, 18 Dec).

## Open (owner)

- Open the shop: Online shop settings → publish items → tick open; set UPI ID; shop page details.
- Real-phone checks: first open, offline sale/purchase, camera, printer, an online order end-to-end, Backup.

## Not built (by choice)

Payment gateway auto-confirmation, WhatsApp Business API / SMS, delivery distance zones, other-shop
deployments/superadmin/SaaS, two-column desktop POS, link-preview image for the shop.

## Dec 19–20 UX batch (all live, #274–#280)

Stock close (0102: summary sale, not cash/GST/day book), simple Record payment (blocked while one is UNKNOWN), wholesale auto-fill,
bill-list remarks, line cost in every unit, open bill after post (`dsb:open-bill-after-post`).

## Full audit 22 Dec (owner: "full-time app, secured for long use")

Live: #281–#289 (app 1ee7145, 23 Dec; #288 search during a sync + queued work, #289 build-tool advisories that blocked deploys + search/New Bill/Expenses offline fixes). Sound: no direct write right on any bill/payment/stock table; every money function checks the role; RLS on all tables; no secrets, names or bills in the PUBLIC repo, its logs or artifacts (but the two weekly restore proofs printed the shop's TOTALS in public logs until 23 Dec: compared now, never printed; the 24 old logs deleted); nightly backups all green.

- #285 (MIG 0103 `dbguard`): AI new items saved in one tap; item photos backed up nightly; readable export takes every
  table; scheduled jobs kept on (GitHub stops them after 60 idle days); Sign out = this phone only, and neither it nor Reset
  reads a closed phone store as "nothing unsent"; no API role can TRUNCATE; space gauge; shop page security headers.
- #286 (MIG 0104 `billscan`; no paid AI key): Scan bill → draft with status `scan` → a Claude session with the AI key reads it
  (skill `read-bills`) → same draft in New Bill. Supplier cleared after every post. Online shop form locked until loaded.
- #287 (owner, 22 Dec: search lags, Items looks old): Home search answers in place from the device copy
  (`fullSync` meta = one complete sync of this shop; display only, never for posting); an item opens as a sheet (Back closes
  it); Items list like old DSB. On-demand bundle limit 390 → 400 KiB (398.8 used after `iceberg-js` was left out, `lib/notUsed.ts`: trim before the next feature), first load still 220 KiB. Matched items' stock and price are confirmed with the server; if it does not answer in 3 s the copy's age is shown. Same PR, live bugs found by the audit: App re-rendered every 30 s and rebuilt inline routes, so Stock close lost typed counts (now fixed routes + counts kept on the phone, `dsb-stock-close-draft:<shop>`); a bill posted between counting and posting could be recorded as SOLD (each count keeps the stock figure AND row stamp `updated_at` it was made against; held back when either moved; stock is re-read before posting; posted lines are cleared from the stored draft itself); damaged without a count was dropped silently; a server change woke the sync inside the pull's 1 s cut-off, so the phone missed it for 30 s (wake-ups now wait 1.2 s) and a just-created item was "unavailable" in Edit/Repeat bill (server asked first); returning to the app closed Stock adjust (a confirmed session is re-checked in place); floating photo off-screen after turning the phone; per-kg guess from names like "10g x 24"; a shop change while the app was closed kept the old shop's sync cursors (`cursorShop`). Owner's recording of the old version (cursor lost when Home rebuilt itself; a phone suggestion did nothing) is now `home-search.spec.ts`; the late "Recover old data" notice sits below the search box. New items are announced to search as soon as they are saved, before the slower tables; until that sync ends a missing stock/price is blank, never 0 (`incomplete`; the Items list, opened offline after a broken-off sync, still shows 0 beside its saved-copy note); an open search follows price changes; an entry queued during a running sync is sent right after it (`sendQueued`), not at the next 30 s cycle; of the server's answer and this phone's stock row the newer (`updated_at`) is shown (a failed re-check brought an older 0 back); New Bill unlocks when its date question gets no answer (signal drop or 3 s), and without the server every new entry is dated by the latest of the page's, the last sync's and the phone's date (`lib/businessDay.ts`; the last sync's alone put an old date on it). #290 `claude/offline-date`: same rule for Sales POS (kept yesterday's date when left open; asks again after a minute), Returns (used the last sync's date even online) and Stock adjust; a customer payment retried after a lost answer keeps its first date, or the server refuses it. #292 (`claude/overnight-dates`): Suppliers, Customers, Expenses, New Bill, Openings and Stock close left open overnight ask the shop's date again when the phone wakes or every 30 s once its day has passed theirs (`useNewDay`); a typed date, a frozen retry and a bill already begun keep theirs (the blank form after that bill moves on); a phone already ahead of the shop's day never decides; #293 (`claude/new-bill-weak-signal`): signal bars but no data left New Bill a blank page; Purchases now opens it on the phone's own identity after 1.5 s, the form loads the device copy after 3 s and works as offline (bill saved here, posted once by the sync) until the server answers (asked every 10 s); a sign-in over an hour old that cannot be renewed (offline or no answer) no longer counts as signed out: `getSession` returns the one kept on the device, so offline work opens at any time, and a REST request that would go out with the public key alone while someone is signed in is refused on the device (`keepaliveFetch`); `sw.js` opens the saved app when a page load gets no answer in 3 s (a late new page is kept only with all its files); a revoked phone is asked about again after a start without internet and is no longer missed when the two start-up checks overlap, and a revoked phone or removed member loses the cached membership; signing out works with an old sign-in and no internet; a request the API refuses because its clock is a tick behind is sent once more (`keepaliveFetch`), and Expenses, Openings, Stock adjust and Stock close keep asking for their shop and date (`useAsk`): one failed read on opening left their Post button dead until a reload; accepted: a phone clock a day ahead without a server answer); a missing sale price says so at once offline; the leave warning drops with the "saved" message. `claude/trim-app`: Day Book, Profit, Reports, Sales history, Online shop, Orders, Customers, Suppliers, Settings, Team and Devices read once when opened and stayed empty after one lost answer: `useLoad` asks again (5 s, then up to 30 s, at once when back online; a refusal is final) and drops late answers (Day Book and Profit could show one day's or period's figures under another). Its message is the page's own line: never pass it an action's message state (a retry wiped "Invariant check: FAIL" and a failed hand-over). Sales history shows and compares day totals only under their own date. Suppliers: an older bills answer never replaces a newer one (a bill just paid could show as due again). Left out of the build, `lib/notUsed.ts`: passkeys, crypto-wallet sign-in, Edge Functions (use any of them → remove its alias in `vite.config.ts` first). Bundle 397.8 KB; on-demand limit 400 → 420 KiB (owner, 23 Dec), first load still 220 KiB; a build without `VITE_SUPABASE_URL` drops the whole library and measures 50 KB too small. #293 `aea042e` and #294 `f8f999a` live 23 Dec. Bill photos are read every 4 h by the scheduled task "Read waiting bill photos" (environment `dsb-pro`, drafts only; first run 23 Dec refused a scan that held three bills). `claude/faster-entry` (owner, 23 Dec): a typed line total that no whole-paise rate makes stands when that rate is within 1% (`wantPaise`, `closeEnough`); `billTotals` makes the saved bill come to exactly the typed amounts: the bill's rupee rounding when that is enough, else rates one paisa up and the exact excess as bill discount (not a charge: a purchase return leaves charges out). Always send its `lines` and `discountPaise` together. Accepted: the server keeps no mark of that rounding, so an edited or repeated bill shows it as a typed discount, with a note to check it (retyping the total or removing the item would take it twice). One item search rule for Items, New Bill and POS (`itemMatcher` in core: words in any order, "70 gm" = "70gm", "5 kg" never finds "25 kg"; Enter picks the only match only when every number typed is in its name). New Bill mic uses Quick Bill's reader (`purchaseVoice.ts`; a size in the name is never the quantity; unsure = no figure filled). "Last ₹x" is one tap, never filled by itself, only for the same unit holding the same count. Finished lines fold when the next is started, unless opened by hand, the cost change asks for a sale price, or the item has none. #295 `2d277f6` live 23 Dec. `claude/ledger-design` (owner, 24 Dec, old-DSB Daily Ledger; no migration, no change to how a payment is recorded): Suppliers and Customers are one page style: `LedgerOverview` (paid/received today = the day book's NET figures, owed = positive balances only; payments by period and direction, a day's total only once all of its rows are read; a cashier gets only the receivable and what customers paid), `OwedList` (biggest first; nothing due folded; "Last paid: Never" only when every payment was read), `SupplierBillCards` (items, balance, payments per bill), Back closes the popup, messages show inside the open popup, payments still on the phone are announced above the figures. The old allocate table shows only for a draft saved by the older form. What an action says is cleared when another party is opened, and one that ends later names its party; an amount typed for one customer never waits in another's form, and a customer being created never replaces a popup opened meanwhile. Advances and warnings are never inside "Nothing due". A printed customer statement was blank (a print rule for the supplier popup hid it). Customers, supplier bills/payments and customer balances are read in pages (one read stopped at 1000 rows without saying so). The health box is quiet on the ledger pages too (a FAILED check still shows). Class names in a lazy page's CSS stay loaded for other pages: check they are unused first (`.bill-card` is New Bill's). Never: inline route components in App.tsx; `takeParam('edit')` on the purchase form (it is the bill id).
- Capacity (told to the owner 24 Dec, free plans assumed): photo storage and the nightly backup's re-download of every photo hit their limits before the database does (500 MB ≈ 10 months at 100 sales a day); incremental photo backup + limit warnings offered, not approved. Weekly restore proof: the 14 and 21 Dec failures were its made-up fixture (fixed in #285), the real data restored; check the 29 Dec runs. Open for the owner: backups to keep (never pruned); repo private or not (private = 2,000 free CI minutes a month, then
  the backup stops); Supabase password length, open sign-up, MFA, plan; paper copy of the age key.

## K programme (research `reports/Kirana billing app gap research.md`, on branch ccr-7b9faef8-gjg110)

Quick Bill Q1–Q9 done 4 Dec (#209–#214, MIG 0087): `docs/QUICK_BILL_DESIGN.md`.
Done 5 Dec: Q10 #216, Q11 #217, Q12 #218, Q13 #219, K1+K3a #220, K3b/c #221, K2 #223, K4 #224, K5 #225,
K6 DPDP erase #227 (MIG 0090), K7 expiry #229 (MIG 0091), U3 #228, U2 #230, U1 #231.
K8 GSTR-1 #233 (MIG 0092), U4 unit prices #234, U6 bill unit toggle #235, U5 cost-change prompt #236. U7 new pack item #238, K9 voice EN/हि #239, K10 reorder #240, K11 repack #241 (MIG 0093).
UX batch 6 Dec: #243 cost per pack + per small unit, #244 all-unit sale prices/learned unit chips/inline bill photo/bill-line small-unit price/'Items Price Desk', #245 price desk = price links (✎ none) + legacy-import e2e fix (aborted stale request), #246 simple New Bill (⚡ Batch own screen; Discount/GST behind one tap, auto-shown when non-zero). #248 Quick bill (MIG 0094): total-only bill posts to supplier ledger now (no lines, charge 'Items pending'), items later via edit; #250 (MIG 0095) owner reversal: itemized total becomes the bill total (paper-total prompt warns); #251 Price Desk card: ✎ header, photo, stock, retail/wholesale profit. #253 (18 Dec) Hindi mic words, "4 kg 500", pack-or-loose choice, startup trim to ~210/220 KB (TOTAL limit 390 KB since 19 Dec, ~380 used); #254 unsure → pick list of every related item (1 L + 250 ml bottles). Price rule (owner 18 Dec): "59 rupaye kilo"/"@59/kg" = typed rate, "total/kul/= 265"/"265 ka" after a qty = exact line total (ceil price + paise discount), bare number at entry end = ask; owner/manager only; POS posts manual + list snapshot + below-cost confirm; "₹N" after a qty not used as a rate (refused); golden case 'sugar 2kg 58rs' now =₹58 by decision. #256 perf fix (no-price panel reads device copy). Saved names #257 (MIG 0096 itemalias, live 18 Dec): one item per name, never another item's name, letters only; Quick Bill "Remember" after a did-you-mean pick; whole phrase only, tie with a real name → pick list; #261 "Saved names (N)" list with Forget. #263 missed-phrase log (this phone, Missed words → Copy/Clear). Mic: Quick Bill listens until Stop, pause = comma (whole-word repeat dedupe), bar fills on Stop, never auto-adds. Next: teach words from the owner's Missed words list. Online only; GST blind until itemized. Stock close (MIG 0102 stockclose, live 19 Dec; docs/STOCK_CLOSE_PLAN.md): shelf count before billing → one summary sale (no cash/GST/day book, in profit) + damaged/found adjustments; catch-up now, then month ends. Repack cost = FIFO of the bulk used (MIG 0101 repackfifo, live 19 Dec; old repacks keep their snapshot; fifo_events shared with profit_line_costs; snapshot frozen: a later void, backdated/offline sale or same-day purchase can make report COGS differ by qty × layer gap; an estimated part counts as known cost). Risks: K9 Hindi names need aliases; K10 no supplier grouping/min_stock.
(typed-name Title Case broke exact-name sync matching). New export table → add to scripts/export-tables.json. AI Entries (`docs/AI_ENTRIES_DESIGN.md`): AI1 MIG 0097 `aientries` merged #258 (ai_keys sha256 via header x-dsb-ai-key, 90 d, 1/shop; 60 calls/min; versioned purchase_drafts/lines). AI2 UI: 'AI drafts' card at top of New Bill → 'Open in New Bill' turns the draft into a normal saved draft (clientId = draft id, so post_purchase_v2 posts once; unknown item/unit = blank, short delivery = received qty + note, cash mark = note only), owner's next visit links posted bills (link_purchase_draft); Settings → AI entries key (shown once). Owner 18 Dec: saved drafts moved to top; a new bill starts with NO supplier. AI3: `scripts/ai-entry.mjs` (header key, ai_* only; workflow §10). Next: owner creates key → saved as network secret → 12 bills (14–18 Dec). AI4 photo: MIG 0098 `aiphoto` (purchase_draft_photos, ai_draft_photo, owner purchase_draft_photo; not exported) → photo rides into New Bill. AI5 learning: MIG 0099 `ailearn` (ai_hints owner-taught notes + ai_learned = hints + posted draft → party/items; not exported); 0100 `ailearnedit`: learning follows bill edits (replaced_by_id). **NEXT (24 Dec, owner: handwritten bills stop on every second bill): MIG 0105 `billnames`, #297, live 24 Dec** — supplier + item names given while scanning (or later, without a new photo); an unreadable name is a `name_unclear` line with its strip of the photo, never a refusal (design §12). Release order: pause the scheduled reading task "Read waiting bill photos" → merge → live preflight shows ONLY `billnames` → apply → deploy the app → phones reopened → task on again. In between, the old app would show such a line as an empty row. The reader sends `scan_note` as it read it; the server refuses a reading older than the owner's names. **THEN (24 Dec, owner: old DSB screens are simpler and better looking): old DSB layout on every page, branch `claude/old-dsb-design`, no migration, owner approved merge + deploy 24 Dec; ledger pages like old DSB = #296, merged 24 Dec** — `docs/OLD_DSB_DESIGN_AUDIT.md` lists every page compared and what changed; `PageHead` = back arrow + title on every tool page, `.half` = two fields side by side, `.row-cards` = tables as cards on a phone. Also fixes a wrong figure that is LIVE until then: Profit "All Time" (and Reports over ~1,000 days) lost the newest days because one answer stops at 1,000 rows (expenses too low, profit too high); `getDayBook` now asks in parts of 900 days. Invoice popup: own errors shown inside, dues read again on opening and for the image, "Paid in full" only when the money on the invoice covers it. A note inside a folding row has its own ⓘ.
