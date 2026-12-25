import { formatQuantity } from '@dsb-pro/core';
import type { Item } from '@dsb-pro/adapters';
import { shelfCount, type ShelfCount } from '../lib/billCards';
import { countUnits } from '../lib/itemGroups';
import { smallUnit } from '../lib/itemView';

/**
 * On a line of an item that is billed in a group: what was still on the shelf (0110). Optional. It goes with the bill
 * and changes no stock; Stock Manager uses it, so this item need not be counted again.
 */
export function ShelfCountBox(props: {
  n: number;
  item: Item;
  group: Item | undefined;
  left: ShelfCount | undefined;
  /** Pieces this line brings; null while the line is not complete. */
  brings: number | null;
  disabled?: boolean;
  onChange: (left: ShelfCount | undefined) => void;
}) {
  const { n, item, group, left } = props;
  const units = countUnits(item, group && { ...group, unit1: group.unit1 });
  const at = (per: number) => left?.boxes.find((b) => b.per === per)?.text ?? '';
  const set = (per: number, text: string) => {
    const boxes = units.map((u) => ({ per: u.per, text: u.per === per ? text : at(u.per) }));
    props.onChange(
      boxes.some((b) => b.text.trim())
        ? { ...(left?.all ? { all: true as const } : {}), boxes, at: Date.now() }
        : undefined,
    );
  };
  const result = left && props.brings !== null ? shelfCount(left, props.brings) : null;
  return (
    <div class="shelf-count" role="group" aria-label={`Item ${n} shelf count`}>
      <small>
        Left on the shelf before this delivery <span class="muted">(optional)</span>
      </small>
      <div class="count-boxes">
        {units.map((u) => (
          <label key={u.per}>
            <input
              inputMode="decimal"
              autocomplete="off"
              aria-label={`Item ${n} left: ${u.unit}`}
              value={at(u.per)}
              disabled={props.disabled}
              onInput={(e) => set(u.per, e.currentTarget.value)}
            />
            <small>{u.per > 1 ? `${u.unit} (${formatQuantity(u.per)})` : u.unit}</small>
          </label>
        ))}
      </div>
      {left && (
        <label class="inline-check">
          <input
            type="checkbox"
            checked={left.all === true}
            disabled={props.disabled}
            onChange={(e) => {
              const { all: _, ...rest } = left;
              props.onChange({
                ...rest,
                ...(e.currentTarget.checked ? { all: true as const } : {}),
              });
            }}
          />{' '}
          I counted with this delivery
        </label>
      )}
      {typeof result === 'string' ? (
        <small role="alert">{result}</small>
      ) : (
        <small class="muted">
          {left?.all && result !== null
            ? `So ${formatQuantity(result)} ${smallUnit(item)} were left before it. `
            : ''}
          Billed as {group?.name ?? 'part of a group'}: this tells how many of this one were sold.
        </small>
      )}
    </div>
  );
}
