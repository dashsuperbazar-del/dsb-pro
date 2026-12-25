import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import {
  readCartonPrices,
  readCartonSizes,
  saveCartonPrices,
  saveCartonSizes,
  soldPack,
} from './cartonPrices';
import { DsbSyncDb } from './db';

it('keeps the prices and the sizes of each shop apart; never read is not the same as none', async () => {
  const db = new DsbSyncDb('carton-prices');
  const price = {
    item_id: 'i',
    shop_id: 's',
    kind: 'retail' as const,
    unit_level: 1 as const,
    pack: 144,
    price_paise: 72000,
  };
  await saveCartonPrices(db, 's', [price]);
  await saveCartonSizes(db, 's', [['i', [{ pack: 144, pieces: 288, newest: true }]]]);
  expect(await readCartonPrices(db, 's')).toEqual([price]);
  expect(await readCartonPrices(db, 'other')).toEqual([]);
  expect(await readCartonSizes(db, 's')).toEqual([
    ['i', [{ pack: 144, pieces: 288, newest: true }]],
  ]);
  expect(await readCartonSizes(db, 'other')).toBeNull();
  db.close();
});
it('a size is only ever that of a big unit with counted small ones in it', () => {
  const parle = { name: 'Parle G', unit2: 'PC', conv1: 120 };
  expect(soldPack(parle, 1, 144)).toBe(144);
  expect(soldPack(parle, 1, 120)).toBeUndefined(); // its own size
  expect(soldPack(parle, 2, undefined)).toBeUndefined();
  for (const [item, level, pack] of [
    [parle, 2, 144],
    [parle, 1, 0],
    [parle, 1, NaN],
    [{ name: 'Salt', unit2: null, conv1: null }, 1, 144],
  ] as const)
    expect(() => soldPack(item, level, pack)).toThrow('no longer available');
});
