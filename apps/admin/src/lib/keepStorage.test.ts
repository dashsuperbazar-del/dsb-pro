import { expect, test, vi } from 'vitest';
import { keepStorage } from './keepStorage';

test('asks the browser to keep the storage, and only when it is not kept already', async () => {
  const persist = vi.fn(async () => true);
  expect(await keepStorage({ persisted: async () => true, persist })).toBe(true);
  expect(persist).not.toHaveBeenCalled();
  expect(await keepStorage({ persisted: async () => false, persist })).toBe(true);
  expect(await keepStorage({ persisted: async () => false, persist: async () => false })).toBe(
    false,
  );
});

test('a browser that cannot say, or fails, never stops the app', async () => {
  expect(await keepStorage(undefined)).toBeNull();
  expect(await keepStorage({})).toBeNull();
  expect(await keepStorage({ persist: () => Promise.reject(new Error('no')) })).toBeNull();
});
