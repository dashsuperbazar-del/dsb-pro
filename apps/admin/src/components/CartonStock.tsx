import { listCartonStock, setCartonStock, type CartonSize, type Item } from '@dsb-pro/adapters';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cartonCount, sizeStock, type SizeStock } from '../lib/cartonSizes';
import { hasSizes } from '../lib/billCards';
import { errorText } from '../lib/friendlyError';
import { formatQuantity } from '@dsb-pro/core';

/** The stock of one item per carton size; empty while unknown, or when it has one size. */
export function useItemCartons(shopId: string, item: Item, stock: number | null) {
  const [read, setRead] = useState<{ id: string; sizes: CartonSize[] | undefined } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!shopId || !hasSizes(item)) return;
    let live = true;
    listCartonStock(shopId, [item.id]).then(
      (m) => live && setRead({ id: item.id, sizes: m.get(item.id) }),
      () => undefined, // no split is shown; the stock itself does not depend on it
    );
    return () => {
      live = false;
    };
  }, [shopId, item.id, stock, again]);
  const sizes = read?.id === item.id ? read.sizes : undefined;
  return {
    split: sizeStock(item, stock, sizes),
    sizes: sizes ?? [],
    reload: () => setAgain((n) => n + 1),
  };
}

export function CartonStock(props: {
  shopId: string;
  item: Item;
  stock: number;
  split: SizeStock[];
  /** Every size the item was bought in, also one that ran out: it may turn up on the shelf. */
  sizes: CartonSize[];
  canCorrect: boolean;
  onSaved: () => void;
}) {
  const { item, stock, split } = props;
  const [rows, setRows] = useState<{ pack: number; cartons: string }[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One id per set of figures: sending the same count again can never save it twice.
  const sent = useRef<{ key: string; id: string } | null>(null);
  if (!split.length) return null;
  const c2 = item.unit3 ? Number(item.conv2 ?? 1) : 1;
  const small = item.unit3 || item.unit2 || item.unit1;
  const count = rows && cartonCount(item, stock, rows);
  async function save() {
    if (!count || 'problem' in count || busy) return;
    setBusy(true);
    setError('');
    const key = JSON.stringify(count.sizes);
    if (sent.current?.key !== key) sent.current = { key, id: crypto.randomUUID() };
    try {
      const r = await setCartonStock(props.shopId, item.id, count.sizes, sent.current.id);
      if (r.kind === 'committed') {
        setRows(null);
        props.onSaved();
      } else if (r.kind === 'unknown')
        setError('Not confirmed yet. Check the connection and save again.');
      else setError(errorText(new Error(r.message)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class="carton-stock" role="group" aria-label="Stock by carton size">
      {split.map((s, k) => (
        <div key={s.pack} class="carton-row" data-testid={`cartons-${s.pack}`}>
          <strong>{s.text}</strong>
          {k === 0 && split.length > 1 && <small class="muted"> · use first</small>}
        </div>
      ))}
      {props.canCorrect &&
        (rows === null ? (
          <button
            type="button"
            class="kit-btn small"
            onClick={() => {
              setError('');
              setRows(
                props.sizes.map((s) => ({
                  pack: s.pack,
                  cartons: String(Math.floor(s.pieces / (s.pack * c2) + 1e-9)),
                })),
              );
            }}
          >
            Correct cartons
          </button>
        ) : (
          <div class="carton-count" role="group" aria-label="Correct cartons">
            <small class="muted">
              Full {item.unit1} on the shelf. The stock stays {formatQuantity(stock)} {small}.
            </small>
            {rows.map((r, k) => (
              <label key={r.pack}>
                {item.unit1} of {r.pack}
                <input
                  type="text"
                  inputMode="numeric"
                  autocomplete="off"
                  aria-label={`Full ${item.unit1} of ${r.pack}`}
                  value={r.cartons}
                  disabled={busy}
                  onInput={(e) => {
                    const cartons = e.currentTarget.value;
                    setError('');
                    setRows((o) => o!.map((x, i) => (i === k ? { ...x, cartons } : x)));
                  }}
                />
              </label>
            ))}
            {count &&
              ('problem' in count ? (
                <p class="alert-text" role="alert">
                  {count.problem}
                </p>
              ) : (
                <p class="muted num" data-testid="carton-loose">
                  Loose: {formatQuantity(count.loose)} {small}
                  {/* So many loose pieces are shown as full cartons: said before it is saved. */}
                  {count.loose >= Number(rows[0]!.pack) * c2 &&
                    `. Will show as ${sizeStock(
                      item,
                      stock,
                      count.sizes.map((s) => ({ ...s, newest: false })),
                    )
                      .map((s) => s.text)
                      .join(' · ')}`}
                </p>
              ))}
            {error && (
              <p class="alert-text" role="alert">
                {error}
              </p>
            )}
            <div class="carton-count-actions">
              <button
                type="button"
                class="kit-btn small primary"
                disabled={busy || !count || 'problem' in count}
                onClick={() => void save()}
              >
                {busy ? 'Saving…' : 'Save cartons'}
              </button>
              <button
                type="button"
                class="kit-btn small"
                disabled={busy}
                onClick={() => setRows(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        ))}
    </div>
  );
}
