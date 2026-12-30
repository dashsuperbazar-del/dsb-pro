# Self-review: run this on every change before a reviewer sees it

Why it exists (owner, 26 Dec 2026): Codex caught two faults in #304 that the builder and the builder's own reviewer
had both missed. All 105 faults Codex reported from #11 to #304 were then sorted by cause. The checks below are those
causes, most frequent first. A check is passed by **evidence**, never by "looks fine".

## How to run it

1. **Before code.** Write one line per thing the change adds or alters (a field, a state, a rule, a unit, a button).
2. **After code.** For each of those lines go through checks 1–12. Write the result in the PR under "Self-review":
   the test, query or picture that proves it, or "n/a" with the reason. An empty line is a failed check.
3. **Break it on purpose.** Every new test must be seen failing on the old code. A test that never failed proves nothing.
4. **Then the fresh reviewer.** Give it this file and the table, and ask for the case the table missed.
5. **When someone else finds a fault** (Codex, the reviewer, CI, the owner): name its check, search the whole app for
   the same cause, fix every hit, add the test, and add a line under "What slipped through". If no check covers it,
   add one. Two faults with one cause mean the check is too weak: turn it into an automated test.
6. **Code that interprets (a reader, a parser, voice, search).** Hand-picked examples prove only what the builder thought of.
   Generate thousands of random inputs with known answers, damage one figure in half of them, and list every answer that is
   wrong **without a warning**. For 0113 this found four causes after the fresh review was already fixed.
   Random inputs hold only the layouts the builder thought of. Keep the real ones too (the owner's bills stay out of the
   repo), run them after **every** change and compare the output line by line with the last one: two of four real bills
   got worse while 18,000 random ones got better. Then add the real layout to the generator.
   After a review, put its layouts into the generator **before** fixing them: with the ten of the third review in it, the
   random bills found seven more of the same kind.
   Two parts that hand a figure to each other (reader, draft, New Bill) need one test over **every form** it can come in, with the
   quantity in stock and the money as the answer. That test found a fault which the review of each part had missed.
   A new warning is a change like any other: count how often it stands on a **correct** bill (it was 1 in 13).
   "It adds up" is a reason, not a proof. Wherever the program puts another figure in place of the one it read (a cut, a repair, a
   second reading), the draft names both figures. Naming them took the silent faults on 7,500 damaged bills from 111 to 40 (live version: 280).
   A rule taken from one real paper is tried on every other way to write a bill before it counts: `reader/ways.test.ts` holds 18 of them,
   `reader/mixes.test.ts` mixes every line, column, foot and head at random. Before a push such a mix also runs against the live version: "worse
   than live" is looked at bill by bill. Three rounds of picking layouts by hand each left one out; the mix found them all, and two old faults.
   A repair is a change like any other: the second review found its worst fault in a repair of the first.
   Give the random input **what the shop has**: items, past prices, remembered writing. All bills before 30 Dec were read by a shop
   without any item, so nothing measured whether the right one was found; with 10,000 items the live reader found 2 of 40 clear lines.
   And give the shop **items that are nearly the same**: loose, 1 kg and 500 g at almost one price, "10", "Rs 10" and "10/-", and damage a
   sign of the name or size, not only of a figure. The second review of 30 Dec did, and mine was wrong without a word 57 times where the
   live version was 12 times. One rule ended nearly all of it: **every figure and word of a line must be accounted for** (name, count, price),
   else the line is shown beside the paper. Ask that of any code that interprets, before asking whether its answer looks likely.

## The checks

**1. Every state (20 of 105).** List the states a record can be in and try the change in each one: being typed, saved
as a draft, sending, waiting on the phone, refused by the server, posted, corrected (replaced), void, archived, a quick
bill without items, an AI draft; and the screen itself: still loading, offline, left and reopened, sent twice.
Then what stays behind: list **every way the form can end** (Post, quick post, saved offline, correction, Hold, Cancel,
removed, "+ New"); all of them must call the same one function that empties it, never a list of fields of their own.

