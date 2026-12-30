// "To verify (n)" (owner decision 4 Dec 2026, migration 0087): sale lines sold at a staff-typed price or below
// cost. Owner/manager check each; a manager cannot check their own (the server refuses), the owner can.
import { errorSays } from '../lib/friendlyError';
import { listOpenPriceFlags, verifyPriceFlag, type PriceFlag } from '@dsb-pro/adapters';
import { useEffect, useState } from 'preact/hooks';
import { rupees } from '../lib/money';
import { getOfflineRuntimeIdentity, waitForOfflineRuntime } from '../lib/offlineSync';

export function PriceFlagsPanel() {
  const [flags, setFlags] = useState<PriceFlag[] | null>(null);
  const [me, setMe] = useState<{ userId: string; role: string; shopId: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');

  async function load(shopId: string) {
    try {
      setFlags(await listOpenPriceFlags(shopId));
    } catch {
      setFlags(null); // offline or not allowed: show nothing
    }
  }
  useEffect(() => {
    void waitForOfflineRuntime().then(() => {
      const id = getOfflineRuntimeIdentity();
      if (!id || (id.role !== 'owner' && id.role !== 'manager') || !navigator.onLine) return;
      setMe({ userId: id.userId, role: id.role, shopId: id.shopId });
      void load(id.shopId);
    });
  }, []);
  if (!me || !flags || flags.length === 0) return null;

  async function verify(f: PriceFlag, save: boolean) {
    if (!me || busy) return;
    setBusy(f.id);
    setMsg('');
    try {
      await verifyPriceFlag(f.id, save, crypto.randomUUID());
      setFlags((v) => (v ?? []).filter((x) => x.id !== f.id));
    } catch (e) {
      setMsg(errorSays(e));
    } finally {
      setBusy('');
    }
  }

  return (
    <details class="card price-flags">
      <summary>
        <strong>To verify ({flags.length})</strong>{' '}
        <span class="muted">typed prices and below-cost sales</span>
      </summary>
      {msg && (
        <p class="alert" role="alert">
          {msg}
        </p>
      )}
      <ul>
        {flags.map((f) => {
          const own = f.created_by === me.userId;
          const blocked = own && me.role === 'manager';
          return (
            <li key={f.id}>
              <strong>{f.item_name}</strong> · {rupees(f.unit_price_paise)}/{f.unit_name ?? 'unit'}{' '}
              ({f.price_kind}) · {f.reason === 'below_cost' ? 'below cost' : 'staff typed price'} ·
              bill {f.doc_no} · {new Date(f.created_at).toLocaleDateString()}
              {own && <span class="muted"> · yours</span>}{' '}
              {blocked ? (
                <span class="muted">another manager or the owner checks this</span>
              ) : (
                <>
                  <button type="button" disabled={!!busy} onClick={() => void verify(f, false)}>
                    OK
                  </button>{' '}
                  {f.reason === 'staff_typed_price' && (
                    <button type="button" disabled={!!busy} onClick={() => void verify(f, true)}>
                      OK + save as price
                    </button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
