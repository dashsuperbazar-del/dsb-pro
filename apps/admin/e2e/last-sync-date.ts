import type { Page } from '@playwright/test';

/** Makes this device's last sync look old: the business date it saved then. */
export const setLastSyncDate = (page: Page, value: string) =>
  page.evaluate(async (date) => {
    const found = (await indexedDB.databases()).find((d) => d.name?.startsWith('dsb-pro-sync-'))!;
    await new Promise<void>((done, fail) => {
      const open = indexedDB.open(found.name!);
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ key: 'businessDate', value: date });
        tx.oncomplete = () => {
          open.result.close();
          done();
        };
      };
    });
  }, value);

/** Business dates of the sales saved on this device, oldest first. */
export const savedSaleDates = (page: Page) =>
  page.evaluate(async () => {
    const found = (await indexedDB.databases()).find((d) => d.name?.startsWith('dsb-pro-sync-'))!;
    return new Promise<string[]>((done, fail) => {
      const open = indexedDB.open(found.name!);
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const all = open.result.transaction('offlineSales').objectStore('offlineSales').getAll();
        all.onsuccess = () => {
          open.result.close();
          const rows = all.result as { businessDate: string; createdAt: string }[];
          rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
          done(rows.map((r) => r.businessDate));
        };
      };
    });
  });
