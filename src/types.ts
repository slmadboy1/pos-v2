export * from './types/erp';
export type UnitOfMeasure = 'meters' | 'yards' | 'rolls' | 'pieces';
export type ProductType = 'yards' | 'ready_made';
export type AuthoritativeSaleChannel = 'RETAIL' | 'WHOLESALE';
export type SaleChannel = AuthoritativeSaleChannel | 'UNKNOWN';

export type ActiveTab =
  | 'dashboard'
  | 'pos'
  | 'inventory'
  | 'barcodes'
  | 'remnants'
  | 'credit_ledger'
  | 'purchase_orders'
  | 'tailoring'
  | 'day_closing'
  | 'transfers'
  | 'vendors'
  | 'accounting'
  | 'wholesale'
  | 'storefront'
  | 'whatsapp'
  | 'reports'
  | 'analyse'
  | 'settings';

export interface NavigationTarget {
  tab: ActiveTab;
  subTab?: string;
  filter?: string;
  id?: string;
  billNumber?: string;
  timestamp?: number;
}


export interface BranchCustomSettings {
  useCustomReceiptProfile?: boolean;
  branchDisplayName?: string;
  branchReceiptTitle?: string;
  branchAddress?: string;
  branchPhone?: string;
  branchEmail?: string;
  branchTaxNumber?: string;
  branchInvoicePrefix?: string;
  branchWelcomeMessage?: string;
  branchThankYouMessage?: string;
  branchReturnPolicyNote?: string;
  branchPaperSize?: 'thermal_80mm' | 'thermal_58mm' | 'a4_standard' | 'a5_landscape';
  branchDocumentPaperSettings?: Partial<Record<DocumentPaperSectionKey, DocumentSectionPaperConfig>>;
  branchFontWeight?: ReceiptFontWeightLevel;
  branchBaseFontSizePx?: number;
  branchTableFontSizePx?: number;
  branchMetaFontSizePx?: number;
  branchTotalsFontSizePx?: number;
  branchReceiptPartStyles?: Partial<Record<ReceiptPartKey, ReceiptPartPreference>>;
  branchNameFont?: ReceiptElementFontSettings;
  branchReceiptOrgNameFont?: ReceiptElementFontSettings;
  branchReceiptColumns?: {
    showName?: boolean;
    showCode?: boolean;
    showQty?: boolean;
    showRate?: boolean;
    showDiscount?: boolean;
    showTax?: boolean;
    showGrossTotal?: boolean;
    showNetTotal?: boolean;
  };
  posHeading?: string;
  posSubheading?: string;
  posAnnouncement?: string;
  allowCrossBranchReturns?: boolean;
  autoRestockReturnedGoods?: boolean;
}

export type ReceiptPaperSizeOption = 'thermal_80mm' | 'thermal_58mm' | 'a4_standard' | 'a5_landscape';

export type DocumentPaperSectionKey =
  | 'posReceipt'
  | 'returnVoucher'
  | 'ledgers'
  | 'reports'
  | 'operations';

export interface DocumentSectionPaperConfig {
  paperSize: ReceiptPaperSizeOption | 'inherit';
  orientation?: 'auto' | 'portrait' | 'landscape';
  showStoreHeader?: boolean;
  compactMode?: boolean;
}

export interface InterBranchSettlementEntry {
  id: string;
  date: string;
  type: 'cross_branch_return' | 'cross_branch_exchange';
  invoiceNumber: string;
  returnNumber?: string;
  customerName: string;
  customerPhone?: string;
  originLocationId: string;
  originLocationName: string;
  returningLocationId: string;
  returningLocationName: string;
  itemSummary: string;
  amount: number;
  status: 'pending' | 'settled';
  settledAt?: string;
  settledBy?: string;
  settlementMethod?: 'internal_bank_transfer' | 'cash_settlement' | 'inter_company_journal' | 'netted_balance' | string;
  settlementReferenceNumber?: string;
  notes?: string;
}

export interface Location {
  id: string;
  name: string;
  code: string;
  type: 'showroom' | 'boutique' | 'warehouse' | 'mill_outlet';
  address: string;
  phone: string;
  taxNumber: string; // GSTIN / Tax ID
  email?: string;
  managerName?: string;
  branchSettings?: BranchCustomSettings;
}

export interface FabricItem {
  id: string;
  code: string;
  barcode: string;
  name: string;
  category: 'Silk' | 'Cotton' | 'Linen' | 'Wool' | 'Brocade' | 'Chiffon' | 'Georgette' | 'Denim' | 'Velvet' | string;
  brand?: string;
  weave: 'Plain' | 'Satin' | 'Twill' | 'Jacquard' | 'Handloom' | 'Embroidery' | string;
  color: string;
  colorHex: string;
  widthInches: number;
  gsm: number;
  rollId: string;
  batchNumber: string;
  unit: UnitOfMeasure;
  productType?: ProductType; // 'yards' for continuous fabric or 'ready_made' for finished garments / pieces
  stockByLocation: Record<string, number>; // locationId -> stock quantity (meters or units)
  costPrice: number;
  retailPrice: number;
  wholesalePrice: number;
  minWholesaleQty: number; // e.g. 50 meters
  taxRatePercent: number; // e.g. 5% standard or 12% luxury
  hsnCode: string; // Harmonized textile code e.g. "5007" (Silk fabrics), "5208" (Cotton)
  featuredImage: string;
  description: string;
  isOfferItem?: boolean;
  offerDiscountPercent?: number;
  // Configured default / automatic promotional barcode discount (percentage or fixed amount)
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  // Sourcing & Vendor Traceability
  sourceType?: 'supplier' | 'own_production' | 'own';
  supplierId?: string;
  supplierName?: string;
  purchaseBillRef?: string;
  loomNumber?: string;
  addedDate?: string;
  // Overseas / Imported Product Sourcing
  overseasPricing?: OverseasImportPricing;
  // Same Barcode Multi-Price Options & Variants
  allowSameBarcodeMultiPrice?: boolean;
  barcodePriceVariants?: BarcodePriceVariant[];
  // Optional Single Barcode Multi-Variant (Colors & Sizes)
  allowSingleBarcodeMultiVariant?: boolean;
  size?: string;
  variants?: ProductVariant[];
  minStockAlert?: number;
  // Textile Master Lot & Wastage Tracking
  dyeLotNumber?: string; // Dye lot / Thaan bundle ID for color batch consistency
  parentRollId?: string; // Master bundle ID when roll is split from a master lot
  wastageMetersTotal?: number; // Accumulated cutting wastage and shrinkage write-offs
  // Shelf-Life / Perishable / Retail Packaged Goods Tracking (e.g. diapers, personal care)
  mfdDate?: string; // Manufacture date (YYYY-MM-DD)
  expiryDate?: string; // Expiry / Best-Before date (YYYY-MM-DD)
}

export interface ProductVariant {
  id: string;
  color: string;
  colorHex?: string;
  size: string;
  sku?: string;
  retailPrice?: number;
  costPrice?: number;
  wholesalePrice?: number;
  priceOptions?: BarcodePriceVariant[];
  stockByLocation: Record<string, number>;
}

export interface BarcodePriceVariant {
  id: string;
  label: string; // e.g. "Standard", "Clearance Batch", "Wholesale Tier", "Grade B", "Promotion"
  retailPrice: number;
  costPrice?: number;
  wholesalePrice?: number;
  notes?: string;
}

export interface OverseasImportPricing {
  isOverseas: boolean;
  foreignCurrency: string; // e.g. 'INR', 'USD', 'EUR', 'AED'
  foreignBaseCost: number; // e.g. 500
  calcMode: 'tax_vat' | 'multiplier';
  foreignTaxGstPercent?: number; // e.g. 3%
  customsVatDutyPercent?: number; // e.g. 4%
  exchangeRateToDestination?: number; // e.g. 3.65
  multiplierFactor?: number; // e.g. 3.5
  destinationCurrency?: string; // e.g. 'SLR' / 'LKR'
  calculatedLocalCost: number;
}

export interface CustomerLoyaltyTier {
  name: 'Bronze Weaver' | 'Silver Loom' | 'Gold Silk' | 'Platinum Brocade';
  minPoints: number;
  discountRate: number; // e.g. 0.05 for 5%
  pointMultiplier: number; // points per $ spent
  badgeColor: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  loyaltyPoints: number;
  loyaltyTier: 'Bronze Weaver' | 'Silver Loom' | 'Gold Silk' | 'Platinum Brocade';
  creditLimit: number;
  outstandingBalance: number; // Amount owed to shop
  totalPurchases: number;
  taxId?: string;
  notes?: string;
}

export interface CartItem {
  fabric: FabricItem;
  quantity: number; // in meters or units
  unitPrice: number;
  discountPercent: number;
  discountType?: 'percent' | 'fixed';
  discountAmount?: number;
  allocatedAdditionalDiscount?: number; // Distributed share of additional bill discount
  taxRatePercent: number;
  taxCategoryId?: string;
  rollNumber?: string;
  selectedPriceVariantLabel?: string;
  selectedVariantId?: string;
  selectedVariantColor?: string;
  selectedVariantSize?: string;
  isReturn?: boolean; // When true: item is being returned from a bill/customer, value is deducted from receipt!
  returnSourceInvoice?: string; // Original invoice/bill number
  returnReason?: string; // Reason for returning goods
  returnOriginLocationId?: string; // Branch where original sale occurred
  returnOriginLocationName?: string; // Branch name where original sale occurred
  isCrossBranchReturn?: boolean; // Whether returned to a different branch than where bought
  lockedUnitPriceAfterDiscount?: number; // Derived per-unit net rate when staff edits a product's line total in POS
  customLineTotal?: number; // Last explicitly entered line total
  isReturnVoucherRedemption?: boolean;
  appliedReturnVoucherId?: string;
  appliedReturnVoucherNumber?: string;
  costAtSale?: number; // Frozen branch AVCO unit cost at transaction time
  priceType?: 'retail' | 'wholesale';
  pricingTierApplied?: 'retail' | 'wholesale' | 'offer' | 'promo';
}

export interface AdditionalDiscountConfig {
  type: 'percent' | 'fixed';
  value: number;
  amount: number;
  distributionMethod: 'proportional' | 'equal';
  reason?: string;
}

export interface PaymentBreakdown {
  cash: number;
  card: number;
  cheque: number;
  chequeNumber?: string;
  chequeBank?: string;
  chequeDueDate?: string;
  creditHandExchange: number; // On account / hand exchange
  upiOnline: number;
}

