# Self-review: 0115 crashlog, crash reports (#315)

What it is for (owner, 30 Dec: "Yes" to crash reports in their own database, live once every check passes): when the app breaks on a phone, Claude sees where without the
owner sending a picture. The owner was told what a report holds: the error, the page, the app's version, the phone and the time; no bill photos,
customer names or amounts; deleted after 30 days.

## Silent data corruption, security, privacy (looked at first)

- **No money path is touched.** One new table. No function of a bill, stock, a balance or a draft is changed.
- **An error's text can hold a name or an amount** (`"Ramesh 5400" is not valid JSON`). It never leaves the phone: only phrases from a fixed list, an error code, and
  `file.js:line:column` of our own files. No function names, no address after the first word (`/join/<key>` is sent as `/join`). The server refuses
  other scripts, signs for money, an address with a key in it and any place that is not a file with a line and a column. Plain English words in `what`
  it cannot tell apart: a member of the shop who calls the function by hand can write some, so whoever reads it takes it as data, never as a request.
- **On the phone** the full text stays until it is sent and one day after. The phone holds the customer list anyway.
- **Who held the phone** is not kept: `created_by` stays empty, there is no audit row.
- **A flood**: the same fault 40 times an hour and 40 different ones, 10 on the phone, 100 a day for one shop. The same fault within a day is one report with a count (told at 2, 4,
  8 … times). Over the server's limit the phone keeps the rest for the next day. Not kept: an
  eleventh new one while ten wait to be sent, and what goes over the 40. The first ones say more than what broke because of them.
- **Another business on the same phone**: what was noted under one sign-in may be sent under the next one. It holds nothing of a shop.
- **The outside service** the app was once prepared for (`@sentry/browser`, never switched on) is out of the app, its lock file and the security headers.

## The checks

1. **Every state.** The app does not open at all (its first page breaks, a file does not come): `crash.js` runs before the app and `main.tsx` sends, not a page.
   Before a shop exists, signed out, offline, refused by the server, sent twice, noted while sending: it waits, goes once, and only what was sent is
   forgotten. The page: loading, none, not read (`oneLostAnswer.test.tsx`).
2. **Every place.** Export: left out, with the reason (`remaining_d3a_export_coverage`). Shop reset: the 30-day erasure goes through every table with
   a `tenant_id`, this one too. Every page loads through `lazyScreen` or Home's search, both report; every reading on the phone goes through
   `ownReader.read`. A fault of the app that is caught and only shown goes through `friendlyError`, `errorSays` or `errorString` (about 120 places that worded it themselves now
   use one of them, with the same words). A fault inside a function of the server loses its code on the way to the screen, so it is noted in `client.ts`, where every answer
   passes: the function's name and the code.
3. **Old versions.** The app of today with the database of yesterday: the call is refused, the note stays on the phone, nothing is shown. On a copy of live: only `crashlog`
   open, applied, no-op, changed receipt and an open right refused.
4. **Who may do it.** Send: any signed-in phone of the shop. Read: owner and manager, own shop, 30 days from the crash; Claude with the shop's key. Nobody can change or
   delete a row through the API.
5. **Two at once.** The id is made on the phone, so a lost answer is not counted twice; a lock per shop keeps the day's limit. Two windows: a lock of the browser says
   whether the other one is reading, so its mark is not taken for a closed app.
6. **When it fails.** A phone without room, a broken note, no signal: the app goes on; a fault in sending is never a report of its own.
7. **Money and quantity.** n/a: none is kept.
8. **Odd input.** Ten kinds of error text with a name and an amount; anything that can be thrown (null, a symbol, a list); junk in every field on the server.
9. **Whole lists.** The list holds at most 100 a day for 30 days; the page asks for the newest only.
10. **Dates.** The server works the time out from "so many seconds ago", so a phone with a wrong clock does not matter. A report also says when it arrived: one that waited two
    days for a signal is still new to Claude.
11. **Build and size.** 221 KB at the start and 451 KB in all: `crash.js` is 1.3 KB, so both limits went up by 2 KB. It is hashed like the other files (one name would be kept
    on the phone for ever) and gets the true commit: the live build never sets `VITE_APP_VERSION`, so every report would have said "dev". `/` and `/dsb-pro/` both built. It is `defer`: a line that stalls on it
    leaves the page standing with its "Taking longer than usual".
12. **Words match facts.** What it cannot see: a browser too old to run `crash.js` itself; a phone that closes the app for want of memory leaves no error. Only while a bill is read a mark stays behind; the owner swiping the app away in
    that moment leaves the same mark (a reload, an update or another page does not), and the list says "the app closed while it read a bill". The encrypted nightly copies of the database hold a report until they themselves are deleted.

## Proven

- `remaining_crash_reports.sql` 66 checks; all 104 database files. Without 0115 the new file fails.
- 26 rules of the first version, 52 of the second and 39 of the third broken on purpose, one at a time: each is seen by a test (13 were not at first; tests added).
- `crash-reports.spec.ts`: a real browser, the real database: noted before there is a shop, sent after with the true version, a page whose file is missing, both on
  Devices, no word of the error; then an app whose first page breaks, one that lacks a file it starts with, a fault of the server, a
  phone that ends the app while it reads a bill: all told; a reload while it reads: not. A first script that stalls leaves the page standing.
- 53 other browser tests (till, bills, offline, reports) on the same database: not one report, so ordinary use gives no false ones.
- `scripts/crash-where.mjs`: three known places in a build lead back to their lines.

## The fresh review (30 Dec) and what became of it

Nothing touched a bill, stock or a ledger, and no name or amount came through 30 real error texts. Sixteen findings, all real:

- Fixed, with a test each: a crash at the opening of the app was never sent (the sender lived inside the app); one repeating fault used up the shop's 100 a day and the rest was
  forgotten; lost-signal remarks used up the 40 and the 10; Claude passed over what arrived late; faults in the first files, or a missing one, were not seen; faults caught
  and only shown were not known; "in the background" sounded harmless; "closed while reading" with a second window open, and with the wrong page and time; no signal while the
  reader is downloaded; the iPhone's words for it; an empty "what" for the phone's own database errors; a loose form of the place; 30 days counted from the arrival; three gaps in
  the check of the upgrade; a wrong folder in `crash-where`.
- Accepted: the text stays on the phone until it is sent; a browser without `crypto.randomUUID` (before 2022) notes nothing.
- Found by myself while fixing: the version was "dev" on every live build, and `crash.js` under one name would never have been renewed on a phone.

## The second fresh review (30 Dec, of the repairs)

Again nothing at a bill, stock or a ledger, and no name or amount. Ten findings, all real and all fixed, with a test each unless said:

- Of several bills read one after another only the first was guarded; a reload or an update counted as a closed app; a lock could stay for ever.
- "Every fault that is only shown" was not true: 70 places left, the till among them, and four in five adapters drop the server's code (now noted in `client.ts`).
- A page with a style file of its own fails with other words ("Unable to preload CSS"): no signal counted as a fault, and online the report was empty. It now names the file.
- The phone's own database giving up has the name of a lost signal (`AbortError`) and was dropped.
- One repeating fault hid every other one for an hour. A stalled `crash.js` kept the screen white. Home's search did not report. A broken note stopped all of them.
- Without a test: a comment that still named Sentry, and three files changed in their formatting only (put back).
