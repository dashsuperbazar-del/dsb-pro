import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, run, PLACEHOLDER_KEY } from './ai-entry.mjs';

test('sends only to the ai_* RPCs with the key in the header, never the body', () => {
  const { url, init } = buildRequest('catalog', 'sugar', {});
  assert.match(url, /\/rest\/v1\/rpc\/ai_catalog$/);
  assert.equal(init.headers['x-dsb-ai-key'], PLACEHOLDER_KEY);
  assert.match(PLACEHOLDER_KEY, /^dsbai_[0-9a-f]{64}$/);
  assert.deepEqual(JSON.parse(init.body), { p_q: 'sugar' });
  const d = buildRequest(
    'draft',
    'x.json',
    { DSB_AI_KEY: 'k' },
    () => '{"client_id":"c","lines":[]}',
  );
  assert.match(d.url, /ai_draft_upsert$/);
  assert.equal(d.init.headers['x-dsb-ai-key'], 'k');
  assert.ok(!d.init.body.includes('"k"'));
  assert.throws(() => buildRequest('post', '', {}), /unknown command/);
});

test('an {error} answer fails the command', async () => {
  const f = async () => new Response('{"error":"DSB_AI_INVALID: 1 to 200 lines"}', { status: 200 });
  await assert.rejects(run(['mine', 'ai_draft'], {}, f), /1 to 200 lines/);
  const ok = async () => new Response('[{"id":"1"}]', { status: 200 });
  assert.deepEqual(await run(['suppliers', 'b'], {}, ok), [{ id: '1' }]);
});

test('photo: base64 body to ai_draft_photo with the type from the file name', () => {
  const r = buildRequest('photo', 'd1', {}, undefined, 'Bill.JPG', () =>
    Buffer.from([255, 216, 255]),
  );
  assert.match(r.url, /ai_draft_photo$/);
  assert.deepEqual(JSON.parse(r.init.body), {
    p_draft_id: 'd1',
    p_mime: 'image/jpeg',
    p_base64: '/9j/',
  });
  assert.throws(
    () => buildRequest('photo', 'd1', {}, undefined, 'bill.pdf', () => Buffer.from([1])),
    /\.jpg/,
  );
  assert.throws(
    () => buildRequest('photo', 'd1', {}, undefined, 'b.png', () => Buffer.alloc(4_000_001)),
    /over 4 MB/,
  );
});

test('learning: hint and learned go to their RPCs', () => {
  const h = buildRequest(
    'hint',
    'Banti Klash',
    {},
    undefined,
    'Atta 1kg',
    undefined,
    'Sarvottam Atta 1kg',
  );
  assert.match(h.url, /ai_hint_save$/);
  assert.deepEqual(JSON.parse(h.init.body), {
    p_hint: { supplier: 'Banti Klash', written: 'Atta 1kg', means: 'Sarvottam Atta 1kg' },
  });
  assert.throws(() => buildRequest('hint', 'x', {}, undefined, 'only'), /needs/);
  assert.deepEqual(JSON.parse(buildRequest('learned', undefined, {}).init.body), {
    p_supplier: '',
  });
});

test('draft: a new item must come with its name and units, so the owner never types them again', () => {
  const send = (line) => () =>
    buildRequest('draft', 'x.json', {}, () => JSON.stringify({ client_id: 'c', lines: [line] }));
  const fresh = { proposed_item_name: 'Sarvottam Atta 5kg', qty: 2, unit_price_paise: 100 };
  assert.throws(send(fresh), /line 1.*unit1/);
  assert.throws(send({ ...fresh, unit_level: 2, proposed_item: { unit1: 'Bag' } }), /unit_level 2/);
  assert.throws(send({ ...fresh, proposed_item: { unit1: 'Bag', unit2: 'Pkt' } }), /conv1/);
  assert.throws(send({ qty: 1, unit_price_paise: 1 }), /item_id or proposed_item_name/);
  send({ ...fresh, unit_level: 2, proposed_item: { unit1: 'Bag', unit2: 'Pkt', conv1: 10 } })();
  send({ item_id: 'i', qty: 1, unit_price_paise: 1 })();
});

test('crashes: what broke on the phones, 2 days unless told', () => {
  assert.match(buildRequest('crashes', undefined, {}).url, /ai_crash_reports$/);
  assert.deepEqual(JSON.parse(buildRequest('crashes', undefined, {}).init.body), { p_days: 2 });
  assert.deepEqual(JSON.parse(buildRequest('crashes', '30', {}).init.body), { p_days: 30 });
  assert.throws(() => buildRequest('crashes', 'all', {}), /days/);
});

test('scans: list, save a page as a file, and say why one cannot be read', async () => {
  assert.match(buildRequest('scans', undefined, {}).url, /ai_scans$/);
  assert.deepEqual(
    JSON.parse(buildRequest('unreadable', 's1', {}, undefined, ' Too dark ').init.body),
    {
      p_draft_id: 's1',
      p_reason: 'Too dark',
    },
  );
  assert.throws(() => buildRequest('unreadable', 's1', {}), /why/);
  assert.throws(() => buildRequest('scan-photo', 'p1', {}), /file name/);
  const saved = [];
  const reply = { mime: 'image/webp', page: 2, data: Buffer.from('photo').toString('base64') };
  const out = await run(
    ['scan-photo', 'p1', '/tmp/bill.jpg'],
    {},
    async () => ({ ok: true, status: 200, text: async () => JSON.stringify(reply) }),
    (file, bytes) => saved.push([file, bytes.toString()]),
  );
  assert.deepEqual(out, { saved: '/tmp/bill.webp', page: 2 });
  assert.deepEqual(saved, [['/tmp/bill.webp', 'photo']]);
});

