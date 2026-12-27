import type { ReadingProblem, ReadingStart } from '@dsb-pro/adapters';

const STAYS = 'The bills stay here, and the 4-hour check still tries.';
const PROBLEM: Record<ReadingProblem, string> = {
  key: 'The AI entries key is missing or has run out, so no bill can be read. The owner makes a new one in Settings.',
  token: `Claude does not accept the token. The owner makes a new one and puts it in Settings. ${STAYS}`,
  // The same task does the 4-hour check: that is off too.
  paused:
    'Claude refused it: the reading task may be switched off there. If it is, no bill is read until it is switched on.',
  gone: 'The reading task no longer exists at Claude, so no bill is read. It has to be made again.',
  limit: `Claude’s limit is used up for now. ${STAYS}`,
  down: `Claude is busy. Try again in a few minutes. ${STAYS}`,
  unknown: 'Claude did not answer in time, so it may have started.',
};
export const readingProblem = (p: ReadingProblem) => PROBLEM[p];

const clock = (iso: string | undefined) =>
  new Date(iso!).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** What the Ask Claude button tells. `failed` is shown as an error: nothing was started. */
export function readingSays(r: ReadingStart): { failed: boolean; text: string } {
  const say = (text: string, failed = false) => ({ failed, text });
  if (r.state === 'failed') return say(`Not started. ${PROBLEM[r.problem!]}`, true);
  if (r.state === 'none') return say('No bill is waiting to be read.');
  if (r.state === 'lost')
    return say(
      'No answer came back, so it may have started. If a bill is still here in 5 minutes, tap Ask Claude again.',
    );
  const again = `If one is still here at ${clock(r.next)}, tap Ask Claude again.`;
  return say(
    r.problem
      ? `${PROBLEM[r.problem]} ${again}`
      : `Claude started at ${clock(r.since)}. The bills appear below as they are read. ${again}`,
  );
}
