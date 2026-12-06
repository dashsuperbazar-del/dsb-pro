import '../quickBill.css';
// Price Desk list (owner/manager only — shows cost). Owner decisions 4 Dec 2026: last buy cost, retail, wholesale and
// margin per unit; "Missing sale price (n)" first; type prices inline and Save all. Each save is a new dated
// item_prices row through set_item_price (history kept; a second device's save is kept too, newest wins).
import {
  listAllCurrentPrices,
  listItems,
  listLastPurchaseCosts,
  setItemPrice,
} from '@dsb-pro/adapters';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { FullScreenPage } from '../components/FullScreenPage';
import { getOfflineRuntimeIdentity, waitForOfflineRuntime } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';
import { rupees } from '../lib/money';
import {
  deskRows,
  derivePrices,
  editKey,
  unitLine,
  parsePriceText,
  pct,
  saveAll,
  withPurchaseCosts,
  type DeskItem,
  type DeskPrice,
  type Level,
  type PriceEdit,
  type SaleKind,
  type SaveResult,
} from '../lib/priceDesk';

type Filter = 'all' | 'missing' | 'below';

type DeskCellLike = { level: Level; retail: number | null; wholesale: number | null };

export function PriceDeskScreen() {
  const [role, setRole] = useState('');
  const [ready, setReady] = useState(false);
  const [shopId, setShopId] = useState('');
  const [items, setItems] = useState<DeskItem[] | null>(null);
  const [prices, setPrices] = useState<DeskPrice[]>([]);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('missing');
  const [texts, setTexts] = useState<Record<string, string>>({});
  // U4: boxes filled from another unit's typed price (grey "auto"); hints where a price already exists.
  const [autos, setAutos] = useState<Record<string, boolean>>({});
  const [hints, setHints] = useState<Record<string, number>>({});
  const [results, setResults] = useState<Record<string, SaveResult>>({});
  const [saving, setSaving] = useState(false);

  async function load(shop = shopId) {
    setErr('');
    try {
      const [it, pr, buys] = await Promise.all([
        listItems(),
        listAllCurrentPrices(shop),
        listLastPurchaseCosts(shop),
      ]);
      setItems(it);
      setPrices(withPurchaseCosts(pr, buys));
    } catch (e) {
      setErr(
        navigator.onLine
          ? `Could not load prices: ${e instanceof Error ? e.message : String(e)}`
          : 'Price Desk needs the internet. Connect and try again.',
      );
    }
  }
  useEffect(() => {
    void waitForOfflineRuntime().then(() => {
      const id = getOfflineRuntimeIdentity();
      setRole(id?.role ?? '');
      setReady(true);
      setShopId(id?.shopId ?? '');
      if (id && (id.role === 'owner' || id.role === 'manager')) void load(id.shopId);
    });
  }, []);

  const rows = useMemo(() => deskRows(items ?? [], prices), [items, prices]);
  const missingN = rows.filter((r) => r.missing).length;
  const belowN = rows.filter((r) => r.cells.some((c) => c.belowCost.length)).length;
  useEffect(() => {
    if (items && filter === 'missing' && missingN === 0) setFilter('all');
  }, [items, missingN]);
  const needle = q.trim().toLowerCase();
  const shown = rows
    .filter(
      (r) =>
        filter === 'all' ||
        (filter === 'missing' ? r.missing : r.cells.some((c) => c.belowCost.length)),
    )
    .filter(
      (r) =>
        !needle ||
        r.item.name.toLowerCase().includes(needle) ||
        (r.item.sku ?? '').toLowerCase() === needle,
    )
    .slice(0, 150);

  const edits: PriceEdit[] = [];
  const bad: string[] = [];
  for (const [key, text] of Object.entries(texts)) {
    const v = parsePriceText(text);
    if (v === null) continue;
    if (typeof v === 'string') bad.push(key);
    else {
      const [itemId, kind, level] = key.split('|') as [string, SaleKind, string];
      edits.push({ itemId, kind, level: Number(level) as Level, pricePaise: v });
    }
  }

  async function onSaveAll() {
    if (!edits.length || bad.length || saving) return;
    setSaving(true);
    setResults({});
    const res = await saveAll(edits, (e) =>
      setItemPrice({
        itemId: e.itemId,
        shopId,
        kind: e.kind,
        unitLevel: e.level,
        pricePaise: e.pricePaise,
        clientId: crypto.randomUUID(),
      }),
    );
    const byKey: Record<string, SaveResult> = {};
    for (const r of res) byKey[editKey(r.edit)] = r;
    setResults(byKey);
    // Saved boxes clear; failed ones keep the typed text so it can be fixed and saved again.
    setTexts((t) => {
      const n = { ...t };
      // Only if the box still holds what was saved: text typed during the save is kept.
      for (const r of res)
        if (r.ok && parsePriceText(n[editKey(r.edit)] ?? '') === r.edit.pricePaise)
          delete n[editKey(r.edit)];
      return n;
    });
    setAutos((a) => {
      const n = { ...a };
      for (const x of res) if (x.ok) delete n[editKey(x.edit)];
      return n;
    });
    setHints({});
    setSaving(false);
    await load();
  }

  if (ready && role !== 'owner' && role !== 'manager')
    return (
      <FullScreenPage title="Items Price Desk" fallback={appRoute.home}>
        <p>Only the owner or a manager can open the Price Desk.</p>
      </FullScreenPage>
    );

  function fillFrom(
    item: DeskItem,
    kind: SaleKind,
    level: Level,
    text: string,
    cells: DeskCellLike[],
  ) {
    const v = parsePriceText(text);
    const targets = derivePrices(item, level, typeof v === 'number' ? v : 0);
    {
      const n = { ...texts, [editKey({ itemId: item.id, kind, level })]: text };
      const a = { ...autos };
      delete a[editKey({ itemId: item.id, kind, level })]; // the box just typed is the user's own
      const h = { ...hints };
      for (const c of cells) {
        if (c.level === level) continue;
        const key = editKey({ itemId: item.id, kind, level: c.level });
        const d =
          typeof v === 'number' && v > 0 ? targets.find((x) => x.level === c.level) : undefined;
        const current = kind === 'retail' ? c.retail : c.wholesale;
        delete h[key];
        if (n[key] && !a[key]) continue; // typed by the user: never replaced
        if (!d) {
          if (a[key]) delete n[key];
          delete a[key];
        } else if (current != null && current !== d.paise) {
          if (a[key]) delete n[key];
          delete a[key];
          h[key] = d.paise; // a price exists: suggest, never overwrite
        } else if (d.approx) {
          if (a[key]) delete n[key];
          delete a[key];
          h[key] = d.paise; // rounded to paise: only a suggestion, never filled in
        } else if (current == null) {
          n[key] = (d.paise / 100).toFixed(2);
          a[key] = true;
        }
      }
      setTexts(n);
      setAutos(a);
      setHints(h);
    }
  }

  const autoN = Object.keys(autos).filter((k) => texts[k]).length;

  const box = (
    itemId: string,
    kind: SaleKind,
    level: Level,
    current: number | null,
    label: string,
    onTyped?: (text: string) => void,
  ) => {
    const key = editKey({ itemId, kind, level });
    const text = texts[key] ?? '';
    const r = results[key];
    const invalid = text && typeof parsePriceText(text) === 'string';
    return (
      <label class="pd-box">
        <span class="muted">{kind === 'retail' ? 'Retail' : 'Wholesale'}</span>
        <input
          inputMode="decimal"
          aria-label={label}
          placeholder={current == null ? 'no price' : rupees(current)}
          value={text}
          aria-invalid={invalid ? true : undefined}
          disabled={saving}
          onInput={(e) => {
            const value = (e.target as HTMLInputElement).value;
            setTexts((t) => ({ ...t, [key]: value }));
            setAutos((a) => {
              const n = { ...a };
              delete n[key];
              return n;
            });
            onTyped?.(value);
            setResults((r) => {
              const n = { ...r };
              delete n[key];
              return n;
            });
          }}
        />
        {r && !r.ok && (
          <small class="alert" role="alert">
            {r.error}
          </small>
        )}
        {autos[key] && <small class="muted">auto</small>}
        {hints[key] != null && (
          <button
            type="button"
            class="link"
            onClick={() => {
              setTexts((t) => ({ ...t, [key]: (hints[key] / 100).toFixed(2) }));
              setHints((h) => {
                const n = { ...h };
                delete n[key];
                return n;
              });
            }}
          >
            auto would be ≈{rupees(hints[key])} — tap to use
          </button>
        )}
        {r?.ok && <small class="muted">Saved</small>}
      </label>
    );
  };

  return (
    <FullScreenPage
      title="Items Price Desk"
      fallback={appRoute.home}
      dirty={edits.length > 0 || bad.length > 0}
      class="price-desk"
      actions={
        <button
          type="button"
          class="primary"
          disabled={!edits.length || bad.length > 0 || saving}
          onClick={() => void onSaveAll()}
        >
          {saving ? 'Saving…' : `Save all (${edits.length}${autoN ? `, ${autoN} auto` : ''})`}
        </button>
      }
    >
      {err && <p role="alert">{err}</p>}
      <div class="calc-chips">
        <button
          type="button"
          class={filter === 'missing' ? 'chip on' : 'chip'}
          onClick={() => setFilter('missing')}
        >
          Missing sale price ({missingN})
        </button>
        <button
          type="button"
          class={filter === 'below' ? 'chip on' : 'chip'}
          onClick={() => setFilter('below')}
        >
          Below cost ({belowN})
        </button>
        <button
          type="button"
          class={filter === 'all' ? 'chip on' : 'chip'}
          onClick={() => setFilter('all')}
        >
          All ({rows.length})
        </button>
      </div>
      <input
        type="search"
        placeholder="Search item or SKU"
        aria-label="Search item"
        value={q}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)}
      />
      {bad.length > 0 && <p class="alert">Fix the price boxes marked in red before saving.</p>}
      {items === null && !err ? (
        <p class="muted">Loading…</p>
      ) : (
        <ul class="pd-list">
          {shown.map((r) => (
            <li key={r.item.id} class={r.missing ? 'card pd-row missing' : 'card pd-row'}>
              <a href={`${appRoute.itemPrice}?id=${encodeURIComponent(r.item.id)}`}>
                <strong>{r.item.name}</strong>
              </a>
              {r.missing && <span class="pd-tag">No sale price</span>}
              <p class="muted pd-units">{unitLine(r.item)}</p>
              {r.cells.map((c) => (
                <div key={c.level} class="pd-cell">
                  <span>
                    per <strong>{c.unit}</strong> · cost{' '}
                    {c.costPaise == null ? '—' : rupees(c.costPaise)} · margin {pct(c.marginBp)}
                    {c.belowCost.length > 0 && (
                      <span class="alert"> · below cost ({c.belowCost.join(', ')})</span>
                    )}
                  </span>
                  {box(
                    r.item.id,
                    'retail',
                    c.level,
                    c.retail,
                    `Retail per ${c.unit} for ${r.item.name}`,
                    (t) => fillFrom(r.item, 'retail', c.level, t, r.cells),
                  )}
                  {box(
                    r.item.id,
                    'wholesale',
                    c.level,
                    c.wholesale,
                    `Wholesale per ${c.unit} for ${r.item.name}`,
                    (t) => fillFrom(r.item, 'wholesale', c.level, t, r.cells),
                  )}
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </FullScreenPage>
  );
}
