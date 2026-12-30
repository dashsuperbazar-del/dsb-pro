# 0116 lowstock: self-review

**What was wrong.** `get_low_stock_report` went through the whole stock once for every item since 0110 (26 Dec, billing groups). 10,000 items: 20 seconds; the
server stops at 8. Home's "Low stock" tile said it could not be read, and the Reports page, which asks for nine things at once, showed an error instead of its figures. With a few hundred items it
takes milliseconds, so nobody saw it. Found by the speed check of #315, which was red on main too (30 Dec 01:05).

**What could go wrong, silent things first.** A wrong list: an item that is low and not said, or a group counted twice. Nothing is written; stock, bills and ledgers are not touched.

- **1 Every state.** No stock row, a group without items, an item that left its group uncounted, switched off or deleted items, another shop of the business.
  Old and new compared on three random shops (1,200 items, 40 groups, a second shop, holes in the stock): 0 rows differ, same order.
- **2 Every place.** The same pattern looked for in all functions, and all functions that only read timed with 10,000 items, 20 groups of 100 and 100,000 bills: this one 20.4 s,
  the full export 3.7 s, everything else under 0.2 s.
- **3 Old versions.** Same name, arguments and columns: the app of yesterday works with it, and the app of today without it.
- **4 Who may do it.** Unchanged: whoever may see reports (owner, manager, accountant), every shop of the own business (`phase6_assert_report_access`, `phase3_assert_shop`); a stranger not. The upgrade refuses an open right.
- **5 Two at once, 7 Money, 10 Dates.** n/a: it only reads.
- **6 When it fails.** As before: the tile says so and the rest of Home stays.
- **8 Odd input.** Another business's shop: refused.
- **9 Whole lists.** 21 ms with 10,000 items, 138 ms with 50,000; 30 ms also before the server has counted its tables.
- **11 Build.** No app file changes. `navigation-baseline.spec` now fails on any failed request of the whole run and names it: without 0116 red every time (16 refused requests in a short run), with it green.
- **12 Words match facts.** Checked against the numbers above.

**Proven.** `remaining_low_stock_speed.sql` 12 checks (without 0116 it stops at the time limit, and so without `enable_nestloop`); all 105 database files; upgrade on a copy of live: applied, no-op, changed receipt, open right and
an older body refused.

## The fresh review (30 Dec)

480 comparisons of old and new on random shops (34,500 rows): no difference. Permissions and all states of the upgrade sound. Three findings, all taken:

- Tables the server had not counted yet (a first big import, a restore): still 4.6 to 6.7 s, because the plan went through the stock once per item again. Every test had
  counted first. Now `enable_nestloop` is off in this function, and the test asks before and after counting. The same test on every function that only reads found one more:
  the stock value, 5.1 s, now 0.04 s with the same answer (same setting, its text untouched).
- The speed check would have taken a repeated sign-in ("JWT issued at future", which the app sends again on purpose) for a fault. Left out.
- These notes said "owner and manager": accountants read it too, as before.

## Also: the limit of the till's search in the speed check

Red once (362 ms, limit 300) with the same app that had 257 an hour earlier. Playwright looks after 0, 100 and 350 ms, so what took 110 could count as 360. It is now timed inside the
page, on five openings, the middle one counts; the limit stays 300 ms. True value here: 52 to 62 ms; made twelve times slower on purpose: 1,133 ms, red.
