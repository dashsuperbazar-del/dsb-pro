# Stock close (before billing goes live) — owner, 19 Dec 2026

Owner: sales are not billed in DSB Pro until every item is listed. Stock must be rebalanced by shelf count,
with sales and profit kept, out of GST (old DSB / CA files GST). Source: shelf count only.

## Decisions

- One catch-up close now (counts can't be back-dated, so past months are not split), then one close at each
  month end until billing goes live; the last close is the day before billing starts.
- Dated the shop's business day only (no back-dating: FIFO and repack snapshots stay ordered).
- Per item: sold = system stock − counted − damaged. Amount = sold × retail price, marked estimated, editable.
  Damaged → ADJUSTMENT (no money). Counted above stock (sold 0) → positive ADJUSTMENT ("missing purchase?").
- One summary sale per close: `sale_invoices.summary_kind='stock_close'`, no customer, no payments.

## Silent data-corruption risks (and guards)

1. Stock changes between showing and posting (a purchase/sale mid-count) → per-line expected stock; server
   locks stock rows and refuses on any difference (recount). Same rule as post_stock_count.
2. Double post on retry → idempotent client_id on the `stock_counts` row (kind=close, unique client_id), returns the first result.
3. Summary counted as cash/takings → no payments rows; day book, shop-day reconciliation and GST summary
   exclude summary_kind; walk-in "must be fully paid" stays true for real sales.
4. Returns against a summary sale (refund cash that never came) → trigger refuses sale returns on it.
5. Line total rounding → price = ceil(amount/qty), line discount = gross − amount: line total = amount exactly,
   check_invariants subtotal rule holds.
6. Revenue overstated if losses are not marked damaged → UI: optional cash-book total cross-check (gap %).
7. Later purchase edits for a closed period shift FIFO cost (accepted; noted in STATE).

## Build

MIG 0102 `stockclose`: summary_kind column; stock_counts kind/sale link + stock_count_lines sold/damaged/amount (existing RLS/export); own CLOSE- number series; GSTR-1 lines also filtered; post_stock_close(); report
filters; return trigger. Admin "Stock close" screen (owner/manager). Out of scope: splitting past months.
