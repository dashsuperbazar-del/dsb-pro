import { expect, test } from 'vitest';
import { readingSays } from './billReading';

const since = '2026-12-26T08:30:00Z';
test('only a refusal is an error; no clear answer says it may have started', () => {
  for (const problem of ['token', 'paused', 'limit', 'down'] as const) {
    const r = readingSays({ state: 'failed', waiting: 1, problem });
    expect(r.failed).toBe(true);
    expect(r.text).toMatch(/^Not started\. .+ every 4 hours\.$/);
    expect(r.text).not.toContain('undefined');
  }
  const unclear = readingSays({ state: 'started', waiting: 1, since, problem: 'unknown' });
  expect(unclear.failed).toBe(false);
  expect(unclear.text).toMatch(/may have started.*tap Read now again/);
  expect(unclear.text).not.toContain('Claude is reading');
});
test('one bill and several bills', () => {
  expect(readingSays({ state: 'started', waiting: 1, since }).text).toContain(
    'reading the bill, about 3 minutes. It appears',
  );
  expect(readingSays({ state: 'started', waiting: 3, since }).text).toContain(
    'reading 3 bills, about 3 minutes. They appear',
  );
  expect(readingSays({ state: 'none', waiting: 0 }).text).toBe('No bill is waiting to be read.');
});
test('the next tap is offered 5 minutes after the start', () => {
  const at = (ms: number) =>
    new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const t = Date.parse(since);
  expect(readingSays({ state: 'running', waiting: 1, since }).text).toBe(
    `Reading was started at ${at(t)}. If a bill is still here at ${at(t + 300_000)}, tap Read now again.`,
  );
});
