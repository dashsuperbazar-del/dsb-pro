# Self-review: 0115 crashlog, crash reports (#315)

What it is for (owner, 30 Dec: "Yes" to crash reports in their own database, live once every check passes): when the app breaks on a phone, Claude sees where without the
owner sending a picture. The owner was told what a report holds: the error, the page, the app's version, the phone and the time; no bill photos,
customer names or amounts; deleted after 30 days.

## Silent data corruption, security, privacy (looked at first)

- **No money path is touched.** One new table. No function of a bill, stock, a balance or a draft is changed.
- **An error's text can hold a name or an amount** (`"Ramesh 5400" is not valid JSON`). It never leaves the phone: only phrases from a fixed list, an error code, and
  `file.js:line:column` of our own files. No function names, no address after the first word (`/join/<key>` is sent as `/join`). The server refuses
  every other form by itself.
- **Who held the phone** is not kept: `created_by` stays empty, there is no audit row.
- **A flood**: 40 notes a visit, 10 on the phone, 20 at once, 100 a day for one shop.
- **Another business on the same phone**: what was noted under one sign-in may be sent under the next one. It holds nothing of a shop.
- **The outside service** the app was once prepared for (`@sentry/browser`, never switched on) is out of the app, its lock file and the security headers.

## The checks

1. **Every state.** Before a shop exists, signed out, offline, refused by the server, sent twice, noted while sending: it waits, goes once, and only what was sent is
   forgotten. The page: loading, none, not read (`oneLostAnswer.test.tsx`).
2. **Every place.** Export: left out, with the reason (`remaining_d3a_export_coverage`). Shop reset: the 30-day erasure goes through every table with
   a `tenant_id`, this one too. Every page load goes through `lazyScreen`; every reading on the phone through `ownReader.read`.
3. **Old versions.** The app of today with the database of yesterday: the call is refused, the note stays on the phone, nothing is shown. On a copy of live: only `crashlog`
   open, applied, no-op, changed receipt and an open right refused.
4. **Who may do it.** Send: any signed-in phone of the shop. Read: owner and manager, own shop, 30 days; Claude with the shop's key. Nobody can change or
   delete a row through the API.
5. **Two at once.** The id is made on the phone, so a lost answer is not counted twice; a lock per shop keeps the day's limit.
6. **When it fails.** A phone without room, a broken note, no signal: the app goes on; a fault in sending is never a report of its own.
7. **Money and quantity.** n/a: none is kept.
8. **Odd input.** Ten kinds of error text with a name and an amount; anything that can be thrown (null, a symbol, a list); junk in every field on the server.
9. **Whole lists.** The list holds at most 100 a day for 30 days; the page asks for the newest only.
10. **Dates.** The server works the time out from "so many seconds ago", so a phone with a wrong clock does not matter.
11. **Build and size.** 219.8 of 220 KB and 449.9 of 450 KB. The sender travels with the rarely used pages: as a file of its own it cost 2 KB more.
12. **Words match facts.** What it cannot see: a phone that closes the app for want of memory leaves no error. Only while a bill is read a mark stays behind; the owner closing the app in
    that moment leaves the same mark, and the list says "the app closed while it read a bill". The encrypted nightly copies of the database hold a report until they themselves are deleted.

## Proven

- `remaining_crash_reports.sql` 50 checks; all 104 database files. Without 0115 the new file fails.
- 26 rules of the app broken on purpose, one at a time: each is seen by a test (three were not at first; tests added).
- `crash-reports.spec.ts`: a real browser, the real database: noted before there is a shop, sent after, a page whose file is missing, both on Devices, no word of the error.
- `scripts/crash-where.mjs`: three known places in a build lead back to their lines.
