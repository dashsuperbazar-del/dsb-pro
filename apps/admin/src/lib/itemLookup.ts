import { useEffect, useState } from 'preact/hooks';
import {
  getDeviceItems,
  getOfflineRuntimeIdentity,
  runSyncNow,
  waitForOfflineRuntime,
  type DeviceItems,
} from './offlineSync';
import { catalogDirtySince } from './catalogRead';

// The item list with stock, held in memory for this tab, so search and the Items list answer at once instead of
// downloading the catalog again. Display only: prices, stock and posting rules are checked by the server.
let cached: DeviceItems | null = null;
let running: Promise<DeviceItems | null> | null = null;

const mine = (v: DeviceItems | null) => {
  const id = getOfflineRuntimeIdentity();
  return v && id && v.key === `${id.tenantId}:${id.userId}:${id.shopId}:${id.deviceId}` ? v : null;
};
/** What is already in memory for the signed-in user and shop (never another account's). */
export const peekItemLookup = () => mine(cached);

let again = false;
export function loadItemLookup(waitMs = 30000): Promise<DeviceItems | null> {
  if (running) {
    again = true; // rows may have changed since that read began: it reads once more before answering
    return running;
  }
  running = (async () => {
    await waitForOfflineRuntime(waitMs);
    do {
      again = false;
      cached = await getDeviceItems(cached);
    } while (again);
    return cached;
  })()
    .catch(() => null)
    .finally(() => {
      running = null;
      again = false;
    });
  return running;
}
/** Tests only. */
export function resetItemLookupForTests(): void {
  cached = null;
  running = null;
  again = false;
}

/** `ready` turns true once the device was asked; `lookup` stays null when it holds no complete copy yet. */
export function useItemLookup(active = true): { lookup: DeviceItems | null; ready: boolean } {
  const [lookup, setLookup] = useState<DeviceItems | null>(peekItemLookup);
  const [ready, setReady] = useState(lookup !== null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    const read = () =>
      loadItemLookup().then((v) => {
        if (!live) return;
        setLookup(v);
        setReady(true);
      });
    // Our own last write may not have reached this copy yet: ask for one sync cycle; it is shown when it lands.
    if (catalogDirtySince() && navigator.onLine) void runSyncNow().catch(() => undefined);
    void read();
    // Every sync step: read again shortly after it (cheap when no item or stock row changed). A signal that comes
    // while one is waiting joins it; a later one always gets its own read, so the last change is never missed.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSync = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        void read();
      }, 300);
    };
    window.addEventListener('dsb-sync-state', onSync);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener('dsb-sync-state', onSync);
    };
  }, [active]);
  return { lookup, ready };
}
