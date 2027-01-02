import mysql from 'mysql2/promise';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod } from '../erp/accountingEngine';

export interface RealMysqlTestConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  ssl?: { rejectUnauthorized: boolean };
  source: 'MYSQL_TEST_URL' | 'MYSQL_TEST_ENV';
}

/**
 * Parses real MySQL 8.x/InnoDB test credentials strictly from explicit test env vars:
 * - MYSQL_TEST_URL (e.g. mysql://user:pass@127.0.0.1:3306/razt_erp_test)
 * - OR MYSQL_TEST_HOST (+ optional MYSQL_TEST_PORT, MYSQL_TEST_USER, MYSQL_TEST_PASSWORD, MYSQL_TEST_DATABASE)
 */
export function parseRealMysqlTestConfig(
  env: Record<string, string | undefined> = process.env
): RealMysqlTestConfig | null {
  const urlRaw = env.MYSQL_TEST_URL?.trim();
  if (urlRaw) {
    const parsed = new URL(urlRaw);
    if (parsed.protocol !== 'mysql:') {
      throw new Error(`Unsupported MYSQL_TEST_URL protocol "${parsed.protocol}"; expected "mysql:".`);
    }
    const sslParam = parsed.searchParams.get('ssl');
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 3306,
      user: decodeURIComponent(parsed.username || 'root'),
      password: decodeURIComponent(parsed.password || ''),
      database: parsed.pathname.replace(/^\//, '') || 'razt_erp_test',
      ...(sslParam === 'true' || sslParam === '1' ? { ssl: { rejectUnauthorized: false } } : {}),
      source: 'MYSQL_TEST_URL',
    };
  }

  const host = env.MYSQL_TEST_HOST?.trim();
  if (!host) return null;

  return {
    host,
    port: Number(env.MYSQL_TEST_PORT || 3306),
    user: env.MYSQL_TEST_USER?.trim() || 'root',
    password: env.MYSQL_TEST_PASSWORD || '',
    database: env.MYSQL_TEST_DATABASE?.trim() || 'razt_erp_test',
    ...(env.MYSQL_TEST_SSL === 'true' ? { ssl: { rejectUnauthorized: false } } : {}),
    source: 'MYSQL_TEST_ENV',
  };
}

/**
 * Complete MySQL 8.x InnoDB schema matching server/erpRoutes.ts and migrationBackfillEngine.ts.
 * Includes strict PRIMARY KEYs, UNIQUE indexes, CHECK constraints, and FOREIGN KEY constraints.
 *
 * Referential integrity policy (SEC Audit P11):
 * Enforced FOREIGN KEYs:
 *   - journal_entries.fiscalPeriodId       -> fiscal_periods.id
 *   - journal_lines.journalEntryId       -> journal_entries.id
 *   - journal_lines.accountId            -> chart_of_accounts.id
 *   - customer_credit_accounts.customerId-> customers.id
 *   - customer_credit_txs.customerId     -> customers.id
 *   - supplier_transactions.supplierId   -> suppliers.id
 *   - inward_purchase_orders.supplierId  -> suppliers.id
 *   - goods_received_notes.purchaseOrderId -> inward_purchase_orders.id (nullable for direct GRN)
 *   - goods_received_notes.supplierId    -> suppliers.id
 *   - supplier_invoices.supplierId       -> suppliers.id
 *   - supplier_invoices.purchaseOrderId  -> inward_purchase_orders.id (nullable)
 *   - supplier_invoices.grnId            -> goods_received_notes.id (nullable)
 *   - payment_allocations.supplierInvoiceId -> supplier_invoices.id
 *   - payment_allocations.supplierId     -> suppliers.id
 *
 * Intentionally soft-referenced (NO hard FK, by design):
 *   - sales.customerId: walk-in/guest sales may omit or use ephemeral customer IDs.
 *   - stock_movements / inventory_cost_snapshots: immutable forensic history; must survive archival/re-keying of operational docs or fabric catalog entries.
 *   - audit_events: strictly independent forensic log; must commit even if target entity is transient, rejected, or later archived (e.g., failed override attempts for unknown usernames).
 *   - sync_idempotency_keys: decoupled replay-protection store; stores operationType + resultDocId without coupling to specific doc tables.
 *   - returns.originalSaleId / return_vouchers.originalInvoiceNumber: legacy imported returns may reference archived invoices.
 *   - cheques.partyId / inter_branch_settlements.* / cash_transactions.referenceId: polymorphic references across customers, suppliers, banks, and branches.
 *   - *.locationId / *.branchId: allows bootstrap/global ('all') or warehouse-node references without locking branch creation order during migrations.
 *   - bank_accounts / staff_credentials_private: managed independently during credential/treasury migration bootstrapping.
 */
