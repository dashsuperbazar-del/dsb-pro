// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { Item } from '@dsb-pro/adapters';
import { BelowCostNote } from './BelowCostNote';

const api = vi.hoisted(() => ({ listItemPurchasePrices: vi.fn() }));
vi.mock('@dsb-pro/adapters', async (original) => ({
  ...(await original<typeof import('@dsb-pro/adapters')>()),
  ...api,
}));
const host = document.createElement('div');
afterEach(() => act(async () => render(null, host)));

test('free pieces and an old bill typed late do not hide a price below the last cost', async () => {
  const row = (businessDate: string, createdAt: string, lineTotalPaise: number) => ({
    businessDate,
    createdAt,
    lineTotalPaise,
    lineNo: 1,
    baseQty: 10,
  });
  api.listItemPurchasePrices.mockResolvedValue([
    row('2026-12-01', '2026-12-20', 40000),
    row('2026-12-12', '2026-12-12', 0),
    row('2026-12-10', '2026-12-10', 52000),
  ]);
  const item = {
    id: 'i',
    unit1: 'Pkt',
    unit2: null,
    unit3: null,
    conv1: null,
    conv2: null,
  } as Item;
  await act(async () =>
    render(<BelowCostNote shopId="s" item={item} unitLevel={1} unitPricePaise={5000} />, host),
  );
  await vi.waitFor(() => expect(host.textContent).toContain('Below last purchase cost ₹52.00'));
});
