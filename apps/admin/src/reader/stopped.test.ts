// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';

test('0115: what stops the reading keeps its place in the program', async () => {
  const at = '    at read (https://x/reader/worker-AbCdEf12.js:1:999)';
  const told: ((w: { onmessage: (e: unknown) => void; onerror: (e: unknown) => void }) => void)[] =
    [
      (w) => w.onmessage({ data: { failed: 'out of memory', stack: at } }),
      (w) => w.onmessage({ data: { failed: 'canvas' } }),
      (w) => w.onerror({ message: '' }),
    ];
  vi.stubGlobal(
    'Worker',
    class {
      onmessage = () => undefined;
      onerror = () => undefined;
      terminate() {}
      postMessage() {
        const tell = told.shift()!;
        setTimeout(() => tell(this as never));
      }
    },
  );
  const { readOnPhone } = await import('./index');
  const read = () => readOnPhone([], {} as never, {} as never).catch((e: Error) => e);
  expect(await read()).toMatchObject({ message: 'out of memory', stack: at });
  expect(await read()).toMatchObject({ message: 'canvas' });
  expect(await read()).toMatchObject({ message: 'stopped' });
});
