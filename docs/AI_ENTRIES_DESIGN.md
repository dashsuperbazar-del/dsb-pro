# AI Entries — design (draft v0.1, 18 Dec 2026, not built)

Goal: Claude reads supplier bill photos and leaves **purchase drafts** in the app. Only a human (owner/manager)
can turn a draft into a real purchase via the existing `post_purchase`. Claude can never post, pay, void or read money.

## 1. Rule zero

Claude's write power ends at the `purchase_drafts` table. Everything financial stays behind `has_perm('POST_PURCHASES')`,
which the AI identity never holds. Approval re-validates server-side; nothing the AI wrote is trusted.

## 2. How Claude connects (no human login, no service role)

- Owner taps **Settings → AI Entries → Create key**: 32 random bytes, shown once, stored only as sha256,
  tenant + shop bound, expiry 90 days, revocable, `last_used_at` visible. Max 1 active key per shop.
- Key is saved as a **network secret** of the Claude environment (header `x-dsb-ai-key`) — the proxy injects it;
  Claude never sees the value; it never appears in chat or the repo.
- Claude calls only Supabase REST `rpc/ai_*` with the public anon key + that header. Each `ai_*` function is
  `security definer`, granted to `anon` only, first line verifies the key hash/expiry/revocation and derives
  tenant/shop from the key (never from parameters).
- Rate limit in DB: e.g. 60 calls/min, 200 drafts/day per key; over limit = refused + audit row.

## 3. What the AI key can do (whole surface)

| RPC                                                                                           | Returns / does                                                                          |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `ai_catalog(q)`                                                                               | item id, name, aliases, unit, pack sizes, last cost, MRP — **no stock value, no sales** |
| `ai_suppliers(q)`                                                                             | supplier id + name only — **no balances, no phone/GST of others**                       |
| `ai_draft_upsert(draft)`                                                                      | create/edit own draft while status = `ai_draft`                                         |
| `ai_draft_photo_url(draft_id)`                                                                | signed upload URL, path `tenant/drafts/<draft_id>/…`, image only, ≤ 5 MB                |
| `ai_drafts_mine(status)`                                                                      | its own drafts + reviewer notes (so it learns corrections)                              |
| Nothing else. No customers, sales, payments, ledgers, reports, settings, team, other tenants. |

## 4. Data model (one migration, own upgrade group)

`purchase_drafts`: standard columns; tenant_id, shop_id, source ('ai'), supplier_id | proposed_supplier_name,
bill_no, bill_date, printed_total_paise, paid_cash_marked bool, photo_path, status
(`ai_draft` → `in_review` → `posted` | `rejected`), version int, purchase_bill_id, reviewer_id, review_note.
`purchase_draft_lines`: item_id | proposed_item_name, qty, unit, pack_size, cost_incl_gst_paise, line_total_paise,
source_text (raw bill line), confidence, flags[].
RLS: tenant-scoped read for owner/manager; **no client insert/update/delete** — writes only via RPCs. pgTAP for both.

## 5. Approval path (changed by owner 18 Dec, built in AI1 / MIG 0097)

Owner taps Record → the draft opens **in the normal New Bill screen, pre-filled** (AI2), so every New Bill feature
applies: new item with retail + wholesale price, units/packs, items pending, received less than billed, total check.
The bill posts through `post_purchase` with `client_id = draft id` (a retry can never post twice), then
`link_purchase_draft(draft, version, bill)` (owner only, draft must be `in_review`, version must match, bill must
carry that client_id) freezes the draft as `posted`. The AI may suggest per line `received_qty` and `proposed_item`
(new-item prices/units, ≤2 KB json) — suggestions only, the owner's New Bill form decides.
Reject = status `rejected` + note (kept forever, no delete).

## 5a. Supplier-error checks (owner 18 Dec: bills are hand-made, find and flag, never silently fix)

Each draft keeps BOTH printed and computed values; every mismatch becomes a red `discrepancy` with a plain note:

- line qty × rate − disc ≠ printed amount; Σ lines + tax + round-off ≠ printed total;
- tax table ≠ line tax; total in words ≠ total in figures; item GST rate odd for its HSN;
- cost vs last purchase cost of same item (> 15% up/down = "price changed?"); duplicate bill no.
  Owner picks per discrepancy: use printed / use computed / edit, with optional note (audited). The New Bill form (AI2) shows
  these before Record. Total tolerance ₹1 (round-off).

## 6. Threats → controls

