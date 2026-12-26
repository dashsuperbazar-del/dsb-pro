import type { ReadingProblem, ReadingStart } from '@dsb-pro/adapters';

const PROBLEM: Record<ReadingProblem, string> = {
  token: 'Claude does not accept the token. The owner makes a new one and puts it in Settings.',
  paused: 'The reading task is switched off at Claude. Switch it on there.',
  limit: 'Claude’s limit is used up for now. Try again later.',
  down: 'Claude cannot be reached. Try again in a few minutes.',
  unknown: 'Claude did not answer in time, so it may have started.',
};
export const readingProblem = (p: ReadingProblem | null | undefined) => (p ? PROBLEM[p] : '');

/** Matches the gap start_bill_reading (0112) keeps between two runs. */
const GAP_MS = 5 * 60_000;
const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** What the Read now button tells. `failed` is shown as an error: nothing was started. */
export function readingSays(r: ReadingStart): { failed: boolean; text: string } {
  if (r.state === 'failed')
    return {
      failed: true,
      text: `Not started. ${readingProblem(r.problem)} The bills stay here and are still read every 4 hours.`,
    };
  if (r.state === 'none') return { failed: false, text: 'No bill is waiting to be read.' };
  const since = Date.parse(r.since ?? '') || Date.now();
  const again = `If a bill is still here at ${clock(since + GAP_MS)}, tap Read now again.`;
  if (r.state === 'running')
    return { failed: false, text: `Reading was started at ${clock(since)}. ${again}` };
  return {
    failed: false,
    text: r.problem
      ? `${readingProblem(r.problem)} ${again}`
      : `Claude is reading ${r.waiting === 1 ? 'the bill' : `${r.waiting} bills`}, about 3 minutes. ${
          r.waiting === 1 ? 'It appears' : 'They appear'
        } below, ready to check.`,
  };
}
