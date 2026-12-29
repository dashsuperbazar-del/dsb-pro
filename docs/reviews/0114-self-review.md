# Self-review: 0114 aierrmask (#313)

What it is for: whoever holds the shop's AI key got the database's own error text (columns, rules, casts; F1, CWE-209).
First written by another session on 28 Dec, looked at again on 29 Dec and rewritten where it did harm.

## What was wrong with the first version

It answered every unforeseen error with "something went wrong, please try again". Claude corrects its drafts by these texts.
Of 12 kinds of faulty draft, 11 lost their reason, and were told to try again what can never pass: such a bill stays unread.
No test covered it. Also `set_sale_prices` told the app to resend a price that is too large for any bill.

## What changes

1. `dsb_draft_text | number | id | day | yes`: every field of a draft is checked by name before it is written.
2. `dsb_draft_lines`, `ai_draft_upsert` use them. `ai_draft_photo`: an empty photo and one that is no base64 are named.
3. `dsb_client_error`, in all ten functions of the AI key: our own words pass, the rest goes to the log; the caller gets `DSB_BUSY` (worth sending
   again) or `DSB_INTERNAL` with the code.
4. `bill_date` as YYYY-MM-DD only.
5. `set_sale_prices`: a figure that can never be a price answers `invalid price`.
6. `read-bills` skill and `ai-entry.mjs`: a rate goes along only when quantity x rate is exactly the amount; what to do with each answer.

## Silent data corruption, security, sync (looked at first)

- A wrong amount: a rounded rate is multiplied by the app, 1000 for 3,333.00 becomes 3,330.00. Closed by 6; the server's text says the same.
- A wrong day in the books: the server reads "05/12/2026" as 12 May and says nothing. Closed by 4.
- Nothing is rounded for the reader but the quantity, to the six decimals the column always kept.
- No table, row, posted bill, stock or balance is touched. Drafts only.
- The helpers cannot be called from outside; the values in a message are the caller's own, cut short.

## The checks

1. **Every state.** New draft, a waiting scan refused, filled and corrected again (every field compared), opened by the owner, sent twice.
2. **Every place.** `dsb_draft_lines` is shared with the phone's own reader: `remaining_own_reader` passes; the reviewer sent 2,590 outputs of the real
   reader through both versions, all the same. The app reads four texts of `set_sale_prices` (`isPermanentPriceError`): all four still arrive.
3. **Old versions.** Same names, arguments and answers. A copy of live (0113 with receipts): only `needs_aierrmask` open, applied, no-op, five tampers refused.
4. **Who may do it.** None of the helpers for anon or staff; the ten functions keep their rights; another business's supplier is refused.
5. **Two at once.** Two sends of one new draft at the same moment: both get the same id, one draft kept.
6. **When it fails.** Every fault names the field. A table broken on purpose under each of the ten: only a code comes out. A time limit is not caught by any
   function: PostgREST answers HTTP 500 without names, and the skill says to send again.
7. **Money and quantity.** By hand: 3 for 350.00 is 116.666 each. As 11667 it would be 350.01: the script refuses it. As 0 with 35000 the line is 350.00.
8. **Odd input.** 20 junk values in 21 fields (420 drafts), 81 calls of the functions that take text: always our words, always the field.
9. **Whole lists.** 1 to 200 lines as before.
10. **Dates.** `post_quick_purchase`, `post_purchase_v2` and `edit_purchase_bill` read `business_date` in the same loose way. Every day the app sends comes from a date box
    or from the server, both YYYY-MM-DD, so no screen reaches it. Left for the next packet that re-creates them; written in STATE.md.
11. **Build and size.** No app code. `types.ts` made from the migrated database. 103 database files, 2,891 checks.
12. **Words match facts.** Numbers above are from the runs of 29 Dec. Not live until the ledger row says so.

## Against live

5,000 random drafts, new ones and corrections, half of the runs with mistakes, through the functions of 0113 and of 0114 in one database. Every draft both take
is kept the same, field by field (2,106). 880 are taken only now (a rate as `14000.0`, a blank date). 47 only by live: a date as 05/12/2026, a quantity as the text "1e2",
an item's units as plain text (live dropped them unsaid). Also refused now, with a reason: ".5", "+5", `paid_cash_marked` as 1 or "yes", 2026-1-5, a day before 2000.

## Broken on purpose

17 changes to the migration, one at a time (a field not saved, two decimals for six, a future date, another business's supplier, raw text from each handler, no log line):
each one fails a test. In the first round 12 of them had passed.

## Known, not changed

- A bad uuid as an argument, a NUL character or a GET is answered by PostgREST before the function runs: generic text, no names of ours.
- A misspelt key in a draft (`bill_Date`) is ignored without a word, as on live.