| Threat                              | Control                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Key stolen                          | Can only create drafts + read names/costs; revoke in one tap; expiry; rate limit; audit shows every call           |
| Escalation to post/pay              | AI identity has no membership/role; pgTAP loops every `security definer` fn and proves anon+key is refused         |
| Cross-tenant                        | Tenant derived from key only; RLS; pgTAP with two tenants                                                          |
| AI edits after owner reviewed       | `version` check on approve                                                                                         |
| Double posting                      | `client_id = draft:<id>`; duplicate warning if same supplier+bill_no already posted or drafted                     |
| Prompt injection in bill text/photo | Draft fields are data: length caps, enum units, numeric checks, escaped at render; AI output never executed        |
| Wrong price / wrong item            | Flags: cost change > 15% vs last, cost > MRP, new item, pack-size unknown, low confidence — shown red; total check |
| Bad photo upload                    | Signed URL, MIME/size check, private bucket, tenant path                                                           |
| Silent stock/ledger error           | Drafts touch no ledger; only `post_purchase` does (existing golden tests unchanged)                                |

## 7. Silent data-corruption risks (before crashes)

1. Wrong item with same price passes the total check — mitigated only by human review + item flags.
2. "Bag" unit with wrong pack size → stock ×N wrong. Approve refuses lines with unknown pack size for bag/case units.
3. GST-inclusive cost (owner policy 18 Dec: no GST tracking) — draft stores incl-GST cost; post with GST 0.
4. Round-off: printed total vs Σ lines may differ by paise; difference posted as explicit round-off, never hidden.

## 8. Packets

- AI1 (migration): tables, key table, `ai_*` RPCs, approve/reject RPCs, rate limit, audit, pgTAP. Live needs approval.
- AI2 (UI): AI Entries inbox, photo beside lines, flags, edit, Record purchase / Reject, key management.
- AI3 (ops): owner creates key, saves as network secret; Claude workflow: read photo → match → draft → owner approves.

## 9. Owner decisions (18 Dec)

Owner-only approval; ₹1 tolerance; all supplier errors flagged for owner; key expiry 90 days.

## 10. AI3 workflow (built)

1. Owner: Settings → AI entries key → Create key, copy it (shown once).
2. Claude cloud session: save it as a network secret for host `zmtvvdgsbdwhowrzkcwr.supabase.co`, header
   `x-dsb-ai-key`, no prefix. The proxy adds it; the key never enters chat, repo or logs.
3. Per bill photo: `node scripts/ai-entry.mjs suppliers "<name>"`, `catalog "<item>"` for each line, then write
   the draft JSON (client_id = photo name, supplier_id or proposed_supplier_name, bill_no, bill_date,
   printed_total_paise, paid_cash_marked, ai_note, lines with item_id or proposed_item_name, unit_level, qty, unit_price_paise,
   printed_line_total_paise, source_text, confidence, flags, received_qty, proposed_item {retail_paise,
   wholesale_paise}; a NEW item also needs its units there, biggest first: {unit1, unit2, conv1 = unit2 per unit1,
   unit3, conv2 = unit3 per unit2}, with unit_level = the unit the bill's qty and rate are in. On a line of a known item, `holds` + `holds_unit`: how much one
   big unit holds on this bill (0108 sizes), so the size is not asked. The script refuses a
   new item without them: with them the owner saves all new items in one tap, nothing is typed again) and `node scripts/ai-entry.mjs draft bill.json`, then `photo <draft-id> bill.jpg` (MIG 0098,
   jpeg/png/webp ≤ 4 MB, kept in `purchase_draft_photos`; opening the draft copies it into New Bill as a normal bill
   photo that uploads when the bill posts). Re-sending the same client_id returns the first draft UNCHANGED: to correct a draft send `"id"` (from the first reply or `mine`) instead of client_id; only drafts not yet opened by the owner can be changed.
   A refused draft (MIG 0114) says what to correct: `DSB_AI_INVALID: line 2: qty is missing`. Money in whole paise, `bill_date` as YYYY-MM-DD, ids from
   the lists, texts up to their limit. A rate that only rounding keeps from the amount is sent as 0 with `printed_line_total_paise`: New Bill takes the amount. `DSB_BUSY`: send the same again. `DSB_INTERNAL ... (code 23514)`: not foreseen, the text is in the database log only.
   3a. Learning (MIG 0099): before matching, `learned "<supplier text>"` (blank when the name is hidden) gives the
   owner's hints (supplier + written → means) and what recent posted drafts became (bill text → party, written line
   → item, with the recorded unit, pack conversion, qty and rate, bill no. and total vs what the AI read, plus every
   recorded line so lines the AI missed are learned too). Use them first; repeat what the owner corrected (units,
   names, party) on the next bill of that supplier; when the owner explains a name in chat, save it with `hint "<supplier>" "<written>"
"<means>"`. Item names follow the owner's rule: brand + product + size at the end ("Sarvottam Atta 5kg").
4. Owner: New Bill → AI drafts → Open in New Bill → check → Post. The next visit links the draft to the bill.
   Revoke: Settings → Turn off key (stops at once).

