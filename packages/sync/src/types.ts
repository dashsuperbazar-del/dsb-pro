export type SyncCursor = Readonly<{
  updatedAt: number;
  id: string;
}>;

export type ServerSyncRow = Readonly<{
  id: string;
  updated_at: number;
  deleted_at: number | null;
}>;

export type MasterSyncRow<T> = ServerSyncRow &
  Readonly<{
    data: T;
  }>;

export type AppendOnlyEventRef = Readonly<{
  id: string;
  clientId: string;
  fingerprint: string;
}>;

export type OutboxKind = 'financial-rpc' | 'master-upsert' | 'master-delete';
export type OutboxState = 'pending' | 'sending' | 'retry';

export type OutboxEntry<T = unknown> = Readonly<{
  sequence: number;
  clientId: string;
  kind: OutboxKind;
  target: string;
  payload: T;
  createdAt: number;
  attempts: number;
  state: OutboxState;
  nextAttemptAt: number;
  lastError: string | null;
}>;

export type MasterMergeOutcome<T> = Readonly<{
  record: MasterSyncRow<T>;
  source: 'local' | 'remote';
  deleted: boolean;
}>;

export type AppendOnlyReconcileResult =
  | Readonly<{ action: 'insert'; event: AppendOnlyEventRef }>
  | Readonly<{ action: 'duplicate'; event: AppendOnlyEventRef }>;

export type OfflineRole = 'owner' | 'manager' | 'cashier' | 'accountant';
export type SyncTableName = 'items' | 'barcodes' | 'prices' | 'customers' | 'stock';

export type SyncedItem = ServerSyncRow & {
  tenant_id: string;
  name: string;
  sku: string | null;
  unit1: string;
  unit2: string | null;
  unit3: string | null;
  conv1: number | null;
  conv2: number | null;
  tax_rate_bp: number;
  min_stock: number;
  image_path: string | null;
  is_active: boolean;
  /** A billing group: its stock is that of the items in it (0110). Missing on rows kept from before. */
  is_group?: boolean;
  group_id?: string | null;
  /** The group it left and is not counted since: which of them the group's bills took is not known. */
  left_group_id?: string | null;
};
export type SyncedBarcode = ServerSyncRow & {
  tenant_id: string;
  item_id: string;
  barcode: string;
  unit_level: 1 | 2 | 3;
};
export type SyncedPrice = ServerSyncRow & {
  tenant_id: string;
  item_id: string;
  shop_id: string | null;
  kind: 'retail' | 'wholesale' | 'mrp' | 'cost_last';
  unit_level: 1 | 2 | 3;
  price_paise: number;
  effective_from: string;
  effective_to: string | null;
};
export type SyncedCustomer = ServerSyncRow & {
  tenant_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  gstin: string | null;
  credit_limit_paise: number;
  notes: string | null;
};
export type SyncedStock = ServerSyncRow & {
  key: string;
  tenant_id: string;
  shop_id: string;
  item_id: string;
  on_hand: number;
  reserved: number;
  available: number;
  qty_base: number;
};

export type SyncPolicy = Readonly<{
  allowCashierOfflineFinalization: boolean;
  allowNegativeStock: boolean;
  canViewCostPrices: boolean;
}>;
export type SyncPullPayload = Readonly<{
  schemaVersion: number;
  serverNowMs: number;
  cutoffMs: number;
  businessDate: string;
  policy: SyncPolicy;
  items: SyncedItem[];
  barcodes: SyncedBarcode[];
  prices: SyncedPrice[];
  customers: SyncedCustomer[];
  stock: SyncedStock[];
}>;

export type SyncIdentity = Readonly<{
  userId: string;
  tenantId: string;
  shopId: string;
  deviceId: string;
  role: OfflineRole;
}>;

