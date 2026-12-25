import { useEffect, useRef, useState } from 'preact/hooks';
import {
  createBillingGroup,
  listCurrentPrices,
  setItemGroup,
  type Item,
  type ItemPrice,
} from '@dsb-pro/adapters';
import { parseRupeesToPaise } from '@dsb-pro/core';
import { currentPricePaise } from '../lib/billSalePrices';
import { errorText } from '../lib/friendlyError';
import { groupOf, isGroup, membersOf, realItems } from '../lib/itemGroups';
import { searchItems, smallUnit } from '../lib/itemView';
import { paiseToDecimal } from '../lib/money';
import { levelsOf } from '../lib/priceDesk';
import './items.css';

type Changed = (note: string) => void | Promise<void>;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A group and its items share the smallest unit and the GST (the server refuses the rest). */
const fits = (a: Item, b: Item) =>
  same(smallUnit(a), smallUnit(b)) && (a.tax_rate_bp ?? 0) === (b.tax_rate_bp ?? 0);
/** Pieces one unit of this level holds. */
const holds = (i: Item, level: number) =>
  level === 3
    ? 1
    : level === 2
      ? i.unit3
        ? Number(i.conv2 ?? 1)
        : 1
      : (i.unit2 ? Number(i.conv1 ?? 1) : 1) * (i.unit3 ? Number(i.conv2 ?? 1) : 1);

