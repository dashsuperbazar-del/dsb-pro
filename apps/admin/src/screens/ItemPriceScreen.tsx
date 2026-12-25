import '../quickBill.css';
// Price Desk item page (owner/manager): photo, barcodes, units, prices per unit with margin/markup and below-cost
// warning, 12-month sale/cost price chart (touch + table), buy history and demand. Owner decisions 4 Dec 2026.
import {
  addItemBarcode,
  getItemImage,
  getShopBusinessDate,
  listCurrentPrices,
  listItemBarcodes,
  listItemPriceHistory,
  listItemPurchasePrices,
  listItems,
  listParties,
  replaceItemImage,
  setItemPrice,
  createItem,
  type Item,
  type ItemBarcode,
  type ItemPrice,
  type Party,
} from '@dsb-pro/adapters';
import { costChangeSuggestion } from '../lib/billSalePrices';
import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { DemandChart } from '../components/DemandChart';
import { FullScreenPage } from '../components/FullScreenPage';
import { PriceHistory } from '../components/PriceHistory';
import { TouchChart } from '../components/TouchChart';
import { compressItemImage } from '../lib/compressImage';
import { hasSizes } from '../lib/billCards';
import { boughtPer, paidPurchases } from '../lib/priceHistory';
import { rupees } from '../lib/money';
import { getOfflineRuntimeIdentity, waitForOfflineRuntime } from '../lib/offlineSync';
import { RepackForm } from '../components/RepackForm';
import { groupOf, isGroup, membersOf } from '../lib/itemGroups';
import { appRoute } from '../lib/paths';
import {
  deskRows,
  editKey,
  levelsOf,
  marginText,
  parsePriceText,
  priceSeries,
  saveAll,
  costInUnit,
  withPurchaseCosts,
  type DeskPrice,
  type Level,
  type PriceEdit,
  type SaleKind,
  unitLine,
} from '../lib/priceDesk';