export type OfflineSaleLineInput = Readonly<{
  itemId: string;
  unitLevel: 1 | 2 | 3;
  qty: string | number;
  priceKind: 'retail' | 'wholesale';
  discountPaise: number;
  expectedUnitPricePaise?: number;
  /** salepricing (0065): a price typed at the counter by an owner/manager (sale v2 only). */
  manualUnitPricePaise?: number;
  /**
   * backlog (0070): a free-text line (not in the item list): typed name and GST %, typed price, level 1, retail,
   * no stock. Sale v2 only, owner/manager only. itemId is '' for such a line.
   */
  freeText?: FreeTextLine;
  /** cartonprice (0109): the carton size sold ("CTN of 144"), only when it is not the item's own. Unit level 1. */
  pack?: number;
}>;
export type FreeTextLine = Readonly<{ name: string; taxRateBp: number }>;
/** The itemId a free-text line carries on the device (the server stores no item). */
export const FREE_TEXT_ITEM_ID = '';
export type SaleInvoiceTypeWire = 'gst_included' | 'gst_extra';
export type OfflineSalePaymentInput = Readonly<{
  amountPaise: number;
  mode: 'cash' | 'upi' | 'card' | 'bank' | 'other';
  reference?: string;
}>;
export type OfflineSalePayload = Readonly<{
  shopId: string;
  customerId?: string;
  businessDate: string;
  discountPaise: number;
  extraChargesPaise: number;
  clientId: string;
  lines: OfflineSaleLineInput[];
  payments: OfflineSalePaymentInput[];
  notes?: string;
  intentFingerprint?: string;
  /** R0: the bill total is rounded to the nearest rupee (server path r0_sync_post_sale). */
  roundTotal?: boolean;
  /** salepricing (0065): posted through sp_sync_post_sale (typed prices, invoice type, credit limit). Always rounded. */
  saleV2?: boolean;
  invoiceType?: SaleInvoiceTypeWire;
  creditOverride?: boolean;
  expectedTotalPaise?: number;
}>;
export type OfflineSaleLineSnapshot = OfflineSaleLineInput &
  Readonly<{
    itemName: string;
    unitName: string;
    unitPricePaise: number;
    baseQty: number;
    lineTotalPaise: number;
    taxPaise?: number;
    taxRateBp?: number;
    priceSource?: 'list' | 'manual';
    listPricePaise?: number | null;
  }>;
export type OfflineSaleStatus = 'QUEUED' | 'SYNCED' | 'REJECTED';
export type OfflineSaleRecord = Readonly<{
  clientId: string;
  provisionalDocNo: string;
  officialSaleId: string | null;
  officialDocNo: string | null;
  shopId: string;
  customerId: string | null;
  businessDate: string;
  subtotalPaise: number;
  discountPaise: number;
  extraChargesPaise: number;
  totalPaise: number;
  roundOffPaise?: number;
  payments: OfflineSalePaymentInput[];
  lines: OfflineSaleLineSnapshot[];
  status: OfflineSaleStatus;
  createdAt: number;
  syncedAt: number | null;
  rejectionReason: string | null;
  intentFingerprint?: string;
  provisionalTotals?: Readonly<{
    subtotalPaise: number;
    discountPaise: number;
    extraChargesPaise: number;
    totalPaise: number;
  }>;
  reconciliationWarning?: string | null;
  reconciliationReviewedAt?: number | null;
  invoiceType?: SaleInvoiceTypeWire;
  taxPaise?: number;
}>;

export type LocalReservation = Readonly<{
  key: string;
  shop_id: string;
  item_id: string;
  qty: number;
}>;
export type LocalMeta = Readonly<{ key: string; value: unknown }>;
export type SyncConflictStatus = 'OPEN' | 'RESOLVED';
export type LocalSyncConflict = Readonly<{
  id?: number;
  createdAt: number;
  status: SyncConflictStatus;
  kind: string;
  target: string;
  clientId: string | null;
  reason: string;
  payload: unknown;
  serverRef: unknown;
  /** Audit trail of "Mark reviewed" (device side): when and by whom. Hiding only; the record stays. */
  resolvedAt?: number;
  resolvedBy?: string;
}>;

export type CachedOfflineMembership = Readonly<{
  userId: string;
  tenantId: string;
  role: OfflineRole;
  shopIds: string[];
  cachedAt: number;
}>;

export type SyncHealth = Readonly<{
  outboxCount: number;
  conflictCount: number;
  queuedSales: number;
  lastSyncAt: number | null;
  lastServerNowMs: number | null;
  clockDriftMs: number | null;
  businessDate: string | null;
}>;

