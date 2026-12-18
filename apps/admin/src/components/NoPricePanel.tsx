// "No sale price (n)" (owner decision 4 Dec 2026, migration 0089): staff cannot sell an item with no retail
// price, so the owner/manager sees every such item here and prices it from its item page.
import { useEffect, useState } from 'preact/hooks';
import { deskRows } from '../lib/priceDesk';
import {
  getOfflineRuntimeIdentity,
  getSyncedPriceCatalog,
  waitForOfflineRuntime,
} from '../lib/offlineSync';
import { appRoute } from '../lib/paths';

type Missing = { id: string; name: string };

/** Items with no retail price at any unit, from the device copy (no download; works offline). */
export function missingRetail(
  catalog: NonNullable<Awaited<ReturnType<typeof getSyncedPriceCatalog>>>,
): Missing[] {
  return deskRows(catalog.items, catalog.prices)
    .filter((r) => !r.cells.some((c) => c.retail != null))
    .map((r) => ({ id: r.item.id, name: r.item.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function NoPricePanel() {
  const [items, setItems] = useState<Missing[] | null>(null);
  useEffect(() => {
    let done = false;
    // Read the device copy once its first sync cycle has finished; never download the catalog again here.
    const tryLoad = async () => {
      if (done) return;
      const id = getOfflineRuntimeIdentity();
      if (!id || (id.role !== 'owner' && id.role !== 'manager')) return;
      const catalog = await getSyncedPriceCatalog().catch(() => null);
      if (!catalog || done) return;
      done = true;
      window.removeEventListener('dsb-sync-state', onState);
      setItems(missingRetail(catalog));
    };
    const onState = () => void tryLoad();
    window.addEventListener('dsb-sync-state', onState);
    void waitForOfflineRuntime().then(tryLoad);
    return () => {
      done = true;
      window.removeEventListener('dsb-sync-state', onState);
    };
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
