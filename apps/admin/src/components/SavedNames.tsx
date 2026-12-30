import { errorSays } from '../lib/friendlyError';
import { useState } from 'preact/hooks';
import { removeItemAlias, type ItemAlias } from '@dsb-pro/adapters';

// Quick Bill's saved names (MIG 0096): what each spoken word means, with Remove.
// Remove is a soft delete on the server; the list is re-read after it.
export function SavedNames({
  aliases,
  itemName,
  onRemoved,
  onRefresh,
}: {
  aliases: readonly ItemAlias[];
  itemName: (itemId: string) => string;
  /** drop the name from the screen (and the smart bar) at once */
  onRemoved: (id: string) => void;
  /** re-read the list; best effort, a failure here does not undo the forget */
  onRefresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  if (aliases.length === 0) return null;
  const rows = [...aliases].sort((a, b) => a.alias.localeCompare(b.alias));
  async function remove(a: ItemAlias) {
    if (!window.confirm(`Forget "${a.alias}"? It will stop meaning ${itemName(a.item_id)}.`))
      return;
    setBusy(a.id);
    setErr('');
    try {
      await removeItemAlias(a.id);
      onRemoved(a.id);
    } catch (e) {
      const m = errorSays(e);
      // already forgotten (e.g. on another phone): same result for this list
      if (/not found/i.test(m)) onRemoved(a.id);
      else setErr(m);
    } finally {
      void onRefresh().catch(() => undefined);
      setBusy('');
    }
  }
  return (
    <details class="qb-list qb-saved">
      <summary>Saved names ({rows.length})</summary>
      <ul>
        {rows.map((a) => (
          <li key={a.id}>
            <span>
              "{a.alias}" = {itemName(a.item_id)}
            </span>
            <button
              type="button"
              class="chip"
              disabled={busy !== ''}
              aria-label={`Forget ${a.alias}`}
              onClick={() => void remove(a)}
            >
              {busy === a.id ? '…' : 'Forget'}
            </button>
          </li>
        ))}
      </ul>
      {err && (
        <p role="alert" class="error">
          {err}
        </p>
      )}
    </details>
  );
}