test('draft: what a handwritten bill does not say is flagged, never a refusal', () => {
  const send = (l) => buildRequest('draft', 'b.json', {}, () => JSON.stringify({ lines: [l] }));
  const unclear = { flags: ['name_unclear'], source_text: 'TAARAA 20-00', qty: 20 };
  const strip = { page: 1, top: 14.5, bottom: 19 };
  assert.ok(send({ ...unclear, strip }));
  assert.throws(() => send({ ...unclear, source_text: ' ' }), /source_text/);
  assert.throws(() => send({ ...unclear, strip: { page: 1, top: 19, bottom: 14 } }), /strip/);
  assert.throws(() => send({ ...unclear, strip: { top: 1, bottom: 2 } }), /strip/);
  assert.ok(send({ proposed_item_name: 'Toy 20', flags: ['unit_unclear'], qty: 20 }));
  assert.throws(() => send({ flags: ['unit_unclear'], qty: 20 }), /needed/);
  assert.throws(() => send({ item_id: 'x', flags: ['qty_unclear'], qty: 1 }), /printed_line_total/);
  assert.ok(send({ item_id: 'x', flags: ['qty_unclear'], qty: 1, printed_line_total_paise: 5 }));
  assert.ok(send({ item_id: 'x', flags: ['qty_unclear'], qty: 1, printed_line_total_paise: 0 }));
  assert.throws(
    () => send({ item_id: 'x', flags: ['qty_unclear'], qty: 1, printed_line_total_paise: null }),
    /printed_line_total/,
  );
});

test('draft: a guess never travels as the item; a waiting bill is sent with the note it was read with', () => {
  const body = (d) =>
    JSON.parse(buildRequest('draft', 'b.json', {}, () => JSON.stringify(d)).init.body);
  const l = {
    flags: ['name_unclear'],
    source_text: 'TAAY',
    qty: 1,
    item_id: 'g',
    proposed_item_name: 'Taay',
  };
  const sent = body({ client_id: 'c', lines: [l] }).p_draft.lines[0];
  assert.equal(sent.item_id, undefined);
  assert.equal(sent.proposed_item_name, undefined);
  assert.deepEqual(sent.proposed_item, { guess_item_id: 'g' });
  const ok = { item_id: 'i', qty: 1, unit_price_paise: 1 };
  assert.throws(() => body({ id: 's1', lines: [ok] }), /scan_note is needed/);
  assert.equal(body({ id: 's1', scan_note: null, lines: [ok] }).p_draft.scan_note, null);
});

test('draft: what one pack holds goes with its unit, and only on a line counted in packs', () => {
  const line = (more) => ({
    lines: [
      {
        item_id: 'a',
        qty: 10,
        unit_level: 1,
        unit_price_paise: 277500,
        proposed_item: { holds: 50, holds_unit: 'Kg' },
        ...more,
      },
    ],
  });
  const send = (d) => buildRequest('draft', 'b.json', {}, () => JSON.stringify(d));
  assert.doesNotThrow(() => send(line({})));
  assert.throws(() => send(line({ proposed_item: { holds: 50 } })), /holds_unit/);
  assert.throws(() => send(line({ proposed_item: { holds: 0, holds_unit: 'Kg' } })), /holds/);
  // Also where the name could not be read.
  assert.throws(
    () => send(line({ flags: ['name_unclear'], source_text: 'SUG', proposed_item: { holds: 50 } })),
    /holds_unit/,
  );
  // As text the app would leave it out, and count the item's own size.
  assert.throws(() => send(line({ proposed_item: { holds: '50', holds_unit: 'Kg' } })), /number/);
  // A rounded rate gives another amount than the paper's: 3 x 116.67 is 350.01.
  const rated = (qty, unit_price_paise, printed_line_total_paise) =>
    line({ proposed_item: undefined, qty, unit_price_paise, printed_line_total_paise });
  assert.throws(() => send(rated(3, 11667, 35000)), /350\.01, not 350: .*unit_price_paise 0/);
  assert.throws(() => send(rated(1000, 333, 333300)), /send unit_price_paise 0/);
  assert.doesNotThrow(() => send(rated(3, 0, 35000)));
  assert.doesNotThrow(() => send(rated(12, 5250, 63000)));
  assert.doesNotThrow(() => send(rated(2.5, 333, 833)));
  // What the bill itself has wrong (a discount, a slip) stays as it is written, for the owner.
  assert.doesNotThrow(() => send(rated(10, 10000, 95000)));
  // The figures on the paper say how much one holds.
  const paper = {
    source_text: 'SUGAR 10-0 pkt 55.50/Kg 27,750',
    printed_line_total_paise: 2775000,
  };
  assert.doesNotThrow(() => send(line(paper)));
  const five = { proposed_item: { holds: 5, holds_unit: 'Kg' } };
  assert.throws(() => send(line({ ...paper, ...five })), /is 50 Kg/);
  const fresh = (conv1) => ({ ...paper, item_id: undefined, proposed_item_name: 'Sugar', proposed_item: { unit1: 'Pkt', unit2: 'Kg', conv1 } }); // prettier-ignore
  assert.throws(() => send(line(fresh(25))), /is 50 Kg/);
  assert.doesNotThrow(() => send(line(fresh(50))));
  // 500 kg that "hold 50" would be 25 tonnes.
  assert.throws(() => send(line({ qty: 500, unit_level: 2 })), /unit_level 1/);
});