/** Puts items in and out of a group. An item with another price is asked about before its price is changed. */
function useGroupMoves(shopId: string, onChanged: Changed) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<{ item: Item; group: Item } | null>(null);
  async function move(item: Item, group: Item | null, takePrice = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    setAsk(null);
    try {
      await setItemGroup(shopId, item.id, group?.id ?? null, takePrice);
      await onChanged(
        group
          ? `${item.name} is now billed as ${group.name}${takePrice ? ', at its price' : ''}.`
          : `${item.name} is out of the group and billed by its own name.`,
      );
    } catch (e) {
      if (e instanceof Error && e.name === 'GroupPriceError' && group) setAsk({ item, group });
      else setError(errorText(e));
    }
    setBusy(false);
  }
  const notes = (
    <>
      {ask && (
        <div role="alert" class="group-ask">
          <p>
            {ask.item.name} has another price than {ask.group.name}. Everything in a group sells at
            one price.
          </p>
          <button
            type="button"
            class="kit-btn small primary"
            disabled={busy}
            onClick={() => void move(ask.item, ask.group, true)}
          >
            Give it the group&apos;s price
          </button>{' '}
          <button type="button" class="kit-btn small" onClick={() => setAsk(null)}>
            Leave it out
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
  return { busy, move, notes };
}

/** "Part of": the billing group an item is sold in, another one, or a new one made from it (0110). */
export function ItemGroupBox(props: {
  item: Item;
  items: readonly Item[];
  shopId: string;
  /** Before each field's label ("Item 2 "). */
  aria?: string;
  disabled?: boolean;
  onChanged: Changed;
}) {
  const { item, items } = props;
  const aria = props.aria ?? '';
  const [pick, setPick] = useState('');
  const moves = useGroupMoves(props.shopId, props.onChanged);
  const now = groupOf(items, item);
  const all = items.filter(isGroup);
  const groups = all.filter((g) => fits(g, item));
  const off = props.disabled || moves.busy;
  if (isGroup(item)) return null;
  if (item.group_id)
    return (
      <div class="group-box" role="group" aria-label={`${aria}billing group`}>
        <span>
          Part of <strong>{now?.name ?? 'a group'}</strong>
        </span>{' '}
        <button
          type="button"
          class="kit-btn small"
          disabled={off}
          onClick={() => void moves.move(item, null)}
        >
          Take out
        </button>
        <small class="muted">Billed as one with the other items of the group, at one price.</small>
        {moves.notes}
      </div>
    );
  return (
    <div class="group-box" role="group" aria-label={`${aria}billing group`}>
      <label>
        Part of
        <select
          aria-label={`${aria}part of`}
          value={pick}
          disabled={off}
          onChange={(e) => setPick(e.currentTarget.value)}
        >
          <option value="">No group</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
          <option value="new">+ New group…</option>
        </select>
      </label>
      {pick && pick !== 'new' && (
        <button
          type="button"
          class="kit-btn small primary"
          disabled={off}
          onClick={() => void moves.move(item, groups.find((g) => g.id === pick) ?? null)}
        >
          Add to this group
        </button>
      )}
      {!pick && (
        <small class="muted">
          Items of one price can be billed as one, like “Biscuits ₹5”.
          {groups.length < all.length && ' Groups with another unit or GST are not listed.'}
        </small>
      )}
      {pick === 'new' && (
        <GroupForm
          item={item}
          shopId={props.shopId}
          aria={aria}
          disabled={props.disabled}
          onCancel={() => setPick('')}
          onDone={props.onChanged}
        />
      )}
      {moves.notes}
    </div>
  );
}

const BIG = /^(ctn|carton|case|box|peti|bag|bora|bori|jar)s?\.?$/i;

/** A new group made from an item: its name, the packet it is sold in, and one price for all. */
export function GroupForm(props: {
  item: Item;
  shopId: string;
  aria?: string;
  disabled?: boolean;
  onCancel: () => void;
  onDone: Changed;
}) {
  const { item, shopId } = props;
  const aria = props.aria ?? '';
  const piece = smallUnit(item);
  // The packet of the item itself (12 PC), never its carton.
  const own = levelsOf(item).find(([l, name]) => holds(item, l) > 1 && !BIG.test(name.trim()));
  const [f, setF] = useState(() => ({
    name: '',
    pack: own?.[1] ?? 'PKT',
    per: own ? String(holds(item, own[0])) : '',
    retail2: '',
    retail1: '',
    wholesale2: '',
    wholesale1: '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Sent without a clear answer: it may be there already, so what was sent stays as it is and is sent again.
  const [sent, setSent] = useState(false);
  const ids = useRef({
    newId: crypto.randomUUID() as string,
    clientId: crypto.randomUUID() as string,
  });
  const typed = useRef(false);
  useEffect(() => {
    let live = true;
    listCurrentPrices(item.id).then(
      (rows: ItemPrice[]) => {
        if (!live || typed.current) return;
        const at = (kind: 'retail' | 'wholesale', pieces: number) => {
          const level = levelsOf(item).find(([l]) => holds(item, l) === pieces)?.[0];
          const p = level ? currentPricePaise(rows, shopId, kind, level) : null;
          return p == null ? '' : paiseToDecimal(p);
        };
        setF((v) => ({
          ...v,
          retail2: at('retail', 1),
          wholesale2: at('wholesale', 1),
          retail1: own ? at('retail', holds(item, own[0])) : '',
          wholesale1: own ? at('wholesale', holds(item, own[0])) : '',
        }));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [item.id, shopId]);
  const set = (key: keyof typeof f, value: string) => {
    typed.current = true;
    setError('');
    setF((v) => ({ ...v, [key]: value }));
  };
  const per = /^\d{1,6}$/.test(f.per.trim()) ? Number(f.per) : 0;
  const paise = (t: string) => {
    if (!t.trim()) return null;
    try {
      const p = parseRupeesToPaise(t.trim());
      return p > 0 ? p : NaN;
    } catch {
      return NaN;
    }
  };
  /** ₹54 for 12 is ₹4.50 each, when that comes out even; the other way round it always does. */
  const other = (kind: 'retail' | 'wholesale', level: 1 | 2) => {
    if (per < 2) return null;
    const p = paise(f[`${kind}${level === 1 ? 2 : 1}`]);
    if (!p) return null;
    return level === 1 ? p * per : p % per === 0 ? p / per : null;
  };
  const priceOf = (kind: 'retail' | 'wholesale', level: 1 | 2) =>
    paise(f[`${kind}${level}`]) ?? other(kind, level);
  async function save() {
    const name = f.name.trim();
    const packed = f.pack.trim() !== '' && f.per.trim() !== '';
    const levels: (1 | 2)[] = packed ? [2, 1] : [2];
    const prices = (['retail', 'wholesale'] as const).flatMap((kind) =>
      levels.map((l) => ({ kind, level: l, pricePaise: priceOf(kind, l) })),
    );
    const problem = !name
      ? 'Give the group a name, like “Biscuits ₹5”.'
      : packed && per < 2
        ? `How many ${piece} are in one ${f.pack.trim()}?`
        : packed && same(f.pack, piece)
          ? 'The packet needs another name than the piece.'
          : prices.some((p) => Number.isNaN(p.pricePaise))
            ? 'Type each price in rupees, like 5 or 4.50.'
            : prices[0]!.pricePaise === null
              ? `Type the retail price of one ${piece}.`
              : '';
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    const out = await createBillingGroup({
      shopId,
      itemId: item.id,
      name,
      packUnit: packed ? f.pack.trim() : null,
      packQty: packed ? per : null,
      // Without a packet the piece is the group's only unit.
      prices: prices
        .filter((p) => p.pricePaise !== null)
        .map((p) => ({ ...p, level: packed ? p.level : 1, pricePaise: p.pricePaise! })),
      ...ids.current,
    });
    setBusy(false);
    if (out.kind === 'committed') {
      await props.onDone(`${name} is ready, with ${item.name} in it. Add the other items to it.`);
      return;
    }
    setSent(out.kind === 'unknown');
    setError(
      out.kind === 'unknown'
        ? 'No answer from the server. Tap again: the group is made once, never twice.'
        : out.message.replace(/^DSB_[A-Z_]+: /, ''),
    );
  }
  const off = props.disabled || busy;
  const box = (key: keyof typeof f, label: string, hint?: number | null) => (
    <label>
      {label}
      <input
        aria-label={`${aria}group ${label}`}
        inputMode="decimal"
        autocomplete="off"
        value={f[key]}
        placeholder={hint ? paiseToDecimal(hint) : ''}
        readOnly={sent}
        disabled={off}
        onInput={(e) => set(key, e.currentTarget.value)}
      />
    </label>
  );
  const pack = f.pack.trim() || 'packet';
  return (
    <div class="group-form" role="group" aria-label={`${aria}new group`}>
      <label class="wide">
        Group name
        <input
          aria-label={`${aria}group name`}
          autocomplete="off"
          maxLength={120}
          placeholder="Biscuits ₹5"
          value={f.name}
          readOnly={sent}
          disabled={off}
          onInput={(e) => set('name', e.currentTarget.value)}
        />
      </label>
      <label>
        Packet
        <input
          aria-label={`${aria}group packet unit`}
          autocomplete="off"
          maxLength={20}
          value={f.pack}
          readOnly={sent}
          disabled={off}
          onInput={(e) => set('pack', e.currentTarget.value)}
        />
      </label>
      {box('per', `${piece} in one ${pack}`)}
      {box('retail2', `Retail ₹ per ${piece}`, other('retail', 2))}
      {box('retail1', `Retail ₹ per ${pack}`, other('retail', 1))}
      {box('wholesale2', `Wholesale ₹ per ${piece}`, other('wholesale', 2))}
      {box('wholesale1', `Wholesale ₹ per ${pack}`, other('wholesale', 1))}
      <small class="muted wide">
        {item.name} gets these prices too. Leave the packet empty if it is sold only by the {piece}.
      </small>
      {error && (
        <p role="alert" class="wide">
          {error}
        </p>
      )}
      <div class="wide group-actions">
        <button type="button" class="primary" disabled={off} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Make the group'}
        </button>
        <button type="button" disabled={busy} onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** The items of a group: what is in it, one more, one out. */
export function GroupItems(props: {
  group: Item;
  items: readonly Item[];
  shopId: string;
  canEdit: boolean;
  onChanged: Changed;
  /** What stands beside an item's name (its stock). */
  beside?: (item: Item) => string;
}) {
  const { group, items } = props;
  const [query, setQuery] = useState('');
  const moves = useGroupMoves(props.shopId, async (note) => {
    setQuery('');
    await props.onChanged(note);
  });
  const inside = membersOf(items, group.id);
  const free = realItems(items).filter((i) => !i.group_id && fits(i, group));
  const found = query.trim() ? searchItems([...free], query).slice(0, 8) : [];
  return (
    <div class="group-items">
      {inside.length === 0 && <p class="muted">No items in it yet: nothing can be billed on it.</p>}
      <ul class="plain-list">
        {inside.map((i) => (
          <li key={i.id}>
            <span>
              {i.name}
              {props.beside && <small class="muted num"> {props.beside(i)}</small>}
            </span>
            {props.canEdit && (
              <button
                type="button"
                class="kit-btn small"
                aria-label={`Take ${i.name} out of ${group.name}`}
                disabled={moves.busy}
                onClick={() => void moves.move(i, null)}
              >
                Take out
              </button>
            )}
          </li>
        ))}
      </ul>
      {props.canEdit && (
        <>
          <input
            type="search"
            aria-label={`Add an item to ${group.name}`}
            placeholder="Add an item: type its name"
            autocomplete="off"
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          {query.trim() && (
            <ul class="plain-list group-found">
              {found.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    disabled={moves.busy}
                    onClick={() => void moves.move(i, group)}
                  >
                    + {i.name}
                  </button>
                </li>
              ))}
              {found.length === 0 && (
                <li class="muted">
                  No free item matches. Only items counted in {smallUnit(group)} with the same GST
                  can join.
                </li>
              )}
            </ul>
          )}
          {moves.notes}
        </>
      )}
    </div>
  );
}