export interface SaleTransaction {
  id: string;
  invoiceNumber: string;
  locationId: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  date: string;
  items: CartItem[];
  subtotal: number;
  discountTotal: number;
  additionalDiscount?: AdditionalDiscountConfig;
  taxTotal: number;
  isTaxEnabled?: boolean;
  appliedTaxCategoryId?: string;
  taxBreakdown: {
    taxRate: number;
    taxableAmount: number;
    taxAmount: number;
  }[];
  loyaltyPointsUsed: number;
  loyaltyDiscount: number;
  loyaltyPointsEarned: number;
  grandTotal: number;
  payments: PaymentBreakdown;
  paymentStatus: 'paid' | 'partial' | 'credit' | 'refunded' | 'credit_adjusted' | 'VOIDED';
  creditReturnAmount?: number;
  notes?: string;
  customNotes?: string;
  cashierName: string;
  cashierId?: string;
  counterId?: string;
  counterName?: string;
  shiftId?: string;
  status?: string;
  returnStatus?: 'none' | 'partial_return' | 'fully_returned' | 'exchanged';
  trackingLogs?: { timestamp: string; note: string; operator: string }[];
  // Payment tendered and change
  totalPaidAmount?: number;
  balanceGiven?: number;
  // Invoice linkage for returned items / exchanges
  returnedInvoiceRef?: string;
  // Credit purchase cash return date & limits
  creditDueDate?: string;
  customerCreditLimit?: number;
  customerOutstandingBalance?: number;
  // Sale editing & manager/admin approval audit tracking
  isEdited?: boolean;
  editedAt?: string;
  editedBy?: string;
  approvedBy?: string;
  // Layaway / Advance Fabric Reservation & Manager Overrides
  isLayaway?: boolean;
  advancePaidAmount?: number;
  layawayRemainingBalance?: number;
  managerApprovalBy?: string;
  managerApprovalReason?: string;
  linkedTailoringOrderId?: string;
  // Applied deferred return credit vouchers settled at POS checkout
  appliedReturnVouchers?: {
    voucherId: string;
    voucherNumber: string;
    redeemedAmount: number;
    originLocationId: string;
    originLocationName: string;
  }[];
  returnVoucherCreditUsed?: number;
  costOfGoodsSold?: number;
  journalEntryId?: string;
  idempotencyKey?: string;
  lineCosts?: Array<{
    fabricId: string;
    variantId?: string;
    qty: number;
    unitCostAtSale: number;
    totalCost: number;
  }>;
  voidReason?: string;
  voidedAt?: string;
  authorizedBy?: string;
  /** Server-authoritative channel dimension; historical rows without it are reported as UNKNOWN */
  saleChannel?: SaleChannel;
}

export interface ReturnExchangeRecord {
  id: string;
  returnNumber: string; // e.g. "RET-2608001"
  originalInvoiceNumber: string;
  originalSaleId?: string;
  date: string;
  locationId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  type: 'cash_refund' | 'exchange' | 'credit_adjustment' | 'deferred_voucher';
  creditAdjustedAmount?: number;
  returnVoucherId?: string;
  returnVoucherNumber?: string;
  returnedItems: {
    fabricId: string;
    fabricName: string;
    fabricCode: string;
    quantity: number; // meters returned
    unitPrice: number;
    refundAmount: number;
    variantId?: string;
    variantColor?: string;
    variantSize?: string;
  }[];
  totalRefundValue: number;
  exchangeItems?: CartItem[];
  exchangeItemsTotal?: number;
  differenceAmount: number; // >0: customer paid additional; <0: store refunded difference
  settlementMethod: 'cash' | 'card' | 'store_credit' | 'upi' | 'even_exchange' | 'return_voucher';
  notes?: string;
  processedBy: string;
  originLocationId?: string; // Origin branch where customer bought
  originLocationName?: string;
  isCrossBranchReturn?: boolean;
  restockedLocationId?: string; // Branch where goods are physically restocked
  restockedLocationName?: string;
  interBranchSettlementStatus?: 'pending' | 'settled';
  isManualReturn?: boolean;
  /** Inherited strictly from the authoritative original sale; UNKNOWN for unlinked historical returns */
  saleChannel?: SaleChannel;
}

export interface PosTerminal {
  id: string;
  name: string; // e.g. "Counter 1 (Main Entrance)"
  code: string; // e.g. "POS-01"
  locationId?: string; // specific location or 'all'
  locationName?: string;
  isActive: boolean;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PosShift {
  id: string;
  shiftNumber: string;
  operatorId: string;
  operatorName: string;
  counterId?: string;
  counterName?: string; // e.g. "Counter 1", "Counter 2", "Express Checkout"
  locationId: string;
  startTime: string;
  endTime?: string;
  status: 'open' | 'closed';
  openingFloat: number;
  cashSales: number;
  cardSales?: number;
  creditSales?: number;
  chequeSales?: number;
  totalSalesAmount?: number;
  cashRefunds: number;
  cashExpenses: number;
  nonSaleCashIn?: number;
  expectedCashAtClose: number; // openingFloat + cashSales + nonSaleCashIn - cashRefunds - cashExpenses
  actualCashAtClose?: number;
  cashDiscrepancy?: number; // actual - expected
  closingNotes?: string;
  totalBillsProcessed: number;
  floatSource?: 'carried_from_previous' | 'new_float';
  previousShiftClosingFloat?: number;
  hasFloatDiscrepancy?: boolean;
  floatDiscrepancyAmount?: number;
}

export interface FloatDiscrepancyAlert {
  id: string;
  shiftId: string;
  shiftNumber: string;
  locationId: string;
  locationName: string;
  counterName: string;
  operatorId: string;
  operatorName: string;
  previousShiftClosingFloat: number;
  enteredOpeningFloat: number;
  discrepancyAmount: number;
  timestamp: string;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
  dismissed?: boolean;
  dismissedBy?: string;
  dismissedAt?: string;
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  operatorId: string;
  operatorName: string;
  locationId: string;
  actionType:
    | 'shift_start'
    | 'shift_end'
    | 'sale_completed'
    | 'sale_voided'
    | 'product_returned'
    | 'product_exchanged'
    | 'bill_tracked'
    | 'category_updated'
    | 'inventory_added'
    | 'inventory_edited'
    | 'inventory_deleted'
    | 'bulk_csv_imported'
    | 'bulk_images_applied'
    | 'stock_transfer_created'
    | 'stock_transfer_received'
    | 'remnant_created'
    | 'remnant_sold'
    | 'po_created'
    | 'po_received'
    | 'tailoring_order_created'
    | 'tailoring_status_updated'
    | 'customer_credit_added'
    | 'credit_payment_received'
    | 'supplier_created'
    | 'supplier_updated'
    | 'supplier_deleted'
    | 'expense_deleted'
    | 'user_created'
    | 'user_edited'
    | 'user_deleted'
    | 'log_deleted'
    | 'password_changed'
    | 'settings_updated'
    | 'db_config_updated'
    | 'petty_cash_expense'
    | 'stock_edit'
    | 'stock_transfer'
    | 'false_return_attempt'
    | 'fraud_scan_detected'
    | 'manual_stock_adjusted'
    | 'below_cost_sale'
    | 'below_cost_pricing'
    | 'alert_resolved'
    | 'alert_cleared'
    | 'auto_sync'
    | string;
  summary: string;
  details?: string;
  referenceId?: string;
  isDeletedAction?: boolean; // Highlight flag for deleted / voided operations
  isEditedAction?: boolean;  // Highlight flag for edited / modified operations
  severity?: 'info' | 'warning' | 'critical';
  alertCategory?: 'false_return_attempt' | 'fraud_scan_detected' | 'manual_stock_adjusted' | 'below_cost_sale' | 'below_cost_pricing' | 'security' | 'system';
  metadata?: Record<string, any>;
}

export interface DatabaseConfig {
  activeProvider: 'firestore' | 'mysql' | 'postgresql' | 'sqlite';
  host?: string;
  port?: number;
  databaseName?: string;
  username?: string;
  password?: string;
  sslMode?: boolean;
  connectionUri?: string;
  lastExportDate?: string;
  autoSyncIntervalMinutes?: number;
  customSyncIntervalMinutes?: number;
  lastAutoSyncAt?: string;
  lastAutoSyncStatus?: string;
}

export type ChequeAccountingState =
  | 'pending_account'
  | 'deducted_on_clear'
  | 'deducted_on_issue'
  | 'pos_paid_direct'
  | 'recalculated_on_bounce'
  | 'none';

export type ChequeStatus =
  | 'pending'
  | 'deposited'
  | 'presented'
  | 'cleared'
  | 'bounced'
  | 'on_hold'
  | 'returned'
  | 'replaced'
  | 'cancelled'
  | 'endorsed';

export type ChequeReminderPreset =
  | '7d_before'
  | '3d_before'
  | '1d_before'
  | 'on_date'
  | 'custom';

export type ChequeReminderRepeatMode = 'none' | 'hourly' | 'daily';

export interface ChequeReminderHistoryEntry {
  id: string;
  timestamp: string;
  event: 'created' | 'triggered' | 'snoozed' | 'dismissed' | 'completed' | 'missed' | 'expiry_scheduled';
  note?: string;
  snoozedUntil?: string;
  actor?: string;
}

export interface ChequeReminderConfig {
  enabled: boolean;
  preset: ChequeReminderPreset;
  scheduledAt: string; // ISO datetime string
  repeatMode: ChequeReminderRepeatMode;
  repeatUntilDate?: string; // Optional YYYY-MM-DD end date
  snoozedUntil?: string; // ISO datetime string
  lastTriggeredAt?: string;
  dismissedAt?: string; // Dismissing hides the toast without stopping repeating alarms
  completedAt?: string; // Only pressing Done sets completedAt and stops repeating alarms
  isExpiryAuto?: boolean;
  notes?: string;
  history: ChequeReminderHistoryEntry[];
}

export interface ChequeAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  uploadedAt: string;
  uploadedBy?: string;
}

export interface ChequeManagerSettings {
  validityDays: number; // e.g., 90 or 180 days from cheque date
  expiryWarningDays: number; // e.g., 15 days before expiry
  autoExpiryReminders: boolean;
  backupRetentionDays: number; // e.g., 30 days
  autoDailyBackup: boolean;
  defaultBanksByPartyKey: Record<string, string>;
}

export interface ChequeBackupSnapshot {
  id: string;
  createdAt: string;
  source: 'manual' | 'auto_daily' | 'pre_restore';
  chequeCount: number;
  archivedCount: number;
  cheques: ChequeRecord[];
}

export interface ChequeStatusHistoryEntry {
  timestamp: string;
  status: string;
  actor?: string;
  notes?: string;
}

export interface ChequeRecord {
  id: string;
  chequeNumber: string;
  bankName: string;
  branchName?: string;
  accountReference?: string;
  type: 'received' | 'issued';
  partyId?: string; // Linked Customer ID or Supplier ID
  partyName: string; // Customer or Supplier name
  partyType?: 'customer' | 'supplier' | 'weaver' | 'other';
  amount: number;
  issueDate: string; // Cheque date
  dueDate: string; // Maturity / expected date
  receivedOrIssuedDate?: string;
  expectedDepositDate?: string;
  status: ChequeStatus;
  locationId: string;
  notes?: string;
  relatedInvoiceOrPo?: string;
  bankAccountId?: string; // Business bank account for deposit/clearing or issued disbursement
  // Own vs. Third-Party Cheque Ownership
  isOwnCheque?: boolean;
  originalOwnerName?: string;
  originalOwnerAccount?: string;
  // Accounting Reconciliation & Audit Fields
  accountingState?: ChequeAccountingState;
  partyAccountDeltaApplied?: number;
  bankBalanceApplied?: number;
  linkedCustomerTxId?: string;
  linkedSupplierTxId?: string;
  clearedDate?: string;
  bouncedDate?: string;
  bounceReason?: string;
  replacedByChequeId?: string;
  // Third-Party Cheque Endorsement (Customer cheque distributed/endorsed to a Supplier or Party)
  isThirdPartyEndorsed?: boolean;
  endorsedToSupplierId?: string;
  endorsedToSupplierName?: string;
  endorsedDate?: string;
  endorsedBy?: string;
  endorsedNotes?: string;
  endorsedAccountingState?: 'pending_account' | 'deducted_on_issue' | 'deducted_on_clear' | 'recalculated_on_bounce';
  endorsedSupplierDeltaApplied?: number;
  endorsedSupplierTxId?: string;
  statusHistory?: ChequeStatusHistoryEntry[];
  // Archive / Data Safety
  isArchived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  // Reminder Settings (legacy + alarm-style recurring config)
  reminderDate?: string;
  reminderEnabled?: boolean;
  reminderDaysBefore?: number;
  reminderNotes?: string;
  reminderConfig?: ChequeReminderConfig | null;
  // Cheque Scans & Attachments (JPG, PNG, WebP, GIF, PDF)
  attachments?: ChequeAttachment[];
}

