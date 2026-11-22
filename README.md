<div align="center">

# Textile POS & Accounting Suite

**Enterprise Multi-Branch Textile ERP · Cut-Meter & Multi-Variant POS · MFD/EXP Batch Inventory · Cheque & Cash-Flow Accounting · Deferred Return Vouchers · Unified Alerts & BI Analytics**

*Built for flagship fabric showrooms, multi-branch retail chains, bespoke tailoring workshops, and B2B mill wholesalers.*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Cloud Firestore" src="https://img.shields.io/badge/Cloud_Firestore-31_Collections-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="Express + MySQL Bridge" src="https://img.shields.io/badge/Express_%2B_MySQL-OWASP_Hardened-10B981?style=for-the-badge&logo=express&logoColor=white" />
  <img alt="Vitest 20 Suites" src="https://img.shields.io/badge/Vitest-20_Suites_%C2%B7_133_Tests-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Overview](#-overview) ·
[Architecture](#%EF%B8%8F-system-architecture) ·
[Module Guide](#-18-module-navigation-guide) ·
[Core Engines](#%EF%B8%8F-core-business--accounting-engines) ·
[Security & RBAC](#-security-rbac--zero-trust-controls) ·
[Quick Start](#-quick-start--setup) ·
[Tests & Structure](#-test-coverage--repository-structure)

</div>

---

## 🎯 Overview

Generic retail software fails when stores cut fractional meters off a bolt, share one barcode across multiple colors and sizes, track expiry dates on consumer goods (e.g., diapers/accessories), endorse customer cheques to suppliers, or enforce cash drawer liquidity before payouts.

| Business Need | How the Suite Handles It |
| :--- | :--- |
| **Fractional Cutting & Variants** | Decimal meterage deduction per branch (`stockByLocation`) with atomic Firestore `runTransaction()` updates and optional **Single-Barcode Multi-Variant** (Color × Size) scanning. |
| **Negotiated Line Totals** | Edit any POS cart line **Total Amount** directly; the difference locks as a fixed discount and preserves the negotiated unit rate if quantity is reduced. |
| **MFD / EXP & Expiry Alerts** | Configurable `MFD`, `EXP`, and customizable **Expiry Warning Lead Days** in product forms and Bulk CSV, with automated Dashboard + Alerts DB expiry severity tracking. |
| **Deferred Return Vouchers (`RV`)** | Issue scannable **Return Credit Vouchers (`<BRANCH>RV<YY><MM><DD><XXX>`)** usable at any branch, paired with same-branch, cross-branch, and no-bill anti-double-return locks. |
| **3rd-Party Cheque Endorsements** | Register `We Have` / `We Gave` cheques linked to customer/supplier ledgers, endorse customer cheques directly to vendors, and auto-recalculate balances on bounce vs. clearance. |
| **Cash Drawer Guardrails** | Live cash availability (`cashDrawerUtils.ts`) checks Cash Flow + active shift floats before allowing supplier payments, petty cash expenses, deposits, or cash refunds. |
| **Persistent Alerts Lifecycle** | Clearing a Dashboard alert permanently hides it from the Dashboard while preserving its full audit record inside **Analyse → Alerts & Risk DB** (`/systemAlerts`). |
| **Offline-First & Anti-Resurrection Sync** | 3-store IndexedDB vault (`TextilePOS_Enterprise_DB`) queues offline sales/mutations while **Deletion Tombstones** prevent deleted vendors or products from being re-fetched or backfilled. |

---

## 🏗️ System Architecture

```mermaid
flowchart TB
    subgraph Client["Browser Client (React 19 + Vite 6 + Tailwind v4)"]
        direction TB
        Router["Entry Router (Public Storefront · Staff Login · ERP Workspace)"]
        Boundary["ModuleErrorBoundary + React.lazy() Code Splitting"]
        Context["AppContext State, Schema Migrator v2.4 & Sync Engine"]
        IDB[("IndexedDB Vault (TextilePOS_Enterprise_DB)<br/>keyval · images · offline_queue · deletion_tombstones")]
    end

    subgraph Cloud["Firebase Cloud Platform"]
        Auth["Firebase Auth (Anonymous Session)"]
        Sessions["/terminalSessions/{authUid}<br/>Staff Role Verification Bridge"]
        FS[("Cloud Firestore (default)<br/>31 Collections · Atomic runTransaction()")]
    end

    subgraph Server["Express Server (server.ts · Port 3000)"]
        SecHeaders["OWASP Middleware (CSP · HSTS · Rate Limit 45/min)"]
        SSRF["SSRF & SQL Identifier Firewall"]
        MySQL[("Optional MySQL / Cloud SQL Bridge")]
    end

    Router --> Boundary --> Context
    Context <-->|"Offline Mirror & Deletion Tombstones"| IDB
    Context <-->|"Auth + Terminal Session"| Auth --> Sessions
    Context <-->|"Real-Time & Batch Sync"| FS
    Sessions -.->|"RBAC Role Lookup in firestore.rules"| FS
    Context -->|"POST /api/db/mysql/*"| SecHeaders --> SSRF --> MySQL
```

### Routing & Sync Design
- **Public-First Storefront**: `/`, `/store`, `#/store`, and `?view=store` serve the **Customer Storefront** (`CustomerStorefront`) immediately without login.
- **Direct Terminal Deep-Links**: `/pos`, `/terminal`, `/app`, `/admin`, `/dashboard`, and `/login` route directly into the staff workspace or PIN login portal.
- **Deletion Tombstones & Cloud Reconciliation (`deletionTombstones.ts`)**:
  - Vendor deletes execute the primary supplier `deleteDoc` independently before chunked secondary ledger/PO cleanups so child rules never abort vendor removal.
  - Failed or offline deletes stay in a persistent retry queue (`pendingCloudDeletes`) flushed before remote sync runs.
  - Confirmed cloud IDs and deletion audit logs prevent stale IndexedDB/browser caches or cross-device syncs from resurrecting deleted vendors or products while still recovering genuinely unsynced offline/bulk CSV items.
- **Custom-Interval Replication (`autoSyncUtils.ts`)**: Presets (`5m`–`24h`) plus custom intervals (`1–10,080` minutes) and manual **Sync Now**.

---

## 🧭 18-Module Navigation Guide

All tabs and sub-features obey **Feature Module Hiding** and **11-Role RBAC** permissions:

### Sales & Counter Operations
| Tab | Key Capabilities |
| :--- | :--- |
| **📊 Dashboard** | Role-scoped KPI cards (`Sales`, `Inventory`, `Ops`, `Transfers`), actionable **Operational Alerts** (low stock, vendor/customer dues, maturing cheques, **product expiry alerts**), **Float Discrepancy** & **Security/Pricing Alerts**, click-to-origin deep linking, and Storefront visitor snapshot. |
| **🛒 POS Terminal** | Barcode & Color/Size variant picker, fractional meterage & wholesale tiers, line-total overrides (`posCartLineUtils.ts`), split tenders (`Cash`, `Card`, `UPI`, `Cheque`, `Credit`, **`RV` Vouchers**), 3-tab Returns modal, branch-isolated **Web Offers**, live **Branch Chat**, Bill Tracking, and ESC/POS/A4/A5 printing + WhatsApp bills. |
| **🧾 Day Closing** | Shift cash handover, blind denomination counting, expected-vs-actual variance audit (`FloatDiscrepancyAlert`), shift locking, and Super Admin closed-shift reopening. |
| **📐 Tailoring** | Custom garment measurement cards, POS fabric linking, Cutting/Tailor Master assignments, fitting & delivery tracking, job card printing, and WhatsApp ready alerts. |

### Inventory & Supply Chain
| Tab | Key Capabilities |
| :--- | :--- |
| **📦 Inventory** | Multi-branch stock control (`stockByLocation`), Color × Size multi-variant SKUs, **MFD/EXP** tracking, Overseas Landed Cost (`FX + Duty%`), **Selectable-Column CSV Import/Export**, Bulk Image Auto-Matcher, Unit Converter, Catalog Fraud Scan, and Product Lifecycle Audit Dossier (`Came`, `Sold`, `Who Returned`, `Branch Stock`). |
| **🏷️ Barcodes** | Thermal roll/swatch/bale label designer (7 presets including `50×25`, `60×40`, `100×60`, `A4 24-up`, custom mm) with Code-128 tags and permission-gated **10-letter Secret Cost Cipher**. |
| **✂️ Remnants** | Convert `<1.5m` bolt offcuts into clearance SKUs with markdown rules and scannable `REM-` tags. |
| **🚚 Transfers (STN)** | Warehouse-to-branch **Stock Transfer Notes** (`Packed → Loaded → In Transit → Handing Over → Received`), destination manager confirmation, shortage/damage tracking, and printable Gate Passes. |
| **🤝 Vendors & Mills** | Manage wholesalers, mills, job-workers & customer-vendors; record Purchase Bills, Cash/Bank/Cheque Vouchers, Debit Notes/RTV, Payment Reminders, Date-Range Summary Ledgers, and mandatory **Backup-Before-Delete (`CSV` + `JSON`)**. |
| **📥 Purchase Orders** | Mill PO creation, **Goods Received Note (GRN)** inspection comparing ordered vs. delivered quantities, and branch stock intake approval. |
| **🏭 Wholesale B2B** | Bulk B2B orders with MOQ enforcement, negotiated pricing, transporter/LR dispatch tracking, tax invoices, and packing waybills. |

### Finance, Credit & Reporting
| Tab | Key Capabilities |
| :--- | :--- |
| **💼 Accounting** | Live **Cash Flow Drawer Balance**, **P&L**, **Balance Sheet**, **Bank Accounts / OD**, **Petty Cash Vouchers**, **Cheques Vault** (`We Have` / `We Gave` / **3rd-Party Supplier Endorsement** across `Pending → Deposited → Cleared / Bounced`), and **Hand Exchanges**. |
| **💳 Credit Ledger** | Customer Khata balances, credit limits, overdue aging, multi-mode repayments (including cheques linked directly to vendor/customer accounts), and WhatsApp reminders. |
| **📈 Reports** | 6 multi-filter printable/CSV statement tabs: `Sales & Tax Schedule`, `Party Balances (To Collect / To Pay)`, `Inventory Valuation`, `Dead Stock & Never-Sold-Since-Arrival`, `Sales by Vendor`, and `Sales by Staff`. |
| **🔬 Analyse (BI)** | **10 Executive BI Workspaces**: `P&L & Margin`, `Peak Hours & Peak Days`, `Web Visitors & Funnel`, `Product Performance`, `Inventory Velocity Alerts`, **`Alerts & Risk DB`** (resolved/cleared audit archive), `Customer Cohorts`, `Vendor Mix`, `Staff Leaderboard`, and `Operations Pulse`. |

### Customer Experience & Administration
| Tab | Key Capabilities |
| :--- | :--- |
| **🌐 Storefront** | Public catalog showcase with branch availability badges, announcement marquee, Flash Web Offers, WhatsApp quote requests, and session dwell-time telemetry. |
| **💬 WhatsApp Center** | Outbound invoice, credit, tailoring, and vendor reminder dispatch log with history management. |
| **⚙️ Settings** | **23 specialized configuration tabs** organized across 5 groups: Store & Branches (`Company`, `Branches`, `Web Customizer`, `Logos`, `Branch Chat`), POS & Sales (`POS Rules`, `Terminals`, `Loyalty`, `WhatsApp`), Receipts & Hardware (`Invoicing & 5-Section Document Paper`, `Receipt Font Studio`, `Printers`, `Barcodes`), Catalogs & Finance (`Master Catalogs & Tax`, `Bulk Images`, `Banks`, `Inter-Branch Clearing`), and Security & System (`Access Control RBAC`, `Feature Modules`, `Dummy Admin Sandbox`, `Offline Storage`, `Database & Migration`, `Backup & Reset`). |

---

## ⚙️ Core Business & Accounting Engines

### 1. POS Billing, Return Vouchers & Anti-Fraud Locks (`returnPriceUtils.ts`, `posCartLineUtils.ts`)
- **Deferred Return Credit Voucher (`<BRANCH>RV<YY><MM><DD><XXX>`)**: Issued directly from the 3-Tab Return Modal or Checkout; restocks items into the receiving branch, logs inter-branch clearing when originating from another outlet, prints a Code-128 handover slip, and redeems across any branch.
- **Post-Discount Return Pricing**: Automatically refunds net unit amounts after item discounts, proportional bill discounts, and loyalty redemptions.
- **Double-Return Lock**: `computeSaleReturnStatus()` & `validateBillReturnQuantities()` sum prior refunds, exchanges, inline returns, and active non-voided `RV` vouchers across all branches to prevent returning more than purchased.
- **No-Bill Manual Return Audit**: `validateManualReturnEligibility()` caps manual returns against cross-branch sales history and total net arrived stock (`Purchase Bills + GRNs + POs - RTVs`); blocked attempts log `false_return_attempt` and raise Security Alerts.
- **Below-Cost Protection**: `detectBelowCostCartLines()` and `detectBelowCostProductPricing()` flag below-cost sales or price updates into Activity Logs and Security Alerts.

### 2. Cheque Accounting & 3rd-Party Endorsement (`chequeAccountingUtils.ts`)
- **Party-Linked Registration**: Receiving (`We Have`) or issuing (`We Gave`) a cheque prompts for the **Customer** or **Supplier** account and posts an immediate provisional ledger adjustment (`plan.supplierAdjustment` / `plan.customerCreditDelta`).
- **Lifecycle Recalculation**:
  - **Passed / Cleared**: Credits or deducts the linked **Bank Account** balance and settles ledger impact cleanly.
  - **Bounced**: Automatically reverses the provisional deduction/credit on the customer or supplier account and logs reversal entries.
- **3rd-Party Endorsement (`endorseChequeToSupplier`)**: Endorse an incoming customer cheque directly to pay a supplier without clearing through your bank first—linking both customer credit history and supplier payable balances.

### 3. MFD / EXP & Persistent Unified Alerts (`productExpiryAlerts`, `dashboardAlertsUtils.ts`)
- **Inventory Expiry Tracking**: `mfdDate`, `expDate`, `trackExpiry`, and configurable `expiryWarningDays` (default / per-product / bulk CSV) drive expiring-soon (`warning` / `upcoming`) and expired (`critical`) inventory alerts.
- **Unified Alerts Database (`/systemAlerts`)**: Security, float discrepancy, and operational alerts synchronize across devices. **Resolving** or **Clearing** an alert on the Dashboard removes it from the Dashboard permanently (`resolved` / `cleared` status) while preserving its complete history in **Analyse → Alerts & Risk DB** for auditing, filtering, CSV export, and printing.

### 4. Cash-Flow & P&L Math (`profitCalculation.ts`, `cashDrawerUtils.ts`)
- **Net Profit Formula**:
  $$\text{Net Sales (Excl. Tax)} = \text{Gross Sales} - \text{Discounts (Item + Bill + Loyalty, deduplicated)} - \text{Returns}$$
  $$\text{Net Profit} = (\text{Net Sales} - \max(0,\ \text{Sold Cost} - \text{Returned Cost})) - \sum \text{Operating Expenses}$$
- **Physical Drawer Cash vs. Total Sales**: Only cash sales, cash credit collections, Cash Flow inflows, and open shift floats count toward physical drawer availability; card, bank/UPI, pending cheques, redeemed `RV` vouchers, and unpaid credit sales never inflate drawer cash.

### 5. Unified 5-Section Document Paper Settings (`documentPaperUtils.ts`)
Configurable globally or per-branch across `58mm`, `80mm`, `A4`, and `A5` (`Portrait` / `Landscape`) with adaptive CSS reflow for **`posReceipt`**, **`returnVoucher`**, **`ledgers`**, **`reports`**, and **`operations`**.

---

## 🛡️ Security, RBAC & Zero-Trust Controls

### 11-Role RBAC Hierarchy (`moduleFeatures.ts` & `firestore.rules`)
- **Executive**: `super_admin` (Global view, Web Offers across all branches, staff/role editor, Dummy Admin approvals, authorized DB wipes, closed Z-report reopening).
- **Managerial**: `branch_admin`, `store_manager` (Branch POS overrides, voiding with `voidReason` + `authorizedBy`, vendor/customer credit management, branch shifts & deletions).
- **Specialists**: `accountant`, `inventory_manager`, `wholesale_manager` (Domain-scoped access across accounting/cheques, inventory/POs/remnants, and B2B wholesale).
- **Counter & Workshop**: `cashier`, `cutting_master`, `tailor_master`, `staff` (Checkout, `RV` voucher workflows, branch-scoped Web Offers, live chat, tailoring stages, shifts).
- **Oversight**: `auditor` (Read/audit reporting, float/fraud/discrepancy inspection).

### Cryptographic Sessions & Express Hardening
1. Staff login triggers Firebase `signInAnonymously()` and registers `/terminalSessions/{authUid}`, which `firestore.rules` cross-checks against `/staffUsers/{staffId}.role` to enforce role permissions server-side.
2. `server.ts` + `mysqlSecurityPolicy.ts` enforce OWASP headers (`CSP`, `HSTS`, `X-Frame-Options`, `nosniff`), rate limiting (`45 req/min/IP` on `/api/db/mysql/*`), RFC-1918 / cloud metadata SSRF blocking, strict SQL identifier allowlists, and parameterized queries.

---

## 🚀 Quick Start & Setup

### Prerequisites
- **Node.js** `20+` LTS & **npm** `9+`
- A **Firebase project** with Cloud Firestore (`(default)`) and Anonymous Authentication enabled

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Firebase & Optional Environment
1. Copy `.env.example` if configuring `PORT`, `APP_URL`, or MySQL bridge defaults (`MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`).
2. Populate `/firebase-applet-config.json` from **Firebase Console → Project Settings → Your Apps** *(see [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt) for full walkthrough)*:
```json
{
  "apiKey": "YOUR_FIREBASE_WEB_API_KEY",
  "authDomain": "YOUR_PROJECT_ID.firebaseapp.com",
  "projectId": "YOUR_PROJECT_ID",
  "storageBucket": "YOUR_PROJECT_ID.firebasestorage.app",
  "messagingSenderId": "YOUR_MESSAGING_SENDER_ID",
  "appId": "1:YOUR_MESSAGING_SENDER_ID:web:YOUR_WEB_APP_ID",
  "measurementId": "G-XXXXXXXXXX",
  "firestoreDatabaseId": "(default)"
}
```

### 3. Publish Rules & Bootstrap Super Admin
1. In **Firebase Console → Authentication → Sign-in method**, enable **Anonymous**.
2. In **Firebase Console → Firestore → Rules**, paste [`firestore.rules`](./firestore.rules) *(also one-click copyable inside the app via **Settings → Database & Migration → Copy Firestore Rules**)* and click **Publish**.
3. Create `/staffUsers/usr_superadmin` per [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt), sign in, update your password/PIN in **Settings → Access Control**, and click **Save** in **Settings → Company Profile** to create `/storeSettings/global_config`.

### 4. Development, Testing & Production Commands
```bash
npm run dev                  # Start Express + Vite dev server on http://localhost:3000
npm test                     # Run all 20 Vitest suites (133 tests)
npm run lint                 # TypeScript strict check (tsc --noEmit)
npx eslint firestore.rules   # Static security check on Firestore rules
npm run build                # Build production frontend bundle to dist/
npm start                    # Start hardened Express production server
```

---

## 🧪 Test Coverage & Repository Structure

<details>
<summary><strong>Automated Test Suites (20 Suites · 133 Tests in <code>src/__tests__/</code>)</strong></summary>

| Test Suite | Scope Verified |
| :--- | :--- |
| `profitCalculation.test.ts` | P&L net sales, deduplicated item/bill/loyalty discounts, COGS reversals, void exclusion, and operating expense filtering. |
| `rbacAndInvoicing.test.ts` | 11-role RBAC permission matrices, `super_admin` privileges, and `branchcodeyymmddxxx` daily invoice sequences. |
| `accountingLoyaltyAndVendor.test.ts` | Cash-only loyalty accrual, zero-default cash drawer float math, owner equity balance, and backup-first vendor delete. |
| `posCashBranchReturnsLedger.test.ts` | Live cash drawer + open shift balance, POS line-total override & rate lock, multi-branch parsing, and vendor ledgers. |
| `ledgerStagingLoyaltyReceipt.test.ts` | Ledger running balances, Dummy Admin staging queue, loyalty receipts, and post-discount return pricing. |
| `productInventoryUtils.test.ts` | Per-branch stock normalization, negative-stock guards, multi-unit math, and bulk CSV cloud recovery merging. |
| `productExpiryAlerts.test.ts` | Product `MFD`/`EXP` date validation, expiry threshold classification, and inventory expiry alert generation. |
| `csvBulkImport.test.ts` | Selectable-column CSV parsing, `MFD`/`EXP` columns, multi-variant rows, and self-healing SKU/unit defaults. |
| `chequeAccounting.test.ts` | Vendor/customer-linked cheque registration, bounce recalculation, clearance bank sync, and 3rd-party supplier endorsements. |
| `systemAlertsDb.test.ts` | Unified `/systemAlerts` sanitization, resolved/cleared persistence across Dashboard → Analyse archive, and Firestore payload rules. |
| `deletionTombstones.test.ts` | Permanent deletion tombstones, pending cloud-delete retries, remote deletion detection, audit-log purge, and IDB hydration filtering. |
| `websiteAnalytics.test.ts` | Storefront visitor dwell time, device split, product funnel views, and staff preview filtering. |
| `auditRegressionFixes.test.ts` | Floating-point precision, void handling, and cross-branch isolation regression guards. |
| `mysqlSecurityPolicy.test.ts` | Table allowlists, SQL identifier validation, dangerous migration blocking, SSRF firewall, and role checks. |
| `reportingAnalytics.test.ts` | Party balances, dead stock / never-sold-since-arrival filters, vendor/staff sales, peak times, and visitor reports. |
| `variantsVouchersAlerts.test.ts` | Multi-variant stock rollups, CSV column presets, `<BRANCH>RV<YY><MM><DD><XXX>` vouchers, and operational alerts. |
| `returnsLockPaperWebOffers.test.ts` | Same/cross-branch anti-double-return lock, 5-section Document Paper overrides, and branch-scoped Web Offers. |
| `manualReturnAuditRbacSync.test.ts` | No-bill manual return arrival/sales caps, catalog fraud scanning, below-cost alerts, custom auto-sync intervals, and RBAC catalog validation. |
| `productAuditNavigation.test.ts` | Click-to-origin alert navigation targets and Product Lifecycle Audit dossier metrics. |
| `lazyWithRetry.test.ts` | Chunk-load retry resilience across lazy-loaded workspace modules. |

</details>

```text
├── server.ts                                 # Express server (OWASP headers, rate limit, SSRF & SQL bridge)
├── firestore.rules                           # Security rules across 31 operational Firestore collections
├── firebase-blueprint.json                   # Firestore entity schema blueprint
├── firebase-applet-config.json               # Firebase project SDK & database configuration
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # Initial Firestore & super_admin bootstrap instructions
├── FUTURE_PLANS.txt                          # Long-term feature roadmap
└── src/
    ├── App.tsx                               # Storefront / Terminal routing, ErrorBoundary, lazy loading & theme sync
    ├── types.ts                              # Shared TypeScript interfaces & domain contracts
    ├── context/AppContext.tsx                # Central reactive state, offline sync, tombstones & Firestore orchestration
    ├── lib/                                  # Firebase SDK bridge, DB router & MySQL adapter
    ├── data/                                 # Currencies, initial defaults & 18-module / 23-settings RBAC definitions
    ├── __tests__/                            # 20 Vitest suites (133 tests)
    ├── utils/                                # 35 domain engines (P&L, cash drawer, returns, cheques, tombstones, alerts, PDF/thermal print, CSV, IDB)
    └── components/
        ├── dashboard/                        # RoleDashboard (KPIs + Operational/Expiry/Security Alerts) & Storefront metrics
        ├── pos/                              # PosTerminal, Variant Picker, 3-Tab Returns/Vouchers, Bill Tracking & Receipt Modal
        ├── inventory/                        # InventoryManager (MFD/EXP, Variants, CSV), Barcode Studio & Product Audit Dossier
        ├── accounting/                       # AccountingDashboard (P&L, Balance Sheet, Cheques Vault & 3rd-Party Endorsement)
        ├── vendors/ & inward/                # VendorManager, VendorReturnModal & InwardPOManager (PO / GRN)
        ├── credit/ & closing/                # CustomerCreditLedger & DayClosingManager (Z-Reports)
        ├── reports/ & analyse/               # SalesReports (6 printable tabs) & AnalyseDashboard (10 BI views + Alerts DB)
        ├── transfers/, remnants/, tailoring/ # STN logistics, clearance offcuts & tailoring workshop
        ├── wholesale/, storefront/, chat/, notifications/ # B2B orders, public catalog, live branch chat & WhatsApp center
        └── settings/                         # SettingsManager (23 specialized tabs across 5 configuration groups)
```

---

## 🗺️ Roadmap

- **Dye-Lot & Shade Batch Alerts**: Warn cashiers before cutting across differing dye batches on one order.
- **Mobile Blind Cycle Count**: Barcode-assisted stocktake with discrepancy approval gates.
- **Multi-Counter Parked Cart Sync**: Hand off held carts between POS terminals within a branch.
- **WhatsApp Business Cloud API & GSTR-1 / Tally Exports**: Server-side PDF dispatch and statutory exports *(see [`FUTURE_PLANS.txt`](./FUTURE_PLANS.txt))*.
