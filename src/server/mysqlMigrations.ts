import mysql from 'mysql2/promise';
import { REAL_MYSQL_INNODB_TABLES } from '../test-utils/mysqlRealInnoDbSchema';

export interface ServerMigrationStep {
  version: string;
  description: string;
  statements: string[];
}

const MIGRATION_001_TABLES = new Set([
  'store_settings',
  'locations',
  'warehouse_locations',
  'chart_of_accounts',
  'fiscal_periods',
  'fabrics',
  'staff_users',
  'staff_credentials_private',
  'customers',
  'suppliers',
]);

const MIGRATION_002_TABLES = new Set([
  'stock_balances',
  'stock_movements',
  'inventory_cost_snapshots',
  'journal_entries',
  'journal_lines',
  'sales',
  'returns',
  'return_vouchers',
  'customer_credit_accounts',
  'customer_credit_txs',
  'goods_received_notes',
  'inward_purchase_orders',
  'supplier_invoices',
  'supplier_transactions',
  'payment_allocations',
  'stock_transfer_notes',
  'stock_transfers',
  'inter_branch_settlements',
  'tailoring_orders',
  'cash_transactions',
  'bank_accounts',
  'cheques',
  'hand_exchanges',
  'audit_events',
  'sync_idempotency_keys',
]);

function extractDdlStatementsFor(names: Set<string>): string[] {
  return REAL_MYSQL_INNODB_TABLES.filter((t) => names.has(t.name)).map((t) =>
    t.ddl.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ')
  );
}

