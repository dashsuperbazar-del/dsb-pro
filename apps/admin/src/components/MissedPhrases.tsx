import { useMemo, useState } from 'preact/hooks';
import { clearMisses, listMisses, missesAsText } from '../lib/missedPhrases';

// Owner/manager view of the Quick Bill missed-phrase log (this phone only).
export function MissedPhrases({ shopId, tick }: { shopId: string; tick: number }) {
  const [cleared, setCleared] = useState(0);
  const [msg, setMsg] = useState('');
  const list = useMemo(() => listMisses(shopId), [shopId, tick, cleared]);
  if (list.length === 0) return null;
  const top = list.slice(0, 30);
  async function copy() {
    try {
      await navigator.clipboard.writeText(missesAsText(list));
      setMsg('Copied. Paste it in a message to teach Quick Bill these words.');
    } catch {
      setMsg('Copy is blocked on this phone; take a screenshot instead.');
    }
  }
  return (
    <details class="qb-list qb-missed">
      <summary>Missed words ({list.length})</summary>
      <p class="muted">Words Quick Bill did not understand on this phone, most frequent first.</p>
      <ul>
        {top.map((m) => (
          <li key={m.text}>
            <span>
              {m.n}× "{m.text}" — {m.why}
              {m.picked ? ` → picked ${m.picked}` : ''}
            </span>
          </li>
        ))}
      </ul>
      <div class="qb-missed-actions">
        <button type="button" class="chip" onClick={() => void copy()}>
          Copy list
        </button>
        <button
          type="button"
          class="chip"
          onClick={() => {
            if (!window.confirm('Clear the missed words list on this phone?')) return;
            clearMisses(shopId);
            setMsg('');
            setCleared((c) => c + 1);
          }}
        >
          Clear
        </button>
      </div>
      {msg && (
        <p role="status" class="muted">
          {msg}
        </p>
      )}
    </details>
  );
}
