import { beforeEach, expect, test, vi } from 'vitest';
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('./client', () => ({ getSupabaseClient: () => ({ from }) }));
import { listSaleDues } from './receivables';

const asked: string[][] = [];
const answer = (rows: object[], error: unknown = null) =>
  from.mockReturnValue({
    select: () => ({
      in: (_c: string, ids: string[]) => {
        asked.push(ids);
        return Promise.resolve({ data: error ? null : rows, error });
      },
    }),
  });
beforeEach(() => {
  asked.length = 0;
  from.mockReset();
});

test('an invoice the server does not list has nothing due; amounts stay text', async () => {
  answer([{ sale_invoice_id: 'a', outstanding_paise: '9007199254740993' }]);
  expect([...(await listSaleDues(['a', 'b']))]).toEqual([
    ['a', '9007199254740993'],
    ['b', '0'],
  ]);
});
test('asks for at most 100 invoices at a time', async () => {
  answer([]);
  await listSaleDues(Array.from({ length: 150 }, (_, i) => `s${i}`));
  expect(asked.map((a) => a.length)).toEqual([100, 50]);
});
test('a failed read throws: nothing may look paid because of it', async () => {
  answer([], { message: 'offline' });
  await expect(listSaleDues(['a'])).rejects.toThrow();
});
