<div align="center">

# RAZT — Enterprise Multi-Branch ERP, POS & Accounting Suite

**A Thread-by-Thread Engineering Reference for the Complete Stack**

*Server-Authoritative Double-Entry GL · Immutable Stock Ledger & Strict Branch AVCO Costing · RFQ-to-3-Way-Match Purchasing · Single-Authority Firestore Admin & MySQL 8.x InnoDB ACID Parity · AES-256-GCM Self-Hosted Credential Vault · Zero-Trust 11-Role RBAC & Hardware Bridge*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Express 4" src="https://img.shields.io/badge/Express-4.21-000000?style=for-the-badge&logo=express&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Firestore Admin + Rules" src="https://img.shields.io/badge/Firestore-Admin_SDK_%2B_Rules-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="MySQL 8.x InnoDB" src="https://img.shields.io/badge/MySQL_8.x-InnoDB_ACID-10B981?style=for-the-badge&logo=mysql&logoColor=white" />
  <img alt="Vitest 71 Files" src="https://img.shields.io/badge/Vitest-71_Files_%C2%B7_521%2B16_Tests-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Executive Specs](#-1-executive-overview--verified-system-specifications) ·
[Life of a Sale](#-2-thread-by-thread-anatomy-life-of-a-pos-sale) ·
[Architecture & Authority](#-3-system-architecture--single-database-authority) ·
[Credential Vault](#-4-self-hosted-encrypted-mysql-credential-store) ·
[Modules & 25 Settings](#-5-all-18-operational-modules--25-settings-tabs) ·
[42+ Field Governance](#-6-catalog-field-governance-38-base--dynamic-branches) ·
[12 ERP Engines](#-7-pure-erp-domain-engines-srcerp) ·
[Schemas & Rules](#-8-database-schemas-mysql-policies--firestore-rules) ·
[Security & RBAC](#-9-security-cryptography-rbac-ssrf--rate-limiting) ·
[Full API Map](#-10-complete-server-api-reference) ·
[Hardware & Client](#-11-client-layer-offline-vault--hardware-bridge) ·
[Setup & Env](#-12-environment-variables-setup-paths--live-mysql-tests) ·
[Tests & Tree](#-13-test-suites--repository-map)

</div>

---

## 🧭 1. Executive Overview & Verified System Specifications

**RAZT** is engineered for businesses where ordinary retail POS apps break down: cutting **fractional meters/yards** from fabric bolts, reconciling an **always-balanced double-entry General Ledger** underneath every register swipe, tracking **per-branch Weighted Average (AVCO)** valuation, resolving **Color × Size multi-variant barcodes** with per-variant multi-price options, governing **38 base + dynamic per-branch (`Stock_<CODE>`) catalog fields** across 3 visibility layers, and enforcing **strict single-backend ACID authority** across either **Google Cloud Firestore (Admin SDK)** or **MySQL 8.x (InnoDB)**.

### Exact Codebase & Runtime Metrics

| Subsystem | Verified Count / Exact Specification | Primary Files |
| :--- | :--- | :--- |
| **Workspace Views** | **18 Lazy-Loaded Modules** · **25 Settings Tabs** (5 groups) · **9 Accounting Sub-Tabs** · **10 BI Analyse Views** · **6 Reports Tabs** | `src/App.tsx`, `src/components/settings/SettingsManager.tsx` |
| **Catalog Field Engine** | **38 Base Fields** across **6 Groups** + **`N` Dynamic Branch Fields (`Stock_<CODE>`)** (42 columns with 4 default branches) | `src/utils/inventoryFieldConfig.ts`, `src/utils/csvHelpers.ts` |
| **Double-Entry GL** | **23 System-Locked Accounts** (`1010`–`6010`) · Tolerance `\|DR - CR\| <= 0.01` · Period Close → Retained Earnings (`3100`) | `src/erp/accountingEngine.ts` |
| **Stock Ledger & Warehouse** | **Immutable `STK-YYYYMMDD-NNNNN`** · 4-decimal qty precision · 2-decimal money precision · **5-Level Warehouse Tree** (7 purpose bins) | `src/erp/stockLedgerEngine.ts`, `src/erp/warehouseEngine.ts` |
| **Integrity Self-Audit** | **12 Automated Invariants** (`inv_01`–`inv_12`), callable live via `POST /api/erp/integrity-check` | `src/erp/integrityChecker.ts` |
| **RBAC & Auth** | **11 Staff Roles** · **15 Sensitive Action Types** · `scrypt` per-user salt · 24h HMAC-SHA256 cookies · 2-min single-use overrides | `src/server/erpAuth.ts`, `src/server/firestoreAuth.ts` |
| **MySQL Policy Engine** | **56 Allowlisted Tables** · **33 Atomic-Only Locked** · **7 Immutable Ledgers** · **47 Broad-Read Disabled** · **2 Public Read** · **46 Operational Wipe** | `src/utils/mysqlSecurityPolicy.ts` |
| **MySQL InnoDB Schema** | **58 Total Tables** (`database/razt_mysql_schema.sql`: 56 allowlisted + `schema_migrations` + `erp_bootstrap_state`) · **11 Migrations** (`migration_001`–`011`) | `database/razt_mysql_schema.sql`, `src/server/mysqlMigrations.ts`, `src/test-utils/mysqlRealInnoDbSchema.ts` |
| **Firestore Security Rules** | **58 `match /` Blocks** · **47 Hard `if false;` Write/Read Locks** · Admin-only ledgers & server-isolated secrets | `firestore.rules` |
| **Server Surface** | **16 Backend Modules** · **50+ HTTP Routes** (System · Auth · ERP/Query · Scoped Operations · WhatsApp Gateway · DB Admin) | `server.ts`, `src/server/erpRoutes.ts`, `src/server/whatsappDispatcher.ts` |
| **Client Core** | **12 Pure ERP Engines** · **13 Service Orchestrators** · **5 Persistence Adapters** · `AppContext.tsx` · `firebase.ts` | `src/erp/`, `src/services/`, `src/lib/` |
| **Currency & Hardware** | **60 Currencies** · **5 Secret Cost Cipher Presets** · WebUSB/WebSerial ESC/POS + ZPL + TSPL + RJ11 drawer (`pin2`/`pin5`) | `src/data/currencies.ts`, `src/utils/hardwareBridge.ts`, `src/utils/printBarcodes.ts` |
| **Automated Tests** | **71 Vitest Test Files** · **521 Core Passing Tests** + **16 Optional Live MySQL 8.x InnoDB Tests** (537 total) | `src/__tests__/` |

### Supported Business Verticals

| Vertical | Exact Tailored Workflows |
| :--- | :--- |
| **🧵 Fabric, Textile & Handloom Showrooms** | Fractional meter/yard cuts, GSM/width/weave/roll/batch/dye-lot metadata, `<1.5m` bolt offcut **Remnants** (`REM-` SKUs), bolt AVCO valuation, mill/weaver accounts, and loom ID tracking. |
| **👗 Fashion Boutiques & Tailoring Studios** | Single-barcode **Color × Size variants** with per-variant `priceOptions`, customer measurement cards, store-fabric WIP consumption (`DR 1220 / CR 1200`), Master Tailor stages, job-card printing, and WhatsApp ready alerts. |
| **🏭 Wholesale Distributors & Multi-Branch Chains** | B2B MOQ pricing tiers, **RFQ → Quotation → PO → Partial/Full GRN → 3-Way-Match Bill → Payment Allocation**, inter-branch **Stock Transfer Notes (`STN`)** via `GL 1210`, LR/waybills, and Khata reconciliation. |
| **🛒 General Retail, Cosmetics & Footwear** | Piece/pack/roll/kg unit toggles, Code-128 thermal labels with permission-gated 10-letter cost ciphers, **`MFD`/`EXP` expiry alerts**, automatic barcode discounts, quantity promos, and rapid register checkouts. |
| **🪡 Custom Made-to-Order & Alteration Shops** | Stage lifecycle (`Booked → Cutting → Stitching → Trial → Ready → Delivered`), deposit tracking, cloth allocation at live AVCO, and delivery notifications. |

---

## 🧵 2. Thread-by-Thread Anatomy: Life of a POS Sale

Every financial and inventory event in RAZT follows the exact same strict pipeline. Tracing a **single POS checkout** shows every thread woven together—from the barcode scanner to the committed ledger row:

```mermaid
sequenceDiagram
    autonumber
    actor Cashier
    participant POS as PosTerminal & posSalesService
    participant Exec as erpTransactionExecutor.ts
    participant IDB as IndexedDB Offline Vault
    participant MW as Express MW (OWASP + CSRF + RateLimit)
    participant Auth as erpAuth / firestoreAuth
    participant Route as /api/erp/sales/post
    participant Engine as MySQL InnoDB / Admin Firestore
    participant Ledger as GL + Stock + Audit + Idempotency

    Cashier->>POS: Scan barcode, pick Color/Size variant & priceOption, split tender
    POS->>POS: Compute line taxes (taxEngine.ts) & invoice# (branchcodeyymmddxxx)
    POS->>Exec: runAuthoritativeSaleTx(sale, idempotencyKey, overrideToken?)
    alt Terminal Offline
        Exec->>IDB: Enqueue OfflineQueueEnvelope (status: 'pending', idemKey)
        Note over Exec,IDB: Replayed automatically on reconnect without double-posting
    else Terminal Online
        Exec->>MW: POST /api/erp/sales/post (HttpOnly cookie + X-Requested-With + idemKey)
        MW->>MW: Verify CSP/HSTS, CSRF Origin, RateLimit (60/60s Redis or Memory)
        MW->>Route: Forward request
        Route->>Route: Enforce single-backend authority (409 on mismatch / 503 if unconfigured)
        Route->>Auth: Decode HMAC-SHA256 cookie & re-query LIVE staff_users / staffUsers
        Auth-->>Route: Confirm active=true, live role, branch scope & sessionVersion match
        Route->>Route: validateSalePayloadPreLedger() (canonicalContracts.ts)
        Route->>Engine: BEGIN Transaction (MySQL) / db.runTransaction (Firestore Admin)
        Engine->>Ledger: 1. Lock/insert idempotencyKey in sync_idempotency_keys
        Note right of Ledger: If key already applied → return stored resultPayload (replay-safe!)
        Engine->>Ledger: 2. Optional: consume single-use override token in sync_idempotency_keys
        Engine->>Ledger: 3. Lock stock_balances FOR UPDATE, check availableQty >= reqQty
        Engine->>Ledger: 4. Reject if avgUnitCost <= 0 (MISSING_COST_DATA strict policy)
        Engine->>Ledger: 5. Insert immutable stock_movements (STK-YYYYMMDD-NNNNN) & update balance
        Engine->>Ledger: 6. Update Customer AR / Credit Limit (FOR UPDATE) & Return Voucher balance
        Engine->>Ledger: 7. Validate Fiscal Period open & post balanced GL JE (|DR - CR| <= 0.01)
        Engine->>Ledger: 8. Insert sales row, cash_transactions, audit_events & mark idem='applied'
        Engine-->>Route: COMMIT (or full atomic ROLLBACK on ANY error in steps 1–8)
        Route-->>Exec: 200 OK { success, sale, journalEntry, stockMovements, costSnapshots }
        Exec-->>POS: Update React state + print thermal/A4/WhatsApp invoice + kick drawer
    end
```

### Why Every Single Thread Matters
1. **Zero Client Fabrication**: If a sale fails mid-way (e.g., network drop after commit, insufficient stock, stale credit limit, closed period, or missing cost), either **nothing** is committed (`ROLLBACK`), or—if committed before the HTTP response dropped—the client's retry with the same `idempotencyKey` hits step 1 and returns the **exact original authoritative result** (`resultPayload`) instead of double-charging stock or GL.
2. **Double-Protection Against Stale Authority**: Even a valid 24-hour signed cookie is rejected immediately if the database row was deactivated, downgraded, moved to another branch, or had its `sessionVersion` incremented.
3. **Zero Silent Zero-Cost COGS**: Normal sales, returns, transfers, adjustments, damage, and tailoring consumption refuse to fall back to `0` or legacy `costPrice` when `avgUnitCost` is missing (`MISSING_COST_DATA`).

---

## 🏗️ 3. System Architecture & Single-Database Authority

```mermaid
flowchart TB
    subgraph Client["Browser Client · React 19 + Vite 6 + Tailwind v4"]
        direction TB
        Router["src/App.tsx<br/>Public Storefront (/) · Staff Login (/login) · Setup Wizard · ERP Terminal"]
        Ctx["src/context/AppContext.tsx (14,610 LOC)<br/>Reactive ERP State · Multi-Branch Sync · Tombstones · Offline Queue"]
        RouterUI["18 Lazy-Loaded Modules + ModuleErrorBoundary + lazyWithRetry"]
        Exec["src/services/erpTransactionExecutor.ts<br/>Fail-Closed Guard · Idempotency · Offline Routing"]
        DBRouter["src/lib/databaseRouter.ts<br/>Single-Provider Isolation & Blocked Attempt Counter"]
        IDB[("IndexedDB: TextilePOS_Enterprise_DB (v1)<br/>keyval · images · offline_queue")]
    end

    subgraph Server["Express 4 API Server · server.ts (Port 3000)"]
        direction TB
        SecMW["OWASP Headers (CSP/HSTS/XFO) · 25mb JSON Limit<br/>CSRF Origin/X-Requested-With Guard · Redis/Memory RateLimiter"]
        Prov["systemProvisioningRoutes.ts (/api/system/*)<br/>Capabilities · Firebase Config Writer · Authority Lock"]
        AuthMod["erpAuth.ts + firestoreAuth.ts<br/>Scrypt Vault · HMAC Cookies · Live sessionVersion · Overrides"]
        CredStore["mysqlCredentialStore.ts<br/>AES-256-GCM Envelope + Separate HKDF Key"]
        ErpRoutes["erpRoutes.ts (5,748 LOC) · /api/erp/*<br/>Shared returnAndPaymentSecurity & saleSecurityEngine"]
        MySqlBridge["server.ts (/api/db/mysql/*)<br/>mysqlSecurityPolicy.ts · mysqlMigrations.ts · mysqlDomainWrites.ts"]
    end

    subgraph Storage["Authoritative Backend (STRICTLY ONE Active at a Time)"]
        direction LR
        FSAdmin["firestoreErpEngine.ts (4,343 LOC)<br/>Firebase Admin SDK · runTransaction()"]
        FS[("Cloud Firestore<br/>58 rule matchers · 47 hard locks<br/>/terminalSessions/{uid}")]
        MySQL[("MySQL 8.x / Cloud SQL (InnoDB)<br/>58 tables (56 allowlisted) · FOR UPDATE locks<br/>schema_migrations (001–011) · erp_bootstrap_state")]
    end

    Router --> RouterUI --> Ctx --> Exec
    Ctx <--> DBRouter
    Exec <--> IDB
    Router -->|"GET capabilities / POST activate"| Prov
    Prov <--> CredStore
    Exec -->|"Signed Cookie + X-Requested-With + IdempotencyKey"| SecMW
    SecMW --> AuthMod --> ErpRoutes
    SecMW --> MySqlBridge
    ErpRoutes -->|"When authority = firestore"| FSAdmin --> FS
    ErpRoutes -->|"When authority = mysql"| MySQL
    MySqlBridge --> MySQL
    CredStore -.->|"Decrypted on demand"| MySQL
    Ctx -->|"Authenticated Read Sync + Safe Catalog"| FS
```

### The 5-Tier Authority Resolution Ladder (`src/server/backendAuthorityStore.ts`)

`resolveSystemDatabaseState()` guarantees that **exactly zero or one** backend is ever active—never two simultaneously. The resolution order is strictly deterministic:

| Priority | Condition Evaluated | Resulting State |
| :---: | :--- | :--- |
| **0** | `ERP_AUTHORITATIVE_BACKEND` is set to an invalid value (not `mysql` or `firestore`) | `configError` set; server rejects backend operations (`503 PRODUCTION_CONFIG_ERROR`) |
| **1** | Valid `ERP_AUTHORITATIVE_BACKEND` env lock (`"mysql"` or `"firestore"`) | **Hard lock**: overrides persisted file & UI; opposite backend requests return `409 AUTHORITATIVE_BACKEND_MISMATCH` |
| **2** | Persisted `data/erp-authority.json` exists | Uses persisted backend **only if its underlying config still exists**: <br>• `firestore` + `!firebaseConfigured` → resets to `setupRequired: true` <br>• `mysql` + `!mysqlServerConfigured` → resets to `setupRequired: true` *(eliminating orphaned `MYSQL_SERVER_NOT_CONFIGURED` loops!)* |
| **3** | No persisted file; **only one** backend is configured | Auto-selects the single configured backend (`firestore` or `mysql`), `setupRequired: false` |
| **4** | No persisted file; **both** Firebase and MySQL are configured | `conflict: true`, `effectiveAuthoritativeBackend: null` — forces explicit selection in the Setup Wizard |
| **5** | Neither backend is configured | `setupRequired: true` — server boots cleanly into the Database Setup Wizard |

Where:
```ts
mysqlServerConfigured =
  isMysqlServerEnvConfigured(env) ||
  (isSelfHostedDbConfigEnabled(env) && hasPersistedEncryptedMysqlCredentials({ env, ... }));
```

### Mutual Exclusivity & Controlled Cutover Rules
- `POST /api/system/activate-backend` enforces:
  - Target must be strictly `"mysql"` or `"firestore"`.
  - If `ERP_AUTHORITATIVE_BACKEND` locks the opposite engine → `409 AUTHORITATIVE_BACKEND_MISMATCH`.
  - If a persisted backend is already active and differs from target → requires **both** authenticated `role === 'super_admin'` (`403` otherwise) **and** `confirmCutover: true` (`409` otherwise).
  - Never switches on a failed MySQL connection test—authority is written **only after** `SELECT 1` succeeds and (when self-hosted without env vars) encrypted credentials succeed.
- Client-side `src/lib/databaseRouter.ts` mirrors this rule with `blockedAttemptsCount` telemetry so inactive providers are halted inside the browser too.

---

## 🔐 4. Self-Hosted Encrypted MySQL Credential Store

When deploying without pre-set `MYSQL_*` environment variables, administrators can enable full in-app MySQL provisioning via `ERP_SELF_HOSTED_DB_CONFIG=true` backed by `src/server/mysqlCredentialStore.ts`.

### Cryptographic Design & Separation of Concerns

| Property | Exact Implementation |
| :--- | :--- |
| **Cipher & Mode** | **AES-256-GCM** (authenticated encryption with integrity verification) |
| **Key Derivation** | **HKDF-SHA256** (`32` bytes derived from master key) |
| **HKDF Salt** | `razt-erp-mysql-credential-store-salt-v1` |
| **HKDF Info** | `razt-erp-mysql-aes-256-gcm-v1` |
| **GCM AAD** | `razt-erp-mysql-credentials-envelope-v1` (binds envelope context against tampering) |
| **IV** | Cryptographically random **12 bytes** (`crypto.randomBytes(12)`) per write |
| **Key Sources** | **Strictly separate** from ciphertext store: <br>1. `ERP_CREDENTIAL_ENCRYPTION_KEY` env var / secret manager (`>= 32` non-placeholder chars, `>= 6` distinct chars) <br>2. `ERP_CREDENTIAL_KEY_FILE` path on disk (must NOT equal `storePath`; otherwise `CREDENTIAL_KEY_SEPARATION_VIOLATION`) |
| **Storage Path** | `ERP_CREDENTIAL_STORE_PATH` or default `data/erp-mysql-credentials.enc.json` |
| **Write Safety** | Atomic `.tmp` file write → `fs.renameSync()` → `mode: 0o600` (directory `0o700`) |
| **JSON Envelope Shape** | `{ version: 1, algorithm: "aes-256-gcm", iv, authTag, ciphertext, updatedAt }` |
| **Transport Security Tag** | Decrypted credentials carry `source: 'self_hosted_encrypted_store'` — **NOT** `'server_env'` — so `MYSQL_ALLOW_PRIVATE_SERVER_HOST` SSRF bypass never applies to them; strict DNS pinning & TLS remain active! |

### Complete Credential Lifecycle (Never Leaked)
1. **Before Connecting**: `POST /api/system/activate-backend` checks `resolveCredentialStoreKey()` **before** opening a socket; missing/weak/co-located keys fail closed with `503` (`CREDENTIAL_ENCRYPTION_KEY_MISSING`, `CREDENTIAL_ENCRYPTION_KEY_WEAK`, or `CREDENTIAL_KEY_SEPARATION_VIOLATION`).
2. **Validate First**: Connects via `openPinnedMySqlConnection(cfg, { includeDatabase: false })`, runs `SELECT 1` and probes `USE \`<database>\``. Failures leave **neither** `erp-authority.json` **nor** `erp-mysql-credentials.enc.json` on disk.
3. **Encrypt & Persist Separately**: Writes encrypted envelope to `erp-mysql-credentials.enc.json` (`0o600`), then writes `{ authoritativeBackend: "mysql", selectedAt, updatedBy, source: "setup_wizard" }` to `erp-authority.json`.
4. **Browser Memory Wipe**: `DatabaseSetupWizardModal.tsx` immediately clears `password` and `bootstrapSecret` React state after submission. `sanitizeDatabaseConfigForStorage()` strips passwords before any storage write.
5. **Restart & Subsequent Requests**: On cold restart with zero `MYSQL_*` env vars and browser credentials cleared (`{ config: { activeProvider: 'mysql' } }`), `buildServerOwnedMysqlConfig()` decrypts credentials directly on the server. Wrong/missing keys return `null`, forcing `setupRequired: true` (fail-closed).
6. **Zero Exposure Guarantee**: Passwords, hosts, usernames, and keys never appear in `GET /api/system/capabilities`, `POST /api/system/activate-backend` responses, `erp-authority.json`, `localStorage`, IndexedDB, Firestore, or normal ERP tables.

---

## 🧭 5. All 18 Operational Modules & 25 Settings Tabs

Every workspace module is lazy-loaded inside `ModuleErrorBoundary` with chunk-retry recovery (`lazyWithRetry.ts`). Both modules and Settings tabs respect **11-Role RBAC** and **Feature Module Hiding**.

### 18 Workspace Modules (4 Functional Groups)

#### A. Counter, Sales & Workshop (4 Modules)
| Tab ID | Component(s) | Deep Feature Set |
| :--- | :--- | :--- |
| `dashboard` | `RoleDashboard.tsx` + `ChequeDashboardWidget.tsx` | Role-scoped KPIs, **Executive Intelligence** & **Operations & Alerts** views, **Linked Cheque Manager Overview** (live cards & quick links jumping straight to matching Cheque Manager tab/filter), **MFD/EXP Expiry Alerts**, **Float Discrepancy Alerts**, **Security/Pricing Alerts**, click-to-origin deep linking into origin modals, and storefront visitor metrics — every section toggleable via **Settings → Dashboard & Widgets**. |
| `pos` | `PosTerminal.tsx` + 9 modals (`ShiftModal`, `ReturnExchangeModal`, `ReturnProductFromBillModal`, `AdditionalDiscountModal`, `BillTrackingModal`, `EditSaleModal`, `PosWebOffersModal`, `QuickEditPosHeadingModal`, `ReceiptPrintModal`) | Single-barcode multi-variety & Color/Size variant picker with per-variant `priceOptions`; live `Available = On Hand - Reserved` checks; promotional quantity rules; IndexedDB Held Bills; split tenders (`Cash`, `Card`, `UPI`, `Cheque`, `Credit`, `RV` vouchers); 3-tab Returns modal with anti-double-return invoice lock; thermal/A4/A5/WhatsApp bills; raw ESC/POS cash drawer kick & diagnostics. |
| `day_closing` | `DayClosingManager.tsx` | Blind cash denomination handover, shift locking, automatic `FloatDiscrepancyAlert` generation, and Super Admin closed Z-report reopening. |
| `tailoring` | `TailoringManager.tsx` | Customer measurement cards, store fabric SKU linking with live branch AVCO preview, ledger-backed cloth consumption (`DR 1220 Tailoring WIP / CR 1200 Inventory`), Master Tailor workflow stages, job-card printing, and WhatsApp ready alerts. |

#### B. Inventory, Logistics & Procurement (7 Modules)
| Tab ID | Component(s) | Deep Feature Set |
| :--- | :--- | :--- |
| `inventory` | `InventoryManager.tsx`, `EditFabricModal.tsx`, `BulkCsvManager.tsx`, `BulkImageManagerModal.tsx`, `PrePrintAdjusterModal.tsx`, `ProductDetailAuditModal.tsx`, `ProductImageUploader.tsx` | **6-Group + All-Fields Modals** across **38 base + N dynamic branch headers**, dynamic **"Columns (X/N)"** drawer, ledger-backed `adjustStockWithLedger`, `Avail / Rsv / Tr` badges, low-stock reorder queues, catalog fraud scans, and chronological **Product Audit Dossier** (`explainSkuStockBalance`). |
| `barcodes` | `BarcodePrinterManager.tsx` | 7 label presets (`50×25`, `60×40`, `100×60`, `A4 24-up`, custom mm), SVG Code-128 generator, raw **ZPL** (`generateZplScript`) & **TSPL** (`generateTsplScript`) hardware printing with error diagnostics, and permission-gated 10-letter Secret Cost Cipher (**5 built-in presets**). |
| `remnants` | `FabricRemnantsManager.tsx` | Converts bolt offcuts into clearance `REM-` SKUs with explicit `remnant` ledger movements and markdown pricing. |
| `transfers` | `StockTransferManager.tsx` | Full **Stock Transfer Note (`STN`)** lifecycle (`Packed → Loaded → In Transit → Handing Over → Received`), origin dispatch (`DR 1210 In Transit / CR 1200 Inventory`), destination shortage reconciliation (`DR 5100 Shrinkage`), and Gate Passes. |
| `vendors` | `VendorManager.tsx` | Suppliers, mills, and dual customer-vendors; purchase bills, vouchers, debit notes/RTV, payment reminders, date-range running ledgers, and mandatory **Backup-Before-Delete (`CSV` + `JSON`)**. |
| `purchase_orders` | `InwardPOManager.tsx` | Unified **RFQ → Supplier Quotation → PO** with unreceived meter tracking, pre-populated **GRN** receiving (`buildGrnItemsFromPo`), **Supplier Bills & 3-Way Match** (`matched` vs `variance_hold` + Manager PIN override), and **Payment Allocations** across open bills. |
| `wholesale` | `WholesaleManager.tsx` | Bulk B2B consignments with MOQ enforcement, negotiated pricing, LR/transporter dispatch tracking, tax invoices, and waybills. |

#### C. Finance, Accounting & Analytics (4 Modules)
| Tab ID | Component(s) | Exact Sub-Tabs / Workspaces |
| :--- | :--- | :--- |
| `accounting` | `AccountingDashboard.tsx` + `ChequeManagerPanel.tsx` | **9 Sub-Tabs**: `customers` (Khata/AR), `sales`, `purchases`, `cheques` (**Full Cheque Manager**: 6 sub-tabs — Dashboard, Searchable Register w/ bulk actions & live duplicate warnings, Alarm-Style Recurring Reminders & expiry auto-alerts, Parties Directory w/ saved banks, 12 non-accounting Reports + printable A4 Deposit Slips/Handover Receipts + image/PDF attachments, and daily Safety & Backups; own vs. 3rd-party cheques, Pass On/Endorse, Return to Hand w/ supplier reversal, full status history), `cashflow` (Cash Drawer & Bank/OD), `expenses` (Petty Cash Vouchers), `handexchange`, `reports`, and **`gl`** (23-Account COA, Journals, Trial Balance, P&L, Balance Sheet, Fiscal Period Close, AR/AP Reconciliation). |
| `credit_ledger` | `CustomerCreditLedger.tsx` | Customer Khata reconciled directly to `GL 1100`, branch credit limits, overdue aging, multi-mode repayments, and WhatsApp reminders. |
| `reports` | `SalesReports.tsx` | **6 Printable/CSV Tabs**: `sales_tax` (Authoritative CGST/SGST Line-Item Schedule), `party_balances`, `inventory_stock`, `dead_stock`, `by_vendor`, and `by_staff`. *(Plus Customer/Supplier Statements, Sales, Expense, Sale Return, Inventory, Purchase, Product Movement & Profit and Loss exports in Analytics/Reports.)* |
| `analyse` | `AnalyseDashboard.tsx` + `OperationsPulsePanel`, `PeakTimeAnalyticsPanel`, `WebVisitorsAnalyticsPanel` | **10 BI Workspaces**: `pnl` (P&L & Financial Velocity), `peak_time` (Peak Hours & Days), `web_visitors` (Search Demand & Funnel), `products` (SKU Matrix/Categories/Weaves), `inventory_velocity` (Dead Stock & Reorder), `customers` (Cohorts & Credit), `vendors` (Retail & Sell-Through), `staff` (Productivity & Margins), `operations` (All Operations Pulse), and **`alerts`** (Alerts & Risk Audit DB). |

#### D. Storefront, Messaging & System Administration (3 Modules)
| Tab ID | Component(s) | Deep Feature Set |
| :--- | :--- | :--- |
| `storefront` | `CustomerStorefront.tsx` | Public catalog (`/`, `/store`), live branch availability, Flash Web Offers, **Express Storefront Order** (`buildStorefrontOrder`), live branch chat (`24h TTL`), and dwell-time analytics (staff previews excluded). |
| `whatsapp` | `WhatsAppCenter.tsx` | **WhatsApp Marketing & Automated CRM Hub**: 3-tab center covering (1) **Message Stream & Outbox** (live delivery logs + persistent offline reconnect queue with auto-flush on `online`), (2) **Marketing Campaigns** (audience segmentation: All, VIP Loyalty, Overdue Credit, Dormant 30d, Tailoring, Wholesale, City filter, template preview & batch dispatch), and (3) **Automated CRM Alerts** (configurable rules with cooldown deduplication across overdue credit, cheques due/bounced, tailoring ready & supplier payment reminders). |
| `settings` | `SettingsManager.tsx` | **25 RBAC-Gated Settings Tabs** across 5 groups (listed verbatim below). |

### All 25 Settings Tabs (Across 5 Groups)

| Group | Tab ID | Title | Key Controls |
| :--- | :--- | :--- | :--- |
| **1. Store & Multi-Branch** | `company` | Global Organization | Enterprise name, GSTIN/PAN, address, phone, currency (**60 currencies**), tax mode |
| | `locations` | Branch Settings | Multi-branch outlets, custom receipt prefixes, state GST codes, branch phones, `email`, `managerName`, and `branchSettings` JSON (persisted directly in MySQL `locations` table) |
| | `inter_branch_clearing` | Inter-Branch Clearing | Cross-branch return clearing accounts & settlement balances |
| | `web_customizer` | Web Page Customizer | Storefront hero, banners, web offers, theme colors & sections |
| **2. POS & Billing Registers** | `pos_rules` | POS Terminal & Heading | Heading marquee, tax-inclusive toggle, price floor, expiry lookahead, cheque alert threshold |
| | `pos_terminals` | POS Terminals | Register counters, opening floats & shift synchronization |
| | `feature_modules` | Feature Modules | Toggle 6 optional modules (tailoring, remnants, cheques, hand exchange, petty cash, bill tracking) |
| | `dashboard_settings` | Dashboard & Widgets | Toggle default landing view, Executive/Operations switcher, BI tabs, KPI cards, alert centers, role workspaces, storefront traffic, module directory & individual Cheque Overview cards (fail-closed `503` schema guard; persisted in MySQL `store_settings.settingsJson` / Firestore with non-admin operational projection) |
| | `loyalty` | Customer Loyalty | Points accrual, Silver/Gold/Platinum tiers, redemption rules, walk-in phone policy |
| | `branch_chat` | Branch Cashier Chat | Storefront live inquiry settings & `24h TTL` auto-delete policy |
| **3. Receipts, Printing & Hardware** | `invoice` | Invoicing & Receipt Paper | `80mm`/`58mm`/`A4`/`A5` layouts, `branchcodeyymmddxxx` series, RV voucher format, **31 customizable receipt lines** |
| | `receipt_fonts` | Receipt Fonts & Uploads | Upload custom `.ttf`/`.woff`/`.woff2` brand fonts; control heading weights & sizes |
| | `printers` | Common Printers | Profiles for Epson TM-T88, Star TSP143, Xprinter POS58, Zebra ZD220, TSC TE244 + RJ11 drawer kick |
| | `barcodes` | Barcode & Price Cipher | 0–9 digit cipher encoding, repeat rules, Zebra ZPL / TSC TSPL formatting |
| | `logos` | Brand & Printer Logos | Dashboard logo + monochrome thermal printer logo |
| **4. Catalogs, Banking & Automation** | `categories` | Master Catalogue Settings | **13 editable master catalogs** (billing counters, weaves, tax slabs, units, finishes, payment modes, etc.) |
| | `inventory_fields` | Product Form Visibility | Default visibility & locks across all 38 base + dynamic branch headers |
| | `banks` | Bank Accounts & Ledger | Current/overdraft accounts, UPI QR, cheque clearing & reconciliation |
| | `bulk_images` | Bulk Image Upload | Auto-match photos by exact Name, SKU, or Barcode with WebP optimization (`imageMatchingEngine.ts`) |
| | `whatsapp` | WhatsApp Automation | Multi-provider API gateway (`wa.me` Web Links, Meta Cloud API v21.0 with version validation, Twilio WhatsApp Business, SSRF-checked Custom HTTPS Webhook with custom HMAC header), server-vaulted tokens (`whatsapp_provider_secrets`), fail-closed `503` schema checks, live test dispatch, quiet hours, rate throttling, transient HTTP 502/503/504 offline auto-queue, `autoRunCrmOnLoad`, VIP loyalty & win-back CRM toggles with exact `cooldownHours`, and 9-template studio (`WhatsAppSettingsTab.tsx`, deep-linked from Hub) |
| **5. Security, Cloud & System** | `access_control` | Admin Controls & Roles | 11-Role RBAC matrix (`rolePermissions` & `roleModuleFeatures` persisted authoritatively to MySQL `store_settings.settingsJson`), staff accounts, password/PIN resets (`sessionVersion` bump) & 42-col field matrix |
| | `offline_storage` | Offline & IndexedDB | Multi-GB vault inspection, queue retry/conflict resolution & cache health |
| | `database_migration` | Database Migration | Authority monitor, SQL dump export, Firestore rules copy button, push-migration, Launch Setup Wizard |
| | `backup` | Backup, Export & Reset | Authoritative v2.7 JSON backup export & restore (MySQL, Cloud Firestore, or local storage) with credential redaction, preview modal, pre-restore safety download, Merge/Replace modes, audit logging & Super Admin operational wipe |
| | `dummy_admin` | Dummy Admin & Masking | Audit-mode decoy profile & selective visibility (`4–5 of 10` staging queue review) |

---

## 📋 6. Catalog Field Governance (38 Base + Dynamic Branches)

`src/utils/inventoryFieldConfig.ts` aligns manual product creation/editing **1-to-1** with bulk CSV import/export headers (`getProductCsvColumnSpecs`). With 4 default branches (`MAIN`, `WAREHOUSE`, `BOUTIQUE`, `OUTLET`), this totals **42 exact columns**.

### All 6 Form Groups & Every Field Key

| Group | Fields | Keys (`*` = Sensitive, `†` = Required) |
| :--- | :---: | :--- |
| **1. Identity & Classification** | **9** | `Name`†, `Barcode`, `Code`, `ProductType`, `Category`, `Weave`, `Color`, `ColorHex`, `Size` |
| **2. Textile Specs & Dates** | **8** | `WidthInches`, `GSM`, `RollId`, `BatchNumber`, `DyeLotNumber`, `Unit`, `MfdDate`, `ExpiryDate` |
| **3. Pricing, Tax & Promos** | **8** | `CostPrice`*, `RetailPrice`, `WholesalePrice`*, `MinWholesaleQty`, `TaxRatePercent`, `HSNCode`, `DiscountType`, `DiscountValue` |
| **4. Branch Stock & Alerts** | **2 + `N`** | `Quantity`, `MinStockAlert`, plus dynamic **`Stock_<BRANCH_CODE>`** inserted immediately after `MinStockAlert` |
| **5. Sourcing & Mill Billing** | **6** | `SourceType`, `SupplierName`, `PurchaseBillRef`, `PaymentStatus`*, `PaymentMethod`*, `LoomNumber` |
| **6. Variants, Multi-Price & Notes** | **5** | `SameBarcodeMultiPrice`, `BarcodePriceVariants`, `MultiVariantEnabled`, `ColorSizeVariants`, `Notes` |

### 3-Layer Governance Cascade (`resolveEffectiveInventoryFields()`)
1. **Layer 1 — Role & Access Matrix (`roleInventoryFieldAccess`)**: Denying a group or field blocks visibility and prevents the operator from toggling it ON (`super_admin` always permitted; `CostPrice` also checks `canSeeCostPrice`).
2. **Layer 2 — Global Visibility Defaults (`inventoryFieldVisibility.hiddenFields`)**: Organization-wide defaults configured under Settings → Product Form Visibility.
3. **Layer 3 — Per-Form Operator Toggle (`formOverrides`)**: Permitted non-required headers can be toggled ON/OFF live inside the Manual Add/Edit modal without changing global defaults. `Name` is permanently required and cannot be hidden.

---

## ⚙️ 7. Pure ERP Domain Engines (`src/erp/`)

All 12 modules under `src/erp/` are pure, deterministic TypeScript engines shared between client orchestrators and trusted server routes.

### 7.1 Complete Module Map (`src/erp/`)

| Engine File | Core Exported Functions & Responsibility |
| :--- | :--- |
| `accountingEngine.ts` | `buildDefaultChartOfAccounts`, `buildDefaultFiscalPeriod`, `findAccountByControl`, `validateJournalBalance`, `postBalancedJournalEntry`, `buildPosSaleJournalInput`, `buildSaleVoidJournalInput`, `buildReturnJournalInput`, `buildCustomerPaymentJournalInput`, `buildGrnJournalInput`, `buildSupplierInvoiceJournalInput`, `buildSupplierPaymentJournalInput`, `buildCashExpenseJournalInput`, `buildStockTransferDispatchJournalInput`, `buildStockTransferReceiptJournalInput`, `buildTailoringConsumptionJournalInput`, `computeTrialBalance`, `computeIncomeStatementFromGl`, `computeBalanceSheetFromGl`, `buildPeriodClosingJournalInput`, `reconcileArApSubledgersWithGl` |
| `stockLedgerEngine.ts` | `makeStockBalanceId`, `computeAvailableQty`, `applyStockMovement`, `updateStockReservation`, `getBranchStockSummary`, `explainSkuStockBalance`, `deriveLegacyStockByLocation` |
| `erpOrchestrator.ts` | Coordinates Stock Ledger + GL + Subledgers + Audit for all **13 domain commands**: `orchestrateSaleErpEffects`, `orchestrateSaleVoidErpEffects`, `orchestrateReturnErpEffects`, `orchestrateGrnErpEffects`, `orchestrateTransferDispatchErpEffects`, `orchestrateTransferReceiptErpEffects`, `orchestrateTailoringConsumptionErpEffects`, `orchestrateManualStockAdjustmentErpEffects`, `orchestrateCashExpenseErpEffects`, `orchestrateCustomerPaymentErpEffects`, `orchestrateChequeStatusErpEffects`, `orchestrateSupplierInvoiceErpEffects`, `orchestrateSupplierPaymentErpEffects` |
| `canonicalContracts.ts` | `normalizeSaleLineItem`, `validateSalePayloadPreLedger`, `normalizeGrnLineItem`, `normalizeTransferLineItem`, `normalizeTailoringOrderConsumption` |
| `purchasingEngine.ts` | `normalizeLegacyPurchaseOrders`, `buildGrnItemsFromPo`, `buildPoFromQuotation`, `evaluateThreeWayMatch`, `allocatePaymentAcrossSupplierInvoices` |
| `taxEngine.ts` | `computeAuthoritativeLineTax`, `buildSaleTaxBreakdownFromLines`, `aggregateAuthoritativeTaxSchedule` |
| `warehouseEngine.ts` | `getDefaultWarehouseId`, `buildDefaultWarehouseHierarchy`, `resolveWarehouseNodePath` |
| `pricingAndReplenishmentEngine.ts` | `evaluatePromotionalPricing`, `generateReplenishmentSuggestions`, `buildStorefrontOrder` |
| `offlineSyncEngine.ts` | `generateIdempotencyKey`, `createOfflineQueueEnvelope`, `processTransactionalOfflineQueue` |
| `auditEngine.ts` | `buildImmutableAuditEvent`, `redactStaffCredentials`, `hashSecretClientSafe`, `verifySecretAgainstHash` |
| `migrationBackfillEngine.ts` | `buildNonDestructiveErpBackfill`, `generateCompleteErpSqlDump`, `verifyErpMigrationIntegrity` |
| `integrityChecker.ts` | `runErpIntegrityCheck` (12 automated invariants) |

### 7.2 Complete 23-Account Locked Chart of Accounts (`accountingEngine.ts`)

Every system account carries `id: "coa_<code>"`, `isSystemLocked: true`, and `active: true`:

| Code | Account Name | Classification | Control Type | Normal Bal | Control Acct |
| :---: | :--- | :--- | :--- | :---: | :---: |
| `1010` | Cash on Hand (POS Register) | `asset` | `cash` | `debit` | Yes |
| `1020` | Bank Accounts | `asset` | `bank` | `debit` | Yes |
| `1030` | Cheques in Hand / Clearing | `asset` | `cheque_clearing` | `debit` | No |
| `1100` | Accounts Receivable (AR Control) | `asset` | `ar` | `debit` | Yes |
| `1200` | Inventory Asset | `asset` | `inventory` | `debit` | Yes |
| `1210` | Inventory In Transit | `asset` | `inventory_in_transit` | `debit` | No |
| `1220` | Tailoring Work-in-Progress | `asset` | `tailoring_wip` | `debit` | No |
| `1300` | Input Tax / GST Recoverable | `asset` | `input_tax` | `debit` | No |
| `2010` | Accounts Payable (AP Control) | `liability` | `ap` | `credit` | Yes |
| `2020` | Goods Received Not Invoiced (GRNI) | `liability` | `grni` | `credit` | Yes |
| `2100` | Customer Return Voucher Liability | `liability` | `voucher_liability` | `credit` | No |
| `2200` | Sales Tax / GST Output Payable | `liability` | `output_tax` | `credit` | Yes |
| `3100` | Retained Earnings | `equity` | `retained_earnings` | `credit` | Yes |
| `3999` | Opening Balance Equity | `equity` | `opening_balance_equity` | `credit` | No |
| `4010` | Retail Fabric & Garment Sales | `revenue` | `sales_revenue` | `credit` | No |
| `4020` | Wholesale B2B Sales | `revenue` | `wholesale_revenue` | `credit` | No |
| `4030` | Tailoring & Stitching Revenue | `revenue` | `tailoring_revenue` | `credit` | No |
| `4100` | Sales Discounts (Contra Revenue) | `revenue` | `sales_discount` | `debit` | No |
| `4110` | Sales Returns & Allowances (Contra Revenue) | `revenue` | `sales_return` | `debit` | No |
| `5010` | Cost of Goods Sold (COGS) | `cogs` | `cogs` | `debit` | No |
| `5020` | Tailoring Material & Job Cost | `cogs` | `tailoring_cost` | `debit` | No |
| `5100` | Inventory Shrinkage & Damage Loss | `expense` | `shrinkage_damage` | `debit` | No |
| `6010` | Operating & Petty Cash Expenses | `expense` | `operating_expense` | `debit` | No |

### 7.3 Exact Double-Entry Journal Posting Matrix

Every posting validates **>= 2 non-zero lines**, **non-negative debit/credit**, **no dual-sided line**, **balanced sum (`|DR - CR| <= 0.01`)**, **open Fiscal Period**, and **unique `idempotencyKey`**. Entry numbers follow `JE-YYYYMMDD-NNNNN`.

| Operation (`sourceModule`) | Idempotency Key | Debit (DR) | Credit (CR) |
| :--- | :--- | :--- | :--- |
| **POS Sale** (`pos_sale`) | `sale.idempotencyKey` or `je_sale_{id}` | `1010 Cash` (net of change), `1020 Bank` (card+UPI), `1030 Cheque`, `1100 AR`, `2100 Voucher`, `4100 Discounts` + **`5010 COGS`** | `4010 Sales Revenue` (gross ex-tax), `2200 Output Tax` (per slab rate) + **`1200 Inventory`** |
| **Sale Void** (`sale_void`) | `je_void_{id}` | Exact reversal: `4010`, `2200`, `1200` | Exact reversal: `1010`, `1020`, `1030`, `1100`, `2100`, `4100`, `5010` |
| **Return / Exchange** (`sale_return`) | `je_return_{id}` | `4110 Sales Returns`, `2200 Output Tax` (prop.) + **`1200 Inventory`** (restocked cost) | Refund mode (`1010`/`1020`/`1100`/`2100 Voucher`) + **`5010 COGS`** |
| **AR Payment** (`customer_payment`) | `je_ar_pay_{txId}` | `1010 Cash` / `1020 Bank` / `1030 Cheque` | `1100 AR Control` (tagged `partyType: 'customer'`) |
| **GRN Receipt** (`grn`) | `je_grn_{grnId}` | `1200 Inventory Asset` | `2020 GRNI` (tagged `partyType: 'supplier'`) |
| **Supplier Invoice** (`supplier_invoice`) | `je_sup_inv_{invId}` | `2020 GRNI` (if linked to GRN, else `1200`), `1300 Input Tax` | `2010 AP Control` (grand total, tagged `partyType: 'supplier'`) |
| **Supplier Payment** (`supplier_payment`) | `je_ap_pay_{txId}` | `2010 AP Control` (tagged `partyType: 'supplier'`) | `1010 Cash` / `1020 Bank` / `1030 Cheque` |
| **Cash Expense** (`cash_expense`) | `je_cash_exp_{txId}` | `6010 Operating Expenses` | `1010 Cash` or `1020 Bank` |
| **STN Dispatch** (`stock_transfer_out`) | `je_stn_out_{stnId}` | `1210 Inventory In Transit` | `1200 Inventory Asset` |
| **STN Receipt** (`stock_transfer_in`) | `je_stn_in_{stnId}` | `1200 Inventory` (dest.), `5100 Shrinkage` (shortage cost) | `1210 Inventory In Transit` (origin full cost) |
| **Tailoring Consume** (`tailoring_consumption`) | `je_tlr_cons_{orderId}` | `1220 Tailoring WIP` | `1200 Inventory Asset` |
| **Period Close** | — | Zeroes revenue accounts | Zeroes COGS/expenses; net profit/loss → **`3100 Retained Earnings`** |

### 7.4 Stock Ledger, AVCO Math & Strict Costing (`stockLedgerEngine.ts`)

- **Composite Balance ID**: `${fabricId}__${variantId || 'base'}__${warehouseLocationId}`
- **Movement ID / Number**: `STK-YYYYMMDD-NNNNN` (append-only, zero updates/deletes)
- **Precision**: Quantities rounded to **4 decimals** (`1e4`); monetary values rounded to **2 decimals** (`1e2`).
- **Available Stock Formula**: `availableQty = max(0, onHandQty - reservedQty)`
- **Inbound AVCO Recalculation (`delta > 0`)**:
  ```ts
  if (prevOnHand <= 0) {
    newAvgCost = incomingCost;
  } else if (nextOnHand > 0) {
    newAvgCost = roundMoney((prevOnHand * prevAvgCost + delta * incomingCost) / nextOnHand);
  }
  ```
- **Outbound Locking (`delta < 0`)**: `unitCostAtEvent = prevAvgCost`, `newAvgCost = prevAvgCost`. Writes an `InventoryCostSnapshot` (`csnap_*`) whenever `avgUnitCost` changes by `> 0.001` or on `opening_stock`.
- **Strict Costing Policy**: `fallbackCostPrice` is accepted **only** for `movementType === 'opening_stock'` or `referenceDocType` in `['erp_migration', 'opening_backfill', 'initial_stock_seeding']`. Normal costed movements (`sale`, `return`, `transfer_out`, `transfer_in`, `stock_adjustment`, `damage`, `tailoring_consumption`) throw `MISSING_COST_DATA` if `avgUnitCost <= 0` (outbound) or incoming cost & existing avg are both `<= 0` (inbound).
- **Available Stock Gate**: Outbound movements throw `INSUFFICIENT_AVAILABLE_STOCK` when `|delta| > prevAvailable + 0.0001` unless `allowNegativeStock` is explicitly set.

### 7.5 5-Level Warehouse Hierarchy (`warehouseEngine.ts`)

Generated deterministically per branch by `buildDefaultWarehouseHierarchy()`:
```
Company (wh_company_root / COMP)
 └── Branch (wh_branch_{locId})
      └── Main Warehouse (wh_main_{locId} / {CODE}-MW)
           ├── Showroom Floor (wh_{locId}_showroom / {CODE}-SHW)   ← default POS deduction bin
           ├── Back Store     (wh_{locId}_back_store / {CODE}-BST)
           │    └── Rack A · Shelf 1 (wh_{locId}_rack_a_s1 / {CODE}-RA-S1)  ← zone/bin level
           ├── Damaged        (wh_{locId}_damaged / {CODE}-DMG)
           ├── Returns        (wh_{locId}_returns / {CODE}-RET)
           ├── Quarantine     (wh_{locId}_quarantine / {CODE}-QRN)
           ├── Reserved       (wh_{locId}_reserved / {CODE}-RSV)
           └── In Transit     (wh_{locId}_in_transit / {CODE}-TRN)
```

### 7.6 Purchasing, 3-Way Match & Tax Engines
- **3-Way Match (`purchasingEngine.ts`)**: Compares every `SupplierInvoiceLine` against linked `GRN` accepted qty and `PO` `unitCostRate`:
  - Over-billing qty vs `acceptedMeters` adds `excess * billedUnitCost` to `totalVariance`.
  - Price mismatch (`> 0.01`) adds `|billedUnitCost - poRate| * billedQty` to `totalVariance`.
  - Result: `'matched'` if `issues.length === 0 || totalVariance <= toleranceAmount` (default **`1.00`**), else `'variance_hold'` (requires Manager PIN override to post).
- **Payment Allocations (`allocatePaymentAcrossSupplierInvoices`)**: Sorts open invoices by `preferredInvoiceIds` first, then oldest `dueDate` (FIFO), updating `paidAmount`, `balanceDue`, `status` (`partially_paid` / `paid`), and returning any `unappliedCreditAmount`.
- **Line-Item Tax (`taxEngine.ts`)**: Supports both **tax-exclusive** (`tax = taxable * rate / 100`) and **tax-inclusive** (`taxable = net / (1 + rate / 100)`, `tax = net - taxable`) math. `aggregateAuthoritativeTaxSchedule()` splits output tax cleanly into `cgstAmount = round(tax / 2)` and `sgstAmount = round(tax - cgst)` and adjusts for standalone returns.

### 7.7 Offline Sync & Idempotency Queue (`offlineSyncEngine.ts`)
- **Key Format**: `idem_${actionType}_${entityId}_${uuid}`
- **13 Supported `actionType` Handlers**: `sale`, `return`, `customer_credit_payment`, `stock_adjustment`, `stock_transfer`, `po_receive`, `tailoring_consume`, `cash_transaction`, `customer_add`, `stock_update`, `customer_credit`, `shift_record`, `general`.
- **Lifecycle**: `pending` → `syncing` → dropped on `applied` or `duplicate_ignored` (tracked in `newIdempotencyRecords`); flagged `conflict` (waits for manual resolution); retries up to `maxRetries = 5` before marking `failed`.

### 7.8 All 12 Automated Integrity Invariants (`integrityChecker.ts`)

Callable live via `POST /api/erp/integrity-check` against either MySQL or Admin Firestore:

| ID | Code | Exact Formula / Rule | Severity Thresholds |
| :---: | :--- | :--- | :--- |
| `inv_01` | `GL_DOUBLE_ENTRY_BALANCE` | Every posted JE + global Trial Balance `\|DR - CR\|` | `CRITICAL` if any JE diff `> 0.02`, line-sum diff `> 0.05`, or TB diff `> 0.05` |
| `inv_02` | `BALANCE_SHEET_EQUATION` | `Assets === Liabilities + Equity (+ Net Profit)` | `CRITICAL` if `!bs.isBalanced` |
| `inv_03` | `GL_LINES_REFERENTIAL_INTEGRITY` | Every `journal_line.journalEntryId` exists in `journal_entries` | `CRITICAL` if any orphan line exists |
| `inv_04` | `SKU_MOVEMENT_RECONCILIATION` | Every SKU/branch `stock_balances` matches chronological replay of `stock_movements` | `CRITICAL` if `!trace.isReconciled` |
| `inv_05` | `STOCK_BALANCE_MATH_CONSISTENCY` | `availableQty === max(0, onHand - reserved)`; `reserved >= 0`, `inTransit >= 0` | `CRITICAL` if diff `> 0.01` or `< -0.001` |
| `inv_06` | `NEGATIVE_STOCK_POLICY` | Checks `onHandQty < -0.0001` | `CRITICAL` if negative disallowed; `WARNING` if allowed |
| `inv_07` | `INVENTORY_GL_1200_PARITY` | `Σ(onHandQty * avgUnitCost)` vs `GL 1200` balance | `PASS <= 0.50` · `WARNING <= 5.00` · `CRITICAL > 5.00` |
| `inv_08` | `IN_TRANSIT_TRANSFER_PARITY` | `Σ(inTransitQty * avgUnitCost)` vs `GL 1210` balance + checks stale unreceived STNs | `CRITICAL` if diff `> 0.50` · `WARNING` if active STNs in transit |
| `inv_09` | `AR_SUBLEDGER_1100_PARITY` | Customer credit subledger total vs `GL 1100` Control | `CRITICAL` if `!recon.arReconciled` |
| `inv_10` | `AP_SUBLEDGER_2010_PARITY` | Supplier payable subledger total vs `GL 2010` Control | `CRITICAL` if `!recon.apReconciled` |
| `inv_11` | `GRNI_AND_THREE_WAY_MATCH` | Zero duplicate active invoices per GRN; un-invoiced GRN sum vs `GL 2020` | `CRITICAL` on dup GRN invoice · `WARNING` if GRNI diff `> 5.00` |
| `inv_12` | `IDEMPOTENCY_AND_DUPLICATE_GUARDS` | Unique JE `idempotencyKey`, zero stuck `processing` locks, voided sales require `voidReason` (`>= 3` chars) | `CRITICAL` on dup key/unaudited void · `WARNING` on stuck lock |

---

## 🗄️ 8. Database Schemas, MySQL Policies & Firestore Rules

### 8.1 MySQL Security Policy Matrix (`src/utils/mysqlSecurityPolicy.ts`)

Every table access via `/api/db/mysql/*` passes through `authorizeMySqlOperation()` which mirrors `firestore.rules` and layers additional server-side restrictions:

- **56 `ALLOWED_MYSQL_TABLES`** (any table outside this set returns `400 DISALLOWED_TABLE`; identifiers must match `/^[a-zA-Z0-9_]{1,64}$/`).
- **33 `ATOMIC_ERP_ONLY_TABLES`** (generic `/api/db/mysql/mutate` returns `403 MUTATION_VIA_ATOMIC_ERP_ONLY`):
  `journal_entries`, `journal_lines`, `stock_balances`, `stock_movements`, `inventory_cost_snapshots`, `audit_events`, `sync_idempotency_keys`, `payment_allocations`, `sales`, `returns`, `return_vouchers`, `customer_credit_accounts`, `customer_credit_txs`, `supplier_invoices`, `supplier_transactions`, `goods_received_notes`, `purchase_orders`, `inward_purchase_orders`, `wholesale_orders`, `day_closing_reports`, `fabric_remnants`, `pricing_rules`, `warehouse_locations`, `bank_accounts`, `cash_transactions`, `pos_shifts`, `cheques`, `hand_exchanges`, `stock_transfer_notes`, `stock_transfers`, `inter_branch_settlements`, `staff_credentials_private`, `whatsapp_provider_secrets`.
  *(Additionally, updating `fabrics.stockByLocation` or authoritative financial/pricing/material fields directly via generic mutate is blocked with `403 MUTATION_VIA_ATOMIC_ERP_ONLY`.)*
- **7 `IMMUTABLE_LEDGER_TABLES`** (`UPDATE`/`DELETE` blocked with `403 IMMUTABLE_LEDGER`):
  `stock_movements`, `journal_entries`, `journal_lines`, `audit_events`, `activity_logs`, `sync_idempotency_keys`, `inventory_cost_snapshots`.
- **2 `PUBLIC_READ_TABLES`** (readable by unauthenticated storefront):
  `store_settings`, `locations`.
- **47 `BROAD_READ_DISABLED_TABLES`** (generic fetch returns `403 BROAD_TABLE_READ_DISABLED`; must use scoped `/api/erp/query/*` endpoints).
- **`staff_credentials_private` & `whatsapp_provider_secrets`**: Always return `403 CREDENTIAL_ISOLATED` on read endpoints and never appear in backups or `GET/POST /settings`.
- **Delete Tiers**: **15 `SUPER_ADMIN_DELETE_TABLES`**, **21 `MANAGER_DELETE_TABLES`**, plus `fabrics` allows `manager` or `inventory_manager`, and `branch_chats` allows any `staff`.
- **46 `OPERATIONAL_WIPE_MYSQL_TABLES`**: Cleared on Super Admin operational wipe while preserving `store_settings`, `locations`, `staff_users`, `staff_credentials_private`, `whatsapp_provider_secrets`, `chart_of_accounts`, `fiscal_periods`, `warehouse_locations`, and `pricing_rules`.
- **Dangerous SQL Blocklist (`isDangerousMigrationSql`)**: Rejects `INTO OUTFILE`, `INTO DUMPFILE`, `LOAD DATA LOCAL INFILE`, `LOAD_FILE`, `SHUTDOWN`, `GRANT ALL`, `REVOKE ALL`.

### 8.2 Server-Controlled Versioned MySQL Migrations (`src/server/mysqlMigrations.ts`)

Raw browser-supplied migration SQL is **blocked** in favor of idempotent server migrations tracked in `schema_migrations`:

| Version | Tables / Schema Changes Applied |
| :--- | :--- |
| **`migration_001`** | 10 core tables (`store_settings`, `locations`, `warehouse_locations`, `chart_of_accounts`, `fiscal_periods`, `fabrics`, `staff_users`, `staff_credentials_private`, `customers`, `suppliers`) + `schema_migrations`, `erp_bootstrap_state`, `terminal_sessions` |
| **`migration_002`** | 24 transactional/ledger tables (`stock_balances`, `stock_movements`, `inventory_cost_snapshots`, `journal_entries`, `journal_lines`, `sales`, `returns`, `return_vouchers`, `customer_credit_accounts`, `customer_credit_txs`, `goods_received_notes`, `inward_purchase_orders`, `supplier_invoices`, `supplier_transactions`, `payment_allocations`, `stock_transfer_notes`, `stock_transfers`, `inter_branch_settlements`, `tailoring_orders`, `cash_transactions`, `bank_accounts`, `cheques`, `hand_exchanges`, `audit_events`, `sync_idempotency_keys`) + `activity_logs`, `pos_shifts`, `system_alerts` |
| **`migration_003`** | Security hardening: `ALTER TABLE staff_users ADD COLUMN sessionVersion INT NOT NULL DEFAULT 1` and `ALTER TABLE sync_idempotency_keys ADD COLUMN resultPayload LONGTEXT` |
| **`migration_004`** | Full production column parity (void/shift/transfer/cash/ledger) + 11 operational tables (`pricing_rules`, `rfqs`, `supplier_quotations`, `fabric_remnants`, `branch_chats`, `storefront_orders`, `storefront_sessions`, `float_discrepancy_alerts`, `day_closing_reports`, `purchase_orders`, `wholesale_orders`) |
| **`migration_005`** | V19 Management Intelligence: nullable `saleChannel` dimension + analytics indexes on `sales`, `returns`, and `journal_entries` |
| **`migration_006`** | Full vendor/supplier profile column parity (`contactPerson`, `city`, `address`, `taxNumber`, `bankDetails`, `paymentTermsDays`, `notes`, `status`) |
| **`migration_007`** | Adds `settingsJson` column to `store_settings` so non-secret global store settings persist authoritatively in MySQL |
| **`migration_008`** | Full cheque lifecycle, 3rd-party endorsement, reminder, bank account metadata, hand exchange, and subledger column parity |
| **`migration_009`** | Cheque Manager extended fields: `branchName`, `accountReference`, `receivedOrIssuedDate`, `expectedDepositDate`, `isOwnCheque`, `originalOwnerName`, `originalOwnerAccount`, `isArchived`, `archivedAt`, `archivedBy`, `replacedByChequeId`, `reminderConfigJson`, `attachmentsJson` |
| **`migration_010`** | Full WhatsApp Marketing & Automated CRM schema (`whatsapp_notifications`, `whatsapp_campaigns`, `whatsapp_crm_rules`, `whatsapp_provider_secrets`), `supplier_payment_reminders`, `vendor_returns`, and full missing operational columns (`tailoring_orders`, `wholesale_orders`, `purchase_orders`, `fabric_remnants`, `storefront_sessions`, `system_alerts`, `float_discrepancy_alerts`, `branch_chats`, `rfqs`, `supplier_quotations`, `storefront_orders`) |
| **`migration_011`** | Branch custom settings & WhatsApp CRM precision columns: `locations` (`email`, `managerName`, `branchSettings JSON`), `whatsapp_notifications` (`referenceId VARCHAR(128)`), and `whatsapp_crm_rules` (`cooldownHours INT NOT NULL DEFAULT 48`) |

*(For direct manual import, [`database/razt_mysql_schema.sql`](./database/razt_mysql_schema.sql) contains all **58** MySQL 8.x InnoDB tables, all columns/constraints/indexes and `schema_migrations` seeds through `migration_011`, the **23 locked Chart of Accounts** rows, open `fiscal_periods`, and an optional `scrypt`-hashed temporary Super Admin seed in Section 6.)*

### 8.3 Zero-Trust Firestore Rules (`firestore.rules`)

`firestore.rules` contains **58 `match /` blocks** and **47 explicit `if false;` locks**:
- **Zero Client Access (`allow read, write: if false;`)**: `staffCredentialsPrivate` (stores per-user `passwordHash`, `pinHash`, and `credentialSalt`), `whatsappProviderSecrets` (server-only Meta/Twilio/Webhook tokens), plus default catch-all `/{document=**}`.
- **Server-Minted Sessions**: `terminalSessions/{authUid}` — readable only by owner UID or manager; `allow create, update, delete: if false`.
- **Append-Only Operational Activity Stream**: `activityLogs` — `allow update, delete: if false` and direct client creates require strict `actorId`/`actorRole`/branch checks; the app writes through `POST /api/erp/activity-logs/save` so actor identity, role, and branch scope are server-stamped.
- **Admin-Only Authoritative ERP Collections** (staff read where appropriate; **zero client create/update/delete**): `staffUsers`, `sales`, `returns`, `returnVouchers`, `customerCreditAccounts`, `customerCreditTxs`, `cashTransactions`, `cheques`, `handExchanges`, `inwardPurchaseOrders`, `goodsReceivedNotes`, `stockTransferNotes`, `stockTransfers`, `interBranchSettlements`, `supplierTransactions`, `supplierInvoices`, `paymentAllocations`, `chartOfAccounts`, `fiscalPeriods`, `journalEntries`, `journalLines`, `stockBalances`, `stockMovements`, `inventoryCostSnapshots`, `auditEvents`, `syncIdempotencyKeys`, `storefrontOrders`, `whatsAppNotifications`, `whatsAppCampaigns`, `whatsAppCrmRules`, `supplierPaymentReminders`, `vendorReturns` (WhatsApp/supplier collections routed through server API endpoints).
- **Validated Catalog & Operational Collections**: `storeSettings` (public read, `isSuperAdmin()` write), `fabrics` (public read, `isStaff()` validated write, `isManager() || inventory_manager` delete), `branchChats`, `storefrontSessions`, `systemAlerts` (strict schema checks & immutable fields), `returnVouchers` (immutable `voucherNumber`, `originLocationId`, `totalCreditAmount`).

---

## 🛡️ 9. Security, Cryptography, RBAC, SSRF & Rate Limiting

### 9.1 Exact 11-Role × 15-Action Matrix (`ROLE_PERMISSION_MATRIX` in `src/server/erpAuth.ts`)

| Role | `discount` | `price` | `refund` | `void` | `stock_adj` | `cash_op` | `sup_pay` | `credit_lim` | `user_mgmt` | `period_close` | `grn` | `stn_out` | `stn_in` | `tailor` | `journal` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `super_admin` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `branch_admin` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `store_manager` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — | — | ✅ | ✅ | ✅ | ✅ | — |
| `accountant` | — | — | — | — | — | ✅ | ✅ | ✅ | — | ✅ | — | — | — | — | ✅ |
| `inventory_manager` | — | — | — | — | ✅ | — | — | — | — | — | ✅ | ✅ | ✅ | — | — |
| `wholesale_manager` | ✅ | — | — | — | — | — | — | ✅ | — | — | — | — | — | — | — |
| `cashier` | — | — | — | — | — | ✅ | — | — | — | — | — | — | — | — | — |
| `cutting_master` | — | — | — | — | ✅ | — | — | — | — | — | — | — | — | ✅ | — |
| `tailor_master` | — | — | — | — | — | — | — | — | — | — | — | — | — | ✅ | — |
| `auditor` | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| `staff` | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### 9.2 Cryptographic & Session Hardening
- **Password & PIN Hashing (`hashSecretScrypt`)**: `crypto.scryptSync(secret, salt, 32)` with random 16-byte hex salt stored as `scrypt$<salt>$<hexDigest>` inside `staff_credentials_private` / `staffCredentialsPrivate`. Legacy `sha256$<salt>$<hex>` supported for verification only using `crypto.timingSafeEqual`. Plaintext comparison is strictly disabled.
- **Session Cookies**: Cookie `razt_erp_session` signed with **HMAC-SHA256** (`SESSION_SECRET`, **mandatory `>= 32` non-placeholder chars in production**; ephemeral in-memory dev secret only when `NODE_ENV !== 'production'`). Flags: `Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=86400`.
- **Live DB `sessionVersion` Revocation**: Updating password, PIN, role, branch, or active flag automatically increments `sessionVersion`. Every authoritative request re-reads the database user row and rejects mismatches with `401 SESSION_REVOKED`.
- **Single-Use Fail-Closed Manager Overrides**: `POST /api/auth/verify-override` issues a **2-minute** (`120s`) HMAC token strictly scoped to the approver's branch (no wildcard `'all'` for single-branch approvers) and bound to `{ overrideId, approverId, approverRole, action, branchId, requestedByStaffId, targetId, maxAmount }`. Consumption inserts `ovr_${overrideId}` into `sync_idempotency_keys` / `syncIdempotencyKeys` inside the active DB transaction—volatile in-memory fallback is forbidden in production (`OVERRIDE_PERSISTENCE_REQUIRED`).
- **One-Time Permanently Sealed Bootstrap**: Requires `ERP_BOOTSTRAP_ENABLED=true`, timing-safe match of `ERP_BOOTSTRAP_SECRET` (`>= 16` non-placeholder chars), AND uninitialized empty database (`staff_users`, `store_settings`, `sales`, `fabrics`, `audit_events`). Once used, writes `erp_bootstrap_state` (`id='singleton', completed=1`) / `systemSecurity/bootstrapState` so clearing `staff_users` can never reopen bootstrap.
- **Shared Server-Authoritative Security Parity (`src/server/returnAndPaymentSecurity.ts` & `src/server/saleSecurityEngine.ts`)**: Both MySQL (`src/server/erpRoutes.ts`) and Firestore (`src/server/firestoreErpEngine.ts`) invoke the exact same validation helpers so neither engine exposes a weaker alternate path:
  - **Sales**: Authoritative pricing, discounts, taxes, costs, and payment totals derived server-side.
  - **Returns (`validateAndBuildAuthoritativeReturn`)**: Locks original sale and prior returns `FOR UPDATE`, validates returned SKUs/quantities against historical state, handles `deferred_voucher` settlement parity, rejects inflated/foreign/voided/duplicate returns (`REFUND_EXCEEDS_ORIGINAL_SALE`, `RETURN_ITEM_NOT_IN_SALE`, `CUSTOMER_MISMATCH`, `SALE_NOT_RETURNABLE`, `SALE_ALREADY_FULLY_RETURNED`), and ignores forged client `restockCogs`, `issuedVoucher`, and `cashTx` payloads.
  - **Supplier Payments (`validateSupplierAllocationsAgainstLiveInvoices`, `validatePositiveMoneyAmount`)**: Enforces `AMOUNT_EXCEEDS_LIMIT`, locks the supplier row `FOR UPDATE`, and enforces invoice ownership **and** branch scope (`403 BRANCH_SCOPE_DENIED`) for both explicit allocations and FIFO auto-allocation.
  - **Customer Credit Payments**: Rejects silent overpayment (`400 OVERPAYMENT_NOT_ALLOWED`) when live balance exists and returns server-derived `creditTx` instead of echoing client input.
  - **Cash Expenses (`validateAndSanitizeCashTx`)**: Derives operator identity from the session and resolves `shiftId` from either `activeShift.id` or `cashTx.shiftId`, failing closed on invalid/closed shifts (`400 INVALID_SHIFT`, `409 SHIFT_CLOSED`) and nonexistent bank accounts (`404 BANK_ACCOUNT_NOT_FOUND`).
  - **Cheques**: Accepts `{ chequeId, newStatus }` without requiring client `cheque.locationId`, authorizes branch scope solely from the locked DB row, enforces strict state transitions (`409 INVALID_CHEQUE_TRANSITION`, `409 ALREADY_FINALIZED`), and rejects missing banks (`404 BANK_ACCOUNT_NOT_FOUND`).
  - **Canonical Idempotency & Strict Inserts**: Reusing an `idempotencyKey` with a modified payload fails with `409 IDEMPOTENCY_PAYLOAD_MISMATCH`. Zero executable `REPLACE INTO` statements remain in `src/server/`; `safeUpsertRow()` has been removed in favor of explicit `SELECT ... FOR UPDATE` + `INSERT`/`UPDATE` guards (`409 DUPLICATE_GRN`, `409 DUPLICATE_SUPPLIER_INVOICE`, `409 FISCAL_PERIOD_ALREADY_CLOSED`).

### 9.3 HTTP Security, SSRF/DNS Pinning & Rate Limiting
- **Express Security Headers (`server.ts`)**: `x-powered-by` disabled; strict `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `X-Permitted-Cross-Domain-Policies: none`, `X-Download-Options: noopen`.
- **JSON Limit & CSRF Guard**: `express.json({ limit: '25mb' })`; mutating `/api/*` requests carrying session cookies (without `Bearer` header) require CSRF header/origin validation (`X-Requested-With` / same-origin).
- **SSRF Firewall & DNS-Rebinding IP Pinning (`mysqlSecurityTransport.ts`)**:
  - Blocks hostnames: `localhost`, `ip6-localhost`, `ip6-loopback`, `*.localhost`, `*.local`, `*.internal`, `metadata.google.internal`, `*instance-data*`, and free-tier hosts blocking port `3306` (`infinityfree.com`, `epizy.com`, `byetcluster`, `rf.gd`, `000webhost`).
  - Blocks ports `< 1024`, `> 65535`, and forbidden ports: `20, 21, 22, 23, 25, 53, 80, 443, 110, 143, 445, 2375, 5000, 8080, 8443, 9200`.
  - Blocks resolved IPv4: `0/8`, `127/8`, `10/8`, `172.16/12`, `192.168/16`, `169.254/16` (cloud IMDS), `100.64/10` (CGNAT), `224/4` (multicast), `240/4`, and documentation blocks (`192.0.0/24`, `192.0.2/24`, `198.18/15`, `198.51.100/24`, `203.0.113/24`).
  - Blocks resolved IPv6: `::`, `::1`, IPv4-mapped `::ffff:*` (re-checked as IPv4), `fc00::/7` (ULA/AWS metadata), `fe80::/10`, `ff00::/8`, `2001:db8::/32`.
  - Connects directly to **`dest.pinnedIp`** while setting TLS `servername` and `checkServerIdentity` to **`dest.originalHost`** (`minVersion: 'TLSv1.2'`, `rejectUnauthorized: true` in production, `MYSQL_SSL_CA` support).
  - Private VPC endpoints (`MYSQL_ALLOW_PRIVATE_SERVER_HOST=true`) apply **strictly** to `source === 'server_env'`—never to browser or self-hosted encrypted configs.
- **Distributed Rate Limiter (`src/server/rateLimiter.ts`)**: Default **`60 req / 60s`**. Supports either `MemoryRateLimitStore` or a **zero-dependency custom TCP/TLS RESP `RedisRateLimitStore`** using atomic Lua (`INCR` + `PEXPIRE` + `PTTL`). Set `RATE_LIMIT_REQUIRE_REDIS=true` to fail closed (`503`) if Redis is unavailable across replicas. `X-Forwarded-For` is **ignored** unless `TRUST_PROXY` (`true`, hop count `1–10`, or explicit proxy IP allowlist) is configured.

### 9.4 Threat Model & Residual Risk
- **Host / Secret Compromise**: Access to the server process, `SESSION_SECRET`, `ERP_CREDENTIAL_ENCRYPTION_KEY`, `ERP_BOOTSTRAP_SECRET`, `MYSQL_*`, or GCP IAM (`roles/datastore.user`) bypasses app controls. Store secrets in a secret manager and disable `ERP_BOOTSTRAP_ENABLED` immediately after initial setup.
- **Unlocked POS Terminal / XSS**: Cookies are `HttpOnly`, yet an attacker controlling an active browser session can act with that user's live DB role until logout, expiry, or `sessionVersion` revocation.
- **Horizontal Scaling**: Memory rate limiting is per-process unless `REDIS_URL` is set.
- **Firestore Client Read Listeners**: Client read sync depends on deployed `firestore.rules` matching server updates in lockstep.

---

## 📡 10. Complete Server API Reference

All **45 HTTP routes** across `server.ts`, `src/server/systemProvisioningRoutes.ts`, and `src/server/erpRoutes.ts`:

<details open>
<summary><strong>System Provisioning & Authority Routes (<code>/api/system/*</code> — 4 routes)</strong></summary>

| Method | Path | Auth Gate | Behavior |
| :---: | :--- | :--- | :--- |
| `GET` | `/api/system/capabilities` | Public (non-sensitive) | Returns `environment`, `selfHostedDbConfigEnabled`, `selfHostedEncryptionConfigured`, `authoritativeBackendLock`, `persistedAuthoritativeBackend`, `effectiveAuthoritativeBackend`, `mysqlServerConfigured`, `firebaseConfigured`, `bootstrapEnabled`, `setupRequired`, `conflict`. Never leaks secrets/hosts/usernames. |
| `GET` | `/api/system/firebase-web-config` | Public | Serves validated public Firebase Web SDK config if configured (`{ configured, config }`). |
| `POST` | `/api/system/configure-firebase` | Setup / `super_admin` / Bootstrap | Validates JSON fields, atomically replaces `firebase-applet-config.json`, resets Admin SDK cache. Blocked (`409`) if locked to MySQL. |
| `POST` | `/api/system/activate-backend` | Setup / `super_admin` / Bootstrap | Validates Firebase or MySQL (`SELECT 1`); encrypts self-hosted creds via AES-256-GCM if needed; persists `erp-authority.json`. Switching backends requires `super_admin` + `confirmCutover: true`. |

</details>

<details>
<summary><strong>Authentication & Staff Vault Routes (<code>/api/auth/*</code> — 6 routes)</strong></summary>

| Method | Path | Auth Gate | Behavior |
| :---: | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public (Rate-Limited) | Verifies `scrypt` password/PIN against authoritative backend, syncs Firebase `/terminalSessions/{uid}` if `firebaseIdToken` passed, mints `HttpOnly` cookie + token. |
| `POST` | `/api/auth/terminal-session` | Credentials / Session / Bootstrap | Mints/binds server-authoritative Firestore `terminalSessions/{authUid}` doc & signed session token. |
| `POST` | `/api/auth/verify-override` | Approver Credentials | Checks approver `ROLE_PERMISSION_MATRIX` + branch scope, mints 2-min single-use HMAC override token. |
| `POST` | `/api/auth/staff-upsert` | `super_admin` / Sealed Bootstrap | Atomically writes sanitized `staff_users` + `scrypt` hashes in `staff_credentials_private`; auto-bumps `sessionVersion` on security changes; seals bootstrap if applicable. |
| `GET` | `/api/auth/session` | Signed Cookie / Bearer | Re-validates live DB session (`active` & `sessionVersion`). |
| `POST` | `/api/auth/logout` | Public | Clears `razt_erp_session` cookie. |

</details>

<details>
<summary><strong>Atomic ERP Transactional & Integrity Routes (<code>/api/erp/*</code> — 19 routes)</strong></summary>

| Method | Path | Purpose |
| :---: | :--- | :--- |
| `POST` | `/api/erp/sales/post` | Atomic sale: idempotency, override check, stock `FOR UPDATE`, AVCO cost snapshot, GL, AR/cash/voucher, audit |
| `POST` | `/api/erp/sales/void` | Atomic sale void with manager override, stock restore, full GL reversal & `voidReason` audit |
| `POST` | `/api/erp/returns/post` | Atomic return/exchange via `validateAndBuildAuthoritativeReturn()` (`FOR UPDATE`), `RV` voucher issuance, tax & COGS GL reversal |
| `POST` | `/api/erp/credit/payment` | Atomic customer Khata repayment (`DR Cash/Bank/Cheque`, `CR 1100 AR`), blocks overpayment (`400 OVERPAYMENT_NOT_ALLOWED`), returns server-derived `creditTx` |
| `POST` | `/api/erp/inventory/adjust` *(alias `/api/erp/stock/adjust`)* | Atomic stock adjustment/damage ledger movement & `GL 1200`/`5100` entry |
| `POST` | `/api/erp/transfers/dispatch` | Atomic STN dispatch (`DR 1210 In Transit / CR 1200 Inventory`) |
| `POST` | `/api/erp/transfers/receive` | Atomic STN receipt (`DR 1200 Dest + 5100 Shrinkage / CR 1210 In Transit`) |
| `POST` | `/api/erp/purchasing/grn` | Atomic GRN (`FOR UPDATE` duplicate guard `409`), PO balance update, branch AVCO recalculation, `DR 1200 / CR 2020 GRNI` |
| `POST` | `/api/erp/purchasing/invoice` | Atomic Supplier Bill (`FOR UPDATE` duplicate guard `409`) + 3-Way Match (`matched` / `variance_hold` + override), `DR 2020 + 1300 / CR 2010 AP` |
| `POST` | `/api/erp/purchasing/payment` | Atomic amount-capped & branch-scoped FIFO/explicit vendor payment allocation (`DR 2010 AP / CR Cash/Bank/Cheque`) |
| `POST` | `/api/erp/tailoring/consume` | Atomic store fabric consumption at branch AVCO (`DR 1220 WIP / CR 1200 Inventory`) |
| `POST` | `/api/erp/cash/expense` | Atomic petty cash/bank expense via `validateAndSanitizeCashTx()`; fails closed on missing/closed shift or missing bank |
| `POST` | `/api/erp/cheques/register` | Registers received/issued cheques (own or 3rd-party owner details, branch/account/dates, reminder config & attachments) with live duplicate guard |
| `POST` | `/api/erp/cheques/status` | Accepts `{ chequeId, newStatus }`; DB-locked branch check, strict state transitions (`pending`, `deposited`, `presented`, `on_hold`, `cleared`, `bounced`, `returned`, `replaced`, `cancelled`), and bank existence check (`404`) |
| `POST` | `/api/erp/cheques/endorse` | Atomically passes/endorses an In Hand received cheque (including `on_hold`) to a supplier with optional immediate payable deduction |
| `POST` | `/api/erp/cheques/return-to-hand` | Returns an endorsed cheque back to In Hand, reverses any applied supplier payable delta, and logs history (MySQL & Firestore parity) |
| `POST` | `/api/erp/cheques/bulk-status` | Bulk updates eligible cheques to `deposited`, `presented`, `on_hold`, or `pending` with RBAC & branch scoping |
| `POST` | `/api/erp/cheques/delete` | Branch-scoped cheque deletion/cleanup with safety guards |
| `POST` | `/api/erp/whatsapp/config/save` | `super_admin` saves WhatsApp API provider, rate limits, quiet hours & templates to `store_settings` / `storeSettings`, storing tokens in server-only `whatsapp_provider_secrets` / `whatsappProviderSecrets` with SSRF URL validation |
| `POST` | `/api/erp/whatsapp/test` | Live gateway dispatch probe across `wa_link`, Meta Cloud API, Twilio, or Custom HTTPS Webhook |
| `POST` | `/api/erp/whatsapp/send` | Single message dispatch (respecting quiet hours & per-minute rate limit) logging to `whatsapp_notifications` / `whatsAppNotifications` |
| `POST` | `/api/erp/whatsapp/campaign/launch` | Manager+ segmented bulk marketing campaign dispatch & log persistence (`whatsapp_campaigns`) |
| `POST` | `/api/erp/whatsapp/crm/run` | Automated CRM trigger execution with server-side cooldown deduplication across MySQL & Firestore |
| `POST` | `/api/erp/accounting/journal` | Manual balanced double-entry GL journal posting (`|DR - CR| <= 0.01`) |
| `POST` | `/api/erp/accounting/close-period` | Close fiscal period & transfer net profit/loss into `3100 Retained Earnings` (`409 FISCAL_PERIOD_ALREADY_CLOSED` on replay) |
| `POST` | `/api/erp/audit/event` | Append immutable audit event record |
| `POST` | `/api/erp/activity-logs/save` | Append-only operational activity log (server-stamps `actorId`, `operatorId`, `actorRole`, `operatorName`, and branch `locationId`; blocks overwrites & forged fields) |
| `POST` | `/api/erp/operational/commit` | Batched idempotent offline queue commit (`staffUsers` allows self-only `{ id, lastLogin }` updates; protected fields require `/api/auth/staff-upsert`; MySQL counterpart `/api/erp/mysql/operational/commit`) |
| `POST` | `/api/erp/integrity-check` | Live execution of all 12 ERP invariants (`inv_01`–`inv_12`) |

</details>

<details>
<summary><strong>Scoped ERP Read Endpoints (<code>/api/erp/query/*</code> & Public Analytics)</strong></summary>

Replaces blocked broad table dumps (`403 BROAD_TABLE_READ_DISABLED`) with role-checked, branch-scoped, field-projected, date-bounded, paginated queries returning `{ success, rows, ... }`:

| Endpoint | Allowed Roles / Field Projection |
| :--- | :--- |
| `POST /api/erp/query/sales` | `super_admin`, `branch_admin`, `store_manager`, `cashier`, `accountant`, `auditor`, `wholesale_manager` — strips `costPriceTotal` & `grossProfit` for `cashier` / `staff` |
| `POST /api/erp/query/ledger` | `super_admin`, `branch_admin`, `store_manager`, `accountant`, `auditor` — returns paged `journalEntries` + matched `journalLines` |
| `POST /api/erp/query/cash-treasury` | `super_admin`, `branch_admin`, `store_manager`, `accountant`, `auditor`, `cashier` |
| `POST /api/erp/query/customers` | Role-checked & branch-scoped customer & credit accounts |
| `POST /api/erp/query/suppliers` | Role-checked & branch-scoped suppliers, bills & allocations |
| `POST /api/erp/query/operations` | Role-checked & branch-scoped multi-module snapshot across 26 operational collections (tailoring, wholesale, POs, remnants, hand exchanges, RFQs, supplier quotations, supplier reminders, vendor returns, storefront orders/sessions, WhatsApp notifications/campaigns/CRM rules, etc.) |
| `POST /api/erp/query/audit-events` | Role-checked & date-bounded immutable audit log |
| `POST /api/erp/query/stock` | Branch-scoped `stock_balances` & `stock_movements` |
| `POST /api/erp/query/staff` | Sanitized staff directory (zero hashes/salts/passwords/PINs) |
| `POST /api/public/storefront-session` | Unauthenticated rate-limited storefront visitor session telemetry persistence for active MySQL/Firestore stores |

</details>

<details>
<summary><strong>Database Administration & Catalog Bridge (<code>/api/db/*</code> — 11 routes)</strong></summary>

| Method | Path | Behavior |
| :---: | :--- | :--- |
| `POST` | `/api/db/firestore/push-migration` | `super_admin` / bootstrap bulk migration & backup restore write via Firebase Admin SDK (expanded allowlist covering all operational collections) |
| `POST` | `/api/db/firestore/export-backup` | `super_admin` full Firestore backup export (redacts credentials & DB secrets) |
| `POST` | `/api/db/firestore/wipe-operational` | `super_admin` operational wipe + seals bootstrap state |
| `POST` | `/api/db/mysql/test` | SSRF-pinned MySQL server version & DB existence probe |
| `POST` | `/api/db/mysql/migrate-now` | Applies versioned `SERVER_MYSQL_MIGRATIONS` (`migration_001`–`010`, raw SQL rejected) |
| `POST` | `/api/db/mysql/export-backup` | `super_admin` full MySQL backup export (redacts credentials & WhatsApp secrets, unwraps JSON columns, excludes `staff_credentials_private` & `whatsapp_provider_secrets`) |
| `POST` | `/api/db/mysql/restore-backup` | `super_admin` transactional MySQL restore (`merge` or `replace` mode, preserves live DB credentials, WhatsApp secrets & active Super Admin, strips unsafe keys, logs `SYSTEM_BACKUP_RESTORED` audit event) |
| `POST` | `/api/db/mysql/mutate` | Allowlisted non-ledger catalog bridge (blocks 33 atomic-only & 7 immutable tables) |
| `POST` | `/api/db/mysql/fetch-table` | Allowlisted table read (blocks `staff_credentials_private`, `whatsapp_provider_secrets` & 47 broad-read-disabled tables) |
| `POST` | `/api/db/mysql/wipe-operational` | `super_admin` wipe of 46 operational tables + preserves admin & config + seals bootstrap |
| `GET` | `/api/db/mysql/:table` | Public/scoped table read helper (enforces `authorizeMySqlOperation`) |

</details>

---

## 💻 11. Client Layer, Offline Vault & Hardware Bridge

- **State & Persistence Architecture**:
  - `src/context/AppContext.tsx` (14,610 LOC): Reactive ERP state, branch switching, offline queue sync, tombstone filtering, real-time Firestore listeners, and audit logging.
  - `src/services/` (**12 orchestrators**): `accountingSubledgerService`, `authSessionService`, `erpTransactionExecutor`, `inventoryDomainService`, `inventoryTransferService`, `posSalesService`, `purchasingDomainService`, `purchasingLifecycleService`, `salesDomainService`, `syncDomainService`, `tailoringService`, `treasuryDomainService`.
  - `src/lib/` (**5 adapters**): `databaseRouter.ts`, `erpPersistence.ts`, `firebase.ts` (3,356 LOC), `firestoreErpTransactions.ts`, `mysqlAdapter.ts`.
- **IndexedDB Multi-GB Vault (`src/utils/indexedDBStorage.ts`)**: Database `TextilePOS_Enterprise_DB` (v`1`) with 3 object stores: `keyval` (held carts, cached collections), `images` (catalog media blobs), and `offline_queue` (persistent `OfflineQueueItem` envelopes).
- **Deletion Tombstones (`src/utils/deletionTombstones.ts`)**: Persisted in `localStorage` key `textile_deletion_tombstones`. Tracks deleted entity IDs, `pendingCloudDeletes`, and `confirmedCloudIds` so remote sync hydration never resurrects deleted SKUs, suppliers, or records.
- **Numbering Formats (`src/utils/invoiceNumberUtils.ts`)**:
  - Invoices: `<BRANCH_CODE><YY><MM><DD><NNN>` (3-digit zero-padded daily serial).
  - Return Vouchers: `<BRANCH_CODE>RV<YY><MM><DD><NNN>` (3-digit daily serial).
- **Hardware Bridge (`src/utils/hardwareBridge.ts`)**:
  - **WebUSB & WebSerial** device pairing (`pairUsbPrinter`, `pairSerialPrinter` default `9600` baud).
  - Raw ESC/POS receipt builder (`buildRawEscPosReceipt`), paper cut bytes (`getPaperCutBytes`), and RJ11 cash drawer kick (`pin2` / `pin5` via `getCashDrawerKickBytes` + `triggerCashDrawerKick`).
  - Raw thermal label scripts: **Zebra ZPL** (`generateZplScript`) and **TSC TSPL** (`generateTsplScript`) via `sendRawLabelPrinterCommand`.
- **Secret Cost Cipher Presets (`src/utils/printBarcodes.ts`)**: **5 built-in 10-letter digit ciphers** (`BLACKSMITH`, `GODHELPUSX`, `MONEYTALKS`, `PRAYTOJESU`, `CASHPROFIT`) with repeat-digit handling and `explainCipherEncoding()` diagnostics.
- **60 Built-in Currencies (`src/data/currencies.ts`)** & **100+ KB Print Document Generators** (`src/utils/printDocumentGenerators.ts`, `src/utils/printReceipt.ts`).

---

## 🚀 12. Environment Variables, Setup Paths & Live MySQL Tests

### Prerequisites
- **Node.js `20+` LTS** and **npm `9+`**
- Either a **Firebase project** (`(default)` Firestore + Anonymous Auth) **or** a **MySQL 8.x / Cloud SQL (InnoDB)** instance

### Complete `.env.example` Reference

| Variable | Default | Purpose & Production Requirement |
| :--- | :--- | :--- |
| `PORT` | `3000` | Express + Vite server port |
| `APP_URL` | — | Canonical deployed HTTPS URL (links, OAuth callbacks, API base) |
| `GEMINI_API_KEY` | — | Optional server-side Gemini API key (never exposed to browser) |
| `SESSION_SECRET` | *(dev ephemeral)* | **REQUIRED in production**: `>= 32` high-entropy non-placeholder chars (HMAC-SHA256) |
| `ERP_BOOTSTRAP_ENABLED` | `false` | One-time initial `usr_superadmin` setup gate (turn `false` immediately after sealing) |
| `ERP_BOOTSTRAP_SECRET` | — | Required (`>= 16` non-placeholder chars) when `ERP_BOOTSTRAP_ENABLED=true` |
| `ERP_AUTHORITATIVE_BACKEND` | *(unset)* | Optional hard lock (`mysql` or `firestore`). Rejects opposite backend (`409`). |
| `ERP_SELF_HOSTED_DB_CONFIG` | `false` | Enable `super_admin`/bootstrap MySQL provisioning through Setup Wizard UI |
| `ERP_CREDENTIAL_ENCRYPTION_KEY` | — | **REQUIRED** (`>= 32` chars) when `ERP_SELF_HOSTED_DB_CONFIG=true` without `MYSQL_*` env vars |
| `ERP_CREDENTIAL_KEY_FILE` | — | Alternative separate key file path (must differ from `ERP_CREDENTIAL_STORE_PATH`) |
| `ERP_CREDENTIAL_STORE_PATH` | `data/erp-mysql-credentials.enc.json` | Optional override for encrypted credential envelope file |
| `MYSQL_HOST` / `PORT` / `USER` / `PASSWORD` / `DATABASE` | `3306` / `textile_pos_erp` | Server-owned MySQL 8.x connection (all required together in production) |
| `MYSQL_SSL` | `true` | Enables TLS `minVersion: TLSv1.2`, `rejectUnauthorized: true` in production |
| `MYSQL_SSL_CA` / `MYSQL_SSL_CA_PATH` | — | Inline PEM string or path to trusted CA certificate |
| `MYSQL_ALLOW_PRIVATE_SERVER_HOST` | `false` | Allows private VPC IP **strictly** for `server_env` `MYSQL_HOST` (never client/encrypted store) |
| `REDIS_URL` | — | Optional `redis://` or `rediss://` URL for shared multi-instance rate limiting |
| `RATE_LIMIT_REQUIRE_REDIS` | `false` | Fail closed (`503`) if `REDIS_URL` is absent/down in production |
| `TRUST_PROXY` | `false` | `true`, hop count (`1–10`), or comma-separated trusted proxy IP allowlist for `X-Forwarded-For` |

### 3 Supported First-Time Setup Paths

- **Path A — Cloud Firestore (Recommended initial deploy, zero MySQL secrets needed)**
  See the complete standalone checklist in [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt). High-level sequence:
  1. **Prepare Firebase Console** — create a Firestore database in **Production mode** (default DB ID `(default)`), enable **Authentication → Sign-in method → Anonymous**, add your deployed domain under **Authentication → Settings → Authorized domains**, and publish `/firestore.rules` (lint locally with `npx eslint firestore.rules`).
  2. **Grant Server-Side Admin SDK IAM Access** — required for `/api/auth/staff-upsert`, `/api/erp/*`, `/api/erp/operational/commit`, and `/api/db/firestore/push-migration` (see exact Google Cloud Console steps immediately below; without this grant, writes fail with `503 FIRESTORE_ADMIN_IAM_REQUIRED` / `7 PERMISSION_DENIED`).
  3. **Connect `firebase-applet-config.json`** — either upload/paste your Firebase Web App JSON inside the in-app **Database Setup Wizard** (writes `firebase-applet-config.json` and locks `authoritativeBackend: "firestore"` in `data/erp-authority.json`) or copy `firebase-applet-config.example.json` to `firebase-applet-config.json` and restart.
  4. **Create & Verify First Super Admin (No `curl` Required)** — Once the database is connected (`Database: Connected`), the Setup Wizard unlocks **Create Initial Super Admin** (role locked to `super_admin`, location `All Branches`). The server hashes the password/PIN with `scrypt`, commits `staffUsers`, `staffCredentialsPrivate`, and `systemSecurity/bootstrapState` (`completed: true`, `setupCompleted: true`) atomically, **re-reads and verifies persistence via live authentication**, and permanently blocks/redirects `/setup`, `/first-run`, and `/bootstrap`. (For headless CI/CD, Option B in the setup guide still documents `ERP_BOOTSTRAP_ENABLED=true` + `POST /api/auth/staff-upsert`.)
  5. **First Login & Initial Configuration** — sign in at `/login` (login updates only `{ id, lastLogin }` via `/api/erp/operational/commit`, and activity logs append via server-stamped `POST /api/erp/activity-logs/save`), save company profile & branches under **Settings → Global Organization / Branch Settings**, then create staff accounts under **Settings → Admin Controls & Roles** (password/PIN updates bump `sessionVersion`; changing your own password requires signing back in).
- **Path B — Server-Env MySQL 8.x / Cloud SQL (or Manual SQL Import)**
  Configure `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD` *(optional for fresh passwordless setups)*, `MYSQL_DATABASE`, and `SESSION_SECRET`. You may either let RAZT run versioned migrations via `POST /api/db/mysql/migrate-now` and create the first Super Admin in the Setup Wizard UI, **or** import [`database/razt_mysql_schema.sql`](./database/razt_mysql_schema.sql) directly (all **58** tables + 23 locked COA accounts + open fiscal periods + optional `scrypt`-hashed temporary Super Admin: `superadmin` / `Razt!Temp#2026!ChangeMe` / PIN `739182` — change immediately after first login, or delete Section 6 before importing to use the UI wizard).
- **Path C — Self-Hosted In-App MySQL Provisioning**
  Set `ERP_SELF_HOSTED_DB_CONFIG=true` and provide a separate master key (`ERP_CREDENTIAL_ENCRYPTION_KEY` or `ERP_CREDENTIAL_KEY_FILE`). Enter Host, Port, Database, Username, Password *(optional)*, and TLS/SSL in the Setup Wizard → server validates `SELECT 1` → encrypts credentials to `data/erp-mysql-credentials.enc.json` (`0o600`) → clears browser inputs → locks `authoritativeBackend: "mysql"` in `data/erp-authority.json`. Subsequent restarts resolve credentials automatically without `MYSQL_*` env vars.

### Firebase Admin SDK IAM Setup (Google Cloud Console)

Because `server.ts` performs authoritative Firestore reads/writes and credential verification through `firebase-admin`, the **server runtime's service account** must have Firestore IAM access on your Firebase project.

> **Check project type first:**
> - **Google-hosted (Starter Tier) project** (no Cloud Billing account): IAM cannot be edited directly. To use server-side Admin SDK Firestore writes, open **[Google Cloud Console](https://console.cloud.google.com/welcome)**, select your project, and click **Upgrade** to attach Cloud Billing (pay-as-you-go applies; see the [Starter Tier documentation](https://docs.cloud.google.com/docs/starter-tier)).
> - **User-owned Google Cloud / Firebase project**: follow the exact steps below.

1. Open **[Google Cloud Console](https://console.cloud.google.com/)**.
2. In the top project selector, choose the Firebase project matching `projectId` in `firebase-applet-config.json` (for this deployment: **`YOUR_FIREBASE_PROJECT_ID`**).
3. Go to **IAM & Admin** → **IAM**.
4. Click **+ Grant access**.
5. In **New principals**, enter the runtime service account email:
   - **Current preview runtime service account** (verify via metadata server in your own runtime if deployed elsewhere):
     ```text
     ais-sandbox@ais-asia-southeast1-dc73cfa724.iam.gserviceaccount.com
     ```
   - To check the active service account email inside a Cloud Run / GCE preview shell (never expose this in app routes or logs):
     ```bash
     curl -s -H 'Metadata-Flavor: Google' \
       http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email
     ```
6. Under **Select a role**, choose **Cloud Datastore User** (`roles/datastore.user`).  
   *(Grant **only** `roles/datastore.user` — do **not** grant Owner, Editor, or Firebase Auth Admin. This app's backend only calls `verifyIdToken(token)`, which requires no IAM role.)*
7. Click **Save**, wait **1–2 minutes** for IAM propagation, and retry login/password update or ERP saves.

**Important IAM security notes:**
- The preview service account is **shared across all of your AI Studio preview apps**, so any preview app (including other or remixed apps) can use roles granted to it.
- A project-level `roles/datastore.user` grant covers **every Firestore database** in that project (not only `(default)`).
- The grant covers the **preview runtime only** — a published/production Cloud Run service may run under a different service account, so verify IAM again after publishing.
- You can **revoke** this role binding in IAM anytime you no longer need it.
- Never loosen `firestore.rules` to work around `PERMISSION_DENIED`; keep server-side auth, `sessionVersion`, and RBAC checks enforced because Admin SDK calls bypass `firestore.rules`.

### Where to Set `ERP_CREDENTIAL_ENCRYPTION_KEY` Before Deploy
- **Never** put `ERP_CREDENTIAL_ENCRYPTION_KEY` in `VITE_*` variables, `.env.example`, or the browser Setup Wizard form (the wizard only displays a warning if it is missing on the server).
- Generate a valid 64-char key (`>= 32` high-entropy chars required):
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
- Set it on your **Node/Express backend** (only needed when saving MySQL credentials from the in-app Setup Wizard with `ERP_SELF_HOSTED_DB_CONFIG=true` without `MYSQL_*` env vars):
  - **Cloud Run / Render / Railway / Fly.io:** Add it in the backend service's **Environment Variables / Secrets** panel (do not put it on Cloudflare Pages; Pages only needs `API_ORIGIN`).
  - **Namecheap Shared Hosting (cPanel):** **cPanel → Setup Node.js App → your app → Environment variables → Add Variable**, then **Save** and **Restart** (or place a `.env` file in the Node app root folder, outside `public_html/`). If MySQL runs locally on the same server (`localhost` / `127.0.0.1` / private IP), configure `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, and `MYSQL_ALLOW_PRIVATE_SERVER_HOST=true` directly in server env vars.
  - **Namecheap VPS / Dedicated / Docker / Local:** Put it in a gitignored `.env` file (`chmod 600 .env`) in the app root (`server.ts` loads `.env` automatically via `dotenv/config`), or pass it via PM2 / systemd / `ERP_CREDENTIAL_KEY_FILE` (outside `data/`).

### Password & PIN Recovery (Forgot Password)
RAZT intentionally has **no self-service "Forgot Password" email link flow**—all credential resets are strictly server-controlled:

- **Staff (or a second `super_admin`):** A signed-in **`super_admin`** resets their password and/or PIN under **Settings → Admin Controls & Roles**. This saves fresh `scrypt$` hashes via `POST /api/auth/staff-upsert` and automatically bumps `sessionVersion`, immediately revoking any older sessions (`401 SESSION_REVOKED`).
- **Only `super_admin` locked out completely:** Because one-time setup (`/setup`, `/first-run`, `/bootstrap`) is permanently sealed after initialization, clearing cookies or reopening `/setup` will **not** reset credentials. Recovery requires direct server/database admin access:
  1. Generate a fresh `scrypt$` hash + salt matching `src/server/erpAuth.ts`:
     ```bash
     node -e "const c=require('crypto'),s=c.randomBytes(16).toString('hex'),p='YOUR_NEW_16_PLUS_CHAR_PASSWORD',pin='739182';console.log({salt:s,passwordHash:'scrypt$'+s+'$'+c.scryptSync(p,s,32).toString('hex'),pinHash:'scrypt$'+s+'$'+c.scryptSync(pin,s,32).toString('hex')})"
     ```
  2. **MySQL:** Update `staff_credentials_private` (`passwordHash`, `pinHash`, `credentialSalt`, `updatedAt`) for `staffId = 'usr_superadmin'` and run:
     ```sql
     UPDATE `staff_users` SET `sessionVersion` = `sessionVersion` + 1 WHERE `id` = 'usr_superadmin';
     ```
  3. **Firestore:** Update `staffCredentialsPrivate/usr_superadmin` (`passwordHash`, `pinHash`, `credentialSalt`, `updatedAt`) and increment `sessionVersion` on `staffUsers/usr_superadmin` via the Firebase Admin SDK or Firestore Console. Never write plaintext passwords or PINs into `staffUsers` or `staffCredentialsPrivate`.
- **Best practice:** Create a **backup `super_admin`** account and store its credentials safely in a password manager to avoid needing database-level recovery.

### Commands
```bash
npm install                  # Install dependencies
cp .env.example .env         # Configure runtime secrets
npm run dev                  # Start Express + Vite full-stack server on http://localhost:3000
npm test                     # Run all Vitest suites (71 files, 521 pass; 16 live-MySQL skipped if unset)
npm run lint                 # TypeScript strict type-check (tsc --noEmit)
npx eslint firestore.rules   # Static security lint on Firestore rules (@firebase/eslint-plugin-security-rules)
npm run build                # Build optimized client bundle to dist/
npm start                    # Start production Express server (tsx server.ts)
```

### Optional Live MySQL 8.x / InnoDB Integration Tests
```bash
# Use a DEDICATED disposable schema — suite drops & recreates 34 InnoDB tables!
export MYSQL_TEST_URL="mysql://root:password@127.0.0.1:3306/razt_erp_test"
npx vitest run src/__tests__/mysqlRealInnoDb.integration.test.ts
```
*(Or pass discrete `MYSQL_TEST_HOST`, `MYSQL_TEST_PORT`, `MYSQL_TEST_USER`, `MYSQL_TEST_PASSWORD`, `MYSQL_TEST_DATABASE` variables.)*

---

## 🧪 13. Test Suites & Repository Map

Repository now contains **71 Vitest test files** under `src/__tests__/` (**521 core passing tests**, plus **16 optional live MySQL 8.x InnoDB tests**).

<details>
<summary><strong>Key Vitest Suites in <code>src/__tests__/</code></strong></summary>

#### Security, Authority Isolation & Provisioning (13 Suites)
| Suite | Exact Scenarios Verified |
| :--- | :--- |
| `redTeamAcceptance.test.ts` | Dual-backend (MySQL & Firestore) red-team acceptance suite: inflated/foreign/voided/concurrent returns, forged voucher/COGS/cashTx rejection, customer overpayment blocking & server-derived `creditTx`, supplier payment limits & cross-branch explicit/FIFO allocation denials, fail-closed missing bank/shift IDs, `chequeId`-only strict transitions & terminal lock (`ALREADY_FINALIZED`), duplicate GRN/invoice/period-close `409` guards, single-branch/operator/target/maxAmount override binding & expiry, `IDEMPOTENCY_PAYLOAD_MISMATCH`, and 8-role/branch-scope matrix |
| `blackHatSecurityHardening.test.ts` | Sale price manipulation rejection, `operational/commit` staff privilege escalation blocks, and untrusted-browser request hardening |
| `selfHostedMysqlCredentialLifecycle.test.ts` | Inconsistent authority state reset (`erp-authority.json=mysql` + no creds → `setupRequired: true`), key separation (`CREDENTIAL_KEY_SEPARATION_VIOLATION` / `CREDENTIAL_ENCRYPTION_KEY_MISSING`), failed connect non-persistence, multi-instance server restart without `MYSQL_*` env or client creds, decrypted `self_hosted_encrypted_store` query execution, password non-exposure checks across capabilities/authority/encrypted file/responses, and fail-closed wrong-key handling |
| `runtimeConfigAndIsolation.test.ts` | Production fail-closed defaults, placeholder secret rejection, `ERP_AUTHORITATIVE_BACKEND` mutual exclusivity, cold-start `/api/system/capabilities` retries, Firebase JSON validation & cutover rules |
| `securityHardeningV9.test.ts` | Live MySQL `staff_users` revocation, role downgrade & branch change enforcement, `sessionVersion` invalidation (MySQL & Firestore), broad-table read blocking, scoped `/api/erp/query/*` projection/pagination, server-owned MySQL config, strict TLS, SSRF/DNS rebinding IP pinning, sealed one-time bootstrap, versioned migrations & Redis/XFF rate limiting |
| `erpTrustBoundary.test.ts` | Client mutation locks, `staffCredentialsPrivate` isolation, server-only GL/stock enforcement |
| `erpHardening.test.ts` | `scrypt` hashing, HMAC cookie signing, override expiry/scope binding, production checks |
| `v6FinalHardening.test.ts` | Persistent DB override tokens (no volatile cache bypass), strict costing bans, production guardrails |
| `firestoreAuth.test.ts` | Firestore Admin credential verification, secret stripping & server-minted `terminalSessions` |
| `firestoreRulesHardening.test.ts` | Static rule assertions across locked ERP collections & append-only ledgers |
| `mysqlSecurityPolicy.test.ts` | 56-table allowlist, 33 `ATOMIC_ERP_ONLY_TABLES`, 7 immutable ledgers, SQL injection & SSRF blocks |
| `securityCashflowMultiPriceFields.test.ts` | Credential scrubbing, `return_vouchers`/`system_alerts` parity, 42-col visibility, variant `priceOptions` |
| `wipeOperationalData.test.ts` | Super Admin MySQL verification, 46-table wipe allowlist, config/admin preservation |

#### Concurrency, Failure Injection & Dual-Engine Parity (7 Suites)
| Suite | Exact Scenarios Verified |
| :--- | :--- |
| `saleFailureInjectionMatrix.test.ts` | **12-stage failure injection matrix**: 13 pre-commit failure points (zero partial stock/GL/cash/AR/audit/idem) + Stage 12 post-commit/pre-response failure (idempotent retry returns exact receipt) |
| `mysqlRealInnoDb.integration.test.ts` | 34-table InnoDB DDL schema verification + 7 live concurrency/credit-limit/duplicate-cheque/rollback/timeout tests |
| `erpRealDbConcurrency.test.ts` | Multi-terminal `AcidSqlCluster` locking: last-unit sale race, concurrent AR cap, STN race, duplicate cheque |
| `erpConcurrencyAndFailure.test.ts` | Concurrent checkout race guards, mid-flight rollback & timeout idempotent recovery |
| `erpFull11OpParity.test.ts` | Full MySQL ↔ Firestore Admin transaction parity across all 11 core ERP commands |
| `erpParityAndReconciliation.test.ts` | Cross-engine GL, stock ledger, AR/AP subledger & 12-invariant parity |
| `firestoreErpServer.test.ts` | `firestoreErpEngine.ts` Admin SDK atomic `runTransaction()` & `AcidFirestoreCluster` tests |

#### Core ERP Domains & Business Integrity (6 Suites)
| Suite | Exact Scenarios Verified |
| :--- | :--- |
| `finalBusinessIntegrity.test.ts` | **55+ mixed transactions** across all 11 modules verified against all 12 invariants + full GL/subledger/cash/tax/COGS parity |
| `erpArchitecture.test.ts` | Balanced GL, closed periods, TB/P&L/BS, period close, AVCO, 3-Way Match, tax, 5-level warehouses, offline sync & SQL dump |
| `profitCalculation.test.ts` | Gross/Net Sales, deduplicated discounts, COGS reversals, void exclusion & expenses |
| `rbacAndInvoicing.test.ts` | 11-role RBAC permission matrices & `branchcodeyymmddxxx` invoice series |
| `chequeAccounting.test.ts` | Customer/vendor cheques, bounce reversals, bank clearance GL sync & 3rd-party endorsements |
| `chequeManagerFeatures.test.ts` | Alarm-style recurring reminders (dismiss ≠ done), snoozing, validity expiry auto-reminders, dashboard metrics, duplicate warnings, 12 non-accounting reports, XSS-safe printouts, attachment validation, backups/retention, and `migration_009` server endpoints (`return-to-hand`, `bulk-status`) |
| `mysqlChequesAndAccounts.test.ts` | End-to-end MySQL cheque & accounts integration (pending/clear/bounce/endorse, AR/AP & bank sync, `migration_008`/`009` schema parity) |
| `systemBackupRestore.test.ts` | System Data Backup, Export & Restore: credential redaction, prototype-pollution stripping, live DB credential preservation, Super Admin RBAC, MySQL export + `merge`/`replace` restore round-trip, and expanded Firestore backup/restore collections |
| `dashboardSettingsAndMysql.test.ts` | Dashboard & Widgets visibility resolver defaults/overrides, MySQL `/api/erp/mysql/settings/save` persistence (`dashboardSettings`, `chequeManagerSettings`, `rolePermissions` & `roleModuleFeatures` in `store_settings.settingsJson`), fail-closed `503` schema checks (`SCHEMA_TABLE_MISSING` / `SCHEMA_COLUMN_MISSING`), non-super-admin `/api/erp/query/settings` operational UI/receipt/loyalty/printer/theme projection parity, `locations.branchSettings` persistence, and backup/restore round-trip |
| `whatsappCrmAndParity.test.ts` | WhatsApp SSRF webhook guard (HTTPS/private-IP/metadata blocks), `customWebhookHeaderName` & `metaApiVersion` validation, API token redaction, phone normalization, quiet hours, `formatWhatsAppTemplateFromSettings`, `isTransientWhatsAppNetworkError` (HTTP 502/503/504 auto-queue), campaign audience segmentation, exact ISO timestamps & `cooldownHours` CRM deduplication, master/per-trigger CRM toggle enforcement, offline reconnect outbox auto-flush, and MySQL policy/backup parity |
| `accountingLoyaltyAndVendor.test.ts` | Cash-only loyalty accrual, zero-default cash drawer math, owner equity & backup-before-delete vendors |

#### POS, Inventory, Catalog, Storefront & Resilience (16 Suites)
| Suite | Exact Scenarios Verified |
| :--- | :--- |
| `posCashBranchReturnsLedger.test.ts` | Open shift math, POS rate locks, branch parsing & vendor ledgers |
| `manualReturnAuditRbacSync.test.ts` | No-bill return limits, fraud scans, below-cost alerts, auto-sync & 24-tab Settings RBAC |
| `returnsLockPaperWebOffers.test.ts` | Anti-double-return lock, 5-section Document Paper layout & branch Web Offers |
| `variantsVouchersAlerts.test.ts` | Multi-variant rollups, CSV column presets & `<BRANCH>RV<YY><MM><DD><XXX>` vouchers |
| `productInventoryUtils.test.ts` | Branch stock normalization, negative-stock guards, unit math & CSV recovery merges |
| `productExpiryAlerts.test.ts` | `MFD`/`EXP` validation, threshold classification & dashboard expiry alerts |
| `csvBulkImport.test.ts` | 42+ column CSV imports, `MFD`/`EXP` parsing, multi-variant rows & self-healing SKUs |
| `ledgerStagingLoyaltyReceipt.test.ts` | Running ledger balances, Dummy Admin staging, loyalty receipts & post-discount returns |
| `systemAlertsDb.test.ts` | `/systemAlerts` schema sanitization & Dashboard → Analyse resolution persistence |
| `deletionTombstones.test.ts` | Permanent tombstones, cloud-delete retries, remote deletion sync & IDB filtering |
| `websiteAnalytics.test.ts` | Storefront dwell time, device breakdown, funnels & staff preview exclusion |
| `reportingAnalytics.test.ts` | Party balances, dead stock, vendor/staff sales & visitor analytics |
| `auditRegressionFixes.test.ts` | Floating-point stability, void isolation & cross-branch boundary guards |
| `productAuditNavigation.test.ts` | Click-to-origin alert deep links & SKU lifecycle dossier metrics |
| `systemBrand.test.ts` | Dynamic organization + **RAZT** title & brand header resolution |
| `lazyWithRetry.test.ts` | Dynamic import chunk-retry resilience across code-split modules |

</details>

### Full Repository Structure

```text
├── server.ts                                 # Express entry (1,733 LOC: OWASP, CSRF, auth, ERP & DB bridge)
├── firestore.rules                           # Zero-trust Firestore rules (58 match blocks, 47 if-false locks)
├── firebase-blueprint.json                   # Firestore entity & ERP schema blueprint
├── firebase-applet-config.json               # Active Firebase Web SDK JSON
├── firebase-applet-config.example.json       # Template Firebase Web SDK JSON
├── .env.example                              # Complete environment & encryption key template
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # First-time Firestore, MySQL & Super Admin setup guide
├── database/razt_mysql_schema.sql            # Complete 58-table MySQL 8.x InnoDB schema + temp scrypt Super Admin
├── FUTURE_PLANS.txt                          # Phase 2–4 roadmap
└── src/
    ├── App.tsx                               # Storefront / Login / Setup Wizard / 18-module router
    ├── types.ts & src/types/erp.ts           # Core POS & ERP TypeScript contracts
    ├── erp/                                  # 12 pure engines (accounting, stockLedger, erpOrchestrator, canonicalContracts, purchasing, tax, warehouse, pricingAndReplenishment, offlineSync, audit, migrationBackfill, integrityChecker)
    ├── server/                               # 16 trusted backend modules (backendAuthorityStore, erpAuth, erpRoutes, firebaseAdmin, firestoreAuth, firestoreErpEngine, mysqlCredentialStore, mysqlDomainWrites, mysqlMigrations, mysqlSecurityTransport, rateLimiter, returnAndPaymentSecurity, runtimeConfig, saleSecurityEngine, systemProvisioningRoutes, whatsappDispatcher)
    ├── services/                             # 13 domain orchestrators (+ whatsappService.ts for Marketing, CRM Triggers & Offline Outbox)
    ├── lib/                                  # 5 adapters (databaseRouter, erpPersistence, firebase, firestoreErpTransactions, mysqlAdapter)
    ├── context/AppContext.tsx                # Global ERP state provider (MySQL / Firestore / Offline outbox parity)
    ├── data/                                 # currencies.ts (60), initialData.ts, moduleFeatures.ts
    ├── test-utils/                           # AcidSqlCluster, AcidFirestoreCluster, 34-table mysqlRealInnoDbSchema
    ├── __tests__/                            # 71 Vitest test suites (521 core + 16 optional live MySQL)
    ├── utils/                                # 38 utilities: hardwareBridge, mysqlSecurityPolicy, systemBackupUtils, chequeManagerUtils, inventoryFieldConfig, deletionTombstones, indexedDBStorage, printBarcodes, printDocumentGenerators, printReceipt, invoiceNumberUtils, csvHelpers, etc.
    └── components/
        ├── auth/                             # LoginScreen
        ├── dashboard/                        # RoleDashboard, ChequeDashboardWidget & alerts
        ├── pos/                              # PosTerminal + 9 modals
        ├── inventory/                        # InventoryManager, BarcodePrinterManager, BulkCsvManager, EditFabricModal, ProductDetailAuditModal, etc.
        ├── accounting/                       # AccountingDashboard (9 sub-tabs incl. GL + ChequeManagerPanel)
        ├── vendors/ & inward/                # VendorManager & InwardPOManager
        ├── credit/ & closing/                # CustomerCreditLedger & DayClosingManager
        ├── reports/ & analyse/               # SalesReports (6 tabs) & AnalyseDashboard (10 views)
        ├── transfers/, remnants/, tailoring/ # STN logistics, clearance offcuts & tailoring WIP
        ├── wholesale/, storefront/, chat/    # B2B orders, public storefront & live branch chat
        ├── notifications/, activity/, common/# WhatsAppCenter (Marketing & CRM Hub), activity trail, ErrorBoundary
        └── settings/                         # SettingsManager (25 tabs) + WhatsAppSettingsTab + DashboardSettingsTab + DatabaseSetupWizardModal + specialized tab modules
```

---

## 🗺️ 14. Roadmap

Tracked in [`FUTURE_PLANS.txt`](./FUTURE_PLANS.txt):
- **Dye-Lot / Shade Batch Tracking**: Cross-lot cut warnings at POS and Mill Defect Debit Notes linked directly to POs.
- **Mobile Blind Cycle Count**: Barcode-driven aisle stocktakes with manager variance approval before `stock_adjustment` posting.
- **Multi-Counter Parked Cart Sync**: Real-time cross-terminal sharing of held carts within a branch.
- **GSTR-1 / Tally Statutory Tax Exports**: Direct statutory GSTR-1 JSON & Tally XML export bundles for filings.
