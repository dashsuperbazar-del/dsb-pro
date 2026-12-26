import { describe, expect, it } from 'vitest';
import {
  findDuplicateBills,
  mergeKnownBills,
  pairAgrees,
  pairLines,
  type ComparedLine,
  type KnownBill,
} from './duplicateBill';

const bill = (over: Partial<KnownBill>): KnownBill => ({
  id: 'b1',
  partyId: 'p1',
  billNo: 'A-12',
  businessDate: '2026-10-18',
  totalPaise: '19450',
  ...over,
});
const cand = (over: Partial<Parameters<typeof findDuplicateBills>[0]> = {}) => ({
  partyId: 'p1',
  billNo: 'a-12 ',
  businessDate: '2026-10-21',
  totalPaise: 100,
  ...over,
});

// The first question asked, or null.
const findDuplicateBill = (...a: Parameters<typeof findDuplicateBills>) =>
  findDuplicateBills(...a)[0] ?? null;

describe('findDuplicateBills', () => {
  it('matches the same supplier bill number (case/space-insensitive), any date', () => {
    const m = findDuplicateBill(cand({ businessDate: '2026-01-01' }), [bill({})]);
    expect(m?.reason).toBe('bill_no');
  });
  it('matches same supplier + same total within 3 days only', () => {
    const c = cand({ billNo: null, totalPaise: 19450 });
    expect(findDuplicateBill(c, [bill({})])?.reason).toBe('total');
    expect(findDuplicateBill(c, [bill({ businessDate: '2026-10-17' })])).toBeNull();
    expect(findDuplicateBill(c, [bill({ businessDate: '2026-10-24' })])?.reason).toBe('total');
    expect(findDuplicateBill({ ...c, totalPaise: 19451 }, [bill({})])).toBeNull();
    expect(findDuplicateBill({ ...c, totalPaise: null }, [bill({})])).toBeNull();
  });
  it('a repeat skips the total check but still checks the bill number', () => {
    const c = cand({ billNo: null, totalPaise: 19450 });
    expect(findDuplicateBill(c, [bill({})], { sameTotal: false })).toBeNull();
    expect(findDuplicateBill(cand(), [bill({})], { sameTotal: false })?.reason).toBe('bill_no');
  });
  it('ignores other suppliers, void bills and bills without a supplier', () => {
    expect(findDuplicateBill(cand(), [bill({ partyId: 'p2' })])).toBeNull();
    expect(findDuplicateBill(cand(), [bill({ status: 'VOID' })])).toBeNull();
    expect(findDuplicateBill(cand({ partyId: null }), [bill({ partyId: null })])).toBeNull();
  });
  it('prefers a bill-number match over a total match', () => {
    const m = findDuplicateBill(cand({ totalPaise: 500 }), [
      bill({ id: 'x', billNo: 'Z', totalPaise: 500 }),
      bill({ id: 'y', businessDate: '2025-01-01' }),
    ]);
    expect(m).toMatchObject({ reason: 'bill_no', bill: { id: 'y' } });
  });
  it('gives every possible duplicate: same number first, then the newest of the same total', () => {
    const c = cand({ totalPaise: 500 });
    const found = findDuplicateBills(c, [
      bill({ id: 'old', billNo: null, totalPaise: 500, businessDate: '2026-10-19' }),
      bill({ id: 'new', billNo: null, totalPaise: 500, businessDate: '2026-10-22' }),
      bill({ id: 'no', businessDate: '2025-01-01' }),
      bill({ id: 'far', billNo: null, totalPaise: 500, businessDate: '2026-11-22' }),
    ]);
    expect(found.map((m) => m.bill.id)).toEqual(['no', 'new', 'old']);
  });
  it('a bill saved without a number ("NOBILL", "-", "0") matches on its total and date only', () => {
    for (const no of ['NOBILL', 'no bill', 'NA', 'N/A', '-', '0', '00', 'बिना बिल', '०', ' ']) {
      const other = bill({ billNo: no, totalPaise: '2608100', businessDate: '2026-12-20' });
      const c = cand({ billNo: no, totalPaise: 166400, businessDate: '2026-12-26' });
      expect(findDuplicateBill(c, [other]), no).toBeNull();
      // The same amount a day apart is still asked about, whatever stands in the number.
      const same = { ...c, totalPaise: 2608100, businessDate: '2026-12-21' };
      expect(findDuplicateBill(same, [other])?.reason, no).toBe('total');
    }
    for (const no of ['7', 'A-12', 'INV/0/3', '१२'])
      expect(findDuplicateBill(cand({ billNo: no }), [bill({ billNo: no })])?.reason, no).toBe(
        'bill_no',
      );
  });
  it('the same number with the same total is asked about before a newer one with another total', () => {
    const c = cand({ totalPaise: 500 });
    const found = findDuplicateBills(c, [
      bill({ id: 'newer', totalPaise: 900, businessDate: '2026-10-20' }),
      bill({ id: 'same', totalPaise: 500, businessDate: '2026-02-01' }),
    ]);
    expect(found.map((m) => m.bill.id)).toEqual(['same', 'newer']);
  });
  it('merges lists, first source wins', () => {
    const merged = mergeKnownBills(
      [bill({ totalPaise: 1 })],
      [bill({ totalPaise: 2 }), bill({ id: 'b2' })],
    );
    expect(merged.map((b) => `${b.id}:${b.totalPaise}`)).toEqual(['b1:1', 'b2:19450']);
  });
});

