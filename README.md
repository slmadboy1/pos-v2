<div align="center">

# RAZT — Enterprise Multi-Branch ERP, POS & Accounting Suite

**Double-Entry General Ledger · Immutable Stock Ledger & Branch AVCO Costing · RFQ-to-3-Way-Match Purchasing · Server-Verified Auth & RBAC · Firestore & MySQL ACID Parity · Measured & Multi-Variant POS**

*Built for fabric & textile showrooms, fashion boutiques, tailoring studios, multi-branch retail/wholesale chains, and packaged retail stores.*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Cloud Firestore" src="https://img.shields.io/badge/Cloud_Firestore-50_Rule_Blocks-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="Express + MySQL Bridge" src="https://img.shields.io/badge/MySQL_ACID_Bridge-50_Tables-10B981?style=for-the-badge&logo=express&logoColor=white" />
  <img alt="Vitest 24 Suites" src="https://img.shields.io/badge/Vitest-24_Suites_%C2%B7_166_Tests-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Overview](#-overview) ·
[Who Can Run RAZT](#-businesses-that-can-run-razt) ·
[Architecture](#%EF%B8%8F-system-architecture) ·
[Module Guide](#-18-module-navigation-guide) ·
[ERP & Accounting Engines](#%EF%B8%8F-erp-accounting--inventory-engines) ·
[Security & MySQL Parity](#-security-rbac--mysql-parity) ·
[Quick Start](#-quick-start--setup) ·
[Tests & Structure](#-test-coverage--repository-structure)

</div>

---

## 🎯 Overview

Generic retail software breaks down when stores cut fractional meters off a bolt, require real double-entry General Ledger and per-branch Weighted Average (AVCO) costing underneath POS/purchasing operations, scan shared barcodes across Color × Size price tiers, govern 42+ catalog fields by staff role, or enforce server-verified RBAC parity across **Cloud Firestore** and **MySQL / Cloud SQL**.

| Capability | How RAZT Handles It |
| :--- | :--- |
| **Real Double-Entry Accounting Engine** | Full **Chart of Accounts (COA)**, **Journal Entries & Lines** (`DR === CR` validation), **Trial Balance**, **GL-Derived P&L & Balance Sheet (`A = L + E`)**, **Fiscal Periods**, **Opening Balances**, and **Period Closing → Retained Earnings (`3100`)**. |
| **Immutable Stock Ledger & AVCO Costing** | Every stock event (`opening_stock`, `purchase_receipt`, `sale`, `return`, `stock_adjustment`, `transfer_out/in`, `damage`, `remnant`, `tailoring_consumption`, `production`) writes an append-only `StockMovement`, updates Branch AVCO (`avgUnitCost`), locks historical `costAtSale`, and separates **On Hand**, **Reserved**, **In Transit**, and **Available** quantities. |
| **AR / AP Control Reconciliation** | Customer Credit (`CustomerCreditAccount`) acts as a subledger of GL Control **`1100` (Accounts Receivable)** and Supplier Payables act as a subledger of **`2010` (Accounts Payable)** with live variance reconciliation. |
| **Unified Purchasing Lifecycle** | End-to-end **RFQ → Supplier Quotation → Purchase Order → GRN (partial/full receiving) → Supplier Bill (3-Way Match) → Payment Allocation** across open bills. |
| **Server-Verified Auth & Append-Only Audits** | Scrypt credential hashing (`staff_credentials_private`), signed session tokens, single-use manager PIN override tokens (`/api/auth/*`), role/branch permission checks, and append-only `audit_events` locked in both Firestore rules and MySQL. |
| **Authoritative Line-Level Tax Engine** | Single authoritative tax calculation (`taxEngine.ts`) used across POS, Returns, Purchasing, and Statutory Tax Schedules—eliminating hardcoded split ratios. |
| **Tailoring Inventory Consumption & WIP** | Issuing store fabric to a tailoring job deducts inventory from the stock ledger, captures actual AVCO material cost, and posts `DR Tailoring WIP (1220) / CR Inventory (1200)`. |
| **5-Level Warehouse Hierarchy** | `Company → Branch → Warehouse → Internal Location → Zone/Bin` structure supporting `showroom`, `back_store`, `damaged`, `returns`, `quarantine`, `reserved`, and `in_transit` bins. |
| **Idempotent Multi-Action Offline Sync** | IndexedDB vault (`TextilePOS_Enterprise_DB`) queues sales, returns, customer payments, stock adjustments, transfers, PO receipts, and held POS bills with unique `idempotencyKey` deduplication and conflict/retry states. |
| **Multi-Variety & Multi-Price Scanning** | Supports **Single Barcode · Multi-Variant (Colors & Sizes)** with per-variant `priceOptions`, promotional/wholesale tier pricing rules, and 42-column role-governed product forms. |
| **Hardware Connectivity & Diagnostics** | WebUSB & WebSerial ESC/POS thermal printing, raw ZPL/TSPL label transmission, cash drawer solenoid kick (`pin2`/`pin5`), and explicit error reporting when hardware is unpaired or disconnected. |
| **Clean Database-First Catalog** | Zero hardcoded sample vendors or demo products; generates **headers-only CSV templates** aligned to your branches and custom columns, with dynamic org + **RAZT** branding. |

---

## 🏪 Businesses That Can Run RAZT

Although tailored deeply for textiles and apparel, **RAZT**'s configurable units, variant matrix, expiry tracking, warehouse bins, multi-branch POS, and full double-entry ERP make it ready for many business verticals:

| Business Category | How RAZT Fits |
| :--- | :--- |
| **🧵 Fabric, Textile & Handloom Stores** | Cut fractional meters/yards from bolts, track widths, GSM, weaves, and dye lots, convert `<2m` offcuts into clearance **Remnants**, track AVCO bolt costs, and manage external mills or in-house looms. |
| **👗 Boutiques, Apparel Shops & Tailoring Studios** | Manage single-barcode **Color × Size variants** with per-variant multi-price options, bespoke measurement cards, real store-fabric inventory consumption & WIP costing, Master Tailor stages, and WhatsApp ready alerts. |
| **🏭 Wholesale Distributors & Multi-Branch Retailers** | Run B2B wholesale MOQ tiers, RFQ-to-GRN procurement with 3-Way Invoice Matching, inter-branch Stock Transfer Notes (`STN`) with In-Transit ledger tracking, vendor payment allocations, customer Khata credit, and inter-branch clearing. |
| **🛒 General Retail, Cosmetics, Footwear & Baby Care** | Toggle piece/pack/weight units, scan SKU/EAN barcodes with thermal price-cipher labels, enforce **Manufacture (`MFD`) & Expiry (`EXP`) alerts**, apply quantity promotional rules, and operate fast counter POS terminals. |
| **🪡 Custom Made-to-Order & Alteration Workshops** | Track customer job stages (`Order Booked → Pattern Cutting → Stitching → Trial → Ready → Delivered`), consume raw cloth directly from inventory, record deposits, and dispatch automated WhatsApp updates. |

---

## 🏗️ System Architecture

```mermaid
flowchart TB
    subgraph Client["Browser Client (React 19 + Vite 6 + Tailwind v4)"]
        direction TB
        Router["Entry Router (Public Storefront · Staff Login · ERP Workspace)"]
        Boundary["ModuleErrorBoundary + React.lazy() Code Splitting"]
        Domain["Modular ERP Engines (src/erp/*)<br/>Accounting GL · Stock Ledger/AVCO · Purchasing · Tax · Warehouses · Offline Sync"]
        Context["AppContext Orchestration + Schema Sync + Storefront Order Checkout"]
        IDB[("IndexedDB Vault (TextilePOS_Enterprise_DB)<br/>keyval (heldBills) · images · offline_queue · deletion_tombstones")]
    end

    subgraph Cloud["Firebase Cloud Platform"]
        Auth["Firebase Auth (Anonymous Session)"]
        Sessions["/terminalSessions/{authUid}<br/>Staff Role Verification Bridge"]
        FS[("Cloud Firestore (default)<br/>50 Rule Blocks · Append-Only Ledgers · Atomic runTransaction()")]
    end

    subgraph Server["Express Server (server.ts · Port 3000)"]
        SecHeaders["OWASP Middleware (CSP · HSTS · Rate Limit)"]
        ServerAuth["Server Auth & RBAC (src/server/erpAuth.ts)<br/>Scrypt Hashes · Signed Sessions · Single-Use Override Tokens"]
        ErpApi["ACID ERP Endpoints (src/server/erpRoutes.ts)<br/>/api/auth/* · /api/erp/* (GL, Stock, GRN, Invoices, Transfers, Sync)"]
        Parity["MySQL Policy Engine (mysqlSecurityPolicy.ts)<br/>50 Allowlisted Tables · 7 Immutable Ledgers · Credential Redaction"]
        MySQL[("MySQL / Cloud SQL (InnoDB)<br/>ACID Transactions · Full SQL Migration Dump")]
    end

    Router --> Boundary --> Domain --> Context
    Context <-->|"Held Bills · Offline Queue · Tombstones"| IDB
    Context <-->|"Auth + Terminal Session"| Auth --> Sessions
    Context <-->|"Real-Time & Batch Sync"| FS
    Sessions -.->|"RBAC Role Lookup in firestore.rules"| FS
    Context -->|"POST /api/auth/* · /api/erp/* · /api/db/mysql/*"| SecHeaders --> ServerAuth --> ErpApi --> Parity --> MySQL
```

### Routing & Data Lifecycle Highlights
- **Public-First Storefront**: `/`, `/store`, `#/store`, and `?view=store` serve `CustomerStorefront` immediately without login—supporting live branch availability checks, branch cashier chat, WhatsApp inquiries, and direct **Express Storefront Orders** (`createStorefrontOrder`); `/pos`, `/terminal`, `/app`, `/admin`, `/dashboard`, and `/login` route into staff workspaces.
- **Anti-Resurrection & Clean Operational Reset**:
  - Remote empty snapshots (`[]`) clear stale local arrays cleanly instead of retaining old state.
  - **Deletion Tombstones (`deletionTombstones.ts`)** + `pendingCloudDeletes` queue prevent deleted products or suppliers from resurfacing across reloads or device syncs.
  - **Non-Destructive ERP Backfill (`migrationBackfillEngine.ts`)**: Generates opening `StockMovement` rows, branch AVCO `StockBalance` records, default COA, open Fiscal Period, 5-level `WarehouseLocation` nodes, and a balanced `opening_balance` Journal Entry from existing data without wiping records, plus full un-truncated MySQL DDL+DML export with credentials redacted.

---

## 🧭 18-Module Navigation Guide

All workspaces and **24 Settings tabs** respect **Feature Module Hiding** and **11-Role RBAC**:

### Sales & Counter Operations
| Tab | Key Capabilities |
| :--- | :--- |
| **📊 Dashboard** | Role-scoped KPIs, actionable Operational & **MFD/EXP Expiry Alerts**, **Float Discrepancy** & **Security/Pricing Alerts**, click-to-origin deep linking, and Storefront visitor metrics. |
| **🛒 POS Terminal** | Barcode scan supporting **multi-variety products + Color/Size variants + per-variant multi-price options**, available-to-sell stock checks (On Hand minus Reserved & In-Transit), promotional quantity pricing rules, IndexedDB-persisted Held Bills, split tenders (`Cash`, `Card`, `UPI`, `Cheque`, `Credit`, **`RV` Vouchers**), 3-tab Returns modal, thermal/A4/A5 + WhatsApp bills, and ESC/POS cash drawer kick diagnostics. |
| **🧾 Day Closing** | Blind denomination shift handover, float discrepancy audit (`FloatDiscrepancyAlert`), shift locking, `clearAllShifts` ledger float cleanup, and Super Admin closed-shift reopening. |
| **📐 Tailoring** | Custom garment measurement cards, store fabric SKU linking with live branch availability & AVCO cost preview, actual fabric meterage consumption (`tailoring_consumption` movement + WIP GL posting), Master Tailor stages, job card printing, and WhatsApp ready alerts. |

### Inventory & Supply Chain
| Tab | Key Capabilities |
| :--- | :--- |
| **📦 Inventory** | **6-Group + All-Fields Manual Add & Edit Modals** covering all **42+ CSV columns**, live **"Columns (X/N)"** form customizer drawer, quick/inline stock edits routed through `adjustStockWithLedger`, `Avail / Rsv / Tr` ledger state badges, low-stock replenishment reorder count, Catalog Fraud Scan, and **Product Audit Dossier** with full SKU Stock Movement Ledger & Warehouse Hierarchy path traceability. |
| **🏷️ Barcodes** | Thermal label designer (7 presets including `50×25`, `60×40`, `100×60`, `A4 24-up`, custom mm) with Code-128 tags, direct **Send ZPL** & **Send TSPL** printer transmission with failure reporting, and permission-gated 10-letter Secret Cost Cipher. |
| **✂️ Remnants** | Convert `<1.5m` bolt offcuts into clearance SKUs with `remnant` stock movements, markdown rules, and scannable `REM-` tags. |
| **🚚 Transfers (STN)** | Branch **Stock Transfer Notes** (`Packed → Loaded → In Transit → Handing Over → Received`), origin Available-to-In-Transit stock deduction (`inventory_in_transit` GL tracking), destination verification/shortage shrinkage posting, and Gate Passes. |
| **🤝 Vendors & Mills** | Suppliers, mills & customer-vendors; Purchase Bills, Vouchers, Debit Notes/RTV, Payment Reminders, Date-Range Ledgers, and mandatory **Backup-Before-Delete (`CSV` + `JSON`)**. |
| **📥 Purchase Orders** | Unified **RFQs & Quotations** → **Purchase Orders** (with live receiving progress & one-click Receive) → pre-populated **GRN** receiving → **Supplier Bills & 3-Way Match** (Manager PIN override on variance) → **Payment Allocations**. |
| **🏭 Wholesale B2B** | Bulk B2B orders with MOQ rules, negotiated pricing, LR/transporter dispatch tracking, tax invoices, and waybills. |

### Finance, Credit & Reporting
| Tab | Key Capabilities |
| :--- | :--- |
| **💼 Accounting** | **General Ledger & COA** tab (AR/AP Subledger Control Reconciliation for `1100` & `2010`, Fiscal Periods & Period Close to Retained Earnings `3100`, GL-derived Income Statement & Balance Sheet `A = L + E`, Trial Balance, Chart of Accounts, and Journal Entries viewer), plus live Cash Flow Drawer Balance, Bank Accounts / OD, Petty Cash Vouchers, **Cheques Vault** (`We Have` / `We Gave` / **3rd-Party Supplier Endorsement**), and Hand Exchanges. |
| **💳 Credit Ledger** | Customer Khata balances reconciled to GL Accounts Receivable (`1100`), credit limits, overdue aging, multi-mode repayments, and WhatsApp reminders. |
| **📈 Reports** | 6 multi-filter printable/CSV tabs including **Authoritative Line-Item Tax Schedule** (CGST/SGST slab totals without hardcoded percentage guesses), `Party Balances`, `Inventory Valuation`, `Dead Stock`, `Sales by Vendor`, and `Sales by Staff`. |
| **🔬 Analyse (BI)** | **10 BI Workspaces**: `P&L & Margin`, `Peak Hours & Days`, `Web Visitors & Funnel`, `Product Performance`, `Inventory Velocity`, **`Alerts & Risk DB`**, `Customer Cohorts`, `Vendor Mix`, `Staff Leaderboard`, and `Operations Pulse`. |

### Customer Experience & Administration
| Tab | Key Capabilities |
| :--- | :--- |
| **🌐 Storefront** | Public catalog showcase with branch availability badges, marquee announcements, Flash Web Offers, direct **Express Storefront Order** checkout (`createStorefrontOrder`), WhatsApp quote requests, and dwell-time analytics. |
| **💬 WhatsApp Center** | Outbound invoice, credit, tailoring, and vendor reminder dispatch logs. |
| **⚙️ Settings** | **24 specialized configuration tabs** across 5 groups: Store & Branches, POS & Sales, Receipts & Hardware (WebUSB/WebSerial printer & cash drawer test with real error feedback), Catalogs & Finance, and Security & System (RBAC, 42-Col Visibility, Feature Modules, Dummy Admin Sandbox, Offline Storage, live Firestore/MySQL **Database & Migration** with SQL dump & parity metrics, Backup & Reset). |

---

## ⚙️ ERP, Accounting & Inventory Engines

All core ERP rules live in modular domain services under `src/erp/` rather than inside `AppContext.tsx`:

1. **Double-Entry Accounting Engine (`src/erp/accountingEngine.ts`)**:
   - Seeds 23 locked system accounts (`1010 Cash`, `1020 Bank`, `1030 Cheque Clearing`, `1100 AR Control`, `1200 Inventory`, `1210 Inventory In Transit`, `1220 Tailoring WIP`, `1300 Input Tax`, `2010 AP Control`, `2020 GRNI`, `2100 Voucher Liability`, `2200 Output Tax`, `3100 Retained Earnings`, `4010–4110 Sales/Discounts/Returns`, `5010–6010 COGS/Expenses`).
   - Enforces balanced debits/credits (`|DR - CR| <= 0.01`), open fiscal period gates, and idempotency keys on every financial event (`pos_sale`, `sale_return`, `customer_payment`, `grn`, `supplier_invoice`, `supplier_payment`, `cheque_clear`, `stock_adjustment`, `stock_transfer_out/in`, `tailoring_consumption`, `cash_expense`, `opening_balance`, `period_close`).
2. **Immutable Stock Ledger & AVCO Engine (`src/erp/stockLedgerEngine.ts`)**:
   - Maintains append-only `StockMovement` rows with sequential `STK-YYYYMMDD-NNNNN` numbers, running `balanceAfter`, and exact `unitCostAtEvent`.
   - Recalculates branch AVCO (`(prevQty * prevAvg + delta * unitCost) / nextQty`) on inbound receipts/returns and locks historical `costAtSale` on outbound sales/consumption.
   - `explainSkuStockBalance()` answers *"Why does this SKU show N units right now?"* with chronological movement replay and ledger reconciliation status.
3. **Purchasing, Tax, Warehouses & Sync (`src/erp/purchasingEngine.ts`, `taxEngine.ts`, `warehouseEngine.ts`, `offlineSyncEngine.ts`, `erpOrchestrator.ts`)**:
   - Pre-populates GRN receiving lines from remaining unreceived PO meters, executes PO ↔ GRN ↔ Supplier Invoice 3-Way Matching (`matched` vs `variance_hold`), and allocates vendor payments cleanly across open bills.
   - Coordinates multi-module stock, cost snapshot, GL journal, and append-only audit mutations atomically via `erpOrchestrator.ts`.

---

## 🛡️ Security, RBAC & MySQL Parity

### 11-Role RBAC & Server Verification
- **Executive**: `super_admin` (Global view, Web Offers across all branches, staff/role & 42-column access editor, period close, operational DB wipes, closed Z-report reopening).
- **Managerial**: `branch_admin`, `store_manager` (Single-use server-issued override tokens for price/discount overrides, voiding, supplier invoice variance overrides, and branch shifts).
- **Specialists**: `accountant`, `inventory_manager`, `wholesale_manager`.
- **Counter, Workshop & Oversight**: `cashier`, `cutting_master`, `tailor_master`, `staff`, `auditor`.

### Dual-Engine Enforcement (`firestore.rules` ↔ `server.ts` + `src/server/*` + `mysqlSecurityPolicy.ts`)
1. **Firestore Rules (`50 Rule Blocks`)**: Staff login triggers Firebase Auth and binds `/terminalSessions/{authUid}` to `/staffUsers/{staffId}.role` for server-verified Firestore enforcement, including append-only protection on `journalEntries`, `journalLines`, `stockMovements`, `inventoryCostSnapshots`, `auditEvents`, and `syncIdempotencyKeys`.
2. **Server Auth & ACID ERP Routes (`src/server/erpAuth.ts`, `src/server/erpRoutes.ts`)**:
   - `/api/auth/login`, `/api/auth/session`, `/api/auth/logout`, `/api/auth/verify-override`, and `/api/auth/bootstrap-hashes` verify credentials against scrypt hashes (`staff_credentials_private`) and issue `HttpOnly` `SameSite=None` `Partitioned` HMAC-SHA256 tokens plus 2-minute single-use override tokens.
   - `/api/erp/*` executes ACID MySQL transactions (`BEGIN / COMMIT / ROLLBACK`) for POS sales, GRN receiving, supplier invoices, stock adjustments, transfers, tailoring consumption, period closes, and idempotent offline sync batches.
3. **MySQL Bridge Parity (`mysqlSecurityPolicy.ts`)**:
   - **Allowlist & Immutable Ledgers**: Restricts table queries to **50 allowlisted tables** and strictly blocks `UPDATE`/`DELETE` on **7 immutable ledger tables** (`stock_movements`, `journal_entries`, `journal_lines`, `audit_events`, `activity_logs`, `sync_idempotency_keys`, `inventory_cost_snapshots`).
   - **Credential Isolation & OWASP Hardening**: Strips plaintext `password`/`pin` columns on reads, verifies `super_admin` authority in MySQL before wipes, and enforces CSP, HSTS, rate limiting, and SSRF checks.

---

## 🚀 Quick Start & Setup

### Prerequisites
- **Node.js** `20+` LTS & **npm** `9+`
- A **Firebase project** with Cloud Firestore (`(default)`) and **Anonymous Authentication** enabled *(plus optional MySQL 8 / Cloud SQL instance)*

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment & Firebase
1. Configure optional `.env` from `.env.example` (`PORT=3000`, `APP_URL`, `ERP_SESSION_SECRET`, `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_SSL`).
2. Populate `/firebase-applet-config.json` from **Firebase Console → Project Settings → Your Apps** *(see [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt))*.

### 3. Publish Rules & Bootstrap Super Admin
1. In **Firebase Console → Authentication → Sign-in method**, enable **Anonymous**.
2. In **Firebase Console → Firestore → Rules**, paste [`firestore.rules`](./firestore.rules) *(also one-click copyable inside **Settings → Database & Migration**)* and click **Publish**.
3. Create `/staffUsers/usr_superadmin` per [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt), sign in, update your credentials in **Settings → Access Control**, and click **Save** in **Settings → Company Profile**.

### 4. Development, Testing & Production Commands
```bash
npm run dev                  # Start Express + Vite server on http://localhost:3000
npm test                     # Run all 24 Vitest suites (166 tests)
npm run lint                 # TypeScript strict check (tsc --noEmit)
npx eslint firestore.rules   # Static security lint on Firestore rules
npm run build                # Build production frontend bundle to dist/
npm start                    # Start hardened Express production server
```

---

## 🧪 Test Coverage & Repository Structure

<details>
<summary><strong>Automated Test Suites (24 Suites · 166 Tests in <code>src/__tests__/</code>)</strong></summary>

| Test Suite | Scope Verified |
| :--- | :--- |
| `erpArchitecture.test.ts` | P0/P1/P2 ERP engines: balanced GL journals, closed fiscal period lock, Trial Balance / P&L / Balance Sheet (`A = L + E`), Retained Earnings period close, AR/AP Control reconciliation, Branch AVCO costing & SKU traceability, STN In-Transit dispatch/receipt, Tailoring cloth consumption & WIP GL, GRN partial receiving + 3-Way Match + payment allocation, authoritative line tax, scrypt auth & single-use override tokens, idempotent offline sync, 5-level warehouses, promo pricing, replenishment, storefront orders, and redacted SQL export. |
| `securityCashflowMultiPriceFields.test.ts` | MySQL security parity (`return_vouchers`, `system_alerts`, `WIPE`, credential redaction), Cash Flow `0` reset, 42-column 3-layer field governance, and variant `priceOptions` CSV & multi-variety barcode POS picker. |
| `wipeOperationalData.test.ts` | Operational wipe table allowlists, preserved admin/config collections, and reset safeguards. |
| `mysqlSecurityPolicy.test.ts` | SQL identifier validation, dangerous migration blocking, SSRF firewall, and role checks. |
| `manualReturnAuditRbacSync.test.ts` | No-bill manual return arrival/sales caps, catalog fraud scan, below-cost alerts, custom auto-sync intervals, and 24-tab Settings RBAC matrix. |
| `profitCalculation.test.ts` | P&L net sales, deduplicated item/bill/loyalty discounts, COGS reversals, void exclusion, and operating expense filtering. |
| `rbacAndInvoicing.test.ts` | 11-role RBAC permission matrices, `super_admin` privileges, and `branchcodeyymmddxxx` daily invoice sequences. |
| `accountingLoyaltyAndVendor.test.ts` | Cash-only loyalty accrual, zero-default cash drawer float math, owner equity balance, and backup-first vendor delete. |
| `posCashBranchReturnsLedger.test.ts` | Live cash drawer + open shift balance, POS line-total override & rate lock, multi-branch parsing, and vendor ledgers. |
| `productInventoryUtils.test.ts` | Per-branch stock normalization, negative-stock guards, multi-unit math, and bulk CSV cloud recovery merging. |
| `productExpiryAlerts.test.ts` | Product `MFD`/`EXP` date validation, expiry threshold classification, and inventory expiry alert generation. |
| `csvBulkImport.test.ts` | Selectable-column CSV parsing, `MFD`/`EXP` columns, multi-variant rows, and self-healing SKU/unit defaults. |
| `chequeAccounting.test.ts` | Vendor/customer-linked cheque registration, bounce recalculation, clearance bank sync, and 3rd-party supplier endorsements. |
| `ledgerStagingLoyaltyReceipt.test.ts` | Ledger running balances, Dummy Admin staging queue, loyalty receipts, and post-discount return pricing. |
| `systemAlertsDb.test.ts` | Unified `/systemAlerts` sanitization, resolved/cleared persistence across Dashboard → Analyse archive, and Firestore payload rules. |
| `deletionTombstones.test.ts` | Permanent deletion tombstones, pending cloud-delete retries, remote deletion detection, audit-log purge, and IDB hydration filtering. |
| `websiteAnalytics.test.ts` | Storefront visitor dwell time, device split, product funnel views, and staff preview filtering. |
| `auditRegressionFixes.test.ts` | Floating-point precision, void handling, and cross-branch isolation regression guards. |
| `reportingAnalytics.test.ts` | Party balances, dead stock / never-sold-since-arrival filters, vendor/staff sales, peak times, and visitor reports. |
| `variantsVouchersAlerts.test.ts` | Multi-variant stock rollups, CSV column presets, `<BRANCH>RV<YY><MM><DD><XXX>` vouchers, and operational alerts. |
| `returnsLockPaperWebOffers.test.ts` | Same/cross-branch anti-double-return lock, 5-section Document Paper overrides, and branch-scoped Web Offers. |
| `productAuditNavigation.test.ts` | Click-to-origin alert navigation targets and Product Lifecycle Audit dossier metrics. |
| `systemBrand.test.ts` | Dynamic organization + **RAZT** system header, page title, and brand identity resolution. |
| `lazyWithRetry.test.ts` | Chunk-load retry resilience across lazy-loaded workspace modules. |

</details>

```text
├── server.ts                                 # Express server (OWASP headers, rate limit, auth/ERP routes & MySQL wipe)
├── firestore.rules                           # Security rules across 50 Firestore collections & append-only ledgers
├── firebase-blueprint.json                   # Firestore entity & ERP schema blueprint
├── firebase-applet-config.json               # Firebase project SDK & database configuration
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # Initial Firestore & super_admin bootstrap instructions
├── FUTURE_PLANS.txt                          # Long-term feature roadmap
└── src/
    ├── App.tsx                               # Storefront / Terminal routing, ErrorBoundary, lazy loading & theme sync
    ├── types.ts & src/types/erp.ts           # Core & ERP domain TypeScript contracts (GL, Stock Ledger, Purchasing, Warehouses)
    ├── erp/                                  # Modular ERP domain engines (accounting, stockLedger, erpOrchestrator, purchasing, tax, warehouse, offlineSync, pricing/replenishment, audit, migrationBackfill)
    ├── server/                               # Server auth & RBAC (`erpAuth.ts`) + ACID MySQL ERP transaction routes (`erpRoutes.ts`)
    ├── context/AppContext.tsx                # Reactive state provider, ERP ledger orchestration, offline queue & dual-DB sync
    ├── lib/                                  # Firebase SDK bridge, DB router (`databaseRouter.ts`), ERP persistence & MySQL adapter
    ├── data/                                 # Currencies, initial defaults & 18-module / 24-settings RBAC definitions
    ├── __tests__/                            # 24 Vitest suites (166 tests)
    ├── utils/                                # Hardware bridge (WebUSB/WebSerial/ZPL/TSPL), security policy, 42-field config, returns, cheques, tombstones, print, CSV, IDB
    └── components/
        ├── dashboard/                        # RoleDashboard (KPIs + Operational/Expiry/Security Alerts) & Storefront metrics
        ├── pos/                              # PosTerminal (IndexedDB held bills, available-stock check, promo pricing, 3-tab Returns/Vouchers, drawer kick)
        ├── inventory/                        # InventoryManager (Ledger-wired adjustments, Avail/Rsv/Transit badges, Replenishment, 42-col CSV) & ProductDetailAuditModal (Movement Ledger)
        ├── accounting/                       # AccountingDashboard (GL/COA/TB/P&L/BS/Period Close/AR-AP Control, Cash Flow, Cheques Vault)
        ├── vendors/ & inward/                # VendorManager & InwardPOManager (RFQs/Quotations, POs, GRNs, Supplier Bills & 3-Way Match, Payment Allocations)
        ├── credit/ & closing/                # CustomerCreditLedger & DayClosingManager (Z-Reports)
        ├── reports/ & analyse/               # SalesReports (Authoritative Tax Schedule + 6 printable tabs) & AnalyseDashboard (10 BI views + Alerts DB)
        ├── transfers/, remnants/, tailoring/ # STN In-Transit logistics, clearance offcuts & Tailoring fabric consumption/WIP
        ├── wholesale/, storefront/, chat/, notifications/ # B2B orders, public catalog + Express Storefront Checkout, live branch chat & WhatsApp center
        └── settings/                         # SettingsManager (24 specialized tabs incl. Database & Migration SQL dump, RBAC, Printers/Drawer)
```

---

## 🗺️ Roadmap

- **Multi-Stage Production & Cutting Floor BOMs**: Multi-step fabric cutting batches converting bulk bolts into garment SKUs with automatic yield loss accounting.
- **Mobile Blind Cycle Count**: Barcode-assisted stocktake with discrepancy approval gates posted directly as `stock_adjustment` movements.
- **Multi-Counter Parked Cart Sync**: Real-time sharing of IndexedDB held carts across POS counters within a branch.
- **WhatsApp Business Cloud API & GSTR-1 / Tally Exports**: Automated server-side PDF dispatch and statutory exports *(see [`FUTURE_PLANS.txt`](./FUTURE_PLANS.txt))*.
