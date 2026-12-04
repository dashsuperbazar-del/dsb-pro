# Quick Bill · Calculator · Price Desk — FINAL BUILD PLAN v1 (4 Dec 2026)

Decisions (Q&A record): `docs/QUICK_BILL_DESIGN.md`. This file = how to build it. Verified against main 648d8b5.
Process: SINGLE_BUILDER_PLAN v2.0 (tests first → code → lint/typecheck/test/pgTAP → fresh review → PR → CI → merge
→ deploy). Owner standing approval: build/merge/deploy without asking; live migration only if preflight shows
exactly the expected group.

## 0. Resume protocol (session reset / context limit)

1. Read `docs/STATE.md` → section "Quick Bill programme" (packet table with status).
2. `git log origin/main -1`; open PRs; a packet is DONE only when merged AND deployed (migration: upgrade success).
3. Continue the first packet not DONE. Every packet is one PR from a fresh branch off main; commit + push often,
   so a reset never loses more than the uncommitted edit. Update the STATE row at each merge.

## 1. Facts found in code (no guessing)

- Held carts: Dexie `heldCarts`, local only (no outbox) → quick bills are device-only for free. Lines carry
  itemId/unitLevel/qty/priceKind/discountPaise only; claim/resume tokens exist.
- POS already has per-line `priceKind` retail|wholesale and a "no price → owner/manager types price" flow (2026-10-20).
- Server: typed price = `price_source 'manual'` + `overridden_by`, refused for staff with
  `DSB_PRICE_OVERRIDE_NOT_PERMITTED` in `phase4_post_sale_unlocked` (last re-issued in 0086). Free-text lines (0070)
  only on sale v2 path, owner/manager only. `audit_feed` view (owner/manager) already lists typed-price lines.
- Prices: `item_prices` kinds retail/wholesale/mrp/cost_last × unit_level 1–3, dated rows; `setItemPrice` adapter.
  Cost rows hidden from staff (0041). Photos: `items.image_path`, `uploadItemImage`, bucket 150 KB. `item_barcodes`.
  Charts: `PriceHistory`, `DemandChart` (I08). Purchase price history adapter `listItemPurchasePrices`.

## 2. Silent data-corruption risks first

| #   | Risk                                                                                                       | Guard                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Quick Bill total ≠ posted total                                                                            | QB uses POS pricing helpers; POS re-prices on resume; equivalence tests                                                                               |
| D2  | "₹X of" posts > ₹X                                                                                         | qty floored to item step; property test rates 1–2000 × amounts 5–500                                                                                  |
| D3  | Profit % wrong when buy unit ≠ sale unit                                                                   | one `costPerUnitLevel()` in core via unit factors; tests box/pc/kg/g                                                                                  |
| D4  | Calculator float errors (0.1+0.2) reach a bill                                                             | engine uses scaled BigInt decimals; "To bill" passes paise integers                                                                                   |
| D5  | Staff typed price OFFLINE can't be floor-checked (staff can't see cost) → refused at sync after cash taken | staff typed price requires ONLINE (owner approved 4 Dec); offline shows "connect to sell unpriced item". Owner/manager offline OK (flag made at sync) |
| D6  | Price edits from 2 devices overwrite                                                                       | each save = new dated `item_prices` row via `setItemPrice` (client_id idempotent); history shows both                                                 |
| D7  | Bill-wide Retail/Wholesale switch silently changes typed lines                                             | switch re-prices catalog lines only; line without that kind keeps price + "no wholesale" mark                                                         |
| D8  | Flag lost / self-verified                                                                                  | flags written by the server in the same transaction as the sale; manager cannot verify own flag                                                       |
| D9  | Quick draft lost on kill                                                                                   | Dexie save 300 ms + flush on hidden/pagehide; e2e kill test                                                                                           |

## 3. Packets (in order). UI = one green CI run; MIG = PR run + validate + live upgrade

