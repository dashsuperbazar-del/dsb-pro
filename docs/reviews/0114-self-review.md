# Self-review: 0114 aierrmask (#313)

What it is for: whoever holds the shop's AI key got the database's own error text (columns, rules, casts; F1, CWE-209).
First written by another session on 28 Dec, looked at again on 29 Dec and rewritten where it did harm.

## What was wrong with the first version

It answered every unforeseen error with "something went wrong, please try again". Claude corrects its drafts by these texts.
Of 12 kinds of faulty draft, 11 lost their reason, and were told to try again what can never pass: such a bill stays unread.
No test covered it. Also `set_sale_prices` told the app to resend a price that is too large for any bill.

## What changes

1. `dsb_draft_text | number | id | day | yes`: every field of a draft is checked by name before it is written.
2. `dsb_draft_lines`, `ai_draft_upsert`: use them. `ai_draft_photo`: a photo that is no base64 is named.
3. `dsb_client_error`: our own words pass, the rest goes to the log; the caller gets `DSB_BUSY` (worth sending again) or `DSB_INTERNAL` with the code.
4. `bill_date` as YYYY-MM-DD only.
5. `set_sale_prices`: a figure that can never be a price answers `invalid price`.
6. `read-bills` skill: what to do with each of the three answers.

## Silent data corruption, security, sync (looked at first)

- A wrong day in the books: the live server reads "05/12/2026" as 12 May and says nothing. Closed by 4.
- A number rounded on the way in: nothing is rounded for the reader but the quantity, to the six decimals the column always kept.
- No table, row, posted bill, stock or balance is touched. Drafts only.
- The helpers cannot be called from outside; the values in a message are the caller's own, cut short.

## The checks

1. **Every state.** New draft, correction of a draft, a waiting scan, opened by the owner, sent twice: `remaining_ai_entries`, `_bill_scans`, `_own_reader`, unchanged and passing.
2. **Every place.** `dsb_draft_lines` is shared with the phone's own reader (`fill_bill_scan`): `remaining_own_reader` 48 passes; the phone sends whole paise and a day it has
   checked itself. The app reads four texts of `set_sale_prices` (`isPermanentPriceError`): all four still arrive.
3. **Old versions.** Same names, arguments and answers. A copy of live (0113 with receipts): only `needs_aierrmask` open, applied, no-op, five tampers refused. A Claude session with the
   old skill reads the new texts as they are.
4. **Who may do it.** pgTAP: none of the helpers for anon or staff; the 7 functions of the AI key keep their rights.
5. **Two at once.** Two sends of one new draft at the same moment: both get the same id, one draft kept.
6. **When it fails.** Every fault names the field. Busy says "try again", unforeseen gives a code and the log has the text. A time limit is not caught here, PostgREST says so itself, without names.
7. **Money and quantity.** By hand: 3 for 35,000.00 is 11666.67 each; refused as 11666.666, kept as 3 x 116.67 = 35,000.00 (`printed_line_total_paise`). `14000.0` is taken, live refused it.
8. **Odd input.** 20 junk values in 21 fields, 420 drafts, and 81 calls of the other functions: always our words, always the field.
9. **Whole lists.** 1 to 200 lines as before.
10. **Dates.** No other function turns text from outside into a date, but `fill_bill_scan`, which gets the phone's own YYYY-MM-DD.
11. **Build and size.** No app code. `types.ts` made from the migrated database. 103 database files, 2,876 checks.
12. **Words match facts.** Numbers above are from the runs of 29 Dec. Not live until the ledger row says so.

## Against live

5,000 random drafts, half of them with mistakes, through the functions of 0113 and of 0114 in one database: every draft that both take is kept the same, field by field
(2,179); 858 are taken only now (`14000.0`, a blank date); 7 only by live (six dates as 05/12/2026, one quantity as the text "1e2"); every refusal has a reason.

## Seen failing first

On the version of 28 Dec: `remaining_ai_error_mask` stops at the missing helpers, 11 of 12 faulty drafts get no reason; `remaining_price_batch` 23 fails.
