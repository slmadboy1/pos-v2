<div align="center">

# RAZT — Enterprise Multi-Branch ERP, POS & Accounting Suite

**Server-Authoritative Double-Entry GL · Immutable Stock Ledger & Branch AVCO Costing · RFQ-to-3-Way-Match Purchasing · Zero-Trust Firestore Admin & MySQL InnoDB ACID Parity · Measured & Multi-Variant POS**

*Engineered for fabric & textile showrooms, fashion boutiques, tailoring studios, wholesale distributors, and multi-branch retail chains.*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Firestore Admin + Rules" src="https://img.shields.io/badge/Firestore-Server_Authoritative_Admin-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="MySQL 8.x InnoDB" src="https://img.shields.io/badge/MySQL_8.x-InnoDB_ACID_Engine-10B981?style=for-the-badge&logo=mysql&logoColor=white" />
  <img alt="Vitest 38 Suites" src="https://img.shields.io/badge/Vitest-38_Suites_%C2%B7_258%2B7_Tests-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Executive Overview](#-executive-overview) ·
[Business Verticals](#-supported-business-verticals) ·
[Architecture](#%EF%B8%8F-system-architecture--trust-boundaries) ·
[Module Guide](#-18-module-navigation--24-tab-settings) ·
[ERP & Ledger Engines](#%EF%B8%8F-erp-accounting--inventory-engines) ·
[Security & API](#-security-rbac--api-reference) ·
[Quick Start & MySQL Tests](#-quick-start-setup--real-mysql-testing) ·
[Verification & Structure](#-test-coverage--repository-structure)

</div>

---

## 🎯 Executive Overview

Generic POS tools fail when operations require cutting **fractional meters** off fabric bolts, reconciling an **always-balanced double-entry General Ledger** underneath every register swipe, locking **per-branch Weighted Average (AVCO)** costs, resolving **Color × Size multi-variant barcodes**, governing **42+ catalog fields by staff role**, or guaranteeing **ACID transactional parity** across both **Cloud Firestore (Admin SDK)** and **MySQL 8.x (InnoDB)**.

| Metric | Production Specification |
| :--- | :--- |
| **Frontend Workspace** | **18 Operational Modules** · **24 Settings Tabs** · Public Storefront (`/`), Staff POS & ERP Terminal |
| **Accounting Engine** | **23 Locked System GL Accounts** · Automated Double-Entry Journals (`\|DR - CR\| <= 0.01`) · P&L, Trial Balance & Balance Sheet (`A = L + E`) |
| **Inventory & Warehouse** | **Append-Only Stock Ledger (`STK-YYYYMMDD-NNNNN`)** · Branch AVCO Costing · **5-Level Warehouse Hierarchy** (`Company → Branch → Warehouse → Location → Zone/Bin`) |
| **Trust & Access Control** | **11-Role RBAC** · Scrypt Credential Isolation · Server-Minted Sessions · **Single-Use Fail-Closed Manager Overrides** |
| **Data & ACID Parity** | **Dual Server-Authoritative Engines** (`src/server/erpRoutes.ts` ↔ `firestoreErpEngine.ts`) · **50 MySQL Allowlisted Tables** · **24 Blocked Authoritative Tables** |
| **Automated Verification** | **38 Vitest Suites** · **258 Unit/Integration Tests** + **7 Optional Live MySQL 8.x/InnoDB Integration Tests** · **12-Invariant Self-Audit** |

### Core Capabilities at a Glance

| Pillar | What RAZT Delivers |
| :--- | :--- |
| **Double-Entry GL & Period Control** | Automated postings for sales, voids, returns, customer Khata payments, GRNs, supplier invoices, vendor payments, cheque clearing, stock adjustments, STN transfers, tailoring WIP, cash expenses, opening balances, and **Period Close → Retained Earnings (`3100`)**. |
| **Immutable Stock Ledger & Branch AVCO** | Every movement updates branch `avgUnitCost` cleanly on receipts/returns, locks historical `costAtSale` on outbound issues, rejects silent fallback costing on normal transactions, and tracks `On Hand`, `Reserved`, `In Transit`, and `Available` stock. |
| **AR / AP Control Reconciliation** | `CustomerCreditAccount` reconciles directly against GL **`1100` (Accounts Receivable)** and supplier payables reconcile against GL **`2010` (Accounts Payable)**, while un-invoiced GRNs track against GL **`2020` (GRNI)**. |
| **RFQ-to-3-Way-Match Purchasing** | Unified **RFQ → Supplier Quotation → Purchase Order → Partial/Full GRN → Supplier Bill (PO/GRN/Bill 3-Way Match)** with variance override gates and **Payment Allocations** across open bills. |
| **Zero-Trust Server Auth & Overrides** | Credentials live strictly in `staffCredentialsPrivate` / `staff_credentials_private` (zero client access). Logins verify `scrypt` hashes, mint `HttpOnly` signed cookies + server `terminalSessions`, and issue 2-minute persistent single-use manager PIN overrides. |
| **Authoritative Line-Item Tax Engine** | Single deterministic `taxEngine.ts` shared across POS checkout, returns, purchasing, and CGST/SGST tax schedules—zero hardcoded percentage approximations. |
| **Tailoring Fabric Consumption & WIP** | Issuing store cloth to tailoring orders consumes exact meters via the stock ledger at live AVCO cost and posts `DR Tailoring WIP (1220) / CR Inventory (1200)`. |
| **Idempotent Offline Queue & Hardware** | IndexedDB vault (`TextilePOS_Enterprise_DB`) persists held carts, tombstones, and queued transactions with `idempotencyKey` deduplication. Supports WebUSB/WebSerial ESC/POS printers, ZPL/TSPL labels, and cash drawer kick diagnostics. |

---

## 🏪 Supported Business Verticals

| Vertical | Specialized Workflows |
| :--- | :--- |
| **🧵 Fabric, Textile & Handloom Showrooms** | Fractional meter/yard billing, GSM/width/weave/dye-lot tracking, `<1.5m` bolt offcut **Remnant** conversion, AVCO bolt valuation, and mill/weaver job accounts. |
| **👗 Fashion Boutiques & Tailoring Studios** | Single-barcode **Color × Size variants** with per-variant multi-price options, customer measurement cards, store-fabric WIP consumption, Master Tailor stages, and WhatsApp ready alerts. |
| **🏭 Wholesale Distributors & Multi-Branch Chains** | B2B MOQ pricing tiers, RFQ-to-GRN purchasing with 3-Way Matching, inter-branch **Stock Transfer Notes (`STN`)** with In-Transit GL tracking (`1210`), and Khata/vendor ledger reconciliation. |
| **🛒 General Retail, Cosmetics & Footwear** | Piece/pack/weight toggles, Code-128 thermal labels with secret cost ciphers, **`MFD`/`EXP` expiry alerts**, quantity promo pricing rules, and rapid counter POS checkouts. |
| **🪡 Custom Made-to-Order & Alteration Shops** | Stage tracking (`Booked → Cutting → Stitching → Trial → Ready → Delivered`), deposit handling, garment job-card printing, and customer delivery notifications. |

---

## 🏗️ System Architecture & Trust Boundaries

RAZT enforces a **strict server-authoritative ERP boundary**: browser clients cannot manufacture financial journals, inventory movements, balances, credit ledgers, or audit logs directly in either Firestore or MySQL.

```mermaid
flowchart TB
    subgraph Client["Browser Client · React 19 + Vite 6 + Tailwind v4"]
        direction TB
        Router["Public Storefront (/) · Staff Login (/login) · ERP Workspace (/pos, /admin)"]
        UI["18 Lazy-Loaded Modules + ModuleErrorBoundary + Context Orchestration"]
        Exec["Transaction Executor (src/services/erpTransactionExecutor.ts)<br/>Production Fail-Closed Guard · Idempotency Keys · Offline Queue Routing"]
        IDB[("IndexedDB Vault (TextilePOS_Enterprise_DB)<br/>heldBills · images · offline_queue · deletion_tombstones")]
    end

    subgraph Express["Express API Server · server.ts (Port 3000)"]
        direction TB
        MW["OWASP Middleware (CSP · HSTS · Rate Limiter · SSRF Firewall)"]
        Auth["Server Auth & Overrides (src/server/erpAuth.ts + firestoreAuth.ts)<br/>Scrypt Hashes · Signed HttpOnly Cookies · Persistent Single-Use Overrides"]
        Routes["ACID ERP Routes (src/server/erpRoutes.ts · /api/erp/*)<br/>Canonical Contract Validation · Strict Costing · Idempotency Lock"]
        MySQLBridge["MySQL Policy Bridge (mysqlSecurityPolicy.ts)<br/>50 Allowlisted Tables · 24 Atomic-Only Blocked Tables · 7 Immutable Ledgers"]
    end

    subgraph Storage["Authoritative Data Engines"]
        direction LR
        MySQL[("MySQL 8.x / Cloud SQL (InnoDB)<br/>SELECT ... FOR UPDATE Locks<br/>BEGIN / COMMIT / ROLLBACK")]
        FSAdmin["Firebase Admin SDK Engine<br/>(src/server/firestoreErpEngine.ts)<br/>runTransaction() Atomic Writes"]
        FS[("Cloud Firestore (default)<br/>25+ Client-Write-Locked Ledger Collections<br/>Server-Minted /terminalSessions/{uid}")]
    end

    Router --> UI --> Exec
    Exec <-->|"Offline Envelopes · Held Carts"| IDB
    Exec -->|"Signed Cookie + Idempotency Key (POST /api/erp/*)"| MW
    MW --> Auth --> Routes
    Routes -->|"InnoDB ACID Tx"| MySQL
    Routes -->|"Admin SDK Transaction"| FSAdmin --> FS
    UI -->|"Authenticated Read Sync + Safe Catalog Ops"| FS
    UI -->|"Non-Ledger Table Bridge (/api/db/mysql/*)"| MW --> MySQLBridge --> MySQL
```

### Key Architectural Guarantees

1. **Firestore Client-Write Lock (`firestore.rules`)**: Client SDKs have **zero write permission** (`allow create, update, delete: if false`) on authoritative financial and inventory collections (`sales`, `returns`, `returnVouchers`, `customerCreditAccounts`, `customerCreditTxs`, `cashTransactions`, `cheques`, `inwardPurchaseOrders`, `goodsReceivedNotes`, `stockTransferNotes`, `stockTransfers`, `interBranchSettlements`, `supplierTransactions`, `supplierInvoices`, `paymentAllocations`, `chartOfAccounts`, `fiscalPeriods`, `journalEntries`, `journalLines`, `stockBalances`, `stockMovements`, `inventoryCostSnapshots`, `auditEvents`, `syncIdempotencyKeys`). All authoritative mutations flow through Firebase Admin SDK in `src/server/firestoreErpEngine.ts`.
2. **MySQL Generic Mutation Lock (`ATOMIC_ERP_ONLY_TABLES`)**: Generic `/api/db/mysql/mutate` strictly blocks **24 authoritative ERP tables** and **7 append-only ledger tables**, forcing every financial/stock write through transactional `/api/erp/*` endpoints backed by InnoDB row locks (`FOR UPDATE`).
3. **Production Fail-Closed Guard**: In production (`isProductionEnvironment()`), if neither MySQL nor Firestore Admin backend is active, financial and inventory mutations fail closed (`AUTHORITATIVE_BACKEND_REQUIRED`) rather than silently mutating browser-local state. Explicit offline captures must enqueue through `offlineSyncEngine.ts` with idempotency keys.
4. **Anti-Resurrection & Non-Destructive Backfill**: `deletionTombstones.ts` + `pendingCloudDeletes` stop deleted SKUs or suppliers from reappearing across sessions; `migrationBackfillEngine.ts` backfills opening `StockMovement`, AVCO `StockBalance`, COA, open `FiscalPeriod`, and balanced `opening_balance` entries cleanly from legacy data.

---

## 🧭 18-Module Navigation & 24-Tab Settings

All modules and all **24 Settings tabs** enforce **11-Role RBAC** and **Feature Module Hiding**:

### 1. Counter, Sales & Workshop
| Module | Highlights |
| :--- | :--- |
| **📊 Dashboard** | Role-scoped KPI cards, **MFD/EXP Expiry Alerts**, **Float Discrepancy** & **Security/Pricing Alerts**, click-to-origin deep linking, and Storefront visitor metrics. |
| **🛒 POS Terminal** | Single-barcode **multi-variety & Color/Size variant** picker with per-variant `priceOptions`, real-time available stock checks (`On Hand - Reserved - In Transit`), promo quantity rules, IndexedDB Held Bills, split tenders (`Cash`, `Card`, `UPI`, `Cheque`, `Credit`, `RV` Vouchers), 3-tab Returns modal, thermal/A4/A5/WhatsApp bills, and ESC/POS cash drawer kick diagnostics. |
| **🧾 Day Closing** | Blind cash denomination handover, shift locking, automated float discrepancy flagging (`FloatDiscrepancyAlert`), and Super Admin closed Z-report reopening. |
| **📐 Tailoring** | Garment measurement cards, store fabric SKU linking with live branch stock & AVCO preview, actual fabric consumption (`tailoring_consumption` movement + WIP GL `1220`), Master Tailor workflow stages, job cards, and WhatsApp ready alerts. |

### 2. Inventory, Logistics & Procurement
| Module | Highlights |
| :--- | :--- |
| **📦 Inventory** | **6-Group + All-Fields Modals** covering **42+ CSV columns**, dynamic **"Columns (X/N)"** drawer, ledger-backed `adjustStockWithLedger`, `Avail / Rsv / Tr` badges, low-stock reorder queues, catalog fraud scans, and **Product Audit Dossier** with chronological SKU ledger replay. |
| **🏷️ Barcodes** | 7 thermal/sheet label presets (`50×25`, `60×40`, `100×60`, `A4 24-up`, custom mm), Code-128 printing, raw **Send ZPL** / **Send TSPL** transmission with device error diagnostics, and permission-gated 10-letter Secret Cost Cipher. |
| **✂️ Remnants** | Converts bolt offcuts into markdown clearance SKUs (`REM-` tags) with explicit `remnant` ledger movements. |
| **🚚 Transfers (STN)** | Full **Stock Transfer Note** lifecycle (`Packed → Loaded → In Transit → Handing Over → Received`), origin deduction into `GL 1210` (`inventory_in_transit`), destination shortage reconciliation, and Gate Passes. |
| **🤝 Vendors & Mills** | Suppliers, mills & customer-vendors; purchase bills, vouchers, debit notes/RTV, payment reminders, date-range ledgers, and mandatory **Backup-Before-Delete (`CSV` + `JSON`)**. |
| **📥 Purchase Orders** | **RFQ → Supplier Quotation → PO** with live unreceived meter tracking, pre-populated **GRN** receiving, **Supplier Bills & 3-Way Match** (`matched` vs `variance_hold` with Manager PIN override), and **Payment Allocations**. |
| **🏭 Wholesale B2B** | Bulk B2B orders with MOQ enforcement, negotiated pricing, LR/transporter dispatch tracking, tax invoices, and waybills. |

### 3. Finance, Accounting & Analytics
| Module | Highlights |
| :--- | :--- |
| **💼 Accounting** | **General Ledger & COA** (23-account COA, Journal Entries viewer, Trial Balance, GL Income Statement & Balance Sheet `A = L + E`, Fiscal Periods & Closing to Retained Earnings `3100`, AR `1100` & AP `2010` reconciliation), Cash Drawer Flow, Bank/OD Accounts, Petty Cash Vouchers, **Cheques Vault** (`We Have` / `We Gave` / **3rd-Party Supplier Endorsement**), and Hand Exchanges. |
| **💳 Credit Ledger** | Customer Khata accounts reconciled directly to GL `1100`, branch credit limits, overdue aging, multi-mode repayments, and WhatsApp reminders. |
| **📈 Reports** | 6 multi-filter printable/CSV tabs including **Authoritative Line-Item Tax Schedule** (CGST/SGST slab accuracy), `Party Balances`, `Inventory Valuation`, `Dead Stock`, `Sales by Vendor`, and `Sales by Staff`. |
| **🔬 Analyse (BI)** | **10 BI Workspaces**: `P&L & Margin`, `Peak Hours & Days`, `Web Visitors & Funnel`, `Product Performance`, `Inventory Velocity`, **`Alerts & Risk DB`**, `Customer Cohorts`, `Vendor Mix`, `Staff Leaderboard`, and `Operations Pulse`. |

### 4. Storefront, Messaging & System Administration
| Module | Highlights |
| :--- | :--- |
| **🌐 Storefront** | Public catalog showcase (`/`, `/store`), live branch availability checks, Flash Web Offers, direct **Express Storefront Order** checkout (`createStorefrontOrder`), live branch chat, and dwell-time analytics. |
| **💬 WhatsApp Center** | Outbound invoice, credit overdue, tailoring ready, and supplier reminder dispatch logs. |
| **⚙️ Settings (24 Tabs)** | Grouped across **Store & Branches**, **POS & Sales**, **Receipts & Hardware** (WebUSB/WebSerial + cash drawer diagnostics), **Catalogs & Finance**, and **Security & System** (11-Role RBAC, 42-Column Field Visibility, Feature Modules, Dummy Admin Sandbox, Offline Storage, live Firestore/MySQL **Database & Migration** SQL dump + parity controls, Backup & Wipe). |

---

## ⚙️ ERP, Accounting & Inventory Engines

All business invariants live in domain-pure TypeScript modules under `src/erp/` and run identically on client domain services and trusted server routes:

### 1. Double-Entry Accounting (`src/erp/accountingEngine.ts`)
Seeds **23 locked system accounts** covering Assets (`1010 Cash`, `1020 Bank`, `1030 Cheque Clearing`, `1100 AR Control`, `1200 Inventory`, `1210 Inventory In Transit`, `1220 Tailoring WIP`, `1300 Input Tax`), Liabilities (`2010 AP Control`, `2020 GRNI`, `2100 Voucher Liability`, `2200 Output Tax`), Equity (`3100 Retained Earnings`), Revenue (`4010–4110 Sales / Discounts / Returns`), and Expenses (`5010–6010 COGS / Shrinkage / Operating Expenses`). Enforces:
- Balanced debits and credits (`|DR - CR| <= 0.01`) on every journal entry.
- Closed fiscal period blocking (`fiscalPeriods`) and idempotency keys on all posting types.
- GL-derived Trial Balance, Income Statement, Balance Sheet (`Assets = Liabilities + Equity`), and Period Close.

### 2. Stock Ledger & Strict AVCO Costing (`src/erp/stockLedgerEngine.ts`)
- Every inventory change (`opening_stock`, `purchase_receipt`, `sale`, `return`, `stock_adjustment`, `transfer_out`, `transfer_in`, `damage`, `remnant`, `tailoring_consumption`, `production`) writes an immutable `StockMovement` (`STK-YYYYMMDD-NNNNN`) with `balanceAfter` and `unitCostAtEvent`.
- Recalculates branch AVCO (`(prevQty * prevAvg + delta * unitCost) / nextQty`) on inbound stock and captures `InventoryCostSnapshot` (`costAtSale`) on outbound flows.
- **Strict Costing Policy**: `fallbackCostPrice` is restricted strictly to `migration`, `opening_stock`, and initial stock seeding. Normal sales, returns, transfers, stock adjustments, and tailoring consumption **fail loudly** if authoritative inventory cost is missing.
- `explainSkuStockBalance()` provides full chronological movement replay and balance reconciliation for any SKU/branch pair.

### 3. Purchasing, Tax, Warehouses & Sync (`src/erp/*`)
- **Purchasing (`purchasingEngine.ts`)**: Remaining-meterage GRN line pre-fill, 3-Way Match evaluation (`PO ↔ GRN ↔ Supplier Invoice`), and multi-invoice vendor payment allocation.
- **Tax (`taxEngine.ts`)**: Authoritative line-level taxable base + CGST/SGST computation shared by POS, returns, purchasing, and statutory reports.
- **Warehouses (`warehouseEngine.ts`)**: 5-level location hierarchy (`Company → Branch → Warehouse → Internal Location → Zone/Bin`) across `showroom`, `back_store`, `damaged`, `returns`, `quarantine`, `reserved`, and `in_transit` bins.
- **Offline Sync (`offlineSyncEngine.ts`)**: Envelopes queued actions with deterministic `idempotencyKey` tracking, retry backoff, and server duplicate-replay recovery.

### 4. 12-Invariant Self-Audit Engine (`src/erp/integrityChecker.ts`)
Callable live via **`POST /api/erp/integrity-check`** across either MySQL or Admin Firestore:

| Code | Invariant Checked |
| :--- | :--- |
| `GL_DOUBLE_ENTRY_BALANCE` | Every posted journal entry and global Trial Balance satisfies `DR === CR` |
| `BALANCE_SHEET_EQUATION` | Fundamental equation `Assets = Liabilities + Equity` holds cleanly |
| `GL_LINES_REFERENTIAL_INTEGRITY` | Zero orphan `journal_lines` without a parent `journal_entry` |
| `SKU_MOVEMENT_RECONCILIATION` | Every `stock_balances` record matches chronological `stock_movements` replay |
| `STOCK_BALANCE_MATH_CONSISTENCY` | `availableQty === max(0, onHandQty - reservedQty)` and non-negative reserved/in-transit |
| `NEGATIVE_STOCK_POLICY` | Flags unauthorized negative on-hand quantities when `negativeStockAllowed` is off |
| `INVENTORY_GL_1200_PARITY` | Subledger inventory valuation (`Σ onHandQty * avgUnitCost`) matches `GL 1200` |
| `IN_TRANSIT_TRANSFER_PARITY` | Active in-transit stock value (`Σ inTransitQty * avgUnitCost`) matches `GL 1210` |
| `AR_SUBLEDGER_1100_PARITY` | Customer credit subledger balances match `GL 1100` Control |
| `AP_SUBLEDGER_2010_PARITY` | Supplier payable balances match `GL 2010` Control |
| `GRNI_AND_THREE_WAY_MATCH` | Zero duplicate supplier invoices per GRN; un-invoiced GRN receipts match `GL 2020` |
| `IDEMPOTENCY_AND_DUPLICATE_GUARDS` | Unique journal idempotency keys, zero stuck processing locks, zero unaudited voids |

---

## 🛡️ Security, RBAC & API Reference

### 11-Role RBAC Hierarchy
- **Executive**: `super_admin` *(global multi-branch oversight, role & 42-column field governance, fiscal period close, operational DB wipes, Z-report reopen)*
- **Managerial**: `branch_admin`, `store_manager` *(branch administration, persistent single-use override approvals for discounts/voids/3-way-match variances)*
- **Domain Specialists**: `accountant`, `inventory_manager`, `wholesale_manager`
- **Operations & Oversight**: `cashier`, `cutting_master`, `tailor_master`, `staff`, `auditor`

### Cryptographic Controls, Transport & Override Hardening
- **Isolated Credential Vault**: Password & PIN `scrypt` hashes + per-user random salts live exclusively in `staffCredentialsPrivate` / `staff_credentials_private` with zero client read/write access.
- **Live DB Session Revocation (`sessionVersion`)**: Signed 24-hour cookies/tokens establish identity, not permanent authorization. Every authoritative MySQL and Firestore operation re-resolves `staff_users` / `staffUsers` directly from the database and immediately rejects disabled accounts, live role downgrades, branch reassignments, or stale `sessionVersion` tokens (`401 SESSION_REVOKED`). Updating a password, PIN, role, branch, or active status automatically increments `sessionVersion`.
- **Server-Owned DB Config, Strict TLS & SSRF/DNS Pinning**: In production (`NODE_ENV=production`), MySQL connection parameters are controlled exclusively by server environment/secret configuration (`CLIENT_MYSQL_CONFIG_FORBIDDEN` blocks browser host/credential overrides unless `ERP_SELF_HOSTED_DB_CONFIG=true` is explicitly enabled for a verified `super_admin`). Production TLS enforces `rejectUnauthorized: true` with `MYSQL_SSL_CA` support. Outbound MySQL connections validate resolved DNS IPs (blocking loopback, RFC1918, IMDS `169.254.169.254`, multicast, and private IPv6) and connect directly to the validated pinned IP with TLS SNI verification against DNS rebinding.
- **Scoped Query Endpoints & Versioned Migrations**: Generic broad-table reads on sensitive tables (`sales`, `journal_entries`, `journal_lines`, `cash_transactions`, `bank_accounts`, `supplier_transactions`, `audit_events`, `customers`, `staff_users`, etc.) are disabled (`BROAD_TABLE_READ_DISABLED`) and replaced with role-checked, branch-scoped, field-filtered, paginated `/api/erp/query/*` endpoints. Arbitrary browser-supplied migration SQL is blocked in favor of server-controlled versioned migrations (`schema_migrations`).
- **Secret-Gated, Permanently Sealed Bootstrap & Multi-Instance Rate Limiting**: Initial administrator setup requires both explicit `ERP_BOOTSTRAP_ENABLED=true` + `ERP_BOOTSTRAP_SECRET` and an uninitialized database, then permanently seals bootstrap (`erp_bootstrap_state` / `systemSecurity/bootstrapState`) so emptying `staff_users` can never recreate a setup backdoor. Rate limiting supports shared Redis (`REDIS_URL`) and ignores `X-Forwarded-For` unless `TRUST_PROXY` is explicitly configured.
- **Fail-Closed Single-Use Manager Overrides**: `/api/auth/verify-override` verifies an active manager's PIN/password and issues a 2-minute single-use signed override token recorded atomically in `sync_idempotency_keys` / `syncIdempotencyKeys`.

### Threat Model, Trust Boundaries & Remaining Attack Surface
Security guarantees depend on deployment configuration and infrastructure boundaries—no production web system has zero residual risk:
- **Trusted Host & Environment Secrets**: Compromise of the Express host process, `SESSION_SECRET`, `ERP_BOOTSTRAP_SECRET`, `MYSQL_*` credentials, or the GCP/Firebase Admin IAM service account (`roles/datastore.user`) bypasses application-level controls. Store secrets in a secret manager, rotate `SESSION_SECRET`, and disable `ERP_BOOTSTRAP_ENABLED` immediately after initial setup.
- **Browser Endpoint Compromise / XSS**: While session tokens use `HttpOnly; Secure; SameSite=None` cookies where available, an attacker executing malicious JavaScript or holding a compromised unlocked POS browser terminal can act with that signed-in staff user's permissions until logout, expiry, or `sessionVersion` revocation. Keep terminal OS access locked and strictly sanitize any HTML/SVG extensions.
- **Database Infrastructure & Network Controls**: Enabling `ERP_SELF_HOSTED_DB_CONFIG=true` allows a compromised `super_admin` session to test external database destinations (still bounded by port/IP SSRF filters and DNS pinning). Enable `MYSQL_SSL=true` + `MYSQL_SSL_CA` on encrypted DB links.
- **Shared Rate Limiter Availability**: Single-instance memory rate limiting does not coordinate across horizontal replicas unless `REDIS_URL` is configured (and `RATE_LIMIT_REQUIRE_REDIS=true` if fail-closed rate limiting across replicas is required).
- **Firestore Client Read Listeners**: Authoritative ERP collections disallow client writes (`allow write: if false`), while authenticated staff read queries for client synchronization rely on server-minted `/terminalSessions/{uid}` documents; keep `firestore.rules` deployed in lockstep with server updates.

<details>
<summary><strong>Complete Server API Reference (<code>/api/auth/*</code>, <code>/api/erp/*</code>, <code>/api/db/*</code>)</strong></summary>

| Group | Endpoint | Method | Purpose |
| :--- | :--- | :--- | :--- |
| **Auth** | `/api/auth/login` | `POST` | Verify staff username + password/PIN (`scrypt`), mint signed cookie + server session |
| **Auth** | `/api/auth/terminal-session` | `POST` | Bind/mint server-authoritative Firestore `terminalSessions/{authUid}` doc & signed session |
| **Auth** | `/api/auth/verify-override` | `POST` | Authenticate manager PIN/password and mint 2-minute single-use override token |
| **Auth** | `/api/auth/staff-upsert` | `POST` | Super Admin staff account creation/update with `scrypt` hashing & automatic `sessionVersion` bump |
| **Auth** | `/api/auth/session` · `/api/auth/logout` | `GET`/`POST` | Verify active live DB session (`sessionVersion`) or clear session cookie |
| **ERP Query** | `/api/erp/query/{sales,ledger,cash-treasury,customers,suppliers,audit-events,stock,staff}` | `POST` | Role-checked, branch-scoped, field-restricted, date-bounded & paginated ERP data queries |
| **ERP POS** | `/api/erp/sales/post` | `POST` | Atomic sale: stock deduct, AVCO cost snapshot, COGS/revenue GL, cash/AR/voucher, audit, idempotency |
| **ERP POS** | `/api/erp/sales/void` | `POST` | Atomic sale void with manager override gate, stock restore, GL reversal, and credit/cash adjustment |
| **ERP POS** | `/api/erp/returns/post` | `POST` | Atomic return/exchange, restock AVCO calculation, voucher issuance, and tax/COGS GL reversal |
| **ERP Credit** | `/api/erp/credit/payment` | `POST` | Atomic customer Khata repayment updating AR `1100`, cash/bank, and credit ledger |
| **ERP Stock** | `/api/erp/inventory/adjust` *(alias `/api/erp/stock/adjust`)* | `POST` | Atomic stock adjustment/damage ledger movement + GL `1200`/`5100` posting |
| **ERP Logistics** | `/api/erp/transfers/dispatch` · `/api/erp/transfers/receive` | `POST` | Atomic STN dispatch (`1200 → 1210`) & receipt (`1210 → destination + shrinkage`) |
| **ERP Procurement** | `/api/erp/purchasing/grn` | `POST` | Atomic Goods Received Note: PO progress update, branch AVCO recalculation, `DR 1200 / CR 2020 GRNI` |
| **ERP Procurement** | `/api/erp/purchasing/invoice` | `POST` | Atomic Supplier Bill + 3-Way Match validation (`variance_hold` or `matched` + override) & AP `2010` |
| **ERP Procurement** | `/api/erp/purchasing/payment` | `POST` | Atomic vendor payment allocation across open bills + `DR 2010 AP / CR Cash or Bank` |
| **ERP Workshop** | `/api/erp/tailoring/consume` | `POST` | Atomic store fabric consumption at branch AVCO (`DR 1220 Tailoring WIP / CR 1200 Inventory`) |
| **ERP Finance** | `/api/erp/cash/expense` · `/api/erp/cheques/status` | `POST` | Atomic cash expense GL posting & cheque clearing/bouncing/endorsement updates |
| **ERP GL** | `/api/erp/accounting/journal` · `/api/erp/accounting/close-period` | `POST` | Manual balanced GL journal posting & Fiscal Period Close (`→ 3100 Retained Earnings`) |
| **ERP System** | `/api/erp/audit/event` · `/api/erp/operational/commit` · `/api/erp/integrity-check` | `POST` | Append-only audit events, batched offline commits, and 12-invariant server self-audit |
| **DB Admin** | `/api/db/firestore/push-migration` · `/api/db/firestore/wipe-operational` | `POST` | Super Admin Firestore Admin migration push & operational wipe |
| **DB Admin** | `/api/db/mysql/test` · `/api/db/mysql/migrate-now` · `/api/db/mysql/wipe-operational` | `POST` | Server-owned SSRF-pinned MySQL check, versioned server migrations (`schema_migrations`), and wipe |
| **DB Admin** | `/api/db/mysql/mutate` · `/api/db/mysql/fetch-table` · `/api/db/mysql/:table` | `POST`/`GET` | Allowlisted non-ledger catalog bridge (`BROAD_READ_DISABLED` & `24` atomic-only tables blocked) |

</details>

---

## 🚀 Quick Start, Setup & Real MySQL Testing

### Prerequisites
- **Node.js `20+` LTS** and **npm `9+`**
- A **Firebase project** with **Cloud Firestore (`(default)`)** and **Anonymous Authentication** enabled
- *(Optional)* **MySQL 8.x / Cloud SQL (InnoDB)** instance for dual-engine ACID persistence and live MySQL integration testing

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables & Firebase
Create `.env` from `.env.example` (never commit secrets):

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `PORT` | Express + Vite server port | `3000` |
| `APP_URL` | Hosted application URL (links & API endpoints) | `http://localhost:3000` |
| `SESSION_SECRET` | Server HMAC-SHA256 signing secret (`>=16` chars in production) | *(auto-generated in dev)* |
| `GOOGLE_CLOUD_PROJECT` | Firebase / GCP project ID for Admin SDK | *(read from `firebase-applet-config.json`)* |
| `MYSQL_HOST` / `MYSQL_PORT` | MySQL 8.x hostname and port | `3306` |
| `MYSQL_USER` / `MYSQL_PASSWORD` | MySQL credentials | `root` |
| `MYSQL_DATABASE` | Target ERP InnoDB database schema | `textile_pos_erp` |
| `GEMINI_API_KEY` | Optional AI capability key (server-side only) | — |

Then populate `/firebase-applet-config.json`, publish [`firestore.rules`](./firestore.rules) in Firebase Console, and bootstrap `usr_superadmin` by following [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt).

### 3. Run Development, Linting, Tests & Production Build
```bash
npm run dev                  # Start Express + Vite full-stack server on http://localhost:3000
npm test                     # Run all 37 Vitest suites (244 unit/integration tests + 7 live-MySQL skipped if unconfigured)
npm run lint                 # TypeScript strict check (tsc --noEmit)
npx eslint firestore.rules   # Static security lint on Firestore rules (@firebase/eslint-plugin-security-rules)
npm run build                # Build optimized client bundle to dist/
npm start                    # Run Express production server
```

### 4. Running the Optional Real MySQL 8.x / InnoDB Integration Suite
By default, `src/__tests__/mysqlRealInnoDb.integration.test.ts` verifies the 34-table InnoDB DDL schema and skips the 7 live database tests when no MySQL test target is configured. To execute all **7 live InnoDB concurrency & rollback tests** (simultaneous last-unit checkout, idempotent duplicate replay, concurrent credit limit enforcement, mid-transaction rollback, post-commit response timeout retry, duplicate cheque rejection, and STN transfer dispatch/receipt race):

```bash
# Option A: Connection URI
export MYSQL_TEST_URL="mysql://root:password@127.0.0.1:3306/razt_erp_test"

# Option B: Discrete variables
export MYSQL_TEST_HOST="127.0.0.1"
export MYSQL_TEST_PORT="3306"
export MYSQL_TEST_USER="root"
export MYSQL_TEST_PASSWORD="password"
export MYSQL_TEST_DATABASE="razt_erp_test"

npx vitest run src/__tests__/mysqlRealInnoDb.integration.test.ts
```

> ⚠️ **Use a dedicated test schema (`razt_erp_test`)**: the suite calls `resetAndSeedRealMysqlTestDb()` to drop/recreate its 34 test InnoDB tables before running tests.

---

## 🧪 Test Coverage & Repository Structure

The repository ships **38 Vitest test suites** (**258 passing tests** by default + **7 live MySQL 8.x/InnoDB integration tests** when `MYSQL_TEST_URL` is configured).

<details>
<summary><strong>All 38 Automated Test Suites in <code>src/__tests__/</code> (Categorized)</strong></summary>

#### Security, Trust Boundaries & Hardening (9 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `securityHardeningV9.test.ts` | Live MySQL `staff_users` revocation, role downgrade & branch change enforcement, `sessionVersion` invalidation, broad table read blocking, `/api/erp/query/*` scoping, server-owned MySQL config, strict TLS, SSRF/DNS rebinding IP pinning, sealed one-time bootstrap, versioned server migrations & Redis/XFF rate limiting |
| `erpTrustBoundary.test.ts` | Client mutation locks, `staffCredentialsPrivate` isolation, server-only GL/stock enforcement |
| `erpHardening.test.ts` | Scrypt hashing, HMAC cookie validation, override token expiry/scope binding, production fail-closed checks |
| `v6FinalHardening.test.ts` | Single source of truth for DB override tokens, strict costing bans on normal flows, production guardrails |
| `firestoreAuth.test.ts` | Firestore Admin credential verification & server-minted `terminalSessions` lifecycle |
| `firestoreRulesHardening.test.ts` | Static rule verification across all locked ERP collections, client-write denials, and append-only ledgers |
| `mysqlSecurityPolicy.test.ts` | 50-table allowlist, 24 `ATOMIC_ERP_ONLY_TABLES`, 7 immutable ledgers, SQL injection & SSRF blocks |
| `securityCashflowMultiPriceFields.test.ts` | Credential redaction, `return_vouchers` / `system_alerts` MySQL parity, 42-col visibility, variant `priceOptions` |
| `wipeOperationalData.test.ts` | Super Admin MySQL verification, operational wipe table allowlists, and config preservation |

#### Concurrency, Failure Injection & Dual-Engine Parity (7 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `saleFailureInjectionMatrix.test.ts` | **12-stage failure injection matrix**: 13 pre-commit failure points (zero partial stock/GL/cash/AR/audit) + Stage 12 post-commit / pre-response failure (idempotent retry returns exact authoritative receipt) |
| `mysqlRealInnoDb.integration.test.ts` | **Optional Live MySQL 8.x/InnoDB suite**: 34-table DDL validation + 7 live ACID concurrency, credit limit, cheque duplicate, rollback & timeout recovery tests |
| `erpRealDbConcurrency.test.ts` | Multi-terminal `AcidSqlCluster` locking: last-unit sale race, concurrent AR limit, transfer concurrency, duplicate cheque |
| `erpConcurrencyAndFailure.test.ts` | Concurrent checkout race guards, mid-flight rollback, and timeout idempotent recovery |
| `erpFull11OpParity.test.ts` | Full MySQL ↔ Firestore Admin transaction parity across all 11 core ERP operational commands |
| `erpParityAndReconciliation.test.ts` | Cross-engine GL, stock ledger, AR/AP subledger, and integrity-check parity |
| `firestoreErpServer.test.ts` | `firestoreErpEngine.ts` Admin SDK atomic `runTransaction()` execution & `AcidFirestoreCluster` tests |

#### Core ERP Domains & Business Integrity (6 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `finalBusinessIntegrity.test.ts` | **55+ mixed transactions** (sales, voids, returns, GRNs, invoices, payments, STN transfers, tailoring WIP, damage, expenses) verified against all 12 invariants + exact GL reconciliation |
| `erpArchitecture.test.ts` | Balanced GL, closed period gates, Trial Balance/P&L/BS, period close, AVCO costing, 3-Way Match, tax, 5-level warehouses, offline sync, redacted SQL export |
| `profitCalculation.test.ts` | Gross/Net Sales, deduplicated item/bill/loyalty discounts, COGS reversals, void exclusion, and expenses |
| `rbacAndInvoicing.test.ts` | 11-role RBAC permission matrices, `super_admin` invariants, and `branchcodeyymmddxxx` invoice sequences |
| `chequeAccounting.test.ts` | Customer/vendor cheques, bounce recalculations, bank clearance GL sync, and 3rd-party endorsements |
| `accountingLoyaltyAndVendor.test.ts` | Cash-only loyalty accrual, zero-default cash drawer math, owner equity, and backup-before-delete vendors |

#### POS, Inventory, Catalog, Storefront & Resilience (16 Suites)
| Test Suite | Coverage |
| :--- | :--- |
| `posCashBranchReturnsLedger.test.ts` | Cash drawer + open shift math, POS rate locks, branch parsing, and vendor ledgers |
| `manualReturnAuditRbacSync.test.ts` | No-bill return caps, catalog fraud scans, below-cost alerts, auto-sync intervals, and 24-tab Settings RBAC |
| `returnsLockPaperWebOffers.test.ts` | Anti-double-return invoice lock, 5-section Document Paper layout, and branch-scoped Web Offers |
| `variantsVouchersAlerts.test.ts` | Multi-variant stock rollups, CSV column presets, `<BRANCH>RV<YY><MM><DD><XXX>` vouchers, alerts |
| `productInventoryUtils.test.ts` | Branch stock normalization, negative-stock guards, unit math, and bulk CSV recovery merges |
| `productExpiryAlerts.test.ts` | `MFD`/`EXP` date validation, threshold classification, and dashboard expiry alert generation |
| `csvBulkImport.test.ts` | Selectable 42+ column CSV imports, `MFD`/`EXP` parsing, multi-variant rows, self-healing SKUs |
| `ledgerStagingLoyaltyReceipt.test.ts` | Running ledger balances, Dummy Admin staging queue, loyalty receipts, and post-discount return math |
| `systemAlertsDb.test.ts` | `/systemAlerts` schema sanitization and Dashboard → Analyse resolution persistence |
| `deletionTombstones.test.ts` | Permanent tombstones, cloud-delete retries, remote deletion sync, and IDB hydration filtering |
| `websiteAnalytics.test.ts` | Storefront dwell time, device breakdown, product funnels, and staff preview exclusion |
| `reportingAnalytics.test.ts` | Party balances, dead stock, vendor/staff sales breakdowns, and visitor reporting |
| `auditRegressionFixes.test.ts` | Floating-point rounding stability, void isolation, and cross-branch boundary guards |
| `productAuditNavigation.test.ts` | Click-to-origin alert deep links and SKU lifecycle dossier metrics |
| `systemBrand.test.ts` | Dynamic organization + **RAZT** title and brand header resolution |
| `lazyWithRetry.test.ts` | Dynamic import chunk-retry resilience across code-split modules |

</details>

### Repository Structure

```text
├── server.ts                                 # Express entry point (OWASP middleware, rate limit, auth/ERP/MySQL routes)
├── firestore.rules                           # Zero-trust Firestore rules (client-locked ledgers + /terminalSessions RBAC)
├── firebase-blueprint.json                   # Firestore entity & ERP schema blueprint
├── firebase-applet-config.json               # Firebase project SDK configuration
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # Initial Firestore & usr_superadmin bootstrap guide
├── FUTURE_PLANS.txt                          # Phase 2–4 roadmap
└── src/
    ├── App.tsx                               # Public Storefront / Staff Terminal router, ErrorBoundary & lazy modules
    ├── types.ts & src/types/erp.ts           # Core POS & ERP domain contracts (GL, Stock Ledger, Purchasing, Warehouses)
    ├── erp/                                  # 12 modular ERP engines (accounting, stockLedger, erpOrchestrator, purchasing, tax, warehouse, offlineSync, canonicalContracts, pricingAndReplenishment, audit, migrationBackfill, integrityChecker)
    ├── server/                               # Trusted backend: erpAuth.ts, erpRoutes.ts, firebaseAdmin.ts, firestoreAuth.ts, firestoreErpEngine.ts
    ├── services/                             # Client domain orchestrators & fail-closed erpTransactionExecutor.ts
    ├── lib/                                  # Firebase SDK init, databaseRouter.ts, erpPersistence.ts, firestoreErpTransactions.ts, mysqlAdapter.ts
    ├── context/AppContext.tsx                # Global reactive ERP state provider, offline queue & multi-branch sync
    ├── data/                                 # Currencies, initial schemas & 18-module / 24-settings RBAC defaults
    ├── test-utils/                           # AcidSqlCluster, AcidFirestoreCluster & 34-table MySQL InnoDB schema helper
    ├── __tests__/                            # 37 Vitest suites (244 unit/integration + 7 optional live MySQL InnoDB tests)
    ├── utils/                                # Hardware bridge (WebUSB/WebSerial/ZPL/TSPL), mysqlSecurityPolicy.ts, 42-field config, returns, cheques, tombstones, print, CSV, IDB
    └── components/
        ├── dashboard/                        # RoleDashboard (KPIs + Expiry/Float/Security Alerts) & Storefront metrics
        ├── pos/                              # PosTerminal (multi-variant picker, promo rules, Held Bills, 3-tab Returns, cash drawer)
        ├── inventory/                        # InventoryManager (42-col CSV/forms, Avail/Rsv/Tr badges, Reorder) & ProductDetailAuditModal
        ├── accounting/                       # AccountingDashboard (GL/COA/TB/P&L/BS/Period Close/AR-AP Control, Cash Flow, Cheques Vault)
        ├── vendors/ & inward/                # VendorManager & InwardPOManager (RFQs, Quotations, POs, GRNs, Bills & 3-Way Match, Allocations)
        ├── credit/ & closing/                # CustomerCreditLedger (Khata) & DayClosingManager (Z-Reports)
        ├── reports/ & analyse/               # SalesReports (Authoritative Tax Schedule + 6 tabs) & AnalyseDashboard (10 BI views + Alerts DB)
        ├── transfers/, remnants/, tailoring/ # STN In-Transit logistics, clearance offcuts & Tailoring WIP consumption
        ├── wholesale/, storefront/, chat/, notifications/ # B2B orders, Express Storefront Checkout, live chat & WhatsApp Center
        └── settings/                         # SettingsManager (24 tabs: Database & Migration SQL dump, RBAC, Printers/Drawer, Modules)
```

---

## 🗺️ Roadmap

Tracked in [`FUTURE_PLANS.txt`](./FUTURE_PLANS.txt):
- **Dye-Lot / Shade Batch Tracking**: Flag cross-lot cuts at POS and tie Mill Defect Debit Notes directly to POs.
- **Mobile Blind Cycle Count**: Barcode-driven aisle stocktakes with manager variance approval before `stock_adjustment` posting.
- **Multi-Counter Parked Cart Sync**: Real-time sharing of IndexedDB held carts across counters within a branch.
- **WhatsApp Business Cloud API & GSTR-1 / Tally Exports**: Server-side PDF dispatch, automated overdue alerts, and statutory tax export bundles.
