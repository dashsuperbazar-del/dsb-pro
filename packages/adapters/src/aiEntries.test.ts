import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({ getSupabaseClient: () => ({ rpc }) }));
const { startBillReading, setBillReader } = await import('./aiEntries');

beforeEach(() => void rpc.mockReset());
afterEach(() => void vi.unstubAllGlobals());

test('offline: nothing is sent, and no later sync is promised', async () => {
  vi.stubGlobal('navigator', { onLine: false });
  await expect(startBillReading('shop')).rejects.toThrow(/^You are offline$/);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } });
  await expect(setBillReader('shop', 'trig_x', 't')).rejects.toThrow(/^You are offline$/);
});
test('an answer that never came may be a start: lost, not refused', async () => {
  for (const message of [
    'TypeError: Failed to fetch',
    'canceling statement due to statement timeout',
    'Bad Gateway',
  ]) {
    rpc.mockResolvedValueOnce({ data: null, error: { message } });
    expect(await startBillReading('shop')).toEqual({ state: 'lost', waiting: 0 });
  }
});
test('a refusal keeps its reason, and an answer is passed on as it is', async () => {
  rpc.mockResolvedValueOnce({
    data: null,
    error: { message: 'DSB_READER_NOT_SET: Read now is not set up yet' },
  });
  await expect(startBillReading('shop')).rejects.toThrow(/^Read now is not set up yet$/);
  const answer = { state: 'failed', waiting: 2, problem: 'key' };
  rpc.mockResolvedValueOnce({ data: answer, error: null });
  expect(await startBillReading('shop')).toEqual(answer);
  expect(rpc).toHaveBeenLastCalledWith('start_bill_reading', { p_shop_id: 'shop' });
});
