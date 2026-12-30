#!/usr/bin/env node
// AI3: the AI side of AI Entries (docs/AI_ENTRIES_DESIGN.md). Calls only the ai_* RPCs of MIG 0097-0115.
// The shop's AI key travels in the x-dsb-ai-key header. In a Claude cloud session it is a network secret
// injected by the proxy, so the key never appears here; DSB_AI_KEY may hold it elsewhere. The anon key is
// public (it ships in the app). Nothing here can post a bill, pay, or read stock.
//
//   node scripts/ai-entry.mjs catalog "sugar"        items: names, units, packs, last cost
//   node scripts/ai-entry.mjs suppliers "banti"      supplier names
//   node scripts/ai-entry.mjs draft bill.json        create (client_id) or edit (id) a draft
//   node scripts/ai-entry.mjs mine ai_draft          this key's drafts by status
//   node scripts/ai-entry.mjs learned "banti"        what the owner taught + what posted drafts became (MIG 0099)
//   node scripts/ai-entry.mjs hint "<supplier>" "<written>" "<means>"   save what the owner said (supplier may be "")
//   node scripts/ai-entry.mjs photo <draft-id> bill.jpg   attach the bill photo (jpeg/png/webp, ≤4 MB; MIG 0098)
//   node scripts/ai-entry.mjs scans                       bills photographed in the app, waiting to be read (MIG 0104)
//   node scripts/ai-entry.mjs scan-photo <photo-id> out   save one waiting page as out.webp/.jpg/.png
//   node scripts/ai-entry.mjs unreadable <scan-id> "<why>"   the photo cannot be read; the owner sees why
//   node scripts/ai-entry.mjs crashes 2                   what broke on the shop's phones in the last 2 days (MIG 0115)
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_URL = 'https://zmtvvdgsbdwhowrzkcwr.supabase.co';
export const DEFAULT_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InptdHZ2ZGdzYmR3aG93cnprY3dyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg1MTY2NjgsImV4cCI6MjEwNDA5MjY2OH0.I6O33AReqJBkKwgtzejlS31Djwmdrp5pVF6Mxj4gnig';
// Same format as a real key; the proxy swaps in the saved secret.
export const PLACEHOLDER_KEY = 'dsbai_' + '0'.repeat(64);

// A new item without its units makes the owner type the name, the units, the quantity and the rate again.
// Refused here, before anything is sent, so the draft arrives ready to save in one tap.
// 0105: what the paper does not say is never a reason to refuse. The line says so in its flags and the owner picks:
//   name_unclear  no item and no name: source_text is what can be made out, strip is where it is on the photo
//   unit_unclear  the unit of the quantity is not written and not known
//   qty_unclear   the quantity cannot be read or worked out: send qty 1 and printed_line_total_paise
/** "55.50/Kg" on the line: its amount ÷ that rate is how much came. */
function weightOnPaper(l) {
  const [, rate, of] =
    /(\d[\d,]*(?:\.\d+)?)\s?\/\s?(kgs?|ltrs?)\b/i.exec(l.source_text ?? '') ?? [];
  const per = Number((rate ?? '').replace(/,/g, '')) * 100;
  const paise = l.printed_line_total_paise ?? Number(l.qty) * Number(l.unit_price_paise ?? 0);
  return per > 0 && paise > 0 && Number(l.qty) > 0 ? { all: paise / per, of } : null;
}
const sameUnit = (a, b) =>
  String(a ?? '')
    .trim()
    .toLowerCase()
    .replace(/s$/, '')
    .replace(/^ltr$/, 'l') === b.toLowerCase().replace(/s$/, '').replace(/^ltr$/, 'l');
