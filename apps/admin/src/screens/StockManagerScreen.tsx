import { useEffect, useRef, useState } from 'preact/hooks';
import {
  getDefaultShopId,
  getGroupStock,
  listAllCurrentPrices,
  listItems,
  postGroupCount,
  type GroupCountLine,
  type Item,
  type ItemGroup,
} from '@dsb-pro/adapters';
import { formatQuantity } from '@dsb-pro/core';
import { GroupForm, GroupItems } from '../components/ItemGroupBox';
import { PageHead } from '../components/Kit';
import { useAsk } from '../lib/businessDay';
import { whenText } from '../lib/dayText';
import { errorText } from '../lib/friendlyError';
import { countedPieces, countResult, countUnits, isGroup, realItems } from '../lib/itemGroups';
import { savedTime, searchItems, smallUnit, stockLines } from '../lib/itemView';
import { rupees } from '../lib/money';
import { clearPendingIntent, loadPendingIntent, savePendingIntent } from '../lib/pendingIntent';
import { retailPerSmallest, type RetailPrice } from '../lib/stockClose';
import '../components/items.css';
import { SearchBox } from '../components/SearchBox';

// The shelf count of a billing group (0110). The owner types only what is on the shelf; the app works out what each item
// sold as part of the group, and what is missing. Counts typed so far stay on this phone until they are saved.
type Entry = {
  /** As typed, per unit (countUnits). */
  typed: string[];
  /** Stock the app showed when it was typed, and what the group had sold: a later bill makes the count old. */
  was: number;
  sold: number;
  at: number;
};
type Entries = Record<string, Entry>;
type Frozen = {
  clientId: string;
  groupId: string;
  groupName: string;
  lines: GroupCountLine[];
  soldBase: number;
  soldPaise: number;
  notes: string;
};
const pendingKey = (shop: string) => `dsb-pending-group-count:${shop}`;
const draftKey = (shop: string, group: string) => `dsb-group-count-draft:${shop}:${group}`;
function readDraft(shop: string, group: string): Entries {
  try {
    const v = JSON.parse(localStorage.getItem(draftKey(shop, group)) ?? '{}') as Entries;
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
const qty = (n: number, unit: string) => `${formatQuantity(n)} ${unit}`;
const units = (g: ItemGroup) => ({ ...g, sku: null, unit3: null, conv2: null });

export function StockManagerScreen() {
  const [shop, setShop] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [groups, setGroups] = useState<ItemGroup[] | null>(null);
  const [prices, setPrices] = useState<RetailPrice[]>([]);
  const [open, setOpen] = useState('');
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [saves, setSaves] = useState(0); // a saved count empties its boxes, even when the page cannot be read again
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const ask = useAsk(setError);

  async function load(shopId = shop) {
    const [g, i, p] = await Promise.all([
      getGroupStock(shopId),
      listItems(),
      listAllCurrentPrices(shopId),
    ]);
    setGroups(g);
    setItems(i);
    setPrices(p as RetailPrice[]);
    return g;
  }
  useEffect(() => {
    void (async () => {
      try {
        const s = await ask(getDefaultShopId);
        const saved = loadPendingIntent<Frozen>(pendingKey(s));
        if (saved.ok && saved.value) setFrozen(saved.value);
        else if (!saved.ok) setError(saved.message);
        setShop(s);
        const g = await load(s);
        const wanted = new URLSearchParams(location.search).get('group');
        setOpen(g.find((x) => x.id === wanted)?.id ?? (g.length === 1 ? g[0]!.id : ''));
      } catch (e) {
        setError(errorText(e));
      }
    })();
  }, []);

  async function send(req: Frozen) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMsg('');
    try {
      savePendingIntent(pendingKey(shop), req, { retry: frozen !== null });
    } catch (e) {
      setBusy(false);
      setError(errorText(e));
      return;
    }
    setFrozen(req);
    const { groupName, ...count } = req;
    const out = await postGroupCount({ shopId: shop, ...count });
    if (out.kind === 'unknown') {
      setBusy(false);
      setError(
        `No confirmation yet (${out.message}). Tap Retry: the count is saved once, never twice.`,
      );
      return;
    }
    // The counts first, the unconfirmed record after: a crash between the two cannot bring saved counts back.
    if (out.kind === 'committed') {
      localStorage.removeItem(draftKey(shop, req.groupId));
      setSaves((n) => n + 1);
    }
    clearPendingIntent(pendingKey(shop), req.clientId);
    setFrozen(null);
    if (out.kind === 'rejected') setError(out.message);
    else {
      const name = (id: string) => items.find((i) => i.id === id)?.name ?? 'an item';
      const sold = out.value.items.filter((i) => i.sold > 0);
      const { lost, found } = out.value;
      setMsg(
        [
          `${groupName}: count saved.`,
          sold.length > 0 &&
            `Sold on it since the last count: ${sold.map((i) => `${name(i.itemId)} ${formatQuantity(i.sold)}`).join(', ')}.`,
          req.soldBase > 0 &&
            `${formatQuantity(req.soldBase)} sold without a bill, ${rupees(req.soldPaise)}.`,
          lost > 0 && `${formatQuantity(lost)} lost, taken off the profit at buying cost.`,
          found > 0 && `${formatQuantity(found)} more than the app had, added to the stock.`,
        ]
          .filter(Boolean)
          .join(' '),
      );
    }
    await load().catch((e: unknown) => setError(errorText(e)));
    setBusy(false);
  }
  const changed = async (note: string) => {
    setMsg(note);
    setError('');
    await load().catch((e: unknown) => setError(errorText(e)));
  };

  return (
    <main class="stock-manager">
      <PageHead title="Stock Manager" sub="Items billed as one" back="more" />
      <p class="hint">
        Count the shelf when you have time: every few days, once a week, or on the supplier&apos;s
        bill in New Bill. The app works out what each item sold and what is missing. Sales are never
        changed.
      </p>
      {error && <p role="alert">{error}</p>}
      {msg && <p role="status">{msg}</p>}
      {frozen && !busy && (
        <p role="alert" class="pending-note">
          The count of {frozen.groupName} is not confirmed yet.{' '}
          <button type="button" class="primary" onClick={() => void send(frozen)}>
            Retry
          </button>
        </p>
      )}
      {groups === null ? (
        !error && <p class="muted">Loading…</p>
      ) : (
        <>
          {groups.length === 0 && (
            <p class="empty-state">
              No groups yet. A group bills several items of one price as one, like “Biscuits ₹5”.
            </p>
          )}
          {groups.map((g) => {
            // A closed group is not among the items any more: its units are all the count needs.
            const item = items.find((i) => i.id === g.id);
            const total = g.items.reduce((s, i) => s + i.onHand, 0);
            const onBill = g.items.filter((i) => i.count).length;
            return (
              <section key={g.id} class="card group-card" aria-label={g.name}>
                <button
                  type="button"
                  class="group-head"
                  aria-expanded={open === g.id}
                  onClick={() => setOpen(open === g.id ? '' : g.id)}
                >
                  <span>
                    <strong>{g.name}</strong>
                    <small class="muted">
                      {g.items.length} item{g.items.length === 1 ? '' : 's'} ·{' '}
                      {g.lastCountAt ? `counted ${whenText(g.lastCountAt)}` : 'never counted'}
                      {onBill > 0 && ` · ${onBill} counted on a bill since`}
                      {g.closed && ' · closed: count it once more'}
                    </small>
                  </span>
                  <strong class="num">{stockLines(units(g), total).main}</strong>
                </button>
                {open === g.id && (
                  <>
                    {g.items.length > 0 && (
                      <GroupCount
                        key={`${g.id}:${g.lastCountAt ?? ''}:${saves}`}
                        shop={shop}
                        group={g}
                        items={items}
                        each={item ? retailPerSmallest(item, prices, shop) : null}
                        disabled={busy || frozen !== null}
                        reload={async () => (await load()).find((x) => x.id === g.id)}
                        onError={setError}
                        onSave={(req) => void send(req)}
                      />
                    )}
                    {item && (
                      <details class="group-in" open={g.items.length === 0}>
                        <summary>Items in this group</summary>
                        <GroupItems
                          group={item}
                          items={items}
                          shopId={shop}
                          canEdit
                          onChanged={changed}
                        />
                      </details>
                    )}
                  </>
                )}
              </section>
            );
          })}
          <NewGroup items={items} shop={shop} onDone={changed} />
        </>
      )}
    </main>
  );
}

function GroupCount(props: {
  shop: string;
  group: ItemGroup;
  items: Item[];
  /** Retail price of one piece, in paise. */
  each: number | null;
  disabled: boolean;
  reload: () => Promise<ItemGroup | undefined>;
  onError: (text: string) => void;
  onSave: (req: Frozen) => void;
}) {
  const { group, shop } = props;
  const [entries, setEntries] = useState<Entries>(() => readDraft(shop, group.id));
  const [saveFailed, setSaveFailed] = useState(false);
  const [why, setWhy] = useState<'' | 'lost' | 'sold' | 'both'>('');
  const [soldText, setSoldText] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [checking, setChecking] = useState(false);
  const touched = useRef(false);
  const unit = group.unit2 ?? group.unit1;
  useEffect(() => {
    if (!touched.current) return;
    try {
      const inUse = Object.keys(entries).length > 0;
      if (inUse) localStorage.setItem(draftKey(shop, group.id), JSON.stringify(entries));
      else localStorage.removeItem(draftKey(shop, group.id));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }, [entries]);

  const rows = group.items.map((m) => {
    const item = props.items.find((i) => i.id === m.id);
    const units = countUnits(item ?? { unit1: unit }, group);
    const e = entries[m.id];
    const typed = e ? countedPieces(units, e.typed) : null;
    // A count written on a bill stands until another is typed.
    const kept = !e && m.count ? m.count : null;
    return { m, item, units, e, typed, kept, counted: kept ? kept.forward : typed };
  });
  const bad = rows.filter((r) => Number.isNaN(r.counted));
  const left = rows.filter((r) => r.counted === null);
  // A bill of the group may have taken any of its items, whichever one the split puts it on.
  const soldNow = group.items.reduce((s, i) => s + i.groupSold, 0);
  const old = rows.filter(
    (r) => r.typed !== null && (r.e!.was !== r.m.onHand || r.e!.sold !== soldNow),
  );
  const ready = !bad.length && !left.length && rows.every((r) => r.counted! >= r.m.reserved);
  const result = ready
    ? countResult(
        rows.map((r) => ({
          onHand: r.m.onHand,
          counted: r.counted!,
          reserved: r.m.reserved,
          groupSold: r.m.groupSold,
          ...(r.kept ? { soldSince: r.kept.soldSince } : {}),
        })),
      )
    : null;
  const missing = result?.missing ?? 0;
  // The amount was for that many pieces.
  useEffect(() => setAmount(''), [missing]);
  const soldBase =
    !missing || why === 'lost' || !why ? 0 : why === 'sold' ? missing : Number(soldText);
  const soldBad = why === 'both' && !(soldBase > 0 && soldBase < missing);
  const suggested = props.each === null || soldBad ? null : Math.round(props.each * soldBase);
  const paise = amount.trim() === '' ? suggested : Math.round(Number(amount) * 100);
  const amountBad = soldBase > 0 && !(paise !== null && paise > 0);

  function type(r: (typeof rows)[number], k: number, value: string) {
    touched.current = true;
    setEntries((all) => {
      const typed = r.units.map((_, n) => (n === k ? value : (all[r.m.id]?.typed[n] ?? '')));
      const next = { ...all, [r.m.id]: { typed, was: r.m.onHand, sold: soldNow, at: Date.now() } };
      // Emptied: not counted, or back to the count on the bill.
      if (typed.every((t) => !t.trim())) delete next[r.m.id];
      return next;
    });
  }
  async function save() {
    props.onError('');
    setChecking(true);
    let now: ItemGroup | undefined;
    try {
      now = await props.reload(); // the page may have been open for hours
    } catch (e) {
      props.onError(errorText(e));
      return;
    } finally {
      setChecking(false);
    }
    const seen = new Map(now?.items.map((i) => [i.id, i]));
    // A bill or purchase came in between: the page now shows it, and the count is looked at again.
    if (
      now?.items.length !== rows.length ||
      rows.some(
        (r) =>
          seen.get(r.m.id)?.onHand !== r.m.onHand ||
          (r.kept && seen.get(r.m.id)?.count?.forward !== r.kept.forward),
      )
    ) {
      props.onError('The stock changed just now. Look at the counts again, then save.');
      return;
    }
    const lines: GroupCountLine[] = rows.map((r) => ({
      item_id: r.m.id,
      expected_base: r.m.onHand,
      counted_base: r.counted!,
      ...(r.kept ? { remembered: true as const } : {}),
    }));
    const lost = missing - soldBase;
    if (
      !confirm(
        [
          `Save the count of ${group.name}? The stock of its ${rows.length} items becomes your count.`,
          lost > 0 && `${qty(lost, unit)} will be a loss, at buying cost.`,
          soldBase > 0 && `${qty(soldBase, unit)} sold without a bill, for ${rupees(paise!)}.`,
          result!.found > 0 && `${qty(result!.found, unit)} more than the app has will be added.`,
          'It cannot be undone; the next count puts a mistake right.',
        ]
          .filter(Boolean)
          .join('\n'),
      )
    )
      return;
    props.onSave({
      clientId: crypto.randomUUID(),
      groupId: group.id,
      groupName: group.name,
      lines,
      soldBase,
      soldPaise: soldBase > 0 ? paise! : 0,
      notes: notes.trim(),
    });
  }

  const off = props.disabled || checking;
  const total = rows.reduce((s, r) => s + r.m.onHand, 0);
  const blocked = !ready || old.length > 0 || (missing > 0 && !why) || soldBad || amountBad;
  return (
    <div class="group-count">
      {rows.map((r) => (
        <div class="count-row" key={r.m.id} data-item={r.m.name}>
          <div class="count-name">
            <strong>{r.m.name}</strong>
            <small class="muted num">
              about {r.item ? stockLines(r.item, r.m.onHand).main : qty(r.m.onHand, unit)}
            </small>
          </div>
          <div class="count-boxes">
            {r.units.map((u, k) => (
              <label key={u.per}>
                <input
                  inputMode="decimal"
                  autocomplete="off"
                  aria-label={`${r.m.name}: ${u.unit} on the shelf`}
                  value={r.e?.typed[k] ?? ''}
                  disabled={off}
                  onInput={(e) => type(r, k, e.currentTarget.value)}
                />
                <small>{u.per > 1 ? `${u.unit} (${formatQuantity(u.per)})` : u.unit}</small>
              </label>
            ))}
          </div>
          {r.m.left && (
            <small class="muted">
              Left the group. Count it here once more, then it is on its own.
            </small>
          )}
          {r.counted !== null && r.counted < r.m.reserved && (
            <small role="alert">
              {qty(r.m.reserved, unit)} are kept for online orders. Hand over or cancel an order
              first.
            </small>
          )}
          {r.kept && (
            <small class="count-note" data-testid="kept-count">
              ✓ {qty(r.kept.counted, unit)} on the bill of {whenText(r.kept.at)}
              {r.kept.forward !== r.kept.counted &&
                `, ${qty(r.kept.forward, unit)} with what came and went since`}
              . Type a new count to replace it.
            </small>
          )}
          {Number.isNaN(r.counted) && <small role="alert">Type plain numbers, like 3 or 0.</small>}
        </div>
      ))}
      {saveFailed && (
        <p role="alert">This phone could not keep your counts. Save before you leave this page.</p>
      )}
      {old.length > 0 && (
        <p role="alert">
          Stock moved after you counted (a bill or a delivery):{' '}
          {old.map((r) => r.m.name).join(', ')}. Billed pieces must be off your count and new ones
          on it.{' '}
          <button
            type="button"
            class="kit-btn small"
            onClick={() => {
              touched.current = true;
              setEntries((all) =>
                Object.fromEntries(
                  Object.entries(all).map(([id, e]) => [
                    id,
                    {
                      ...e,
                      was: group.items.find((i) => i.id === id)?.onHand ?? e.was,
                      sold: soldNow,
                    },
                  ]),
                ),
              );
            }}
          >
            My counts are right
          </button>
        </p>
      )}
      <div class="count-sum" aria-live="polite">
        {left.length > 0 ? (
          <p class="muted">
            Still to count: {left.map((r) => r.m.name).join(', ')}. Nothing left of one? Type 0.
          </p>
        ) : (
          result && (
            <p data-testid="count-result">
              The app has <strong class="num">{qty(total, unit)}</strong>, the shelf{' '}
              <strong class="num">
                {qty(
                  rows.reduce((s, r) => s + r.counted!, 0),
                  unit,
                )}
              </strong>
              :{' '}
              <strong class={missing > 0 ? 'money-negative' : 'money-positive'}>
                {missing > 0
                  ? `${qty(missing, unit)} missing`
                  : result.found > 0
                    ? `${qty(result.found, unit)} too many`
                    : 'nothing missing'}
              </strong>
              .{result.found > 0 && ' A purchase that is not entered yet?'}
            </p>
          )
        )}
      </div>
      {missing > 0 && !old.length && (
        <fieldset class="count-why">
          <legend>What happened to the {qty(missing, unit)}?</legend>
          {(
            [
              ['lost', 'Damaged, stolen or lost'],
              ['sold', 'Sold without a bill'],
              ...(missing > 1 ? [['both', 'Some of each']] : []),
            ] as [typeof why, string][]
          ).map(([v, text]) => (
            <label key={v} class="inline-check">
              <input
                type="radio"
                name={`why-${group.id}`}
                checked={why === v}
                disabled={off}
                onChange={() => {
                  setWhy(v);
                  setAmount('');
                }}
              />{' '}
              {text}
            </label>
          ))}
          {why === 'both' && (
            <label>
              Sold without a bill ({unit})
              <input
                inputMode="decimal"
                value={soldText}
                disabled={off}
                onInput={(e) => {
                  setSoldText(e.currentTarget.value);
                  setAmount('');
                }}
              />
            </label>
          )}
          {(why === 'sold' || why === 'both') && (
            <label>
              ₹ you got for them
              <input
                inputMode="decimal"
                value={amount}
                placeholder={suggested ? (suggested / 100).toFixed(2) : ''}
                disabled={off}
                onInput={(e) => setAmount(e.currentTarget.value)}
              />
            </label>
          )}
        </fieldset>
      )}
      <label class="count-notes">
        Note
        <input
          value={notes}
          maxLength={200}
          disabled={off}
          onInput={(e) => setNotes(e.currentTarget.value)}
        />
      </label>
      <button type="button" class="primary" disabled={off || blocked} onClick={() => void save()}>
        {checking || props.disabled ? 'Please wait…' : 'Save this count'}
      </button>
      {Object.values(entries).length > 0 && (
        <small class="muted">
          Kept on this phone since {savedTime(Math.min(...Object.values(entries).map((e) => e.at)))}
          .{' '}
          <button
            type="button"
            class="kit-btn small"
            disabled={off}
            onClick={() => {
              if (!confirm('Clear the counts typed here? Nothing has been saved.')) return;
              touched.current = true;
              setEntries({});
            }}
          >
            Clear
          </button>
        </small>
      )}
    </div>
  );
}

/** "+ New group": picks its first item, whose GST, unit and prices the group starts from. */
function NewGroup(props: {
  items: Item[];
  shop: string;
  onDone: (note: string) => void | Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [item, setItem] = useState<Item | null>(null);
  const free = realItems(props.items).filter((i) => !i.group_id && !isGroup(i));
  const found = query.trim() ? searchItems(free, query).slice(0, 8) : [];
  return (
    <details class="card group-new" open={item !== null || undefined}>
      <summary>+ New group</summary>
      {item ? (
        <>
          <p>
            First item: <strong>{item.name}</strong>
          </p>
          <GroupForm
            item={item}
            shopId={props.shop}
            onCancel={() => setItem(null)}
            onDone={async (note) => {
              setItem(null);
              setQuery('');
              await props.onDone(note);
            }}
          />
        </>
      ) : (
        <>
          <label>
            Its first item
            <SearchBox
              aria-label="Its first item"
              placeholder="Type an item's name"
              value={query}
              onText={setQuery}
            />
          </label>
          <ul class="plain-list group-found">
            {found.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => setItem(i)}>
                  {i.name} <small class="muted">per {smallUnit(i)}</small>
                </button>
              </li>
            ))}
            {query.trim() && !found.length && <li class="muted">No free item matches.</li>}
          </ul>
        </>
      )}
    </details>
  );
}
