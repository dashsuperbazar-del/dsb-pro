// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { CostDerivation } from './CostDerivation';
import { deriveUnitCostFromTotal } from '../lib/purchaseCost';

const host = document.createElement('div');
document.body.append(host);
afterEach(async () => act(async () => render(null, host)));

test('an exact total shows the unit cost and no warning', async () => {
  await act(async () =>
    render(<CostDerivation derived={deriveUnitCostFromTotal('4', '100')} onUse={() => {}} />, host),
  );
  expect(host.textContent).toContain('₹25.00 per unit');
  expect(host.querySelector('.alert')).toBeNull();
});

test('a total that does not divide evenly stands: the rate and the paise are named, nothing to tap', async () => {
  await act(async () =>
    render(
      <CostDerivation derived={deriveUnitCostFromTotal('24', '1250')} onUse={() => {}} />,
      host,
    ),
  );
  expect(host.textContent).toContain('≈ ₹52.08 per unit · ₹0.08 goes to rounding');
  expect(host.querySelector('.alert')).toBeNull();
  expect(host.querySelector('button')).toBeNull();
});

test('a total far from any whole-paise cost states the difference and offers the cost only on click', async () => {
  const onUse = vi.fn();
  await act(async () =>
    render(<CostDerivation derived={deriveUnitCostFromTotal('1000', '12')} onUse={onUse} />, host),
  );
  expect(host.textContent).toContain('cannot be stored exactly');
  expect(host.textContent).toContain('₹2.00 less');
  expect(onUse).not.toHaveBeenCalled();
  await act(async () => host.querySelector('button')!.click());
  expect(onUse).toHaveBeenCalledWith(1);
});

test('a total under half a paisa each never offers a cost of ₹0.00', async () => {
  await act(async () =>
    render(
      <CostDerivation derived={deriveUnitCostFromTotal('1000', '4')} onUse={() => {}} />,
      host,
    ),
  );
  expect(host.textContent).toContain('cannot be stored exactly');
  expect(host.querySelector('button')).toBeNull();
});

test('bad input shows the plain message', async () => {
  await act(async () =>
    render(<CostDerivation derived={deriveUnitCostFromTotal('0', '10')} onUse={() => {}} />, host),
  );
  expect(host.textContent).toContain('greater than zero');
});
