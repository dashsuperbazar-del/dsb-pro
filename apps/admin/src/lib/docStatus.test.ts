import { expect, test } from 'vitest';
import { billMark, paidShare, saleMark, topParties } from './docStatus';

const s = (status: string, outstandingPaise: string | null) => ({
  status: status as never,
  outstandingPaise,
  allocatedPaise: null,
  returnedPaise: null,
});

test('a bill is Credit, Partial or Paid from the ledger, and says what is still due on a part-paid one', () => {
  expect(billMark('POSTED', '100000', s('unpaid', '100000'))).toEqual({ status: 'credit' });
  expect(billMark('POSTED', '100000', s('partial', '25000'))).toEqual({
    status: 'partial',
    paid: 75,
    duePaise: '25000',
  });
  expect(billMark('POSTED', '100000', s('settled', '0'))).toEqual({ status: 'paid' });
});
test('a void bill is Void even when its settlement is not known, and an unknown one carries no word', () => {
  expect(billMark('VOID', '100000', undefined)).toEqual({ status: 'void' });
  expect(billMark('POSTED', '100000', undefined)).toEqual({});
  expect(billMark('POSTED', '100000', s('unknown', null))).toEqual({});
});
test('the bar never looks empty on a part-paid bill, nor full while money is due', () => {
  expect(paidShare('10000000', '9999900')).toBe(2);
  expect(paidShare('10000000', '100')).toBe(98);
  // More due than the bill (a corrected bill): nothing sensible to draw.
  expect(paidShare('100', '200')).toBe(2);
  expect(paidShare('0', '0')).toBe(98);
});
test('bills of the month add up by supplier, biggest first, without void ones', () => {
  const row = (party_name: string | null, total_paise: number, status = 'POSTED') =>
    ({ party_name, total_paise, status }) as never;
  expect(
    topParties(
      [row('A', 100), row('B', 500), row('A', 300), row('C', 900, 'VOID'), row(null, 50)],
      2,
    ),
  ).toEqual([
    ['B', 500],
    ['A', 400],
  ]);
});
test('a sale is Credit, Partial or Paid from what is still due, and says nothing when that is not known', () => {
  expect(saleMark('FINALIZED', 1000, '1000')).toEqual({ status: 'credit' });
  expect(saleMark('FINALIZED', 1000, '400')).toEqual({
    status: 'partial',
    paid: 60,
    duePaise: '400',
  });
  expect(saleMark('FINALIZED', 1000, '0')).toEqual({ status: 'paid' });
  expect(saleMark('FINALIZED', 1000, undefined)).toEqual({});
  expect(saleMark('VOID', 1000, '1000')).toEqual({ status: 'void' });
  expect(saleMark('DRAFT', 1000, '0')).toEqual({});
});