## 11. Scan bill at ₹0 (owner, 22 Dec; MIG 0104)

Bills → 📷 Scan · AI bills → Scan bill: all pages of one bill are sent together and wait as a purchase draft with status
`scan` (no lines, no key, no money or stock). A Claude session in the environment that holds the AI key reads them on
the owner's own plan ("read bills" → `.claude/skills/read-bills`), so there is no paid API key. Filling uses the same draft id, so one
scan can only become one bill. New for the key: `scans`, `scan-photo` (only pages of bills still waiting, only its own shop)
and `unreadable` (the reason is shown in the app; the bill stays until a person removes it). A photo of an earlier
bill is refused, also after its picture is cleaned up (the hash stays); the photo of a voided bill is accepted. Limits: 6 pages a bill, 100 bills a day, 150 MB of draft photos in all; photos the device
said it kept (`purchase_draft_photos_kept`) are dropped 7 days after posting (0103); a page that could not be attached stays and stops
the posting until it is added by hand.

## 12. Handwritten bills never stop on a name (owner, 24 Dec; MIG 0105)

On a handwritten bill the figures check themselves (quantity × rate = amount, lines = total); names, units and often the supplier do
not. So names are asked for, figures are not:

- Scan screen: "Who is this bill from?" (chips, most used first, or a new name) and an optional box for the item names, typed or
  spoken, top to bottom. Both may stay empty. A waiting or unreadable bill takes them later ("Add names" / "Answer, read again"),
  which puts it back in the queue without a new photo.
- `scans` returns `supplier_id`, `supplier`, `note`. The supplier the owner picked always wins over the one that was read.
- Line flags: `name_unclear` (no item is ever stored; an `item_id` sent with it becomes `proposed_item.guess_item_id`), `unit_unclear`,
  `qty_unclear`, `qty_from_amount`; `strip` {page, top, bottom} in % of the page's height.
- New Bill shows such a line with its strip of the photo and its figures. The owner names the item (the reader's guess and this
  supplier's items at nearly the same rate are offered, none is chosen) and the unit if there is more than one. Until then the line is
  "not ready", so the bill cannot post without it. The total written on the bill is compared with the items.
- A line has one state (`BillRead.state`): waiting (no quantity boxes, one question), `placed` (the paper's figures are on it; the wrong
  item or unit can be tapped again and they follow) `shown` (an ordinary line, the paper only beside it) or `own`
  (other figures were said, for another item or before one was picked: the boxes are empty). A figure the owner typed or said
  never goes back to the one that was read. Figures in a unit the item does not have are never put on it: an unclear name with
  a pack written ("2 dz") is flagged `unit_unclear` too, and the app also looks for the word itself.
- Said aloud on such a line: the item is chosen; figures said without a unit wait for it like the paper's (`BillRead.said`). The
  paper's rate or amount stays beside a quantity said alone only when that quantity is the paper's, or could not be read.
- A rate nobody could read is sent as 0 with the line's amount and is blank on New Bill, not free (free = the amount is 0 too).
- The owner can give names while a bill is being read: the draft carries `scan_note` as it was read, and the server refuses it with
  the newer names instead of losing them (spacing aside; a draft that does not say which names it used is refused as well). The names
  form sends only what was changed. `unreadable` has no such check: an answer that crosses it is kept, and needs one more tap.
- Once posted, `learned` gives the same writing back for that supplier (0100 pairs lines by item or equal quantity, so not for a line
  whose name and quantity were both unclear). A name nobody can read and nobody has said is asked for: one tap
  on the item, one on the unit if it has more than one, and the quantity if that could not be read either.

## 13. Read now (owner, 26 Dec; MIG 0112 `billreader`)

The owner photographs bills and taps **⚡ Read now** (right of Gallery, shown while a bill waits). The database starts the owner's own
reading task at Claude over the task's API trigger (`POST …/v1/claude_code/routines/{id}/fire`, research preview). The 4-hour check stays:
if the trigger changes or fails, bills are still read.

- **Setup, once, owner only** (Settings → Read now button): the task's address and token. The token goes into the encrypted store (Vault),
  not into a table: no login role can read it, backups dump `public` and `auth` only, and it can start that one task and nothing else.
- **`start_bill_reading`** (owner/manager): a bill must wait and the AI key (0097) must work, or the task could read nothing. Not again while
  bills of the last start still wait (5 minutes, one more for each further bill, at most 20); when only newer ones wait, that run is over.
  Row lock for two taps. Answers `started`, `running`, `none` or `failed` with a reason (`key`, `token`, `paused`, `gone`, `limit`, `down`). No
  clear answer, or a 5xx other than 503 = `started` + `unknown`: Claude has no request id, so a second call would be a second run.
- **What the screen says** is about the bills it was said for, and goes when none of them waits any more. The 4-hour check is promised only
  where it still works: it is the same task with the same AI key.
- **`dsb_start_reader`**: fixed address, at most 6.5 s (the server allows 8; time spent waiting for another phone is taken off), the `http` extension in
  `extensions`, where Supabase's live servers put it. Every login role may use that schema and we cannot take that away (the extension
  belongs to Supabase), so two things keep clients out: the API must not serve `extensions` (**never tick it under Exposed schemas in
  Supabase**; the live preflight prints `live_api_closed`), and `dsb_start_reader` is the only function that uses the extension (a test
  reads every function of ours). Only connection errors count as "no clear answer"; any other fault is raised.