export interface SupplierPaymentReminder {
  id: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  dueDate?: string;
  nextDueDate?: string;
  specificDate?: string;
  reminderType: 'one_time' | 'recurring' | 'specific_date' | 'recurrent';
  recurrencePattern?: 'monthly' | 'weekly' | 'biweekly' | 'custom_days';
  recurringFrequency?: 'monthly' | 'weekly' | 'biweekly' | 'custom_days' | 'quarterly';
  recurringDay?: number; // e.g. 5 for 5th of each month
  invoiceOrPoRef?: string;
  status: 'active' | 'completed' | 'dismissed';
  notes?: string;
  createdAt: string;
}

export type CashTransactionPartyType = 'customer' | 'cash_drawer' | 'bank' | 'supplier' | 'owner' | 'expense' | 'petty_cash' | 'owner_capital' | 'other';

export interface CashTransaction {
  id: string;
  date: string;
  locationId: string;
  type: 'cash_in' | 'cash_out';
  category: 'sale' | 'petty_cash' | 'supplier_payment' | 'hand_exchange' | 'bank_deposit' | 'expense' | 'customer_payment';
  amount: number;
  description: string;
  handledBy: string;
  cashierId?: string;
  cashierName?: string;
  counterId?: string;
  counterName?: string;
  shiftId?: string;
  referenceId?: string;
  // From - To Transfer Traceability
  fromType?: CashTransactionPartyType;
  fromName?: string; // e.g., "Customer: Rajesh Kumar", "Main Showroom Cash Drawer", "Commercial Bank - Acc 9210"
  fromBankId?: string;
  toType?: CashTransactionPartyType;
  toName?: string; // e.g., "Main Showroom Cash Drawer", "Bank: HNB Commercial", "Supplier: Vardhman Textiles", "Expense: Store Electricity"
  toBankId?: string;
}

export interface HandExchange {
  id: string;
  date: string;
  locationId: string;
  partyName: string; // Weaver, partner, dyeing contractor, customer
  partyPhone: string;
  direction: 'given' | 'taken'; // 'given' = we gave cash advance/loan; 'taken' = we borrowed/received temporary float
  amount: number;
  settledAmount: number;
  status: 'open' | 'partially_settled' | 'settled';
  purpose: string; // e.g. "Raw silk yarn advance to master weaver", "Cash float borrow from partner branch"
  expectedReturnDate: string;
  settlementNotes?: string;
}

export interface WholesaleOrder {
  id: string;
  orderNumber: string;
  buyerName: string;
  companyName: string;
  phone: string;
  email: string;
  destinationCity: string;
  orderDate: string;
  deliveryDueDate: string;
  status: 'draft' | 'confirmed' | 'cutting_packing' | 'dispatched' | 'delivered' | 'cancelled';
  items: {
    fabricId: string;
    fabricName: string;
    fabricCode: string;
    metersOrRolls: number;
    unitPrice: number;
    total: number;
  }[];
  subtotal: number;
  taxAmount: number;
  shippingCharges: number;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: 'unpaid' | 'partially_paid' | 'paid';
  transporterName?: string;
  baleCount?: number;
  trackingNumber?: string;
  locationId?: string;
  customerId?: string;
  saleId?: string;
  invoiceNumber?: string;
  notes?: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierName: string;
  millLocation: string;
  contactPerson: string;
  orderDate: string;
  expectedDate: string;
  status: 'draft' | 'ordered' | 'received_partial' | 'received_full';
  locationId: string; // Destination location
  items: {
    fabricId: string;
    fabricName: string;
    fabricCode?: string;
    barcode?: string;
    quantity: number;
    orderedQuantity?: number;
    receivedQuantity?: number;
    costPrice: number;
    unitCostPrice?: number;
    total: number;
  }[];
  totalAmount: number;
  paidAmount: number;
}

export interface StockTransfer {
  id: string;
  transferNumber: string;
  fromLocationId: string;
  toLocationId: string;
  date: string;
  status: 'pending' | 'in_transit' | 'received';
  items: {
    fabricId: string;
    fabricName: string;
    quantity: number;
    unit: UnitOfMeasure;
  }[];
  transferredBy: string;
  notes?: string;
}

export type WhatsAppApiProvider = 'wa_link' | 'meta_cloud' | 'twilio' | 'custom_webhook';

export type WhatsAppTemplateKey =
  | 'pos_invoice'
  | 'credit_overdue'
  | 'cheque_due'
  | 'cheque_bounced'
  | 'tailoring_ready'
  | 'supplier_remittance'
  | 'transfer_dispatch'
  | 'loyalty_milestone'
  | 'promo_campaign';

export interface WhatsAppAutomationSettings {
  enabled: boolean;
  provider: WhatsAppApiProvider;
  defaultCountryCode: string; // e.g. '+94' or '+91' or '+1'
  // Meta Cloud API v21.0 (non-secret metadata only; token stored isolated on server)
  metaPhoneNumberId?: string;
  metaBusinessAccountId?: string;
  metaApiVersion?: string;
  hasMetaAccessToken?: boolean;
  // Twilio WhatsApp Business API (token stored isolated on server)
  twilioAccountSid?: string;
  twilioFromNumber?: string;
  hasTwilioAuthToken?: boolean;
  // Custom HTTPS Gateway / Webhook (signing secret stored isolated on server)
  customWebhookUrl?: string;
  customWebhookHeaderName?: string;
  hasCustomWebhookSecret?: boolean;
  // Delivery, Rate Limits & Offline Resilience
  queueWhenOffline: boolean;
  autoRetryOfflineOnReconnect: boolean;
  fallbackToWaLinkWhenGatewayDown: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // e.g. '21:30'
  quietHoursEnd: string;   // e.g. '08:30'
  maxMessagesPerMinute: number;
  crmCooldownHours: number;
  autoRunCrmOnLoad: boolean;
  // Automated CRM Triggers
  autoSendCreditReminder: boolean;
  autoSendChequeDueAlert: boolean;
  autoSendChequeBounceAlert: boolean;
  autoSendTailoringReady: boolean;
  autoSendSupplierDueAlert: boolean;
  autoSendLoyaltyMilestone: boolean;
  autoSendWinbackAlert: boolean;
  // Editable Message Templates
  templates: Record<WhatsAppTemplateKey, string>;
}

export interface WhatsAppNotification {
  id: string;
  timestamp: string;
  recipientName: string;
  recipientPhone: string;
  type:
    | 'invoice'
    | 'wholesale_update'
    | 'cheque_alert'
    | 'loyalty_milestone'
    | 'quote_inquiry'
    | 'receipt'
    | 'tailoring_update'
    | 'credit_reminder'
    | 'supplier_reminder'
    | 'marketing_campaign'
    | 'crm_alert'
    | 'test_message';
  message: string;
  status: 'sent' | 'delivered' | 'read' | 'queued_offline' | 'failed';
  referenceId?: string;
  provider?: WhatsAppApiProvider;
  locationId?: string;
  campaignId?: string;
  crmRuleId?: string;
  templateKey?: WhatsAppTemplateKey | string;
  externalMessageId?: string;
  errorMessage?: string;
  queuedOffline?: boolean;
  recipientType?: 'customer' | 'supplier' | 'staff' | 'other';
  recipientId?: string;
}

export type WhatsAppCampaignAudience =
  | 'all_customers'
  | 'vip_loyalty'
  | 'overdue_credit'
  | 'dormant_30d'
  | 'tailoring_customers'
  | 'wholesale_buyers'
  | 'custom_selection';

export interface WhatsAppCampaign {
  id: string;
  name: string;
  audienceSegment: WhatsAppCampaignAudience;
  targetCity?: string;
  minPurchases?: number;
  messageTemplate: string;
  recipientCount: number;
  sentCount: number;
  queuedCount: number;
  failedCount: number;
  status: 'draft' | 'scheduled' | 'completed' | 'partially_queued' | 'failed';
  locationId: string;
  createdBy: string;
  createdAt: string;
  sentAt?: string;
  notes?: string;
}

export type WhatsAppCrmTriggerType =
  | 'credit_overdue'
  | 'cheque_due_soon'
  | 'cheque_bounced'
  | 'tailoring_ready'
  | 'supplier_payment_due'
  | 'loyalty_tier_vip'
  | 'winback_inactive';

export interface WhatsAppCrmRule {
  id: string;
  name: string;
  triggerType: WhatsAppCrmTriggerType;
  enabled: boolean;
  daysOffset: number; // e.g., 3 days before cheque due, or 7 days overdue
  minAmountThreshold?: number;
  cooldownHours: number;
  templateText: string;
  locationId: string;
  lastRunAt?: string;
  lastDispatchedCount?: number;
  createdBy?: string;
  updatedAt?: string;
}

export interface WhatsAppOfflineOutboxItem {
  id: string;
  createdAt: string;
  recipientName: string;
  recipientPhone: string;
  recipientType?: 'customer' | 'supplier' | 'staff' | 'other';
  recipientId?: string;
  type: WhatsAppNotification['type'];
  message: string;
  referenceId?: string;
  campaignId?: string;
  crmRuleId?: string;
  templateKey?: string;
  locationId?: string;
  retries: number;
  status: 'pending' | 'retrying' | 'failed';
  lastError?: string;
}

export interface Supplier {
  id: string;
  name: string;
  companyName: string;
  category: 'Weaving Mill' | 'Yarn Supplier' | 'Dyeing & Printing' | 'Embroidery' | 'Wholesaler' | 'Imported Fabrics' | 'Accessories' | 'Handloom Cluster' | 'Customer' | 'Artisan Studio';
  contactPerson: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  taxNumber?: string; // GSTIN / Tax ID
  bankDetails?: {
    bankName: string;
    accountNumber: string;
    accountHolder: string;
    ifscOrBranch: string;
  };
  totalPurchases: number;
  paidAmount: number;
  outstandingPayable: number; // Balance owed by us to supplier
  paymentTermsDays?: number; // e.g. 15 or 30 days credit
  notes?: string;
}

export interface SupplierTransactionLineItem {
  fabricId?: string;
  fabricName: string;
  fabricCode: string;
  barcode?: string;
  quantity: number;
  unit?: string;
  unitCost: number;
  totalCost: number;
  reason?: string;
}

export interface SupplierTransaction {
  id: string;
  supplierId: string;
  supplierName: string;
  date: string;
  type: 'purchase_bill' | 'payment_made' | 'debit_note' | 'cheque_bounce_reversal';
  amount: number;
  paymentMethod?: 'cash' | 'bank_transfer' | 'cheque' | 'credit';
  referenceNumber?: string; // Bill # or Transaction/Cheque #
  notes: string;
  itemsSummary?: string;
  lineItems?: SupplierTransactionLineItem[];
  vendorReturnId?: string;
  locationId?: string;
}

export interface BankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  accountType: 'Current Account' | 'Savings Account' | 'Cash Credit / Overdraft';
  branch: string;
  currentBalance: number;
  currency: string;
}

export interface TaxSlabMaster {
  id: string;
  name: string;
  rate: number;
  hsnCode?: string;
  description?: string;
  isDefault?: boolean;
}