| #   | Packet                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Type    | Main files                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Core engines: quick-add parser (paise), amount→qty floor, calculator engine (expr × ÷ − + %, tape, memory, GST ±), keypad reducer (pointerdown, repeat guard), `costPerUnitLevel`                                                                                                                                                                                                                                                                             | UI-less | `packages/core/src/quick/*`, `calc/*` + tests                                                                               |
| Q2  | Held carts: `source?:'quick'`, optional free-text line `{freeText,name,taxRateBp,unitPricePaise}`, POS held list hides quick, `resolveHeldCart` maps free text; bill-wide Retail/Wholesale switch in POS                                                                                                                                                                                                                                                      | UI      | `packages/sync/src/types.ts`, `heldCarts.ts`, `PosScreen.tsx`                                                               |
| Q3  | `FullScreenPage` (←, phone back via history, "Discard?" guard) + top-bar Quick/Calc icons (owner/manager only) + Home icons next to Overview                                                                                                                                                                                                                                                                                                                  | UI      | `components/FullScreenPage.tsx`, app shell                                                                                  |
| Q4  | Quick Bill screen: Bill 1/2/3, Repeat last bill (device), Retail/Wholesale chip, quick add, item tiles (tap/hold), keypad, tape lines, totals (existing round-off), Charge → POS resume; lazy chunk                                                                                                                                                                                                                                                           | UI      | `screens/QuickBillScreen.tsx`                                                                                               |
| Q5  | Calculator screen: keypad, tape Add/Sub/Undo, history, memory, GST chips, To bill (→ open quick bill as free-text line); history local per device                                                                                                                                                                                                                                                                                                             | UI      | `screens/CalculatorScreen.tsx`                                                                                              |
| Q6  | Items: Calculator "Items" sheet (simple list → item page); Inventory "Export items (CSV)" v1 `v,name,unit,price,cost,gst,sku`                                                                                                                                                                                                                                                                                                                                 | UI      | `lib/itemExport.ts`                                                                                                         |
| Q7  | Price Desk list: cost/retail/wholesale/margin per unit, "Missing sale price (n)" first, inline edit + Save all (sequential `setItemPrice`, per-row result)                                                                                                                                                                                                                                                                                                    | UI      | `screens/PriceDeskScreen.tsx`                                                                                               |
| Q8  | Item page: photo (compress webp ≤150 KB), barcodes (scan/add), units, buy history, sale-price history, margin/markup, below-cost warning, min/avg/max cost, days of stock, 12-month cost vs sale chart, demand chart; shared touch chart (drag tooltip, horizontal scroll, table under)                                                                                                                                                                       | UI      | `components/TouchChart.tsx`, `screens/ItemPriceScreen.tsx`                                                                  |
| Q9  | Migration 0087 `pricecheck`: staff typed price allowed only when item has no price of that kind/unit AND ≥ last cost per unit (`DSB_PRICE_BELOW_COST`, no number shown); table `sale_price_flags` (std columns, RLS, pgTAP) written by post-sale for every staff typed price and every owner/manager below-cost line; RPC `verify_price_flag(id, save_as_price bool)` (manager ≠ creator); "To verify (n)" drop-down; owner/manager below-cost confirm prompt | MIG     | `0087_price_check.sql`, re-issue `phase4_post_sale_unlocked` from 0086, inspector anchor, upgrade group wiring, types regen |

Order rationale: Q1 locks the money maths before UI; Q9 last because UI for flags needs Q7/Q8 pages, and it is the only
live DB change (shipped alone so preflight shows only `needs_pricecheck`).

## 4. Tests per packet (gate before PR)

Q1 unit: parser cases from Calculator file, floor property test, engine (precedence, %, GST add/remove, memory, undo),
unit-cost conversions. Q2: old held records still load; free-text mapping; quick hidden; switch re-prices; D7.
Q3: back button = ←; dirty guard. Q4 e2e: 3 bills, quick add, Charge → POS → sale in history equals QB total;
offline sale; kill mid-bill. Q5: To bill paise exact. Q6: CSV header/quoting/UTF-8, cost only when ticked, owner only.
Q7: missing filter, save all partial failure shown per row. Q8: chart tooltip values = table values; ≥3 points rule;
photo size. Q9 pgTAP: staff no-price typed OK; staff with existing price refused; below cost refused; owner below cost
allowed + flagged; manager self-verify refused; offline (sync path) staff typed refused online-only rule; RLS;
no client DELETE. Plus full `pnpm lint && pnpm typecheck && pnpm test`, pgTAP, bundle gate, e2e.

## 5. Owner phone checklist (after Q4, Q5, Q8, Q9)

Tap speed (1-1-1, 00), 3 bills, ₹20 of rice, Charge → print, offline sale, back button, price save, chart touch,
staff unpriced sale online/offline, To verify list.