**2. Every place (9).** A new field or meaning must reach every screen that shows, compares, adds up, copies, prints or
sends the thing. Search by the _old_ neighbour of the new field (for carton size: every use of `unit_level`), list
every hit, and mark each "changed" or "not needed because…". Usual places: New Bill, batch entry, AI drafts, corrected
bill, duplicate check, offline queue, purchase and sales history, POS, held bills, Quick Bill, returns, stock count,
Stock close, Stock Manager, Price Desk, item page, Ledger, reports, CSV, receipt and share picture, online shop,
backup and restore (`scripts/export-tables.json`), shop reset.
Before writing a new helper, search for the rule the app already has (for "is this a carton?": `hasSizes`) and use it.
Then follow the value one step further: what the label says must be what the next screen opens with.

**3. Old versions (10).** Old app with new database, new app with old database, a phone holding data saved by the last
version, a request queued before the update. The upgrade check must look at the effective rule, not only the name.

**4. Who may do it (9).** Owner, manager, accountant, cashier; a role lowered while the app is open; another shop of
the same business; another business. Hide what a role may not do, and prove the server refuses it too (pgTAP).

**5. Two at once (8).** A slow answer arriving after a newer one; a double tap; two phones; two tabs; a count while a
sale is posted. One request at a time, or a lock, or a request id that makes the second one harmless.

**6. When it fails (8).** Cut the connection before, during and after the send. Saved but not refreshed must not read
as "not saved". "Could not read" must not read as "there is none". No failure is silent, and a retry never doubles.
Before a message is hidden or reworded, list who acts on it, a program or Claude too: they still need the line, the field and whether to try again.
List what the feature needs to work (a key, another task, a setting) and switch each one off. A message is tied to the
record it speaks of and goes with it; it promises only what still works in that state.

**7. Money and quantity (7).** Paise and exact quantities as text or bigint, never through Number. Same unit on both
sides of every comparison (per piece, packet, carton of _which_ size). Discount, GST, round-off and advances included.
No total multiplied by a join. Check one bill by hand.

**8. Odd input (6).** Empty, 0, very large, half typed, spaces, "NOBILL", Hindi digits, a name inside another name,
a size inside a name. Wrong input is refused where it is typed, before anything is frozen or sent.

**9. Whole lists (6).** More than one page, exactly one page, the row on the border between pages, archived and left
members that still count, an empty list.

**10. Dates (4).** The shop's day, not the phone's; a phone with a wrong clock; a backdated bill; "as of" a past day;
an app left open over midnight. A date that arrives as text is taken in one form only: the server reads 05/12 as 12 May.

**11. Build and size (10, with speed).** The built app, not only the source: size limits, stubs, styles on a 360 px
phone (look at every changed screen), print, an index for every new lookup, 10,000 items.
**And the live server is not the test server.** For an extension, a role, a server setting, an outside service or a limit,
look up what the live one does (Supabase publishes its setup in `supabase/postgres`) and rehearse under that rule.
`scripts/live-extension-rules.sh` gives the test database the published list. The live preflight prints what live really
does (`live_http_rule`, `live_api_closed`): read those lines before the upgrade; nothing else does.

**12. Words match facts (8).** STATE.md, ledger row, PR text and what the owner is told: every number copied from
output, "live" only after the deploy succeeded, untested things named as untested.

## Before every push

- [ ] Run what GitHub runs, with no file left out: `pnpm lint`, `pnpm typecheck`, `pnpm test`, the size check, and
      `FORMAT_BASE=$(git merge-base origin/main HEAD) pnpm format:check` (without FORMAT_BASE it checks no document).
- [ ] Checks 1–12 have evidence in the PR text.
- [ ] The full diff was read once as an attacker: for each changed line, "which input makes this wrong?"
- [ ] The same mistake was searched for in the rest of the app, not only in the changed file.
- [ ] Money or stock changed: one example worked out by hand matches the app.
- [ ] Known gaps are written down for the owner, not left for a reviewer to find.

## What slipped through