export interface PaymentMethodMaster {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  requiresReference?: boolean;
  iconName?: string;
}

export interface DashboardVisibilitySettings {
  // Default landing view & switcher
  defaultViewMode?: 'executive' | 'operations';
  showViewModeSwitcher?: boolean;

  // Executive Intelligence View
  showExecutiveIntelligence?: boolean;
  showIntelOverviewTab?: boolean;
  showIntelProfitTab?: boolean;
  showIntelTextileTab?: boolean;
  showIntelBranchesTab?: boolean;
  showIntelCashTab?: boolean;
  showChequeWidgetOnExecutive?: boolean;

  // Operations & Alerts View Sections
  showWelcomeBanner?: boolean;
  showQuickActions?: boolean;
  showKpiCardsRow?: boolean;
  showSalesKpi?: boolean;
  showInventoryKpi?: boolean;
  showOpsKpi?: boolean;
  showTransfersKpi?: boolean;
  showChequeWidgetOnOperations?: boolean;
  showSecurityAlerts?: boolean;
  showFloatAlerts?: boolean;
  showOperationalAlertCenter?: boolean;
  showRoleWorkspace?: boolean;
  showWebsiteAnalytics?: boolean;
  showModuleDirectory?: boolean;

  // Cheque Manager Overview Widget Sub-Controls
  chequeShowDueToday?: boolean;
  chequeShowNeedAttention?: boolean;
  chequeShowActiveReminders?: boolean;
  chequeShowInHand?: boolean;
  chequeShowWithParties?: boolean;
  chequeShowExpiringSoon?: boolean;
  chequeShowQuickSummaryStrip?: boolean;
  chequeShowQuickNavLinks?: boolean;
}

export interface StoreSettings {
  lastSavedToDbAt?: string;
  // Business Profile & Logos
  businessName: string;
  tagline: string;
  gstinTaxId: string;
  panNumber: string;
  phone: string;
  email: string;
  address: string;
  currencySymbol: string;
  currencyCode: string;
  dashboardLogoUrl?: string;
  printerLogoUrl?: string;
  websiteLogoUrl?: string;
  faviconUrl?: string;
  showLogoOnReceipt: boolean;
  branchPhoneContacts?: BranchPhoneContact[];

  // Masters & Editable Catalogs
  customCategories: string[];
  customWeaveTypes: string[];
  customUnits: string[];
  pettyCashCategories: string[];
  vendorCategories: string[];
  customCustomerCategories?: string[];
  customFabricGrades?: string[];
  customFabricWidths?: string[];
  customFabricFinishes?: string[];
  customFiberCompositions?: string[];
  customPaymentMethods?: PaymentMethodMaster[];
  customTaxSlabs?: TaxSlabMaster[];
  billingCounters?: string[]; // Master Billing Counters & POS Registers catalog
  posTerminals?: PosTerminal[]; // Dedicated POS Terminals & Registers master

  // Database Migration & Connectivity (Super Admin Only)
  databaseConfig?: DatabaseConfig;

  // Invoice & Printing Preferences
  invoicePrefix: string;
  invoiceNumberingScope?: 'branch_unique' | 'universal';
  purchaseBillPrefix: string;
  transferPrefix: string;
  wholesalePrefix: string;
  receiptPaperSize: 'thermal_80mm' | 'thermal_58mm' | 'a4_standard' | 'a5_landscape';
  documentPaperSettings?: Partial<Record<DocumentPaperSectionKey, DocumentSectionPaperConfig>>;
  showTaxBreakupOnReceipt: boolean;
  termsAndConditions: string;

  // Invoice & Receipt Header Customization
  invoiceHeader?: InvoiceHeaderSettings;

  // Receipt Text Bolding, Font Sizes, Contrast & Column Typography Preferences
  receiptFontWeight?: 'normal' | 'medium' | 'bold' | 'extra_bold';
  receiptBaseFontSizePx?: number;
  receiptTableFontSizePx?: number;
  receiptMetaFontSizePx?: number;
  receiptTotalsFontSizePx?: number;
  receiptBoldStoreName?: boolean;
  receiptBoldStoreAddress?: boolean;
  receiptBoldItemNames?: boolean;
  receiptBoldItemRates?: boolean;
  receiptBoldTotals?: boolean;
  receiptBoldCustomerInfo?: boolean;
  receiptBoldInvoiceMeta?: boolean;
  receiptBoldTableHeaders?: boolean;
  receiptBoldSavingsBadge?: boolean;
  receiptBoldTaxBreakup?: boolean;
  receiptBoldPayments?: boolean;
  receiptBoldFooter?: boolean;
  receiptHighContrastThermal?: boolean;
  receiptShowTotalSaved?: boolean;
  receiptRealignColumnsOnExtraVisibility?: boolean;

  // Granular Part-by-Part Visibility & Boldness Weights (for all 31 receipt elements)
  receiptPartStyles?: Partial<Record<ReceiptPartKey, ReceiptPartPreference>>;

  // Inter-Branch Exchanges, Restocking & Settlement Clearing
  interBranchSettlements?: InterBranchSettlementEntry[];
  allowCrossBranchReturnsGlobal?: boolean;
  autoRestockCrossBranchReturnsGlobal?: boolean;

  // POS Screen & Terminal Customization
  posHeading?: string; // Terminal title displayed on POS top bar (e.g. "Takkufy POS" or custom store heading)
  posSubheading?: string; // Counter label or terminal subtitle (e.g. "Main Billing Counter", "Counter 1")
  posAnnouncement?: string; // Cashier notification marquee or notice banner
  posBadgeText?: string; // e.g. "Active Counter", "Live Billing"

  // Inventory & POS Rules
  isTaxEnabled?: boolean; // Global toggle to enable/disable tax calculation
  defaultTaxCategoryId?: string; // Selected default tax category ID from customTaxSlabs
  allowNegativeStockSale: boolean;
  defaultLowStockThreshold: number;
  defaultTaxRatePercent: number;
  taxInclusivePricing: boolean;
  scannerMode: 'instant_add' | 'prompt_meters';
  defaultWholesaleMinMeters: number;

  // Product Search & Lifecycle Audit Visibility
  showSupplierInPosDetails?: boolean;
  showCostPriceToCashiers?: boolean;
  enableProductAuditPdfExport?: boolean;
  requireReceiptForReturns?: boolean;
  maxCashDiscrepancyVariance?: number;

  // WhatsApp Automation & CRM Settings
  whatsAppSenderName: string;
  whatsAppBusinessPhone: string;
  autoSendInvoiceOnCheckout: boolean;
  autoSendTransferDispatchAlert: boolean;
  autoSendSupplierPaymentVoucher: boolean;
  whatsAppSettings?: WhatsAppAutomationSettings;

  // Common Hardware Printers
  selectedReceiptPrinterId: string;
  selectedBarcodePrinterId: string;

  // Direct ESC/POS Hardware & Automated Cash Drawer Kick Configuration
  hardwareConfig?: HardwareConfig;

  // Barcode Secret Price Cipher (Cost Code Encryption)
  barcodeCipher?: BarcodeCipherSettings;

  // Industrial Barcode & Label Hardware Configuration
  industrialBarcodeSettings?: IndustrialBarcodeSettings;

  // RBAC & Access Control Configuration
  rolePermissions: Record<UserRole, RolePermissions>;
  roleModuleFeatures?: Partial<Record<UserRole, Record<string, boolean>>>;
  allowStaffSwitchLocation: boolean;

  // Operational Feature Modules (Customizable & Enable/Disable)
  featureModules?: StoreFeatureModules;

  // Main Dashboard & Widget Visibility Settings (Persisted in MySQL store_settings.settingsJson / Firestore)
  dashboardSettings?: DashboardVisibilitySettings;

  // Cheque Manager Settings (validity window, auto expiry alerts, backup retention — synced with MySQL/Firestore)
  chequeManagerSettings?: ChequeManagerSettings;

  // Dummy Admin / Audit Masking Configuration
  dummyAdminSettings?: DummyAdminSettings;

  // Customer Loyalty Discount & Points Program Setup
  loyaltySettings?: LoyaltySettings;

  // Receipt Table Columns Customizer (Item Name, Qty, Rate, Discount, Tax, Total, Net)
  receiptColumns?: ReceiptColumnSettings;

  // System Theme (Light / Dark / System OS)
  themeMode?: AppThemeMode;

  // Web Page & Online Storefront Customizer (Every Element)
  webCustomizer?: WebCustomizerSettings;

  // Navbar Live Performance KPI Settings (Super Admin Controlled)
  navbarKpiSettings?: NavbarKpiVisibilitySettings;

  // Bulk Product Image Matching & Upload Engine Configuration
  bulkImageSettings?: BulkImageSettings;

  // Temporary Website-to-Branch-Cashier Chat Configuration
  branchChatSettings?: BranchChatSettings;

  // Custom Uploaded Receipt Fonts & Typography
  customReceiptFonts?: CustomUploadedFont[];
  receiptOrgNameFont?: ReceiptElementFontSettings;
  receiptBranchNameFont?: ReceiptElementFontSettings;
  receiptTitleFont?: ReceiptElementFontSettings;

  // Acknowledged, Resolved & Cleared Alert IDs (Security, Float & Operational Alert Centers)
  acknowledgedSecurityAlertIds?: string[];
  resolvedSecurityAlertIds?: string[];
  clearedSecurityAlertIds?: string[];
  resolvedOperationalAlertIds?: string[];
  clearedOperationalAlertIds?: string[];
  resolvedFloatAlertIds?: string[];
  clearedFloatAlertIds?: string[];

  // System Alert Database & Threshold Configuration
  alertSettings?: StoreAlertSettings;

  // Inventory Manual-Add 42-Header Visibility & Role-Level Access Governance
  inventoryFieldVisibility?: {
    hiddenFields?: Record<string, boolean>;
    lockedFields?: Record<string, boolean>;
    updatedAt?: string;
  };
  roleInventoryFieldAccess?: Partial<
    Record<
      UserRole,
      {
        allowedGroups?: Record<string, boolean>;
        deniedFields?: Record<string, boolean>;
      }
    >
  >;
}

export interface BranchChatMessage {
  id: string;
  senderType: 'customer' | 'cashier' | 'system';
  senderName: string;
  operatorId?: string;
  operatorName?: string;
  counterName?: string;
  text: string;
  timestamp: string;
}

export interface BranchChatInquiry {
  id: string;
  sessionToken: string;
  customerName: string;
  customerPhone?: string;
  locationId: string;
  locationName: string;
  counterName?: string;
  fabricId?: string;
  fabricCode?: string;
  fabricName?: string;
  fabricColor?: string;
  fabricPrice?: number;
  fabricImageUrl?: string;
  status: 'pending_cashier' | 'cashier_replied' | 'resolved' | 'expired_deleted';
  hasCashierReplied: boolean;
  createdAt: string; // ISO
  expiresAt: string; // ISO (createdAt + autoDeleteHours)
  lastActivityAt: string;
  messages: BranchChatMessage[];
  unreadByCashierCount: number;
  unreadByCustomerCount: number;
}

export interface BranchChatSettings {
  enabled: boolean;
  autoDeleteUnrepliedHours: number; // default 24
  autoArchiveRepliedDays: number; // default 7
  notifyCashierOnPos: boolean;
  playSoundAlert: boolean;
  welcomeMessage: string;
  quickReplies: string[];
}

