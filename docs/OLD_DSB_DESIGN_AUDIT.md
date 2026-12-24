# Old DSB design audit (owner, 24 Dec 2026)

Every old DSB page, tab and popup (46) and every Pro route (28) + popups (17) photographed at 390 px with the same sample shop and compared.
Rule: take the old look where it is simpler or shows more; keep every Pro function. "Keep" = Pro is already the same or better.

Status: every row below is built (24 Dec 2026, branch `claude/old-dsb-design`); not live until its own release.

## Better in old DSB → change

| Screen               | What old DSB does better                                                                                      | Change in Pro                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Home                 | Figures sit left under their label; no box around the page; the page starts with search and tiles             | No outer box, figures left, one title row; Quick Bill/Calculator/Price Desk/Search/Sync go into Tools |
| Home                 | Recent bills show Credit/Partial/Paid and how much is paid                                                    | Status and paid bar on each bill                                                                      |
| Home                 | "Payment Due" red strip; "This month by party"                                                                | Both back                                                                                             |
| Bills                | Status word on each bill, paid bar, "21 Dec 2026"                                                             | Same; words Credit/Partial/Paid                                                                       |
| Bill popup           | Supplier first, then date; actions in a fixed order                                                           | "Tap to copy" is unreadable on blue; remarks above the rarely used actions                            |
| Sales                | Customer first, green edge, Cash/Credit/Partial/Paid, paid bar                                                | Same cards; "FINALIZED" and the Language box go                                                       |
| Invoice popup        | Green band: number, customer, date, total, status; payments; Receivable; Record Payment, Share, Print, Return | Same                                                                                                  |
| Orders               | One card per order: customer, total, items, delivery slot                                                     | Card instead of one bold run-on line; order opens as a popup                                          |
| Day Book             | The day's bills, invoices, payments and expenses under the tiles                                              | Lists back                                                                                            |
| Profit               | Margin, expenses by category, best-selling items                                                              | Back                                                                                                  |
| Record payment       | One title, two short rows, one blue button                                                                    | Title once, Amount/Mode side by side, blue full-width button                                          |
| Bulk Pay             | Opens ready to fill                                                                                           | No second tap                                                                                         |
| New party / customer | A popup                                                                                                       | Popup instead of a form at the end of the page                                                        |
| Expense              | A short popup                                                                                                 | Amount/Mode side by side, dates as "24 Dec 2026"                                                      |
| Item popup           | Blue chart, coloured bars                                                                                     | Charts in the app's colours                                                                           |

## Untidy in Pro (old DSB has no such page) → one look

Back arrow + title in one row on every page (`PageHead`; before: "← Home" link above, "Home" link beside, or nothing): Returns, Stock adjust, Stock close,
Opening balances, Expenses, Reports, Settings, Sync, Search, Audit log, Online shop, Team, Devices. Stock close: Counted/Damaged side by
side in a card per item. Audit log, Devices, Team, Opening balances: cards and full-width boxes instead of a cut-off table and bullet lists.

## Keep

Ledger page, party and customer popups (#296), Items list, New Bill, POS checkout, Quick Bill, Calculator, Price Desk, Stock report,
order statuses, reminders, batch entry. Old DSB's Recycle Bin, Export/Import Excel and Reset Device are not brought back: Pro voids instead
of deleting, and has backup and recovery.

Left out on purpose: the item count on a bill's card (one more read of every bill for a number nobody acts on).

## Wrong, not just ugly (found on the way)

- POS list: "72 Bag in stock" for 72 **Pkt** (the count is in the small unit, the word was the big one).
