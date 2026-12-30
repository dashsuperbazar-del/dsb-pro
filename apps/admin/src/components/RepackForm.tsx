import { errorSays } from '../lib/friendlyError';
import { useRef, useState } from 'preact/hooks';
import { postRepack, type Item } from '@dsb-pro/adapters';
import { realItems } from '../lib/itemGroups';

const baseUnit = (i: Item) => i.unit3 ?? i.unit2 ?? i.unit1;

// K11: turn bulk stock of this item into packs of another item, in one server step (both stocks, or neither).
// One request id per filled form, so a retry after a lost reply cannot post the repack twice.
export function RepackForm({ bulk, items, shopId }: { bulk: Item; items: Item[]; shopId: string }) {
  const [packedId, setPackedId] = useState('');
  const [bulkQty, setBulkQty] = useState('');
  const [packQty, setPackQty] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const clientId = useRef(crypto.randomUUID());
  const packed = items.find((i) => i.id === packedId);
  const others = realItems(items).filter((i) => i.id !== bulk.id);

  async function submit(e: Event) {
    e.preventDefault();
    const b = Number(bulkQty);
    const p = Number(packQty);
    if (!packed || !(b > 0) || !(p > 0)) {
      setMsg('Pick the packed item and enter both quantities.');
      return;
    }
    if (
      !window.confirm(
        `Repack ${b} ${baseUnit(bulk)} of ${bulk.name} into ${p} ${baseUnit(packed)} of ${packed.name}?`,
      )
    )
      return;
    setBusy(true);
    setMsg('');
    try {
      await postRepack({
        shopId,
        bulkItemId: bulk.id,
        bulkQtyBase: b,
        packedItemId: packed.id,
        packedQtyBase: p,
        note,
        clientId: clientId.current,
      });
      clientId.current = crypto.randomUUID();
      setBulkQty('');
      setPackQty('');
      setNote('');
      setMsg(`Done: ${p} ${baseUnit(packed)} of ${packed.name} added.`);
    } catch (err) {
      setMsg(errorSays(err));
    } finally {
      setBusy(false);
    }
  }

  const changed = () => {
    clientId.current = crypto.randomUUID();
  };
  return (
    <details class="repack">
      <summary>Repack into packets</summary>
      <form onSubmit={(e) => void submit(e)} aria-label="Repack">
        <label>
          Take{' '}
          <input
            inputMode="decimal"
            aria-label={`Bulk ${baseUnit(bulk)} to repack`}
            value={bulkQty}
            onInput={(e) => {
              changed();
              setBulkQty(e.currentTarget.value);
            }}
          />{' '}
          {baseUnit(bulk)} of {bulk.name}
        </label>
        <label>
          Into item{' '}
          <select
            aria-label="Packed item"
            value={packedId}
            onChange={(e) => {
              changed();
              setPackedId(e.currentTarget.value);
            }}
          >
            <option value="">Choose…</option>
            {others.map((i) => (
              <option value={i.id}>{i.name}</option>
            ))}
          </select>
        </label>
        {packed && (
          <label>
            Packs made{' '}
            <input
              inputMode="decimal"
              aria-label={`Packed ${baseUnit(packed)} made`}
              value={packQty}
              onInput={(e) => {
                changed();
                setPackQty(e.currentTarget.value);
              }}
            />{' '}
            {baseUnit(packed)}
          </label>
        )}
        <label>
          Note{' '}
          <input
            aria-label="Repack note"
            maxLength={200}
            value={note}
            onInput={(e) => setNote(e.currentTarget.value)}
          />
        </label>
        <p class="hint">
          Cost of the packs = the bulk taken at its oldest-stock-first (FIFO) cost. Any packing loss
          is in that cost.
        </p>
        <button type="submit" disabled={busy}>
          Repack
        </button>
        {msg && <p role="status">{msg}</p>}
      </form>
    </details>
  );
}
