import type { CartonSize, Item } from '@dsb-pro/adapters';
import { useState } from 'preact/hooks';
import { hasSizes, packOf, validPack } from '../lib/billCards';
import { formatQuantity } from '@dsb-pro/core';

/**
 * How many pieces the carton on this bill holds: the sizes the item is known in, one tap each, and "+ other" for a
 * new one. The size stays on this line only; the item and its older cartons are not changed.
 */
export function CartonSizeChips(props: {
  n: number;
  item: Item;
  pack: number | undefined;
  sizes: readonly CartonSize[] | undefined;
  qty: string;
  disabled?: boolean;
  onPick: (pack: number) => void;
}) {
  const { n, item, pack, sizes, disabled } = props;
  const [typed, setTyped] = useState<string | null>(null);
  if (!hasSizes(item)) return null;
  const now = packOf(item, pack)!;
  const own = Number(item.conv1);
  // The newest first; an old size that ran out is not offered again, and the order never moves under a tap.
  const known = [
    ...(sizes ?? []).filter((s) => s.newest),
    ...(sizes ?? []).filter((s) => !s.newest && (s.pieces > 0 || s.pack === own)),
  ].map((s) => s.pack);
  const packs = [...new Set([...known, own, now])];
  const small = item.unit2!;
  const value = typed === null ? null : Number(typed.trim());
  const ok = typed !== null && /^\d{1,6}(\.\d{1,3})?$/.test(typed.trim()) && validPack(value);
  const use = () => {
    if (!ok) return;
    props.onPick(value!);
    setTyped(null);
  };
  const qty = Number(props.qty);
  const c2 = item.unit3 ? Number(item.conv2 ?? 1) : 1;
  return (
    <div class="bill-card-packs" role="group" aria-label={`Item ${n} ${item.unit1} size`}>
      <small class="muted">1 {item.unit1} =</small>
      {packs.map((p) => (
        <button
          type="button"
          key={p}
          aria-pressed={p === now}
          disabled={disabled}
          onClick={() => {
            setTyped(null);
            if (p !== now || pack === undefined) props.onPick(p);
          }}
        >
          {p} {small}
        </button>
      ))}
      {typed === null ? (
        <button
          type="button"
          class="link"
          aria-label={`Item ${n} other ${item.unit1} size`}
          disabled={disabled}
          onClick={() => setTyped('')}
        >
          + other
        </button>
      ) : (
        <span class="bill-card-pack-new">
          <input
            type="text"
            inputMode="decimal"
            autocomplete="off"
            aria-label={`Item ${n} ${small} in one ${item.unit1}`}
            placeholder={small}
            value={typed}
            disabled={disabled}
            ref={(el) => {
              if (el && typed === '' && document.activeElement !== el) el.focus();
            }}
            onInput={(e) => setTyped(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setTyped(null);
              if (e.key !== 'Enter') return;
              e.preventDefault(); // Enter never posts the bill
              use();
            }}
          />
          <button type="button" disabled={disabled || !ok} onClick={use}>
            Use
          </button>
        </span>
      )}
      {packs.length > 1 && qty > 0 && qty !== 1 && (
        <small class="muted num" data-testid={`item-${n}-pieces`}>
          = {formatQuantity(String(Math.round(qty * now * c2 * 1000) / 1000))} {item.unit3 || small}
        </small>
      )}
    </div>
  );
}
