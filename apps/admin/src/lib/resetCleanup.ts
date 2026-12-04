import { useEffect } from 'preact/hooks';
import { goneTenants } from '@dsb-pro/adapters';

/**
 * After a shop is erased for good (30 days after a reset), every phone deletes its own local copy of that
 * shop. Local databases are named per shop (`dsb-pro-sync-<tenantId>-…`). A shop that is only archived is
 * kept: its unsent entries come back if the owner restores it. Best effort, online only.
 */
const NAME = /^dsb-pro-sync-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/;

export async function deleteErasedShopCopies(currentTenant: string): Promise<string[]> {
  const idb = globalThis.indexedDB as
    (IDBFactory & { databases?: () => Promise<IDBDatabaseInfo[]> }) | undefined;
  if (!idb?.databases || !navigator.onLine) return [];
  const names = (await idb.databases()).map((d) => d.name ?? '').filter(Boolean);
  const byTenant = new Map<string, string[]>();
  for (const n of names) {
    const t = NAME.exec(n)?.[1];
    if (t && t !== currentTenant) byTenant.set(t, [...(byTenant.get(t) ?? []), n]);
  }
  if (!byTenant.size) return [];
  const gone = await goneTenants([...byTenant.keys()]);
  const deleted: string[] = [];
  for (const t of gone)
    for (const n of byTenant.get(t) ?? []) {
      idb.deleteDatabase(n);
      deleted.push(n);
    }
  return deleted;
}

export function useResetCleanup(tenantId: string | null): void {
  useEffect(() => {
    if (!tenantId) return;
    const t = window.setTimeout(
      () => void deleteErasedShopCopies(tenantId).catch(() => undefined),
      8000,
    );
    return () => window.clearTimeout(t);
  }, [tenantId]);
}
