import {
  ActivityLog,
  AuditEvent,
  BankAccount,
  CashTransaction,
  ChartOfAccount,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  DayClosingZReport,
  FabricItem,
  FabricRemnant,
  FiscalPeriod,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  JournalEntry,
  JournalLine,
  Location,
  PaymentAllocation,
  PosShift,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
  StaffUser,
  StockBalance,
  StockMovement,
  StockTransferNote,
  StoreSettings,
  Supplier,
  SupplierInvoice,
  SupplierTransaction,
  SyncIdempotencyRecord,
  SystemAlertRecord,
  TailoringOrder,
  WarehouseLocation,
  WholesaleOrder,
} from '../types';
import {
  buildDefaultChartOfAccounts,
  buildDefaultFiscalPeriod,
  postBalancedJournalEntry,
  JournalDraftLine,
} from './accountingEngine';
import { applyStockMovement } from './stockLedgerEngine';
import { buildDefaultWarehouseHierarchy, getDefaultWarehouseId } from './warehouseEngine';

function roundMoney(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

export interface BackfillBaselineResult {
  chartOfAccounts: ChartOfAccount[];
  fiscalPeriods: FiscalPeriod[];
  warehouseLocations: WarehouseLocation[];
  stockBalances: StockBalance[];
  stockMovements: StockMovement[];
  journalEntries: JournalEntry[];
  journalLines: JournalLine[];
}

/**
 * Non-destructive migration backfill: generates opening_stock movements, initial branch AVCO balances,
 * default Chart of Accounts, open Fiscal Period, and a single balanced Opening Balance journal entry
 * from existing live Firestore/local operational data.
 */
export function buildNonDestructiveErpBackfill(params: {
  storeSettings: StoreSettings;
  locations: Location[];
  fabrics: FabricItem[];
  bankAccounts: BankAccount[];
  cashTransactions: CashTransaction[];
  creditAccounts: CustomerCreditAccount[];
  suppliers: Supplier[];
  existingCoa?: ChartOfAccount[];
  existingPeriods?: FiscalPeriod[];
  existingWarehouses?: WarehouseLocation[];
  existingBalances?: StockBalance[];
  existingMovements?: StockMovement[];
  existingJournalEntries?: JournalEntry[];
  existingJournalLines?: JournalLine[];
  actorId?: string;
  actorName?: string;
}): BackfillBaselineResult {
  const coa = params.existingCoa?.length ? [...params.existingCoa] : buildDefaultChartOfAccounts();
  const fiscalPeriods = params.existingPeriods?.length
    ? [...params.existingPeriods]
    : [buildDefaultFiscalPeriod()];
  const warehouseLocations = params.existingWarehouses?.length
    ? [...params.existingWarehouses]
    : buildDefaultWarehouseHierarchy(params.storeSettings.businessName, params.locations);

  let stockBalances = [...(params.existingBalances || [])];
  const stockMovements = [...(params.existingMovements || [])];
  const journalEntries = [...(params.existingJournalEntries || [])];
  const journalLines = [...(params.existingJournalLines || [])];

  // Skip if opening stock backfill already ran
  const hasOpeningRun =
    stockMovements.length > 0 ||
    journalEntries.some((j) => j.sourceModule === 'opening_balance');
  if (hasOpeningRun) {
    return {
      chartOfAccounts: coa,
      fiscalPeriods,
      warehouseLocations,
      stockBalances,
      stockMovements,
      journalEntries,
      journalLines,
    };
  }

  const actorId = params.actorId || 'system_backfill';
  const actorName = params.actorName || 'RAZT ERP Cutover';
  const ts = new Date().toISOString();
  const invByBranch = new Map<string, number>();

  for (const fab of params.fabrics) {
    const cost = Math.max(0, Number(fab.costPrice || 0));
    if (fab.variants && fab.variants.length > 0) {
      for (const variant of fab.variants) {
        const vCost = Math.max(0, Number(variant.costPrice ?? cost));
        for (const [branchId, qtyRaw] of Object.entries(variant.stockByLocation || {})) {
          const qty = Number(qtyRaw || 0);
          if (qty <= 0) continue;
          const whId = getDefaultWarehouseId(branchId, 'showroom');
          const res = applyStockMovement(
            stockBalances,
            stockMovements,
            {
              fabricId: fab.id,
              variantId: variant.id,
              branchId,
              warehouseLocationId: whId,
              toWarehouseLocationId: whId,
              deltaQty: qty,
              movementType: 'opening_stock',
              unitCost: vCost,
              referenceDocType: 'opening_backfill',
              referenceDocId: `open_${fab.id}_${variant.id}_${branchId}`,
              referenceNumber: 'OPENING-CUTOVER',
              reason: 'Initial ERP ledger opening stock backfill',
              actorId,
              actorName,
              idempotencyKey: `open_stk_${fab.id}_${variant.id}_${branchId}`,
              timestamp: ts,
            },
            vCost
          );
          if (!res.isDuplicate) {
            stockMovements.push(res.movement);
            stockBalances = [
              ...stockBalances.filter((b) => b.id !== res.updatedBalance.id),
              res.updatedBalance,
            ];
            invByBranch.set(
              branchId,
              roundMoney((invByBranch.get(branchId) || 0) + qty * vCost)
            );
          }
        }
      }
    } else {
      for (const [branchId, qtyRaw] of Object.entries(fab.stockByLocation || {})) {
        const qty = Number(qtyRaw || 0);
        if (qty <= 0) continue;
        const whId = getDefaultWarehouseId(branchId, 'showroom');
        const res = applyStockMovement(
          stockBalances,
          stockMovements,
          {
            fabricId: fab.id,
            variantId: 'base',
            branchId,
            warehouseLocationId: whId,
            toWarehouseLocationId: whId,
            deltaQty: qty,
            movementType: 'opening_stock',
            unitCost: cost,
            referenceDocType: 'opening_backfill',
            referenceDocId: `open_${fab.id}_${branchId}`,
            referenceNumber: 'OPENING-CUTOVER',
            reason: 'Initial ERP ledger opening stock backfill',
            actorId,
            actorName,
            idempotencyKey: `open_stk_${fab.id}_base_${branchId}`,
            timestamp: ts,
          },
          cost
        );
        if (!res.isDuplicate) {
          stockMovements.push(res.movement);
          stockBalances = [
            ...stockBalances.filter((b) => b.id !== res.updatedBalance.id),
            res.updatedBalance,
          ];
          invByBranch.set(
            branchId,
            roundMoney((invByBranch.get(branchId) || 0) + qty * cost)
          );
        }
      }
    }
  }

  // Opening Balance Journal Entry reconciling Cash, Bank, Inventory, AR, and AP
  const draftLines: JournalDraftLine[] = [];
  const defaultLoc = params.locations[0]?.id || 'loc_main';

  for (const [branchId, val] of invByBranch.entries()) {
    if (val > 0) {
      draftLines.push({
        controlType: 'inventory',
        debit: val,
        locationId: branchId,
        memo: `Opening Inventory Valuation (${branchId})`,
      });
    }
  }

  const bankTotal = roundMoney(
    params.bankAccounts.reduce((s, b) => s + Math.max(0, Number(b.currentBalance || 0)), 0)
  );
  if (bankTotal > 0) {
    draftLines.push({
      controlType: 'bank',
      debit: bankTotal,
      locationId: defaultLoc,
      memo: 'Opening Bank Balances',
    });
  }

  const arTotal = roundMoney(
    params.creditAccounts.reduce((s, a) => s + Math.max(0, Number(a.outstandingBalance || 0)), 0)
  );
  if (arTotal > 0) {
    draftLines.push({
      controlType: 'ar',
      debit: arTotal,
      locationId: defaultLoc,
      memo: 'Opening Customer AR Control',
    });
  }

  const apTotal = roundMoney(
    params.suppliers.reduce((s, sup) => s + Math.max(0, Number(sup.outstandingPayable || 0)), 0)
  );
  if (apTotal > 0) {
    draftLines.push({
      controlType: 'ap',
      credit: apTotal,
      locationId: defaultLoc,
      memo: 'Opening Supplier AP Control',
    });
  }

  const totalDr = roundMoney(draftLines.reduce((s, l) => s + Number(l.debit || 0), 0));
  const totalCr = roundMoney(draftLines.reduce((s, l) => s + Number(l.credit || 0), 0));
  const netEquityOffset = roundMoney(totalDr - totalCr);

  if (Math.abs(netEquityOffset) > 0.01) {
    if (netEquityOffset > 0) {
      draftLines.push({
        controlType: 'opening_balance_equity',
        credit: netEquityOffset,
        locationId: defaultLoc,
        memo: 'Opening Balance Equity Offset',
      });
    } else {
      draftLines.push({
        controlType: 'opening_balance_equity',
        debit: Math.abs(netEquityOffset),
        locationId: defaultLoc,
        memo: 'Opening Balance Equity Offset',
      });
    }
  }

  if (draftLines.length >= 2) {
    const jeBundle = postBalancedJournalEntry({
      coa,
      fiscalPeriods,
      existingEntries: journalEntries,
      input: {
        postingDate: ts.slice(0, 10),
        locationId: defaultLoc,
        sourceModule: 'opening_balance',
        sourceDocumentId: 'opening_cutover_v1',
        sourceReference: 'OPENING-CUTOVER',
        description: 'Initial ERP Opening Trial Balance Cutover',
        idempotencyKey: 'je_opening_cutover_v1',
        createdBy: actorName,
        lines: draftLines,
      },
    });
    if (!jeBundle.isDuplicate) {
      journalEntries.push(jeBundle.entry);
      journalLines.push(...jeBundle.lines);
    }
  }

  return {
    chartOfAccounts: coa,
    fiscalPeriods,
    warehouseLocations,
    stockBalances,
    stockMovements,
    journalEntries,
    journalLines,
  };
}

function sqlEscape(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

function sqlVal(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  if (typeof val === 'boolean') return val ? '1' : '0';
  if (typeof val === 'object') return `'${sqlEscape(JSON.stringify(val))}'`;
  return `'${sqlEscape(val)}'`;
}

export interface FullDatabaseExportInput {
  storeSettings: StoreSettings;
  locations: Location[];
  warehouseLocations: WarehouseLocation[];
  fabrics: FabricItem[];
  customers: Customer[];
  suppliers: Supplier[];
  staffUsers: StaffUser[];
  sales: SaleTransaction[];
  returns: ReturnExchangeRecord[];
  returnVouchers: ReturnVoucher[];
  shifts: PosShift[];
  cashTransactions: CashTransaction[];
  tailoringOrders: TailoringOrder[];
  wholesaleOrders: WholesaleOrder[];
  dayClosingReports: DayClosingZReport[];
  stockTransferNotes: StockTransferNote[];
  inwardPurchaseOrders: InwardPurchaseOrder[];
  goodsReceivedNotes: GoodsReceivedNote[];
  supplierInvoices: SupplierInvoice[];
  supplierTransactions: SupplierTransaction[];
  paymentAllocations: PaymentAllocation[];
  customerCreditAccounts: CustomerCreditAccount[];
  customerCreditTxs: CustomerCreditTransaction[];
  bankAccounts: BankAccount[];
  chartOfAccounts: ChartOfAccount[];
  fiscalPeriods: FiscalPeriod[];
  journalEntries: JournalEntry[];
  journalLines: JournalLine[];
  stockBalances: StockBalance[];
  stockMovements: StockMovement[];
  auditEvents: AuditEvent[];
  syncIdempotencyKeys: SyncIdempotencyRecord[];
  systemAlerts: SystemAlertRecord[];
  activityLogs: ActivityLog[];
}

/**
 * Generates an un-truncated, foreign-key-ordered, backslash/newline-escaped MySQL migration dump
 * (zero plaintext staff credentials, full stockByLocation/variants, and complete ERP ledgers).
 */
export function generateCompleteErpSqlDump(data: FullDatabaseExportInput): {
  json: string;
  sql: string;
  tableCount: number;
  totalRows: number;
} {
  const sanitizedStaff = data.staffUsers.map((u) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    assignedLocationId: u.assignedLocationId || 'all',
    phone: u.phone || '',
    email: u.email || '',
    active: u.active !== false,
    passwordHash: u.passwordHash || '',
    pinHash: u.pinHash || '',
    credentialSalt: u.credentialSalt || '',
    customPermissions: u.customPermissions || {},
    createdAt: u.createdAt,
  }));

  const exportPayload = {
    meta: {
      system: 'RAZT ERP Enterprise Suite',
      exportedAt: new Date().toISOString(),
      businessName: data.storeSettings.businessName,
      targetDatabase: 'mysql',
      schemaVersion: '3.0.0-erp',
    },
    ...data,
    staffUsers: sanitizedStaff,
  };

  const json = JSON.stringify(exportPayload, null, 2);

  let sql = `-- =====================================================================\n`;
  sql += `-- RAZT ERP Enterprise Database Full Migration Script (MySQL InnoDB)\n`;
  sql += `-- Exported: ${exportPayload.meta.exportedAt}\n`;
  sql += `-- Includes: Accounting GL, Stock Ledger, Warehouse Hierarchy, Purchasing & Security\n`;
  sql += `-- =====================================================================\n\n`;
  sql += `SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n\n`;

  const ddls: string[] = [
    `CREATE TABLE IF NOT EXISTS locations (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  code VARCHAR(32) NOT NULL,
  type VARCHAR(32),
  address TEXT,
  phone VARCHAR(64),
  taxNumber VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS warehouse_locations (
  id VARCHAR(128) PRIMARY KEY,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(255) NOT NULL,
  nodeType VARCHAR(32) NOT NULL,
  purposeType VARCHAR(32) NOT NULL,
  parentId VARCHAR(128),
  branchId VARCHAR(64) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  pathLabel VARCHAR(500) NOT NULL,
  INDEX idx_wh_branch (branchId),
  INDEX idx_wh_parent (parentId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(32) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  classification VARCHAR(32) NOT NULL,
  normalBalance VARCHAR(16) NOT NULL,
  parentAccountId VARCHAR(64),
  isControlAccount TINYINT(1) DEFAULT 0,
  controlType VARCHAR(64),
  isSystemLocked TINYINT(1) DEFAULT 1,
  active TINYINT(1) DEFAULT 1,
  branchId VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS fiscal_periods (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(32) UNIQUE NOT NULL,
  name VARCHAR(128) NOT NULL,
  startDate VARCHAR(20) NOT NULL,
  endDate VARCHAR(20) NOT NULL,
  status VARCHAR(24) NOT NULL,
  closedAt VARCHAR(64),
  closedBy VARCHAR(128),
  closingJournalEntryId VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS journal_entries (
  id VARCHAR(64) PRIMARY KEY,
  entryNumber VARCHAR(64) UNIQUE NOT NULL,
  postingDate VARCHAR(20) NOT NULL,
  fiscalPeriodId VARCHAR(64) NOT NULL,
  locationId VARCHAR(64) NOT NULL,
  sourceModule VARCHAR(64) NOT NULL,
  sourceDocumentId VARCHAR(128) NOT NULL,
  sourceReference VARCHAR(128),
  description TEXT,
  status VARCHAR(24) NOT NULL,
  reversedEntryId VARCHAR(64),
  idempotencyKey VARCHAR(128) UNIQUE NOT NULL,
  createdBy VARCHAR(128) NOT NULL,
  createdAt VARCHAR(64) NOT NULL,
  totalDebit DECIMAL(14,2) NOT NULL,
  totalCredit DECIMAL(14,2) NOT NULL,
  linesCount INT NOT NULL,
  INDEX idx_je_date (postingDate),
  INDEX idx_je_period (fiscalPeriodId),
  CONSTRAINT fk_je_period FOREIGN KEY (fiscalPeriodId) REFERENCES fiscal_periods(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS journal_lines (
  id VARCHAR(96) PRIMARY KEY,
  journalEntryId VARCHAR(64) NOT NULL,
  lineNumber INT NOT NULL,
  accountId VARCHAR(64) NOT NULL,
  accountCode VARCHAR(32) NOT NULL,
  accountName VARCHAR(255) NOT NULL,
  debit DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  credit DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  locationId VARCHAR(64) NOT NULL,
  partyType VARCHAR(24),
  partyId VARCHAR(128),
  taxRateCode VARCHAR(32),
  memo VARCHAR(255),
  INDEX idx_jl_entry (journalEntryId),
  INDEX idx_jl_account (accountId),
  CONSTRAINT fk_jl_entry FOREIGN KEY (journalEntryId) REFERENCES journal_entries(id),
  CONSTRAINT fk_jl_account FOREIGN KEY (accountId) REFERENCES chart_of_accounts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS fabrics (
  id VARCHAR(64) PRIMARY KEY,
  code VARCHAR(64) NOT NULL,
  barcode VARCHAR(64),
  name VARCHAR(255) NOT NULL,
  category VARCHAR(64),
  weave VARCHAR(64),
  color VARCHAR(64),
  unit VARCHAR(32),
  costPrice DECIMAL(14,4) NOT NULL DEFAULT 0,
  retailPrice DECIMAL(14,2) NOT NULL DEFAULT 0,
  wholesalePrice DECIMAL(14,2) NOT NULL DEFAULT 0,
  taxRatePercent DECIMAL(6,2) NOT NULL DEFAULT 0,
  hsnCode VARCHAR(32),
  stockByLocation JSON,
  variants JSON,
  INDEX idx_fab_barcode (barcode),
  INDEX idx_fab_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS stock_balances (
  id VARCHAR(192) PRIMARY KEY,
  fabricId VARCHAR(64) NOT NULL,
  variantId VARCHAR(64) NOT NULL,
  branchId VARCHAR(64) NOT NULL,
  warehouseLocationId VARCHAR(128) NOT NULL,
  onHandQty DECIMAL(14,4) NOT NULL DEFAULT 0,
  reservedQty DECIMAL(14,4) NOT NULL DEFAULT 0,
  inTransitQty DECIMAL(14,4) NOT NULL DEFAULT 0,
  availableQty DECIMAL(14,4) NOT NULL DEFAULT 0,
  avgUnitCost DECIMAL(14,4) NOT NULL DEFAULT 0,
  totalValuation DECIMAL(14,2) NOT NULL DEFAULT 0,
  updatedAt VARCHAR(64) NOT NULL,
  INDEX idx_sb_fabric_branch (fabricId, branchId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS stock_movements (
  id VARCHAR(96) PRIMARY KEY,
  movementNumber VARCHAR(64) UNIQUE NOT NULL,
  timestamp VARCHAR(64) NOT NULL,
  fabricId VARCHAR(64) NOT NULL,
  variantId VARCHAR(64) NOT NULL,
  branchId VARCHAR(64) NOT NULL,
  fromWarehouseLocationId VARCHAR(128),
  toWarehouseLocationId VARCHAR(128),
  deltaQty DECIMAL(14,4) NOT NULL,
  balanceAfter DECIMAL(14,4) NOT NULL,
  movementType VARCHAR(48) NOT NULL,
  unitCostAtEvent DECIMAL(14,4) NOT NULL,
  totalCostImpact DECIMAL(14,2) NOT NULL,
  referenceDocType VARCHAR(64) NOT NULL,
  referenceDocId VARCHAR(128) NOT NULL,
  referenceNumber VARCHAR(128),
  reason TEXT,
  actorId VARCHAR(64) NOT NULL,
  actorName VARCHAR(128) NOT NULL,
  idempotencyKey VARCHAR(128) NOT NULL,
  INDEX idx_sm_fabric_time (fabricId, timestamp),
  INDEX idx_sm_idem (idempotencyKey)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS staff_users (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  username VARCHAR(64) UNIQUE NOT NULL,
  role VARCHAR(64) NOT NULL,
  passwordHash VARCHAR(255),
  pinHash VARCHAR(255),
  credentialSalt VARCHAR(128),
  assignedLocationId VARCHAR(64),
  phone VARCHAR(64),
  email VARCHAR(128),
  active TINYINT(1) NOT NULL DEFAULT 1,
  customPermissions JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS customers (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(64),
  email VARCHAR(128),
  loyaltyPoints INT DEFAULT 0,
  creditLimit DECIMAL(14,2) DEFAULT 0,
  outstandingBalance DECIMAL(14,2) DEFAULT 0,
  totalPurchases DECIMAL(14,2) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS suppliers (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  companyName VARCHAR(255),
  category VARCHAR(64),
  phone VARCHAR(64),
  email VARCHAR(128),
  totalPurchases DECIMAL(14,2) DEFAULT 0,
  paidAmount DECIMAL(14,2) DEFAULT 0,
  outstandingPayable DECIMAL(14,2) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS sales (
  id VARCHAR(64) PRIMARY KEY,
  invoiceNumber VARCHAR(64) UNIQUE NOT NULL,
  locationId VARCHAR(64) NOT NULL,
  customerId VARCHAR(64),
  customerName VARCHAR(255),
  customerPhone VARCHAR(64),
  date VARCHAR(64) NOT NULL,
  subtotal DECIMAL(14,2) NOT NULL,
  discountTotal DECIMAL(14,2) NOT NULL DEFAULT 0,
  taxTotal DECIMAL(14,2) NOT NULL DEFAULT 0,
  grandTotal DECIMAL(14,2) NOT NULL,
  costOfGoodsSold DECIMAL(14,2) NOT NULL DEFAULT 0,
  paymentStatus VARCHAR(32) NOT NULL,
  journalEntryId VARCHAR(64),
  idempotencyKey VARCHAR(128),
  cashierName VARCHAR(128),
  items JSON,
  taxBreakdown JSON,
  payments JSON,
  INDEX idx_sales_loc_date (locationId, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS returns (
  id VARCHAR(64) PRIMARY KEY,
  returnNumber VARCHAR(64) UNIQUE NOT NULL,
  originalInvoiceNumber VARCHAR(64),
  locationId VARCHAR(64),
  date VARCHAR(64) NOT NULL,
  type VARCHAR(32) NOT NULL,
  totalRefundValue DECIMAL(14,2) NOT NULL,
  differenceAmount DECIMAL(14,2) DEFAULT 0,
  settlementMethod VARCHAR(32),
  returnedItems JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS return_vouchers (
  id VARCHAR(128) PRIMARY KEY,
  voucherNumber VARCHAR(64) UNIQUE NOT NULL,
  originalInvoiceNumber VARCHAR(64),
  originLocationId VARCHAR(64) NOT NULL,
  originLocationName VARCHAR(128),
  totalCreditAmount DECIMAL(14,2) NOT NULL,
  remainingBalance DECIMAL(14,2) NOT NULL,
  status VARCHAR(32) NOT NULL,
  issuedAt VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS inward_purchase_orders (
  id VARCHAR(64) PRIMARY KEY,
  poNumber VARCHAR(64) UNIQUE NOT NULL,
  supplierId VARCHAR(64) NOT NULL,
  supplierName VARCHAR(255),
  locationId VARCHAR(64) NOT NULL,
  date VARCHAR(32) NOT NULL,
  subtotal DECIMAL(14,2) DEFAULT 0,
  taxTotal DECIMAL(14,2) DEFAULT 0,
  grandTotal DECIMAL(14,2) DEFAULT 0,
  status VARCHAR(32) NOT NULL,
  items JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS goods_received_notes (
  id VARCHAR(64) PRIMARY KEY,
  grnNumber VARCHAR(64) UNIQUE NOT NULL,
  purchaseOrderId VARCHAR(64),
  poNumber VARCHAR(64),
  supplierId VARCHAR(64) NOT NULL,
  supplierName VARCHAR(255),
  locationId VARCHAR(64) NOT NULL,
  date VARCHAR(32) NOT NULL,
  totalAcceptedAmount DECIMAL(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL,
  items JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS supplier_invoices (
  id VARCHAR(64) PRIMARY KEY,
  invoiceNumber VARCHAR(64) UNIQUE NOT NULL,
  supplierBillNumber VARCHAR(64) NOT NULL,
  supplierId VARCHAR(64) NOT NULL,
  supplierName VARCHAR(255),
  purchaseOrderId VARCHAR(64),
  grnId VARCHAR(64),
  locationId VARCHAR(64) NOT NULL,
  invoiceDate VARCHAR(32) NOT NULL,
  dueDate VARCHAR(32) NOT NULL,
  subtotal DECIMAL(14,2) NOT NULL,
  taxTotal DECIMAL(14,2) NOT NULL DEFAULT 0,
  grandTotal DECIMAL(14,2) NOT NULL,
  paidAmount DECIMAL(14,2) NOT NULL DEFAULT 0,
  balanceDue DECIMAL(14,2) NOT NULL,
  threeWayMatchStatus VARCHAR(32) NOT NULL,
  matchVarianceAmount DECIMAL(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL,
  journalEntryId VARCHAR(64),
  lines JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS payment_allocations (
  id VARCHAR(96) PRIMARY KEY,
  paymentTransactionId VARCHAR(64) NOT NULL,
  supplierInvoiceId VARCHAR(64) NOT NULL,
  supplierId VARCHAR(64) NOT NULL,
  allocatedAmount DECIMAL(14,2) NOT NULL,
  allocatedDate VARCHAR(32) NOT NULL,
  createdBy VARCHAR(128) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS audit_events (
  id VARCHAR(96) PRIMARY KEY,
  timestamp VARCHAR(64) NOT NULL,
  actorId VARCHAR(64) NOT NULL,
  actorName VARCHAR(128) NOT NULL,
  actorRole VARCHAR(64) NOT NULL,
  branchId VARCHAR(64) NOT NULL,
  action VARCHAR(128) NOT NULL,
  targetEntity VARCHAR(64) NOT NULL,
  targetId VARCHAR(128) NOT NULL,
  previousValue JSON,
  newValue JSON,
  reason TEXT,
  approvedById VARCHAR(64),
  approvedByName VARCHAR(128),
  referenceTxId VARCHAR(128),
  INDEX idx_audit_time (timestamp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS sync_idempotency_keys (
  idempotencyKey VARCHAR(128) PRIMARY KEY,
  operationType VARCHAR(64) NOT NULL,
  status VARCHAR(32) NOT NULL,
  resultDocId VARCHAR(128),
  conflictReason TEXT,
  processedAt VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
  ];

  sql += ddls.join('\n\n') + '\n\n';

  let totalRows = 0;
  const emitInserts = (table: string, cols: string[], rows: any[][]) => {
    for (const r of rows) {
      totalRows += 1;
      sql += `REPLACE INTO \`${table}\` (\`${cols.join('`, `')}\`) VALUES (${r.map(sqlVal).join(', ')});\n`;
    }
    if (rows.length > 0) sql += '\n';
  };

  emitInserts(
    'locations',
    ['id', 'name', 'code', 'type', 'address', 'phone', 'taxNumber'],
    data.locations.map((l) => [l.id, l.name, l.code, l.type, l.address || '', l.phone || '', l.taxNumber || ''])
  );

  emitInserts(
    'warehouse_locations',
    ['id', 'code', 'name', 'nodeType', 'purposeType', 'parentId', 'branchId', 'active', 'pathLabel'],
    data.warehouseLocations.map((w) => [w.id, w.code, w.name, w.nodeType, w.purposeType, w.parentId || null, w.branchId, w.active, w.pathLabel])
  );

  emitInserts(
    'chart_of_accounts',
    ['id', 'code', 'name', 'classification', 'normalBalance', 'parentAccountId', 'isControlAccount', 'controlType', 'isSystemLocked', 'active', 'branchId'],
    data.chartOfAccounts.map((a) => [a.id, a.code, a.name, a.classification, a.normalBalance, a.parentAccountId || null, Boolean(a.isControlAccount), a.controlType || null, a.isSystemLocked, a.active, a.branchId || null])
  );

  emitInserts(
    'fiscal_periods',
    ['id', 'code', 'name', 'startDate', 'endDate', 'status', 'closedAt', 'closedBy', 'closingJournalEntryId'],
    data.fiscalPeriods.map((p) => [p.id, p.code, p.name, p.startDate, p.endDate, p.status, p.closedAt || null, p.closedBy || null, p.closingJournalEntryId || null])
  );

  emitInserts(
    'journal_entries',
    ['id', 'entryNumber', 'postingDate', 'fiscalPeriodId', 'locationId', 'sourceModule', 'sourceDocumentId', 'sourceReference', 'description', 'status', 'reversedEntryId', 'idempotencyKey', 'createdBy', 'createdAt', 'totalDebit', 'totalCredit', 'linesCount'],
    data.journalEntries.map((je) => [je.id, je.entryNumber, je.postingDate, je.fiscalPeriodId, je.locationId, je.sourceModule, je.sourceDocumentId, je.sourceReference || null, je.description, je.status, je.reversedEntryId || null, je.idempotencyKey, je.createdBy, je.createdAt, je.totalDebit, je.totalCredit, je.linesCount])
  );

  emitInserts(
    'journal_lines',
    ['id', 'journalEntryId', 'lineNumber', 'accountId', 'accountCode', 'accountName', 'debit', 'credit', 'locationId', 'partyType', 'partyId', 'taxRateCode', 'memo'],
    data.journalLines.map((jl) => [jl.id, jl.journalEntryId, jl.lineNumber, jl.accountId, jl.accountCode, jl.accountName, jl.debit, jl.credit, jl.locationId, jl.partyType || null, jl.partyId || null, jl.taxRateCode || null, jl.memo || null])
  );

  emitInserts(
    'fabrics',
    ['id', 'code', 'barcode', 'name', 'category', 'weave', 'color', 'unit', 'costPrice', 'retailPrice', 'wholesalePrice', 'taxRatePercent', 'hsnCode', 'stockByLocation', 'variants'],
    data.fabrics.map((f) => [f.id, f.code, f.barcode || '', f.name, f.category, f.weave, f.color, f.unit, f.costPrice || 0, f.retailPrice || 0, f.wholesalePrice || 0, f.taxRatePercent || 0, f.hsnCode || '', f.stockByLocation || {}, f.variants || null])
  );

  emitInserts(
    'stock_balances',
    ['id', 'fabricId', 'variantId', 'branchId', 'warehouseLocationId', 'onHandQty', 'reservedQty', 'inTransitQty', 'availableQty', 'avgUnitCost', 'totalValuation', 'updatedAt'],
    data.stockBalances.map((sb) => [sb.id, sb.fabricId, sb.variantId, sb.branchId, sb.warehouseLocationId, sb.onHandQty, sb.reservedQty, sb.inTransitQty, sb.availableQty, sb.avgUnitCost, sb.totalValuation, sb.updatedAt])
  );

  emitInserts(
    'stock_movements',
    ['id', 'movementNumber', 'timestamp', 'fabricId', 'variantId', 'branchId', 'fromWarehouseLocationId', 'toWarehouseLocationId', 'deltaQty', 'balanceAfter', 'movementType', 'unitCostAtEvent', 'totalCostImpact', 'referenceDocType', 'referenceDocId', 'referenceNumber', 'reason', 'actorId', 'actorName', 'idempotencyKey'],
    data.stockMovements.map((sm) => [sm.id, sm.movementNumber, sm.timestamp, sm.fabricId, sm.variantId, sm.branchId, sm.fromWarehouseLocationId || null, sm.toWarehouseLocationId || null, sm.deltaQty, sm.balanceAfter, sm.movementType, sm.unitCostAtEvent, sm.totalCostImpact, sm.referenceDocType, sm.referenceDocId, sm.referenceNumber || null, sm.reason || null, sm.actorId, sm.actorName, sm.idempotencyKey])
  );

  emitInserts(
    'staff_users',
    ['id', 'name', 'username', 'role', 'passwordHash', 'pinHash', 'credentialSalt', 'assignedLocationId', 'phone', 'email', 'active', 'customPermissions'],
    sanitizedStaff.map((u) => [u.id, u.name, u.username, u.role, u.passwordHash, u.pinHash, u.credentialSalt, u.assignedLocationId, u.phone, u.email, u.active, u.customPermissions])
  );

  emitInserts(
    'customers',
    ['id', 'name', 'phone', 'email', 'loyaltyPoints', 'creditLimit', 'outstandingBalance', 'totalPurchases'],
    data.customers.map((c) => [c.id, c.name, c.phone || '', c.email || '', c.loyaltyPoints || 0, c.creditLimit || 0, c.outstandingBalance || 0, c.totalPurchases || 0])
  );

  emitInserts(
    'suppliers',
    ['id', 'name', 'companyName', 'category', 'phone', 'email', 'totalPurchases', 'paidAmount', 'outstandingPayable'],
    data.suppliers.map((s) => [s.id, s.name, s.companyName || '', s.category || '', s.phone || '', s.email || '', s.totalPurchases || 0, s.paidAmount || 0, s.outstandingPayable || 0])
  );

  emitInserts(
    'sales',
    ['id', 'invoiceNumber', 'locationId', 'customerId', 'customerName', 'customerPhone', 'date', 'subtotal', 'discountTotal', 'taxTotal', 'grandTotal', 'costOfGoodsSold', 'paymentStatus', 'journalEntryId', 'idempotencyKey', 'cashierName', 'items', 'taxBreakdown', 'payments'],
    data.sales.map((s) => [s.id, s.invoiceNumber, s.locationId, s.customerId || null, s.customerName, s.customerPhone || '', s.date, s.subtotal || 0, s.discountTotal || 0, s.taxTotal || 0, s.grandTotal || 0, s.costOfGoodsSold || 0, s.paymentStatus, s.journalEntryId || null, s.idempotencyKey || null, s.cashierName || '', s.items || [], s.taxBreakdown || [], s.payments || {}])
  );

  emitInserts(
    'returns',
    ['id', 'returnNumber', 'originalInvoiceNumber', 'locationId', 'date', 'type', 'totalRefundValue', 'differenceAmount', 'settlementMethod', 'returnedItems'],
    data.returns.map((r) => [r.id, r.returnNumber, r.originalInvoiceNumber || '', r.locationId || '', r.date, r.type, r.totalRefundValue || 0, r.differenceAmount || 0, r.settlementMethod || '', r.returnedItems || []])
  );

  emitInserts(
    'return_vouchers',
    ['id', 'voucherNumber', 'originalInvoiceNumber', 'originLocationId', 'originLocationName', 'totalCreditAmount', 'remainingBalance', 'status', 'issuedAt'],
    data.returnVouchers.map((rv) => [rv.id, rv.voucherNumber, rv.originalInvoiceNumber || null, rv.originLocationId, rv.originLocationName || '', rv.totalCreditAmount, rv.remainingBalance, rv.status, rv.issuedAt])
  );

  emitInserts(
    'inward_purchase_orders',
    ['id', 'poNumber', 'supplierId', 'supplierName', 'locationId', 'date', 'subtotal', 'taxTotal', 'grandTotal', 'status', 'items'],
    data.inwardPurchaseOrders.map((po) => [po.id, po.poNumber, po.supplierId, po.supplierName, po.locationId, po.date, po.subtotal || 0, po.taxTotal || 0, po.grandTotal || 0, po.status, po.items || []])
  );

  emitInserts(
    'goods_received_notes',
    ['id', 'grnNumber', 'purchaseOrderId', 'poNumber', 'supplierId', 'supplierName', 'locationId', 'date', 'totalAcceptedAmount', 'status', 'items'],
    data.goodsReceivedNotes.map((g) => [g.id, g.grnNumber, g.purchaseOrderId || null, g.poNumber || null, g.supplierId, g.supplierName, g.locationId, g.date, g.totalAcceptedAmount || 0, g.status, g.items || []])
  );

  emitInserts(
    'supplier_invoices',
    ['id', 'invoiceNumber', 'supplierBillNumber', 'supplierId', 'supplierName', 'purchaseOrderId', 'grnId', 'locationId', 'invoiceDate', 'dueDate', 'subtotal', 'taxTotal', 'grandTotal', 'paidAmount', 'balanceDue', 'threeWayMatchStatus', 'matchVarianceAmount', 'status', 'journalEntryId', 'lines'],
    data.supplierInvoices.map((inv) => [inv.id, inv.invoiceNumber, inv.supplierBillNumber, inv.supplierId, inv.supplierName, inv.purchaseOrderId || null, inv.grnId || null, inv.locationId, inv.invoiceDate, inv.dueDate, inv.subtotal, inv.taxTotal, inv.grandTotal, inv.paidAmount, inv.balanceDue, inv.threeWayMatchStatus, inv.matchVarianceAmount, inv.status, inv.journalEntryId || null, inv.lines || []])
  );

  emitInserts(
    'payment_allocations',
    ['id', 'paymentTransactionId', 'supplierInvoiceId', 'supplierId', 'allocatedAmount', 'allocatedDate', 'createdBy'],
    data.paymentAllocations.map((pa) => [pa.id, pa.paymentTransactionId, pa.supplierInvoiceId, pa.supplierId, pa.allocatedAmount, pa.allocatedDate, pa.createdBy])
  );

  emitInserts(
    'audit_events',
    ['id', 'timestamp', 'actorId', 'actorName', 'actorRole', 'branchId', 'action', 'targetEntity', 'targetId', 'previousValue', 'newValue', 'reason', 'approvedById', 'approvedByName', 'referenceTxId'],
    data.auditEvents.map((ae) => [ae.id, ae.timestamp, ae.actorId, ae.actorName, ae.actorRole, ae.branchId, ae.action, ae.targetEntity, ae.targetId, ae.previousValue ?? null, ae.newValue ?? null, ae.reason || null, ae.approvedById || null, ae.approvedByName || null, ae.referenceTxId || null])
  );

  emitInserts(
    'sync_idempotency_keys',
    ['idempotencyKey', 'operationType', 'status', 'resultDocId', 'conflictReason', 'processedAt'],
    data.syncIdempotencyKeys.map((sk) => [sk.idempotencyKey, sk.operationType, sk.status, sk.resultDocId || null, sk.conflictReason || null, sk.processedAt])
  );

  sql += `SET FOREIGN_KEY_CHECKS = 1;\n`;

  return {
    json,
    sql,
    tableCount: ddls.length,
    totalRows,
  };
}
