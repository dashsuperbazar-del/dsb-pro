import { errorSays } from '../lib/friendlyError';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getBillReader, removeBillReader, setBillReader, type BillReader } from '@dsb-pro/adapters';
import { readingProblem } from '../lib/billReading';

const day = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/**
 * Owner only: the one-time setup of Ask Claude (0112). The link and the token of the owner's reading task are pasted here once;
 * the token is locked away in the database and is never shown again, not even here.
 */
export function BillReaderPanel({ shopId }: { shopId: string }) {
  const [reader, setReader] = useState<BillReader | null>();
  // Opened from "needs one setup": the form is what is wanted, also when an old setup is still listed.
  const [open, setOpen] = useState(location.hash === '#read-now');
  const [address, setAddress] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const box = useRef<HTMLElement>(null);
  const load = () =>
    getBillReader(shopId)
      .then(setReader)
      .catch((e: Error) => setError(e.message));
  useEffect(() => void load(), [shopId]);
  useEffect(() => {
    if (location.hash === '#read-now') box.current?.scrollIntoView();
  }, [reader === undefined]);

  async function run(work: () => Promise<void>, done: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
      setMessage(done);
      setOpen(false);
      setAddress('');
      setToken('');
      await load();
    } catch (e) {
      setError(errorSays(e));
    } finally {
      setBusy(false);
    }
  }
  function save() {
    // Claude shows both together, also inside one example command: whatever was pasted, take the two parts out of it.
    const all = `${address} ${token}`;
    const task = /trig_[A-Za-z0-9]+/.exec(all)?.[0];
    const key = /sk-ant-oat\d\d-[\w-]+/.exec(all)?.[0];
    if (!task || !key) {
      setMessage('');
      setError(
        task
          ? 'The token is missing. It starts with sk-ant-oat.'
          : 'The link is missing. It has trig_ in it.',
      );
      return;
    }
    void run(
      () => setBillReader(shopId, task, key),
      'Saved. Try it on AI bills: Claude checks the token at the first tap.',
    );
  }
  const form = reader === null || open;
  return (
    <section aria-label="Ask Claude" id="read-now" ref={box}>
      <h2>Ask Claude button</h2>
      <p class="hint">
        Starts your own Claude reading task from AI bills. The token can start only that task. It is
        locked away and never shown again.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {reader && (
        <p>
          Set up.{' '}
          {reader.last_started_at
            ? `Last started ${day(reader.last_started_at)}.`
            : 'Not used yet.'}{' '}
          {reader.last_problem && `Last try: ${readingProblem(reader.last_problem)}`}
        </p>
      )}
      {form && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <ol>
            <li>
              Do this in the browser, not in the Claude app, which has no API choice. Hold{' '}
              <a href="https://claude.ai/code/routines" target="_blank" rel="noreferrer">
                your tasks at Claude
              </a>
              , tap “Open in new tab” and sign in.
            </li>
            <li>Tap “Read waiting bill photos”, then the menu next to its name, then Edit.</li>
            <li>In the Trigger row tap +, choose API and copy the Fire URL into the first box.</li>
            <li>Tap Generate token and copy it into the second box. It is shown once.</li>
          </ol>
          <label>
            Link from Claude (Fire URL)
            <input
              name="reader-address"
              value={address}
              autocomplete="off"
              autocapitalize="off"
              onInput={(e) => setAddress(e.currentTarget.value)}
            />
          </label>
          <label>
            Token
            <input
              name="reader-token"
              type="password"
              value={token}
              autocomplete="off"
              onInput={(e) => setToken(e.currentTarget.value)}
            />
          </label>
          <button type="submit" class="primary" disabled={busy || !(address + token).trim()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </form>
      )}
      {reader && (
        <>
          <button type="button" disabled={busy} onClick={() => setOpen(!open)}>
            {open ? 'Cancel' : 'Change link and token'}
          </button>{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (!confirm('Switch off Ask Claude? Bills are then read every 4 hours only.'))
                return;
              void run(() => removeBillReader(shopId), 'Switched off. The token is deleted here.');
            }}
          >
            Switch off
          </button>
        </>
      )}
    </section>
  );
}