export interface BulkImageSettings {
  defaultMatchRule: 'exact_name' | 'sku_code' | 'barcode' | 'smart_cascade';
  overwriteExistingImages: boolean;
  normalizeSpecialChars: boolean;
  caseSensitive: boolean;
  autoCompressImages: boolean;
  maxImageDimension: number; // e.g. 800
  compressionQuality: number; // e.g. 0.82
  matchByPartialWords: boolean;
  allowDragDropFolder: boolean;
}

export interface NavbarKpiVisibilitySettings {
  enabled: boolean;
  salesVisibleRoles: UserRole[];
  returnsVisibleRoles: UserRole[];
  expensesVisibleRoles: UserRole[];
  profitVisibleRoles: UserRole[];
  cashFlowVisibleRoles: UserRole[];
  cashierSeesOnlyOwnRegister?: boolean;
}

export interface BranchPhoneContact {
  id: string;
  branchId?: string; // location id if linked
  branchName: string; // branch display name e.g. "Main Flagship Showroom"
  phoneNumber: string; // phone number e.g. "+1 (555) 234-8901"
  label?: string; // e.g. "Sales & Retail Inquiries", "Customer Care", "Wholesale Desk"
  isWhatsApp?: boolean; // toggle if active on WhatsApp
  isPrimary?: boolean; // primary number displayed in website header
}

export interface HappyCustomerStory {
  id: string;
  customerName: string;
  imageUrl: string;
  outfitType: string;
  quote: string;
  rating: number;
  branchOrCity?: string;
  date?: string;
  isFeatured?: boolean;
}

export interface WebCustomizerSettings {
  // Top Announcement Bar
  announcementBarEnabled: boolean;
  announcementText: string;
  announcementBgColor: string;
  announcementTextColor: string;
  announcementLinkText?: string;
  announcementLinkUrl?: string;

  // Header & Branding
  headerTitle: string;
  headerTagline: string;
  showStaffLoginButton: boolean;
  showContactPhone: boolean;
  showLocationShowrooms: boolean;
  headerBgColor: string;
  websiteLogoUrl?: string; // Custom header logo for customer website
  faviconUrl?: string; // Browser tab icon (favicon)

  // Multi-Branch Phone Numbers Directory
  branchPhoneContacts?: BranchPhoneContact[];

  // Hero Section
  heroEnabled: boolean;
  heroHeadline: string;
  heroSubheadline: string;
  heroBadgeText: string;
  heroBgGradientStart: string;
  heroBgGradientEnd: string;
  heroCtaButtonText: string;
  heroCtaLinkUrl?: string;
  heroImageUrl?: string;

  // Value Badges (4 trust indicators)
  badge1Text: string;
  badge2Text: string;
  badge3Text: string;
  badge4Text: string;

  // Flash Offers & Deals Section
  offersBannerEnabled: boolean;
  offersBannerTitle: string;
  offersBannerSubtitle: string;
  offersDiscountTag: string;
  offersExpiryNote: string;
  offersBgColor: string;

  // Happy Customers & Real Patron Showcase
  happyCustomersEnabled?: boolean;
  happyCustomersTitle?: string;
  happyCustomersSubtitle?: string;
  happyCustomersBadgeText?: string;
  happyCustomers?: HappyCustomerStory[];
  happyCustomersShowRating?: boolean;
  happyCustomersShowBranch?: boolean;
  happyCustomersEnableWhatsAppShare?: boolean;

  // Product Catalog Display Options
  catalogTitle: string;
  catalogSubtitle: string;
  showStockBadges: boolean;
  showDiscountBadges: boolean;
  showPricePerMeter: boolean;
  enableWhatsAppInquiries: boolean;
  whatsAppButtonText: string;

  // Footer & Social Links
  footerBrandTitle?: string;
  footerAboutText: string;
  footerTaxRegistrationNote?: string;
  footerAddress?: string;
  footerPhone?: string;
  footerEmail?: string;
  footerBranchesTitle?: string;
  footerShowBranches?: boolean;
  footerStaffLoginTitle?: string;
  footerStaffLoginSubtitle?: string;
  footerWorkingHoursTitle?: string;
  footerWorkingHours?: string;
  footerServicesNote?: string;
  footerCopyrightText: string;
  footerBottomNote?: string;
  footerBgColor?: string;
  footerTextColor?: string;
  showFooterStaffLogin?: boolean; // Toggle display of staff login in footer
  socialFacebookUrl?: string;
  socialInstagramUrl?: string;
  socialWhatsAppNumber?: string;
  socialTwitterUrl?: string;
  socialYoutubeUrl?: string;
}

export type AppThemeMode = 'light' | 'dark' | 'system';

export interface ReceiptColumnSettings {
  showName: boolean; // Item Name / Fabric Title
  showCode: boolean; // SKU / Fabric Code
  showQty: boolean; // Quantity / Meters
  showRate: boolean; // Unit Price / Rate per meter
  showDiscount: boolean; // Discount / Line disc
  showTax: boolean; // Tax / GST rate or amount
  showGrossTotal: boolean; // Gross line amount (qty * rate)
  showNetTotal: boolean; // Net amount payable
  realignOnExtraColumns?: boolean; // When multiple extra columns are enabled, auto realign into proportional stacked layout
}

export interface LoyaltySettings {
  enabled: boolean;
  pointsPerSpend: number; // e.g. 1 point for every 100 spent (or 10)
  currencyPerPoint: number; // e.g. 1 point = 1 currency unit discount (e.g. 1.0)
  minPointsToRedeem: number; // e.g. 50 points
  maxDiscountPercentPerBill: number; // e.g. 20% of bill total
  walkInLoyaltyRequiresPhoneOnly?: boolean; // Walk-in customers no need name, but phone must for loyalty
}

// -------------------------------------------------------------
// Dummy Admin & Audit Masking Configuration
// -------------------------------------------------------------
export interface DummyAdminSettings {
  enabled: boolean;
  username: string;
  password?: string;
  pin: string;
  name: string;
  salesVisibilityPercentage: number; // e.g. 45 or 50 (shows 4 to 5 out of 10 sales)
  maskReportsRevenue: boolean; // Proportionally masks totals in reports so metrics align with visible sales
  assignedLocationId?: string;
}

// -------------------------------------------------------------
// Barcode Secret Price Cipher (Cost Code Encryption)
// -------------------------------------------------------------
export interface BarcodeCipherSettings {
  enabled: boolean;
  targetPrice: 'cost_price' | 'wholesale_price' | 'retail_price';
  presetWord: string; // 'BLACKSMITH' | 'GODHELPUSX' | 'MONEYTALKS' | 'PRAYTOJESU' | 'CUSTOM'
  
  // Organization and Barcode generation config (from system settings)
  organizationNameInBarcode?: string; // e.g. "ROYAL SILK"
  barcodeLength?: number; // e.g. 8
  barcodeStartingPoint?: string; // e.g. "10000000"
  
  // Feature Toggles
  enableOrganizationName?: boolean;
  enableEmptyPriceLetter?: boolean;
  enableSerialNumber?: boolean;
  enablePriceCode?: boolean;
  enableProductName?: boolean;
  repeatHandling?: boolean;

  // 10 unique letters for digits 0-9
  digit0: string; // e.g. 'X' or 'H'
  digit1: string; // e.g. 'C' or 'B'
  digit2: string; // e.g. 'Y' or 'L'
  digit3: string; // e.g. 'B' or 'A'
  digit4: string; // e.g. 'E' or 'C'
  digit5: string; // e.g. 'R' or 'K'
  digit6: string; // e.g. 'L' or 'S'
  digit7: string; // e.g. 'A' or 'M'
  digit8: string; // e.g. 'N' or 'I'
  digit9: string; // e.g. 'D' or 'T'

  // Unique letters for repeating digits (Price Code Repeat Handling)
  repeatChar1: string; // Letter for 2nd Repeating Digit (e.g. 55 -> 'P' or 'X')
  repeatChar2: string; // Letter for 3rd Repeating Digit (e.g. 555 -> 'J' or 'Y')
  repeatChar3: string; // 3rd duplicate backup (e.g. 'Z')
  repeatLoopingPattern?: 'loop_2nd_3rd' | 'hold_3rd' | 'revert_base' | 'empty_letter';
  loopPattern?: 'loop_2nd_3rd' | 'hold_3rd' | 'empty_letter' | 'base_digit';
  repeatRule: 'consecutive_only' | 'all_repeats';

  // Empty place letter configuration
  emptyPlaceLetter?: string; // Letter for Empty Digit (e.g. 'S')
  emptyLetter?: string; // Alias for Empty Digit (e.g. 'S')

  // Prefix, Suffix & Formatting
  prefix: string; // e.g. '' or 'S' or '['
  suffix: string; // e.g. '' or 'K' or ']'
  displayFormat: 'code_label' | 'cipher_only' | 'cp_label' | 'secret_tag'; // 'CODE: {CIPHER}', '{CIPHER}', 'CP: {CIPHER}', '* {CIPHER} *'
  rounding: 'exact' | 'round_whole';
  includeDecimal: boolean;
}

// -------------------------------------------------------------
// Industrial Barcode & Label Hardware Configuration
// -------------------------------------------------------------
export interface IndustrialBarcodeSettings {
  labelPreset: 'tag_50x25' | 'swatch_60x40' | 'bale_100x60' | 'tag_38x25' | 'tag_50x35' | 'sheet_a4_24' | 'custom';
  customWidthMm: number;
  customHeightMm: number;
  columnsCount: 1 | 2 | 3;
  horizontalGapMm: number;
  verticalGapMm: number;

  // Pre-print live adjust dimensions & typography
  pageWidthMm?: number; // e.g. 112
  pageHeightMm?: number; // e.g. 24.5
  priceFontSize?: number; // e.g. 4
  barcodeHeightMm: number; // e.g. 8
  codeFontSize?: number; // e.g. 3.2
  nameFontSize?: number; // e.g. 2.5
  pcodeFontSize?: number; // e.g. 3
  bnameFontSize?: number; // e.g. 1.8
  labelPaddingMm?: number; // e.g. 2
  printStyleName?: string; // e.g. 'Zebra3'

  printerDpi: 203 | 300 | 600;
  darknessBurn: number; // 1 to 15
  printSpeedIps: 2 | 3 | 4 | 5 | 6;
  sensorType: 'gap_notch' | 'black_mark' | 'continuous';
  printerProtocol: 'direct_thermal' | 'thermal_transfer' | 'generic_graphics' | 'zpl' | 'tspl';

  symbology: 'code128' | 'ean13' | 'code39' | 'qr_code';
  barcodeLineWidth: 'thin' | 'medium' | 'thick';
  showHumanReadableText: boolean;
  humanTextPosition: 'below' | 'above' | 'hidden';

  defaultShowStoreName: boolean;
  defaultShowItemName: boolean;
  defaultShowItemCode: boolean;
  defaultShowCategory: boolean;
  defaultShowWidth: boolean;
  defaultShowColor: boolean;
  defaultShowRollBatch: boolean;
  defaultShowHsnCode: boolean;
  defaultShowRetailPrice: boolean;
  defaultShowPriceCipher: boolean;
  borderStyle: 'none' | 'solid_hairline' | 'dashed';

  // Element Layout Placement (What thing goes on which side)
  orgNamePosition?: 'left_vertical' | 'top_header' | 'right_vertical' | 'bottom' | 'hidden';
  pricePosition?: 'top_large' | 'bottom_row' | 'right_vertical' | 'hidden';
  cipherPosition?: 'right_vertical' | 'left_vertical' | 'beside_code' | 'bottom' | 'top_badge' | 'hidden';
  namePosition?: 'bottom' | 'top' | 'hidden';
}

