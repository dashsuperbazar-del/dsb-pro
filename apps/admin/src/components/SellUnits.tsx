import type { CartonSize, Item } from '@dsb-pro/adapters';
import { sellPacks } from '../lib/cartonSizes';

type Unit = Pick<Item, 'unit1' | 'unit2' | 'unit3' | 'conv1' | 'conv2'>;
/**
 * The units an item is billed in. One bought in two carton sizes has a button for each ("CTN 120", "CTN 144"), the
 * one to use up first in front (0109).
 */
export function SellUnits(p: {
  item: Unit;
  level: 1 | 2 | 3;
  /** The carton size of the line when it is not the item's own. */
  pack: number | undefined;
  sizes: readonly CartonSize[] | undefined;
  label: string;
  /** Small buttons in a bill line; else the list row's own. */
  chips?: boolean;
  onPick: (level: 1 | 2 | 3, pack: number | undefined) => void;
}) {
  const { item } = p;
  const own = item.conv1 ? Number(item.conv1) : undefined;
  const packs = sellPacks(item, p.sizes, p.level === 1 ? (p.pack ?? own) : undefined);
  const units = [
    ...(packs.length
      ? packs.map((n) => ({
          level: 1 as const,
          pack: n === own ? undefined : n,
          name: `${item.unit1} ${n}`,
        }))
      : [{ level: 1 as const, pack: undefined, name: item.unit1 }]),
    ...(item.unit2 ? [{ level: 2 as const, pack: undefined, name: item.unit2 }] : []),
    ...(item.unit3 ? [{ level: 3 as const, pack: undefined, name: item.unit3 }] : []),
  ];
  if (units.length < 2) return null;
  return (
    <span class={p.chips ? 'unit-toggle' : 'pick-units'} role="group" aria-label={p.label}>
      {units.map((u) => {
        const on = u.level === p.level && u.pack === p.pack;
        return (
          <button
            type="button"
            key={u.name}
            class={p.chips ? (on ? 'chip on' : 'chip') : undefined}
            aria-pressed={on}
            onClick={() => p.onPick(u.level, u.pack)}
          >
            {u.name}
          </button>
        );
      })}
    </span>
  );
}