export function checkLines(lines) {
  (Array.isArray(lines) ? lines : []).forEach((l, i) => {
    const at = `line ${i + 1}`;
    if (!l) return;
    const flags = Array.isArray(l.flags) ? l.flags : [];
    if (l.strip) {
      const { page, top, bottom } = l.strip;
      if (!(Number.isInteger(page) && page > 0 && top >= 0 && bottom <= 100 && top < bottom))
        throw new Error(
          `${at}: strip is {page, top, bottom}: % of the page's height, top above bottom`,
        );
    }
    // 0 is a real amount: a free sample.
    if (flags.includes('qty_unclear') && !(Number(l.printed_line_total_paise ?? -1) >= 0))
      throw new Error(`${at}: qty_unclear needs printed_line_total_paise`);
    // A rate rounded to whole paise is not the paper's: the app would multiply it, 1000 x 3.33 for 3,333.00. On cheap goods a
    // misread digit makes as small a gap.
    const [qty, rate, amount] = [l.qty, l.unit_price_paise, l.printed_line_total_paise].map(Number);
    if (rate > 0 && amount > 0 && qty > 0 && Math.round(qty * rate) !== amount) {
      if (Math.abs(qty * rate - amount) <= qty / 2 + 0.5)
        throw new Error(
          `${at}: ${l.qty} x ${rate / 100} is ${(qty * rate) / 100}, not ${amount / 100}: look at both again; if the amount is as written, send unit_price_paise 0: the amount counts`,
        );
    }
    const { holds, holds_unit: of } = l.proposed_item ?? {};
    if (
      holds !== undefined &&
      !(
        typeof holds === 'number' &&
        holds > 0 &&
        typeof of === 'string' &&
        (l.unit_level ?? 1) === 1
      )
    )
      throw new Error(
        `${at}: holds (how much one pack holds, a number) needs holds_unit, and unit_level 1: the pack`,
      );
    const kg = weightOnPaper(l);
    const packed = holds ?? (l.item_id ? undefined : l.proposed_item?.conv1);
    // 1% off is a rate that was rounded; more is a pack of another size, and the stock would be wrong.
    if (
      kg &&
      typeof packed === 'number' &&
      (l.unit_level ?? 1) === 1 &&
      !flags.includes('qty_unclear')
    ) {
      const each = kg.all / Number(l.qty);
      if (sameUnit(of ?? l.proposed_item?.unit2, kg.of) && Math.abs(each - packed) > each * 0.01)
        throw new Error(
          `${at}: a pack holds ${packed} here, but amount ÷ rate ÷ packs is ${Number(each.toFixed(3))} ${kg.of}`,
        );
    }
    if (flags.includes('name_unclear')) {
      if (!String(l.source_text ?? '').trim())
        throw new Error(`${at}: name_unclear needs source_text (what can be made out)`);
      return;
    }
    if (l.item_id) return;
    if (!String(l.proposed_item_name ?? '').trim())
      throw new Error(`${at}: item_id or proposed_item_name is needed`);
    // The name is clear, its units are not: the owner names the unit once, on the bill.
    if (flags.includes('unit_unclear')) return;
    const p = l.proposed_item ?? {};
    const name = (v) => typeof v === 'string' && v.trim() !== '';
    const count = (v) => typeof v === 'number' && v > 0;
    if (!name(p.unit1))
      throw new Error(
        `${at}: a new item needs proposed_item.unit1 (and unit2 + conv1 when it is sold in packs), biggest unit first`,
      );
    if (name(p.unit2) !== count(p.conv1))
      throw new Error(`${at}: unit2 and conv1 (how many unit2 in one unit1) go together`);
    if (name(p.unit3) !== count(p.conv2) || (name(p.unit3) && !name(p.unit2)))
      throw new Error(`${at}: unit3 needs unit2 and conv2 (how many unit3 in one unit2)`);
    if (!name(p[`unit${l.unit_level ?? 1}`]))
      throw new Error(`${at}: unit_level ${l.unit_level} is not one of the item's units`);
  });
}

