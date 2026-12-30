# 0116 lowstock: self-review

**What was wrong.** `get_low_stock_report` went through the whole stock once for every item since 0110 (26 Dec, billing groups). 10,000 items: 20 seconds; the
server stops at 8. Home's "Low stock" tile said it could not be read, and the Reports page, which asks for nine things at once, showed an error instead of its figures. With a few hundred items it
takes milliseconds, so nobody saw it. Found by the speed check of #315, which was red on main too (30 Dec 01:05).

**What could go wrong, silent things first.** A wrong list: an item that is low and not said, or a group counted twice. Nothing is written; stock, bills and ledgers are not touched.

1. **Every state.** No stock row, a group without items, an item that left its group uncounted, switched off or deleted items, another shop of the business.
   Old and new compared on three random shops (1,200 items, 40 groups, a second shop, holes in the stock): 0 rows differ, same order.
2. **Every place.** The same pattern looked for in all functions, and all functions that only read timed with 10,000 items, 20 groups of 100 and 100,000 bills: this one 20.4 s,
   the full export 3.7 s, everything else under 0.2 s.
3. **Old versions.** Same name, arguments and columns: the app of yesterday works with it, and the app of today without it.
4. **Who may do it.** Unchanged: owner and manager, own shops (`phase6_assert_report_access`, `phase3_assert_shop`); a stranger not. The upgrade refuses an open right.
5. **Two at once**, 7. **Money**, 10. **Dates**: n/a, it only reads.
6. **When it fails.** As before: the tile says so and the rest of Home stays.
7. **Odd input.** Another business's shop: refused.
8. **Whole lists.** 21 ms with 10,000 items.
9. **Build.** No app file changes. `navigation-baseline.spec` now fails on any failed request of the whole run and names it: without 0116 red every time (16 refused requests in a short run), with it green.
10. **Words match facts.** Checked against the numbers above.

**Proven.** `remaining_low_stock_speed.sql` 9 checks (without 0116 it stops at the time limit); all 105 database files; upgrade on a copy of live: applied, no-op, changed receipt, open right and
an older body refused.
