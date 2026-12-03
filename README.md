<div align="center">

# RAZT — Enterprise Multi-Branch ERP, POS & Accounting Suite

**Server-Authoritative Double-Entry GL · Immutable Stock Ledger & Branch AVCO Costing · RFQ-to-3-Way-Match Purchasing · Single-Authority Firestore Admin & MySQL 8.x InnoDB ACID Parity · Measured & Multi-Variant POS**

*Built for fabric & textile showrooms, fashion boutiques, tailoring studios, wholesale distributors, and multi-branch retail operations.*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Firestore Admin + Rules" src="https://img.shields.io/badge/Firestore-Admin_SDK_%2B_Rules-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="MySQL 8.x InnoDB" src="https://img.shields.io/badge/MySQL_8.x-InnoDB_ACID-10B981?style=for-the-badge&logo=mysql&logoColor=white" />
  <img alt="Vitest 40 Suites" src="https://img.shields.io/badge/Vitest-40_Suites_%C2%B7_271%2B7_Tests-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Overview](#-overview) ·
[Verticals](#-supported-business-verticals) ·
[Architecture](#%EF%B8%8F-architecture--single-database-authority) ·
[Modules & Settings](#-18-modules--24-settings-tabs) ·
[ERP Engines](#%EF%B8%8F-erp-accounting--inventory-engines) ·
[Security & API](#-security-rbac--api-reference) ·
[Setup & Self-Hosted MySQL](#-quick-start-setup--self-hosted-mysql) ·
[Tests & Structure](#-test-coverage--repository-structure)

</div>

---

## 🎯 Overview

Generic POS apps break down when your business needs to cut **fractional meters** off fabric bolts, post an **always-balanced double-entry General Ledger** underneath every register event, maintain **branch-specific Weighted Average (AVCO)** inventory costs, resolve **Color × Size multi-variant barcodes**, govern **42+ product fields by role**, and guarantee **strict single-backend ACID authority** across either **Cloud Firestore (Admin SDK)** or **MySQL 8.x (InnoDB)**.

| Capability Area | Specification |
| :--- | :--- |
| **Workspace & UI** | **18 Operational Modules** · **24 RBAC-Gated Settings Tabs** · Public Storefront (`/`), Staff Login (`/login`), POS & Admin Workspace |
| **Double-Entry Accounting** | **23 Locked System GL Accounts** · Automated Double-Entry Journals (`\|DR - CR\| <= 0.01`) · Trial Balance, Income Statement, Balance Sheet (`A = L + E`) & Fiscal Period Close |
| **Stock & Warehousing** | **Append-Only Stock Ledger (`STK-YYYYMMDD-NNNNN`)** · Strict Branch AVCO Costing · **5-Level Warehouse Hierarchy** (`Company → Branch → Warehouse → Location → Zone/Bin`) |
| **Trust & Credential Isolation** | **11-Role RBAC** · `scrypt` Hash Vault (`staffCredentialsPrivate` / `staff_credentials_private`) · Live `sessionVersion` Revocation · Single-Use Persistent Manager Overrides |
| **Database Authority & Isolation** | **Mutual-Exclusivity Backend Lock** (`erp-authority.json` + `/api/system/*`) · **50 Allowlisted MySQL Tables** · **24 Atomic-Only Blocked Tables** · **48 Client-Locked Firestore Rules Matchers** |
| **Automated Verification** | **40 Vitest Suites** · **271 Core Unit/Integration Tests** + **7 Optional Live MySQL 8.x InnoDB Tests** · **12-Invariant Self-Audit Engine** |

---

## 🏪 Supported Business Verticals

| Vertical | Purpose-Built Workflows |
| :--- | :--- |
| **🧵 Fabric, Textile & Handloom Showrooms** | Fractional meter/yard billing, GSM/width/weave/dye-lot metadata, `<1.5m` offcut **Remnant** conversion, bolt AVCO valuation, and mill/weaver accounts. |
| **👗 Fashion Boutiques & Tailoring Studios** | Multi-variety & **Color × Size variants** under one barcode with per-variant `priceOptions`, customer measurement cards, fabric WIP consumption (`GL 1220`), Master Tailor stages, and WhatsApp ready alerts. |
| **🏭 Wholesale Distributors & Multi-Branch Chains** | MOQ wholesale orders, **RFQ → Quotation → PO → Partial/Full GRN → 3-Way-Match Bill → Payment Allocation**, inter-branch **Stock Transfer Notes (`STN`)** via `GL 1210`, and Khata reconciliation. |
| **🛒 General Retail, Cosmetics & Footwear** | Piece/pack/weight toggles, Code-128 thermal/ZPL/TSPL labels with permission-gated 10-letter cost ciphers, **`MFD`/`EXP` expiry alerts**, quantity promo pricing, and rapid POS checkouts. |
| **🪡 Custom Made-to-Order & Alteration Shops** | Workshop stage tracking (`Booked → Cutting → Stitching → Trial → Ready → Delivered`), deposit tracking, job-card printing, and status alerts. |

---

## 🏗️ Architecture & Single-Database Authority

RAZT enforces two non-negotiable server boundaries:
1. **Browser Zero-Trust**: Browser clients cannot directly write financial journals, stock balances, invoices, credit ledgers, or audit logs to either Firestore or MySQL.
2. **Strict Single-Database Authority**: Only **one** backend (`firestore` or `mysql`) may be authoritative at a time (`backendAuthorityStore.ts`). Dual-writing or uncoordinated switching is rejected (`409 AUTHORITATIVE_BACKEND_MISMATCH` / `AUTHORITATIVE_BACKEND_CONFLICT`).

```mermaid
flowchart TB
    subgraph Client["Browser Client · React 19 + Vite 6 + Tailwind v4"]
        direction TB
        Router["Storefront (/) · Staff Login (/login) · Setup Wizard Modal · ERP Workspace"]
        UI["18 Lazy-Loaded Modules + ModuleErrorBoundary + AppContext"]
        Exec["Transaction Executor (erpTransactionExecutor.ts)<br/>Fail-Closed Production Guard · Idempotency Keys · Offline Queue Routing"]
        IDB[("IndexedDB Vault (TextilePOS_Enterprise_DB)<br/>heldBills · images · offline_queue · deletion_tombstones")]
    end

    subgraph Server["Express API Server · server.ts (Port 3000)"]
        direction TB
        Prov["Provisioning & Authority (/api/system/*)<br/>Capabilities · Firebase JSON Save · Backend Lock · AES-256-GCM MySQL Store"]
        MW["OWASP Security Headers · CSRF Origin Guard · Redis/Memory Rate Limiter · SSRF/DNS Pinning"]
        Auth["Server Auth (erpAuth.ts · firestoreAuth.ts)<br/>Scrypt Hashes · Signed HttpOnly Cookies · Live sessionVersion Check"]
        ErpAPI["Transactional ERP Routes (/api/erp/*)<br/>12 Domain Invariants · Strict Costing · Idempotency Locks"]
        QueryAndBridge["Scoped Queries (/api/erp/query/*) & Catalog Bridge (/api/db/mysql/*)<br/>Broad Reads Disabled · 24 Atomic-Only Tables Locked"]
    end

    subgraph Storage["Authoritative Engine (Mutually Exclusive)"]
        direction LR
        FSAdmin["Firebase Admin SDK Engine<br/>(firestoreErpEngine.ts)<br/>runTransaction() Atomic Writes"]
        FS[("Cloud Firestore<br/>Client-Locked Ledger Rules<br/>Server-Minted /terminalSessions")]
        MySQL[("MySQL 8.x / Cloud SQL (InnoDB)<br/>SELECT ... FOR UPDATE<br/>BEGIN / COMMIT / ROLLBACK")]
    end

    Router --> UI --> Exec
    Exec <-->|"Offline Envelopes · Held Carts"| IDB
    Router -->|"Setup Wizard / Capabilities"| Prov
    Exec -->|"Signed Cookie + Idempotency Key (POST /api/erp/*)"| MW
    MW --> Auth --> ErpAPI
    MW --> QueryAndBridge
    ErpAPI -->|"Firestore Active"| FSAdmin --> FS
    ErpAPI -->|"MySQL Active (Env or Encrypted Store)"| MySQL
    QueryAndBridge --> MySQL
    UI -->|"Authenticated Sync & Catalog Reads"| FS
```

### Core Architectural Guarantees

1. **Firestore Client-Write Lock (`firestore.rules`)**: Client SDKs have **zero write permission** (`allow create, update, delete: if false`) on staff credentials, terminal sessions, and all authoritative ERP/ledger collections (`sales`, `returns`, `returnVouchers`, `customerCreditAccounts`, `customerCreditTxs`, `cashTransactions`, `cheques`, `inwardPurchaseOrders`, `goodsReceivedNotes`, `stockTransferNotes`, `stockTransfers`, `interBranchSettlements`, `supplierTransactions`, `supplierInvoices`, `paymentAllocations`, `chartOfAccounts`, `fiscalPeriods`, `journalEntries`, `journalLines`, `stockBalances`, `stockMovements`, `inventoryCostSnapshots`, `auditEvents`, `syncIdempotencyKeys`).
2. **MySQL Generic Mutation Lock (`ATOMIC_ERP_ONLY_TABLES`)**: Generic `/api/db/mysql/mutate` blocks **24 authoritative ERP tables** and **7 append-only ledger tables**, forcing every financial/stock change through `/api/erp/*` with InnoDB row locks (`FOR UPDATE`).
3. **Self-Hosted Encrypted MySQL Credential Lifecycle (`mysqlCredentialStore.ts`)**: When `ERP_SELF_HOSTED_DB_CONFIG=true`, the setup wizard validates MySQL connectivity first, then stores connection credentials in a dedicated `0o600` AES-256-GCM envelope (`data/erp-mysql-credentials.enc.json`) encrypted with a **separate** key (`ERP_CREDENTIAL_ENCRYPTION_KEY` or `ERP_CREDENTIAL_KEY_FILE`). Passwords are never saved to `erp-authority.json`, `localStorage`, IndexedDB, Firestore, normal ERP tables, or `/api/system/capabilities`.
4. **Fail-Closed Authority State (`resolveSystemDatabaseState`)**: If persisted authority claims `mysql` while neither `MYSQL_*` environment variables nor readable encrypted server credentials exist, the server enters setup mode (`setupRequired: true`) instead of accepting orphaned requests.

---

## 🧭 18 Modules & 24 Settings Tabs

All workspace modules and **24 Settings tabs** enforce **11-Role RBAC** and **Feature Module Hiding**:

<details>
<summary><strong>Explore All 18 Operational Modules Across 4 Functional Groups</strong></summary>

### 1. Counter, Sales & Workshop
- **📊 Dashboard**: Role-scoped KPIs, **MFD/EXP Expiry Alerts**, **Float Discrepancy** & **Pricing/Security Alerts**, click-to-origin navigation, and storefront visitor funnel summary.
- **🛒 POS Terminal**: Single-barcode multi-variety & Color/Size variant picker with per-variant `priceOptions`, live available stock (`On Hand - Reserved - In Transit`), promo quantity rules, IndexedDB Held Bills, split tenders (`Cash`, `Card`, `UPI`, `Cheque`, `Credit`, `RV` Vouchers), 3-tab Returns modal, thermal/A4/A5/WhatsApp invoices, and ESC/POS cash drawer diagnostics.
- **🧾 Day Closing**: Blind cash denomination handover, shift locking, automated float variance alerts, and Super Admin Z-report reopen.
- **📐 Tailoring**: Measurement cards, fabric SKU linking with live branch AVCO preview, ledger-backed fabric consumption (`GL 1220` WIP), Master Tailor stages, job cards, and WhatsApp ready alerts.

### 2. Inventory, Logistics & Procurement
- **📦 Inventory**: **6-Group + All-Fields Modals** across **42+ CSV columns**, dynamic **"Columns (X/N)"** drawer, ledger-backed `adjustStockWithLedger`, `Avail / Rsv / Tr` badges, low-stock reorder queues, catalog fraud scans, and **Product Audit Dossier** with full SKU ledger replay.
- **🏷️ Barcodes**: 7 label presets (`50×25`, `60×40`, `100×60`, `A4 24-up`, custom mm), Code-128 printing, raw **ZPL / TSPL** hardware transmission with device error diagnostics, and permission-gated 10-letter Secret Cost Cipher.
- **✂️ Remnants**: Converts bolt offcuts into clearance SKUs (`REM-` tags) with explicit `remnant` movements.
- **🚚 Transfers (STN)**: Full **Stock Transfer Note** workflow (`Packed → Loaded → In Transit → Handing Over → Received`) via `GL 1210`, shortage reconciliation, and Gate Passes.
- **🤝 Vendors & Mills**: Suppliers, mills & customer-vendors; bills, vouchers, debit notes/RTV, payment reminders, date-range ledgers, and mandatory **Backup-Before-Delete (`CSV` + `JSON`)**.
- **📥 Purchase Orders**: **RFQ → Supplier Quotation → PO** with unreceived meter tracking, pre-populated **GRN** receiving, **Supplier Bills & 3-Way Match** (`matched` vs `variance_hold` + Manager PIN override), and **Payment Allocations**.
- **🏭 Wholesale B2B**: Bulk B2B orders with MOQ validation, negotiated pricing, LR/transporter dispatch tracking, tax invoices, and waybills.

### 3. Finance, Accounting & Analytics
- **💼 Accounting**: **23-account COA**, Journal Entries, Trial Balance, GL Income Statement & Balance Sheet (`A = L + E`), Fiscal Period Close → Retained Earnings (`3100`), AR (`1100`) & AP (`2010`) control reconciliation, Cash Drawer Flow, Bank/OD Accounts, Petty Cash Vouchers, **Cheques Vault** (`We Have` / `We Gave` / **3rd-Party Supplier Endorsement**), and Hand Exchanges.
- **💳 Credit Ledger**: Customer Khata accounts reconciled directly to `GL 1100`, branch limits, aging, split repayments, and WhatsApp reminders.
- **📈 Reports**: 6 printable/CSV tabs including **Authoritative Line-Item Tax Schedule** (CGST/SGST slab accuracy), `Party Balances`, `Inventory Valuation`, `Dead Stock`, `Sales by Vendor`, and `Sales by Staff`.
- **🔬 Analyse (BI)**: **10 BI Views**: `P&L & Margin`, `Peak Hours & Days`, `Web Visitors & Funnel`, `Product Performance`, `Inventory Velocity`, **`Alerts & Risk DB`**, `Customer Cohorts`, `Vendor Mix`, `Staff Leaderboard`, and `Operations Pulse`.

### 4. Storefront, Messaging & System Administration
- **🌐 Storefront**: Public catalog showcase (`/`, `/store`), live branch availability, Flash Web Offers, **Express Storefront Order** checkout (`createStorefrontOrder`), live branch chat, and dwell-time analytics.
- **💬 WhatsApp Center**: Outbound invoice, credit overdue, tailoring ready, and supplier reminder logs.
- **⚙️ Settings (24 Tabs)**: Store & Branches, POS & Sales, Receipts & Hardware (WebUSB/WebSerial + drawer diagnostics), Catalogs & Finance, Access Control (11-Role RBAC + 42-Column Field Visibility + Feature Modules), Dummy Admin Sandbox, Offline Storage, live Firestore/MySQL **Database & Migration** + SQL dump, and Backup & Wipe.

</details>

---

## ⚙️ ERP, Accounting & Inventory Engines

All core business invariants reside in pure TypeScript engines under `src/erp/` shared across client services and trusted server routes:

- **Double-Entry Accounting (`src/erp/accountingEngine.ts`)**: Seeds **23 locked system accounts** across Assets (`1010`–`1300`), Liabilities (`2010`–`2200`), Equity (`3100`), Revenue (`4010`–`4110`), and Expenses (`5010`–`6010`). Enforces balanced postings (`|DR - CR| <= 0.01`), closed fiscal period locks, and idempotency keys on every entry.
- **Stock Ledger & Strict AVCO (`src/erp/stockLedgerEngine.ts`)**: Records immutable `StockMovement` (`STK-YYYYMMDD-NNNNN`) rows with running `balanceAfter` and `unitCostAtEvent`. Recalculates branch `avgUnitCost` on inbound receipts/returns and locks `InventoryCostSnapshot` (`costAtSale`) on outbound sales. `fallbackCostPrice` is restricted solely to `migration`, `opening_stock`, and initial stock seeding.
- **Purchasing, Tax, Warehouses & Offline Sync (`src/erp/*`)**: Covers 3-Way Match (`PO ↔ GRN ↔ Supplier Invoice`), shared deterministic CGST/SGST line-item tax math (`taxEngine.ts`), 5-level bin tracking (`warehouseEngine.ts`), and `idempotencyKey` offline retry queues (`offlineSyncEngine.ts`).
- **12-Invariant Self-Audit (`src/erp/integrityChecker.ts` via `POST /api/erp/integrity-check`)**: Continuously verifies `GL_DOUBLE_ENTRY_BALANCE`, `BALANCE_SHEET_EQUATION`, `GL_LINES_REFERENTIAL_INTEGRITY`, `SKU_MOVEMENT_RECONCILIATION`, `STOCK_BALANCE_MATH_CONSISTENCY`, `NEGATIVE_STOCK_POLICY`, `INVENTORY_GL_1200_PARITY`, `IN_TRANSIT_TRANSFER_PARITY`, `AR_SUBLEDGER_1100_PARITY`, `AP_SUBLEDGER_2010_PARITY`, `GRNI_AND_THREE_WAY_MATCH`, and `IDEMPOTENCY_AND_DUPLICATE_GUARDS`.

---

## 🛡️ Security, RBAC & API Reference

### 11-Role RBAC Hierarchy
- **Executive**: `super_admin` *(multi-branch control, RBAC & 42-column field governance, fiscal period close, operational DB wipes, Z-report reopen)*
- **Managerial**: `branch_admin`, `store_manager` *(branch operations, persistent single-use override approvals for discounts, voids, and 3-way-match variances)*
- **Specialists**: `accountant`, `inventory_manager`, `wholesale_manager`
- **Operations & Oversight**: `cashier`, `cutting_master`, `tailor_master`, `staff`, `auditor`

### Security & Transport Controls
- **Isolated Credential Vault**: `scrypt` password/PIN hashes and random per-user salts live exclusively in `staffCredentialsPrivate` / `staff_credentials_private`.
- **Live DB `sessionVersion` Revocation**: Every authoritative MySQL and Firestore operation re-checks the live user row and rejects deactivated users, role downgrades, branch changes, or stale `sessionVersion` tokens (`401 SESSION_REVOKED`).
- **Strict TLS & SSRF/DNS Pinning**: Production MySQL enforces `rejectUnauthorized: true` (`MYSQL_SSL_CA`), resolves & blocks private/loopback/IMDS/multicast IPs against DNS rebinding, and connects directly to the pinned IP with TLS SNI verification. Only explicit server-env `MYSQL_HOST` with `MYSQL_ALLOW_PRIVATE_SERVER_HOST=true` permits private VPC endpoints.
- **Scoped Queries & Versioned Migrations**: Sensitive broad-table reads return `BROAD_TABLE_READ_DISABLED`; reports/views read through role- & branch-scoped `/api/erp/query/*` endpoints. Arbitrary SQL execution is blocked in favor of server-controlled versioned `schema_migrations`.
- **Sealed One-Time Bootstrap & Multi-Instance Rate Limiting**: Bootstrap endpoints require both `ERP_BOOTSTRAP_ENABLED=true` + matching `ERP_BOOTSTRAP_SECRET` and an uninitialized DB, then permanently seal `erp_bootstrap_state` / `systemSecurity/bootstrapState`. Optional `REDIS_URL` + `TRUST_PROXY` coordinate rate limiting across replicas.

<details>
<summary><strong>Server API Reference (<code>/api/system/*</code>, <code>/api/auth/*</code>, <code>/api/erp/*</code>, <code>/api/db/*</code>)</strong></summary>

| Group | Endpoint | Method | Purpose |
| :--- | :--- | :--- | :--- |
| **System** | `/api/system/capabilities` | `GET` | Non-sensitive backend readiness, authority state, self-hosted & encryption flags |
| **System** | `/api/system/firebase-web-config` · `/api/system/configure-firebase` | `GET`/`POST` | Serve active Firebase Web SDK JSON or validate & save `firebase-applet-config.json` |
| **System** | `/api/system/activate-backend` | `POST` | Validate Firebase/MySQL, encrypt self-hosted creds if enabled, and lock single authority |
| **Auth** | `/api/auth/login` · `/api/auth/terminal-session` | `POST` | Verify `scrypt` credentials, bind Firebase `/terminalSessions/{uid}`, mint `HttpOnly` token |
| **Auth** | `/api/auth/verify-override` · `/api/auth/staff-upsert` | `POST` | Mint 2-min single-use override token; Super Admin/bootstrap `scrypt` user upsert |
| **Auth** | `/api/auth/session` · `/api/auth/logout` | `GET`/`POST` | Validate live DB session (`sessionVersion`) or clear session cookie |
| **ERP Query** | `/api/erp/query/{sales,ledger,cash-treasury,customers,suppliers,audit-events,stock,staff}` | `POST` | Role-checked, branch-scoped, field-projected, date-bounded paginated queries |
| **ERP Tx** | `/api/erp/sales/{post,void}` · `/api/erp/returns/post` · `/api/erp/credit/payment` | `POST` | Atomic POS checkout, void, return/exchange, and Khata AR repayment |
| **ERP Stock** | `/api/erp/inventory/adjust` · `/api/erp/transfers/{dispatch,receive}` · `/api/erp/tailoring/consume` | `POST` | Atomic stock adjustments, STN in-transit logistics, and tailoring WIP consumption |
| **ERP Procure** | `/api/erp/purchasing/{grn,invoice,payment}` | `POST` | Atomic GRN AVCO receipts, 3-Way-Match supplier bills, and payment allocations |
| **ERP Finance** | `/api/erp/cash/expense` · `/api/erp/cheques/status` · `/api/erp/accounting/{journal,close-period}` | `POST` | Atomic petty cash expenses, cheque clearing/bouncing, GL journals & period close |
| **ERP Audit** | `/api/erp/audit/event` · `/api/erp/operational/commit` · `/api/erp/integrity-check` | `POST` | Append-only audit events, batched offline sync commits, and 12-invariant check |
| **DB Admin** | `/api/db/firestore/{push-migration,wipe-operational}` | `POST` | Super Admin Firestore Admin migration push & operational wipe |
| **DB Admin** | `/api/db/mysql/{test,migrate-now,wipe-operational,mutate,fetch-table,:table}` | `POST`/`GET` | SSRF-pinned MySQL probe, versioned schema migrations, wipe, and allowlisted catalog bridge |

</details>

---

## 🚀 Quick Start, Setup & Self-Hosted MySQL

### Prerequisites
- **Node.js `20+` LTS** and **npm `9+`**
- Either:
  - A **Firebase project** with **Cloud Firestore (`(default)`)** + **Anonymous Authentication** (recommended initial deployment—zero MySQL secrets required at boot), **or**
  - A **MySQL 8.x / Cloud SQL (InnoDB)** instance

### 1. Install & Configure Environment
```bash
npm install
cp .env.example .env
```

Key environment variables (see `.env.example` for complete documentation):

| Variable | Purpose | Production Requirement |
| :--- | :--- | :--- |
| `PORT` / `APP_URL` | Express + Vite server port & canonical URL | `3000` / deployed HTTPS URL |
| `SESSION_SECRET` | HMAC-SHA256 session & override signing key | **Required** (`>= 32` high-entropy chars) |
| `ERP_BOOTSTRAP_ENABLED` / `ERP_BOOTSTRAP_SECRET` | One-time initial `usr_superadmin` setup gate | Keep `false` after initial bootstrap seals |
| `ERP_AUTHORITATIVE_BACKEND` | Optional hard backend lock (`firestore` or `mysql`) | Rejects opposite backend (`409`) |
| `MYSQL_HOST` / `PORT` / `USER` / `PASSWORD` / `DATABASE` | Server-owned MySQL 8.x connection | Required together when using server-env MySQL |
| `MYSQL_SSL` / `MYSQL_SSL_CA` / `MYSQL_ALLOW_PRIVATE_SERVER_HOST` | Strict MySQL TLS (`rejectUnauthorized: true`) & VPC allowance | Keep `MYSQL_ALLOW_PRIVATE_SERVER_HOST=false` unless private VPC |
| `ERP_SELF_HOSTED_DB_CONFIG` | Allow `super_admin`/bootstrap UI MySQL provisioning | Defaults to `false` |
| `ERP_CREDENTIAL_ENCRYPTION_KEY` *(or `ERP_CREDENTIAL_KEY_FILE`)* | Separate AES-256-GCM master key for self-hosted MySQL creds | **Required (`>= 32` chars)** when `ERP_SELF_HOSTED_DB_CONFIG=true` without `MYSQL_*` env vars |
| `REDIS_URL` / `RATE_LIMIT_REQUIRE_REDIS` / `TRUST_PROXY` | Multi-replica shared rate limiting & proxy headers | Recommended for horizontal scaling |

### 2. First-Time Setup Paths
- **Path A — Cloud Firestore (In-App Setup Wizard or Manual Config)**:
  Follow [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt) to upload/paste your Firebase Web Config JSON in the Setup Wizard (or populate `firebase-applet-config.json`), publish `firestore.rules`, and bootstrap `usr_superadmin`.
- **Path B — Server-Env MySQL 8.x**:
  Set `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, activate MySQL in the Setup Wizard, and run versioned migrations (`/api/db/mysql/migrate-now`).
- **Path C — Self-Hosted In-App MySQL Provisioning**:
  Set `ERP_SELF_HOSTED_DB_CONFIG=true` and provide a separate encryption key via `ERP_CREDENTIAL_ENCRYPTION_KEY` (or `ERP_CREDENTIAL_KEY_FILE`). Entering valid credentials in the Setup Wizard verifies MySQL connectivity, encrypts credentials into `data/erp-mysql-credentials.enc.json` (`0o600`), clears browser password inputs, and persists `authoritativeBackend: "mysql"` in `data/erp-authority.json`. Subsequent restarts resolve credentials from the encrypted store automatically.

### 3. Run Development, Tests, Lint & Build
```bash
npm run dev                  # Express + Vite full-stack server on http://localhost:3000
npm test                     # 40 Vitest suites (271 tests pass; 7 live-MySQL skipped if unconfigured)
npm run lint                 # TypeScript strict check (tsc --noEmit)
npx eslint firestore.rules   # Static security lint on Firestore rules
npm run build                # Optimized Vite production build -> dist/
npm start                    # Production Express server (tsx server.ts)
```

### 4. Optional Live MySQL 8.x / InnoDB Integration Tests
`src/__tests__/mysqlRealInnoDb.integration.test.ts` validates the 34-table InnoDB DDL schema by default and skips the 7 live DB tests unless a disposable test schema is set:

```bash
export MYSQL_TEST_URL="mysql://root:password@127.0.0.1:3306/razt_erp_test"
npx vitest run src/__tests__/mysqlRealInnoDb.integration.test.ts
```

> ⚠️ **Always target an isolated test database (`razt_erp_test`)**: `resetAndSeedRealMysqlTestDb()` drops and recreates its 34 InnoDB tables before running concurrency & rollback scenarios.

---

## 🧪 Test Coverage & Repository Structure

The repository ships **40 Vitest suites** (**271 passing core tests** + **7 optional live MySQL 8.x InnoDB tests**).

<details>
<summary><strong>All 40 Test Suites in <code>src/__tests__/</code> (Categorized)</strong></summary>

#### Security, Authority Isolation & Provisioning Lifecycle (11 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `selfHostedMysqlCredentialLifecycle.test.ts` | Separate encryption key enforcement, failed-connect non-persistence, full multi-instance server restart without `MYSQL_*` env vars, password non-exposure checks, and fail-closed wrong-key state |
| `runtimeConfigAndIsolation.test.ts` | Production fail-closed guards, Firebase/MySQL backend exclusivity, capability retry/resilience, `/api/system/*` provisioning & cutover rules |
| `securityHardeningV9.test.ts` | Live MySQL `staff_users` revocation, `sessionVersion` invalidation, broad table read blocking, `/api/erp/query/*` scoping, SSRF/DNS IP pinning, strict TLS, sealed bootstrap, versioned migrations & Redis/XFF limits |
| `erpTrustBoundary.test.ts` | Client mutation locks, `staffCredentialsPrivate` isolation, server-only GL/stock enforcement |
| `erpHardening.test.ts` | `scrypt` hashing, HMAC cookie validation, override expiry/scope binding, production checks |
| `v6FinalHardening.test.ts` | Persistent DB override tokens, strict costing bans, production guardrails |
| `firestoreAuth.test.ts` | Firestore Admin credential verification & server-minted `terminalSessions` |
| `firestoreRulesHardening.test.ts` | Static rule assertions across locked ERP collections & append-only ledgers |
| `mysqlSecurityPolicy.test.ts` | 50-table allowlist, 24 `ATOMIC_ERP_ONLY_TABLES`, 7 immutable ledgers, SQL injection & SSRF filters |
| `securityCashflowMultiPriceFields.test.ts` | Credential scrubbing, `return_vouchers` / `system_alerts` MySQL parity, 42-col visibility, variant `priceOptions` |
| `wipeOperationalData.test.ts` | Super Admin MySQL verification, operational wipe table allowlists, config preservation |

#### Concurrency, Failure Injection & Dual-Engine Parity (7 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `saleFailureInjectionMatrix.test.ts` | **12-stage failure injection matrix**: pre-commit rollback atomicity + Stage 12 post-commit idempotent replay |
| `mysqlRealInnoDb.integration.test.ts` | 34-table InnoDB DDL + 7 optional live concurrency, credit limit, cheque duplicate, rollback & timeout retry tests |
| `erpRealDbConcurrency.test.ts` | `AcidSqlCluster` locking: last-unit sale race, concurrent AR cap, transfer race, duplicate cheque |
| `erpConcurrencyAndFailure.test.ts` | Concurrent checkout guards, mid-flight rollback & timeout recovery |
| `erpFull11OpParity.test.ts` | MySQL ↔ Firestore Admin transaction parity across all 11 core ERP commands |
| `erpParityAndReconciliation.test.ts` | Cross-engine GL, stock ledger, AR/AP subledger, and 12-invariant parity |
| `firestoreErpServer.test.ts` | `firestoreErpEngine.ts` Admin SDK `runTransaction()` & `AcidFirestoreCluster` tests |

#### Core ERP Domains & Business Integrity (6 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `finalBusinessIntegrity.test.ts` | **55+ mixed transactions** verified against all 12 invariants + exact GL reconciliation |
| `erpArchitecture.test.ts` | Double-entry GL, period close, AVCO costing, 3-Way Match, tax, 5-level warehouses, offline sync, redacted SQL export |
| `profitCalculation.test.ts` | Gross/Net Sales, deduplicated discounts, COGS reversals, void exclusion & expenses |
| `rbacAndInvoicing.test.ts` | 11-role RBAC matrices & `branchcodeyymmddxxx` invoice sequence rules |
| `chequeAccounting.test.ts` | Customer/vendor cheques, bounce reversals, bank clearance GL sync & 3rd-party endorsements |
| `accountingLoyaltyAndVendor.test.ts` | Loyalty accrual, zero-default drawer math, owner equity & backup-before-delete vendors |

#### POS, Inventory, Catalog, Storefront & Resilience (16 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `posCashBranchReturnsLedger.test.ts` | Shift math, POS rate locks, branch parsing & vendor ledgers |
| `manualReturnAuditRbacSync.test.ts` | No-bill return limits, fraud scans, below-cost alerts, auto-sync & 24-tab Settings RBAC |
| `returnsLockPaperWebOffers.test.ts` | Anti-double-return lock, 5-section Document Paper layout & branch Web Offers |
| `variantsVouchersAlerts.test.ts` | Multi-variant rollups, CSV column presets & `<BRANCH>RV<YY><MM><DD><XXX>` vouchers |
| `productInventoryUtils.test.ts` | Branch stock normalization, negative-stock guards & CSV recovery merges |
| `productExpiryAlerts.test.ts` | `MFD`/`EXP` date validation, thresholds & expiry alert generation |
| `csvBulkImport.test.ts` | 42+ column CSV imports, `MFD`/`EXP` parsing & self-healing SKUs |
| `ledgerStagingLoyaltyReceipt.test.ts` | Running ledger balances, Dummy Admin staging, loyalty receipts & return math |
| `systemAlertsDb.test.ts` | `/systemAlerts` schema sanitization & alert resolution persistence |
| `deletionTombstones.test.ts` | Permanent tombstones, cloud-delete retries & IDB hydration filtering |
| `websiteAnalytics.test.ts` | Storefront dwell time, device breakdown, funnels & staff preview exclusion |
| `reportingAnalytics.test.ts` | Party balances, dead stock & vendor/staff sales analytics |
| `auditRegressionFixes.test.ts` | Floating-point stability, void isolation & cross-branch guards |
| `productAuditNavigation.test.ts` | Click-to-origin alert links & SKU audit dossier metrics |
| `systemBrand.test.ts` | Dynamic organization + **RAZT** branding resolution |
| `lazyWithRetry.test.ts` | Dynamic import chunk-retry resilience |

</details>

### Repository Structure

```text
├── server.ts                                 # Express entry point (OWASP headers, CSRF, auth, ERP & DB routes)
├── firestore.rules                           # Zero-trust Firestore rules (client-locked ledgers & credentials)
├── firebase-blueprint.json                   # Firestore entity & ERP schema blueprint
├── firebase-applet-config.json               # Active Firebase Web SDK configuration
├── firebase-applet-config.example.json       # Template Firebase Web SDK configuration
├── .env.example                              # Environment & self-hosted encryption configuration template
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # Step-by-step first-time Firestore & Super Admin setup guide
├── FUTURE_PLANS.txt                          # Phase 2–4 engineering roadmap
└── src/
    ├── App.tsx                               # Storefront / Login / Setup Wizard / ERP router
    ├── types.ts & src/types/erp.ts           # POS & ERP domain contracts
    ├── erp/                                  # 12 pure ERP engines (accounting, stockLedger, purchasing, tax, warehouse, integrityChecker, etc.)
    ├── server/                               # 12 trusted backend modules (erpAuth, erpRoutes, firebaseAdmin, firestoreAuth, firestoreErpEngine, backendAuthorityStore, mysqlCredentialStore, mysqlMigrations, mysqlSecurityTransport, rateLimiter, runtimeConfig, systemProvisioningRoutes)
    ├── services/                             # 12 client domain orchestrators & fail-closed erpTransactionExecutor.ts
    ├── lib/                                  # databaseRouter, erpPersistence, firebase, firestoreErpTransactions, mysqlAdapter
    ├── context/AppContext.tsx                # Global ERP state, offline queue & multi-branch sync
    ├── data/                                 # Currencies, initial schemas, 18-module & 24-settings RBAC defaults
    ├── test-utils/                           # AcidSqlCluster, AcidFirestoreCluster & 34-table MySQL InnoDB helper
    ├── __tests__/                            # 40 Vitest test suites (271 core + 7 optional live MySQL tests)
    ├── utils/                                # Hardware bridge (WebUSB/WebSerial/ZPL/TSPL), mysqlSecurityPolicy, 42-col fields, cheques, tombstones, IDB
    └── components/                           # 18 module UI directories + LoginScreen + 24-tab Settings + DatabaseSetupWizardModal
```

---

## 🗺️ Roadmap

Tracked in [`FUTURE_PLANS.txt`](./FUTURE_PLANS.txt):
- **Dye-Lot / Shade Batch Tracking**: Cross-lot cut warnings at POS and Mill Defect Debit Notes linked to POs.
- **Mobile Blind Cycle Count**: Barcode-driven aisle stocktakes with variance approval before `stock_adjustment` posting.
- **Multi-Counter Parked Cart Sync**: Cross-terminal held-cart sharing within a branch.
- **WhatsApp Business Cloud API & GSTR-1 / Tally Exports**: Server-side PDF invoice delivery, overdue alerts, and statutory tax export bundles.