describe('a bill voided on another device (backlog 0070)', () => {
  const posted = {
    id: 'b1',
    partyId: 'p1',
    billNo: 'A-7',
    businessDate: '2026-10-20',
    totalPaise: '5000',
    status: 'POSTED',
  };
  const candidate = { partyId: 'p1', billNo: 'A-7', businessDate: '2026-10-20', totalPaise: 5000 };

  it('the server VOID outranks a stale cached POSTED copy: no warning', () => {
    const merged = mergeKnownBills([{ ...posted, status: 'VOID' }], [posted], [posted]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.status).toBe('VOID');
    expect(findDuplicateBill(candidate, merged)).toBeNull();
  });

  it('a VOID copy in a later list still wins over an earlier POSTED one', () => {
    const merged = mergeKnownBills([posted], [{ ...posted, status: 'VOID' }]);
    expect(merged[0]!.status).toBe('VOID');
    expect(findDuplicateBill(candidate, merged)).toBeNull();
  });

  it('a failed server read (no list) keeps warning from what the device has, never blocks', () => {
    const match = findDuplicateBill(candidate, mergeKnownBills([], [posted]));
    expect(match?.reason).toBe('bill_no');
  });
});

describe('pairLines', () => {
  const line = (over: Partial<ComparedLine>): ComparedLine => ({
    itemId: 'i1',
    name: 'Sugar',
    qty: '2',
    unit: 'kg',
    pack: null,
    unitPricePaise: '4500',
    ...over,
  });
  it('puts the same item side by side and says whether quantity, unit and price agree', () => {
    const pairs = pairLines(
      [
        line({ itemId: 'i2', name: 'Salt', qty: '1' }),
        line({ qty: '2.000', unit: 'KG', unitPricePaise: 4500 }),
      ],
      [line({}), line({ itemId: 'i2', name: 'Salt', qty: '3' })],
    );
    expect(pairs.map((p) => [p.name, pairAgrees(p)])).toEqual([
      ['Sugar', true],
      ['Salt', false],
    ]);
  });
  it('one item on two lines: the equal lines are paired first, and each line is used once', () => {
    const pairs = pairLines(
      [line({ qty: '1' }), line({ qty: '2' })],
      [line({ qty: '2' }), line({ qty: '5' })],
    );
    expect(pairs.map((p) => p.mine?.qty)).toEqual(['2', '1']);
  });
  it('an item that was corrected since has a new id: its name still pairs it; other lines stand alone', () => {
    const pairs = pairLines(
      [line({ itemId: 'new' }), line({ itemId: 'i9', name: 'Tea' })],
      [line({ itemId: 'old', name: 'sugar ' }), line({ itemId: 'i8', name: 'Rice' })],
    );
    expect(pairs.map((p) => [p.name, !!p.mine, !!p.saved])).toEqual([
      ['sugar ', true, true],
      ['Rice', false, true],
      ['Tea', true, false],
    ]);
  });
});