// -------------------------------------------------------------
// Multi-Role & Access Control (RBAC)
// -------------------------------------------------------------
export type UserRole =
  | 'super_admin'
  | 'branch_admin'
  | 'store_manager'
  | 'cashier'
  | 'accountant'
  | 'wholesale_manager'
  | 'inventory_manager'
  | 'cutting_master'
  | 'tailor_master'
  | 'auditor'
  | 'staff';

export interface RolePermissions {
  canAccessPos: boolean;
  canApplyDiscounts: boolean;
  canViewCostPrices: boolean;
  canManageInventory: boolean;
  canPrintBarcodes: boolean;
  canTransferStock: boolean;
  canManageVendors: boolean;
  canAccessAccounting: boolean;
  canManageWholesale: boolean;
  canAccessStorefront: boolean;
  canViewReports: boolean;
  canManageSettings: boolean;
  canManageStaffAndRoles: boolean;
  canExportOrResetDb: boolean;

  // Modern Operational Capabilities
  canAccessDayClosing?: boolean;
  canManageCustomerCredit?: boolean;
  canManageRemnants?: boolean;
  canManageInwardPO?: boolean;
  canManageTailoring?: boolean;
  canManageMultiPricing?: boolean;
  canOverridePrices?: boolean;
  canVoidReceipts?: boolean;

  // Web & Storefront Management
  canManageWebCustomizer?: boolean;
  canSetWebOffersFromPos?: boolean;

  // Advanced Admin Controls & Auditing
  canManageBulkImages?: boolean;
  canEditSales?: boolean;
  canApproveSaleEdits?: boolean;
  canManageBillTracking?: boolean;
  canViewAuditLogs?: boolean;
  canConfigureDummyAdmin?: boolean;
  canManageLocations?: boolean;
  canManagePrinters?: boolean;

  // Enhanced Textile & Financial Controls
  canManageMasterCatalogs?: boolean;
  canAccessPettyCash?: boolean;
  canManageCheques?: boolean;
  canManageHandExchange?: boolean;
  canDeleteInventoryRolls?: boolean;
  canReopenClosedShift?: boolean;
  canManageLoyalty?: boolean;
  canExportData?: boolean;
  canManageBarcodeCipher?: boolean;
  // Granular Sub-Feature Matrix Map (e.g. "pos:returns", "pos:bill_tracking")
  moduleFeatures?: Record<string, boolean>;
  canProcessReturns?: boolean;
  canTrackBills?: boolean;
}

export interface ModuleFeatureDefinition {
  id: string;
  key: string;
  label: string;
  description: string;
  category: string;
  actionKind?: 'view' | 'action' | 'admin';
}

export interface ModuleFeatureGroup {
  moduleId: ActiveTab;
  moduleName: string;
  badge: string;
  description: string;
  features: ModuleFeatureDefinition[];
}

export interface StaffUser {
  id: string;
  name: string;
  username: string;
  password?: string;
  passwordHash?: string;
  role: UserRole;
  pin?: string;
  pinHash?: string;
  credentialSalt?: string;
  authUid?: string;
  assignedLocationId?: string; // 'all' or specific location ID (e.g. 'loc_main', 'loc_boutique', 'loc_warehouse')
  email?: string;
  phone?: string;
  avatar?: string;
  active: boolean;
  isDummyAdmin?: boolean; // When true, masks sales volume to configured ratio (e.g. 4-5 out of 10) while preserving real database records
  allowedModules?: ActiveTab[]; // Granular per-user enabled modules/tabs (if not defined, uses role permissions)
  allowedSettingsTabs?: string[]; // Granular per-user settings tabs access
  customFeatureOverrides?: Record<string, boolean>; // Granular per-user sub-feature toggles (e.g. { 'pos:returns': false, 'pos:bill_tracking': true })
  customPermissions?: Partial<RolePermissions>; // Granular per-user permission overrides
  shiftTiming?: string; // e.g. "Morning: 09:00 - 18:00"
  createdAt: string;
  lastLogin?: string;
  sessionVersion?: number;
  isStaged?: boolean; // When created by dummy admin awaiting Super Admin approval
  stagedStatus?: 'pending' | 'approved' | 'rejected';
}

export interface StaffPrivateCredentialRecord {
  staffId: string;
  username: string;
  passwordHash?: string;
  pinHash?: string;
  credentialSalt: string;
  updatedAt: string;
}

export interface DummyPendingApproval {
  id: string;
  createdAt: string;
  actionType: 'create_user' | 'update_settings' | 'update_user' | 'delete_user' | 'general_change';
  title: string;
  description: string;
  targetId?: string;
  payload: any;
  status: 'pending' | 'approved' | 'rejected';
  submittedBy: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

// -------------------------------------------------------------
// Common Hardware Printers
// -------------------------------------------------------------
export interface PrinterModel {
  id: string;
  name: string;
  brand: 'Epson' | 'Star Micronics' | 'Xprinter' | 'Zebra' | 'TSC' | 'Generic / Laser';
  category: 'receipt_thermal' | 'barcode_label' | 'laser_sheet';
  paperWidthMm: number;
  paperHeightMm?: number;
  dpi: number;
  emulation: 'ESC/POS' | 'Star Line' | 'ZPL / EPL' | 'TSPL' | 'Standard GDI';
  description: string;
  connectionTypes: ('USB' | 'Bluetooth' | 'Ethernet / LAN' | 'Browser Dialog')[];
  recommendedFor: string;
}

// -------------------------------------------------------------
// Receipt Part Styling, Visibility & Font-Weight Levels
// -------------------------------------------------------------
export type ReceiptFontWeightLevel = 'normal' | 'medium' | 'bold' | 'extra_bold';

export interface ReceiptPartPreference {
  visible: boolean;
  fontWeight: ReceiptFontWeightLevel;
}

export type ReceiptPartKey =
  | 'storeName'
  | 'storeTagline'
  | 'storeAddress'
  | 'storeContact'
  | 'storeGstin'
  | 'receiptTitle'
  | 'welcomeMessage'
  | 'invoiceNumber'
  | 'invoiceDate'
  | 'counterAndCashier'
  | 'paymentMethod'
  | 'customerDetails'
  | 'customerTaxId'
  | 'tableHeaders'
  | 'itemNames'
  | 'itemCodes'
  | 'itemQuantities'
  | 'itemRates'
  | 'itemDiscounts'
  | 'itemNetTotals'
  | 'subtotalRow'
  | 'itemDiscountSummary'
  | 'billDiscountRow'
  | 'totalSavedRow'
  | 'totalSavedBadge'
  | 'taxBreakup'
  | 'grandTotal'
  | 'paidAndChange'
  | 'barcodeQr'
  | 'returnPolicy'
  | 'thankYouNote';

// -------------------------------------------------------------
// Receipt Typography & Custom Font Upload Engine
// -------------------------------------------------------------
export type ReceiptFontSource = 'preset' | 'custom' | 'system';

export interface CustomUploadedFont {
  id: string;
  name: string; // e.g. "Royal Heritage Serif"
  family: string; // CSS family name e.g. "RoyalHeritageSerif_custom"
  fileName: string; // e.g. "PlayfairDisplay-Bold.ttf"
  dataUrl: string; // Base64 data URI (data:font/woff2;base64,... or data:font/truetype;base64,...)
  format: 'truetype' | 'opentype' | 'woff' | 'woff2';
  uploadedAt: number;
  fileSizeBytes: number;
}

export interface ReceiptElementFontSettings {
  fontFamily: string; // e.g. 'Playfair Display', 'Cinzel', 'Great Vibes', or custom family
  fontSource: ReceiptFontSource;
  customFontId?: string;
  fontSizePercent?: number; // e.g. 100, 115, 130, 150, 180, 200
  fontWeight?: 'normal' | '500' | '600' | 'bold' | 'extra_bold';
  letterSpacing?: string; // e.g. '0px', '0.5px', '1px', '2px', '3px'
  textTransform?: 'uppercase' | 'capitalize' | 'none' | 'lowercase';
  fontStyle?: 'normal' | 'italic';
}

// -------------------------------------------------------------
// Invoice & Receipt Header Customization Settings
// -------------------------------------------------------------
export interface InvoiceHeaderSettings {
  invoiceTitle: string; // e.g. "TAX INVOICE", "RETAIL CASH MEMO", "ORIGINAL FOR RECIPIENT"
  subTitle?: string; // e.g. "Authorized Fine Textiles & Luxury Fabrics Retailer"
  headerLine1?: string; // e.g. "Corporate ID: C-17111-2018 • Business Lic: BL-02-001239"
  headerLine2?: string; // e.g. "Division: Commercial • Trade Lic: 2026/TX/9182"
  websiteOrSocial?: string; // e.g. "www.royalsilkmills.com • IG: @royalsilkmills"
  headerAlignment: 'center' | 'left' | 'split'; // Layout alignment
  headerBorderBottom: 'solid' | 'dashed' | 'double' | 'none'; // Divider style
  showLogo: boolean;
  showBusinessName: boolean;
  showTagline: boolean;
  showBranchAddress: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showGstin: boolean;
  showCashierName: boolean;
  showTerminalOrCounter: boolean;
  showCustomerDetails: boolean;
  showCustomerGstin: boolean;
  showReturnPolicyNote: boolean;
  returnPolicyNote: string; // e.g. "Fabric once cut from bolt cannot be returned or refunded. Defective material claims within 7 days."
  customWelcomeMessage?: string; // e.g. "*** WELCOME TO ROYAL SILK MILLS ***"
  thankYouMessage?: string; // e.g. "*** THANK YOU FOR SHOPPING WITH US • VISIT AGAIN ***"
  invoiceNumberLabel?: string; // e.g. "Bill No", "Invoice #", "Cash Memo #", "Tax Invoice #"
  dateLabel?: string; // e.g. "Date", "Billing Date", "Issue Date"