- **A shop deleted for good** (`purge_due_resets`) takes its token along. After a reset or a restore the owner sets it up again.
- Read twice (tap and 4-hour check together): both fill the same draft; the second is refused as already read. Costs plan usage, no data.

## 14. The app reads the bill itself (owner, 27 Dec; MIG 0113 `ownreader`)

"Build our own reader … read the same way you read, with a small cut out of the bill for what it couldn't read, enter everything it
recalls." A sent bill is read on the phone that took it, in the browser, by PP-OCRv6 small (`apps/admin/src/reader/`, Apache-2.0). No
photo goes to an outside service. About 14 MB is fetched once, at the first bill, and kept (`sw.js`, cache `dsb-pro-reader`).

- **What it does**: finds and turns the writing, groups it into lines, reads quantity, rate and amount, and tests them with the bill's own
  arithmetic. A name is filled in only from what this shop has posted before: the same writing from the same supplier, or a name or alias
  that fits, and the rate must be near the last one paid. Otherwise the line is `name_unclear` with its cut-out (left, right, top, bottom,
  turned upright). Every line that is not certain, name or quantity, carries the soft flag `check`: the photo is shown beside it.
- **`fill_bill_scan`** (owner/manager): `scan` → `ai_draft` with `read_by='phone'`, through the same line checks as Claude's `ai_draft_upsert`
  (`dsb_draft_lines`). Refused when the bill was read meanwhile, also when it was given back since (`version`; `DSB_SCAN_READ`), or its
  supplier or names changed (`DSB_SCAN_CHANGED`).
- **`bill_reader_memory`**: writings, last rates and hints of the shop; costs only with POST_PURCHASES or VIEW_REPORTS. Kept on the phone so
  a bill can be read without a signal; removed when the person becomes a cashier.
- **`leave_bill_to_claude`**: an unopened draft read by the phone goes back to waiting. "Ask Claude" (§13) and the 4-hour check stay as backup.
- **Goes to Claude by itself** (owner, 31 Dec: "Scanner still unable to read handwritten bills"): a bill the app cannot read, or one given
  back with "Let Claude read it", starts the owner's reading task without a tap (`giveToClaude` in `lib/ownReader.ts`), 45 seconds after the
  last such bill, so that several share one run. While a run may be at work no other is started: the bills that come meanwhile are kept, and one
  start when it is over is for all of them (the length of a run is the server's `next` less its `since`, never the phone's clock). Started
  once per bill, however often the app is opened; no signal or a lost answer: asked again. Refused by the limit or not set up: the line says
  so, and it is asked again when the app is opened. When the phone failed and not the bill (a download, no memory) it tries once more itself
  at the next opening, and only then Claude. A bill the owner had read here with a tap is not sent. No photo goes anywhere new: it is the
  same task as the button's.
