-- ============================================================================
-- RAZT ERP — Complete MySQL 8.x / InnoDB Database Schema & Optional Temp Admin
-- ============================================================================
-- Version: Matches SERVER_MYSQL_MIGRATIONS (migration_001 through migration_005)
-- Engine:  MySQL 8.x (InnoDB, utf8mb4, strict FOREIGN KEY & CHECK constraints)
-- Tables:  52 total (50 allowlisted ERP tables + schema_migrations + erp_bootstrap_state)
--
-- HOW TO USE:
--   1. Create your database first (or uncomment the CREATE DATABASE / USE lines):
--        CREATE DATABASE IF NOT EXISTS `textile_pos_erp`
--          DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
--        USE `textile_pos_erp`;
--
--   2. Import this file via MySQL CLI, phpMyAdmin, DBeaver, or MySQL Workbench:
--        mysql -u YOUR_USER -p textile_pos_erp < database/razt_mysql_schema.sql
--
-- ============================================================================
-- TEMPORARY SUPER ADMIN CREDENTIALS (IMPORTANT — CHANGE IMMEDIATELY!)
-- ============================================================================
--   Username : superadmin
--   Password : Razt!Temp#2026!ChangeMe
--   PIN      : 739182
--   Role     : super_admin (assignedLocationId = 'all', active = 1)
--
-- SECURITY NOTICE:
--   * Passwords and PINs are NEVER stored in plaintext in MySQL.
--     The INSERT into `staff_credentials_private` below stores real server-
--     compatible `scrypt$<salt>$<hexDigest>` hashes generated using Node
--     `crypto.scryptSync(secret, salt, 32)` (matching `src/server/erpAuth.ts`).
--   * Log in immediately after importing and change BOTH the password and PIN
--     under: Settings -> Admin Controls & Roles. Changing the password/PIN
--     automatically rotates `sessionVersion` and revokes old sessions.
--   * IF YOU WANT TO USE THE IN-APP FRESH-INSTALL SETUP WIZARD INSTEAD:
--     Delete or comment out "SECTION 6: TEMPORARY SUPER ADMIN SEED" below
--     before importing so `staff_users`, `staff_credentials_private`, and
--     `erp_bootstrap_state` remain empty. RAZT will then prompt you to create
--     your own Super Admin safely in the browser UI.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

-- Uncomment if creating the database from this script:
-- CREATE DATABASE IF NOT EXISTS `textile_pos_erp`
--   DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- USE `textile_pos_erp`;

-- ============================================================================
-- SECTION 1: SYSTEM, MIGRATION, BOOTSTRAP & SESSION TABLES (3 tables)
-- ============================================================================

CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `version` VARCHAR(64) PRIMARY KEY,
  `appliedAt` VARCHAR(64) NOT NULL,
  `appliedBy` VARCHAR(64) NOT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'applied',
  `lastError` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `erp_bootstrap_state` (
  `id` VARCHAR(32) PRIMARY KEY,
  `completed` TINYINT(1) NOT NULL DEFAULT 1,
  `completedAt` VARCHAR(64) NOT NULL,
  `bootstrapAdminId` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `terminal_sessions` (
  `uid` VARCHAR(128) PRIMARY KEY,
  `staffId` VARCHAR(64) NOT NULL,
  `username` VARCHAR(64) NOT NULL,
  `role` VARCHAR(64) NOT NULL,
  `assignedLocationId` VARCHAR(64),
  `updatedAt` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- SECTION 2: CORE CONFIG, BRANCHES, WAREHOUSES, COA & STAFF VAULT (10 tables)
-- ============================================================================

CREATE TABLE IF NOT EXISTS `store_settings` (
  `id` VARCHAR(64) PRIMARY KEY,
  `featureModules` JSON,
  `settingsJson` JSON,
  `updatedAt` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `locations` (
  `id` VARCHAR(64) PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `code` VARCHAR(32) NOT NULL,
  `type` VARCHAR(32),
  `address` TEXT,
  `phone` VARCHAR(64),
  `taxNumber` VARCHAR(64),
  `email` VARCHAR(160),
  `managerName` VARCHAR(160),
  `branchSettings` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `warehouse_locations` (
  `id` VARCHAR(128) PRIMARY KEY,
  `code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `nodeType` VARCHAR(32) NOT NULL,
  `purposeType` VARCHAR(32) NOT NULL,
  `parentId` VARCHAR(128),
  `branchId` VARCHAR(64) NOT NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `pathLabel` VARCHAR(500) NOT NULL,
  INDEX `idx_wh_branch` (`branchId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `chart_of_accounts` (
  `id` VARCHAR(64) PRIMARY KEY,
  `code` VARCHAR(32) UNIQUE NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `classification` VARCHAR(32) NOT NULL,
  `normalBalance` VARCHAR(16) NOT NULL,
  `parentAccountId` VARCHAR(64),
  `isControlAccount` TINYINT(1) DEFAULT 0,
  `controlType` VARCHAR(64),
  `isSystemLocked` TINYINT(1) DEFAULT 1,
  `active` TINYINT(1) DEFAULT 1,
  `branchId` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fiscal_periods` (
  `id` VARCHAR(64) PRIMARY KEY,
  `code` VARCHAR(32) UNIQUE NOT NULL,
  `name` VARCHAR(128) NOT NULL,
  `startDate` VARCHAR(20) NOT NULL,
  `endDate` VARCHAR(20) NOT NULL,
  `status` VARCHAR(24) NOT NULL,
  `closedAt` VARCHAR(64),
  `closedBy` VARCHAR(128),
  `closingJournalEntryId` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `staff_users` (
  `id` VARCHAR(64) PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `username` VARCHAR(64) UNIQUE NOT NULL,
  `role` VARCHAR(64) NOT NULL,
  `assignedLocationId` VARCHAR(64),
  `phone` VARCHAR(64),
  `email` VARCHAR(128),
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `sessionVersion` INT NOT NULL DEFAULT 1,
  `customPermissions` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Isolated server-only credential vault (zero plaintext password/PIN columns)
CREATE TABLE IF NOT EXISTS `staff_credentials_private` (
  `staffId` VARCHAR(64) PRIMARY KEY,
  `username` VARCHAR(64) UNIQUE NOT NULL,
  `passwordHash` VARCHAR(255),
  `pinHash` VARCHAR(255),
  `credentialSalt` VARCHAR(128) NOT NULL,
  `updatedAt` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fabrics` (
  `id` VARCHAR(64) PRIMARY KEY,
  `code` VARCHAR(64) NOT NULL,
  `barcode` VARCHAR(64),
  `name` VARCHAR(255) NOT NULL,
  `category` VARCHAR(64),
  `weave` VARCHAR(64),
  `color` VARCHAR(64),
  `colorHex` VARCHAR(32),
  `widthInches` DECIMAL(10,2) DEFAULT 0,
  `gsm` DECIMAL(10,2) DEFAULT 0,
  `rollId` VARCHAR(64),
  `batchNumber` VARCHAR(64),
  `unit` VARCHAR(32),
  `costPrice` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `retailPrice` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `offerPrice` DECIMAL(14,2) DEFAULT 0,
  `wholesalePrice` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `minWholesaleQty` DECIMAL(14,2) DEFAULT 0,
  `taxRatePercent` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `discountType` VARCHAR(32),
  `discountValue` DECIMAL(14,2) DEFAULT 0,
  `locationId` VARCHAR(64),
  `hsnCode` VARCHAR(32),
  `featuredImage` TEXT,
  `description` TEXT,
  `stockByLocation` JSON,
  `variants` JSON,
  `barcodePriceVariants` JSON,
  `sameBarcodeMultiPrice` TINYINT(1) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `customers` (
  `id` VARCHAR(64) PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(64),
  `email` VARCHAR(128),
  `loyaltyPoints` INT DEFAULT 0,
  `creditLimit` DECIMAL(14,2) DEFAULT 0,
  `outstandingBalance` DECIMAL(14,2) DEFAULT 0,
  `totalPurchases` DECIMAL(14,2) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `suppliers` (
  `id` VARCHAR(64) PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `companyName` VARCHAR(255),
  `category` VARCHAR(64),
  `locationId` VARCHAR(64),
  `contactPerson` VARCHAR(255),
  `phone` VARCHAR(64),
  `email` VARCHAR(128),
  `city` VARCHAR(128),
  `address` TEXT,
  `taxNumber` VARCHAR(64),
  `bankDetails` JSON,
  `paymentTermsDays` INT DEFAULT 0,
  `notes` TEXT,
  `status` VARCHAR(32) DEFAULT 'active',
  `totalPurchases` DECIMAL(14,2) DEFAULT 0,
  `paidAmount` DECIMAL(14,2) DEFAULT 0,
  `outstandingPayable` DECIMAL(14,2) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- SECTION 3: GENERAL LEDGER, STOCK LEDGER & AUDIT TABLES (7 tables)
-- ============================================================================

CREATE TABLE IF NOT EXISTS `journal_entries` (
  `id` VARCHAR(64) PRIMARY KEY,
  `entryNumber` VARCHAR(64) UNIQUE NOT NULL,
  `postingDate` VARCHAR(20) NOT NULL,
  `fiscalPeriodId` VARCHAR(64) NOT NULL,
  `locationId` VARCHAR(64) NOT NULL,
  `sourceModule` VARCHAR(64) NOT NULL,
  `sourceDocumentId` VARCHAR(128) NOT NULL,
  `sourceReference` VARCHAR(128),
  `description` TEXT,
  `status` VARCHAR(24) NOT NULL,
  `reversedEntryId` VARCHAR(64),
  `idempotencyKey` VARCHAR(128) UNIQUE NOT NULL,
  `createdBy` VARCHAR(128) NOT NULL,
  `createdAt` VARCHAR(64) NOT NULL,
  `totalDebit` DECIMAL(14,2) NOT NULL,
  `totalCredit` DECIMAL(14,2) NOT NULL,
  `linesCount` INT NOT NULL,
  `saleChannel` VARCHAR(24) NULL,
  INDEX `idx_je_date` (`postingDate`),
  INDEX `idx_je_channel_date` (`saleChannel`, `postingDate`),
  CONSTRAINT `chk_je_balanced` CHECK (ABS(`totalDebit` - `totalCredit`) <= 0.01),
  CONSTRAINT `fk_je_period` FOREIGN KEY (`fiscalPeriodId`) REFERENCES `fiscal_periods`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `journal_lines` (
  `id` VARCHAR(96) PRIMARY KEY,
  `journalEntryId` VARCHAR(64) NOT NULL,
  `lineNumber` INT NOT NULL,
  `accountId` VARCHAR(64) NOT NULL,
  `accountCode` VARCHAR(32) NOT NULL,
  `accountName` VARCHAR(255) NOT NULL,
  `debit` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `credit` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `locationId` VARCHAR(64) NOT NULL,
  `partyType` VARCHAR(24),
  `partyId` VARCHAR(128),
  `taxRateCode` VARCHAR(32),
  `memo` VARCHAR(255),
  INDEX `idx_jl_entry` (`journalEntryId`),
  CONSTRAINT `chk_jl_nonneg` CHECK (`debit` >= 0 AND `credit` >= 0),
  CONSTRAINT `fk_jl_entry` FOREIGN KEY (`journalEntryId`) REFERENCES `journal_entries`(`id`),
  CONSTRAINT `fk_jl_account` FOREIGN KEY (`accountId`) REFERENCES `chart_of_accounts`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `stock_balances` (
  `id` VARCHAR(192) PRIMARY KEY,
  `fabricId` VARCHAR(64) NOT NULL,
  `variantId` VARCHAR(64) NOT NULL,
  `branchId` VARCHAR(64) NOT NULL,
  `warehouseLocationId` VARCHAR(128) NOT NULL,
  `onHandQty` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `reservedQty` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `inTransitQty` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `availableQty` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `avgUnitCost` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `totalValuation` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `updatedAt` VARCHAR(64) NOT NULL,
  INDEX `idx_sb_fabric_branch` (`fabricId`, `branchId`),
  CONSTRAINT `chk_sb_buckets_nonneg` CHECK (`reservedQty` >= 0 AND `inTransitQty` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `stock_movements` (
  `id` VARCHAR(96) PRIMARY KEY,
  `movementNumber` VARCHAR(64) UNIQUE NOT NULL,
  `timestamp` VARCHAR(64) NOT NULL,
  `fabricId` VARCHAR(64) NOT NULL,
  `variantId` VARCHAR(64) NOT NULL,
  `branchId` VARCHAR(64) NOT NULL,
  `fromWarehouseLocationId` VARCHAR(128),
  `toWarehouseLocationId` VARCHAR(128),
  `deltaQty` DECIMAL(14,4) NOT NULL,
  `balanceAfter` DECIMAL(14,4) NOT NULL,
  `movementType` VARCHAR(48) NOT NULL,
  `unitCostAtEvent` DECIMAL(14,4) NOT NULL,
  `totalCostImpact` DECIMAL(14,2) NOT NULL,
  `referenceDocType` VARCHAR(64) NOT NULL,
  `referenceDocId` VARCHAR(128) NOT NULL,
  `referenceNumber` VARCHAR(128),
  `reason` TEXT,
  `actorId` VARCHAR(64) NOT NULL,
  `actorName` VARCHAR(128) NOT NULL,
  `idempotencyKey` VARCHAR(128) UNIQUE NOT NULL,
  INDEX `idx_sm_fabric_time` (`fabricId`, `timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `inventory_cost_snapshots` (
  `id` VARCHAR(96) PRIMARY KEY,
  `timestamp` VARCHAR(64) NOT NULL,
  `fabricId` VARCHAR(64) NOT NULL,
  `variantId` VARCHAR(64) NOT NULL,
  `branchId` VARCHAR(64) NOT NULL,
  `previousAvgCost` DECIMAL(14,4) NOT NULL,
  `newAvgCost` DECIMAL(14,4) NOT NULL,
  `onHandAfter` DECIMAL(14,4) NOT NULL,
  `triggerMovementId` VARCHAR(96) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_events` (
  `id` VARCHAR(96) PRIMARY KEY,
  `timestamp` VARCHAR(64) NOT NULL,
  `actorId` VARCHAR(64) NOT NULL,
  `actorName` VARCHAR(128) NOT NULL,
  `actorRole` VARCHAR(64) NOT NULL,
  `branchId` VARCHAR(64) NOT NULL,
  `action` VARCHAR(128) NOT NULL,
  `targetEntity` VARCHAR(64) NOT NULL,
  `targetId` VARCHAR(128) NOT NULL,
  `previousValue` JSON,
  `newValue` JSON,
  `reason` TEXT,
  `approvedById` VARCHAR(64),
  `approvedByName` VARCHAR(128),
  `referenceTxId` VARCHAR(128),
  INDEX `idx_audit_time` (`timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sync_idempotency_keys` (
  `idempotencyKey` VARCHAR(128) PRIMARY KEY,
  `operationType` VARCHAR(64) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `resultDocId` VARCHAR(128),
  `conflictReason` TEXT,
  `resultPayload` LONGTEXT,
  `processedAt` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- SECTION 4: AR/AP, PURCHASING, POS, TREASURY, TRANSFERS & WORKSHOP (19 tables)
-- ============================================================================

CREATE TABLE IF NOT EXISTS `customer_credit_accounts` (
  `customerId` VARCHAR(64) PRIMARY KEY,
  `customerName` VARCHAR(255) NOT NULL,
  `customerPhone` VARCHAR(64),
  `creditLimit` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `creditPeriodDays` INT NOT NULL DEFAULT 30,
  `totalCreditSales` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `totalPaymentsReceived` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `outstandingBalance` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `isBlocked` TINYINT(1) NOT NULL DEFAULT 0,
  `lastPaymentDate` VARCHAR(64),
  `lastPaymentAmount` DECIMAL(14,2),
  CONSTRAINT `fk_cca_customer` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `customer_credit_txs` (
  `id` VARCHAR(96) PRIMARY KEY,
  `customerId` VARCHAR(64) NOT NULL,
  `locationId` VARCHAR(64),
  `saleId` VARCHAR(64),
  `invoiceNumber` VARCHAR(64),
  `receiptNumber` VARCHAR(64),
  `date` VARCHAR(64) NOT NULL,
  `type` VARCHAR(48) NOT NULL,
  `amount` DECIMAL(14,2) NOT NULL,
  `balanceAfter` DECIMAL(14,2) NOT NULL,
  `paymentMode` VARCHAR(32),
  `referenceNumber` VARCHAR(128),
  `description` TEXT,
  `createdBy` VARCHAR(128),
  `handledBy` VARCHAR(128),
  `fromType` VARCHAR(32),
  `fromDetails` VARCHAR(255),
  `toType` VARCHAR(32),
  `toDetails` VARCHAR(255),
  `bankAccountId` VARCHAR(64),
  `notes` TEXT,
  INDEX `idx_cctx_customer` (`customerId`),
  CONSTRAINT `fk_cctx_customer` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `supplier_transactions` (
  `id` VARCHAR(96) PRIMARY KEY,
  `supplierId` VARCHAR(64) NOT NULL,
  `supplierName` VARCHAR(255),
  `locationId` VARCHAR(64),
  `date` VARCHAR(64) NOT NULL,
  `type` VARCHAR(48) NOT NULL,
  `amount` DECIMAL(14,2) NOT NULL,
  `paymentMethod` VARCHAR(32),
  `referenceNumber` VARCHAR(128),
  `createdBy` VARCHAR(128),
  `notes` TEXT,
  `itemsSummary` TEXT,
  `lineItems` JSON,
  `vendorReturnId` VARCHAR(64),
  INDEX `idx_stx_supplier` (`supplierId`),
  CONSTRAINT `fk_stx_supplier` FOREIGN KEY (`supplierId`) REFERENCES `suppliers`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `inward_purchase_orders` (
  `id` VARCHAR(64) PRIMARY KEY,
  `poNumber` VARCHAR(64) UNIQUE NOT NULL,
  `supplierId` VARCHAR(64) NOT NULL,
  `supplierName` VARCHAR(255),
  `locationId` VARCHAR(64) NOT NULL,
  `date` VARCHAR(32),
  `subtotal` DECIMAL(14,2) DEFAULT 0,
  `taxTotal` DECIMAL(14,2) DEFAULT 0,
  `grandTotal` DECIMAL(14,2) DEFAULT 0,
  `status` VARCHAR(32) NOT NULL,
  `items` JSON,
  INDEX `idx_po_supplier` (`supplierId`),
  CONSTRAINT `fk_po_supplier` FOREIGN KEY (`supplierId`) REFERENCES `suppliers`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `goods_received_notes` (
  `id` VARCHAR(64) PRIMARY KEY,
  `grnNumber` VARCHAR(64) UNIQUE NOT NULL,
  `purchaseOrderId` VARCHAR(64),
  `poNumber` VARCHAR(64),
  `supplierId` VARCHAR(64) NOT NULL,
  `supplierName` VARCHAR(255),
  `locationId` VARCHAR(64) NOT NULL,
  `date` VARCHAR(32) NOT NULL,
  `totalAcceptedAmount` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `status` VARCHAR(32) NOT NULL,
  `items` JSON,
  INDEX `idx_grn_po` (`purchaseOrderId`),
  INDEX `idx_grn_supplier` (`supplierId`),
  CONSTRAINT `fk_grn_po` FOREIGN KEY (`purchaseOrderId`) REFERENCES `inward_purchase_orders`(`id`),
  CONSTRAINT `fk_grn_supplier` FOREIGN KEY (`supplierId`) REFERENCES `suppliers`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `supplier_invoices` (
  `id` VARCHAR(64) PRIMARY KEY,
  `invoiceNumber` VARCHAR(64) UNIQUE NOT NULL,
  `supplierBillNumber` VARCHAR(64) NOT NULL,
  `supplierId` VARCHAR(64) NOT NULL,
  `supplierName` VARCHAR(255),
  `purchaseOrderId` VARCHAR(64),
  `grnId` VARCHAR(64),
  `locationId` VARCHAR(64) NOT NULL,
  `invoiceDate` VARCHAR(32) NOT NULL,
  `dueDate` VARCHAR(32) NOT NULL,
  `subtotal` DECIMAL(14,2) NOT NULL,
  `taxTotal` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `grandTotal` DECIMAL(14,2) NOT NULL,
  `paidAmount` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `balanceDue` DECIMAL(14,2) NOT NULL,
  `threeWayMatchStatus` VARCHAR(32) NOT NULL,
  `matchVarianceAmount` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `status` VARCHAR(32) NOT NULL,
  `journalEntryId` VARCHAR(64),
  `lines` JSON,
  INDEX `idx_sinv_supplier_loc` (`supplierId`, `locationId`),
  CONSTRAINT `fk_sinv_supplier` FOREIGN KEY (`supplierId`) REFERENCES `suppliers`(`id`),
  CONSTRAINT `fk_sinv_po` FOREIGN KEY (`purchaseOrderId`) REFERENCES `inward_purchase_orders`(`id`),
  CONSTRAINT `fk_sinv_grn` FOREIGN KEY (`grnId`) REFERENCES `goods_received_notes`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_allocations` (
  `id` VARCHAR(96) PRIMARY KEY,
  `paymentTransactionId` VARCHAR(64) NOT NULL,
  `supplierInvoiceId` VARCHAR(64) NOT NULL,
  `supplierId` VARCHAR(64) NOT NULL,
  `allocatedAmount` DECIMAL(14,2) NOT NULL,
  `allocatedDate` VARCHAR(32) NOT NULL,
  `createdBy` VARCHAR(128) NOT NULL,
  INDEX `idx_palloc_inv` (`supplierInvoiceId`),
  CONSTRAINT `fk_palloc_invoice` FOREIGN KEY (`supplierInvoiceId`) REFERENCES `supplier_invoices`(`id`),
  CONSTRAINT `fk_palloc_supplier` FOREIGN KEY (`supplierId`) REFERENCES `suppliers`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sales` (
  `id` VARCHAR(64) PRIMARY KEY,
  `invoiceNumber` VARCHAR(64) UNIQUE NOT NULL,
  `locationId` VARCHAR(64) NOT NULL,
  `customerId` VARCHAR(64),
  `customerName` VARCHAR(255),
  `customerPhone` VARCHAR(64),
  `date` VARCHAR(64) NOT NULL,
  `subtotal` DECIMAL(14,2) NOT NULL,
  `discountTotal` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `taxTotal` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `grandTotal` DECIMAL(14,2) NOT NULL,
  `costOfGoodsSold` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `status` VARCHAR(32) DEFAULT 'completed',
  `paymentStatus` VARCHAR(32) NOT NULL,
  `returnStatus` VARCHAR(32) DEFAULT 'none',
  `saleChannel` VARCHAR(24) NULL,
  `voidReason` TEXT,
  `authorizedBy` VARCHAR(128),
  `voidedAt` VARCHAR(64),
  `journalEntryId` VARCHAR(64),
  `idempotencyKey` VARCHAR(128) UNIQUE,
  `cashierName` VARCHAR(128),
  `items` JSON,
  `taxBreakdown` JSON,
  `payments` JSON,
  INDEX `idx_sales_loc_date` (`locationId`, `date`),
  INDEX `idx_sales_channel_date` (`saleChannel`, `date`),
  INDEX `idx_sales_cust` (`customerId`),
  CONSTRAINT `chk_sales_nonneg` CHECK (`grandTotal` >= 0 AND `subtotal` >= 0 AND `discountTotal` >= 0 AND `taxTotal` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `returns` (
  `id` VARCHAR(64) PRIMARY KEY,
  `returnNumber` VARCHAR(64) UNIQUE NOT NULL,
  `originalSaleId` VARCHAR(64),
  `originalInvoiceNumber` VARCHAR(64),
  `locationId` VARCHAR(64),
  `date` VARCHAR(64) NOT NULL,
  `type` VARCHAR(32) NOT NULL,
  `taxReversedTotal` DECIMAL(14,2) DEFAULT 0,
  `totalRefundValue` DECIMAL(14,2) NOT NULL,
  `differenceAmount` DECIMAL(14,2) DEFAULT 0,
  `settlementMethod` VARCHAR(32),
  `saleChannel` VARCHAR(24) NULL,
  `returnedItems` JSON,
  INDEX `idx_returns_loc_date` (`locationId`, `date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `return_vouchers` (
  `id` VARCHAR(128) PRIMARY KEY,
  `voucherNumber` VARCHAR(64) UNIQUE NOT NULL,
  `originalInvoiceNumber` VARCHAR(64),
  `originLocationId` VARCHAR(64) NOT NULL,
  `originLocationName` VARCHAR(128),
  `totalCreditAmount` DECIMAL(14,2) NOT NULL,
  `remainingBalance` DECIMAL(14,2) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `issuedAt` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cheques` (
  `id` VARCHAR(96) PRIMARY KEY,
  `chequeNumber` VARCHAR(64) UNIQUE NOT NULL,
  `type` VARCHAR(32) NOT NULL,
  `partyId` VARCHAR(64),
  `partyName` VARCHAR(255),
  `partyType` VARCHAR(32),
  `locationId` VARCHAR(64) NOT NULL,
  `amount` DECIMAL(14,2) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `issueDate` VARCHAR(32),
  `dueDate` VARCHAR(32),
  `clearedDate` VARCHAR(32),
  `bouncedDate` VARCHAR(32),
  `bounceReason` TEXT,
  `bankName` VARCHAR(128),
  `bankAccountId` VARCHAR(64),
  `relatedInvoiceOrPo` VARCHAR(128),
  `relatedSaleId` VARCHAR(64),
  `notes` TEXT,
  `accountingState` VARCHAR(48),
  `partyAccountDeltaApplied` DECIMAL(14,2) DEFAULT 0,
  `linkedCustomerTxId` VARCHAR(96),
  `linkedSupplierTxId` VARCHAR(96),
  `isThirdPartyEndorsed` TINYINT(1) NOT NULL DEFAULT 0,
  `endorsedToSupplierId` VARCHAR(64),
  `endorsedToSupplierName` VARCHAR(255),
  `endorsedDate` VARCHAR(32),
  `endorsedBy` VARCHAR(128),
  `endorsedNotes` TEXT,
  `endorsedAccountingState` VARCHAR(48),
  `endorsedSupplierDeltaApplied` DECIMAL(14,2) DEFAULT 0,
  `endorsedSupplierTxId` VARCHAR(96),
  `bankBalanceApplied` DECIMAL(14,2) DEFAULT 0,
  `reminderEnabled` TINYINT(1) NOT NULL DEFAULT 0,
  `reminderDate` VARCHAR(32),
  `reminderDaysBefore` INT DEFAULT 2,
  `reminderNotes` TEXT,
  `branchName` VARCHAR(120),
  `accountReference` VARCHAR(120),
  `receivedOrIssuedDate` VARCHAR(32),
  `expectedDepositDate` VARCHAR(32),
  `isOwnCheque` TINYINT(1) NOT NULL DEFAULT 1,
  `originalOwnerName` VARCHAR(255),
  `originalOwnerAccount` VARCHAR(120),
  `isArchived` TINYINT(1) NOT NULL DEFAULT 0,
  `archivedAt` VARCHAR(64),
  `archivedBy` VARCHAR(128),
  `replacedByChequeId` VARCHAR(96),
  `reminderConfigJson` LONGTEXT,
  `attachmentsJson` LONGTEXT,
  `statusHistory` JSON,
  `updatedAt` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cash_transactions` (
  `id` VARCHAR(96) PRIMARY KEY,
  `locationId` VARCHAR(64) NOT NULL,
  `shiftId` VARCHAR(96),
  `date` VARCHAR(64) NOT NULL,
  `timestamp` VARCHAR(64),
  `type` VARCHAR(32) NOT NULL,
  `category` VARCHAR(64) NOT NULL,
  `amount` DECIMAL(14,2) NOT NULL,
  `description` TEXT,
  `referenceId` VARCHAR(128),
  `paymentMode` VARCHAR(32),
  `performedBy` VARCHAR(128),
  `handledBy` VARCHAR(128),
  `fromType` VARCHAR(32)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pos_shifts` (
  `id` VARCHAR(96) PRIMARY KEY,
  `shiftNumber` VARCHAR(64) UNIQUE,
  `operatorId` VARCHAR(64),
  `operatorName` VARCHAR(128),
  `cashierId` VARCHAR(64),
  `locationId` VARCHAR(64),
  `status` VARCHAR(32) DEFAULT 'open',
  `openingFloat` DECIMAL(14,2) DEFAULT 0,
  `cashSales` DECIMAL(14,2) DEFAULT 0,
  `cardSales` DECIMAL(14,2) DEFAULT 0,
  `creditSales` DECIMAL(14,2) DEFAULT 0,
  `chequeSales` DECIMAL(14,2) DEFAULT 0,
  `totalSalesAmount` DECIMAL(14,2) DEFAULT 0,
  `expectedCashAtClose` DECIMAL(14,2) DEFAULT 0,
  `totalBillsProcessed` INT DEFAULT 0,
  `cashRefunds` DECIMAL(14,2) DEFAULT 0,
  `cashExpenses` DECIMAL(14,2) DEFAULT 0,
  `nonSaleCashIn` DECIMAL(14,2) DEFAULT 0,
  `openedAt` VARCHAR(64),
  `closedAt` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `bank_accounts` (
  `id` VARCHAR(64) PRIMARY KEY,
  `bankName` VARCHAR(128),
  `accountName` VARCHAR(255),
  `accountNumber` VARCHAR(64),
  `accountType` VARCHAR(64),
  `branch` VARCHAR(128),
  `currency` VARCHAR(16) DEFAULT 'USD',
  `locationId` VARCHAR(64),
  `balance` DECIMAL(14,2) DEFAULT 0,
  `currentBalance` DECIMAL(14,2) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `stock_transfer_notes` (
  `id` VARCHAR(64) PRIMARY KEY,
  `stnNumber` VARCHAR(64) UNIQUE NOT NULL,
  `transferNumber` VARCHAR(64),
  `sourceLocationId` VARCHAR(64) NOT NULL,
  `fromLocationId` VARCHAR(64),
  `fromLocationName` VARCHAR(160),
  `sourceLocationName` VARCHAR(160),
  `destinationLocationId` VARCHAR(64) NOT NULL,
  `toLocationId` VARCHAR(64),
  `toLocationName` VARCHAR(160),
  `destinationLocationName` VARCHAR(160),
  `status` VARCHAR(32) NOT NULL,
  `inTransitDispatched` TINYINT(1) NOT NULL DEFAULT 0,
  `inTransitDispatchedAt` VARCHAR(64),
  `inTransitTotalCost` DECIMAL(14,2) DEFAULT 0,
  `receiptConfirmedAt` VARCHAR(64),
  `dispatchedAt` VARCHAR(64),
  `dispatchDate` VARCHAR(64),
  `date` VARCHAR(64),
  `receivedAt` VARCHAR(64),
  `receivedDate` VARCHAR(64),
  `totalMeters` DECIMAL(14,4) DEFAULT 0,
  `totalRolls` INT DEFAULT 0,
  `dispatchedBy` VARCHAR(128),
  `dispatchedByStaffName` VARCHAR(128),
  `receivedBy` VARCHAR(128),
  `driverOrCourierName` VARCHAR(128),
  `driverPhone` VARCHAR(64),
  `vehicleNumber` VARCHAR(64),
  `transporterDetails` TEXT,
  `packedDate` VARCHAR(64),
  `packedBy` VARCHAR(128),
  `packageCount` INT DEFAULT 0,
  `loadedDate` VARCHAR(64),
  `loadedBy` VARCHAR(128),
  `onWayDate` VARCHAR(64),
  `handingOverDate` VARCHAR(64),
  `handedOverBy` VARCHAR(128),
  `destinationManagerConfirmed` TINYINT(1) DEFAULT 0,
  `destinationManagerName` VARCHAR(128),
  `destinationConfirmedDate` VARCHAR(64),
  `destinationInspectionNotes` TEXT,
  `discrepancies` JSON,
  `hasDiscrepancy` TINYINT(1) DEFAULT 0,
  `totalVarianceMeters` DECIMAL(14,4) DEFAULT 0,
  `totalVarianceCost` DECIMAL(14,2) DEFAULT 0,
  `timeline` JSON,
  `notes` TEXT,
  `items` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `stock_transfers` (
  `id` VARCHAR(64) PRIMARY KEY,
  `transferNumber` VARCHAR(64),
  `fromLocationId` VARCHAR(64) NOT NULL,
  `toLocationId` VARCHAR(64) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `date` VARCHAR(64),
  `items` JSON,
  `notes` TEXT,
  `createdBy` VARCHAR(128),
  `transferredBy` VARCHAR(128),
  `receiptConfirmedAt` VARCHAR(64),
  `inTransitDispatched` TINYINT(1) DEFAULT 0,
  `inTransitDispatchedAt` VARCHAR(64),
  `inTransitTotalCost` DECIMAL(14,2) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tailoring_orders` (
  `id` VARCHAR(64) PRIMARY KEY,
  `orderNumber` VARCHAR(64),
  `customerId` VARCHAR(64),
  `customerName` VARCHAR(255),
  `customerPhone` VARCHAR(64),
  `garmentType` VARCHAR(64),
  `assignedTailorName` VARCHAR(128),
  `locationId` VARCHAR(64) NOT NULL,
  `fabricProvidedByCustomer` TINYINT(1) DEFAULT 1,
  `linkedFabricId` VARCHAR(64),
  `linkedFabricVariantId` VARCHAR(64),
  `linkedWarehouseLocationId` VARCHAR(64),
  `storeFabricName` VARCHAR(255),
  `storeFabricMeters` DECIMAL(14,4) DEFAULT 0,
  `fabricMetersConsumed` DECIMAL(14,4) DEFAULT 0,
  `metersConsumed` DECIMAL(14,4) DEFAULT 0,
  `bookingDate` VARCHAR(64),
  `trialDate` VARCHAR(32),
  `deliveryDate` VARCHAR(32),
  `status` VARCHAR(32),
  `measurements` JSON,
  `specialInstructions` TEXT,
  `stitchingCharge` DECIMAL(14,2) DEFAULT 0,
  `fabricCharge` DECIMAL(14,2) DEFAULT 0,
  `liningCharge` DECIMAL(14,2) DEFAULT 0,
  `materialCharge` DECIMAL(14,2) DEFAULT 0,
  `totalAmount` DECIMAL(14,2) DEFAULT 0,
  `advancePaid` DECIMAL(14,2) DEFAULT 0,
  `balanceDue` DECIMAL(14,2) DEFAULT 0,
  `takenBy` VARCHAR(128),
  `notes` TEXT,
  `wipJournalEntryId` VARCHAR(96),
  `actualMaterialCost` DECIMAL(14,2) DEFAULT 0,
  `materialUnitCostAtConsumption` DECIMAL(14,4) DEFAULT 0,
  `materialConsumedMovementId` VARCHAR(96),
  `updatedAt` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `inter_branch_settlements` (
  `id` VARCHAR(96) PRIMARY KEY,
  `originLocationId` VARCHAR(64),
  `originLocationName` VARCHAR(160),
  `returningLocationId` VARCHAR(64),
  `returningLocationName` VARCHAR(160),
  `fromLocationId` VARCHAR(64),
  `toLocationId` VARCHAR(64),
  `type` VARCHAR(48),
  `customerName` VARCHAR(255),
  `customerPhone` VARCHAR(64),
  `itemSummary` TEXT,
  `returnNumber` VARCHAR(64),
  `invoiceNumber` VARCHAR(64),
  `amount` DECIMAL(14,2) DEFAULT 0,
  `status` VARCHAR(32),
  `referenceId` VARCHAR(128),
  `settlementMethod` VARCHAR(64),
  `settlementReferenceNumber` VARCHAR(128),
  `notes` TEXT,
  `settledAt` VARCHAR(64),
  `settledBy` VARCHAR(128),
  `createdBy` VARCHAR(128),
  `date` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `hand_exchanges` (
  `id` VARCHAR(96) PRIMARY KEY,
  `locationId` VARCHAR(64) NOT NULL,
  `partyName` VARCHAR(255),
  `partyPhone` VARCHAR(64),
  `type` VARCHAR(32),
  `direction` VARCHAR(16),
  `amount` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `settledAmount` DECIMAL(14,2) DEFAULT 0,
  `status` VARCHAR(32),
  `date` VARCHAR(64),
  `dueDate` VARCHAR(32),
  `expectedReturnDate` VARCHAR(32),
  `purpose` TEXT,
  `notes` TEXT,
  `settlementNotes` TEXT,
  `handledBy` VARCHAR(128)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- SECTION 5: OPERATIONAL, ANALYTICS, ALERTS, WHATSAPP CRM & STOREFRONT TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS `activity_logs` (
  `id` VARCHAR(64) PRIMARY KEY,
  `timestamp` VARCHAR(64),
  `action` VARCHAR(128),
  `actorId` VARCHAR(64),
  `performedBy` VARCHAR(128),
  `actorRole` VARCHAR(64),
  `summary` TEXT,
  `locationId` VARCHAR(64),
  `targetEntity` VARCHAR(80),
  `targetId` VARCHAR(128),
  `amount` DECIMAL(14,2)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `system_alerts` (
  `id` VARCHAR(128) PRIMARY KEY,
  `sourceType` VARCHAR(32) NOT NULL,
  `category` VARCHAR(64) NOT NULL,
  `severity` VARCHAR(32) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `summary` VARCHAR(500),
  `details` TEXT,
  `locationId` VARCHAR(64) NOT NULL,
  `locationName` VARCHAR(160),
  `operatorId` VARCHAR(64),
  `operatorName` VARCHAR(128),
  `referenceId` VARCHAR(128),
  `sourceRecordId` VARCHAR(128),
  `metricPrimary` DECIMAL(14,2),
  `metricSecondary` DECIMAL(14,2),
  `daysDelta` INT,
  `urgencyScore` INT,
  `navTab` VARCHAR(64),
  `navSubTab` VARCHAR(64),
  `navFilter` VARCHAR(64),
  `navId` VARCHAR(128),
  `signature` VARCHAR(255),
  `createdAt` VARCHAR(64),
  `timestamp` VARCHAR(64),
  `updatedAt` VARCHAR(64),
  `resolvedAt` VARCHAR(64),
  `resolvedBy` VARCHAR(128),
  `resolutionNotes` TEXT,
  `clearedAt` VARCHAR(64),
  `clearedBy` VARCHAR(128),
  `metadata` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pricing_rules` (
  `id` VARCHAR(64) PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `locationId` VARCHAR(64),
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `priority` INT DEFAULT 0,
  `rulesPayload` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `rfqs` (
  `id` VARCHAR(64) PRIMARY KEY,
  `rfqNumber` VARCHAR(64),
  `supplierId` VARCHAR(64),
  `supplierName` VARCHAR(255),
  `locationId` VARCHAR(64) NOT NULL,
  `branchId` VARCHAR(64),
  `title` VARCHAR(255),
  `requestDate` VARCHAR(32),
  `requiredByDate` VARCHAR(32),
  `status` VARCHAR(32),
  `items` JSON,
  `notes` TEXT,
  `createdBy` VARCHAR(128)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `supplier_quotations` (
  `id` VARCHAR(64) PRIMARY KEY,
  `quotationNumber` VARCHAR(64),
  `rfqId` VARCHAR(64),
  `supplierId` VARCHAR(64),
  `supplierName` VARCHAR(255),
  `locationId` VARCHAR(64) NOT NULL,
  `branchId` VARCHAR(64),
  `quoteDate` VARCHAR(32),
  `validUntil` VARCHAR(32),
  `status` VARCHAR(32),
  `subtotal` DECIMAL(14,2) DEFAULT 0,
  `taxAmount` DECIMAL(14,2) DEFAULT 0,
  `totalAmount` DECIMAL(14,2) DEFAULT 0,
  `grandTotal` DECIMAL(14,2) DEFAULT 0,
  `leadTimeDays` INT DEFAULT 0,
  `linkedPoId` VARCHAR(64),
  `notes` TEXT,
  `items` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `fabric_remnants` (
  `id` VARCHAR(64) PRIMARY KEY,
  `fabricId` VARCHAR(64),
  `originalFabricId` VARCHAR(64),
  `fabricName` VARCHAR(255),
  `fabricCode` VARCHAR(64),
  `locationId` VARCHAR(64) NOT NULL,
  `lengthMeters` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `originalRetailPricePerMeter` DECIMAL(14,2) DEFAULT 0,
  `discountPercent` DECIMAL(7,2) DEFAULT 0,
  `totalDiscountedPrice` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `barcode` VARCHAR(64),
  `status` VARCHAR(32) DEFAULT 'available',
  `createdAt` VARCHAR(64),
  `notes` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `branch_chats` (
  `id` VARCHAR(96) PRIMARY KEY,
  `sessionToken` VARCHAR(128),
  `locationId` VARCHAR(64) NOT NULL,
  `locationName` VARCHAR(160),
  `counterName` VARCHAR(128),
  `customerName` VARCHAR(150),
  `customerPhone` VARCHAR(64),
  `fabricId` VARCHAR(64),
  `fabricCode` VARCHAR(64),
  `fabricName` VARCHAR(255),
  `fabricColor` VARCHAR(64),
  `fabricPrice` DECIMAL(14,2),
  `fabricImageUrl` TEXT,
  `status` VARCHAR(32),
  `hasCashierReplied` TINYINT(1) DEFAULT 0,
  `createdAt` VARCHAR(64),
  `expiresAt` VARCHAR(64),
  `lastActivityAt` VARCHAR(64),
  `messages` JSON,
  `unreadByCashierCount` INT DEFAULT 0,
  `unreadByCustomerCount` INT DEFAULT 0,
  `message` TEXT,
  `timestamp` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `storefront_orders` (
  `id` VARCHAR(64) PRIMARY KEY,
  `orderNumber` VARCHAR(64),
  `locationId` VARCHAR(64),
  `customerName` VARCHAR(255),
  `customerPhone` VARCHAR(64),
  `customerEmail` VARCHAR(160),
  `deliveryAddress` TEXT,
  `paymentMethod` VARCHAR(32),
  `paymentStatus` VARCHAR(32),
  `status` VARCHAR(32),
  `subtotal` DECIMAL(14,2) DEFAULT 0,
  `taxAmount` DECIMAL(14,2) DEFAULT 0,
  `shippingCharges` DECIMAL(14,2) DEFAULT 0,
  `grandTotal` DECIMAL(14,2) DEFAULT 0,
  `notes` TEXT,
  `items` JSON,
  `createdAt` VARCHAR(64),
  `updatedAt` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `storefront_sessions` (
  `id` VARCHAR(96) PRIMARY KEY,
  `visitorId` VARCHAR(96),
  `isReturningVisitor` TINYINT(1) DEFAULT 0,
  `startedAt` VARCHAR(64),
  `lastActiveAt` VARCHAR(64),
  `durationSeconds` INT DEFAULT 0,
  `deviceType` VARCHAR(32),
  `entryMode` VARCHAR(32),
  `isStaffPreview` TINYINT(1) DEFAULT 0,
  `totalProductViews` INT DEFAULT 0,
  `totalInquiries` INT DEFAULT 0,
  `productViews` JSON,
  `categoriesBrowsed` JSON,
  `searchQueries` JSON,
  `offersFilterUsed` TINYINT(1) DEFAULT 0,
  `timestamp` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `float_discrepancy_alerts` (
  `id` VARCHAR(96) PRIMARY KEY,
  `locationId` VARCHAR(64) NOT NULL,
  `locationName` VARCHAR(160),
  `counterName` VARCHAR(128),
  `shiftId` VARCHAR(96),
  `shiftNumber` VARCHAR(64),
  `operatorId` VARCHAR(64),
  `operatorName` VARCHAR(128),
  `previousShiftClosingFloat` DECIMAL(14,2) DEFAULT 0,
  `enteredOpeningFloat` DECIMAL(14,2) DEFAULT 0,
  `discrepancyAmount` DECIMAL(14,2) DEFAULT 0,
  `amount` DECIMAL(14,2) DEFAULT 0,
  `status` VARCHAR(32),
  `timestamp` VARCHAR(64),
  `resolved` TINYINT(1) DEFAULT 0,
  `resolvedBy` VARCHAR(128),
  `resolvedAt` VARCHAR(64),
  `resolutionNotes` TEXT,
  `dismissed` TINYINT(1) DEFAULT 0,
  `dismissedBy` VARCHAR(128),
  `dismissedAt` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `day_closing_reports` (
  `id` VARCHAR(96) PRIMARY KEY,
  `reportNumber` VARCHAR(64),
  `locationId` VARCHAR(64) NOT NULL,
  `locationName` VARCHAR(160),
  `date` VARCHAR(32) NOT NULL,
  `closedDate` VARCHAR(32),
  `closedTime` VARCHAR(32),
  `cashierName` VARCHAR(128),
  `cashierUserId` VARCHAR(64),
  `shift` VARCHAR(32),
  `managerName` VARCHAR(128),
  `totalSales` DECIMAL(14,2) DEFAULT 0,
  `grossSales` DECIMAL(14,2) DEFAULT 0,
  `totalGrossSales` DECIMAL(14,2) DEFAULT 0,
  `netSales` DECIMAL(14,2) DEFAULT 0,
  `taxCollected` DECIMAL(14,2) DEFAULT 0,
  `discountGiven` DECIMAL(14,2) DEFAULT 0,
  `totalDiscountsGiven` DECIMAL(14,2) DEFAULT 0,
  `billsCount` INT DEFAULT 0,
  `totalInvoicesCount` INT DEFAULT 0,
  `itemsSoldCount` INT DEFAULT 0,
  `totalRefundsAmount` DECIMAL(14,2) DEFAULT 0,
  `cashSalesExpected` DECIMAL(14,2) DEFAULT 0,
  `totalCashSales` DECIMAL(14,2) DEFAULT 0,
  `cardSalesTotal` DECIMAL(14,2) DEFAULT 0,
  `totalCardSales` DECIMAL(14,2) DEFAULT 0,
  `upiSalesTotal` DECIMAL(14,2) DEFAULT 0,
  `totalUpiSales` DECIMAL(14,2) DEFAULT 0,
  `chequeSalesTotal` DECIMAL(14,2) DEFAULT 0,
  `totalChequeSales` DECIMAL(14,2) DEFAULT 0,
  `creditUdharSalesTotal` DECIMAL(14,2) DEFAULT 0,
  `totalCreditSales` DECIMAL(14,2) DEFAULT 0,
  `openingFloat` DECIMAL(14,2) DEFAULT 0,
  `openingCashFloat` DECIMAL(14,2) DEFAULT 0,
  `cashInExpenses` DECIMAL(14,2) DEFAULT 0,
  `expectedCashInDrawer` DECIMAL(14,2) DEFAULT 0,
  `actualCountedCash` DECIMAL(14,2) DEFAULT 0,
  `countedPhysicalCash` DECIMAL(14,2) DEFAULT 0,
  `varianceAmount` DECIMAL(14,2) DEFAULT 0,
  `cashVariance` DECIMAL(14,2) DEFAULT 0,
  `varianceReason` TEXT,
  `denominations` JSON,
  `denominationBreakdown` JSON,
  `status` VARCHAR(32) DEFAULT 'closed',
  `isSignedOff` TINYINT(1) DEFAULT 0,
  `notes` TEXT,
  `closedBy` VARCHAR(128),
  `timestamp` VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `purchase_orders` (
  `id` VARCHAR(64) PRIMARY KEY,
  `poNumber` VARCHAR(64),
  `supplierId` VARCHAR(64),
  `supplierName` VARCHAR(255),
  `millLocation` VARCHAR(160),
  `contactPerson` VARCHAR(160),
  `locationId` VARCHAR(64) NOT NULL,
  `orderDate` VARCHAR(32),
  `expectedDate` VARCHAR(32),
  `items` JSON,
  `totalAmount` DECIMAL(14,2) DEFAULT 0,
  `paidAmount` DECIMAL(14,2) DEFAULT 0,
  `status` VARCHAR(32),
  `notes` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `wholesale_orders` (
  `id` VARCHAR(64) PRIMARY KEY,
  `orderNumber` VARCHAR(64),
  `customerId` VARCHAR(64),
  `buyerName` VARCHAR(255),
  `companyName` VARCHAR(255),
  `phone` VARCHAR(64),
  `email` VARCHAR(160),
  `destinationCity` VARCHAR(128),
  `locationId` VARCHAR(64) NOT NULL,
  `orderDate` VARCHAR(32),
  `deliveryDueDate` VARCHAR(32),
  `items` JSON,
  `subtotal` DECIMAL(14,2) DEFAULT 0,
  `taxAmount` DECIMAL(14,2) DEFAULT 0,
  `shippingCharges` DECIMAL(14,2) DEFAULT 0,
  `totalAmount` DECIMAL(14,2) DEFAULT 0,
  `paidAmount` DECIMAL(14,2) DEFAULT 0,
  `paymentStatus` VARCHAR(32),
  `status` VARCHAR(32),
  `transporterName` VARCHAR(160),
  `baleCount` INT DEFAULT 0,
  `trackingNumber` VARCHAR(128),
  `saleId` VARCHAR(64),
  `invoiceNumber` VARCHAR(64),
  `notes` TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_notifications` (
  `id` VARCHAR(96) PRIMARY KEY,
  `locationId` VARCHAR(64),
  `customerId` VARCHAR(64),
  `supplierId` VARCHAR(64),
  `customerName` VARCHAR(255) NOT NULL,
  `phoneNumber` VARCHAR(64) NOT NULL,
  `type` VARCHAR(48) NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'sent',
  `provider` VARCHAR(32),
  `externalMessageId` VARCHAR(160),
  `campaignId` VARCHAR(96),
  `crmRuleId` VARCHAR(96),
  `templateKey` VARCHAR(64),
  `referenceId` VARCHAR(128),
  `messageText` LONGTEXT NOT NULL,
  `errorMessage` TEXT,
  `waLinkUrl` TEXT,
  `sentBy` VARCHAR(128) NOT NULL,
  `sentAt` VARCHAR(64) NOT NULL,
  `deliveredAt` VARCHAR(64),
  `createdOffline` TINYINT(1) NOT NULL DEFAULT 0,
  INDEX idx_wa_notif_sentat (`sentAt`),
  INDEX idx_wa_notif_cust (`customerId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_campaigns` (
  `id` VARCHAR(96) PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `locationId` VARCHAR(64),
  `templateKey` VARCHAR(64),
  `messageTemplate` LONGTEXT NOT NULL,
  `audienceSegment` VARCHAR(48) NOT NULL,
  `audienceFilterCity` VARCHAR(128),
  `recipientCount` INT NOT NULL DEFAULT 0,
  `sentCount` INT NOT NULL DEFAULT 0,
  `failedCount` INT NOT NULL DEFAULT 0,
  `queuedOfflineCount` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(32) NOT NULL DEFAULT 'completed',
  `provider` VARCHAR(32),
  `scheduledAt` VARCHAR(64),
  `createdAt` VARCHAR(64) NOT NULL,
  `completedAt` VARCHAR(64),
  `createdBy` VARCHAR(128) NOT NULL,
  `recipientsSummary` JSON
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_crm_rules` (
  `id` VARCHAR(96) PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `triggerType` VARCHAR(64) NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `daysOffset` INT NOT NULL DEFAULT 0,
  `cooldownDays` INT NOT NULL DEFAULT 7,
  `cooldownHours` INT NOT NULL DEFAULT 48,
  `minAmountThreshold` DECIMAL(14,2) DEFAULT 0,
  `templateKey` VARCHAR(64) NOT NULL,
  `customMessageTemplate` LONGTEXT,
  `locationId` VARCHAR(64),
  `lastRunAt` VARCHAR(64),
  `lastDispatchedCount` INT DEFAULT 0,
  `updatedAt` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_provider_secrets` (
  `id` VARCHAR(64) PRIMARY KEY,
  `metaAccessToken` TEXT,
  `twilioAuthToken` TEXT,
  `customWebhookSecret` TEXT,
  `updatedAt` VARCHAR(64) NOT NULL,
  `updatedBy` VARCHAR(128)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `supplier_payment_reminders` (
  `id` VARCHAR(96) PRIMARY KEY,
  `supplierId` VARCHAR(64) NOT NULL,
  `supplierName` VARCHAR(255) NOT NULL,
  `locationId` VARCHAR(64),
  `amount` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `dueDate` VARCHAR(32),
  `nextDueDate` VARCHAR(32),
  `specificDate` VARCHAR(32),
  `reminderType` VARCHAR(32) NOT NULL,
  `recurrencePattern` VARCHAR(32),
  `recurringFrequency` VARCHAR(32),
  `recurringDay` INT,
  `invoiceOrPoRef` VARCHAR(128),
  `status` VARCHAR(32) NOT NULL DEFAULT 'active',
  `notes` TEXT,
  `createdAt` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `vendor_returns` (
  `id` VARCHAR(96) PRIMARY KEY,
  `returnNumber` VARCHAR(64) NOT NULL,
  `debitNoteNumber` VARCHAR(64) NOT NULL,
  `supplierId` VARCHAR(64) NOT NULL,
  `supplierName` VARCHAR(255) NOT NULL,
  `date` VARCHAR(64) NOT NULL,
  `locationId` VARCHAR(64) NOT NULL,
  `locationName` VARCHAR(160),
  `purchaseOrderId` VARCHAR(64),
  `originalBillNumber` VARCHAR(64),
  `items` JSON,
  `totalMeters` DECIMAL(14,4) DEFAULT 0,
  `subtotal` DECIMAL(14,2) DEFAULT 0,
  `taxAdjustment` DECIMAL(14,2) DEFAULT 0,
  `totalDebitAmount` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `status` VARCHAR(32) NOT NULL DEFAULT 'draft',
  `settlementType` VARCHAR(48) NOT NULL,
  `transporterName` VARCHAR(160),
  `trackingOrDocketNumber` VARCHAR(128),
  `notes` TEXT,
  `createdBy` VARCHAR(128) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- SECTION 5B: REQUIRED REFERENCE SEEDS (Migrations, 23 Locked COA, Fiscal Period)
-- ============================================================================

INSERT INTO `schema_migrations` (`version`, `appliedAt`, `appliedBy`, `status`, `lastError`) VALUES
  ('migration_001', '2026-12-26T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_002', '2026-12-26T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_003', '2026-12-26T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_004', '2026-12-26T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_005', '2026-12-26T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_006', '2026-12-27T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_007', '2026-12-27T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_008', '2026-12-30T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_009', '2026-12-31T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_010', '2026-12-31T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL),
  ('migration_011', '2027-01-01T00:00:00.000Z', 'sql_schema_seed', 'applied', NULL)
ON DUPLICATE KEY UPDATE `status` = VALUES(`status`), `lastError` = NULL;

-- 23 System-Locked Chart of Accounts (required by `journal_lines.accountId` FK)
INSERT INTO `chart_of_accounts`
  (`id`, `code`, `name`, `classification`, `normalBalance`, `isControlAccount`, `controlType`, `isSystemLocked`, `active`)
VALUES
  ('coa_1010', '1010', 'Cash on Hand (POS Register)', 'asset', 'debit', 1, 'cash', 1, 1),
  ('coa_1020', '1020', 'Bank Accounts', 'asset', 'debit', 1, 'bank', 1, 1),
  ('coa_1030', '1030', 'Cheques in Hand / Clearing', 'asset', 'debit', 0, 'cheque_clearing', 1, 1),
  ('coa_1100', '1100', 'Accounts Receivable (AR Control)', 'asset', 'debit', 1, 'ar', 1, 1),
  ('coa_1200', '1200', 'Inventory Asset', 'asset', 'debit', 1, 'inventory', 1, 1),
  ('coa_1210', '1210', 'Inventory In Transit', 'asset', 'debit', 0, 'inventory_in_transit', 1, 1),
  ('coa_1220', '1220', 'Tailoring Work-in-Progress', 'asset', 'debit', 0, 'tailoring_wip', 1, 1),
  ('coa_1300', '1300', 'Input Tax / GST Recoverable', 'asset', 'debit', 0, 'input_tax', 1, 1),
  ('coa_2010', '2010', 'Accounts Payable (AP Control)', 'liability', 'credit', 1, 'ap', 1, 1),
  ('coa_2020', '2020', 'Goods Received Not Invoiced (GRNI)', 'liability', 'credit', 1, 'grni', 1, 1),
  ('coa_2100', '2100', 'Customer Return Voucher Liability', 'liability', 'credit', 0, 'voucher_liability', 1, 1),
  ('coa_2200', '2200', 'Sales Tax / GST Output Payable', 'liability', 'credit', 1, 'output_tax', 1, 1),
  ('coa_3100', '3100', 'Retained Earnings', 'equity', 'credit', 1, 'retained_earnings', 1, 1),
  ('coa_3999', '3999', 'Opening Balance Equity', 'equity', 'credit', 0, 'opening_balance_equity', 1, 1),
  ('coa_4010', '4010', 'Retail Fabric & Garment Sales', 'revenue', 'credit', 0, 'sales_revenue', 1, 1),
  ('coa_4020', '4020', 'Wholesale B2B Sales', 'revenue', 'credit', 0, 'wholesale_revenue', 1, 1),
  ('coa_4030', '4030', 'Tailoring & Stitching Revenue', 'revenue', 'credit', 0, 'tailoring_revenue', 1, 1),
  ('coa_4100', '4100', 'Sales Discounts (Contra Revenue)', 'revenue', 'debit', 0, 'sales_discount', 1, 1),
  ('coa_4110', '4110', 'Sales Returns & Allowances (Contra Revenue)', 'revenue', 'debit', 0, 'sales_return', 1, 1),
  ('coa_5010', '5010', 'Cost of Goods Sold (COGS)', 'cogs', 'debit', 0, 'cogs', 1, 1),
  ('coa_5020', '5020', 'Tailoring Material & Job Cost', 'cogs', 'debit', 0, 'tailoring_cost', 1, 1),
  ('coa_5100', '5100', 'Inventory Shrinkage & Damage Loss', 'expense', 'debit', 0, 'shrinkage_damage', 1, 1),
  ('coa_6010', '6010', 'Operating & Petty Cash Expenses', 'expense', 'debit', 0, 'operating_expense', 1, 1)
ON DUPLICATE KEY UPDATE `name` = VALUES(`name`);

-- Open Fiscal Periods (required by `journal_entries.fiscalPeriodId` FK)
INSERT INTO `fiscal_periods` (`id`, `code`, `name`, `startDate`, `endDate`, `status`)
VALUES
  ('fp_2026-12', '2026-12', 'December 2026', '2026-12-01', '2026-12-31', 'open'),
  ('fp_2027-01', '2027-01', 'January 2027', '2027-01-01', '2027-01-31', 'open')
ON DUPLICATE KEY UPDATE `status` = `status`;

-- ============================================================================
-- SECTION 6: TEMPORARY SUPER ADMIN SEED (DELETE THIS SECTION TO USE UI WIZARD)
-- ============================================================================
-- Temporary Login Credentials (CHANGE IMMEDIATELY AFTER FIRST LOGIN!):
--   Username : superadmin
--   Password : Razt!Temp#2026!ChangeMe
--   PIN      : 739182
--
-- Stored securely as `scrypt$<salt>$<hexDigest>` hashes matching erpAuth.ts.
-- Plaintext secrets are NEVER stored in `staff_users` or `staff_credentials_private`.

INSERT INTO `staff_users`
  (`id`, `name`, `username`, `role`, `assignedLocationId`, `phone`, `email`, `active`, `sessionVersion`, `customPermissions`)
VALUES
  ('usr_superadmin', 'Temporary Super Admin', 'superadmin', 'super_admin', 'all', '', '', 1, 1, '{}')
ON DUPLICATE KEY UPDATE `id` = `id`;

INSERT INTO `staff_credentials_private`
  (`staffId`, `username`, `passwordHash`, `pinHash`, `credentialSalt`, `updatedAt`)
VALUES
  (
    'usr_superadmin',
    'superadmin',
    'scrypt$32562266f8eec9d5c13b3fa8c8bd85a2$fdb92c8922933ec9dad47bb4616be439e5d4cacfe4abc7703b1d147a487f7d41',
    'scrypt$32562266f8eec9d5c13b3fa8c8bd85a2$6a8052d382f061eeb45651a1b637ba8150b79ba74a98427a9473d0a2c6632f1b',
    '32562266f8eec9d5c13b3fa8c8bd85a2',
    '2026-12-26T00:00:00.000Z'
  )
ON DUPLICATE KEY UPDATE `staffId` = `staffId`;

-- Seals one-time bootstrap so `/setup`, `/first-run`, and `/bootstrap` stay locked
INSERT INTO `erp_bootstrap_state`
  (`id`, `completed`, `completedAt`, `bootstrapAdminId`)
VALUES
  ('singleton', 1, '2026-12-26T00:00:00.000Z', 'usr_superadmin')
ON DUPLICATE KEY UPDATE `id` = `id`;

SET FOREIGN_KEY_CHECKS = 1;
-- End of RAZT ERP MySQL 8.x / InnoDB Schema
