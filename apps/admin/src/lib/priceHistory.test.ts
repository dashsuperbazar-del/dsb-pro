import { describe, expect, it } from 'vitest';
import type { ItemPurchasePrice } from '@dsb-pro/adapters';
import { chartPoints, newestPurchase, pricePoints, priceSummary } from './priceHistory';

const row = (date: string, baseQty: number, lineTotalPaise: number, createdAt = date) =>
  ({
    billId: date + createdAt,
    lineNo: 1,
    createdAt,
    businessDate: date,
    partyId: null,
    unitName: 'case',
    unitLevel: 1,
    qty: 1,
    baseQty,
    unitPricePaise: lineTotalPaise,
    lineTotalPaise,
  }) as never;

describe('price history', () => {
  it('compares purchases in different units by cost per base unit, oldest first', () => {
    const pts = pricePoints([row('2026-10-05', 12, 1200), row('2026-10-01', 24, 2160)]);
    expect(pts.map((p) => [p.date, p.perBasePaise])).toEqual([
      ['2026-10-01', 90],
      ['2026-10-05', 100],
    ]);
    expect(priceSummary(pts)).toEqual({ last: 100, min: 90, max: 100, changeFromPrevious: 10 });
  });
  it('ignores rows without a base quantity and handles empty or single histories', () => {
    expect(pricePoints([row('2026-10-01', 0, 100)])).toEqual([]);
    expect(priceSummary([])).toBeNull();
    const one = pricePoints([row('2026-10-01', 2, 100)]);
    expect(priceSummary(one)?.changeFromPrevious).toBeNull();
    expect(chartPoints(one)).toEqual([]);
  });
  it('draws a flat series in the middle and spans the width', () => {
    const pts = chartPoints(pricePoints([row('2026-10-01', 1, 50), row('2026-10-02', 1, 50)]));
    expect(pts.map((p) => p.y)).toEqual([50, 50]);
    expect(pts[0]!.x).toBe(12);
    expect(pts[1]!.x).toBe(308);
  });
});

describe('same-day purchases', () => {
  it('the bill entered later is the last price', () => {
    const pts = pricePoints([
      row('2026-10-17', 10, 1100, '2026-10-17T15:00:00Z'),
      row('2026-10-17', 10, 1000, '2026-10-17T10:00:00Z'),
    ]);
    expect(priceSummary(pts)).toMatchObject({ last: 110, changeFromPrevious: 10 });
  });
});

it('the newest purchase goes by bill date, not by when it was typed, and skips free lines', () => {
  const buy = (businessDate: string, createdAt: string, lineTotalPaise: number) =>
    ({ businessDate, createdAt, lineTotalPaise, lineNo: 1 }) as never;
  const newest = buy('2026-12-10', 'b', 500);
  expect(newestPurchase([buy('2026-12-01', 'z', 400), newest, buy('2026-12-12', 'c', 0)])).toBe(
    newest,
  );
  expect(newestPurchase([])).toBeNull();
});
it('takes the later line of one bill as the last price, whichever way the rows arrive', () => {
  const line = (lineNo: number, total: number) => ({
    ...(row('2026-10-17', 10, total) as ItemPurchasePrice),
    lineNo,
  });
  for (const rows of [
    [line(1, 1000), line(2, 1200)],
    [line(2, 1200), line(1, 1000)],
  ]) {
    expect(priceSummary(pricePoints(rows))!.last).toBe(120);
    expect(newestPurchase(rows)!.lineNo).toBe(2);
  }
});