export const SERVER_MYSQL_MIGRATIONS: readonly ServerMigrationStep[] = [
  {
    version: 'migration_001',
    description: 'Core catalog, branches, warehouses, chart of accounts, staff directory & isolated credential vault',
    statements: [
      ...extractDdlStatementsFor(MIGRATION_001_TABLES),
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(64) PRIMARY KEY,
        appliedAt VARCHAR(64) NOT NULL,
        appliedBy VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS erp_bootstrap_state (
        id VARCHAR(32) PRIMARY KEY,
        completed TINYINT(1) NOT NULL DEFAULT 1,
        completedAt VARCHAR(64) NOT NULL,
        bootstrapAdminId VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS terminal_sessions (
        uid VARCHAR(128) PRIMARY KEY,
        staffId VARCHAR(64) NOT NULL,
        username VARCHAR(64) NOT NULL,
        role VARCHAR(64) NOT NULL,
        assignedLocationId VARCHAR(64),
        updatedAt VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    version: 'migration_002',
    description: 'Double-entry GL journals, immutable stock ledger, purchasing 3-way match, AR/AP, treasury & idempotency tables',
    statements: [
      ...extractDdlStatementsFor(MIGRATION_002_TABLES),
      `CREATE TABLE IF NOT EXISTS activity_logs (
        id VARCHAR(64) PRIMARY KEY,
        timestamp VARCHAR(64),
        action VARCHAR(128),
        actorId VARCHAR(64),
        performedBy VARCHAR(128),
        actorRole VARCHAR(64),
        summary TEXT,
        locationId VARCHAR(64),
        targetEntity VARCHAR(80),
        targetId VARCHAR(128),
        amount DECIMAL(14,2)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS pos_shifts (
        id VARCHAR(64) PRIMARY KEY,
        shiftNumber VARCHAR(64) UNIQUE NOT NULL,
        locationId VARCHAR(64),
        cashierId VARCHAR(64),
        operatorId VARCHAR(64),
        operatorName VARCHAR(128),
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
        closedAt VARCHAR(64),
        status VARCHAR(32) DEFAULT 'open'
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS system_alerts (
        id VARCHAR(128) PRIMARY KEY,
        sourceType VARCHAR(32) NOT NULL,
        category VARCHAR(64) NOT NULL,
        severity VARCHAR(32) NOT NULL,
        status VARCHAR(32) NOT NULL,
        title VARCHAR(255) NOT NULL,
        summary VARCHAR(500),
        locationId VARCHAR(64) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    version: 'migration_003',
    description: 'Security hardening: staff sessionVersion revocation column & idempotent result payload store',
    statements: [
      'ALTER TABLE `staff_users` ADD COLUMN `sessionVersion` INT NOT NULL DEFAULT 1',
      'ALTER TABLE `sync_idempotency_keys` ADD COLUMN `resultPayload` LONGTEXT',
    ],
  },
  {
    version: 'migration_004',
    description: 'Full production column parity (void/shift/transfer/cash/ledger) & operational tables',
    statements: [
      "ALTER TABLE `sales` ADD COLUMN `status` VARCHAR(32) DEFAULT 'completed'",
      'ALTER TABLE `sales` ADD COLUMN `voidReason` TEXT',
      'ALTER TABLE `sales` ADD COLUMN `authorizedBy` VARCHAR(128)',
      'ALTER TABLE `sales` ADD COLUMN `voidedAt` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `inTransitDispatchedAt` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `inTransitTotalCost` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `receiptConfirmedAt` VARCHAR(64)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `shiftId` VARCHAR(96)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `referenceId` VARCHAR(128)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `paymentMode` VARCHAR(32)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `performedBy` VARCHAR(128)',
      'ALTER TABLE `cash_transactions` ADD COLUMN `timestamp` VARCHAR(64)',
      'ALTER TABLE `pos_shifts` ADD COLUMN `operatorId` VARCHAR(64)',
      'ALTER TABLE `pos_shifts` ADD COLUMN `operatorName` VARCHAR(128)',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cashSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cardSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `creditSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `chequeSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `totalSalesAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `expectedCashAtClose` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `totalBillsProcessed` INT DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cashRefunds` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `cashExpenses` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `pos_shifts` ADD COLUMN `nonSaleCashIn` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `bank_accounts` ADD COLUMN `bankName` VARCHAR(128)',
      'ALTER TABLE `bank_accounts` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `bank_accounts` ADD COLUMN `balance` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `description` TEXT',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `createdBy` VARCHAR(128)',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `createdBy` VARCHAR(128)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `originLocationId` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `returningLocationId` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `referenceId` VARCHAR(128)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `createdBy` VARCHAR(128)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `date` VARCHAR(64)',
      'ALTER TABLE `activity_logs` ADD COLUMN `performedBy` VARCHAR(128)',
      'ALTER TABLE `activity_logs` ADD COLUMN `actorRole` VARCHAR(64)',
      'ALTER TABLE `activity_logs` ADD COLUMN `targetEntity` VARCHAR(80)',
      'ALTER TABLE `activity_logs` ADD COLUMN `targetId` VARCHAR(128)',
      'ALTER TABLE `activity_logs` ADD COLUMN `amount` DECIMAL(14,2)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `linkedFabricId` VARCHAR(64)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `fabricMetersConsumed` DECIMAL(14,4) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `metersConsumed` DECIMAL(14,4) DEFAULT 0',
      'ALTER TABLE `fabrics` ADD COLUMN `locationId` VARCHAR(64)',
      'ALTER TABLE `fabrics` ADD COLUMN `offerPrice` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `fabrics` ADD COLUMN `barcodePriceVariants` JSON',
      `CREATE TABLE IF NOT EXISTS pricing_rules (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        locationId VARCHAR(64),
        active TINYINT(1) NOT NULL DEFAULT 1,
        priority INT DEFAULT 0,
        rulesPayload JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS rfqs (
        id VARCHAR(64) PRIMARY KEY,
        rfqNumber VARCHAR(64),
        supplierId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        status VARCHAR(32),
        items JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS supplier_quotations (
        id VARCHAR(64) PRIMARY KEY,
        quotationNumber VARCHAR(64),
        supplierId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        status VARCHAR(32),
        items JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS fabric_remnants (
        id VARCHAR(64) PRIMARY KEY,
        fabricId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        lengthMeters DECIMAL(14,4) NOT NULL DEFAULT 0,
        totalDiscountedPrice DECIMAL(14,2) NOT NULL DEFAULT 0
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS branch_chats (
        id VARCHAR(96) PRIMARY KEY,
        locationId VARCHAR(64) NOT NULL,
        customerName VARCHAR(150),
        message TEXT,
        timestamp VARCHAR(64)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS storefront_orders (
        id VARCHAR(64) PRIMARY KEY,
        orderNumber VARCHAR(64),
        locationId VARCHAR(64),
        status VARCHAR(32),
        grandTotal DECIMAL(14,2) DEFAULT 0,
        items JSON
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS storefront_sessions (
        id VARCHAR(96) PRIMARY KEY,
        durationSeconds INT DEFAULT 0,
        deviceType VARCHAR(32),
        timestamp VARCHAR(64)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS float_discrepancy_alerts (
        id VARCHAR(96) PRIMARY KEY,
        locationId VARCHAR(64) NOT NULL,
        shiftId VARCHAR(96),
        amount DECIMAL(14,2) DEFAULT 0,
        status VARCHAR(32)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS day_closing_reports (
        id VARCHAR(96) PRIMARY KEY,
        locationId VARCHAR(64) NOT NULL,
        date VARCHAR(32) NOT NULL,
        totalSales DECIMAL(14,2) DEFAULT 0,
        closedBy VARCHAR(128)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS purchase_orders (
        id VARCHAR(64) PRIMARY KEY,
        poNumber VARCHAR(64),
        supplierId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        totalAmount DECIMAL(14,2) DEFAULT 0,
        status VARCHAR(32)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS wholesale_orders (
        id VARCHAR(64) PRIMARY KEY,
        orderNumber VARCHAR(64),
        customerId VARCHAR(64),
        locationId VARCHAR(64) NOT NULL,
        totalAmount DECIMAL(14,2) DEFAULT 0,
        status VARCHAR(32)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    ],
  },
  {
    version: 'migration_005',
    description: 'V19 Management Intelligence: nullable saleChannel dimension and analytics indexes (existing rows stay NULL -> UNKNOWN)',
    statements: [
      'ALTER TABLE `sales` ADD COLUMN `saleChannel` VARCHAR(24) NULL',
      'CREATE INDEX `idx_sales_channel_date` ON `sales` (`saleChannel`, `date`)',
      'ALTER TABLE `returns` ADD COLUMN `saleChannel` VARCHAR(24) NULL',
      'CREATE INDEX `idx_returns_loc_date` ON `returns` (`locationId`, `date`)',
      'ALTER TABLE `journal_entries` ADD COLUMN `saleChannel` VARCHAR(24) NULL',
      'CREATE INDEX `idx_je_channel_date` ON `journal_entries` (`saleChannel`, `postingDate`)',
    ],
  },
  {
    version: 'migration_006',
    description: 'Full vendor/supplier profile column parity (contactPerson, city, address, taxNumber, bankDetails, paymentTermsDays, notes, status)',
    statements: [
      'ALTER TABLE `suppliers` ADD COLUMN `contactPerson` VARCHAR(255)',
      'ALTER TABLE `suppliers` ADD COLUMN `city` VARCHAR(128)',
      'ALTER TABLE `suppliers` ADD COLUMN `address` TEXT',
      'ALTER TABLE `suppliers` ADD COLUMN `taxNumber` VARCHAR(64)',
      'ALTER TABLE `suppliers` ADD COLUMN `bankDetails` JSON',
      'ALTER TABLE `suppliers` ADD COLUMN `paymentTermsDays` INT DEFAULT 0',
      'ALTER TABLE `suppliers` ADD COLUMN `notes` TEXT',
      "ALTER TABLE `suppliers` ADD COLUMN `status` VARCHAR(32) DEFAULT 'active'",
    ],
  },
  {
    version: 'migration_007',
    description: 'Add settingsJson column to store_settings so all non-secret global store settings persist authoritatively in MySQL',
    statements: [
      'ALTER TABLE `store_settings` ADD COLUMN `settingsJson` JSON',
    ],
  },
  {
    version: 'migration_008',
    description: 'Full cheque lifecycle, 3rd-party endorsement, reminder, bank account metadata, hand exchange, and subledger column parity',
    statements: [
      'ALTER TABLE `cheques` ADD COLUMN `partyType` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `bankAccountId` VARCHAR(64)',
      'ALTER TABLE `cheques` ADD COLUMN `issueDate` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `clearedDate` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `bouncedDate` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `bounceReason` TEXT',
      'ALTER TABLE `cheques` ADD COLUMN `relatedInvoiceOrPo` VARCHAR(128)',
      'ALTER TABLE `cheques` ADD COLUMN `relatedSaleId` VARCHAR(64)',
      'ALTER TABLE `cheques` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `cheques` ADD COLUMN `accountingState` VARCHAR(48)',
      'ALTER TABLE `cheques` ADD COLUMN `partyAccountDeltaApplied` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `cheques` ADD COLUMN `linkedCustomerTxId` VARCHAR(96)',
      'ALTER TABLE `cheques` ADD COLUMN `linkedSupplierTxId` VARCHAR(96)',
      'ALTER TABLE `cheques` ADD COLUMN `isThirdPartyEndorsed` TINYINT(1) NOT NULL DEFAULT 0',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedToSupplierId` VARCHAR(64)',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedToSupplierName` VARCHAR(255)',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedDate` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedBy` VARCHAR(128)',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedNotes` TEXT',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedAccountingState` VARCHAR(48)',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedSupplierDeltaApplied` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `cheques` ADD COLUMN `endorsedSupplierTxId` VARCHAR(96)',
      'ALTER TABLE `cheques` ADD COLUMN `bankBalanceApplied` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `cheques` ADD COLUMN `reminderEnabled` TINYINT(1) NOT NULL DEFAULT 0',
      'ALTER TABLE `cheques` ADD COLUMN `reminderDate` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `reminderDaysBefore` INT DEFAULT 2',
      'ALTER TABLE `cheques` ADD COLUMN `reminderNotes` TEXT',
      'ALTER TABLE `cheques` ADD COLUMN `statusHistory` JSON',
      'ALTER TABLE `cheques` ADD COLUMN `updatedAt` VARCHAR(64)',
      'ALTER TABLE `bank_accounts` ADD COLUMN `accountType` VARCHAR(64)',
      'ALTER TABLE `bank_accounts` ADD COLUMN `branch` VARCHAR(128)',
      "ALTER TABLE `bank_accounts` ADD COLUMN `currency` VARCHAR(16) DEFAULT 'USD'",
      'ALTER TABLE `hand_exchanges` ADD COLUMN `partyPhone` VARCHAR(64)',
      'ALTER TABLE `hand_exchanges` ADD COLUMN `direction` VARCHAR(16)',
      'ALTER TABLE `hand_exchanges` ADD COLUMN `settledAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `hand_exchanges` ADD COLUMN `purpose` TEXT',
      'ALTER TABLE `hand_exchanges` ADD COLUMN `expectedReturnDate` VARCHAR(32)',
      'ALTER TABLE `hand_exchanges` ADD COLUMN `settlementNotes` TEXT',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `receiptNumber` VARCHAR(64)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `handledBy` VARCHAR(128)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `fromType` VARCHAR(32)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `fromDetails` VARCHAR(255)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `toType` VARCHAR(32)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `toDetails` VARCHAR(255)',
      'ALTER TABLE `customer_credit_txs` ADD COLUMN `bankAccountId` VARCHAR(64)',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `supplierName` VARCHAR(255)',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `itemsSummary` TEXT',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `lineItems` JSON',
      'ALTER TABLE `supplier_transactions` ADD COLUMN `vendorReturnId` VARCHAR(64)',
    ],
  },
  {
    version: 'migration_009',
    description: 'Cheque Manager extended fields: branch/account/dates, own vs third-party owner, archive safety, replacement link, recurring alarm reminders, and attachments',
    statements: [
      'ALTER TABLE `cheques` ADD COLUMN `branchName` VARCHAR(120)',
      'ALTER TABLE `cheques` ADD COLUMN `accountReference` VARCHAR(120)',
      'ALTER TABLE `cheques` ADD COLUMN `receivedOrIssuedDate` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `expectedDepositDate` VARCHAR(32)',
      'ALTER TABLE `cheques` ADD COLUMN `isOwnCheque` TINYINT(1) NOT NULL DEFAULT 1',
      'ALTER TABLE `cheques` ADD COLUMN `originalOwnerName` VARCHAR(255)',
      'ALTER TABLE `cheques` ADD COLUMN `originalOwnerAccount` VARCHAR(120)',
      'ALTER TABLE `cheques` ADD COLUMN `isArchived` TINYINT(1) NOT NULL DEFAULT 0',
      'ALTER TABLE `cheques` ADD COLUMN `archivedAt` VARCHAR(64)',
      'ALTER TABLE `cheques` ADD COLUMN `archivedBy` VARCHAR(128)',
      'ALTER TABLE `cheques` ADD COLUMN `replacedByChequeId` VARCHAR(96)',
      'ALTER TABLE `cheques` ADD COLUMN `reminderConfigJson` LONGTEXT',
      'ALTER TABLE `cheques` ADD COLUMN `attachmentsJson` LONGTEXT',
    ],
  },
  {
    version: 'migration_010',
    description: 'WhatsApp Marketing, Automated CRM Rules, server-only WhatsApp Secret Vault, Vendor Returns, Supplier Payment Reminders, and full every-tab operational MySQL column parity',
    statements: [
      `CREATE TABLE IF NOT EXISTS whatsapp_notifications (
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
        createdOffline TINYINT(1) NOT NULL DEFAULT 0,
        INDEX idx_wa_notif_sentat (sentAt),
        INDEX idx_wa_notif_cust (customerId)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS whatsapp_campaigns (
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
      `CREATE TABLE IF NOT EXISTS whatsapp_crm_rules (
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
      `CREATE TABLE IF NOT EXISTS whatsapp_provider_secrets (
        id VARCHAR(64) PRIMARY KEY,
        metaAccessToken TEXT,
        twilioAuthToken TEXT,
        customWebhookSecret TEXT,
        updatedAt VARCHAR(64) NOT NULL,
        updatedBy VARCHAR(128)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      `CREATE TABLE IF NOT EXISTS supplier_payment_reminders (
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
      `CREATE TABLE IF NOT EXISTS vendor_returns (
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
      'ALTER TABLE `fabric_remnants` ADD COLUMN `originalFabricId` VARCHAR(64)',
      'ALTER TABLE `fabric_remnants` ADD COLUMN `fabricName` VARCHAR(255)',
      'ALTER TABLE `fabric_remnants` ADD COLUMN `fabricCode` VARCHAR(64)',
      'ALTER TABLE `fabric_remnants` ADD COLUMN `originalRetailPricePerMeter` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `fabric_remnants` ADD COLUMN `discountPercent` DECIMAL(7,2) DEFAULT 0',
      'ALTER TABLE `fabric_remnants` ADD COLUMN `barcode` VARCHAR(64)',
      "ALTER TABLE `fabric_remnants` ADD COLUMN `status` VARCHAR(32) DEFAULT 'available'",
      'ALTER TABLE `fabric_remnants` ADD COLUMN `createdAt` VARCHAR(64)',
      'ALTER TABLE `fabric_remnants` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `reportNumber` VARCHAR(64)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `locationName` VARCHAR(160)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `closedDate` VARCHAR(32)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `closedTime` VARCHAR(32)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `cashierName` VARCHAR(128)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `cashierUserId` VARCHAR(64)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `shift` VARCHAR(32)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `managerName` VARCHAR(128)',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `grossSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalGrossSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `netSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `taxCollected` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `discountGiven` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalDiscountsGiven` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `billsCount` INT DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalInvoicesCount` INT DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `itemsSoldCount` INT DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalRefundsAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `cashSalesExpected` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalCashSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `cardSalesTotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalCardSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `upiSalesTotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalUpiSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `chequeSalesTotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalChequeSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `creditUdharSalesTotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `totalCreditSales` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `openingFloat` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `openingCashFloat` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `cashInExpenses` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `expectedCashInDrawer` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `actualCountedCash` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `countedPhysicalCash` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `varianceAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `cashVariance` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `varianceReason` TEXT',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `denominations` JSON',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `denominationBreakdown` JSON',
      "ALTER TABLE `day_closing_reports` ADD COLUMN `status` VARCHAR(32) DEFAULT 'closed'",
      'ALTER TABLE `day_closing_reports` ADD COLUMN `isSignedOff` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `day_closing_reports` ADD COLUMN `timestamp` VARCHAR(64)',
      'ALTER TABLE `purchase_orders` ADD COLUMN `supplierName` VARCHAR(255)',
      'ALTER TABLE `purchase_orders` ADD COLUMN `millLocation` VARCHAR(160)',
      'ALTER TABLE `purchase_orders` ADD COLUMN `contactPerson` VARCHAR(160)',
      'ALTER TABLE `purchase_orders` ADD COLUMN `orderDate` VARCHAR(32)',
      'ALTER TABLE `purchase_orders` ADD COLUMN `expectedDate` VARCHAR(32)',
      'ALTER TABLE `purchase_orders` ADD COLUMN `items` JSON',
      'ALTER TABLE `purchase_orders` ADD COLUMN `paidAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `purchase_orders` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `buyerName` VARCHAR(255)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `companyName` VARCHAR(255)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `phone` VARCHAR(64)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `email` VARCHAR(160)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `destinationCity` VARCHAR(128)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `orderDate` VARCHAR(32)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `deliveryDueDate` VARCHAR(32)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `items` JSON',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `subtotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `taxAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `shippingCharges` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `paidAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `paymentStatus` VARCHAR(32)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `transporterName` VARCHAR(160)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `baleCount` INT DEFAULT 0',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `trackingNumber` VARCHAR(128)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `saleId` VARCHAR(64)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `invoiceNumber` VARCHAR(64)',
      'ALTER TABLE `wholesale_orders` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `stock_transfers` ADD COLUMN `transferredBy` VARCHAR(128)',
      'ALTER TABLE `stock_transfers` ADD COLUMN `receiptConfirmedAt` VARCHAR(64)',
      'ALTER TABLE `stock_transfers` ADD COLUMN `inTransitDispatched` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `stock_transfers` ADD COLUMN `inTransitDispatchedAt` VARCHAR(64)',
      'ALTER TABLE `stock_transfers` ADD COLUMN `inTransitTotalCost` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `transferNumber` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `fromLocationId` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `fromLocationName` VARCHAR(160)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `sourceLocationName` VARCHAR(160)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `toLocationId` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `toLocationName` VARCHAR(160)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `destinationLocationName` VARCHAR(160)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `dispatchDate` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `date` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `receivedDate` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `totalMeters` DECIMAL(14,4) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `totalRolls` INT DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `dispatchedBy` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `dispatchedByStaffName` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `receivedBy` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `driverOrCourierName` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `driverPhone` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `vehicleNumber` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `transporterDetails` TEXT',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `packedDate` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `packedBy` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `packageCount` INT DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `loadedDate` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `loadedBy` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `onWayDate` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `handingOverDate` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `handedOverBy` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `destinationManagerConfirmed` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `destinationManagerName` VARCHAR(128)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `destinationConfirmedDate` VARCHAR(64)',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `destinationInspectionNotes` TEXT',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `discrepancies` JSON',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `hasDiscrepancy` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `totalVarianceMeters` DECIMAL(14,4) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `totalVarianceCost` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `timeline` JSON',
      'ALTER TABLE `stock_transfer_notes` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `customerPhone` VARCHAR(64)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `garmentType` VARCHAR(64)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `assignedTailorName` VARCHAR(128)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `fabricProvidedByCustomer` TINYINT(1) DEFAULT 1',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `storeFabricName` VARCHAR(255)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `storeFabricMeters` DECIMAL(14,4) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `trialDate` VARCHAR(32)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `deliveryDate` VARCHAR(32)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `measurements` JSON',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `specialInstructions` TEXT',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `stitchingCharge` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `fabricCharge` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `liningCharge` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `materialCharge` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `linkedFabricVariantId` VARCHAR(64)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `linkedWarehouseLocationId` VARCHAR(64)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `wipJournalEntryId` VARCHAR(96)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `totalAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `advancePaid` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `balanceDue` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `takenBy` VARCHAR(128)',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `tailoring_orders` ADD COLUMN `updatedAt` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `sessionToken` VARCHAR(128)',
      'ALTER TABLE `branch_chats` ADD COLUMN `customerPhone` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `locationName` VARCHAR(160)',
      'ALTER TABLE `branch_chats` ADD COLUMN `counterName` VARCHAR(128)',
      'ALTER TABLE `branch_chats` ADD COLUMN `fabricId` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `fabricCode` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `fabricName` VARCHAR(255)',
      'ALTER TABLE `branch_chats` ADD COLUMN `fabricColor` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `fabricPrice` DECIMAL(14,2)',
      'ALTER TABLE `branch_chats` ADD COLUMN `fabricImageUrl` TEXT',
      'ALTER TABLE `branch_chats` ADD COLUMN `status` VARCHAR(32)',
      'ALTER TABLE `branch_chats` ADD COLUMN `hasCashierReplied` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `branch_chats` ADD COLUMN `createdAt` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `expiresAt` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `lastActivityAt` VARCHAR(64)',
      'ALTER TABLE `branch_chats` ADD COLUMN `messages` JSON',
      'ALTER TABLE `branch_chats` ADD COLUMN `unreadByCashierCount` INT DEFAULT 0',
      'ALTER TABLE `branch_chats` ADD COLUMN `unreadByCustomerCount` INT DEFAULT 0',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `visitorId` VARCHAR(96)',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `isReturningVisitor` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `startedAt` VARCHAR(64)',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `lastActiveAt` VARCHAR(64)',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `entryMode` VARCHAR(32)',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `isStaffPreview` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `totalProductViews` INT DEFAULT 0',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `totalInquiries` INT DEFAULT 0',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `productViews` JSON',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `categoriesBrowsed` JSON',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `searchQueries` JSON',
      'ALTER TABLE `storefront_sessions` ADD COLUMN `offersFilterUsed` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `storefront_orders` ADD COLUMN `customerName` VARCHAR(255)',
      'ALTER TABLE `storefront_orders` ADD COLUMN `customerPhone` VARCHAR(64)',
      'ALTER TABLE `storefront_orders` ADD COLUMN `customerEmail` VARCHAR(160)',
      'ALTER TABLE `storefront_orders` ADD COLUMN `deliveryAddress` TEXT',
      'ALTER TABLE `storefront_orders` ADD COLUMN `paymentMethod` VARCHAR(32)',
      'ALTER TABLE `storefront_orders` ADD COLUMN `paymentStatus` VARCHAR(32)',
      'ALTER TABLE `storefront_orders` ADD COLUMN `subtotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `storefront_orders` ADD COLUMN `taxAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `storefront_orders` ADD COLUMN `shippingCharges` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `storefront_orders` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `storefront_orders` ADD COLUMN `createdAt` VARCHAR(64)',
      'ALTER TABLE `storefront_orders` ADD COLUMN `updatedAt` VARCHAR(64)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `shiftNumber` VARCHAR(64)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `locationName` VARCHAR(160)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `counterName` VARCHAR(128)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `operatorId` VARCHAR(64)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `operatorName` VARCHAR(128)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `previousShiftClosingFloat` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `enteredOpeningFloat` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `discrepancyAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `timestamp` VARCHAR(64)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `resolved` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `resolvedBy` VARCHAR(128)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `resolvedAt` VARCHAR(64)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `resolutionNotes` TEXT',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `dismissed` TINYINT(1) DEFAULT 0',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `dismissedBy` VARCHAR(128)',
      'ALTER TABLE `float_discrepancy_alerts` ADD COLUMN `dismissedAt` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `details` TEXT',
      'ALTER TABLE `system_alerts` ADD COLUMN `locationName` VARCHAR(160)',
      'ALTER TABLE `system_alerts` ADD COLUMN `operatorId` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `operatorName` VARCHAR(128)',
      'ALTER TABLE `system_alerts` ADD COLUMN `referenceId` VARCHAR(128)',
      'ALTER TABLE `system_alerts` ADD COLUMN `sourceRecordId` VARCHAR(128)',
      'ALTER TABLE `system_alerts` ADD COLUMN `metricPrimary` DECIMAL(14,2)',
      'ALTER TABLE `system_alerts` ADD COLUMN `metricSecondary` DECIMAL(14,2)',
      'ALTER TABLE `system_alerts` ADD COLUMN `daysDelta` INT',
      'ALTER TABLE `system_alerts` ADD COLUMN `urgencyScore` INT',
      'ALTER TABLE `system_alerts` ADD COLUMN `navTab` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `navSubTab` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `navFilter` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `navId` VARCHAR(128)',
      'ALTER TABLE `system_alerts` ADD COLUMN `signature` VARCHAR(255)',
      'ALTER TABLE `system_alerts` ADD COLUMN `createdAt` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `timestamp` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `updatedAt` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `resolvedAt` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `resolvedBy` VARCHAR(128)',
      'ALTER TABLE `system_alerts` ADD COLUMN `resolutionNotes` TEXT',
      'ALTER TABLE `system_alerts` ADD COLUMN `clearedAt` VARCHAR(64)',
      'ALTER TABLE `system_alerts` ADD COLUMN `clearedBy` VARCHAR(128)',
      'ALTER TABLE `system_alerts` ADD COLUMN `metadata` JSON',
      'ALTER TABLE `rfqs` ADD COLUMN `branchId` VARCHAR(64)',
      'ALTER TABLE `rfqs` ADD COLUMN `supplierName` VARCHAR(255)',
      'ALTER TABLE `rfqs` ADD COLUMN `title` VARCHAR(255)',
      'ALTER TABLE `rfqs` ADD COLUMN `requestDate` VARCHAR(32)',
      'ALTER TABLE `rfqs` ADD COLUMN `requiredByDate` VARCHAR(32)',
      'ALTER TABLE `rfqs` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `rfqs` ADD COLUMN `createdBy` VARCHAR(128)',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `branchId` VARCHAR(64)',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `rfqId` VARCHAR(64)',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `supplierName` VARCHAR(255)',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `quoteDate` VARCHAR(32)',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `validUntil` VARCHAR(32)',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `subtotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `taxAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `totalAmount` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `grandTotal` DECIMAL(14,2) DEFAULT 0',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `leadTimeDays` INT DEFAULT 0',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `supplier_quotations` ADD COLUMN `linkedPoId` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `type` VARCHAR(48)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `customerName` VARCHAR(255)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `customerPhone` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `originLocationName` VARCHAR(160)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `returningLocationName` VARCHAR(160)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `itemSummary` TEXT',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `returnNumber` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `invoiceNumber` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `settlementMethod` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `settlementReferenceNumber` VARCHAR(128)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `notes` TEXT',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `settledAt` VARCHAR(64)',
      'ALTER TABLE `inter_branch_settlements` ADD COLUMN `settledBy` VARCHAR(128)',
    ],
  },
  {
    version: 'migration_011',
    description: 'Persist branch custom settings, email, and manager on locations, referenceId on whatsapp_notifications, and exact cooldownHours on whatsapp_crm_rules',
    statements: [
      'ALTER TABLE `locations` ADD COLUMN `email` VARCHAR(160)',
      'ALTER TABLE `locations` ADD COLUMN `managerName` VARCHAR(160)',
      'ALTER TABLE `locations` ADD COLUMN `branchSettings` JSON',
      'ALTER TABLE `whatsapp_notifications` ADD COLUMN `referenceId` VARCHAR(128)',
      'ALTER TABLE `whatsapp_crm_rules` ADD COLUMN `cooldownHours` INT NOT NULL DEFAULT 48',
    ],
  },
];

export const MIGRATION_VERSION_MAP = new Map<string, ServerMigrationStep>(
  SERVER_MYSQL_MIGRATIONS.map((step) => [step.version, step])
);

export function resolveMigrationPlan(requestedVersion: string): {
  ok: boolean;
  steps?: ServerMigrationStep[];
  error?: string;
} {
  const normalized = String(requestedVersion || 'latest').trim();
  if (normalized === 'latest') {
    return { ok: true, steps: [...SERVER_MYSQL_MIGRATIONS] };
  }
  const idx = SERVER_MYSQL_MIGRATIONS.findIndex((s) => s.version === normalized);
  if (idx < 0) {
    return {
      ok: false,
      error: `Unknown server migration version "${requestedVersion}". Allowed versions: ${SERVER_MYSQL_MIGRATIONS.map((s) => s.version).join(', ')}, latest.`,
    };
  }
  return { ok: true, steps: SERVER_MYSQL_MIGRATIONS.slice(0, idx + 1) };
}

const MIGRATION_ADVISORY_LOCK_NAME = 'razt_schema_migration';

export async function applyServerMysqlMigrations(params: {
  conn: mysql.Connection;
  requestedVersion: string;
  actorId: string;
  lockTimeoutSec?: number;
}): Promise<{ appliedVersions: string[]; skippedVersions: string[]; tables: string[]; retriedVersions?: string[] }> {
  const { conn, requestedVersion, actorId, lockTimeoutSec = 30 } = params;
  const plan = resolveMigrationPlan(requestedVersion);
  if (!plan.ok || !plan.steps) {
    const err = new Error(plan.error || 'Unknown migration version.') as Error & { code: string };
    err.code = 'UNKNOWN_MIGRATION_VERSION';
    throw err;
  }

  let lockAcquired = false;
  const [lockRows]: any = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [
    MIGRATION_ADVISORY_LOCK_NAME,
    Math.max(1, Math.min(300, Math.trunc(lockTimeoutSec))),
  ]);
  const acquiredVal = Array.isArray(lockRows) ? lockRows[0]?.acquired : null;
  if (acquiredVal === 1 || acquiredVal === '1') {
    lockAcquired = true;
  } else if (acquiredVal === 0 || acquiredVal === '0') {
    const err = new Error(
      `Could not acquire migration advisory lock "${MIGRATION_ADVISORY_LOCK_NAME}" within ${lockTimeoutSec}s. Another migration may be running.`
    ) as Error & { code: string };
    err.code = 'MIGRATION_LOCK_TIMEOUT';
    throw err;
  } else {
    const err = new Error(
      `Migration advisory lock "${MIGRATION_ADVISORY_LOCK_NAME}" returned unexpected value (${String(acquiredVal)}).`
    ) as Error & { code: string };
    err.code = 'MIGRATION_LOCK_ERROR';
    throw err;
  }

  try {
    await conn.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(64) PRIMARY KEY,
        appliedAt VARCHAR(64) NOT NULL,
        appliedBy VARCHAR(64) NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'applied',
        lastError TEXT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );

    try {
      await conn.query(`ALTER TABLE schema_migrations ADD COLUMN status VARCHAR(24) NOT NULL DEFAULT 'applied'`);
    } catch (err: any) {
      if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
    }
    try {
      await conn.query(`ALTER TABLE schema_migrations ADD COLUMN lastError TEXT`);
    } catch (err: any) {
      if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
    }

    const [existingRows]: any = await conn.query('SELECT version, status FROM `schema_migrations`');
    const statusByVersion = new Map<string, string>();
    if (Array.isArray(existingRows)) {
      for (const r of existingRows) {
        statusByVersion.set(String(r.version), String(r.status || 'applied'));
      }
    }

    const appliedVersions: string[] = [];
    const skippedVersions: string[] = [];
    const retriedVersions: string[] = [];

    for (const step of plan.steps) {
      const prevStatus = statusByVersion.get(step.version);
      if (prevStatus === 'applied') {
        skippedVersions.push(step.version);
        continue;
      }

      const nowIso = new Date().toISOString();
      if (prevStatus === 'running' || prevStatus === 'failed') {
        retriedVersions.push(step.version);
        await conn.query(
          'UPDATE `schema_migrations` SET `status` = ?, `appliedAt` = ?, `appliedBy` = ?, `lastError` = NULL WHERE `version` = ?',
          ['running', nowIso, actorId, step.version]
        );
      } else {
        await conn.query(
          'INSERT INTO `schema_migrations` (`version`, `appliedAt`, `appliedBy`, `status`, `lastError`) VALUES (?, ?, ?, ?, NULL)',
          [step.version, nowIso, actorId, 'running']
        );
      }

      try {
        for (const stmt of step.statements) {
          try {
            await conn.query(stmt);
          } catch (err: any) {
            if (
              err?.code === 'ER_DUP_FIELDNAME' ||
              err?.code === 'ER_TABLE_EXISTS_ERROR' ||
              err?.code === 'ER_DUP_KEYNAME'
            ) {
              continue;
            }
            throw err;
          }
        }
        await conn.query(
          'UPDATE `schema_migrations` SET `status` = ?, `appliedAt` = ?, `lastError` = NULL WHERE `version` = ?',
          ['applied', new Date().toISOString(), step.version]
        );
        appliedVersions.push(step.version);
      } catch (err: any) {
        const message = String(err?.message || err || 'Unknown migration error').slice(0, 1000);
        try {
          await conn.query(
            'UPDATE `schema_migrations` SET `status` = ?, `lastError` = ? WHERE `version` = ?',
            ['failed', message, step.version]
          );
        } catch {}
        throw err;
      }
    }

    let tables: string[] = [];
    try {
      const [tableRows]: any = await conn.query('SHOW TABLES');
      tables = Array.isArray(tableRows) ? tableRows.map((t: any) => String(Object.values(t)[0])) : [];
    } catch {
      tables = [];
    }

    return { appliedVersions, skippedVersions, tables, retriedVersions };
  } finally {
    if (lockAcquired) {
      try {
        await conn.query('SELECT RELEASE_LOCK(?)', [MIGRATION_ADVISORY_LOCK_NAME]);
      } catch {}
    }
  }
}
