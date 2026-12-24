export type AccountClassification =
  | 'asset'
  | 'liability'
  | 'equity'
  | 'revenue'
  | 'cogs'
  | 'expense';

export type NormalBalance = 'debit' | 'credit';

export type AccountControlType =
  | 'cash'
  | 'bank'
  | 'cheque_clearing'
  | 'ar'
  | 'inventory'
  | 'inventory_in_transit'
  | 'tailoring_wip'
  | 'input_tax'
  | 'ap'
  | 'grni'
  | 'voucher_liability'
  | 'output_tax'
  | 'retained_earnings'
  | 'opening_balance_equity'
  | 'sales_revenue'
  | 'wholesale_revenue'
  | 'tailoring_revenue'
  | 'sales_discount'
  | 'sales_return'
  | 'cogs'
  | 'tailoring_cost'
  | 'shrinkage_damage'
  | 'operating_expense';

export interface ChartOfAccount {
  id: string;
  code: string;
  name: string;
  classification: AccountClassification;
  normalBalance: NormalBalance;
  parentAccountId?: string;
  isControlAccount?: boolean;
  controlType?: AccountControlType;
  isSystemLocked: boolean;
  active: boolean;
  branchId?: string;
}

export interface FiscalPeriod {
  id: string;
  code: string; // e.g. '2026-11'
  name: string; // e.g. 'November 2026'
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: 'open' | 'soft_closed' | 'closed';
  closedAt?: string;
  closedBy?: string;
  closingJournalEntryId?: string;
}

export type JournalSourceModule =
  | 'pos_sale'
  | 'sale_void'
  | 'sale_return'
  | 'customer_payment'
  | 'grn'
  | 'supplier_invoice'
  | 'supplier_payment'
  | 'cheque_clear'
  | 'cheque_bounce'
  | 'stock_adjustment'
  | 'stock_transfer_out'
  | 'stock_transfer_in'
  | 'tailoring_consumption'
  | 'tailoring_completion'
  | 'cash_expense'
  | 'inter_branch_settlement'
  | 'opening_balance'
  | 'period_close'
  | 'manual_journal';

export interface JournalLine {
  id: string;
  journalEntryId: string;
  lineNumber: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  locationId: string;
  partyType?: 'customer' | 'supplier';
  partyId?: string;
  taxRateCode?: string;
  memo?: string;
  idempotencyKey?: string;
}

export interface JournalEntry {
  id: string;
  entryNumber: string;
  postingDate: string; // YYYY-MM-DD
  fiscalPeriodId: string;
  locationId: string;
  sourceModule: JournalSourceModule;
  sourceDocumentId: string;
  sourceReference?: string;
  description: string;
  status: 'posted' | 'reversed';
  reversedEntryId?: string;
  idempotencyKey: string;
  createdBy: string;
  createdAt: string;
  totalDebit: number;
  totalCredit: number;
  linesCount: number;
  saleChannel?: 'RETAIL' | 'WHOLESALE' | 'UNKNOWN';
}

export interface TrialBalanceRow {
  accountId: string;
  accountCode: string;
  accountName: string;
  classification: AccountClassification;
  totalDebit: number;
  totalCredit: number;
  netBalance: number; // positive in normal balance direction
}

export interface IncomeStatementReport {
  fromDate?: string;
  toDate?: string;
  locationId: string;
  grossRevenue: number;
  salesDiscounts: number;
  salesReturns: number;
  netRevenue: number;
  cogs: number;
  tailoringCost: number;
  grossProfit: number;
  shrinkageAndDamage: number;
  operatingExpenses: number;
  netProfit: number;
  lines: Array<{
    accountCode: string;
    accountName: string;
    classification: AccountClassification;
    amount: number;
  }>;
}

export interface BalanceSheetReport {
  asOfDate?: string;
  locationId: string;
  assets: Array<{ accountCode: string; accountName: string; balance: number }>;
  liabilities: Array<{ accountCode: string; accountName: string; balance: number }>;
  equity: Array<{ accountCode: string; accountName: string; balance: number }>;
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  currentPeriodNetProfit: number;
  isBalanced: boolean;
}

export interface SubledgerReconciliationReport {
  arSubledgerTotal: number;
  arGlControlBalance: number;
  arDifference: number;
  arReconciled: boolean;
  apSubledgerTotal: number;
  apGlControlBalance: number;
  apDifference: number;
  apReconciled: boolean;
}

// -------------------------------------------------------------
// Warehouse Hierarchy & Immutable Stock Ledger
// -------------------------------------------------------------
export type WarehouseNodeType =
  | 'company'
  | 'branch'
  | 'warehouse'
  | 'internal_location'
  | 'zone_bin';

export type WarehousePurposeType =
  | 'showroom'
  | 'back_store'
  | 'damaged'
  | 'returns'
  | 'quarantine'
  | 'reserved'
  | 'in_transit';

export interface WarehouseLocation {
  id: string;
  code: string;
  name: string;
  nodeType: WarehouseNodeType;
  purposeType: WarehousePurposeType;
  parentId?: string;
  branchId: string;
  active: boolean;
  pathLabel: string;
}

export type StockMovementType =
  | 'opening_stock'
  | 'purchase_receipt'
  | 'sale'
  | 'return'
  | 'stock_adjustment'
  | 'transfer_out'
  | 'transfer_in'
  | 'damage'
  | 'remnant'
  | 'tailoring_consumption'
  | 'production';

export interface StockBalance {
  id: string; // `${fabricId}__${variantId || 'base'}__${warehouseLocationId}`
  fabricId: string;
  variantId: string;
  branchId: string;
  warehouseLocationId: string;
  onHandQty: number;
  reservedQty: number;
  inTransitQty: number;
  availableQty: number; // strictly onHandQty - reservedQty
  avgUnitCost: number;
  totalValuation: number;
  updatedAt: string;
  lastIdempotencyKey?: string;
}

