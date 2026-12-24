import { expect, test, vi } from 'vitest';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({ getSupabaseClient: () => ({ rpc }) }));
import { getDayBook } from './reports';

test('a long period is asked for in parts, with every day once: an answer stops at 1,000 rows', async () => {
  rpc.mockImplementation(async (_name: string, a: { p_from: string; p_to: string }) => {
    const days = [];
    for (let t = Date.parse(a.p_from); t <= Date.parse(a.p_to); t += 86400000)
      days.push({ business_date: new Date(t).toISOString().slice(0, 10), expenses_paise: 1 });
    return { data: days.slice(0, 1000), error: null };
  });
  const rows = await getDayBook('shop', '2020-01-01', '2026-12-24');
  expect(rows).toHaveLength(2550);
  expect(new Set(rows.map((r) => r.business_date)).size).toBe(2550);
  expect(rows.at(-1)!.business_date).toBe('2026-12-24');
  rpc.mockClear();
  expect(await getDayBook('shop', '2026-12-24', '2026-12-24')).toHaveLength(1);
  expect(rpc).toHaveBeenCalledTimes(1);
});
