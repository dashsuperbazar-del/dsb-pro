import { expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import { readBill } from './readBill';

// Every way to write a line with every other column, foot and head, at random. Two reviews had each found ways to write a
// bill that nobody had thought of: here nobody has to. What matters most is that nothing is wrong without a word.
const NAMES = 'Badi,Papad,Hing Dana,Suji,Maida Fine,Besan,Poha Thick,Jeera,Elaichi,Kismis,Rin Bar'.split(','); // prettier-ignore
const about = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [],
  supplierId: null,
  supplierName: 'Zutra Traders',
  note: null,
};
/** What a digit is taken for when it is read wrong. */
const LIKE = '6778960134';

function bills(count: number, seed: number, damaged: boolean) {
  let s = seed;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
  const seen = { right: 0, silent: [] as string[], asked: 0 };
  for (let n = 0; n < count; n++) {
    const line = pick([
      'n',
      'n q',
      'q n',
      'n qxr',
      'n bxp',
      'n q pkt',
      'n q@r',
      'k. n',
      'n q r/-',
      'q u n',
    ]);
    const mid = pick(['', '', 'rate', 'q rate', 'pieces', 'gross', 'mrp', '5%']);
    const last = pick(['', '', '', 'sum so far', 'stray', 'number', 'group']);
    const net = pick([1, 1, 0.95, 1.05]);
    const foot = pick(['', 'Total', 'bare', 'GST', 'Less', 'Old bal', 'Freight', 'Paid']);
    const head = pick(['', '', 'Page', 'Bill No', 'Quality is our motto', 'Mob 9437012345']);
    const rates = pick([[2, 5, 8, 9, 12, 18], [10, 25, 48, 60, 95, 210], [165, 260, 450, 640, 1210]]); // prettier-ignore
    const right = pick([760, 800, 860]);
    const put: Put[] = [['Date 27/12/26', 560, 60]];
    let y = 110;
    /** Ends at `x`. */
    const to = (t: string | number, x: number) => put.push([String(t), x - String(t).length * 16.5, y]) - 1; // prettier-ignore
    if (head) put.push([head, 300, y]);
    if (/^(Page|Bill)/.test(head)) to(5, right);
    const want: number[] = [];
    const amounts: number[] = [];
    const counts: number[] = [];
    let gross = 0;
    let group = 0;
    for (let k = 0; k <= pick([0, 1, 2, 3, 5]); k++) {
      y += 70;
      const [name, q, r, p] = [NAMES[k]!, pick([1, 2, 3, 5, 8, 12, 24]), pick(rates), pick([10, 12, 24])]; // prettier-ignore
      const pieces = line === 'n bxp' || mid === 'pieces' ? q * p : q;
      const amount = Math.round(pieces * r * net);
      const u = pick(['kg', 'ky', 'K', 'pkt', 'pres', 'puds']);
      const text = { n: name, 'n q': `${name} ${q}`, 'q n': `${q} ${name}`, 'n qxr': `${name} ${pieces}x${r}`, 'n bxp': `${name} ${q}x${p}`, 'n q pkt': `${name} ${q} pkt`, 'n q@r': `${name} ${pieces}@${r}`, 'k. n': `${k + 1}. ${name}`, 'n q r/-': `${name} ${q} ${r}/-`, 'q u n': `${q} ${u} ${name}` }[line]!; // prettier-ignore
      put.push([text, 40, y]);
      counts.push(q);
      const free = 40 + text.length * 16.5 + 90 < right - 180;
      if (mid && free) {
        const t = { rate: r, 'q rate': r, pieces, gross: pieces * r, mrp: Math.round(r * 1.3), '5%': '5%' }[mid]!; // prettier-ignore
        to(t, right - 180);
        if (mid === 'q rate' && line === 'n') to(pieces, right - 290);
      }
      amounts.push(to(amount, right));
      want.push(amount);
      gross += pieces * r;
      group += amount;
      if (last === 'sum so far') to(want.reduce((a, b) => a + b, 0), Math.min(right + 170, 990)); // prettier-ignore
      if (last === 'stray') to(pick([11, 27, 58, 90]), 985);
      if (last === 'number') to(`(${k + 1})`, right + 90);
      if (last === 'group' && k % 2) {
        to(group, Math.min(right + 170, 990));
        group = 0;
      }
    }
    const sum = want.reduce((a, b) => a + b, 0);
    let total: number | null = foot ? sum : null;
    const under = (t: string, v: number) => {
      y += 70;
      if (t) put.push([t, right - 420, y]);
      amounts.push(to(v, right));
    };
    if (foot === 'GST' && net === 1.05) {
      under('Total', gross);
      under('GST', sum - gross);
      under('Total', sum);
    } else if (foot) {
      under(foot === 'bare' ? '' : 'Total', sum);
      const by = { GST: Math.round(sum / 20), Less: -Math.ceil(sum / 10), 'Old bal': 1200, Freight: 50, Paid: -Math.ceil(sum / 2) }[foot]; // prettier-ignore
      // A bill of less than ten rupees is none.
      if (by && sum + by > 9) {
        under(foot, Math.abs(by));
        under(foot === 'Paid' ? 'Bal' : foot === 'Less' ? 'Net' : 'Total', sum + by);
        if (/GST|Less|Freight/.test(foot)) total = sum + by;
      }
    }
    if (damaged) {
      const i = pick(amounts);
      const [t, x, at] = put[i]!;
      const k = Math.floor(next() * t.length);
      const wrong = t.slice(0, k) + LIKE[Number(t[k])] + t.slice(k + 1);
      put[i] = [wrong, x, at, { sure: 0.7, or: { [k]: t[k]! }, sharp: true }];
    }
    const b = readBill([fakePage(put)], about, { items: [], bought: [], written: [] });
    const got = b?.lines.map((l) => (l.printed_line_total_paise ?? NaN) / 100).join();
    const says = b?.printed_total_paise === undefined ? null : b.printed_total_paise / 100;
    if (line === 'q u n' && got === want.join())
      for (const [i, l] of b!.lines.entries())
        if (l.qty !== counts[i] && !/check|qty/.test(l.flags.join()))
          seen.silent.push(`${l.qty} for ${counts[i]}: ${l.source_text}`);
    if (got === want.join() && says === total) seen.right++;
    else if (!b || b.poor) seen.asked++;
    else if (
      !/add up to ₹[\d,.]+ but|May be items|Not in the total|was read as|looks like|left out|Total not read/.test(b.ai_note!) // prettier-ignore
    )
      seen.silent.push(`${put.map(([t]) => t).join(' | ')} => ${got} / ${says}`);
  }
  return seen;
}

test('bills written in every way: read right, or asked about', () => {
  const { right, silent } = bills(600, 20261228, false);
  expect(silent).toEqual([]);
  expect(right).toBeGreaterThan(500);
}, 30_000);

test('the same with one figure that was read wrong', () => {
  const { right, silent } = bills(600, 7919, true);
  expect(silent).toEqual([]);
  expect(right).toBeGreaterThan(400);
}, 30_000);
