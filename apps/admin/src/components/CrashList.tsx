import { useState } from 'preact/hooks';
import { listCrashes, type KeptCrash } from '@dsb-pro/adapters';
import { useLoad } from '../lib/useLoad';
import { whenText } from '../lib/dayText';

const KIND: Record<string, string> = {
  page: 'Something broke',
  background: 'Something broke in the background',
  load: 'A page did not open',
  reader: 'Bill reading stopped',
  closed: 'The app closed while it read a bill',
};
const where = (c: KeptCrash) =>
  c.page === '/' ? 'Home' : c.page.slice(1, 2).toUpperCase() + c.page.slice(2).replace(/-/g, ' ');

export const crashText = (list: KeptCrash[]) =>
  list
    .map((c) =>
      [c.at, c.kind, c.page, c.what, c.place, c.version, c.phone, `x${c.times}`].join(' | '),
    )
    .join('\n');

/** 0115: what broke on the shop's phones. Claude reads the same list with the shop's AI key. */
export function CrashList() {
  const [list, setList] = useState<KeptCrash[] | null>(null);
  const [copied, setCopied] = useState('');
  const lost = useLoad(async () => setList(await listCrashes()), []);
  return (
    <section aria-label="App problems" data-testid="app-problems">
      <h2>App problems</h2>
      <p>
        When the app breaks on a phone, it notes the error, page, app version, phone type and time
        here for 30 days. No names or amounts.
      </p>
      {lost && <p role="alert">{lost}</p>}
      {list === null ? (
        !lost && <p>Loading…</p>
      ) : (
        <ul class="plain-rows">
          {list.length === 0 && <li>None in the last 30 days.</li>}
          {list.map((c) => (
            <li key={c.id}>
              <span>
                <strong>
                  {KIND[c.kind] ?? KIND.page}
                  {c.times > 1 && ` (${c.times} times)`}
                </strong>
                <small class="muted">
                  {where(c)} · {whenText(c.at)} · {c.phone}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!!list?.length && (
        <button
          type="button"
          onClick={() =>
            void Promise.resolve(navigator.clipboard?.writeText(crashText(list))).then(
              () => setCopied(navigator.clipboard ? 'Copied.' : 'This browser cannot copy.'),
              () => setCopied('Not copied. Try again.'),
            )
          }
        >
          Copy for Claude
        </button>
      )}
      {copied && <span role="status"> {copied}</span>}
    </section>
  );
}
