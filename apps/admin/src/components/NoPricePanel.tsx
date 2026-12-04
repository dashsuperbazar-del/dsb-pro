// "No sale price (n)" (owner decision 4 Dec 2026, migration 0089): staff cannot sell an item with no retail
// price, so the owner/manager sees every such item here and prices it from its item page.
import { listAllCurrentPrices, listItems } from '@dsb-pro/adapters';
import { useEffect, useState } from 'preact/hooks';
import { deskRows } from '../lib/priceDesk';
import { getOfflineRuntimeIdentity, waitForOfflineRuntime } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';

type Missing = { id: string; name: string };

export function NoPricePanel() {
  const [items, setItems] = useState<Missing[] | null>(null);
  useEffect(() => {
    void waitForOfflineRuntime().then(async () => {
      const id = getOfflineRuntimeIdentity();
      if (!id || (id.role !== 'owner' && id.role !== 'manager') || !navigator.onLine) return;
      try {
        const [all, prices] = await Promise.all([listItems(), listAllCurrentPrices(id.shopId)]);
        const rows = deskRows(all, prices);
        setItems(
          rows
            .filter((r) => !r.cells.some((c) => c.retail != null))
            .map((r) => ({ id: r.item.id, name: r.item.name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      } catch {
        setItems(null); // offline or not allowed: show nothing
      }
    });
  }, []);
  if (!items || items.length === 0) return null;
  return (
    <details class="card price-flags no-price">
      <summary>
        <strong>No sale price ({items.length})</strong>{' '}
        <span class="muted">staff cannot sell these until priced</span>
      </summary>
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            <a href={`${appRoute.itemPrice}?id=${encodeURIComponent(i.id)}`}>{i.name}</a>
          </li>
        ))}
      </ul>
    </details>
  );
}
