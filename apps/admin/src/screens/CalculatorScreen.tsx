import '../quickBill.css';
// Calculator (owner decisions 4 Dec 2026): keypad, tape (Add/Sub/Undo), history, memory, GST 5/12/18/28 ±,
// and "To bill" (owner/manager: sends the result to Quick Bill as a typed amount line). Exact arithmetic
// (BigInt rationals, packages/core/quick): a float error can never reach a bill. History, tape and memory stay
// on this device only.
import {
  createPressGuard,
  formatRational,
  initialCalc,
  parseRational,
  pressCalc,
  rat,
  tapePush,
  tapeTotal,
  tapeUndo,
  toPaise,
  toRupeeString,
  type CalcKey,
  type CalcState,
  type Rational,
  type TapeEntry,
} from '@dsb-pro/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { route } from 'preact-router';
import { haptic } from '../lib/haptics';
import { FullScreenPage } from '../components/FullScreenPage';
import { listLastPurchaseCosts } from '@dsb-pro/adapters';
import { withPurchaseCosts } from '../lib/priceDesk';
import { itemsToCsv, type ExportItem, type ExportPrice } from '../lib/itemExport';
import {
  getOfflineItems,
  getOfflinePrices,
  getOfflineRuntimeIdentity,
  waitForOfflineRuntime,
} from '../lib/offlineSync';
import { appRoute } from '../lib/paths';
import { QB_INCOMING_KEY } from '../lib/quickSale';

const STORE = 'dsb-pro:calc:v1';
type Saved = {
  memory: string;
  history: Array<{ expr: string; value: string }>;
  tape: Array<{ sign: 1 | -1; value: string }>;
  gstBp: number;
};
const ser = (r: Rational) => `${r.n}/${r.d}`;
const de = (t: string): Rational => {
  const [n = '0', d = '1'] = t.split('/');
  return rat(BigInt(n), BigInt(d));
};
function load(): { calc: CalcState; tape: TapeEntry[]; gstBp: number } {
  const calc = initialCalc();
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return { calc, tape: [], gstBp: 1800 };
    const s = JSON.parse(raw) as Saved;
    return {
      calc: {
        ...calc,
        memory: de(s.memory),
        history: s.history.map((h) => ({ expr: h.expr, value: de(h.value) })),
      },
      tape: s.tape.map((t) => ({ sign: t.sign, value: de(t.value) })),
      gstBp: [500, 1200, 1800, 2800].includes(s.gstBp) ? s.gstBp : 1800,
    };
  } catch {
    return { calc, tape: [], gstBp: 1800 };
  }
}
function save(calc: CalcState, tape: TapeEntry[], gstBp: number) {
  try {
    const s: Saved = {
      memory: ser(calc.memory),
      history: calc.history.map((h) => ({ expr: h.expr, value: ser(h.value) })),
      tape: tape.map((t) => ({ sign: t.sign, value: ser(t.value) })),
      gstBp,
    };
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    // storage blocked: the calculator still works, it just forgets on reload
  }
}
const tick = haptic.tap;

const KEYS: Array<{ k: string; key: CalcKey; cls?: string; label?: string }> = [
  { k: 'C', key: { k: 'clear' }, cls: 'op', label: 'Clear' },
  { k: '%', key: { k: 'percent' }, cls: 'op', label: 'Percent' },
  { k: '⌫', key: { k: 'back' }, cls: 'op', label: 'Backspace' },
  { k: '÷', key: { k: 'op', op: '÷' }, cls: 'op', label: 'Divide' },
  { k: '7', key: { k: 'digit', d: '7' } },
  { k: '8', key: { k: 'digit', d: '8' } },
  { k: '9', key: { k: 'digit', d: '9' } },
  { k: '×', key: { k: 'op', op: '×' }, cls: 'op', label: 'Multiply' },
  { k: '4', key: { k: 'digit', d: '4' } },
  { k: '5', key: { k: 'digit', d: '5' } },
  { k: '6', key: { k: 'digit', d: '6' } },
  { k: '−', key: { k: 'op', op: '-' }, cls: 'op', label: 'Minus' },
  { k: '1', key: { k: 'digit', d: '1' } },
  { k: '2', key: { k: 'digit', d: '2' } },
  { k: '3', key: { k: 'digit', d: '3' } },
  { k: '+', key: { k: 'op', op: '+' }, cls: 'op', label: 'Plus' },
  { k: '00', key: { k: 'digit', d: '00' } },
  { k: '0', key: { k: 'digit', d: '0' } },
  { k: '.', key: { k: 'dot' }, label: 'Point' },
  { k: '=', key: { k: 'equals' }, cls: 'eq', label: 'Equals' },
];

