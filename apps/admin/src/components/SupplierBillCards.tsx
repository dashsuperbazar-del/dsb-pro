import { sizedUnit } from '../lib/packs';
import { useState } from 'preact/hooks';
import {
  listSupplierBillLines,
  readBillCodes,
  type SupplierBill,
  type SupplierBillLine,
  type SupplierPayment,
} from '@dsb-pro/adapters';
import { appRoute } from '../lib/paths';
import { dayText } from '../lib/dayText';
import { rupees } from '../lib/money';
import { useLoad } from '../lib/useLoad';

const PAGE = 10;
const LINES = 8;
const qtyText = (q: string) => (q.includes('.') ? q.replace(/\.?0+$/, '') : q);

/** Bills still owed first, oldest first (the order they are paid in); then the paid ones, newest first. */
export function billOrder(bills: SupplierBill[]): SupplierBill[] {
  const day = (a: SupplierBill, b: SupplierBill) => a.business_date.localeCompare(b.business_date);
  return [
    ...bills.filter((b) => b.outstanding_paise > 0).sort(day),
    ...bills.filter((b) => b.outstanding_paise <= 0).sort((a, b) => day(b, a)),
  ];
}

/** Old-DSB purchase ledger: every bill with its items, what is left on it and what was paid against it. Reads only. */
export function SupplierBillCards({
  shopId,
  bills,
  payments,
}: {
  shopId: string;
  bills: SupplierBill[];
  payments: SupplierPayment[];
}) {
  const [count, setCount] = useState(PAGE);
  const [lines, setLines] = useState<Map<string, SupplierBillLine[]>>(new Map());
  const [codes, setCodes] = useState<Map<string, string>>(new Map());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const ordered = billOrder(bills);
  const shown = ordered.slice(0, count);
  const ids = shown.map((b) => b.purchase_bill_id);
  const noLines = useLoad(
    async (live) => {
      const missing = ids.filter((id) => !lines.has(id));
      if (!missing.length) return;
      const nameless = shown
        .filter((b) => !b.bill_no && missing.includes(b.purchase_bill_id))
        .map((b) => b.purchase_bill_id);
      const [read, named] = await Promise.all([
        Promise.all(
          Array.from({ length: Math.ceil(missing.length / 50) }, (_, i) =>
            listSupplierBillLines(shopId, missing.slice(i * 50, i * 50 + 50)),
          ),
        ),
        readBillCodes(nameless, ['purchase_bills']),
      ]);
      if (!live()) return;
      setLines((now) => new Map([...now, ...read.flatMap((m) => [...m])]));
      setCodes((now) => new Map([...now, ...named]));
    },
    [shopId, ids.join(',')],
  );

  if (!bills.length) return <p class="muted">No bills yet.</p>;
  return (
    <>
      {noLines && <p class="muted">{noLines}</p>}
      {shown.map((b) => {
        const id = b.purchase_bill_id;
        const due = b.outstanding_paise;
        const status =
          due <= 0 ? 'paid' : b.allocated_paise + b.returned_paise > 0 ? 'partial' : 'credit';
        const all = lines.get(id);
        const list = open.has(id) ? all : all?.slice(0, LINES);
        const paid = payments.flatMap((p) =>
          p.status === 'POSTED'
            ? (p.bills ?? [])
                .filter((x) => x.purchase_bill_id === id)
                .map((x) => ({ p, amount: x.amount_paise }))
            : [],
        );
        const name = b.bill_no ?? codes.get(id) ?? 'No bill number';
        return (
          <article
            key={id}
            class="led-bill"
            data-testid="supplier-bill"
            aria-label={`Bill ${name}`}
          >
            <a class="led-bill-head" href={`${appRoute.purchases}?bill=${id}`}>
              <span class="led-bill-main">
                <strong>{name}</strong>{' '}
                <span class={`kit-badge ${status}`}>
                  {status === 'paid' ? 'Paid' : status === 'partial' ? 'Partial' : 'Credit'}
                </span>
                <small>{dayText(b.business_date)}</small>
              </span>
              <span class="led-bill-side num">
                <strong>{rupees(b.total_paise)}</strong>
                <small class={due > 0 ? 'money-negative' : 'ledger-in'} data-testid="bill-balance">
                  Bal: {rupees(due)}
                </small>
              </span>
            </a>
            <div class="led-bill-block">
              <h4>Items</h4>
              {!all && <p class="muted">{noLines ? '—' : 'Loading items…'}</p>}
              {all?.length === 0 && <p class="muted">No items entered on this bill.</p>}
              <ul>
                {list?.map((l) => (
                  <li key={l.line_no}>
                    <span>
                      {l.item_name_snapshot}{' '}
                      <span class="muted">
                        ({qtyText(l.qty)}{' '}
                        {sizedUnit(l.unit_name_snapshot, l.unit_level, l.conv1_snapshot)})
                      </span>
                    </span>
                    <span class="num">{rupees(l.line_total_paise)}</span>
                  </li>
                ))}
              </ul>
              {all && list && all.length > list.length && (
                <button
                  type="button"
                  class="link"
                  onClick={() => setOpen((now) => new Set([...now, id]))}
                >
                  Show all {all.length} items
                </button>
              )}
            </div>
            {(paid.length > 0 || b.returned_paise > 0) && (
              <div class="led-bill-block">
                <h4>Payments</h4>
                <ul>
                  {paid.map(({ p, amount }, i) => (
                    <li key={`${p.id}:${i}`}>
                      <span>
                        <span class="ledger-in num">{rupees(amount)}</span>{' '}
                        <span class="muted">{p.mode.toUpperCase()}</span>
                      </span>
                      <span class="muted">{dayText(p.business_date)}</span>
                    </li>
                  ))}
                  {b.returned_paise > 0 && (
                    <li>
                      <span>Goods returned</span>
                      <span class="num">{rupees(b.returned_paise)}</span>
                    </li>
                  )}
                </ul>
              </div>
            )}
          </article>
        );
      })}
      {ordered.length > shown.length && (
        <button type="button" class="kit-btn wide" onClick={() => setCount((n) => n + PAGE)}>
          Show {Math.min(PAGE, ordered.length - shown.length)} more of {ordered.length} bills
        </button>
      )}
    </>
  );
}