- **Without a signal**: "Read it here now" makes a saved draft on the phone with its photos; nothing is on the server until it is posted.
- **What stands under the goods** (`reader/foot.ts`): GST, freight, discount, round-off, an old balance and a payment are no items. GST at one
  rate goes into the lines, so the cost is GST-inclusive; freight, discount and an old balance are said in the note. The total is what this
  bill comes to, without an old balance. A line whose amount or name could not be read stays on the bill or is named in the note.
  Where the last total differs from the goods, the rows between must explain it (`explain`), or the note says that the lines do not add
  up. Tax beside each line is added to that line; tax that was in the prices all along is not told as added.
  A word nobody thought of ("Puja Offer 29") counts when its figure is exactly what is missing. A last figure that nothing leads to, or
  that could not be read, is named in the note ("The last figure on the bill is …, check the total").
- **Names above their figures** (till rolls): each name goes to the figures under it. When the first figures have no name above them, none is
  guessed: all are asked for. A line without a name never becomes a new item.
  "MRP 30", "HSN 2501", "GST 5%", a unit or a size beside the figures is no name.
- **What proves a figure**: the reading of what is written, never a guess at it. A printed "10250.00" is not 1025000; a rate for a
  hundred is seen as one. A quantity is proved by the usual price only when no other quantity fits better and the price moved by at most
  2%; else the line carries `check`.
- **Paise** behind a dash ("263-00") or in a column of their own are paise. A date beside a payment or an old balance is not the bill's.
- **Packs are counted as packs** (owner, 28 Dec: "10 pkt 50kg each, you typed 500 kg directly"). "10-0 pkt" at "55.50/Kg" for 27,750.00 is 10
  packs at ₹2,775 holding 50 kg: the size is amount ÷ rate ÷ packs (`reader/packs.ts`). A new item gets both units (Pkt + Kg), a known one
  its big unit with this size (0108). An item kept only in kg stays in kg, for the same money. Loose kg beside the packs ("2-10 pkt"): the
  whole line in kg, with `check`. A size nobody makes, or one unlike the item's own, carries `check`. The same rule runs once more when any
  draft is opened (`lib/paperPacks.ts`), so Claude's drafts and those read before this follow it. Stock in kg and the amount never change by it.
  Weighed goods (1,999 kg in 40 packs) go in as kg, marked. The size the owner gave an item counts over the paper's. A count or a rate not
  read for sure, a count without its unit, and "30" among "20- 0" and "5- 0" carry `check`: nothing else says what a pack holds.
  `ai-entry.mjs` refuses a draft whose pack size contradicts amount ÷ rate ÷ packs.
- **Ledger prints** (`reader/voucher.ts`): a voucher without headings, from "To Sales A/c" to "New Ref 3610 86,490.00 Dr", which gives number
  and total. More than one on the photo: the whole one is read, the others are named in the note, for a photo each.
  It needs its head or its reference: a rate with a unit stands on ordinary bills too. A credit note or a return is not read at all; it
  waits for Claude or the owner. Rows above the first or below the last line that look like goods are named in the note.
- **A pen on real paper** (owner, 28 Dec: "unable to read files accurately"; seven bills; `reader/glued.ts`). A scribble, a circle or the word
  "Total" touching a figure was read as part of it (₹89,28,840 for 28,840). Such a figure is cut only when the lines, read as they stand,
  come to what is left, at least four digits of it; never by one figure alone, never when a named line above has no amount, when its commas
  stand where they belong, or when a longer rest fits as well with a first figure lost in a line. "6D.1260",
  "850/-3400", "4500-W", "28,840200": the count, the rate and the "=00" are taken off the amount. "28/12126" is a day (a stroke read as a 1),
  within the last 45 days only.
- **Count times rate by hand** ("K1>10X1210 = 12100", "3 peti … 1500/- 4500") gives quantity and rate when it gives the amount. Where it does
  not and the total agrees with it, the amount is repaired and carries `check`. Without the total nothing is repaired.
- **What the sums changed is said**, on printed bills and vouchers too: "Badi: looks like ₹1,400, ₹7,400 fits the total", "The total was read as
  ₹2,800, ₹2,300 fits the rest of the bill", also for the last total behind GST, freight or a discount. The line also shows its strip of the
  photo (`check`). Not where count × rate gives it as well. Without a total to settle it, "looks like "1-2560", taken as ₹2,560".
- **The count in front** (owner, 31 Dec; a bill of six lines "6 pkt Badi 240"; `reader/quick.ts`). Where at least two and at least half of the lines
  begin with a count and a unit, "3 ky", "5 pres" and "4 puds" are read as kg, pkt and pudi, but only if the amount divides by the count
  to half a rupee, only where the word was hard to read (under 0.9), and never where a name of the shop begins so ("5 LG Hing", "3 K Cola",
  "5 Dr Oil"). Every line changed that way carries `check`. "24 Rin soap" stays 24 where the last price says so. "Pudi" is a unit in front
  of a name and a word of one behind it ("Haldi Pudi 24 kg").