export type SyncedSaleResult = Readonly<{
  saleId: string;
  docNo: string;
  clientId: string;
  intentFingerprint: string;
  stock: SyncedStock[];
  subtotalPaise: number;
  discountPaise: number;
  extraChargesPaise: number;
  totalPaise: number;
  roundOffPaise?: number;
  lines: ReadonlyArray<
    Readonly<{
      /** null for a free-text line (backlog 0070). */
      itemId: string | null;
      unitLevel: 1 | 2 | 3;
      qty: string;
      priceKind: 'retail' | 'wholesale';
      unitPricePaise: number;
      discountPaise: number;
      lineTotalPaise: number;
      taxPaise?: number;
      priceSource?: 'list' | 'manual';
      pack?: number;
    }>
  >;
  payments: OfflineSalePaymentInput[];
  invoiceType?: SaleInvoiceTypeWire;
  taxPaise?: number;
}>;

export type HeldCartLine = {
  itemId: string;
  unitLevel: 1 | 2 | 3;
  qty: string | number;
  priceKind: 'retail' | 'wholesale';
  discountPaise: number;
  /**
   * Quick Bill (4 Dec 2026): a free-text line (0070) — typed name, GST % and price, no item (itemId '').
   * Optional, so every older record stays valid. Resumed only where typed prices are allowed.
   */
  freeText?: { name: string; taxRateBp: number; unitPricePaise: number };
  /**
   * Quick Bill price rule (18 Dec 2026): a catalog line with a spoken/typed price ("59 rupaye kilo", "total 265").
   * Owner/manager only, like freeText; the POS posts it as price_source 'manual' with the list price snapshot.
   */
  typedPricePaise?: number;
  /** the typed price came from a spoken line total: the quantity is fixed (Quick Bill blocks edits). */
  typedTotal?: boolean;
  /** cartonprice (0109): the carton size, when it is not the item's own. */
  pack?: number;
};
export type HeldCartRecord = {
  id: string;
  shopId: string;
  createdAt: number;
  label: string;
  customerId: string;
  globalDiscount: string;
  extra: string;
  lines: HeldCartLine[];
  resumeToken?: string | null;
  resumingAt?: number | null;
  /** 'quick' = owned by Quick Bill on this device; hidden from the POS held list. */
  source?: 'quick';
  /** Quick Bill: set when Charge opened it at the POS; Quick Bill refuses edits until it is sold or cancelled. */
  atCheckout?: number | null;
};

export type OfflineReturnType = 'SALE' | 'PURCHASE';
export type OfflineReturnDisposition =
  'RETURN_TO_SELLABLE' | 'DAMAGED' | 'EXPIRED' | 'SUPPLIER_RETURN';
export type CachedReturnLine = {
  id: string;
  item_id: string;
  item_name_snapshot: string;
  unit_name_snapshot: string;
  qty: number;
  base_qty: number;
  returned_qty: number;
};
export type CachedReturnSource = {
  key: string;
  return_type: OfflineReturnType;
  id: string;
  shop_id: string;
  doc_no: string;
  business_date: string;
  total_paise: number;
  party_name: string | null;
  customer_name: string | null;
  posted_return_client_ids: string[];
  lines: CachedReturnLine[];
};
export type OfflineReturnPayload = {
  type: OfflineReturnType;
  sourceId: string;
  shopId: string;
  businessDate: string;
  clientId: string;
  lines: { sourceLineId: string; qty: number; disposition: OfflineReturnDisposition }[];
  notes?: string;
};
export type OfflineReturnRecord = {
  clientId: string;
  provisionalDocNo: string;
  payload: OfflineReturnPayload;
  fingerprint: string;
  shopId: string;
  status: 'QUEUED' | 'SYNCED' | 'REJECTED' | 'VOID';
  createdAt: number;
  officialReturnId: string | null;
  officialDocNo: string | null;
  cashRefundPaise: number | null;
  balanceCreditPaise: number | null;
  totalPaise: number | null;
  rejectionReason: string | null;
  lines: { sourceLineId: string; itemId: string; qty: number; stockDelta: number }[];
};
export type SyncedReturnResult = {
  returnId: string;
  docNo: string;
  status: 'POSTED' | 'VOID';
  totalPaise: number;
  cashRefundPaise: number;
  balanceCreditPaise: number;
  stock: SyncedStock[];
};
