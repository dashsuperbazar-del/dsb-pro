import { expect, test } from 'vitest';
import { readingSays } from './billReading';

const since = '2026-12-26T08:30:00Z';
const next = '2026-12-26T08:36:00Z';
const at = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

test('every refusal is an error with its reason', () => {
  for (const problem of ['key', 'token', 'paused', 'gone', 'limit', 'down'] as const) {
    const r = readingSays({ state: 'failed', waiting: 1, problem });
    expect(r.failed).toBe(true);
    expect(r.text).toMatch(/^Not started\. .+\.$/);
    expect(r.text).not.toContain('undefined');
    // The 4-hour check is the same task with the same AI key: it is promised only where it still works.
    expect(r.text.includes('4-hour check')).toBe(['token', 'limit', 'down'].includes(problem));
  }
});
test('no clear answer says it may have started, never that it is reading', () => {
  for (const r of [
    readingSays({ state: 'started', waiting: 1, since, next, problem: 'unknown' }),
    readingSays({ state: 'lost', waiting: 0 }),
  ]) {
    expect(r.failed).toBe(false);
    expect(r.text).toMatch(/may have started\..* tap Ask Claude again\.$/);
    expect(r.text).not.toContain('Claude started');
  }
});
test('a start gives its time and when to tap again; a second tap says the same', () => {
  const text = `Claude started at ${at(since)}. The bills appear below as they are read. If one is still here at ${at(next)}, tap Ask Claude again.`;
  expect(readingSays({ state: 'started', waiting: 2, since, next })).toEqual({
    failed: false,
    text,
  });
  expect(readingSays({ state: 'running', waiting: 2, since, next }).text).toBe(text);
  expect(readingSays({ state: 'none', waiting: 0 }).text).toBe('No bill is waiting to be read.');
});
