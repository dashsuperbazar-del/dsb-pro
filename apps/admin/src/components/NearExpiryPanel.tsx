// K7: items in stock with a purchase line expiring within 30 days (or already expired). Owner/manager only.
import { getNearExpiry, type NearExpiryRow } from '@dsb-pro/adapters';
import { useEffect, useState } from 'preact/hooks';
import { getOfflineRuntimeIdentity, waitForOfflineRuntime } from '../lib/offlineSync';

export function NearExpiryPanel() {
  const [rows, setRows] = useState<NearExpiryRow[] | null>(null);
  useEffect(() => {
    void waitForOfflineRuntime().then(async () => {
      const id = getOfflineRuntimeIdentity();
      if (!id || (id.role !== 'owner' && id.role !== 'manager') || !navigator.onLine) return;
      try {
        setRows(await getNearExpiry(id.shopId, 30));
      } catch {
        setRows(null);
      }
    });
  }, []);
  if (!rows || rows.length === 0) return null;
  return (
    <details class="card price-flags near-expiry">
      <summary>
        <strong>Expiring soon ({rows.length})</strong> <span class="muted">sell these first</span>
      </summary>
      <ul>
        {rows.map((r, i) => (
          <li key={`${r.item_id}:${r.expiry_date}:${i}`}>
            {r.item_name} ·{' '}
            {r.days_left < 0
              ? `expired ${-r.days_left} day(s) ago`
              : r.days_left === 0
                ? 'expires today'
                : `${r.days_left} day(s) left`}{' '}
            ({r.expiry_date}) · in stock {Number(r.on_hand)}
          </li>
        ))}
      </ul>
    </details>
  );
}