- **A day without its stroke** ("2812") is taken only from the last week, where it stands alone or apart from the other writing at the head; never
  behind a word for another number (no, ph, pin, bal, adv, shop …). Under the total only writing with a stroke in it ("2811L") may be passed over
  as that day; a plain figure, "2812/-" and "₹2812" are always told.
- **A word behind the amount** ("310 Jeera") is the owner's own name for the line. It finds the item where the line's own name does
  not (always `check`), and is kept in brackets in `source_text`, so the app learns it; what was learnt from it is looked for behind an amount
  only. Two names for two different items: asked. Words of money or a tick (paid, baki, each, not come) are no names. By hand only: on a
  printed bill "SOAP (LUX)" is the printed name, and nothing is taken off it.
- **Which figure is the amount**: the bill is first taken as it is written, and nothing else is tried where that comes to the total. The amount is
  the last figure of the line ("Badi 12x10 120 2400"; gross, then net). Only where that comes to no total may an earlier one be it that count × rate gives: the last ones are then the sum so far, or stand on the paper behind ("27 beside ₹4,500 is left out").
- **"1,25000"** is a lakh whose second comma was not read, unless the total says 1,250.00; `check` in any case. "200g x 15" is a size and a count.
  Six figures are a PIN code only where they stand alone ("Cuttack 753001"): a line of a lakh was taken for the head of the bill and left out unsaid.
- **A rupee** more or less than the total is said where every figure is in whole rupees: there is nothing to round.
- Printed rows: a figure put right by count × rate in its own columns is not named, those three agree on paper.
- **The paper beside or behind the bill**: a figure right of where the amounts of that photo end is no amount; one that nothing explains is named in the
  note. Goods proven by count times rate are never left out so that the rest adds up.
- **Too unclear** (`poor`): by hand, less than half of the lines are of use: a known item, a name or a short code ("T14") read clearly, or a count that a rate proves. That the
  amounts add up is no longer enough: the bill of 31 Dec did, with every name and every quantity missing. No draft is made;
  the photo waits for Claude, and the screen says so. "Read here" makes the draft all the same.
- **Squeezed print**: on a page that is otherwise read surely, a doubtful piece is read again two and three times as wide; the surer reading
  stands, for names only: a rate or an amount keeps its doubt. Handwriting is left as it is.
- **A name not read for sure** is offered as one tap ("Find or add …"): it searches, and "+ Create" opens with the pack of the paper. It is
  never picked.
- **Order of the note**: first what is said of the bill, then of its lines, then how many more lines there are to check (1,000 letters fit).
- **Where the bill ends**: at a total with nothing but its own rows below. A page total, "C/F" or a sum without a word goes on when goods
  follow. A bare figure between two sums is a line of its own that asks what it is for; it never takes the name above it. The head
  of the bill, printed again on the next photo, is no goods.
- **A figure worked out is no proof** (`Figure.made`): quantity × rate may fill in an amount, never confirm it.
- **Doubt is said, never smoothed over**: a quantity that quantity × rate disproves is flagged, a unit the item does not have is asked, a
  date nobody could read is marked beside the date box. Such a quantity is not learnt from.
- **A phone that cannot do it** (no OffscreenCanvas, or it died twice on the same bill): the bill waits for Claude as before.

Silent corruption first: a wrong digit that still adds up (the rate is compared with the last cost); a remembered name for a look-alike
item (rate must fit, `check` flag, photo beside the line); a size taken as a quantity ("400g" stays in the name); free goods missed; a date
not read (today, said in the note). Drafts only: nothing is posted, and stock and balances do not move, before the owner posts the bill.

Known limits: a misread count of packs on a **new** item (4 for 8) that still gives a usual size (50 kg for 25) cannot be told from
the paper: weight and money are right, the pack is not; not yet tried on a real phone; printed bills far better than handwriting for names; writing crossed out or written over is not read (it waits for Claude); the writing on a bill read without a
signal is not learnt, and the same photos sent later could make a second draft (the duplicate-bill question covers the posting). A send that
got no answer must be tried again or cancelled before the phone reads the photos itself. An item named like a total ("Total Mint") beside an
unlabelled sum can still be taken for the total; the note then says that the lines do not add up.
