# Quick Bill + Calculator in DSB Pro — agreed design (draft, 4 Dec 2026)

Status: PLAN ONLY. No code until the owner says "start". No migration in any packet.
Order: QB2 (held-cart typed lines) → QB1 (Quick Bill + Calculator screens) → QB3 (item CSV export).

## Rule zero

Quick Bill / Calculator only BUILD a cart. Checkout = existing POS checkout (Cash/UPI, Received/Change,
offline outbox). No new money path.

## Questions and answers

| #   | Question                                                     | Answer / what I build                                                                                                                                |
| --- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Quick carts show in POS held list → two people edit one bill | Tag `source:'quick'`, hide from POS held list.                                                                                                       |
| 2   | Last tap lost if app killed                                  | Save 300 ms after change + flush on app hidden / pagehide.                                                                                           |
| 3   | "Misc" typed lines and GST                                   | Follow 0070: typed name, price, GST %. Owner/manager only; hidden for cashier.                                                                       |
| 4   | Export cost per kg vs per pack                               | Cost and price per SELLING unit. Header `v,name,unit,price,cost,gst,sku`, v=1, one row per priced unit, cost only if owner ticks it.                 |
| 5   | Repeat last bill offline                                     | Label "Repeat this device's last bill" when offline.                                                                                                 |
| 6   | Calculator parser not reachable                              | Owner sent source + tests; port to `packages/core` using paise.                                                                                      |
| 7   | Typed lines exist?                                           | Yes (0070). QB2 carries them through held carts.                                                                                                     |
| 8   | "₹20 of rice"                                                | Qty = amount ÷ rate, rounded DOWN to item step (1 g / 1 ml / whole pc) → line ≤ ₹20. Not a typed price. Line shows "≈ ₹20 → 0.166 kg = ₹19.92".      |
| 9   | Rounding                                                     | Keep DSB Pro's existing round-off everywhere. No "always round up" now.                                                                              |
| 10  | Where icons go                                               | Calculator + Quick Bill icons in top bar on every tab; on Home next to "Overview". Also a POS ⇄ Quick switch. No 6th bottom tab, no floating button. |
| 11  | Full-screen menus with ←                                     | Only the new screens now. Phone back = ←. Half-filled screen asks "Discard?". Whole-app conversion = separate later packet.                          |
| 12  | Calculator scope                                             | Keypad, tape (Add/Sub/Undo), history, memory MC/MR/M+/M−, GST 5/12/18/28, +GST/−GST, "To bill". No "Customize keys".                                 |
| 13  | Item tiles                                                   | Calculator style: name, grey rate/unit, 3 columns, tap = pick, hold = add at last qty.                                                               |
| 14  | Keys                                                         | Act on pointerdown, 10 ms vibrate, ignore pointerup/click, no double fire.                                                                           |
| 15  | 3 parallel bills                                             | Bill 1/2/3 chips, each a quick-tagged held cart.                                                                                                     |

## Open (needs owner)

- A. DECIDED: Quick Bill + Calculator (icons, POS ⇄ Quick switch, Home tile) are hidden from cashier/staff logins.
  Staff bill only through the normal POS. Owner/manager see everything.
- C. DECIDED: Quick Bill drafts (Bill 1/2/3) stay on the device that made them; never synced or shown on other
  devices. Only the confirmed sale (via POS checkout) syncs, as today. Verify at build: held carts must be local-only;
  if they sync, quick-tagged carts are excluded from sync.
- B. Item-list changes for new shops: owner to send.

## Tests / gates

Parser, keypad reducer, held-cart mapping (old records still valid), CSV export unit tests; QB total == POS total
(kg/pc/dz, GST incl/excl, discount, typed line); "₹X of" never > ₹X for rates 1–2000, amounts 5–500;
e2e: QB → Charge → POS → sale in history; offline; killed mid-bill. Bundle gate (lazy chunk). One green CI run.

## B. Item list + Price Desk (owner input 4 Dec, plan only)

Facts found in code: `item_prices` already keeps retail/wholesale/mrp/cost_last per unit level 1–3 with dated history
(old rows closed, never overwritten); `items.image_path` + private `item-images` bucket (150 KB); `item_barcodes`;
`PriceHistory` + `DemandChart` exist (I08 done); cost hidden from staff (0041).

B1 Calculator "Items" sheet = read-only simple view of DSB items: name · unit · retail · wholesale · stock · tap → Price Desk item page.
B2 Bill-wide Retail | Wholesale switch next to "Repeat last bill" (Quick Bill and POS). Switch re-prices every catalog
line from `item_prices` of that kind; typed lines untouched; item with no wholesale price falls back to retail and is marked.
B3 Price Desk (owner/manager only — shows cost):

- List: every item with last buy cost per unit, retail, wholesale, margin %. Filter chip "Missing sale price (n)" first
  (new items from purchase bills land here). Each row lets you type retail/wholesale per unit (pc/pkt/dz…) inline, Save all.
- Item page (full screen, ←): photo, barcodes (scan/add), units; buy history sorted (date, supplier, qty, cost/unit);
  sale prices per kind/unit with history; margin % and markup % on each; below-cost warning; price trend chart (12 months),
  cost vs sale lines; demand chart; avg/min/max cost, last change, days of stock. Charts: tap/drag shows date+price,
  horizontal scroll, table view under each chart. Charts appear once ≥3 data points.
- Price change = new dated item_prices row (history kept, sync-safe: server time wins order, nothing overwritten).
  Risks: wrong margin if cost unit ≠ sale unit (always convert via unit factors, test it); two devices editing a price
  (both kept as dated rows, newest effective wins, shown in history); photo size (compress to webp ≤150 KB on device).
  Packets: B2 (UI) → B3 list + inline prices → B3 item page/charts → B1. Migration only if a bulk-price RPC is needed (decide at build).

### B decisions (owner, 4 Dec)

1. Profit % on LAST buy cost (average shown beside it).
2. Small/big quantity = existing unit levels (pc/pkt/box); design only, no slabs.
3. Item with no sale price: anyone (staff too) may sell it at a typed price, ONLY for items with no price of that kind.
   Each such bill is flagged; owner/manager get a "To verify (n)" drop-down list (bill, item, typed price, who, when)
   with Verify / "Save as item price". Needs a server change (0070 limits typed prices to owner/manager) → migration packet.
   Risk: staff under-pricing — mitigated by flag list + item price capped by nothing, so verify list must be reviewed daily.
4. Retail | Wholesale switch in BOTH Quick Bill and POS.
5. Floor (owner "yes"): a staff typed price below the item's last buy cost (per that unit) is refused on the server.
   No cost known yet → allowed, still flagged. Owner/manager are not floored (warning only). Staff never see the cost
   number itself (0041); the refusal says "price too low, ask the owner".
6. Owner/manager below-cost sale: never blocked, but a confirm prompt ("Below cost ₹x — sell anyway?") AND the bill
   is flagged in "To verify". A manager's own flags can be verified only by the owner (no self-verify); the owner
   may verify their own.
