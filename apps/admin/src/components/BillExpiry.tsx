// K7: expiry date per line of a posted purchase bill (owner/manager). Metadata only: cost and stock never use it.
import { errorSays } from '../lib/friendlyError';
import { listExpiryMarks, setPurchaseLineExpiry } from '@dsb-pro/adapters';
import { useEffect, useState } from 'preact/hooks';

type Line = { id: string; item_name_snapshot: string };

export function BillExpiry({ lines }: { lines: Line[] }) {
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  useEffect(() => {
    void listExpiryMarks(lines.map((l) => l.id))
      .then(setMarks)
      .catch(() => setMarks({}));
  }, [lines]);
  async function save(id: string) {
    const v = draft[id];
    if (!v) return;
    setMsg('');
    try {
      await setPurchaseLineExpiry(id, v);
      setMarks((m) => ({ ...m, [id]: v }));
      setMsg('Expiry saved.');
    } catch (e) {
      setMsg(errorSays(e));
    }
  }
  return (
    <details class="card bill-expiry" data-testid="bill-expiry">
      <summary>Expiry dates</summary>
      {lines.map((l) => (
        <label key={l.id} class="expiry-line">
          <span>
            {l.item_name_snapshot}
            {marks[l.id] ? ` · expires ${marks[l.id]}` : ''}
          </span>
          <input
            type="date"
            aria-label={`Expiry for ${l.item_name_snapshot}`}
            value={draft[l.id] ?? marks[l.id] ?? ''}
            onInput={(e) => setDraft((d) => ({ ...d, [l.id]: e.currentTarget.value }))}
          />
          <button type="button" disabled={!draft[l.id]} onClick={() => void save(l.id)}>
            Save
          </button>
        </label>
      ))}
      {msg && <p role="status">{msg}</p>}
    </details>
  );
}
