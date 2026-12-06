import { beforeEach, describe, expect, it, vi } from 'vitest';
import { postQuickPurchaseOutcome } from './quickPurchase';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./client', () => ({ getSupabaseClient: () => ({ rpc }) }));
const SHOP = '11111111-1111-4111-8111-111111111111';
const REQ = '22222222-2222-4222-8222-222222222222';
const SUP = '33333333-3333-4333-8333-333333333333';
const BILL = '55555555-5555-4555-8555-555555555555';
const PAY = '66666666-6666-4666-8666-666666666666';
const req = (over: object = {}) => ({
  shopId: SHOP,
  clientId: REQ,
  partyId: SUP,
  paymentType: 'credit' as const,
  totalPaise: 480000,
  ...over,
});
const answer = (over: object = {}) => ({
  billId: BILL,
  paymentId: null,
  totalPaise: '480000',
  roundOffPaise: '0',
  businessDate: '2026-12-06',
  ...over,
});
beforeEach(() => rpc.mockReset());

describe('post_quick_purchase', () => {
  it('sends the total-only bill and commits on a matching answer', async () => {
    rpc.mockResolvedValue({ data: answer(), error: null });
    await expect(postQuickPurchaseOutcome(req({ billNo: ' Q-1 ' }))).resolves.toEqual({
      kind: 'committed',
      value: { billId: BILL, paymentId: null, totalPaise: 480000, businessDate: '2026-12-06' },
    });
    expect(rpc).toHaveBeenCalledWith('post_quick_purchase', {
      p_shop_id: SHOP,
      p_client_id: REQ,
      p_bill: {
        party_id: SUP,
        bill_no: 'Q-1',
        business_date: null,
        payment_type: 'credit',
        notes: null,
        total_paise: 480000,
        images: [],
      },
    });
  });
  it('a cash answer without its payment, or another total, is unknown', async () => {
    rpc.mockResolvedValueOnce({ data: answer(), error: null });
    await expect(postQuickPurchaseOutcome(req({ paymentType: 'cash' }))).resolves.toMatchObject({
      kind: 'unknown',
    });
    rpc.mockResolvedValueOnce({ data: answer({ totalPaise: '1' }), error: null });
    await expect(postQuickPurchaseOutcome(req())).resolves.toMatchObject({ kind: 'unknown' });
    rpc.mockResolvedValueOnce({ data: answer({ paymentId: PAY }), error: null });
    await expect(postQuickPurchaseOutcome(req({ paymentType: 'upi' }))).resolves.toMatchObject({
      kind: 'committed',
    });
  });
  it('no supplier or no total is refused before sending', async () => {
    await expect(postQuickPurchaseOutcome(req({ partyId: '' }))).resolves.toMatchObject({
      kind: 'rejected',
    });
    await expect(postQuickPurchaseOutcome(req({ totalPaise: 0 }))).resolves.toMatchObject({
      kind: 'rejected',
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});
