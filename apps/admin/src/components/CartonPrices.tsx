import type { Item } from '@dsb-pro/adapters';
import { formatQuantity, parseRupeesToPaise } from '@dsb-pro/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { suggestedPrice } from '../lib/cartonSizes';
import type { SizedPrice } from '../lib/billSalePrices';
import { friendlyError } from '../lib/friendlyError';
import { paiseToDecimal, rupees } from '../lib/money';
import { cartonPricesNow, saveCartonPrice } from '../lib/offlineSync';
import { pickPrice } from '../lib/posPicker';

const KINDS = ['retail', 'wholesale'] as const;

/** The prices of an item's other carton sizes (0109); null while they are not known. */
export function useCartonPrices(shopId: string, itemId: string, wanted: boolean) {
  const [read, setRead] = useState<{ id: string; rows: SizedPrice[] } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    // Not read: no price is shown for a size, rather than "not set" for one that has a price.
    cartonPricesNow(shopId, itemId).then(
      (rows) => live && setRead({ id: itemId, rows }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [shopId, itemId, wanted, again]);
  return {
    rows: read?.id === itemId ? read.rows : null,
    reload: () => setAgain((n) => n + 1),
  };
}

/** Owner/manager: the price of a carton of 144, beside the price of the item's own carton of 120. */
export function CartonPriceForm(props: {
  shopId: string;
  item: Item;
  packs: number[];
  /** The item's own prices and those of its sizes. */
  prices: readonly SizedPrice[];
  onSaved: () => void;
}) {
  const { item, shopId } = props;
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  // The same price sent again after a lost answer is the same request: never two entries.
  const ids = useRef(new Map<string, string>());
  if (!props.packs.length) return null;
  async function save(e: Event) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setNote('');
    const jobs: { key: string; kind: (typeof KINDS)[number]; pack: number; pricePaise: number }[] =
      [];
    for (const [key, text] of Object.entries(texts)) {
      if (!text.trim()) continue;
      const [kind, pack] = key.split(':') as [(typeof KINDS)[number], string];
      let pricePaise = 0;
      try {
        pricePaise = parseRupeesToPaise(text.trim());
      } catch {
        // refused below
      }
      if (!(pricePaise > 0))
        return setError(`Enter the ${kind} price of a ${item.unit1} of ${pack} in rupees.`);
      jobs.push({ key, kind, pack: Number(pack), pricePaise });
    }
    if (!jobs.length) return setError('Type a price first.');
    setBusy(true);
    try {
      for (const { key, ...j } of jobs) {
        const what = `${key}:${j.pricePaise}`;
        const clientId = ids.current.get(what) ?? crypto.randomUUID();
        ids.current.set(what, clientId);
        await saveCartonPrice({ itemId: item.id, shopId, clientId, ...j });
        ids.current.delete(what);
        setTexts((t) => ({ ...t, [key]: '' }));
      }
      setNote('Price saved.');
    } catch (x) {
      setError(friendlyError(x).text);
    } finally {
      setBusy(false);
      props.onSaved();
    }
  }
  return (
    <form class="carton-prices" onSubmit={(e) => void save(e)} aria-label="Prices by carton size">
      {props.packs.map((pack) => {
        const name = `${item.unit1} of ${formatQuantity(String(pack))}`;
        return (
          <div key={pack} class="bill-card-figures">
            {KINDS.map((kind) => {
              const key = `${kind}:${pack}`;
              const now = pickPrice(props.prices, shopId, kind, 1, pack)?.price_paise ?? null;
              const rate = suggestedPrice(item, props.prices, shopId, kind, pack);
              return (
                <label key={kind}>
                  <small>
                    {kind === 'retail' ? 'Retail' : 'Wholesale'} per {name}:{' '}
                    {now === null ? 'not set' : rupees(now)}
                  </small>
                  <input
                    aria-label={`New ${kind} price per ${name}`}
                    inputMode="decimal"
                    autocomplete="off"
                    placeholder={
                      now === null && rate !== null
                        ? `Same rate: ${paiseToDecimal(rate)}`
                        : 'New price'
                    }
                    value={texts[key] ?? ''}
                    disabled={busy}
                    onInput={(e) => {
                      const text = e.currentTarget.value;
                      setTexts((t) => ({ ...t, [key]: text }));
                    }}
                  />
                </label>
              );
            })}
          </div>
        );
      })}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p class="muted" role="status">
          {note}
        </p>
      )}
      <button type="submit" disabled={busy || !Object.values(texts).some((t) => t.trim())}>
        {busy ? 'Saving…' : 'Save price'}
      </button>
    </form>
  );
}