export function ItemPriceScreen() {
  const itemId = new URLSearchParams(window.location.search).get('id') ?? '';
  const [ident, setIdent] = useState<{ role: string; shopId: string; tenantId: string } | null>(
    null,
  );
  const [item, setItem] = useState<Item | null>(null);
  const [allItems, setAllItems] = useState<Item[]>([]);
  const [prices, setPrices] = useState<DeskPrice[]>([]);
  const [history, setHistory] = useState<ItemPrice[]>([]);
  const [barcodes, setBarcodes] = useState<ItemBarcode[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [today, setToday] = useState('');
  const [photo, setPhoto] = useState('');
  const [msg, setMsg] = useState('');
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [level, setLevel] = useState<Level>(1);
  const [code, setCode] = useState('');
  const [codeLevel, setCodeLevel] = useState<Level>(1);
  const [busy, setBusy] = useState(false);
  const [buyPair, setBuyPair] = useState<{
    at: string;
    date: string;
    last: { level: number; paise: number; per?: number };
    prev: { level: number; paise: number; per?: number };
  } | null>(null);
  const [buyPoints, setBuyPoints] = useState<
    Array<{ date: string; level: number; paise: number; per?: number }>
  >([]);

  // U7: a pack size change (box was 18, now 24) makes a NEW item, so old stock stays at its old size and no
  // sale queued offline on any phone is ever converted with the wrong size. Pieces price is copied.
  async function newPackVersion(f: FormData) {
    if (!item || !ident || !item.unit2) return;
    const c1 = Number(String(f.get('conv1') ?? '').trim());
    const c2 = item.unit3 ? Number(String(f.get('conv2') ?? '').trim()) : undefined;
    if (
      !Number.isInteger(c1) ||
      c1 < 1 ||
      (item.unit3 && (!Number.isInteger(c2) || (c2 ?? 0) < 1))
    ) {
      setMsg('Enter whole numbers, 1 or more.');
      return;
    }
    if (c1 === item.conv1 && (!item.unit3 || c2 === item.conv2)) {
      setMsg('That is the current pack size.');
      return;
    }
    const size = item.unit3 ? `${c1}×${c2}` : String(c1);
    const name = `${item.name} · ${item.unit1} ${size}`;
    if (
      !window.confirm(`Create "${name}" for the new pack size? Old stock stays on "${item.name}".`)
    )
      return;
    setBusy(true);
    try {
      const created = await createItem({
        tenantId: ident.tenantId,
        name,
        unit1: item.unit1,
        unit2: item.unit2,
        unit3: item.unit3 ?? undefined,
        conv1: c1,
        conv2: item.unit3 ? c2 : undefined,
        taxRateBp: item.tax_rate_bp ?? 0,
        clientId: crypto.randomUUID(),
      });
      const small = (item.unit3 ? 3 : 2) as 2 | 3;
      let copied = true;
      for (const kind of ['retail', 'wholesale'] as const) {
        const p = prices.find((x) => x.kind === kind && x.unit_level === small);
        if (p)
          await setItemPrice({
            itemId: created.id,
            shopId: ident.shopId,
            kind,
            unitLevel: small,
            pricePaise: p.price_paise,
            clientId: crypto.randomUUID(),
          }).catch(() => {
            copied = false;
          });
      }
      if (!copied)
        window.alert('New item created, but its price was not copied. Set it on the next page.');
      window.location.assign(`${appRoute.itemPrice}?id=${encodeURIComponent(created.id)}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function loadPrices(shop: string) {
    const [cur, hist, buys] = await Promise.all([
      listCurrentPrices(itemId),
      listItemPriceHistory(itemId),
      listItemPurchasePrices(shop, itemId, 200),
    ]);
    // Same "last" as the desk and the item page, here and in the "cost changed" line below.
    const paid = paidPurchases(buys);
    const last = paid[0];
    setPrices(
      withPurchaseCosts(
        cur,
        last
          ? [
              {
                itemId,
                unitLevel: last.unitLevel,
                costPaise: last.costPaise,
                per: boughtPer(last),
              },
            ]
          : [],
      ),
    );
    // Cost line of the trend chart = what was actually paid per purchase, per bought unit.
    setBuyPoints(
      paid.map((b) => ({
        date: b.businessDate,
        level: b.unitLevel,
        paise: b.costPaise,
        per: boughtPer(b),
      })),
    );
    setHistory(hist.filter((h) => h.kind !== 'cost_last' || !last));
    // U5: the newest bill and the one before it, for "cost changed since the sale price was set".
    const prev = paid.find((b) => b.billId !== last?.billId);
    setBuyPair(
      last && prev
        ? {
            at: last.createdAt,
            date: last.businessDate,
            last: { level: last.unitLevel, paise: last.costPaise, per: boughtPer(last) },
            prev: { level: prev.unitLevel, paise: prev.costPaise, per: boughtPer(prev) },
          }
        : null,
    );
  }
  useEffect(() => {
    let alive = true;
    void (async () => {
      await waitForOfflineRuntime();
      const id = getOfflineRuntimeIdentity();
      if (!id || !alive) return;
      setIdent({ role: id.role, shopId: id.shopId, tenantId: id.tenantId });
      if (id.role !== 'owner' && id.role !== 'manager') return;
      try {
        const [items, bc, ps, day] = await Promise.all([
          listItems(),
          listItemBarcodes(itemId),
          listParties(),
          getShopBusinessDate(id.shopId),
        ]);
        if (!alive) return;
        setItem(items.find((i) => i.id === itemId) ?? null);
        setAllItems(items);
        setBarcodes(bc);
        setParties(ps);
        setToday(day);
        await loadPrices(id.shopId);
      } catch (e) {
        if (alive)
          setMsg(
            navigator.onLine
              ? e instanceof Error
                ? e.message
                : String(e)
              : 'The item page needs the internet.',
          );
      }
    })();
    return () => {
      alive = false;
    };
  }, [itemId]);
  useEffect(() => {
    if (!item?.image_path) {
      setPhoto('');
      return;
    }
    let alive = true;
    let url = '';
    getItemImage(item.image_path).then(
      (b) => {
        url = URL.createObjectURL(b);
        if (alive) setPhoto(url);
        else URL.revokeObjectURL(url);
      },
      () => alive && setPhoto(''),
    );
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item?.image_path]);

  if (ident && ident.role !== 'owner' && ident.role !== 'manager')
    return (
      <FullScreenPage title="Item prices" fallback={appRoute.priceDesk}>
        <p>Only the owner or a manager can open this page.</p>
      </FullScreenPage>
    );
  if (!item)
    return (
      <FullScreenPage title="Item prices" fallback={appRoute.priceDesk}>
        <p class="muted">{msg || 'Loading…'}</p>
      </FullScreenPage>
    );

  const row = deskRows([item], prices)[0]!;
  const group = groupOf(allItems, item);
  const edits: PriceEdit[] = [];
  let bad = false;
  for (const [key, text] of Object.entries(texts)) {
    const v = parsePriceText(text);
    if (v === null) continue;
    if (typeof v === 'string') bad = true;
    else {
      const [, kind, lv] = key.split('|') as [string, SaleKind | 'mrp', string];
      edits.push({ itemId, kind, level: Number(lv) as Level, pricePaise: v });
    }
  }
  async function save() {
    if (!ident || busy || bad || !edits.length) return;
    setBusy(true);
    const res = await saveAll(edits, (e) =>
      setItemPrice({
        itemId,
        shopId: ident.shopId,
        kind: e.kind,
        unitLevel: e.level,
        pricePaise: e.pricePaise,
        clientId: crypto.randomUUID(),
      }),
    );
    const failed = res.filter((r) => !r.ok);
    setTexts((t) => {
      const n = { ...t };
      for (const r of res)
        if (r.ok && parsePriceText(n[editKey(r.edit)] ?? '') === r.edit.pricePaise)
          delete n[editKey(r.edit)];
      return n;
    });
    // A price of its own took the item out of its group: said, never found out later at the counter.
    const now = group && res.some((r) => r.ok) ? await listItems().catch(() => null) : null;
    if (now) {
      setAllItems(now);
      setItem(now.find((i) => i.id === itemId) ?? item);
    }
    const left = now && !now.find((i) => i.id === itemId)?.group_id;
    setMsg(
      (failed.length ? `Not saved: ${failed.map((f) => f.error).join('; ')}` : 'Prices saved.') +
        (left ? ` ${item!.name} has its own price now, so it is out of ${group!.name}.` : ''),
    );
    setBusy(false);
    await loadPrices(ident.shopId).catch(() => undefined);
  }
  async function changePhoto(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file || !ident || !item) return;
    try {
      const blob = await compressItemImage(file);
      const path = await replaceItemImage({
        tenantId: ident.tenantId,
        itemId,
        blob,
        oldPath: item.image_path,
      });
      setItem({ ...item, image_path: path });
      setMsg('Photo saved.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  }
  async function addCode(e: Event) {
    e.preventDefault();
    if (!ident || !code.trim()) return;
    try {
      const b = await addItemBarcode({
        tenantId: ident.tenantId,
        itemId,
        barcode: code,
        unitLevel: codeLevel,
        clientId: crypto.randomUUID(),
      });
      setBarcodes((v) => [...v, b]);
      setCode('');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  }

  const since = (() => {
    const d = new Date(`${today || new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    return d.toISOString().slice(0, 10);
  })();
  const series = (kind: string, name: string, dashed?: boolean) => ({
    name,
    dashed,
    points: priceSeries(history, kind, level)
      .filter((p) => p.date >= since)
      .map((p) => ({ date: p.date, value: p.paise })),
  });
  const costSeries = () => {
    const byDate = new Map<string, number>();
    for (const b of [...buyPoints].reverse()) {
      if (b.date < since) continue;
      const paise = costInUnit(item, b.paise, b.level, level, b.per);
      if (paise !== null) byDate.set(b.date, paise); // no pack size: no point rather than a wrong cost
    }
    return [...byDate]
      .map(([date, value]) => ({ date, value }))
      .sort((a, b) => a.date.localeCompare(b.date));
  };
  const units = levelsOf(item);
  const baseUnit = item.unit3 || item.unit2 || item.unit1;

  return (
    <FullScreenPage
      title={item.name}
      fallback={appRoute.priceDesk}
      dirty={edits.length > 0 || bad}
      class="item-price"
      actions={
        <button
          type="button"
          class="primary"
          disabled={!edits.length || bad || busy}
          onClick={() => void save()}
        >
          {busy ? 'Saving…' : `Save (${edits.length})`}
        </button>
      }
    >
      {msg && <p role="status">{msg}</p>}
      {isGroup(item) && (
        <p class="hint">
          A price saved here is given to every item of the group:{' '}
          {membersOf(allItems, item.id)
            .map((i) => i.name)
            .join(', ') || 'none yet'}
          .
        </p>
      )}
      {group && (
        <p class="hint">
          Billed as {group.name}. Another price here takes this item out of the group; to change all
          of them,{' '}
          <a href={`${appRoute.itemPrice}?id=${group.id}`}>change the group&apos;s price</a>.
        </p>
      )}
      <section class="card ip-head">
        {photo ? (
          <img src={photo} alt={item.name} class="ip-photo" />
        ) : (
          <div class="ip-photo muted">No photo</div>
        )}
        <div>
          <p>
            Units:{' '}
            {units
              .map(([l, u]) =>
                l === 1
                  ? u
                  : `${u}${l === 2 ? ` (${item.conv1 ?? '?'} per ${item.unit1})` : ` (${item.conv2 ?? '?'} per ${item.unit2})`}`,
              )
              .join(' · ')}
          </p>
          {ident && (ident.role === 'owner' || ident.role === 'manager') && !isGroup(item) && (
            <RepackForm bulk={item} items={allItems} shopId={ident.shopId} />
          )}
          {item.unit2 && (ident?.role === 'owner' || ident?.role === 'manager') && (
            <details class="pack-size-edit">
              <summary>Pack size changed?</summary>
              {hasSizes(item) && (
                <p class="hint">
                  A {item.unit1} in a new size stays this item: enter it on the bill (tap “+ other”
                  beside the size).
                  {item.unit3 && ` Another ${item.unit2} size needs a new item:`}
                </p>
              )}
              <form
                hidden={hasSizes(item) && !item.unit3}
                onSubmit={(e) => {
                  e.preventDefault();
                  void newPackVersion(new FormData(e.currentTarget as HTMLFormElement));
                }}
              >
                <label>
                  New: 1 {item.unit1} ={' '}
                  <input
                    name="conv1"
                    inputMode="numeric"
                    required
                    aria-label={`New ${item.unit2} per ${item.unit1}`}
                  />{' '}
                  {item.unit2}
                </label>
                {item.unit3 && (
                  <label>
                    1 {item.unit2} ={' '}
                    <input
                      name="conv2"
                      inputMode="numeric"
                      required
                      aria-label={`New ${item.unit3} per ${item.unit2}`}
                    />{' '}
                    {item.unit3}
                  </label>
                )}
                <p class="hint">
                  Creates a new item for the new size. Old stock keeps selling as this item; buy the
                  new size into the new one. Archive this item when its stock is 0.
                </p>
                <button type="submit" disabled={busy}>
                  Create new pack size item
                </button>
              </form>
            </details>
          )}
          <label>
            Change photo{' '}
            <input type="file" accept="image/*" onChange={(e) => void changePhoto(e)} />
          </label>
          <p>
            <a href={`${appRoute.inventory}?item=${encodeURIComponent(itemId)}&edit=1`}>
              Remove this item (archive)
            </a>
          </p>
        </div>
      </section>
      <section class="card" aria-label="Barcodes">
        <h2>Barcodes</h2>
        <ul>
          {barcodes.map((b) => (
            <li key={b.id}>
              {b.barcode} · {units.find(([l]) => l === b.unit_level)?.[1] ?? ''}
            </li>
          ))}
        </ul>
        <form onSubmit={(e) => void addCode(e)}>
          <input
            aria-label="New barcode"
            placeholder="Scan or type a barcode"
            value={code}
            onInput={(e) => setCode((e.target as HTMLInputElement).value)}
          />{' '}
          <select
            aria-label="Barcode unit"
            value={codeLevel}
            onChange={(e) => setCodeLevel(Number((e.target as HTMLSelectElement).value) as Level)}
          >
            {units.map(([l, u]) => (
              <option key={l} value={l}>
                {u}
              </option>
            ))}
          </select>{' '}
          <button type="submit">Add barcode</button>
        </form>
      </section>
      <section class="card" aria-label="Sale prices">
        <h2>Prices</h2>
        <p class="muted pd-units">{unitLine(row.item)}</p>
        {row.cells.map((c) => (
          <div key={c.level} class="pd-cell">
            <p>
              per <strong>{c.unit}</strong> · last cost{' '}
              {c.costPaise == null ? '—' : rupees(c.costPaise)}
            </p>
            {(() => {
              // K3b: MRP per unit (optional). A sale price above it is flagged (warn only, owner decision).
              const mrp =
                prices.find((p) => p.kind === 'mrp' && p.unit_level === c.level)?.price_paise ??
                null;
              const key = editKey({ itemId, kind: 'mrp', level: c.level });
              return (
                <label class="pd-box">
                  <span>MRP {mrp == null ? 'not set' : rupees(mrp)}</span>
                  <input
                    inputMode="decimal"
                    aria-label={`New MRP per ${c.unit}`}
                    placeholder="MRP"
                    value={texts[key] ?? ''}
                    onInput={(e) =>
                      setTexts((t) => ({ ...t, [key]: (e.target as HTMLInputElement).value }))
                    }
                  />
                </label>
              );
            })()}
            {(['retail', 'wholesale'] as const).map((kind) => {
              const cur = kind === 'retail' ? c.retail : c.wholesale;
              const mrpNow =
                prices.find((p) => p.kind === 'mrp' && p.unit_level === c.level)?.price_paise ??
                null;
              const key = editKey({ itemId, kind, level: c.level });
              const setAt = prices.find(
                (p) => p.kind === kind && p.unit_level === c.level,
              )?.effective_from;
              const rise = (() => {
                if (
                  kind !== 'retail' ||
                  !buyPair ||
                  cur == null ||
                  (setAt && Date.parse(setAt) >= Date.parse(buyPair.at))
                )
                  return null;
                const at = (x: { level: number; paise: number; per?: number }) =>
                  costInUnit(item, x.paise, x.level, c.level, x.per);
                const oldC = at(buyPair.prev);
                const newC = at(buyPair.last);
                const sug = costChangeSuggestion(oldC, newC, cur);
                return sug && { ...sug, oldC: oldC!, newC: newC! };
              })();
              return (
                <Fragment key={kind}>
                  {rise && (
                    <p
                      class={
                        rise.deltaPaise > 0 ? 'bill-card-costchange warn' : 'bill-card-costchange'
                      }
                    >
                      Cost {rupees(rise.oldC)} → {rupees(rise.newC)} on {buyPair!.date} — price not
                      updated since.{' '}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setTexts((t) => ({ ...t, [key]: (rise.suggestPaise / 100).toFixed(2) }));
                        }}
                      >
                        Use {rupees(rise.suggestPaise)}
                      </button>
                    </p>
                  )}
                  <label class="pd-box">
                    <span>
                      {kind === 'retail' ? 'Retail' : 'Wholesale'}{' '}
                      {cur == null ? 'no price' : rupees(cur)} · {marginText(cur, c.costPaise)}
                      {c.belowCost.includes(kind) && <strong class="alert"> · BELOW COST</strong>}
                      {cur != null && mrpNow != null && cur > mrpNow && (
                        <strong class="alert"> · ABOVE MRP</strong>
                      )}
                    </span>
                    <input
                      inputMode="decimal"
                      aria-label={`New ${kind} price per ${c.unit}`}
                      placeholder="new price"
                      value={texts[key] ?? ''}
                      onInput={(e) =>
                        setTexts((t) => ({ ...t, [key]: (e.target as HTMLInputElement).value }))
                      }
                    />
                  </label>
                </Fragment>
              );
            })}
          </div>
        ))}
      </section>
      <section class="card" aria-label="Price trend">
        <h2>Price trend (12 months)</h2>
        {units.length > 1 && (
          <div class="calc-chips">
            {units.map(([l, u]) => (
              <button
                key={l}
                type="button"
                class={level === l ? 'chip on' : 'chip'}
                onClick={() => setLevel(l)}
              >
                per {u}
              </button>
            ))}
          </div>
        )}
        <TouchChart
          label={`Sale and cost price per ${units.find(([l]) => l === level)?.[1] ?? ''}`}
          series={[
            series('retail', 'Retail'),
            series('wholesale', 'Wholesale'),
            buyPoints.length
              ? {
                  name: 'Cost',
                  dashed: true,
                  points: costSeries(),
                }
              : series('cost_last', 'Cost', true),
          ]}
          format={(v) => rupees(v)}
        />
      </section>
      {ident && (
        <section class="card">
          <PriceHistory
            shopId={ident.shopId}
            itemId={itemId}
            baseUnit={baseUnit}
            parties={parties}
          />
        </section>
      )}
      {ident && today && (
        <section class="card">
          <DemandChart
            shopId={ident.shopId}
            itemId={itemId}
            baseUnit={baseUnit}
            today={today}
            canReadReturns
          />
        </section>
      )}
    </FullScreenPage>
  );
}
