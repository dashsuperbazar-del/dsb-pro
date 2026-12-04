# Quick Bill + Calculator in DSB Pro — agreed design (draft, 4 Dec 2026)

Status: PLAN ONLY. No code until the owner says "start". No migration in any packet.
Order: QB2 (held-cart typed lines) → QB1 (Quick Bill + Calculator screens) → QB3 (item CSV export).

## Rule zero
Quick Bill / Calculator only BUILD a cart. Checkout = existing POS checkout (Cash/UPI, Received/Change,
offline outbox). No new money path.

## Questions and answers

| # | Question | Answer / what I build |
|---|---|---|
| 1 | Quick carts show in POS held list → two people edit one bill | Tag `source:'quick'`, hide from POS held list. |
| 2 | Last tap lost if app killed | Save 300 ms after change + flush on app hidden / pagehide. |
| 3 | "Misc" typed lines and GST | Follow 0070: typed name, price, GST %. Owner/manager only; hidden for cashier. |
| 4 | Export cost per kg vs per pack | Cost and price per SELLING unit. Header `v,name,unit,price,cost,gst,sku`, v=1, one row per priced unit, cost only if owner ticks it. |
| 5 | Repeat last bill offline | Label "Repeat this device's last bill" when offline. |
| 6 | Calculator parser not reachable | Owner sent source + tests; port to `packages/core` using paise. |
| 7 | Typed lines exist? | Yes (0070). QB2 carries them through held carts. |
| 8 | "₹20 of rice" | Qty = amount ÷ rate, rounded DOWN to item step (1 g / 1 ml / whole pc) → line ≤ ₹20. Not a typed price. Line shows "≈ ₹20 → 0.166 kg = ₹19.92". |
| 9 | Rounding | Keep DSB Pro's existing round-off everywhere. No "always round up" now. |
| 10 | Where icons go | Calculator + Quick Bill icons in top bar on every tab; on Home next to "Overview". Also a POS ⇄ Quick switch. No 6th bottom tab, no floating button. |
| 11 | Full-screen menus with ← | Only the new screens now. Phone back = ←. Half-filled screen asks "Discard?". Whole-app conversion = separate later packet. |
| 12 | Calculator scope | Keypad, tape (Add/Sub/Undo), history, memory MC/MR/M+/M−, GST 5/12/18/28, +GST/−GST, "To bill". No "Customize keys". |
| 13 | Item tiles | Calculator style: name, grey rate/unit, 3 columns, tap = pick, hold = add at last qty. |
| 14 | Keys | Act on pointerdown, 10 ms vibrate, ignore pointerup/click, no double fire. |
| 15 | 3 parallel bills | Bill 1/2/3 chips, each a quick-tagged held cart. |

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