| When   | Fault                                                                                                                                                                                        | Check | Now caught by                                                           |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------- |
| #303   | Stock of items that had left a billing group was missing from its total                                                                                                                      | 9     | `itemGroups` tests                                                      |
| #302   | A second carton size's price was compared with the cost of another size                                                                                                                      | 7     | `remaining_carton_price.sql`                                            |
| #304   | 2 CTN of 120 looked equal to 2 CTN of 144 in the duplicate comparison                                                                                                                        | 2     | `DuplicateBillSheet.test.tsx`                                           |
| #304   | No photo for a possible duplicate still waiting on the phone                                                                                                                                 | 1     | `DuplicateBillSheet.test.tsx`                                           |
| #304   | "NOBILL" compared as if it were a bill number (found by the owner)                                                                                                                           | 8     | `duplicateBill` tests                                                   |
| #304   | GitHub's formatting check failed on a document left out of the local check                                                                                                                   | 11    | the first line of "Before every push"                                   |
| #304   | A quick bill left its date, discount and extra charge for the next bill                                                                                                                      | 1     | `PurchaseBillFastPost.test.tsx`                                         |
| #304   | POS: a sold bill left its customer, a held bill its typed payment, for the next one                                                                                                          | 1     | `pos-sale-pricing`, `pos-cart` specs                                    |
| #304   | "5 Kg of 1000": a weight was named like a carton                                                                                                                                             | 2     | `packs.test.ts`                                                         |
| #304   | Batch entry named one carton size, its draft opened in another                                                                                                                               | 2     | the label no longer names a size                                        |
| 0112   | "Claude is reading" came back for a bill nobody had started                                                                                                                                  | 1     | `BillScanBox.test.tsx`                                                  |
| 0112   | Started without the AI key it needs; promised the 4-hour check with that task switched off                                                                                                   | 6     | `remaining_bill_reader.sql`, `billReading`                              |
| 0112   | Refused by live: Supabase puts the `http` extension in its own place, the test server did not                                                                                                | 11    | the upgrade rehearsal under the live rule                               |
| #306   | The live check of the API asked nobody: its address is no secret here, the fallback was left out                                                                                             | 11    | `live-extension-rules.test.mjs`                                         |
| #305   | The setup steps were never walked on a phone: the link opens the Claude app, which has no API choice                                                                                         | 12    | `BillReaderPanel.test.tsx`                                              |
| all    | Offline errors promised a later sync of something that was never queued                                                                                                                      | 6     | `errors.test.ts`                                                        |
| 0113   | Reader: GST, freight and an old balance taken as goods or as the total; real items dropped as if they were totals                                                                            | 7     | `reader/bills.test.ts`                                                  |
| 0113   | Reader: a quantity the bill's own sum disproves went in without a word, and was learnt                                                                                                       | 7     | `bills.test.ts`, `remaining_own_reader.sql`                             |
| 0113   | Reader: a line it could not read vanished; a unit the item lacks became pieces                                                                                                               | 6     | `bills.test.ts`, `billRead.test.ts`                                     |
| 0113   | A send without an answer was called "not sent", and the phone could read the same bill twice                                                                                                 | 6     | `BillScanBox.test.tsx`                                                  |
| 0113   | Costs kept for the reader stayed on the phone of a person who may no longer see them                                                                                                         | 4     | `sync.test.ts`                                                          |
| 0113   | A slow phone filled a bill that had been given back; "started" was shown for the reading before                                                                                              | 5     | `remaining_own_reader.sql`                                              |
| 0113   | Reader: only the total names I had thought of; "Bill Amount" lost the GST, "Bakaya" went into the total                                                                                      | 8     | `bills.test.ts`, second review                                          |
| 0113   | Reader: page 2, a sum partway down and a "C/F" ended the bill; the goods below were lost                                                                                                     | 9     | `bills.test.ts`, second review                                          |
| 0113   | Reader: a figure worked out from quantity × rate was then taken as proof of that same quantity                                                                                               | 7     | `Figure.made`, `bills.test.ts`                                          |
| 0113   | Reader: a look-alike item or another unit went in without a mark; the note told of GST that was not added                                                                                    | 12    | `bills.test.ts`                                                         |
| 0113   | A supplier chosen on another phone while the bill was being read was overlooked                                                                                                              | 5     | `remaining_own_reader.sql`                                              |
| 0113   | Reader: a fix for made-up bills made two real ones worse (amounts off the photo, a figure between two sums)                                                                                  | 7     | the real bills run after every change                                   |
| 0113   | Reader: a lower total after a rebate or a return was ignored; only the words I had thought of were a discount                                                                                | 8     | `bills.test.ts`, third review                                           |
| 0113   | Reader: names printed above their figures (till roll) moved down by one line, each to the wrong item                                                                                         | 8     | `bills.test.ts`, third review                                           |
| 0113   | Reader: another line's GST "proved" a misread quantity                                                                                                                                       | 7     | `bills.test.ts`, third review                                           |
| 0113   | Reader: the head of photo 2 became an item of ₹2 crore; an amount without a name was dropped as a sum                                                                                        | 9     | `bills.test.ts`, third review                                           |
| 0113   | Reader: the warnings on the bill were cut off behind those on its lines; 200 rows took 7 seconds                                                                                             | 11    | `bills.test.ts`, third review                                           |
| 0113   | Reader: a line whose name was not read proposed a new item called "."                                                                                                                        | 8     | random bills with a name left out                                       |
| 0113   | Reader: a rate for a hundred made the amounts and the total a hundred times too big: a guess at a figure was "proved"                                                                        | 7     | `bills.test.ts`, fourth review                                          |
| 0113   | Reader: "MRP 30", "HSN 2501" or "GST 5%" beside the figures became the name of a new item                                                                                                    | 8     | `bills.test.ts`, fourth review                                          |
| 0113   | Reader: the total on one row with a count ("Total 22 PCS 679"), as every Tally bill has it, was passed over                                                                                  | 8     | `bills.test.ts`, fourth review                                          |
| 0113   | Reader: "263-00" by hand was ₹26,300; paise in a column of their own were the amount                                                                                                         | 2     | `bills.test.ts`, fourth review                                          |
| 0113   | Reader: 39 at about the usual price was "proved" where 40 gave it exactly                                                                                                                    | 7     | `bills.test.ts`, fourth review                                          |
| 0113   | Reader: the date of a payment or an old balance became the date of the bill                                                                                                                  | 10    | `bills.test.ts`, fourth review                                          |
| 0113   | Reader: a warning I had just added stood on correct bills too (tax summary, the time of the day)                                                                                             | 12    | `bills.test.ts`, fourth review                                          |
| 28 Dec | Reader: a ledger print without headings was read line by line but no line became an item; "New Ref 3610" became goods (owner)                                                                | 8     | `packs.test.ts`, vouchers in the random bills                           |
| 28 Dec | "10-0 pkt" of 50 kg went in as 500 kg, by either reader: right in stock, but not what the bill counts (owner)                                                                                | 2     | `paperPacks.test.ts`, `scan-bill` spec                                  |
| 28 Dec | Reader: a pack weight nobody makes (28.834 kg) from a misread figure went in without a mark                                                                                                  | 6     | random vouchers, `madeSo`                                               |
| 28 Dec | New Bill: figures typed while a bill was being saved were emptied with the form (since #304; a browser test)                                                                                 | 1     | `PurchaseBillV2.test.tsx`                                               |
| 28 Dec | New Bill: prices arriving late put the older line back, so ₹100 for 12 could lose its 12                                                                                                     | 4     | `PurchaseBillSalePrices.test.tsx`                                       |
| 28 Dec | An unclear line already in packs was divided once more: 10 kg in stock for 500 (fresh review)                                                                                                | 3     | `paperPacks.test.ts`                                                    |
| 28 Dec | Weighed goods rounded to whole packs (1,999 kg as 2,000), or put at the item's own pack size                                                                                                 | 6     | `packs.test.ts`                                                         |
| 28 Dec | One "55.00/pkt" made an ordinary bill a ledger print, and its other lines were lost                                                                                                          | 2     | `packs.test.ts`                                                         |
| 28 Dec | A credit note (goods given back) was read as a purchase                                                                                                                                      | 1     | `packs.test.ts`                                                         |
| 28 Dec | A doubtful count or rate looked sure, because only the name was judged                                                                                                                       | 6     | `packs.test.ts`                                                         |
| 28 Dec | The size the owner or the reader gave lost to one worked out (25 kg became 50)                                                                                                               | 2     | `paperPacks.test.ts`                                                    |
| 28 Dec | The phone opened the app of 26 Dec: a copy was saved per address, and a weak signal gave the oldest (owner)                                                                                  | 1     | `saved-app` spec                                                        |
| 28 Dec | "A new version is ready" stood behind an open sheet, where nobody saw it (owner's screenshot)                                                                                                | 1     | `quickbill-photo` spec                                                  |
| 28 Dec | A phone without free space showed a blank app: a file that could not be saved was not run either (fresh review)                                                                              | 1     | `saved-app` spec                                                        |
| 28 Dec | My fix saved the new version only after 8 s without a tap: never, in a busy shop (fresh review)                                                                                              | 1     | `saved-app` spec                                                        |
| 28 Dec | The update notice covered the × of a sheet on a narrow phone; tested at one size only (fresh review)                                                                                         | 12    | `quickbill-photo` spec, five sizes                                      |
| 28 Dec | A deploy in the middle of a start saved the page of one version with the files of the next (fresh review)                                                                                    | 4     | `saved-app` spec                                                        |
| 28 Dec | A clean-up added on top of the fix could delete files an open page needed (fresh review, second round): taken out                                                                            | 1     | do only what the fault needs                                            |
| 28 Dec | Reader by hand: a scribble, a circle or "Total" touching the figure became part of it: ₹89,28,840 for 28,840 (owner)                                                                         | 8     | `glued.test.ts`, the owner's bills                                      |
| 28 Dec | Reader by hand: my random bills had neat pages only; the live version read 13 of 355 such memos right                                                                                        | 8     | `glued.test.ts`, random bills                                           |
| 28 Dec | Reader: a nonsense draft was offered where nothing on the paper was proven                                                                                                                   | 6     | `poor`, `BillScanBox.test.tsx`                                          |
| 28 Dec | Money in the AI drafts list without commas: a lakh too many was easy to miss                                                                                                                 | 2     | `AiDraftsPanel.test.tsx`                                                |
| 28 Dec | My type check looked at no file (`tsc --noEmit -p .`): a wrong import passed until the build                                                                                                 | 11    | `tsc -b`, as `pnpm typecheck` does                                      |
| 28 Dec | Reader: a total that did not fit was cut down to the lines that were read, when a line was lost (fresh review)                                                                               | 6     | `told.test.ts`                                                          |
| 28 Dec | Reader: the sums took another reading of a figure and the draft did not say so, on every kind of bill (fresh review)                                                                         | 2     | `told.test.ts`, "looks like" in the note                                |
| 28 Dec | Reader: the amounts of two photos were judged by one column, and lines of page 1 went missing (fresh review)                                                                                 | 9     | `told.test.ts`, five shifts                                             |
| 28 Dec | Reader: paise became rupees and lakhs were dropped on a bill that adds up to nothing (fresh review)                                                                                          | 7     | `told.test.ts`                                                          |
| 28 Dec | Reader: the day of an old balance or a payment was taken for the day of the bill (fresh review)                                                                                              | 10    | `told.test.ts`, seven rows with a day                                   |
| 28 Dec | Reader: a phone number as bill number, "Shree Ganeshaya Namah" as the seller (fresh review)                                                                                                  | 8     | `told.test.ts`                                                          |
| 28 Dec | A tap on "Read here" was forgotten when the bill's names changed meanwhile (fresh review)                                                                                                    | 5     | `BillScanBox.test.tsx`                                                  |
| 28 Dec | My own tests of five of these passed on the faulty version too: shapes made up, not taken from the finding                                                                                   | 8     | each seen failing before it counts                                      |
| 28 Dec | Reader: a repair took the pieces (120) for the amount (2,400) on "12x10 120 2400", and the gross for the net (second review)                                                                 | 8     | `ways.test.ts`, 16 layouts, live beside it                              |
| 28 Dec | Reader: "1,25000" became 1,250, "200g x 15" 200 pieces, a comma after the count part of the amount (second review)                                                                           | 7     | `layouts.test.ts`                                                       |
| 28 Dec | Reader: the last total behind GST or freight, and one of two photos, was taken for another figure unsaid (second review)                                                                     | 2     | `layouts.test.ts`, every way to a total                                 |
| 28 Dec | Reader: a motto as the seller, "12" of "12 pkt" or a PIN code as the bill number (second review)                                                                                             | 8     | `layouts.test.ts`                                                       |
| 28 Dec | Reader: GST on every line, or a small amount behind the pieces: the figure before it was taken, live had it right (third review)                                                             | 8     | `layouts.test.ts`, `mixes.test.ts`                                      |
| 28 Dec | Reader: "Om Traders" was a prayer, "Purana Bazar" an old balance, "Page 2" goods of ₹2 (third review)                                                                                        | 8     | `layouts.test.ts`, names of real kinds                                  |
| 28 Dec | Reader: a line of a lakh was taken for a PIN code and left out unsaid; also live (my mix)                                                                                                    | 9     | `layouts.test.ts`, `mixes.test.ts`                                      |
| 28 Dec | Reader: a figure misread by one rupee passed as rounding on a bill in whole rupees; also live (third review)                                                                                 | 7     | `layouts.test.ts`                                                       |
| 28 Dec | Reader: "Om Dairy" still lost to the address under it: my repair knew only names with a trade word (fourth review)                                                                           | 8     | `layouts.test.ts`: the biggest print by far                             |
| 28 Dec | Reader: two photos with a total each: one or two goods of the first were left out unsaid; also live (fourth review)                                                                          | 9     | `layouts.test.ts`                                                       |
| 29 Dec | Hiding the database's error text also hid from Claude what was wrong with its draft: the bill would have stayed unread (#313)                                                                | 6     | `remaining_ai_error_mask.sql`                                           |
| 29 Dec | A bill date sent as 05/12/2026 was kept as 12 May, unsaid; also live (my comparison with live)                                                                                               | 10    | `remaining_ai_error_mask.sql`                                           |
| 29 Dec | The new text told Claude to round a rate; the app multiplies it: 1000 for 3,333.00 became 3,330.00 (fresh review)                                                                            | 7     | `ai-entry.test.mjs`, `remaining_ai_error_mask.sql`                      |
| 29 Dec | The way every photographed bill goes was rewritten without a test: 12 breaks on purpose passed (fresh review)                                                                                | 1     | "every field as it was sent", 21 breaks                                 |
| 29 Dec | "No database text" was claimed for ten functions, three had no handler: my search looked for one word (fresh review)                                                                         | 12    | a broken table under each of the ten                                    |
| 29 Dec | "No other function reads such a date": three posting functions do; my pattern missed the nullif (fresh review)                                                                               | 12    | follow-up in STATE.md                                                   |
| 29 Dec | The repaired skill sent every line that does not add up as the amount only: a misread digit left no trace                                                                                    | 8     | `read-bills` step 5, `ai-entry.test.mjs`                                |
| 29 Dec | No rate, no items offered for an unclear name (live for the phone's reader too)                                                                                                              | 2     | `billRead.test.ts`                                                      |
| 29 Dec | My repair of that offered every item when the quantity was 0                                                                                                                                 | 8     | `billRead.test.ts`, before the push                                     |
| 29 Dec | First open on a phone: a page still loading as the offline worker took over was missed for good (CI, a red test)                                                                             | 5     | `first-open.spec.ts`, `swCache.test.ts`                                 |
| 30 Dec | I told the owner six of their bills were right: the lines were, a sum taken off under them was missed (owner)                                                                                | 12    | `taken.test.ts`; stock, lines **and** total                             |
| 30 Dec | Reader by hand: a clear "4 x 85" never found its item, the rate was taken for the count; also live (my mix)                                                                                  | 8     | `said.test.ts`, a shop with items                                       |
| 30 Dec | Reader: "Mix 5 kg" lost the x of its name; also live (a test written for something else)                                                                                                     | 8     | `said.test.ts`                                                          |
| 30 Dec | Reader: the exact name lost to a similar item whose price happened to fit; also live (my mix)                                                                                                | 7     | `said.test.ts`                                                          |
| 30 Dec | The size check ran without the local server: 47 KB too small, and still "PASS"                                                                                                               | 11    | my build script stops without a server                                  |
| 30 Dec | Reader: a repair of mine took the 3 kg of "X 10 3 kg x 84" for a size, live had it right (my mix, before the push)                                                                           | 8     | `said.test.ts`, names with a price point or size                        |
| 30 Dec | Reader: the name was settled before the count, so "Good Day 5 x 20" went to the plain item without a word (fresh review)                                                                     | 7     | `lineEnd.test.ts`; random shop with sized names                         |
| 30 Dec | Reader: 2.5 kg became 5; "10 dz +1" and "2 dz 4 pc" lost what stands behind the unit (fresh review)                                                                                          | 8     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: a discount or payment equal to an item's price was entered as goods not come (fresh review)                                                                                          | 7     | `taken.test.ts`, every word                                             |
| 30 Dec | Reader: an item only called so came before what the owner had taught (fresh review)                                                                                                          | 7     | `lineEnd.test.ts`                                                       |
| 30 Dec | My type check ran without the project files and passed code that did not compile                                                                                                             | 11    | `pnpm typecheck`, never `tsc -p .`                                      |
| 30 Dec | A new test file of mine took the name of an old one and replaced its 18 tests (`git diff --stat`, before the push)                                                                           | 11    | `git status` must show it as new                                        |
| 30 Dec | Ten of 75 rules had no test that needed them; two were not needed at all and went                                                                                                            | 11    | break every rule, then ask whether it is needed                         |
| 30 Dec | Reader: a figure or word nothing explained ("Suji 5009 10 x 45") was left out, and the line looked sure (second review)                                                                      | 8     | `lineEnd.test.ts`; near-alike items, damaged signs                      |
| 30 Dec | Reader: "Besan 1kg" remembered from a printed bill was kept as "Besan", so later loose Besan became the packet (second review)                                                               | 3     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: the paise of "10-25", and the rate of "15 pcs 12/-", were taken for the count (second review, my own test)                                                                           | 7     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: the 1 of "1kg 10 x 90" was multiplied like a box of ten (second review)                                                                                                              | 7     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: one wrong pick remembered beat the item that is called just so, without a word (second review)                                                                                       | 4     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: "Cash disc" and "Online offer" were payments: a word that is in two of my lists went to the wrong one (third review)                                                                 | 8     | `taken.test.ts`: every word with every other                            |
| 30 Dec | Reader: the lone L of "Baniyan L" was dropped as a unit, and the line went to another size without a word (third review)                                                                     | 8     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: printed goods bought again were asked every time: my own unit word had been added to the name to remember (third review)                                                             | 2     | `again.test.ts`: buy, tell, **buy again**                               |
| 30 Dec | Reader: "99 x 100" of what cost 99 was taken as 99 at 100: both figures were near the price, the first one won (third review)                                                                | 7     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: "97.75 pcs", "12/pkt" and "65" for ₹65 were counts (third review)                                                                                                                    | 7     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: "kilo", "pck" and "boxes" were in one list of units and not in the other (my look at needless flags)                                                                                 | 2     | `lineEnd.test.ts`                                                       |
| 30 Dec | A rule of mine that no test needed made 200 of 5,800 repeat lines ask for nothing: found by switching it off                                                                                 | 11    | switch off a doubtful rule, compare random runs                         |
| 30 Dec | Reader: "24 pcs Soap", "qty 24 rate 45" and ten more ways were nearly always asked; I had counted wrong lines only                                                                           | 8     | `order.test.ts`; results per way of writing                             |
| 30 Dec | Reader: "Bulb 6x9 6x50" lost its 6x9 and went to the plain item without a word; also live (random bills, a new seed)                                                                         | 8     | `order.test.ts`                                                         |
| 30 Dec | Reader: "@47" was the count, "200 ml" took the "200g" item, and line 5 of a numbered bill the "Mug 5"                                                                                        | 7     | `lineEnd.test.ts`                                                       |
| 30 Dec | Reader: goods with "disc 4%" on their own line were left out as the bill's discount (told); also live (my own test)                                                                          | 8     | `order.test.ts`                                                         |
| 30 Dec | Eleven of my 46 newest rules were not needed or had no test that needed them                                                                                                                 | 11    | break every rule before the review, not after                           |
| 30 Dec | Reader: putting "24 Rs 45" in one order moved the money mark off its figure, and count and rate changed places without a word (fourth review)                                                | 7     | `order.test.ts`; `Rs` in front, behind and between                      |
| 30 Dec | Reader: "-do-" below a line that was left out took the name of the line above that (fourth review)                                                                                           | 4     | `order.test.ts`                                                         |
| 30 Dec | Reader: `/^(p\|n)/` for pieces was true for peti and pkt too: half a peti became a figure of another kind (fourth review)                                                                    | 2     | whole words in every list of units; `order.test.ts`                     |
| 30 Dec | Reader: two names too short for a key were "the same", because `null === null` (fourth review)                                                                                               | 4     | `order.test.ts`: Rin, Mug                                               |
| 30 Dec | Reader: "Tea pkt", "Cup dozen": a unit word that is a part of the name was taken for the unit (fourth review)                                                                                | 8     | what the shop calls its goods is asked first                            |
| 30 Dec | Reader: the counts 1, 2, 3 of three lines were taken for line numbers (fourth review)                                                                                                        | 7     | `order.test.ts`                                                         |
| 30 Dec | Reader: "7 Star jug 45 x 48 p" was read as 45, as if the 7 were a count: my own fix of that day, found by the older random bills                                                             | 8     | run **all** random sets after a fix, not only the new one               |
| 30 Dec | Reader: "1/2 kg" was no longer letter for letter "1/2 kg", since only one side was put in tenths: the 500 ml came first                                                                      | 2     | `order.test.ts`                                                         |
| 30 Dec | Reader: "4 bag Soap 262/-" for 786 was entered as 4 to compare, though the rate says 3; live asked. Seen only on a set I had not run since the change                                        | 8     | `order.test.ts`; every random set before every push                     |
| 30 Dec | Eight more rules changed nothing in 12,000 random lines: taken out                                                                                                                           | 11    | the same lines with and without the rule                                |
| 30 Dec | Fifth review of the reader: taught names no longer counted as names. I had removed the rule because my sets, which teach few names, showed no difference; one line went wrong without a word | 8     | `order.test.ts`; a rule is only idle when a set made for it says so     |
| 30 Dec | Fifth review: "5 kg 4" behind a name with one misread letter was five kilos, and a ditto line kept the size of the line above                                                                | 8     | `order.test.ts`; the reviewer's two generators are part of the sets now |
| 30 Dec | Found with the reviewer's set: "Soap no 1 rate 24 qty 12" by hand was taken for the heading of a table and the whole bill was lost (live too)                                                | 9     | `order.test.ts`                                                         |
| 30 Dec | A made-up sum in a test was that of a real bill, and I looked only after the push                                                                                                            | 12    | the private-figure check before every commit                            |
| 0115   | The reporter of crashes lived inside the app: one that did not open could not tell                                                                                                           | 1     | `crash-reports.spec`: a first page that breaks                          |
| 0115   | Limits counted what is thrown away later, and what went over them was forgotten without a word                                                                                               | 9     | `crash.test.ts`, `remaining_crash_reports.sql`                          |
| 0115   | "Newer than 4 hours" looked at when it happened, not at when it came                                                                                                                         | 10    | `remaining_crash_reports.sql`                                           |
| 0115   | A setting only the test builds have ("dev" as the version of every live report); a file name kept for ever                                                                                   | 11    | `crash-reports.spec`: version.json; hashed name                         |
