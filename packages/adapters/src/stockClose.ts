import { rpcOutcome, type WriteOutcome } from './outcomes';

// MIG 0102 stockclose: a shelf count closes the period before sales billing goes live (docs/STOCK_CLOSE_PLAN.md).
export type StockCloseLine = {
  item_id: string;
  /** System stock (smallest unit) the count screen showed; the server refuses the close if it moved. */
  expected_base: number;
  counted_base: number;
  damaged_base: number;
  amount_paise: number;
  estimated: boolean;
};
export type StockCloseResult = { stockCountId: string; saleInvoiceId: string | null };

function ack(data: unknown): StockCloseResult | null {
  const d = data as { stockCountId?: unknown; saleInvoiceId?: unknown } | null;
  if (!d || typeof d.stockCountId !== 'string') return null;
  return {
    stockCountId: d.stockCountId,
    saleInvoiceId: typeof d.saleInvoiceId === 'string' ? d.saleInvoiceId : null,
  };
}

/** Idempotent on clientId: a retry with the same id returns the first close, never a second one. */
export function postStockCloseOutcome(input: {
  shopId: string;
  lines: StockCloseLine[];
  notes: string;
  clientId: string;
}): Promise<WriteOutcome<StockCloseResult>> {
  return rpcOutcome(
    'post_stock_close',
    {
      p_shop_id: input.shopId,
      p_lines: input.lines,
      p_notes: input.notes,
      p_client_id: input.clientId,
    },
    ack,
  );
}
