import { errorSays } from '../lib/friendlyError';
import { withGroupStock } from '../lib/itemGroups';
import { useState } from 'preact/hooks';
import { getItemSalesReport, getShopSettings, listItems, listStock } from '@dsb-pro/adapters';
import { formatQuantity } from '@dsb-pro/core';
import { poText, reorderSuggestions, type ReorderLine } from '../lib/reorder';

function minusDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// K10: suggested reorder from the last N days of net sales. Only a text draft to copy or send; nothing is posted.
// Stock arrives only when the goods are entered as a normal purchase.
export function ReorderPanel({ shop, businessDate }: { shop: string; businessDate: string }) {
  const [days, setDays] = useState(30);
  const [lead, setLead] = useState(7);
  const [safety, setSafety] = useState(3);
  const [lines, setLines] = useState<ReorderLine[] | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [shopName, setShopName] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setMsg('Loading…');
    try {
      const [sales, stock, items, settings] = await Promise.all([
        getItemSalesReport(shop, minusDays(businessDate, days - 1), businessDate),
        listStock(shop),
        listItems(),
        getShopSettings(shop).catch(() => null),
      ]);
      const onHand = withGroupStock(
        items,
        new Map(stock.map((s) => [s.item_id, Number(s.qty_base)])),
      );
      const byId = new Map(items.map((i) => [i.id, i]));
      // A billing group and its items are one stock: what sold by name counts in the group (0110).
      const net = new Map<string, number>();
      for (const s of sales) {
        const id = byId.get(s.item_id)?.group_id ?? s.item_id;
        net.set(id, (net.get(id) ?? 0) + Number(s.net_qty));
      }
      const rows = [...net].flatMap(([id, netSold]) => {
        const it = byId.get(id);
        if (!it) return [];
        return [
          {
            itemId: it.id,
            name: it.name,
            unit: it.unit3 ?? it.unit2 ?? it.unit1,
            netSold,
            onHand: onHand.get(it.id) ?? 0,
          },
        ];
      });
      const r = reorderSuggestions(rows, days, lead, safety);
      setLines(r);
      setQty(Object.fromEntries(r.map((l) => [l.itemId, l.suggest])));
      setShopName(settings?.name ?? '');
      setMsg(r.length ? '' : 'Nothing needs reordering for that cover.');
    } catch (e) {
      setMsg(errorSays(e));
    }
  }

  const chosen = (lines ?? []).filter((l) => (qty[l.itemId] ?? 0) > 0);
  const text = poText(
    shopName || 'our shop',
    chosen.map((l) => ({ name: l.name, qty: qty[l.itemId], unit: l.unit })),
  );
  const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));

  return (
    <section class="card" aria-label="Reorder suggestions">
      <h2>Reorder suggestions</h2>
      <p class="hint">
        Sales per day × (supplier days + safety days) − stock on hand. A draft only: stock changes
        when you enter the purchase.
      </p>
      <div class="row">
        <label>
          Sales of last{' '}
          <input
            inputMode="numeric"
            size={3}
            value={days}
            onInput={(e) => setDays(Math.max(1, num(e.currentTarget.value)))}
          />{' '}
          days
        </label>
        <label>
          Supplier days{' '}
          <input
            inputMode="numeric"
            size={3}
            value={lead}
            onInput={(e) => setLead(num(e.currentTarget.value))}
          />
        </label>
        <label>
          Safety days{' '}
          <input
            inputMode="numeric"
            size={3}
            value={safety}
            onInput={(e) => setSafety(num(e.currentTarget.value))}
          />
        </label>
        <button type="button" onClick={() => void load()}>
          Suggest
        </button>
      </div>
      {msg && <p class="muted">{msg}</p>}
      {lines && lines.length > 0 && (
        <>
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th class="num">Per day</th>
                <th class="num">On hand</th>
                <th class="num">Order</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr>
                  <td>{l.name}</td>
                  <td class="num">{l.perDay.toFixed(1)}</td>
                  <td class="num">
                    {formatQuantity(l.onHand)} {l.unit}
                  </td>
                  <td class="num">
                    <input
                      inputMode="numeric"
                      size={4}
                      aria-label={`Order qty for ${l.name}`}
                      value={qty[l.itemId] ?? 0}
                      onInput={(e) => setQty({ ...qty, [l.itemId]: num(e.currentTarget.value) })}
                    />{' '}
                    {l.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div class="row">
            <button
              type="button"
              disabled={!chosen.length}
              onClick={() => void navigator.clipboard?.writeText(text)}
            >
              Copy order
            </button>
            <a
              class="button"
              aria-disabled={!chosen.length}
              href={chosen.length ? `https://wa.me/?text=${encodeURIComponent(text)}` : undefined}
              target="_blank"
              rel="noopener"
            >
              Send on WhatsApp
            </a>
          </div>
        </>
      )}
    </section>
  );
}
