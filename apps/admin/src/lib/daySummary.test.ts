import { expect, test } from 'vitest';
import { daySummaryText } from './daySummary';

test('day summary lists every Day Book figure in order', () => {
  const t = daySummaryText('DSB', 'Friday, 5 December', {
    sold: '₹1,000.00',
    purchased: '₹400.00',
    received: '₹50.00',
    paidOut: '₹300.00',
    expenses: '₹20.00',
    netCash: '₹330.00',
  });
  expect(t.split('\n')).toEqual([
    'DSB — Friday, 5 December',
    'Sold: ₹1,000.00',
    'Received (khata/other): ₹50.00',
    'Purchased: ₹400.00',
    'Paid out: ₹300.00',
    'Expenses: ₹20.00',
    'Net cash: ₹330.00',
  ]);
});
