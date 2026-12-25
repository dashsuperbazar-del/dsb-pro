import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('./client', () => ({ getSupabaseClient: () => ({ rpc }) }));

import { pushSyncedSale } from './sync';

const input = {
  deviceId: 'device',
  shopId: 'shop',
  businessDate: '2026-09-20',
  discountPaise: 0,
  extraChargesPaise: 0,
  clientId: 'client',
  intentFingerprint: 'intent-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  lines: [
    {
      itemId: 'item',
      unitLevel: 1 as const,
      qty: '0.145',
      priceKind: 'retail' as const,
      discountPaise: 0,
      expectedUnitPricePaise: 100,
    },
  ],
  payments: [{ amountPaise: 15, mode: 'cash' as const }],
};
const acknowledgement = {
  saleId: 'sale',
  docNo: 'INV-1',
  clientId: 'client',
  intentFingerprint: input.intentFingerprint,
  subtotalPaise: 15,
  discountPaise: 0,
  extraChargesPaise: 0,
  totalPaise: 15,
  stock: [],
  lines: [
    {
      itemId: 'item',
      unitLevel: 1,
      qty: '0.145',
      priceKind: 'retail',
      unitPricePaise: 100,
      discountPaise: 0,
      lineTotalPaise: 15,
    },
  ],
  payments: [{ amountPaise: 15, mode: 'cash', reference: null }],
};

describe('synced-sale authoritative acknowledgement', () => {
  beforeEach(() => rpc.mockReset());

  it('sends canonical quantity and the intent checksum in every server line', async () => {
    rpc.mockResolvedValue({ data: acknowledgement, error: null });
    await expect(pushSyncedSale(input)).resolves.toEqual(acknowledgement);
    expect(rpc).toHaveBeenCalledWith(
      'phase5_sync_post_sale',
      expect.objectContaining({
        p_lines: [
          expect.objectContaining({ qty: '0.145', intent_fingerprint: input.intentFingerprint }),
        ],
      }),
    );
  });

  it('sends the carton size of a line as a number, and none for the own size (0109)', async () => {
    rpc.mockResolvedValue({
      data: { ...acknowledgement, lines: [{ ...acknowledgement.lines[0], pack: 144 }] },
      error: null,
    });
    await pushSyncedSale({ ...input, lines: [{ ...input.lines[0]!, pack: 144 }] });
    await pushSyncedSale(input).catch(() => undefined);
    const lines = rpc.mock.calls.map((c) => (c[1] as { p_lines: object[] }).p_lines[0]!);
    expect(lines[0]).toMatchObject({ pack: 144 });
    expect(lines[1]).not.toHaveProperty('pack');
  });

  it('sends a free-text line with its name and GST and no item; accepts the item-less answer (0070)', async () => {
    const ft = {
      itemId: '',
      unitLevel: 1 as const,
      qty: '1',
      priceKind: 'retail' as const,
      discountPaise: 0,
      manualUnitPricePaise: 1000,
      freeText: { name: 'Gift wrap', taxRateBp: 500 },
    };
    const ack = { ...acknowledgement, lines: [{ ...acknowledgement.lines[0], itemId: null }] };
    rpc.mockResolvedValue({ data: ack, error: null });
    await expect(
      pushSyncedSale({
        ...input,
        lines: [ft],
        saleV2: { invoiceType: 'gst_included', creditOverride: false, expectedTotalPaise: 1000 },
      }),
    ).resolves.toEqual(ack);
    const sent = rpc.mock.calls[0]![1].p_lines[0];
    expect(rpc.mock.calls[0]![0]).toBe('sp_sync_post_sale');
    expect(sent).toMatchObject({
      free_text_name: 'Gift wrap',
      free_text_tax_rate_bp: 500,
      manual_unit_price_paise: 1000,
    });
    expect(sent).not.toHaveProperty('item_id');
  });

  it('says when the bill was made, for one that waited on the phone past a shelf count (0110)', async () => {
    rpc.mockResolvedValue({ data: acknowledgement, error: null });
    const saleV2 = {
      invoiceType: 'gst_included' as const,
      creditOverride: false,
      expectedTotalPaise: 15,
    };
    await pushSyncedSale({ ...input, saleV2, madeAt: 1766650000123.4 });
    expect(rpc).toHaveBeenLastCalledWith(
      'sp_sync_post_sale_at',
      expect.objectContaining({ p_made_at: 1766650000123, p_expected_total_paise: 15 }),
    );
    await pushSyncedSale({ ...input, saleV2, madeAt: 0 });
    expect(rpc.mock.calls[1]![0]).toBe('sp_sync_post_sale');
  });

  it('refuses a shallow or malformed acknowledgement before local reconciliation', async () => {
    rpc.mockResolvedValue({
      data: { ...acknowledgement, lines: [{ itemId: 'item', lineTotalPaise: 15 }] },
      error: null,
    });
    await expect(pushSyncedSale(input)).rejects.toThrow(/invalid synced-sale result/);
  });
});