export const REAL_MYSQL_INNODB_TABLES: Array<{ name: string; ddl: string }> = [
  {
    name: 'store_settings',
    ddl: `CREATE TABLE store_settings (
      id VARCHAR(64) PRIMARY KEY,
      featureModules JSON,
      settingsJson JSON,
      updatedAt VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'locations',
    ddl: `CREATE TABLE locations (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      code VARCHAR(32) NOT NULL,
      type VARCHAR(32),
      address TEXT,
      phone VARCHAR(64),
      taxNumber VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'warehouse_locations',
    ddl: `CREATE TABLE warehouse_locations (
      id VARCHAR(128) PRIMARY KEY,
      code VARCHAR(64) NOT NULL,
      name VARCHAR(255) NOT NULL,
      nodeType VARCHAR(32) NOT NULL,
      purposeType VARCHAR(32) NOT NULL,
      parentId VARCHAR(128),
      branchId VARCHAR(64) NOT NULL,
      active TINYINT(1) NOT NULL DEFAULT 1,
      pathLabel VARCHAR(500) NOT NULL,
      INDEX idx_wh_branch (branchId)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'chart_of_accounts',
    ddl: `CREATE TABLE chart_of_accounts (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'fiscal_periods',
    ddl: `CREATE TABLE fiscal_periods (
      id VARCHAR(64) PRIMARY KEY,
      code VARCHAR(32) UNIQUE NOT NULL,
      name VARCHAR(128) NOT NULL,
      startDate VARCHAR(20) NOT NULL,
      endDate VARCHAR(20) NOT NULL,
      status VARCHAR(24) NOT NULL,
      closedAt VARCHAR(64),
      closedBy VARCHAR(128),
      closingJournalEntryId VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'journal_entries',
    ddl: `CREATE TABLE journal_entries (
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
      saleChannel VARCHAR(24) NULL,
      INDEX idx_je_date (postingDate),
      INDEX idx_je_channel_date (saleChannel, postingDate),
      CONSTRAINT chk_je_balanced CHECK (ABS(totalDebit - totalCredit) <= 0.01),
      CONSTRAINT fk_je_period FOREIGN KEY (fiscalPeriodId) REFERENCES fiscal_periods(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'journal_lines',
    ddl: `CREATE TABLE journal_lines (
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
      CONSTRAINT chk_jl_nonneg CHECK (debit >= 0 AND credit >= 0),
      CONSTRAINT fk_jl_entry FOREIGN KEY (journalEntryId) REFERENCES journal_entries(id),
      CONSTRAINT fk_jl_account FOREIGN KEY (accountId) REFERENCES chart_of_accounts(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'fabrics',
    ddl: `CREATE TABLE fabrics (
      id VARCHAR(64) PRIMARY KEY,
      code VARCHAR(64) NOT NULL,
      barcode VARCHAR(64),
      name VARCHAR(255) NOT NULL,
      category VARCHAR(64),
      weave VARCHAR(64),
      color VARCHAR(64),
      colorHex VARCHAR(32),
      widthInches DECIMAL(10,2) DEFAULT 0,
      gsm DECIMAL(10,2) DEFAULT 0,
      rollId VARCHAR(64),
      batchNumber VARCHAR(64),
      unit VARCHAR(32),
      costPrice DECIMAL(14,4) NOT NULL DEFAULT 0,
      retailPrice DECIMAL(14,2) NOT NULL DEFAULT 0,
      offerPrice DECIMAL(14,2) DEFAULT 0,
      wholesalePrice DECIMAL(14,2) NOT NULL DEFAULT 0,
      minWholesaleQty DECIMAL(14,2) DEFAULT 0,
      taxRatePercent DECIMAL(6,2) NOT NULL DEFAULT 0,
      discountType VARCHAR(32),
      discountValue DECIMAL(14,2) DEFAULT 0,
      locationId VARCHAR(64),
      hsnCode VARCHAR(32),
      featuredImage TEXT,
      description TEXT,
      stockByLocation JSON,
      variants JSON,
      barcodePriceVariants JSON,
      sameBarcodeMultiPrice TINYINT(1) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'stock_balances',
    ddl: `CREATE TABLE stock_balances (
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
      INDEX idx_sb_fabric_branch (fabricId, branchId),
      CONSTRAINT chk_sb_buckets_nonneg CHECK (reservedQty >= 0 AND inTransitQty >= 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'stock_movements',
    ddl: `CREATE TABLE stock_movements (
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
      idempotencyKey VARCHAR(128) UNIQUE NOT NULL,
      INDEX idx_sm_fabric_time (fabricId, timestamp)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'inventory_cost_snapshots',
    ddl: `CREATE TABLE inventory_cost_snapshots (
      id VARCHAR(96) PRIMARY KEY,
      timestamp VARCHAR(64) NOT NULL,
      fabricId VARCHAR(64) NOT NULL,
      variantId VARCHAR(64) NOT NULL,
      branchId VARCHAR(64) NOT NULL,
      previousAvgCost DECIMAL(14,4) NOT NULL,
      newAvgCost DECIMAL(14,4) NOT NULL,
      onHandAfter DECIMAL(14,4) NOT NULL,
      triggerMovementId VARCHAR(96) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'staff_users',
    ddl: `CREATE TABLE staff_users (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      username VARCHAR(64) UNIQUE NOT NULL,
      role VARCHAR(64) NOT NULL,
      assignedLocationId VARCHAR(64),
      phone VARCHAR(64),
      email VARCHAR(128),
      active TINYINT(1) NOT NULL DEFAULT 1,
      sessionVersion INT NOT NULL DEFAULT 1,
      customPermissions JSON
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'staff_credentials_private',
    ddl: `CREATE TABLE staff_credentials_private (
      staffId VARCHAR(64) PRIMARY KEY,
      username VARCHAR(64) UNIQUE NOT NULL,
      passwordHash VARCHAR(255),
      pinHash VARCHAR(255),
      credentialSalt VARCHAR(128) NOT NULL,
      updatedAt VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'customers',
    ddl: `CREATE TABLE customers (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      phone VARCHAR(64),
      email VARCHAR(128),
      loyaltyPoints INT DEFAULT 0,
      creditLimit DECIMAL(14,2) DEFAULT 0,
      outstandingBalance DECIMAL(14,2) DEFAULT 0,
      totalPurchases DECIMAL(14,2) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'customer_credit_accounts',
    ddl: `CREATE TABLE customer_credit_accounts (
      customerId VARCHAR(64) PRIMARY KEY,
      customerName VARCHAR(255) NOT NULL,
      customerPhone VARCHAR(64),
      creditLimit DECIMAL(14,2) NOT NULL DEFAULT 0,
      creditPeriodDays INT NOT NULL DEFAULT 30,
      totalCreditSales DECIMAL(14,2) NOT NULL DEFAULT 0,
      totalPaymentsReceived DECIMAL(14,2) NOT NULL DEFAULT 0,
      outstandingBalance DECIMAL(14,2) NOT NULL DEFAULT 0,
      isBlocked TINYINT(1) NOT NULL DEFAULT 0,
      lastPaymentDate VARCHAR(64),
      lastPaymentAmount DECIMAL(14,2),
      CONSTRAINT fk_cca_customer FOREIGN KEY (customerId) REFERENCES customers(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'customer_credit_txs',
    ddl: `CREATE TABLE customer_credit_txs (
      id VARCHAR(96) PRIMARY KEY,
      customerId VARCHAR(64) NOT NULL,
      locationId VARCHAR(64),
      saleId VARCHAR(64),
      invoiceNumber VARCHAR(64),
      receiptNumber VARCHAR(64),
      date VARCHAR(64) NOT NULL,
      type VARCHAR(48) NOT NULL,
      amount DECIMAL(14,2) NOT NULL,
      balanceAfter DECIMAL(14,2) NOT NULL,
      paymentMode VARCHAR(32),
      referenceNumber VARCHAR(128),
      description TEXT,
      createdBy VARCHAR(128),
      handledBy VARCHAR(128),
      fromType VARCHAR(32),
      fromDetails VARCHAR(255),
      toType VARCHAR(32),
      toDetails VARCHAR(255),
      bankAccountId VARCHAR(64),
      notes TEXT,
      INDEX idx_cctx_customer (customerId),
      CONSTRAINT fk_cctx_customer FOREIGN KEY (customerId) REFERENCES customers(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'suppliers',
    ddl: `CREATE TABLE suppliers (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      companyName VARCHAR(255),
      category VARCHAR(64),
      locationId VARCHAR(64),
      contactPerson VARCHAR(255),
      phone VARCHAR(64),
      email VARCHAR(128),
      city VARCHAR(128),
      address TEXT,
      taxNumber VARCHAR(64),
      bankDetails JSON,
      paymentTermsDays INT DEFAULT 0,
      notes TEXT,
      status VARCHAR(32) DEFAULT 'active',
      totalPurchases DECIMAL(14,2) DEFAULT 0,
      paidAmount DECIMAL(14,2) DEFAULT 0,
      outstandingPayable DECIMAL(14,2) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'supplier_transactions',
    ddl: `CREATE TABLE supplier_transactions (
      id VARCHAR(96) PRIMARY KEY,
      supplierId VARCHAR(64) NOT NULL,
      supplierName VARCHAR(255),
      locationId VARCHAR(64),
      date VARCHAR(64) NOT NULL,
      type VARCHAR(48) NOT NULL,
      amount DECIMAL(14,2) NOT NULL,
      paymentMethod VARCHAR(32),
      referenceNumber VARCHAR(128),
      createdBy VARCHAR(128),
      notes TEXT,
      itemsSummary TEXT,
      lineItems JSON,
      vendorReturnId VARCHAR(64),
      INDEX idx_stx_supplier (supplierId),
      CONSTRAINT fk_stx_supplier FOREIGN KEY (supplierId) REFERENCES suppliers(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'inward_purchase_orders',
    ddl: `CREATE TABLE inward_purchase_orders (
      id VARCHAR(64) PRIMARY KEY,
      poNumber VARCHAR(64) UNIQUE NOT NULL,
      supplierId VARCHAR(64) NOT NULL,
      supplierName VARCHAR(255),
      locationId VARCHAR(64) NOT NULL,
      date VARCHAR(32),
      subtotal DECIMAL(14,2) DEFAULT 0,
      taxTotal DECIMAL(14,2) DEFAULT 0,
      grandTotal DECIMAL(14,2) DEFAULT 0,
      status VARCHAR(32) NOT NULL,
      items JSON,
      INDEX idx_po_supplier (supplierId),
      CONSTRAINT fk_po_supplier FOREIGN KEY (supplierId) REFERENCES suppliers(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'goods_received_notes',
    ddl: `CREATE TABLE goods_received_notes (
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
      items JSON,
      INDEX idx_grn_po (purchaseOrderId),
      INDEX idx_grn_supplier (supplierId),
      CONSTRAINT fk_grn_po FOREIGN KEY (purchaseOrderId) REFERENCES inward_purchase_orders(id),
      CONSTRAINT fk_grn_supplier FOREIGN KEY (supplierId) REFERENCES suppliers(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'supplier_invoices',
    ddl: `CREATE TABLE supplier_invoices (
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
      \`lines\` JSON,
      INDEX idx_sinv_supplier_loc (supplierId, locationId),
      CONSTRAINT fk_sinv_supplier FOREIGN KEY (supplierId) REFERENCES suppliers(id),
      CONSTRAINT fk_sinv_po FOREIGN KEY (purchaseOrderId) REFERENCES inward_purchase_orders(id),
      CONSTRAINT fk_sinv_grn FOREIGN KEY (grnId) REFERENCES goods_received_notes(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'payment_allocations',
    ddl: `CREATE TABLE payment_allocations (
      id VARCHAR(96) PRIMARY KEY,
      paymentTransactionId VARCHAR(64) NOT NULL,
      supplierInvoiceId VARCHAR(64) NOT NULL,
      supplierId VARCHAR(64) NOT NULL,
      allocatedAmount DECIMAL(14,2) NOT NULL,
      allocatedDate VARCHAR(32) NOT NULL,
      createdBy VARCHAR(128) NOT NULL,
      INDEX idx_palloc_inv (supplierInvoiceId),
      CONSTRAINT fk_palloc_invoice FOREIGN KEY (supplierInvoiceId) REFERENCES supplier_invoices(id),
      CONSTRAINT fk_palloc_supplier FOREIGN KEY (supplierId) REFERENCES suppliers(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'sales',
    ddl: `CREATE TABLE sales (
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
      status VARCHAR(32) DEFAULT 'completed',
      paymentStatus VARCHAR(32) NOT NULL,
      returnStatus VARCHAR(32) DEFAULT 'none',
      saleChannel VARCHAR(24) NULL,
      voidReason TEXT,
      authorizedBy VARCHAR(128),
      voidedAt VARCHAR(64),
      journalEntryId VARCHAR(64),
      idempotencyKey VARCHAR(128) UNIQUE,
      cashierName VARCHAR(128),
      items JSON,
      taxBreakdown JSON,
      payments JSON,
      INDEX idx_sales_loc_date (locationId, date),
      INDEX idx_sales_channel_date (saleChannel, date),
      INDEX idx_sales_cust (customerId),
      CONSTRAINT chk_sales_nonneg CHECK (grandTotal >= 0 AND subtotal >= 0 AND discountTotal >= 0 AND taxTotal >= 0)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'returns',
    ddl: `CREATE TABLE returns (
      id VARCHAR(64) PRIMARY KEY,
      returnNumber VARCHAR(64) UNIQUE NOT NULL,
      originalSaleId VARCHAR(64),
      originalInvoiceNumber VARCHAR(64),
      locationId VARCHAR(64),
      date VARCHAR(64) NOT NULL,
      type VARCHAR(32) NOT NULL,
      taxReversedTotal DECIMAL(14,2) DEFAULT 0,
      totalRefundValue DECIMAL(14,2) NOT NULL,
      differenceAmount DECIMAL(14,2) DEFAULT 0,
      settlementMethod VARCHAR(32),
      saleChannel VARCHAR(24) NULL,
      returnedItems JSON,
      INDEX idx_returns_loc_date (locationId, date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'return_vouchers',
    ddl: `CREATE TABLE return_vouchers (
      id VARCHAR(128) PRIMARY KEY,
      voucherNumber VARCHAR(64) UNIQUE NOT NULL,
      originalInvoiceNumber VARCHAR(64),
      originLocationId VARCHAR(64) NOT NULL,
      originLocationName VARCHAR(128),
      totalCreditAmount DECIMAL(14,2) NOT NULL,
      remainingBalance DECIMAL(14,2) NOT NULL,
      status VARCHAR(32) NOT NULL,
      issuedAt VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'cheques',
    ddl: `CREATE TABLE cheques (
      id VARCHAR(96) PRIMARY KEY,
      chequeNumber VARCHAR(64) UNIQUE NOT NULL,
      type VARCHAR(32) NOT NULL,
      partyId VARCHAR(64),
      partyName VARCHAR(255),
      partyType VARCHAR(32),
      locationId VARCHAR(64) NOT NULL,
      amount DECIMAL(14,2) NOT NULL,
      status VARCHAR(32) NOT NULL,
      issueDate VARCHAR(32),
      dueDate VARCHAR(32),
      clearedDate VARCHAR(32),
      bouncedDate VARCHAR(32),
      bounceReason TEXT,
      bankName VARCHAR(128),
      bankAccountId VARCHAR(64),
      relatedInvoiceOrPo VARCHAR(128),
      relatedSaleId VARCHAR(64),
      notes TEXT,
      accountingState VARCHAR(48),
      partyAccountDeltaApplied DECIMAL(14,2) DEFAULT 0,
      linkedCustomerTxId VARCHAR(96),
      linkedSupplierTxId VARCHAR(96),
      isThirdPartyEndorsed TINYINT(1) NOT NULL DEFAULT 0,
      endorsedToSupplierId VARCHAR(64),
      endorsedToSupplierName VARCHAR(255),
      endorsedDate VARCHAR(32),
      endorsedBy VARCHAR(128),
      endorsedNotes TEXT,
      endorsedAccountingState VARCHAR(48),
      endorsedSupplierDeltaApplied DECIMAL(14,2) DEFAULT 0,
      endorsedSupplierTxId VARCHAR(96),
      bankBalanceApplied DECIMAL(14,2) DEFAULT 0,
      reminderEnabled TINYINT(1) NOT NULL DEFAULT 0,
      reminderDate VARCHAR(32),
      reminderDaysBefore INT DEFAULT 2,
      reminderNotes TEXT,
      branchName VARCHAR(120),
      accountReference VARCHAR(120),
      receivedOrIssuedDate VARCHAR(32),
      expectedDepositDate VARCHAR(32),
      isOwnCheque TINYINT(1) NOT NULL DEFAULT 1,
      originalOwnerName VARCHAR(255),
      originalOwnerAccount VARCHAR(120),
      isArchived TINYINT(1) NOT NULL DEFAULT 0,
      archivedAt VARCHAR(64),
      archivedBy VARCHAR(128),
      replacedByChequeId VARCHAR(96),
      reminderConfigJson LONGTEXT,
      attachmentsJson LONGTEXT,
      statusHistory JSON,
      updatedAt VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'cash_transactions',
    ddl: `CREATE TABLE cash_transactions (
      id VARCHAR(96) PRIMARY KEY,
      locationId VARCHAR(64) NOT NULL,
      shiftId VARCHAR(96),
      date VARCHAR(64) NOT NULL,
      timestamp VARCHAR(64),
      type VARCHAR(32) NOT NULL,
      category VARCHAR(64) NOT NULL,
      amount DECIMAL(14,2) NOT NULL,
      description TEXT,
      referenceId VARCHAR(128),
      paymentMode VARCHAR(32),
      performedBy VARCHAR(128),
      handledBy VARCHAR(128),
      fromType VARCHAR(32)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'pos_shifts',
    ddl: `CREATE TABLE pos_shifts (
      id VARCHAR(96) PRIMARY KEY,
      shiftNumber VARCHAR(64) UNIQUE,
      operatorId VARCHAR(64),
      operatorName VARCHAR(128),
      cashierId VARCHAR(64),
      locationId VARCHAR(64),
      status VARCHAR(32) DEFAULT 'open',
      openingFloat DECIMAL(14,2) DEFAULT 0,
      cashSales DECIMAL(14,2) DEFAULT 0,
      cardSales DECIMAL(14,2) DEFAULT 0,
      creditSales DECIMAL(14,2) DEFAULT 0,
      chequeSales DECIMAL(14,2) DEFAULT 0,
      totalSalesAmount DECIMAL(14,2) DEFAULT 0,
      expectedCashAtClose DECIMAL(14,2) DEFAULT 0,
      totalBillsProcessed INT DEFAULT 0,
      cashRefunds DECIMAL(14,2) DEFAULT 0,
      cashExpenses DECIMAL(14,2) DEFAULT 0,
      nonSaleCashIn DECIMAL(14,2) DEFAULT 0,
      openedAt VARCHAR(64),
      closedAt VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'bank_accounts',
    ddl: `CREATE TABLE bank_accounts (
      id VARCHAR(64) PRIMARY KEY,
      bankName VARCHAR(128),
      accountName VARCHAR(255),
      accountNumber VARCHAR(64),
      accountType VARCHAR(64),
      branch VARCHAR(128),
      currency VARCHAR(16) DEFAULT 'USD',
      locationId VARCHAR(64),
      balance DECIMAL(14,2) DEFAULT 0,
      currentBalance DECIMAL(14,2) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'hand_exchanges',
    ddl: `CREATE TABLE hand_exchanges (
      id VARCHAR(96) PRIMARY KEY,
      locationId VARCHAR(64) NOT NULL,
      partyName VARCHAR(255),
      partyPhone VARCHAR(64),
      type VARCHAR(32),
      direction VARCHAR(16),
      amount DECIMAL(14,2) NOT NULL DEFAULT 0,
      settledAmount DECIMAL(14,2) DEFAULT 0,
      status VARCHAR(32),
      date VARCHAR(64),
      dueDate VARCHAR(32),
      expectedReturnDate VARCHAR(32),
      purpose TEXT,
      notes TEXT,
      settlementNotes TEXT,
      handledBy VARCHAR(128)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'stock_transfer_notes',
    ddl: `CREATE TABLE stock_transfer_notes (
      id VARCHAR(64) PRIMARY KEY,
      stnNumber VARCHAR(64) UNIQUE NOT NULL,
      transferNumber VARCHAR(64),
      sourceLocationId VARCHAR(64) NOT NULL,
      fromLocationId VARCHAR(64),
      fromLocationName VARCHAR(160),
      sourceLocationName VARCHAR(160),
      destinationLocationId VARCHAR(64) NOT NULL,
      toLocationId VARCHAR(64),
      toLocationName VARCHAR(160),
      destinationLocationName VARCHAR(160),
      status VARCHAR(32) NOT NULL,
      inTransitDispatched TINYINT(1) NOT NULL DEFAULT 0,
      inTransitDispatchedAt VARCHAR(64),
      inTransitTotalCost DECIMAL(14,2) DEFAULT 0,
      receiptConfirmedAt VARCHAR(64),
      dispatchedAt VARCHAR(64),
      dispatchDate VARCHAR(64),
      date VARCHAR(64),
      receivedAt VARCHAR(64),
      receivedDate VARCHAR(64),
      totalMeters DECIMAL(14,4) DEFAULT 0,
      totalRolls INT DEFAULT 0,
      dispatchedBy VARCHAR(128),
      dispatchedByStaffName VARCHAR(128),
      receivedBy VARCHAR(128),
      driverOrCourierName VARCHAR(128),
      driverPhone VARCHAR(64),
      vehicleNumber VARCHAR(64),
      transporterDetails TEXT,
      packedDate VARCHAR(64),
      packedBy VARCHAR(128),
      packageCount INT DEFAULT 0,
      loadedDate VARCHAR(64),
      loadedBy VARCHAR(128),
      onWayDate VARCHAR(64),
      handingOverDate VARCHAR(64),
      handedOverBy VARCHAR(128),
      destinationManagerConfirmed TINYINT(1) DEFAULT 0,
      destinationManagerName VARCHAR(128),
      destinationConfirmedDate VARCHAR(64),
      destinationInspectionNotes TEXT,
      discrepancies JSON,
      hasDiscrepancy TINYINT(1) DEFAULT 0,
      totalVarianceMeters DECIMAL(14,4) DEFAULT 0,
      totalVarianceCost DECIMAL(14,2) DEFAULT 0,
      timeline JSON,
      notes TEXT,
      items JSON
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'stock_transfers',
    ddl: `CREATE TABLE stock_transfers (
      id VARCHAR(64) PRIMARY KEY,
      transferNumber VARCHAR(64),
      fromLocationId VARCHAR(64) NOT NULL,
      toLocationId VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL,
      date VARCHAR(64),
      items JSON,
      notes TEXT,
      createdBy VARCHAR(128),
      transferredBy VARCHAR(128),
      receiptConfirmedAt VARCHAR(64),
      inTransitDispatched TINYINT(1) DEFAULT 0,
      inTransitDispatchedAt VARCHAR(64),
      inTransitTotalCost DECIMAL(14,2) DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'tailoring_orders',
    ddl: `CREATE TABLE tailoring_orders (
      id VARCHAR(64) PRIMARY KEY,
      orderNumber VARCHAR(64),
      customerId VARCHAR(64),
      customerName VARCHAR(255),
      customerPhone VARCHAR(64),
      garmentType VARCHAR(64),
      assignedTailorName VARCHAR(128),
      locationId VARCHAR(64) NOT NULL,
      fabricProvidedByCustomer TINYINT(1) DEFAULT 1,
      linkedFabricId VARCHAR(64),
      linkedFabricVariantId VARCHAR(64),
      linkedWarehouseLocationId VARCHAR(64),
      storeFabricName VARCHAR(255),
      storeFabricMeters DECIMAL(14,4) DEFAULT 0,
      fabricMetersConsumed DECIMAL(14,4) DEFAULT 0,
      metersConsumed DECIMAL(14,4) DEFAULT 0,
      bookingDate VARCHAR(64),
      trialDate VARCHAR(32),
      deliveryDate VARCHAR(32),
      status VARCHAR(32),
      measurements JSON,
      specialInstructions TEXT,
      stitchingCharge DECIMAL(14,2) DEFAULT 0,
      fabricCharge DECIMAL(14,2) DEFAULT 0,
      liningCharge DECIMAL(14,2) DEFAULT 0,
      materialCharge DECIMAL(14,2) DEFAULT 0,
      totalAmount DECIMAL(14,2) DEFAULT 0,
      advancePaid DECIMAL(14,2) DEFAULT 0,
      balanceDue DECIMAL(14,2) DEFAULT 0,
      takenBy VARCHAR(128),
      notes TEXT,
      wipJournalEntryId VARCHAR(96),
      actualMaterialCost DECIMAL(14,2) DEFAULT 0,
      materialUnitCostAtConsumption DECIMAL(14,4) DEFAULT 0,
      materialConsumedMovementId VARCHAR(96),
      updatedAt VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'inter_branch_settlements',
    ddl: `CREATE TABLE inter_branch_settlements (
      id VARCHAR(96) PRIMARY KEY,
      originLocationId VARCHAR(64),
      originLocationName VARCHAR(160),
      returningLocationId VARCHAR(64),
      returningLocationName VARCHAR(160),
      fromLocationId VARCHAR(64),
      toLocationId VARCHAR(64),
      type VARCHAR(48),
      customerName VARCHAR(255),
      customerPhone VARCHAR(64),
      itemSummary TEXT,
      returnNumber VARCHAR(64),
      invoiceNumber VARCHAR(64),
      amount DECIMAL(14,2) DEFAULT 0,
      status VARCHAR(32),
      referenceId VARCHAR(128),
      settlementMethod VARCHAR(64),
      settlementReferenceNumber VARCHAR(128),
      notes TEXT,
      settledAt VARCHAR(64),
      settledBy VARCHAR(128),
      createdBy VARCHAR(128),
      date VARCHAR(64)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'audit_events',
    ddl: `CREATE TABLE audit_events (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'sync_idempotency_keys',
    ddl: `CREATE TABLE sync_idempotency_keys (
      idempotencyKey VARCHAR(128) PRIMARY KEY,
      operationType VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL,
      resultDocId VARCHAR(128),
      conflictReason TEXT,
      resultPayload LONGTEXT,
      processedAt VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'whatsapp_notifications',
    ddl: `CREATE TABLE whatsapp_notifications (
      id VARCHAR(96) PRIMARY KEY,
      locationId VARCHAR(64),
      customerId VARCHAR(64),
      supplierId VARCHAR(64),
      customerName VARCHAR(255) NOT NULL,
      phoneNumber VARCHAR(64) NOT NULL,
      type VARCHAR(48) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'sent',
      provider VARCHAR(32),
      externalMessageId VARCHAR(160),
      campaignId VARCHAR(96),
      crmRuleId VARCHAR(96),
      templateKey VARCHAR(64),
      messageText LONGTEXT NOT NULL,
      errorMessage TEXT,
      waLinkUrl TEXT,
      sentBy VARCHAR(128) NOT NULL,
      sentAt VARCHAR(64) NOT NULL,
      deliveredAt VARCHAR(64),
      createdOffline TINYINT(1) NOT NULL DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'whatsapp_campaigns',
    ddl: `CREATE TABLE whatsapp_campaigns (
      id VARCHAR(96) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      locationId VARCHAR(64),
      templateKey VARCHAR(64),
      messageTemplate LONGTEXT NOT NULL,
      audienceSegment VARCHAR(48) NOT NULL,
      audienceFilterCity VARCHAR(128),
      recipientCount INT NOT NULL DEFAULT 0,
      sentCount INT NOT NULL DEFAULT 0,
      failedCount INT NOT NULL DEFAULT 0,
      queuedOfflineCount INT NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'completed',
      provider VARCHAR(32),
      scheduledAt VARCHAR(64),
      createdAt VARCHAR(64) NOT NULL,
      completedAt VARCHAR(64),
      createdBy VARCHAR(128) NOT NULL,
      recipientsSummary JSON
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'whatsapp_crm_rules',
    ddl: `CREATE TABLE whatsapp_crm_rules (
      id VARCHAR(96) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      triggerType VARCHAR(64) NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 1,
      daysOffset INT NOT NULL DEFAULT 0,
      cooldownDays INT NOT NULL DEFAULT 7,
      minAmountThreshold DECIMAL(14,2) DEFAULT 0,
      templateKey VARCHAR(64) NOT NULL,
      customMessageTemplate LONGTEXT,
      locationId VARCHAR(64),
      lastRunAt VARCHAR(64),
      lastDispatchedCount INT DEFAULT 0,
      updatedAt VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'whatsapp_provider_secrets',
    ddl: `CREATE TABLE whatsapp_provider_secrets (
      id VARCHAR(64) PRIMARY KEY,
      metaAccessToken TEXT,
      twilioAuthToken TEXT,
      customWebhookSecret TEXT,
      updatedAt VARCHAR(64) NOT NULL,
      updatedBy VARCHAR(128)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'supplier_payment_reminders',
    ddl: `CREATE TABLE supplier_payment_reminders (
      id VARCHAR(96) PRIMARY KEY,
      supplierId VARCHAR(64) NOT NULL,
      supplierName VARCHAR(255) NOT NULL,
      locationId VARCHAR(64),
      amount DECIMAL(14,2) NOT NULL DEFAULT 0,
      dueDate VARCHAR(32),
      nextDueDate VARCHAR(32),
      specificDate VARCHAR(32),
      reminderType VARCHAR(32) NOT NULL,
      recurrencePattern VARCHAR(32),
      recurringFrequency VARCHAR(32),
      recurringDay INT,
      invoiceOrPoRef VARCHAR(128),
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      notes TEXT,
      createdAt VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  {
    name: 'vendor_returns',
    ddl: `CREATE TABLE vendor_returns (
      id VARCHAR(96) PRIMARY KEY,
      returnNumber VARCHAR(64) NOT NULL,
      debitNoteNumber VARCHAR(64) NOT NULL,
      supplierId VARCHAR(64) NOT NULL,
      supplierName VARCHAR(255) NOT NULL,
      date VARCHAR(64) NOT NULL,
      locationId VARCHAR(64) NOT NULL,
      locationName VARCHAR(160),
      purchaseOrderId VARCHAR(64),
      originalBillNumber VARCHAR(64),
      items JSON,
      totalMeters DECIMAL(14,4) DEFAULT 0,
      subtotal DECIMAL(14,2) DEFAULT 0,
      taxAdjustment DECIMAL(14,2) DEFAULT 0,
      totalDebitAmount DECIMAL(14,2) NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'draft',
      settlementType VARCHAR(48) NOT NULL,
      transporterName VARCHAR(160),
      trackingOrDocketNumber VARCHAR(128),
      notes TEXT,
      createdBy VARCHAR(128) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
];

/**
 * Ensures the test database exists, resets all InnoDB tables cleanly, verifies MySQL 8.x/InnoDB,
 * and seeds chart_of_accounts + open fiscal_periods required by foreign keys.
 */
export async function resetAndSeedRealMysqlTestDb(
  cfg: RealMysqlTestConfig,
  postingDate = '2026-11-15'
): Promise<{ mysqlVersion: string }> {
  if (!/^[a-zA-Z0-9_]+$/.test(cfg.database)) {
    throw new Error(`Invalid test database name: ${cfg.database}`);
  }

  const rootConn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.ssl,
    connectTimeout: 8000,
  });

  try {
    await rootConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await rootConn.query(`USE \`${cfg.database}\``);

    const [verRows]: any = await rootConn.query('SELECT VERSION() AS version');
    const mysqlVersion = String(verRows?.[0]?.version || 'unknown');

    await rootConn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (let i = REAL_MYSQL_INNODB_TABLES.length - 1; i >= 0; i--) {
      await rootConn.query(`DROP TABLE IF EXISTS \`${REAL_MYSQL_INNODB_TABLES[i].name}\``);
    }
    for (const tbl of REAL_MYSQL_INNODB_TABLES) {
      await rootConn.query(tbl.ddl);
    }
    await rootConn.query('SET FOREIGN_KEY_CHECKS = 1');

    // Seed Chart of Accounts & Fiscal Period (required by MySQL InnoDB foreign keys)
    const coa = buildDefaultChartOfAccounts();
    for (const acct of coa) {
      await rootConn.query(
        'INSERT INTO `chart_of_accounts` (`id`, `code`, `name`, `classification`, `normalBalance`, `isControlAccount`, `controlType`, `isSystemLocked`, `active`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          acct.id,
          acct.code,
          acct.name,
          acct.classification,
          acct.normalBalance,
          acct.isControlAccount ? 1 : 0,
          acct.controlType || null,
          acct.isSystemLocked ? 1 : 0,
          acct.active ? 1 : 0,
        ]
      );
    }

    const periodsToSeed = new Map<string, ReturnType<typeof buildDefaultFiscalPeriod>>();
    const fpRequested = buildDefaultFiscalPeriod(postingDate);
    periodsToSeed.set(fpRequested.id, fpRequested);
    const todayIso = new Date().toISOString().slice(0, 10);
    const fpToday = buildDefaultFiscalPeriod(todayIso);
    periodsToSeed.set(fpToday.id, fpToday);

    for (const fp of periodsToSeed.values()) {
      await rootConn.query(
        'INSERT INTO `fiscal_periods` (`id`, `code`, `name`, `startDate`, `endDate`, `status`) VALUES (?, ?, ?, ?, ?, ?)',
        [fp.id, fp.code, fp.name, fp.startDate, fp.endDate, fp.status]
      );
    }

    return { mysqlVersion };
  } finally {
    await rootConn.end();
  }
}