  // Custom typography for Store and Branch names
  orgNameFont?: ReceiptElementFontSettings;
  branchNameFont?: ReceiptElementFontSettings;
  receiptTitleFont?: ReceiptElementFontSettings;
}

// -------------------------------------------------------------
// Return To Vendor (RTV) / Purchase Return & Debit Note System
// -------------------------------------------------------------
export type VendorReturnReason =
  | 'manufacturing_defect'
  | 'color_bleeding'
  | 'damaged_in_transit'
  | 'off_spec_gsm_width'
  | 'off_spec_gsm'
  | 'excess_unsold_stock'
  | 'excess_consignment_return'
  | 'wrong_item_supplied'
  | 'wrong_item'
  | 'short_shipment'
  | 'other';

export interface VendorReturnItem {
  id?: string;
  fabricId: string;
  fabricName: string;
  fabricCode?: string;
  fabricSku?: string;
  category?: string;
  metersOrUnits: number;
  unit: string;
  costPrice?: number;
  unitCostPrice?: number;
  returnReason: VendorReturnReason;
  reasonNotes?: string;
  defectNotes?: string;
  totalDebitAmount: number;
}

export interface VendorReturn {
  id: string;
  returnNumber: string; // e.g. "RTV-2026-001"
  debitNoteNumber: string; // e.g. "DN-2026-001"
  supplierId: string;
  supplierName: string;
  date: string;
  locationId: string;
  locationName: string;
  purchaseOrderId?: string;
  originalBillNumber?: string;
  items: VendorReturnItem[];
  totalMeters?: number;
  subtotal: number;
  taxAdjustment: number;
  totalDebitAmount: number;
  status: 'draft' | 'dispatched' | 'acknowledged_by_vendor' | 'settled';
  settlementType: 'debit_note_payable_deduction' | 'bank_refund' | 'replacement_stock';
  transporterName?: string;
  trackingOrDocketNumber?: string;
  notes?: string;
  createdBy: string;
}

// -------------------------------------------------------------
// Advanced Feature Modules & Operations Configuration
// -------------------------------------------------------------
export interface StoreFeatureModules {
  // Navigation Tabs & Core Business Modules (Toggleable)
  enablePos?: boolean; // POS Billing Terminal
  enableInventory?: boolean; // Inventory Management & Catalog
  enableBarcodes?: boolean; // Barcode Generator & Label Printing
  enableRemnants?: boolean; // Fabric Remnants Clearance
  enableCustomerCredit?: boolean; // Customer Credit Ledger & Khatabook
  enablePurchaseOrders?: boolean; // Inward PO & GRN Inspection
  enableInwardPO?: boolean; // Compatibility alias
  enableTailoring?: boolean; // Custom Tailoring & Stitching
  enableDayClosingZReport?: boolean; // Day-End Cashier Handover & Z-Report
  enableBranchTransfers?: boolean; // Inter-Branch Stock Transfers
  enableStockTransfers?: boolean; // Compatibility alias
  enableVendors?: boolean; // Suppliers, Mills & Sourcing
  enableAccounting?: boolean; // Double-Entry Accounting & Ledgers
  enableWholesale?: boolean; // Wholesale B2B Orders & Tier Pricing
  enableStorefront?: boolean; // Digital Online Storefront
  enableWhatsapp?: boolean; // WhatsApp Automation & CRM
  enableReports?: boolean; // Executive Sales Reports
  enableAnalyse?: boolean; // Deep Analytics & BI Dashboard

  // Specialized Feature Sub-Modules
  enableBulkCsv?: boolean; // Bulk CSV Import & Export Engine
  enableBulkImages?: boolean; // AI/Barcode Bulk Image Matcher
  enableSameBarcodeMultiPrice?: boolean; // Multi-Price Variant Barcodes
  enableOverseasPricing?: boolean; // Overseas & Multi-Currency Pricing
  enableLoyaltyProgram?: boolean; // Customer Loyalty Points & Rewards
  enableActivityLogs?: boolean; // System Activity Audit Trail & Logs
  enablePettyCash?: boolean; // Petty Cash Register
  enableThermalPrinting?: boolean; // Thermal Receipt & Hardware Printing

  // 1. Fabric Remnant & Cut-Piece Clearance Parameters
  remnantThresholdMeters?: number; // e.g. 2.0m
  remnantDiscountPercent?: number; // e.g. 35%
  autoFlagRemnantOnCut?: boolean;
  remnantBarcodePrefix?: string; // "REM-"

  // 2. Customer Credit Ledger & Aging Accounts Parameters
  defaultCustomerCreditLimit?: number; // e.g. 10000
  defaultCreditPeriodDays?: number; // e.g. 30
  allowOverLimitCreditSale?: boolean;
  allowSalesExceedingLimit?: boolean;
  autoWhatsAppCreditReminder?: boolean;

  // 3. Purchase Orders (PO) & Goods Inwarding (GRN) Parameters
  requireGrnInspection?: boolean;
  autoGenerateRtvOnShortage?: boolean;
  poPrefix?: string; // "PO-"
  grnPrefix?: string; // "GRN-"

  // 4. Custom Tailoring & Stitching Job-Work Orders Parameters
  defaultTailoringLeadDays?: number; // e.g. 5
  defaultTailoringDeliveryDays?: number; // e.g. 5
  enableTrialFittingStage?: boolean;
  autoNotifyTailoringReady?: boolean;
  defaultStitchingCharges?: number; // e.g. 450

  // 5. Day-End Cashier Handover (Z-Report & Denominations) Parameters
  requireDenominationBreakdown?: boolean;
  requireManagerZReportApproval?: boolean;
  allowCashVarianceOverride?: boolean;
  maxAllowableCashVariance?: number;
  denominationsList?: number[]; // e.g. [2000, 500, 200, 100, 50, 20, 10, 5, 2, 1]

  // 6. Inter-Branch Stock Transfers & In-Transit Gatepass Parameters
  requireTransferVerification?: boolean;
  requireDestinationReceiptSignoff?: boolean;
  stnPrefix?: string;
  enableGatepassVerification?: boolean;

  // 7. Operations & Counter Protection Governance (Advanced Enterprise Modules)
  enableBlindCashCount?: boolean; // Cashier counts without seeing expected drawer cash
  requireManagerApprovalDiscount?: boolean; // Requires Manager/Admin PIN if discount exceeds threshold
  maxDiscountWithoutApproval?: number; // e.g. 10%
  requireManagerApprovalVoid?: boolean; // Requires Manager PIN to void/refund a sale
  enableSplitPayments?: boolean; // Pay across Cash + Card + UPI + Credit simultaneously
  enableLayawayAdvanceBooking?: boolean; // Advance booking with bolt meters reservation
  enableFabricShrinkageLoss?: boolean; // Bolt settlement & cutting wastage write-off
  enableInterBranchLookup?: boolean; // Live stock lookup across other showrooms from POS & Inventory
  enablePosToTailoringLink?: boolean; // 1-Click transfer from fabric cart line to tailoring job card
  enableTransferDiscrepancyResolution?: boolean; // In-transit shortage / dispute resolution on receive
  dummyAdminMaskOnlyCash?: boolean; // Mask only cash sales for audit, digital sales shown 100%
  dummyAdminHoneypotExport?: boolean; // Exports masked CSV for dummy admin accounts
  negativeStockAllowed?: boolean; // Store-wide policy: blocks negative stock unless explicitly enabled or manager-overridden
}

// -------------------------------------------------------------
// Module 1: Fabric Remnants / Cut Pieces
// -------------------------------------------------------------
export interface FabricRemnant {
  id: string;
  originalFabricId: string;
  fabricName: string;
  fabricCode: string;
  lengthMeters: number;
  originalRetailPricePerMeter: number;
  discountPercent: number;
  totalDiscountedPrice: number;
  barcode: string;
  status: 'available' | 'sold';
  locationId: string;
  createdAt: string;
  notes?: string;
}

// -------------------------------------------------------------
// Module 2: Customer Credit Ledger & Aging
// -------------------------------------------------------------
export interface CustomerCreditTransaction {
  id: string;
  customerId: string;
  date: string;
  type: 'sale_credit' | 'payment_received' | 'credit_note_return' | 'adjustment';
  amount: number;
  balanceAfter: number;
  saleId?: string;
  invoiceNumber?: string;
  returnNumber?: string;
  receiptNumber?: string;
  paymentMode?: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque';
  creditDueDate?: string; // Cash return date
  notes?: string;
  handledBy: string;
  // From - To Accounting Settlement Routing
  fromType?: string;
  fromDetails?: string;
  toType?: string;
  toDetails?: string;
  bankAccountId?: string;
}

export interface CustomerCreditAccount {
  customerId: string;
  customerName: string;
  customerPhone: string;
  creditLimit: number;
  creditPeriodDays: number;
  totalCreditSales: number;
  totalPaymentsReceived: number;
  outstandingBalance: number;
  isBlocked: boolean;
  lastPaymentDate?: string;
  lastPaymentAmount?: number;
  // Overdue tracking
  hasOverdueBills?: boolean;
  earliestOverdueDate?: string;
  overdueBillsCount?: number;
}

// -------------------------------------------------------------
// Module 3: Purchase Orders & Goods Received Notes (GRN)
// -------------------------------------------------------------
export interface InwardPurchaseOrderItem {
  id: string;
  fabricId?: string;
  fabricName: string;
  fabricCode?: string;
  barcode?: string;
  category: string;
  color?: string;
  orderedMeters: number;
  unitCostRate: number;
  taxPercent: number;
  lineTotal: number;
  receivedMeters?: number;
}

export interface InwardPurchaseOrder {
  id: string;
  poNumber: string; // e.g. "PO-2026-0042"
  supplierId: string;
  supplierName: string;
  locationId: string;
  date: string;
  expectedDeliveryDate?: string;
  items: InwardPurchaseOrderItem[];
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  status: 'draft' | 'issued' | 'placed' | 'partially_received' | 'fully_received' | 'cancelled';
  notes?: string;
  createdBy: string;
  totalOrderedMeters?: number;
  totalEstimatedCost?: number;
}

export interface GoodsReceivedNoteItem {
  id: string;
  poItemId?: string;
  fabricId?: string;
  fabricName: string;
  fabricCode?: string;
  barcode?: string;
  billedMeters: number;
  actualMetersReceived: number;
  shortageMeters: number;
  rejectedMeters: number;
  acceptedMeters: number;
  orderedQuantity?: number;
  receivedQuantity?: number;
  acceptedQuantity?: number;
  unitCostRate: number;
  unitCostPrice?: number;
  lineAcceptedAmount: number;
  fabricIdTarget?: string;
}

export interface GoodsReceivedNote {
  id: string;
  grnNumber: string; // e.g. "GRN-2026-018"
  purchaseOrderId?: string;
  poNumber?: string;
  supplierId: string;
  supplierName: string;
  locationId: string;
  date: string;
  receivedDate?: string;
  vendorInvoiceNumber?: string;
  supplierInvoiceNumber?: string;
  vendorInvoiceDate?: string;
  items: GoodsReceivedNoteItem[];
  totalAcceptedAmount: number;
  totalShortageMeters: number;
  totalBilledMeters?: number;
  totalReceivedMeters?: number;
  totalDiscrepancyValue?: number;
  generatedRtvId?: string;
  inspectedBy: string;
  status: 'draft' | 'verified_stocked';
  notes?: string;
}

// -------------------------------------------------------------
// Module 4: Tailoring & Stitching Job-Work Orders
// -------------------------------------------------------------
export type TailoringOrderStatus =
  | 'order_booked'
  | 'order_placed'
  | 'pattern_cutting'
  | 'fabric_cut'
  | 'stitching'
  | 'trial_ready'
  | 'trial_done'
  | 'finishing'
  | 'ironing_packing'
  | 'ready_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface TailoringMeasurement {
  chest?: string;
  waist?: string;
  hip?: string;
  length?: string;
  shoulder?: string;
  sleeveLength?: string;
  armhole?: string;
  neckFront?: string;
  neckBack?: string;
  bottomLength?: string;
  inseam?: string;
  thigh?: string;
  bottomFlare?: string;
  customNotes?: string;
}

export interface TailoringOrder {
  id: string;
  orderNumber: string; // e.g. "TLR-1049"
  customerId: string;
  customerName: string;
  customerPhone: string;
  garmentType: 'Men Suit' | 'Bespoke Tunic' | 'Shirt' | 'Trousers' | 'Blouse' | 'Evening Gown' | 'Dress' | 'Curtains/Drapes' | 'Alteration / Hemming' | 'Other' | string;
  assignedTailorName?: string;
  fabricProvidedByCustomer: boolean;
  storeFabricName?: string;
  storeFabricMeters?: number;
  bookingDate: string;
  trialDate?: string;
  deliveryDate: string;
  measurements: TailoringMeasurement;
  specialInstructions?: string;
  stitchingCharge: number;
  fabricCharge?: number;
  liningCharge?: number;
  materialCharge: number;
  actualMaterialCost?: number;
  fabricMetersConsumed?: number;
  materialUnitCostAtConsumption?: number;
  materialConsumedMovementId?: string;
  linkedFabricId?: string;
  linkedFabricVariantId?: string;
  linkedWarehouseLocationId?: string;
  wipJournalEntryId?: string;
  totalAmount: number;
  advancePaid: number;
  balanceDue: number;
  status: TailoringOrderStatus;
  locationId: string;
  takenBy: string;
}