const CALLS = {
  catalog: (a) => ['ai_catalog', { p_q: a ?? '' }],
  suppliers: (a) => ['ai_suppliers', { p_q: a ?? '' }],
  draft: (a, read) => {
    if (!a) throw new Error('draft needs a JSON file');
    const draft = JSON.parse(read(a));
    checkLines(draft?.lines);
    // The owner can add names while a bill is being read: the server compares, so they are never missed.
    if (draft?.id && draft.scan_note === undefined)
      throw new Error('scan_note is needed with id: the note as `scans` listed it, or null');
    // A guess is only ever offered: it never travels as the item, whatever version the server is.
    (draft?.lines ?? []).forEach((l) => {
      if (!l?.flags?.includes?.('name_unclear')) return;
      if (l.item_id) l.proposed_item = { ...l.proposed_item, guess_item_id: l.item_id };
      delete l.item_id;
      delete l.proposed_item_name;
    });
    return ['ai_draft_upsert', { p_draft: draft }];
  },
  mine: (a) => ['ai_drafts_mine', { p_status: a ?? 'ai_draft' }],
  learned: (a) => ['ai_learned', { p_supplier: a ?? '' }],
  hint: (supplier, read, written, readBin, means) => {
    if (!written || !means) throw new Error('hint needs "<supplier>" "<written>" "<means>"');
    return ['ai_hint_save', { p_hint: { supplier: supplier ?? '', written, means } }];
  },
  scans: () => ['ai_scans', {}],
  crashes: (a) => {
    if (!/^\d{1,2}$/.test(a ?? '2')) throw new Error('crashes needs a number of days, 1 to 30');
    return ['ai_crash_reports', { p_days: Number(a ?? 2) }];
  },
  'scan-photo': (a, read, out) => {
    if (!a || !out) throw new Error('scan-photo needs a photo id and a file name to save to');
    return ['ai_scan_photo', { p_photo_id: a }];
  },
  unreadable: (a, read, why) => {
    if (!a || !why?.trim()) throw new Error('unreadable needs a scan id and "<why>"');
    return ['ai_scan_problem', { p_draft_id: a, p_reason: why.trim() }];
  },
  photo: (a, read, file, readBin) => {
    if (!a || !file) throw new Error('photo needs a draft id and an image file');
    const ext = file.toLowerCase().split('.').pop();
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[
      ext
    ];
    if (!mime) throw new Error('photo must be .jpg, .png or .webp');
    const bytes = readBin(file);
    if (bytes.length > 4_000_000) throw new Error('photo is over 4 MB: shrink it first');
    return ['ai_draft_photo', { p_draft_id: a, p_mime: mime, p_base64: bytes.toString('base64') }];
  },
};

export function buildRequest(
  cmd,
  arg,
  env = process.env,
  read = (f) => readFileSync(f, 'utf8'),
  arg2 = undefined,
  readBin = (f) => readFileSync(f),
  arg3 = undefined,
) {
  const make = CALLS[cmd];
  if (!make)
    throw new Error(
      `unknown command "${cmd}" (catalog | suppliers | draft | mine | photo | learned | hint | scans | scan-photo | unreadable | crashes)`,
    );
  const [fn, body] = make(arg, read, arg2, readBin, arg3);
  const url = (env.DSB_SUPABASE_URL || DEFAULT_URL).replace(/\/$/, '');
  const anon = env.DSB_SUPABASE_ANON_KEY || DEFAULT_ANON;
  return {
    url: `${url}/rest/v1/rpc/${fn}`,
    init: {
      method: 'POST',
      headers: {
        apikey: anon,
        authorization: `Bearer ${anon}`,
        'content-type': 'application/json',
        'x-dsb-ai-key': env.DSB_AI_KEY || PLACEHOLDER_KEY,
      },
      body: JSON.stringify(body),
    },
  };
}

export async function run(argv, env = process.env, fetchImpl = fetch, write = writeFileSync) {
  const [cmd, arg, arg2, arg3] = argv;
  const { url, init } = buildRequest(cmd, arg, env, undefined, arg2, undefined, arg3);
  const res = await fetchImpl(url, init);
  const text = await res.text();
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    out = text;
  }
  if (!res.ok)
    throw new Error(`HTTP ${res.status}: ${typeof out === 'string' ? out : JSON.stringify(out)}`);
  // The ai_* functions return {error} instead of raising, so the call is still counted.
  if (out && typeof out === 'object' && !Array.isArray(out) && out.error)
    throw new Error(String(out.error));
  if (cmd === 'scan-photo') {
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[out.mime];
    if (!ext) throw new Error('unexpected photo type');
    const file = `${arg2.replace(/\.(jpe?g|png|webp)$/i, '')}.${ext}`;
    write(file, Buffer.from(out.data, 'base64'));
    return { saved: file, page: out.page };
  }
  return out;
}

const entry = (() => {
  try {
    return pathToFileURL(realpathSync(process.argv[1] ?? '')).href;
  } catch {
    return '';
  }
})();
if (import.meta.url === entry) {
  run(process.argv.slice(2))
    .then((r) => console.log(JSON.stringify(r, null, 2)))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