export function CalculatorScreen() {
  const first = useRef(load());
  const [calc, setCalc] = useState<CalcState>(first.current.calc);
  const [tape, setTape] = useState<TapeEntry[]>(first.current.tape);
  // U1 (owner, 5 Dec): the keypad fills the bottom of the screen; drag the bar above it to resize.
  // null = fit exactly the space between the chips and the bottom bar (default); a number = owner's dragged size.
  const [padVh, setPadVh] = useState<number | null>(() => {
    try {
      const v = Number(localStorage.getItem('dsb-calc-pad-vh'));
      return v >= 30 && v <= 75 ? v : null;
    } catch {
      return null;
    }
  });
  const padRef = useRef<HTMLDivElement>(null);
  const [fitPx, setFitPx] = useState<number | null>(null);
  useEffect(() => {
    if (padVh !== null) return;
    const fit = () => {
      const el = padRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const nav = document.querySelector('.bottom-nav')?.getBoundingClientRect().height ?? 0;
      setFitPx(Math.max(240, Math.floor(window.innerHeight - top - nav - 8)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [padVh]);
  function resetPad() {
    try {
      localStorage.removeItem('dsb-calc-pad-vh');
    } catch {
      // ignore
    }
    setPadVh(null);
  }
  function dragPad(ev: PointerEvent) {
    const el = ev.currentTarget as HTMLElement;
    el.setPointerCapture(ev.pointerId);
    const move = (e: PointerEvent) => {
      const vh = Math.round(((window.innerHeight - e.clientY) / window.innerHeight) * 100);
      setPadVh(Math.min(75, Math.max(30, vh)));
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      setPadVh((v) => {
        try {
          if (v !== null) localStorage.setItem('dsb-calc-pad-vh', String(v));
        } catch {
          // ignore
        }
        return v;
      });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }
  const [gstBp, setGstBp] = useState(first.current.gstBp);
  const [panel, setPanel] = useState<'none' | 'history' | 'tape' | 'items'>('none');
  const [list, setList] = useState<{ items: ExportItem[]; prices: ExportPrice[] } | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'retail' | 'wholesale'>('retail');
  const [withCost, setWithCost] = useState(false);
  const [role, setRole] = useState('');
  const [msg, setMsg] = useState('');
  const guard = useRef(createPressGuard(40));
  useEffect(() => {
    void waitForOfflineRuntime().then(() => setRole(getOfflineRuntimeIdentity()?.role ?? ''));
  }, []);
  useEffect(() => save(calc, tape, gstBp), [calc, tape, gstBp]);

  const press = (id: string, key: CalcKey, at: number) => {
    if (!guard.current(id, at)) return;
    tick();
    setCalc((s) => pressCalc(s, key));
  };
  const keyProps = (id: string, key: CalcKey) => ({
    onPointerDown: (e: PointerEvent) => {
      e.preventDefault();
      press(id, key, e.timeStamp);
    },
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) press(id, key, e.timeStamp + 1e6);
    },
  });

  const shown = (() => {
    if (calc.error) return calc.error;
    if (calc.recalled) return formatRational(calc.recalled);
    if (calc.entry) return calc.entry;
    if (calc.result && !calc.terms.length) return formatRational(calc.result);
    return '0';
  })();
  const current = (): Rational => {
    try {
      if (calc.recalled) return calc.recalled;
      if (calc.entry && calc.entry !== '.') return parseRational(calc.entry);
      return calc.result ?? rat(0n);
    } catch {
      return rat(0n);
    }
  };
  const exprLine = calc.terms.length
    ? calc.terms
        .map((t) => (typeof t === 'string' ? (t === '-' ? '−' : t) : formatRational(t)))
        .join(' ')
    : '';
  const canBill = role === 'owner' || role === 'manager';

  async function openItems() {
    setPanel('items');
    if (list) return;
    try {
      // This device's saved item list (no network fan-out; works offline).
      const items = (await getOfflineItems()) as ExportItem[];
      const prices = (await Promise.all(items.map((i) => getOfflinePrices(i.id))))
        .flat()
        .filter((p) => role === 'owner' || p.kind !== 'cost_last') as ExportPrice[];
      setList({ items, prices });
    } catch {
      setMsg('Could not read the saved item list on this device.');
    }
  }
  async function exportCsv() {
    if (!list) return;
    const includeCost = role === 'owner' && withCost;
    let prices = list.prices;
    if (includeCost) {
      // Last cost = the last posted purchase (purchases never update the cost_last price row).
      const shopId = getOfflineRuntimeIdentity()?.shopId;
      try {
        if (!shopId) throw new Error('no shop');
        prices = withPurchaseCosts(prices, await listLastPurchaseCosts(shopId));
      } catch {
        setMsg(
          'Cost needs the internet (it is read from your purchase bills). Connect, or untick Include cost.',
        );
        return;
      }
    }
    const csv = itemsToCsv(list.items, prices, { includeCost });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `dsb-items-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  const priceOf = (id: string) =>
    list?.prices.find((p) => p.item_id === id && p.kind === kind && p.unit_level === 1)
      ?.price_paise;

  function toBill(value: Rational) {
    const shopId = getOfflineRuntimeIdentity()?.shopId;
    if (!canBill || !shopId) return;
    let paise: number;
    try {
      paise = toPaise(value);
    } catch {
      setMsg('That amount is too large.');
      return;
    }
    if (!(paise > 0)) {
      setMsg('Only an amount above zero can go to a bill.');
      return;
    }
    try {
      localStorage.setItem(
        QB_INCOMING_KEY,
        JSON.stringify({ pricePaise: paise, at: Date.now(), shopId }),
      );
    } catch {
      setMsg('This device blocked saving the amount.');
      return;
    }
    route(appRoute.quickBill);
  }

  return (
    <FullScreenPage
      title="Calculator"
      fallback={appRoute.home}
      class="calculator"
      actions={
        <>
          <button
            type="button"
            class={panel === 'history' ? 'chip on' : 'chip'}
            onClick={() => setPanel(panel === 'history' ? 'none' : 'history')}
          >
            History
          </button>
          <button
            type="button"
            class={panel === 'tape' ? 'chip on' : 'chip'}
            onClick={() => setPanel(panel === 'tape' ? 'none' : 'tape')}
          >
            Tape
          </button>
          <button
            type="button"
            class={panel === 'items' ? 'chip on' : 'chip'}
            onClick={() => (panel === 'items' ? setPanel('none') : void openItems())}
          >
            Items
          </button>
        </>
      }
    >
      <div class="calc-expr" aria-label="Expression">
        {exprLine}
      </div>
      <div class="qb-display calc-display" aria-label="Display" aria-live="polite">
        {shown}
      </div>
      {msg && (
        <p role="status" class="muted">
          {msg}
        </p>
      )}
      <div class="calc-chips">
        {(['mc', 'mr', 'mplus', 'mminus'] as const).map((m) => (
          <button
            key={m}
            type="button"
            class="chip"
            onClick={() => {
              tick();
              setCalc((s) => pressCalc(s, { k: m }));
            }}
          >
            {{ mc: 'MC', mr: 'MR', mplus: 'M+', mminus: 'M−' }[m]}
          </button>
        ))}
        {[500, 1200, 1800, 2800].map((bp) => (
          <button
            key={bp}
            type="button"
            class={gstBp === bp ? 'chip on' : 'chip'}
            aria-pressed={gstBp === bp}
            onClick={() => setGstBp(bp)}
          >
            {bp / 100}%
          </button>
        ))}
        <button
          type="button"
          class="chip"
          onClick={() => setCalc((s) => pressCalc(s, { k: 'gst', rateBp: gstBp, mode: 'add' }))}
        >
          +GST
        </button>
        <button
          type="button"
          class="chip"
          onClick={() => setCalc((s) => pressCalc(s, { k: 'gst', rateBp: gstBp, mode: 'remove' }))}
        >
          −GST
        </button>
        <button
          type="button"
          class="chip"
          onClick={() => setTape((t) => tapePush(t, 1, current()))}
        >
          + Add
        </button>
        <button
          type="button"
          class="chip"
          onClick={() => setTape((t) => tapePush(t, -1, current()))}
        >
          − Sub
        </button>
        {canBill && (
          <button type="button" class="chip on" onClick={() => toBill(current())}>
            To bill
          </button>
        )}
      </div>
      {panel === 'tape' && (
        <section class="card calc-panel" aria-label="Tape">
          <ol>
            {tape.map((t, i) => (
              <li key={i}>
                {t.sign === 1 ? '+' : '−'} {formatRational(t.value)}
              </li>
            ))}
          </ol>
          <p>
            <strong>Tape total {formatRational(tapeTotal(tape))}</strong>
          </p>
          <button type="button" onClick={() => setTape((t) => tapeUndo(t))}>
            Undo
          </button>{' '}
          <button type="button" onClick={() => setTape([])}>
            Clear tape
          </button>{' '}
          {canBill && (
            <button type="button" onClick={() => toBill(tapeTotal(tape))}>
              Tape total to bill
            </button>
          )}
        </section>
      )}
      {panel === 'items' && (
        <section class="card calc-panel" aria-label="Items">
          <input
            type="search"
            placeholder="Search items"
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          />{' '}
          <button
            type="button"
            class={kind === 'retail' ? 'chip on' : 'chip'}
            onClick={() => setKind('retail')}
          >
            Retail
          </button>
          <button
            type="button"
            class={kind === 'wholesale' ? 'chip on' : 'chip'}
            onClick={() => setKind('wholesale')}
          >
            Wholesale
          </button>
          {!list ? (
            <p class="muted">Loading…</p>
          ) : (
            <ul>
              {list.items
                .filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase()))
                .slice(0, 200)
                .map((i) => {
                  const p = priceOf(i.id);
                  return (
                    <li key={i.id}>
                      {canBill ? (
                        <a href={`${appRoute.itemPrice}?id=${encodeURIComponent(i.id)}`}>
                          {i.name}
                        </a>
                      ) : (
                        i.name
                      )}{' '}
                      · {i.unit1} ·{' '}
                      {p == null ? (
                        <em class="muted">no price</em>
                      ) : (
                        <strong>{toRupeeString(p)}</strong>
                      )}
                    </li>
                  );
                })}
            </ul>
          )}
          {role === 'owner' && list && (
            <p>
              <label>
                <input
                  type="checkbox"
                  checked={withCost}
                  onChange={(e) => setWithCost((e.target as HTMLInputElement).checked)}
                />{' '}
                Include cost
              </label>{' '}
              <button type="button" onClick={() => void exportCsv()}>
                Export items (CSV)
              </button>
            </p>
          )}
        </section>
      )}
      {panel === 'history' && (
        <section class="card calc-panel" aria-label="History">
          {calc.history.length ? (
            <ul>
              {calc.history.map((h, i) => (
                <li key={i}>
                  <small>{h.expr}</small> = <strong>{formatRational(h.value)}</strong>{' '}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(formatRational(h.value, 8, 'none'));
                      setMsg('Copied.');
                    }}
                  >
                    Copy
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p class="muted">No calculations yet.</p>
          )}
        </section>
      )}
      <div
        class="calc-pad-handle"
        role="separator"
        aria-label="Drag to resize the keypad (double-tap to fit)"
        onPointerDown={dragPad}
        onDblClick={resetPad}
      />
      <div
        ref={padRef}
        class="qb-keypad calc-keypad"
        style={
          padVh !== null
            ? { height: `${padVh}dvh` }
            : fitPx !== null
              ? { height: `${fitPx}px` }
              : undefined
        }
      >
        {KEYS.map(({ k, key, cls, label }) => (
          <button
            key={k}
            type="button"
            class={cls ? `key ${cls}` : 'key'}
            aria-label={label ?? k}
            {...keyProps(k, key)}
          >
            {k}
          </button>
        ))}
      </div>
    </FullScreenPage>
  );
}