// -------------------------------------------------------------
// Module 5: Day-End Cashier Handover (Z-Report)
// -------------------------------------------------------------
export interface DayClosingZReport {
  id: string;
  reportNumber: string; // e.g. "Z-2026-09-12-01"
  locationId: string;
  locationName: string;
  closedDate?: string;
  closedTime?: string;
  date?: string;
  timestamp?: string;
  cashierName: string;
  cashierUserId?: string;
  shift?: string;
  managerName?: string;
  
  // Sales Breakdown
  grossSales: number;
  totalGrossSales?: number;
  netSales: number;
  taxCollected: number;
  discountGiven: number;
  totalDiscountsGiven?: number;
  billsCount: number;
  totalInvoicesCount?: number;
  itemsSoldCount: number;
  totalRefundsAmount?: number;
  
  // Payment Mode Totals
  cashSalesExpected: number;
  totalCashSales?: number;
  cardSalesTotal: number;
  totalCardSales?: number;
  upiSalesTotal: number;
  totalUpiSales?: number;
  chequeSalesTotal: number;
  totalChequeSales?: number;
  creditUdharSalesTotal: number;
  totalCreditSales?: number;
  
  // Cash Drawer Movement
  openingFloat?: number;
  openingCashFloat?: number;
  cashInExpenses?: number; // petty cash out
  expectedCashInDrawer: number;
  actualCountedCash?: number;
  countedPhysicalCash?: number;
  varianceAmount?: number; // actual - expected
  cashVariance?: number;
  varianceReason?: string;
  
  // Physical Denominations
  denominations?: Record<number, number>; // e.g. { 2000: 0, 500: 12, 200: 8, 100: 25, ... }
  denominationBreakdown?: Record<string | number, number>;
  
  status: 'balanced' | 'surplus' | 'shortage';
  isSignedOff?: boolean;
  notes?: string;
}

// -------------------------------------------------------------
// Module 6: Inter-Branch Stock Transfers (STN)
// -------------------------------------------------------------
export type StockTransferStatus =
  | 'packed'
  | 'loaded_to_vehicle'
  | 'on_the_way'
  | 'handing_over'
  | 'confirmed_received'
  | 'cancelled'
  | 'dispatched'
  | 'in_transit'
  | 'received';

export interface StockTransferTimelineEvent {
  id: string;
  stage: StockTransferStatus;
  timestamp: string;
  performedBy: string;
  notes?: string;
  vehicleNumber?: string;
  driverName?: string;
  driverPhone?: string;
  destinationManagerName?: string;
}

export interface StockTransferDiscrepancy {
  itemId?: string;
  fabricId: string;
  fabricName: string;
  fabricCode: string;
  dispatchedMeters: number;
  receivedMeters: number;
  varianceMeters: number; // e.g. -1.5 for shortage, +1.0 for excess
  condition: 'good' | 'damaged' | 'shortage' | 'excess';
  varianceCost?: number;
  notes?: string;
}

export interface HardwareConfig {
  directEscPosEnabled: boolean;
  autoDrawerKickOnCash: boolean;
  drawerKickPin: 'pin2' | 'pin5';
  printerInterface: 'browser' | 'webusb' | 'webserial';
  paperWidth: '80mm' | '58mm';
  cutPaperAfterPrint: boolean;
  soundBuzzerOnPrint?: boolean;
}

export interface StockTransferItem {
  id?: string;
  fabricId: string;
  fabricName: string;
  fabricCode: string;
  rollId?: string;
  metersToTransfer?: number;
  metersTransferred?: number;
  rollsTransferredCount?: number;
  unitCostPrice?: number;
  dispatchedUnitCost?: number;
  metersReceived?: number;
  discrepancyMeters?: number;
  condition?: 'good' | 'damaged' | 'shortage' | 'excess';
}

export interface StockTransferNote {
  id: string;
  stnNumber: string; // e.g. "STN-2026-003"
  transferNumber?: string;
  fromLocationId?: string;
  fromLocationName?: string;
  sourceLocationId?: string;
  sourceLocationName?: string;
  toLocationId?: string;
  toLocationName?: string;
  destinationLocationId?: string;
  destinationLocationName?: string;
  dispatchDate?: string;
  date?: string;
  receivedDate?: string;
  items: StockTransferItem[];
  totalMeters: number;
  totalRolls?: number;
  status: StockTransferStatus;
  dispatchedBy?: string;
  dispatchedByStaffName?: string;
  receivedBy?: string;
  driverOrCourierName?: string;
  driverPhone?: string;
  vehicleNumber?: string;
  transporterDetails?: string;
  notes?: string;

  // Multi-stage milestone tracking metadata
  packedDate?: string;
  packedBy?: string;
  packageCount?: number;
  loadedDate?: string;
  loadedBy?: string;
  onWayDate?: string;
  handingOverDate?: string;
  handedOverBy?: string;

  // Destination Branch Manager Confirmation & Two-step verification
  destinationManagerConfirmed?: boolean;
  destinationManagerName?: string;
  destinationConfirmedDate?: string;
  destinationInspectionNotes?: string;
  receivingManagerPin?: string;
  discrepancies?: StockTransferDiscrepancy[];
  hasDiscrepancy?: boolean;
  totalVarianceMeters?: number;
  totalVarianceCost?: number;

  // Audit timeline tracking
  timeline?: StockTransferTimelineEvent[];
  // Atomic In-Transit ERP Lock Metadata
  inTransitDispatched?: boolean;
  inTransitDispatchedAt?: string;
  inTransitTotalCost?: number;
  receiptConfirmedAt?: string;
}

// -------------------------------------------------------------
// Offline Mode & IndexedDB Caching Architecture
// -------------------------------------------------------------
export type OfflineQueueActionType =
  | 'sale'
  | 'return'
  | 'customer_credit_payment'
  | 'stock_adjustment'
  | 'stock_transfer'
  | 'po_receive'
  | 'tailoring_consume'
  | 'stock_update'
  | 'customer_credit'
  | 'shift_record'
  | 'cash_transaction'
  | 'general';

export interface OfflineQueueItem {
  id: string;
  idempotencyKey?: string;
  actionType: OfflineQueueActionType;
  referenceId?: string;
  summary: string;
  payload: any;
  timestamp: string;
  status: 'pending' | 'syncing' | 'synced' | 'conflict' | 'failed';
  retries: number;
  errorMsg?: string;
  conflictReason?: string;
  serverConfirmedAt?: string;
  locationId?: string;
  cashierName?: string;
}

export interface LocalStorageEstimate {
  usageBytes: number;
  quotaBytes: number;
  usagePercent: number;
  isPersistent: boolean;
  indexedDBAvailable: boolean;
  cachedCollectionsCount: {
    sales: number;
    fabrics: number;
    images: number;
    customers: number;
    offlineQueue: number;
    activityLogs: number;
    shifts: number;
  };
}

// -------------------------------------------------------------
// Website Storefront Visitor & Product Activity Analytics
// -------------------------------------------------------------
export interface StorefrontProductViewStat {
  fabricId: string;
  fabricCode: string;
  fabricName: string;
  category: string;
  views: number;
  durationSeconds: number;
  inquiries: number;
  lastViewedAt: string;
}

export interface StorefrontVisitorSession {
  id: string;
  visitorId: string;
  isReturningVisitor: boolean;
  startedAt: string;
  lastActiveAt: string;
  durationSeconds: number;
  deviceType: 'mobile' | 'tablet' | 'desktop';
  entryMode: 'landing_page' | 'embedded_tab';
  isStaffPreview: boolean;
  totalProductViews: number;
  totalInquiries: number;
  productViews: Record<string, StorefrontProductViewStat>;
  categoriesBrowsed: string[];
  searchQueries: string[];
  offersFilterUsed: boolean;
}

// -------------------------------------------------------------
// Deferred Return Credit Vouchers (Scannable Cross-Branch Barcode)
// -------------------------------------------------------------
export interface ReturnVoucherItem {
  fabricId: string;
  fabricName: string;
  fabricCode: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  refundSubtotal: number;
  variantId?: string;
  variantColor?: string;
  variantSize?: string;
}

export interface ReturnVoucherRedemption {
  id: string;
  date: string;
  invoiceNumber: string;
  saleId?: string;
  redeemedAmount: number;
  redeemedAtLocationId: string;
  redeemedAtLocationName: string;
  cashierName: string;
  isCrossBranch: boolean;
}

export interface ReturnVoucher {
  id: string;
  voucherNumber: string; // Pattern: <BRANCHCODE>RV<YY><MM><DD><XXX> e.g. MFSRV261117001
  barcode: string;
  originLocationId: string;
  originLocationName: string;
  originBranchCode: string;
  originalSaleId?: string;
  originalInvoiceNumber?: string;
  isManualReturn?: boolean;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  reason?: string;
  notes?: string;
  returnedItems: ReturnVoucherItem[];
  totalCreditAmount: number;
  remainingBalance: number;
  status: 'active' | 'partially_redeemed' | 'redeemed' | 'voided' | 'expired';
  issuedAt: string;
  issuedDate: string;
  issuedBy: string;
  expiresAt?: string;
  returnRecordId?: string;
  redemptions: ReturnVoucherRedemption[];
}

// -------------------------------------------------------------
// Persisted System Alerts Database (Security, Float & Operational)
// -------------------------------------------------------------
export type SystemAlertSourceType = 'security' | 'float_discrepancy' | 'operational';

export type SystemAlertSeverity = 'critical' | 'warning' | 'upcoming' | 'info';

export type SystemAlertStatus = 'active' | 'resolved' | 'cleared';

export type SystemAlertCategory =
  | 'false_return_attempt'
  | 'fraud_scan_detected'
  | 'manual_stock_adjusted'
  | 'below_cost_sale'
  | 'below_cost_pricing'
  | 'float_discrepancy'
  | 'fast_moving_low_stock'
  | 'product_expiry'
  | 'vendor_payment_due'
  | 'customer_overdue'
  | 'cheque_received'
  | 'cheque_issued';

export interface SystemAlertRecord {
  id: string;
  sourceType: SystemAlertSourceType;
  category: SystemAlertCategory | string;
  severity: SystemAlertSeverity;
  status: SystemAlertStatus;
  title: string;
  summary: string;
  details?: string;
  locationId: string;
  locationName?: string;
  operatorId?: string;
  operatorName?: string;
  referenceId?: string;
  sourceRecordId?: string;
  metricPrimary?: string;
  metricSecondary?: string;
  daysDelta?: number;
  urgencyScore?: number;
  navTab?: ActiveTab;
  navSubTab?: string;
  navFilter?: string;
  navId?: string;
  signature?: string;
  createdAt: string;
  updatedAt: string;
  timestamp: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNotes?: string;
  clearedAt?: string;
  clearedBy?: string;
  metadata?: Record<string, any>;
}

export interface StoreAlertSettings {
  persistOperationalAlertsToDb: boolean;
  vendorDueLookaheadDays: number;
  chequeMaturityLookaheadDays: number;
  customerLongDueDays: number;
  expiryLookaheadDays?: number;
  blockExpiredPosSale?: boolean;
  autoResolveClearedStockAlerts?: boolean;
}