export interface StockMovement {
  id: string;
  movementNumber: string;
  timestamp: string;
  fabricId: string;
  variantId: string;
  branchId: string;
  fromWarehouseLocationId?: string;
  toWarehouseLocationId?: string;
  deltaQty: number; // positive = stock increase, negative = stock decrease
  balanceAfter: number;
  movementType: StockMovementType;
  unitCostAtEvent: number;
  totalCostImpact: number;
  referenceDocType: string;
  referenceDocId: string;
  referenceNumber?: string;
  reason?: string;
  actorId: string;
  actorName: string;
  idempotencyKey: string;
}

export interface InventoryCostSnapshot {
  id: string;
  timestamp: string;
  fabricId: string;
  variantId: string;
  branchId: string;
  previousAvgCost: number;
  newAvgCost: number;
  onHandAfter: number;
  triggerMovementId: string;
  idempotencyKey?: string;
}

// -------------------------------------------------------------
// Unified Purchasing Lifecycle & Subledger Links
// -------------------------------------------------------------
export interface RfqLineItem {
  id: string;
  fabricId?: string;
  fabricName: string;
  fabricCode?: string;
  requestedQty: number;
  unit: string;
}

export interface RfqRecord {
  id: string;
  rfqNumber: string;
  branchId: string;
  supplierIds: string[];
  requestedDate: string;
  dueDate: string;
  status: 'draft' | 'sent' | 'quoted' | 'converted_to_po' | 'closed';
  items: RfqLineItem[];
  notes?: string;
  createdBy: string;
}

export interface SupplierQuotationLine {
  id: string;
  rfqItemId?: string;
  fabricId?: string;
  fabricName: string;
  fabricCode?: string;
  quotedQty: number;
  quotedUnitPrice: number;
  taxPercent: number;
  lineTotal: number;
}

export interface SupplierQuotation {
  id: string;
  quotationNumber: string;
  rfqId?: string;
  supplierId: string;
  supplierName: string;
  branchId: string;
  quotationDate: string;
  validUntil: string;
  status: 'received' | 'shortlisted' | 'accepted' | 'rejected' | 'converted_to_po';
  items: SupplierQuotationLine[];
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  linkedPoId?: string;
  notes?: string;
  createdBy: string;
}

export interface SupplierInvoiceLine {
  id: string;
  poItemId?: string;
  grnItemId?: string;
  fabricId?: string;
  fabricName: string;
  fabricCode?: string;
  billedQty: number;
  poUnitCost?: number;
  grnAcceptedQty?: number;
  billedUnitCost: number;
  taxPercent: number;
  taxAmount: number;
  lineTotal: number;
}

export interface SupplierInvoice {
  id: string;
  invoiceNumber: string;
  supplierBillNumber: string;
  supplierId: string;
  supplierName: string;
  purchaseOrderId?: string;
  poNumber?: string;
  grnId?: string;
  grnNumber?: string;
  locationId: string;
  invoiceDate: string;
  dueDate: string;
  lines: SupplierInvoiceLine[];
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  threeWayMatchStatus: 'pending' | 'matched' | 'variance_hold' | 'approved_override';
  matchVarianceAmount: number;
  matchNotes?: string;
  status: 'draft' | 'posted' | 'partially_paid' | 'paid' | 'voided';
  journalEntryId?: string;
  createdBy: string;
  createdAt: string;
}

export interface PaymentAllocation {
  id: string;
  paymentTransactionId: string;
  supplierInvoiceId: string;
  supplierId: string;
  allocatedAmount: number;
  allocatedDate: string;
  createdBy: string;
  idempotencyKey?: string;
}

// -------------------------------------------------------------
// Append-Only Audit Events & Offline Idempotency
// -------------------------------------------------------------
export interface AuditEvent {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  branchId: string;
  action: string;
  targetEntity: string;
  targetId: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
  approvedById?: string;
  approvedByName?: string;
  referenceTxId?: string;
  immutable: true;
  idempotencyKey?: string;
}

export interface SyncIdempotencyRecord {
  idempotencyKey: string;
  operationType: string;
  status: 'applied' | 'duplicate_ignored' | 'conflict' | 'failed';
  resultDocId?: string;
  conflictReason?: string;
  processedAt: string;
}

// -------------------------------------------------------------
// P2: Pricing Rules, Replenishment & E-Commerce Checkout Orders
// -------------------------------------------------------------
export interface PricingRule {
  id: string;
  name: string;
  ruleType: 'percentage' | 'fixed_amount' | 'tier_wholesale';
  minQty: number;
  discountValue: number;
  category?: string;
  fabricId?: string;
  branchId?: string;
  validFrom?: string;
  validTo?: string;
  active: boolean;
}

export interface ReplenishmentSuggestion {
  fabricId: string;
  fabricName: string;
  fabricCode: string;
  branchId: string;
  availableQty: number;
  minThreshold: number;
  suggestedOrderQty: number;
  preferredSupplierId?: string;
  preferredSupplierName?: string;
  estimatedCost: number;
}

export interface StorefrontOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  deliveryAddress?: string;
  branchId: string;
  items: Array<{
    fabricId: string;
    fabricName: string;
    fabricCode: string;
    variantId?: string;
    quantity: number;
    unitPrice: number;
    taxRatePercent: number;
    lineTotal: number;
  }>;
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  paymentMethod: 'cash_on_delivery' | 'upi_online' | 'card' | 'store_pickup';
  status: 'pending_confirmation' | 'reserved' | 'fulfilled' | 'cancelled';
  saleId?: string;
  createdAt: string;
}
