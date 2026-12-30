/**
 * The bill reader's own thread. One worker ("boss") finds the writing and understands the bill; it starts one or two
 * helpers that only read pieces, because a browser gives the models one processor core each.
 */
import * as ort from 'onnxruntime-web/wasm';
// The package does not offer this file by name; the relative path is the same file.
import runtime from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';
import findUrl from './model/find.onnx?url';
import readUrl from './model/read.onnx?url';
import { LINE, type Pixels } from './pixels';
import { readBill, type About, type BillDraft } from './readBill';
import { seePage, type Models, type Page } from './see';
import type { Known } from './names';

export type Ask =
  | { do: 'bill'; photos: Blob[]; about: About; known: Known }
  | { do: 'piece'; id: number; input: Float32Array; n: number; width: number };
export type Tell =
  | { got: number; of: number }
  | { page: number; of: number }
  | { bill: BillDraft | null; ms: number }
  | { id: number; p: Float32Array; steps: number }
  | { failed: string; stack?: string; id?: number };

const self_ = self as unknown as {
  postMessage(m: Tell, move?: Transferable[]): void;
  onmessage: ((e: MessageEvent<Ask>) => void) | null;
};

/** What is downloaded once: the three files together, for the progress shown. */
let got = 0;
let of = 0;
let told = 0;
async function load(url: string, tell: boolean): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html'))
    throw new Error('download');
  const size = Number(res.headers.get('content-length')) || 0;
  of += size;
  if (!res.body || !tell) return new Uint8Array(await res.arrayBuffer());
  const parts: Uint8Array[] = [];
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (got - told > 250_000) {
      told = got;
      self_.postMessage({ got, of: Math.max(of, got) });
    }
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

const options: ort.InferenceSession.SessionOptions = {
  executionProviders: ['wasm'],
  graphOptimizationLevel: 'all',
};
let engine: Promise<void> | null = null;
const start = (tell: boolean) =>
  (engine ??= load(runtime, tell).then((bytes) => {
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = 'error';
    ort.env.wasm.wasmBinary = bytes.buffer as ArrayBuffer;
  }));
const session = async (url: string, tell: boolean) => {
  const bytes = load(url, tell);
  await start(tell);
  return ort.InferenceSession.create(await bytes, options);
};
let reading: Promise<ort.InferenceSession> | null = null;
let finding: Promise<ort.InferenceSession> | null = null;
const first = async (s: ort.InferenceSession, x: Float32Array, dims: number[]) =>
  (await s.run({ [s.inputNames[0]!]: new ort.Tensor('float32', x, dims) }))[s.outputNames[0]!]!;

async function readPieces(input: Float32Array, n: number, width: number) {
  const out = await first(await (reading ??= session(readUrl, true)), input, [n, 3, LINE, width]);
  return { p: out.data as Float32Array, steps: out.dims[1]! };
}

type Helper = {
  ask(input: Float32Array, n: number, width: number): Promise<{ p: Float32Array; steps: number }>;
};
/** Helpers read alongside. One that cannot start or fails is left out: the boss reads those pieces itself. */
function helpers(): Helper[] {
  const cores = navigator.hardwareConcurrency || 2;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  const many = typeof Worker === 'undefined' || cores < 4 || memory < 3 ? 0 : cores >= 6 ? 2 : 1;
  return Array.from({ length: many }, () => {
    let w: Worker | null = null;
    try {
      w = new Worker(self.location.href, { type: 'module' });
    } catch {
      w = null;
    }
    const waits = new Map<
      number,
      { yes(r: { p: Float32Array; steps: number }): void; no(): void }
    >();
    let id = 0;
    const drop = () => {
      w?.terminate();
      w = null;
      for (const x of waits.values()) x.no();
      waits.clear();
    };
    if (w) {
      w.onerror = drop;
      w.onmessage = (e: MessageEvent<Tell>) => {
        const m = e.data;
        if ('failed' in m) return drop();
        if (!('p' in m)) return;
        waits.get(m.id)?.yes(m);
        waits.delete(m.id);
      };
    }
    const helper: Helper = {
      async ask(input, n, width) {
        if (!w) return readPieces(input, n, width);
        const mine = ++id;

        try {
          return await new Promise((yes, no) => {
            waits.set(mine, { yes, no: () => no(new Error('helper')) });
            w!.postMessage({ do: 'piece', id: mine, input, n, width } satisfies Ask);
          });
        } catch {
          return readPieces(input, n, width);
        }
      },
    };
    return helper;
  });
}

async function pixelsOf(photo: Blob): Promise<Pixels> {
  const bmp = await createImageBitmap(photo);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas');
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { w: width, h: height, data };
}

let team: Helper[] | null = null;
async function bill(ask: Extract<Ask, { do: 'bill' }>): Promise<BillDraft | null> {
  const finder = await (finding ??= session(findUrl, true));
  await (reading ??= session(readUrl, true));
  team ??= helpers();
  let next = 0;
  const models: Models = {
    async find(x, w, h) {
      return (await first(finder, x, [1, 3, h, w])).data as Float32Array;
    },
    read: (x, n, width) => {
      const at = next++ % (team!.length + 1);
      return at ? team![at - 1]!.ask(x, n, width) : readPieces(x, n, width);
    },
  };
  const pages: Page[] = [];
  for (const [i, photo] of ask.photos.entries()) {
    self_.postMessage({ page: i + 1, of: ask.photos.length });
    pages.push(await seePage(models, await pixelsOf(photo)));
  }
  return readBill(pages, ask.about, ask.known);
}

self_.onmessage = (e) => {
  const ask = e.data;
  const failed = (id?: number) => (err: unknown) =>
    self_.postMessage({
      failed: err instanceof Error ? err.message : String(err),
      stack: `${(err as Error | undefined)?.name}\n${(err as Error | undefined)?.stack}`,
      ...(id === undefined ? {} : { id }),
    });
  if (ask.do === 'piece')
    readPieces(ask.input, ask.n, ask.width).then(
      (r) => self_.postMessage({ id: ask.id, ...r }),
      failed(ask.id),
    );
  else if (ask.do === 'bill') {
    const t = performance.now();
    bill(ask).then((b) => self_.postMessage({ bill: b, ms: performance.now() - t }), failed());
  }
};
