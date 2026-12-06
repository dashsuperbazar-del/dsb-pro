import { isUuid, rpcOutcome, type WriteOutcome } from './outcomes';

// quickbill (mig 0094): a supplier bill recorded by its total now, items later. It posts to the supplier ledger at
// once (and pays at once when cash/UPI); stock does not move. The server replays an exact same-id request with its
// stored answer, so resending after an unknown outcome with the SAME clientId is safe.
export type QuickPurchaseRequest = {
  shopId: string;
  clientId: string;
  partyId: string;
  billNo?: string | null;
  businessDate?: string | null;
  paymentType: 'credit' | 'cash' | 'upi';
  notes?: string | null;
  totalPaise: number;
  images?: string[];
};
export type QuickPurchaseResult = {
  billId: string;
  paymentId: string | null;
  totalPaise: number;
  businessDate: string;
};
/** The charge label the server gives a quick bill's total (no item lines yet). */
export const QUICK_BILL_CHARGE = 'Items pending (quick bill)';

export async function postQuickPurchaseOutcome(
  input: QuickPurchaseRequest,
): Promise<WriteOutcome<QuickPurchaseResult>> {
  if (!input.partyId)
    return { kind: 'rejected', code: 'INVALID_INPUT', message: 'Choose the supplier first.' };
  if (!Number.isSafeInteger(input.totalPaise) || input.totalPaise <= 0)
    return { kind: 'rejected', code: 'INVALID_INPUT', message: 'Enter the bill total.' };
  const bill = {
    party_id: input.partyId,
    bill_no: input.billNo?.trim() || null,
    business_date: input.businessDate || null,
    payment_type: input.paymentType,
    notes: input.notes?.trim() || null,
    total_paise: input.totalPaise,
    images: input.images ?? [],
  };
  const paid = input.paymentType !== 'credit';
  return rpcOutcome(
    'post_quick_purchase',
    { p_shop_id: input.shopId, p_client_id: input.clientId, p_bill: bill },
    (data: unknown): QuickPurchaseResult | null => {
      const r = data as Record<string, unknown> | null;
      if (!r || typeof r !== 'object' || !isUuid(r.billId)) return null;
      if (r.totalPaise !== String(input.totalPaise)) return null;
      if (paid ? !isUuid(r.paymentId) : r.paymentId !== null) return null;
      if (typeof r.businessDate !== 'string') return null;
      return {
        billId: r.billId,
        paymentId: (r.paymentId as string | null) ?? null,
        totalPaise: input.totalPaise,
        businessDate: r.businessDate,
      };
    },
  );
}
