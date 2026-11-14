<div align="center">

# 🧵 Textile POS & Accounting Suite

### **Enterprise Multi-Branch Textile ERP · Cut-Meter POS · Bolt & Remnant Inventory · Double-Entry Style Accounting · Bespoke Tailoring · Live Storefront & Visitor Intelligence**

*Built from the ground up for flagship fabric showrooms, multi-branch textile retail chains, bespoke tailoring houses, and B2B mill wholesalers.*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Firebase Firestore" src="https://img.shields.io/badge/Cloud_Firestore-30_Collections-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="Express + MySQL Bridge" src="https://img.shields.io/badge/Express_%2B_SQL_Bridge-OWASP_Hardened-10B981?style=for-the-badge&logo=express&logoColor=white" />
  <img alt="Vitest Tested" src="https://img.shields.io/badge/Vitest-Verified_Suite-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Key Innovations](#-why-this-system-exists) ·
[Architecture](#%EF%B8%8F-system-architecture) ·
[Core Modules](#-complete-module-suite-18-workspaces) ·
[Financial Formulas](#-accounting-cash-drawer--profit-engine) ·
[Security & RBAC](#%EF%B8%8F-11-role-rbac--zero-trust-firestore-security) ·
[Database (30 Collections)](#-data-architecture-30-firestore-collections--sql-bridge) ·
[Getting Started](#-getting-started--deployment-guide) ·
[Project Structure](#-repository-structure)

</div>

---

## 🎯 Why This System Exists

Generic retail POS platforms fail in textile businesses the moment operations hit real-world fabric workflows:

| Real-World Textile Challenge | How **Textile POS & Accounting Suite** Solves It |
| :--- | :--- |
| **Fractional Bolt Cutting** (`2.75m` out of `40m`) | Exact decimal deduction per branch (`stockByLocation`) + **atomic Firestore `runTransaction()`** updates so simultaneous counters never race or overwrite meterage. |
| **Scrap Offcuts & End-of-Bolt Pieces** | Dedicated **Fabric Remnants Clearance Marketplace** converts `<1.5m` offcuts into tracked, discounted SKUs rather than invisible shrinkage. |
| **Phantom Profit on Returned Fabric** | `computePnlMetrics()` automatically calculates `Net Sales = Gross Sales − Discounts − Returns` and **reverses returned fabric cost out of COGS**. |
| **Cash Drawer vs. Digital Tender Confusion** | Separates **Physical Cash in Drawer** (zero default phantom float) from **Card**, **Bank/UPI**, **Cheques**, and **Credit Collections**, alongside statutory **Z-Reports**. |
| **Unpaid Credit Bills Earning Loyalty Points** | Loyalty points accrue **strictly on paid tenders** (`Cash`, `Card`, `Bank`, `Cheque`). Credit bills earn `0` points until cash/bank repayment is collected. |
| **Post-Dated Cheques & Informal Advances** | Dedicated **Cheques Vault** (`Pending → Deposited → Cleared / Bounced`) with maturity due reminders, plus **Hand Exchanges** for weaver/karigar advances. |
| **Destructive Vendor Deletion Corrupted Stock** | Mandatory **Pre-Deletion Vendor Archive Export** (`CSV` / `JSON`) cascades payables, POs, and GRNs cleanly while **keeping physical fabric inventory intact**. |
| **Wi-Fi Outages During Peak Counter Rush** | **Offline-First 3-Store IndexedDB Vault** (`TextilePOS_Enterprise_DB`) caches multi-GB catalogs & images and queues POS invoices for automatic cloud sync. |
| **Opaque Storefront Traffic** | Built-in **Website Visitor & Activity Analytics** tracks unique visitors, dwell time, search keywords, device splits, inquiries, and Most/Least/Zero-view products. |

---

## 🏗️ System Architecture

### High-Level Topology

```mermaid
flowchart TB
    subgraph Client["🖥️ Browser Client (React 19 + Vite 6 + Tailwind v4)"]
        direction TB
        Router["RootAppRouter<br/>Public Storefront / Staff Login / POS Terminal"]
        Boundary["ModuleErrorBoundary + React.lazy() Code Splitting"]
        Context["AppContext State & Sync Engine<br/>(Schema Self-Healer v2.4.0)"]
        IDB[("IndexedDB Vault<br/>TextilePOS_Enterprise_DB<br/>keyval · images · offline_queue")]
    end

    subgraph Cloud["☁️ Firebase Cloud Platform"]
        Auth["Firebase Auth<br/>(Anonymous Terminal Auth)"]
        Sessions["/terminalSessions/{authUid}<br/>Cryptographic Role Bridge"]
        FS[("Cloud Firestore (default)<br/>30 Governed Collections<br/>Atomic runTransaction()")]
    end

    subgraph Server["🛡️ Hardened Node.js / Express Server (server.ts · Port 3000)"]
        SecHeaders["OWASP Middleware<br/>CSP · HSTS · X-Frame · Rate Limiter (45/min)"]
        SSRF["SSRF & SQL Identifier Firewall<br/>RFC-1918 & Metadata IP Blocker"]
        MySQL[("External MySQL / Cloud SQL<br/>or .SQL Dump Exporter")]
    end

    Router --> Boundary --> Context
    Context <-->|"Offline Cache & Queue"| IDB
    Context <-->|"Auth + Session Proof"| Auth --> Sessions
    Context <-->|"Verified Real-Time Sync"| FS
    Sessions -.->|"get() Role Check in firestore.rules"| FS
    Context -->|"POST /api/db/mysql/*"| SecHeaders --> SSRF --> MySQL
```

### Multi-Entry Routing & Fault Isolation (`src/App.tsx`)

- **Public-First Landing**: Visiting `/`, `/store`, `#/store`, or `?view=store` opens the **Customer Storefront** by default—whether staff are logged in or not—allowing instant showroom showcasing.
- **Direct Terminal Deep-Links**: `/pos`, `/terminal`, `/app`, `/admin`, `/dashboard`, or `/login` route authenticated staff straight into the ERP workspace (or prompt Staff Login / PIN unlock).
- **Per-Module Fault Isolation**: Every operational tab runs inside `<ModuleErrorBoundary resetKey={activeTab} />` with lazy-loaded bundles (`React.lazy()` + `<Suspense>`). A runtime error inside Accounting or Analytics never crashes the POS Checkout screen.
- **Global Theme & Dynamic Favicon Sync**: Real-time `Light`, `Dark`, and `System OS` theme switching synchronized across `documentElement`, `localStorage`, and Firebase `storeSettings`, plus live browser tab favicon updates from Branding settings.

---

## 🧩 Complete Module Suite (18 Workspaces)

### 1. 📊 Role-Adapted Command Dashboard (`dashboard`)
- Tailored KPI cards, operational alerts, quick-launch actions, and branch comparisons dynamically scoped to the signed-in operator's role (`Super Admin`, `Accountant`, `Cashier`, `Inventory Manager`, `Cutting/Tailor Master`, etc.).
- **Live Website Visitor & Activity Intelligence (`WebsiteAnalyticsSection.tsx`)**:
  - Timeframe filters: `Today`, `Last 7 Days`, `Last 30 Days`, `All Time`.
  - **KPIs**: Total Sessions, Unique Visitors (`Visitor #XXXXX` generated deterministically from persistent `localStorage` visitor UUID), New vs. Returning Ratio, Avg. Time on Site, Total Product Views, Product Inquiries.
  - **Merchandising Rankings**: **Most Viewed Product**, **Longest Inspected Product**, **Least Viewed Active Product**, and **Zero-View Catalog Products** (dead-stock spotlight) with live stock levels and click-to-inspect drawer.
  - **Intent & Traffic Insights**: Top Search Queries, Most Browsed Fabric Categories, 7-Day Traffic Trend chart, Desktop/Tablet/Mobile breakdown, Staff Preview Session exclusion toggle, Filterable Recent Visitor Sessions table, and **1-Click CSV Export**.

### 2. ⚡ High-Speed Textile POS Counter (`pos`)
- **Fractional & Ready-Made Billing**: Cut by `meters` / `yards` or sell finished `pieces` / `rolls` (`0.25m`, `2.75m`, etc.) with automatic wholesale tier pricing when minimum order quantities (`minWholesaleQty`) are met.
- **Barcode Scanner & Same-Barcode Multi-Price**: Instant SKU/barcode lookup with support for multi-price tier popups (`Standard`, `Clearance Batch`, `Wholesale Tier`, `Grade B`, `Promotion`) on shared barcodes.
- **Over-Stock & Negative-Stock Policy Controls**: Configurable branch rules for low-stock alerts, cost-cipher price checks, and automatic promotional barcode discounts (`%` or fixed amount).
- **Multi-Tender Split Payments**: Combine `Cash`, `Card`, `Bank / UPI`, `Cheque`, and `Store Credit` on one invoice, with automatic change calculation and cash-only loyalty award calculation.
- **Returns, Exchanges & Invoice Tracking (`BillTrackingModal`)**: Full or partial returns, swap exchanges, cross-branch returns, and credit-note adjustments protected by **Manager PIN Override** and mandatory audit reasons (`voidReason`, `authorizedBy`).
- **Branch-Stamped Invoice Numbering (`invoiceNumberUtils.ts`)**: Generates collision-proof daily sequential IDs in `branchcodeyymmddxxx` format (e.g., `MFS261110001` = Branch `MFS` · Year `26` · Month `11` · Day `10` · Sequence `001`) or HQ universal numbering.

### 3. 📦 Multi-Branch Bolt Inventory (`inventory`)
- Track **SKU, Barcode, Category, Weave, Color Hex, Width (inches), GSM, Roll ID, Dye Lot / Master Bundle ID, Batch Number, Loom Number, HSN Code, Tax Slab %, Wastage Meters, and Branch Stock Map** (`stockByLocation`).
- **Overseas Import Landed-Cost Calculator**: Compute true local landed cost from foreign currency (`INR`, `USD`, `EUR`, `AED`, etc.) via **Tax + Customs/VAT Duty % + FX Rate** or **Multiplier Factor**.
- **Bulk CSV Importer & Export**: Batch onboard hundreds of fabric rolls with automatic field validation and self-healing defaults.
- **Bulk Product Image Auto-Matcher (`imageMatchingEngine.ts`)**: Drop 10–200+ fabric photos and automatically match filenames to SKUs, product codes, or barcodes, with client-side WebP/JPEG compression (`imageOptimizer.ts`).

### 4. 🏷️ Industrial Barcode & Cipher Label Studio (`barcodes`)
- **10-Letter Secret Cost Cipher**: Encode numeric wholesale cost digits (`0–9`) using custom store cipher alphabets (e.g., `B L A C K H O R S E`) directly onto printed tags for instant counter margin checks without revealing cost to shoppers.
- **7 Built-In Hardware Presets**: `tag_50x25` (50×25mm), `swatch_60x40` (60×40mm), `bale_100x60` (100×60mm), `tag_38x25`, `tag_50x35`, `sheet_a4_24` (24-up A4 grid), and fully customizable millimeter dimensions.
- **Pre-Print Visual Layout Customizer**: Reposition Organization Name (`left_vertical`, `top_header`, `right_vertical`, `bottom`), Price, Secret Cipher, Product Name, and Barcode Numbers, tuned for **Zebra, TSC, Epson, and Star** label printers.

### 5. ✂️ Fabric Remnants Clearance (`remnants`)
- Dedicated workbench to cut short end-of-bolt pieces (`<1.5m`) out of active master rolls, apply clearance markdowns, tag with standalone remnant SKUs, and sell directly at POS or showcase on clearance racks.

### 6. 📐 Bespoke Tailoring & Stitching Workshop (`tailoring`)
- Structured customer body measurement profiles (Jacket/Shirt/Trouser/Bridal/Custom specs), linked POS fabric orders, craftsman assignments (`Cutting Master` & `Tailor Master`), due-date alerts, and live workflow stages:
  `Intake → Cutting → Stitching → Fitting → Ready → Delivered`.

### 7. 🚚 Supply Chain, Vendors & Inward Goods (`vendors`, `purchase_orders`)
- **Vendor Directory & Payables**: Supplier profiles, categories, GST/Tax IDs, bill-by-bill payable balances, payment recording, and **Automatic Due Date Reminders**.
- **Purchase Orders (PO) & Goods Received Notes (GRN)**: Draft supplier POs, verify arriving mill bales against ordered quantities via GRNs, and push approved meterage directly into branch stock.
- **Vendor Returns & Debit Notes**: Return defective or short-length bolts to mills with automatic payable ledger reductions.
- **Protected Vendor Deletion (`vendorBackupUtils.ts`)**: Blocks accidental supplier deletion until a downloadable **Full Vendor Backup Bundle** (`CSV` + `JSON`) is exported, then cleanly purges `supplierTransactions`, `purchaseOrders`, `inwardPurchaseOrders`, and `goodsReceivedNotes` while **preserving catalog fabric items**.

### 8. 🔄 Stock Transfers & Inter-Branch Clearing (`transfers`)
- Printable **Stock Transfer Notes (STN)** to dispatch bolts from HQ/Warehouse to retail branches with in-transit status tracking (`Pending → Dispatched → Received`).
- **Automated Inter-Branch Settlement Ledger**: When a customer returns or exchanges an invoice bought at **Branch A** inside **Branch B**, an `interBranchSettlements` entry automatically records the cross-branch financial offset until settled via internal transfer, cash, or netted balance.

### 9. 🧾 Customer Credit Ledger (`credit_ledger`)
- Enforce per-customer credit limits, track unpaid invoice aging, record partial or full settlements (`Cash`, `Card`, `Bank`, `Cheque`), adjust customer loyalty points upon settlement, and trigger one-click **WhatsApp Payment Reminders**.

### 10. 💼 Accounting, Banking, Cheques & Hand Exchanges (`accounting`)
- **Consolidated Statements**: Real-time **Profit & Loss (P&L)**, **Balance Sheet** (Assets vs. Liabilities & Verified Net Owner Equity), **Cashflow**, and **Tax / HSN Schedules**.
- **Cheques Vault**: Track both **Incoming Customer Cheques** and **Issued Vendor Cheques** with bank clearing status (`Pending → Deposited → Cleared / Bounced`), clearance dates, and maturity due reminders.
- **Hand Exchanges Ledger**: Track informal short-term textile trade lending/borrowing (weavers, karigars, partner merchants) separately from formal bank/POS sales.
- **Bank Accounts & Petty Cash**: Multi-bank ledgers, counter-to-bank deposits, and categorized operational expenses (`petty_cash`, `expense`).

### 11. 🔐 Statutory Day Closing & Z-Report (`day_closing`)
- Guided end-of-day drawer reconciliation: enter physical **Notes & Coins denominations**, verify expected drawer cash (`Opening Float + Cash Sales + Cash Collections − Cash Refunds − Cash Expenses − Bank Deposits`), inspect **Float Discrepancy Alerts**, lock shifts, and permit **Super Admin–gated** closed-shift reopening with audit logs.

### 12. 🏭 B2B Wholesale Trade Desk (`wholesale`)
- Bulk trade order desk with MOQ validation, wholesale price matrices, dealer credit terms, dispatch manifests, and printable trade invoices.

### 13. 📈 Sales Reports & Intelligence (`reports`, `analyse`)
- Multi-branch sales comparisons, category & weave velocity, cashier performance rankings, margin analysis, GST/VAT tax summaries, and exportable audit reports.

### 14. 🌐 Customer Storefront, Live Chat & WhatsApp Center (`storefront`, `whatsapp`)
- **Live Brand Storefront (`CustomerStorefront.tsx`)**: Customizable hero banner, announcement ticker, featured fabrics, live branch stock visibility, **Flash Web Offers**, and direct WhatsApp product inquiry links.
- **Branch Live Chat (`branchChats`)**: Real-time customer-to-branch messaging desk synced to Firestore with **automatic 24-hour TTL cleanup** on resolved/stale threads.
- **WhatsApp Notification Center (`WhatsAppCenter.tsx`)**: Queue and dispatch digital receipts, overdue credit reminders, cheque maturity alerts, and vendor payment follow-ups.

### 15. ⚙️ 23-Tab Enterprise Settings Suite (`settings`)
Organized into **5 executive groups** inside `SettingsManager.tsx`:
- **Store & Multi-Branch**: Organization Profile (`company`), Branch Outlets & Custom Receipt Profiles (`locations`), Inter-Branch Clearing (`inter_branch_clearing`), Storefront Web Customizer (`web_customizer`).
- **POS & Billing Registers**: POS Rules (`pos_rules`), Register Terminals (`pos_terminals`), Feature Modules On/Off (`feature_modules`), Loyalty Tiers (`loyalty`), Branch Live Chat Admin (`branch_chat`).
- **Receipts, Printing & Hardware**: Invoice Header Customizer (`invoice`), **Receipt Font Studio** with TTF/WOFF/WOFF2 font upload & per-element weight/size control across **19+ receipt parts** (`receipt_fonts`), Thermal & A4 Printers (`printers`), Barcode & Cost Cipher (`barcodes`).
- **Catalogs, Banking & Automation**: **13 Master Taxonomies** (`categories`), Bank Accounts (`banks`), Bulk Product Image Studio (`bulk_images`), Logos & Favicons (`logos`), WhatsApp Templates (`whatsapp`).
- **Security, Cloud & System**: 11-Role Access Control (`access_control`), **Dummy Admin Sandbox Staging** (`dummy_admin`), **Offline IndexedDB Vault Manager** (`offline_storage`), **SQL Migration Bridge & `.SQL` Exporter** (`database_migration`), Full JSON/CSV Backup & Super-Admin Authorized Wipe (`backup`).

---

## 💰 Accounting, Cash Drawer & Profit Engine

Every rupee/dollar in **Textile POS & Accounting Suite** reconciles deterministically via pure, unit-tested domain logic (`src/utils/profitCalculation.ts`):

### Profit & Loss (`computePnlMetrics`)
$$\text{Net Sales (Excl. Tax)} = \text{Gross Sales} - \text{Discounts (Item + Loyalty)} - \text{Returns (POS + Standalone)}$$
$$\text{Net COGS} = \max\Big(0,\ \text{Sold Fabric Cost} - \text{Returned Fabric Cost}\Big)$$
$$\text{Gross Profit} = \text{Net Sales (Excl. Tax)} - \text{Net COGS}$$
$$\text{Operating Expenses} = \sum \text{Cash Outflows where } \text{category} \in \{\text{'petty\_cash'},\ \text{'expense'}\}$$
$$\text{Net Profit} = \text{Gross Profit} - \text{Operating Expenses}$$

> **Strict Expense Isolation**: Cash sale refunds (`category = 'sale'`), bank deposits, and supplier settlements are **never** double-counted as operating expenses in P&L. Voided invoices (`status === 'VOIDED'` or `paymentStatus === 'VOIDED'`) are automatically excluded.

### Cash in Drawer vs. Total Sales Differentiation

| Metric | What Counts Toward It | What Does NOT Count |
| :--- | :--- | :--- |
| **Total Sales** | All non-voided POS retail, exchange, and wholesale invoices across **all tenders** (`Cash`, `Card`, `Bank`, `Cheque`, `Credit`). | Credit collection repayments (prevents double-counting revenue) & petty cash top-ups. |
| **Physical Cash in Drawer** | `Opening Float (default: 0)` + `Cash Sales` + `Cash Credit Collections` + `Cash Inflows` − `Cash Refunds` − `Petty Cash Expenses` − `Bank Deposits`. | **Card**, **Bank/UPI Transfers**, **Pending Cheques**, and unpaid **Credit Sales**. |
| **Card & Bank Deposits** | Direct card terminal swipes, bank/UPI transfers, cleared incoming cheques, and recorded bank-mode credit repayments. | Physical drawer cash & uncollected credit receivables. |
| **Credit Collections** | Repayments recorded in `customerCreditTxs`, cleanly routed to either **Drawer Cash** (if paid in cash) or **Bank Balance** (if paid via card/transfer). | Original sale revenue recognition (already booked on invoice date). |

---

## 🛡️ 11-Role RBAC & Zero-Trust Firestore Security

### Cryptographic Terminal Session Architecture

```mermaid
sequenceDiagram
    actor Staff as Staff Operator
    participant App as POS Client App
    participant Auth as Firebase Auth
    participant TS as /terminalSessions/{authUid}
    participant DB as /staffUsers & Collections

    Staff->>App: Sign in with Username + Password / PIN
    App->>Auth: signInAnonymously() -> authUid
    App->>TS: Write { staffId, role, assignedLocationId }
    Note over TS,DB: firestore.rules verifies:<br/>exists(/staffUsers/staffId) &&<br/>get(/staffUsers/staffId).data.role == request.resource.data.role
    TS-->>App: Session Verified
    App->>DB: Read/Write Collections (evaluated via getTerminalRole())
```

### Role Hierarchy (`firestore.rules` & `src/types.ts`)

| Tier | Roles | Key Authority & Enforcement |
| :--- | :--- | :--- |
| **Executive Tier** | `super_admin` | Unrestricted global multi-branch control, staff creation/role updates, financial/database wipes, Dummy Admin approvals, closed Z-report reopening. |
| **Managerial Tier** | `branch_admin`, `store_manager` | Branch POS overrides, invoice voiding (requires `voidReason` + `authorizedBy`), supplier & credit management, branch shifts & deletions. |
| **Specialist Managers** | `accountant`, `inventory_manager`, `wholesale_manager` | Domain-focused authority across double-entry statements, bank/cheque clearing, bolt inventory/POs/remnants, or B2B wholesale ledgers. |
| **Counter & Workshop** | `cashier`, `cutting_master`, `tailor_master`, `staff` | Fast POS checkout, live chat, assigned tailoring job-card stages, and shift-scoped counter operations. |
| **Read-Mostly Oversight** | `auditor` | Organization-wide reporting, discrepancy inspection, stock & cash audits without destructive write privileges. |

### Dummy Admin Sandbox Mode (`DummyAdminTab.tsx`)
Allow a delegated trainee or temporary manager to work across settings safely: modifications are staged in a pending approval queue (`dummyPendingApprovals`) until a true `super_admin` reviews and **Approves** or **Rejects** them from the Navbar modal.

### OWASP Express Server Hardening (`server.ts`)
- **HTTP Security Headers**: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`.
- **Rate Limiting**: `45 requests / minute / IP` with `Retry-After` headers on all `/api/db/mysql/*` routes.
- **SSRF Firewall**: Blocks loopback (`127.0.0.1`, `localhost`, `::1`), cloud metadata (`169.254.169.254`, `metadata.google.internal`), RFC-1918 private subnets (`10.x`, `172.16-31.x`, `192.168.x`), reserved non-DB ports, and restricted free-hosting hosts.
- **SQL Injection Defense**: Regex allowlisting (`/^[a-zA-Z0-9_]{1,64}$/`) on table & column identifiers, parameterized `REPLACE INTO` / `DELETE` queries, and blocking dangerous keywords (`INTO OUTFILE`, `LOAD_FILE`, `SHUTDOWN`, `GRANT ALL`) on migrations; insecure `GET /api/db/mysql/:table` permanently returns `403 Forbidden`.

---

## 🗄️ Data Architecture (30 Firestore Collections & SQL Bridge)

Governed by `firebase-blueprint.json`, `firestore.rules`, and the **Schema Self-Healer v2.4.0** (`src/utils/dbSchemaMigrator.ts`):

| Domain | Collections (`30 Total`) | Primary Sync & Protection Notes |
| :--- | :--- | :--- |
| **Catalog & Clearance** | `fabrics`, `fabricRemnants` | Atomic `runTransaction()` meterage deltas (`applyAtomicFabricStockDeltasToFirestore`) on sales. |
| **POS & Drawer Shifts** | `sales`, `returns`, `posShifts`, `floatDiscrepancyAlerts`, `dayClosingReports` | Voiding requires `voidReason` (≥3 chars) & `authorizedBy`; returns validate refund payload integrity. |
| **Storefront & Customers** | `customers`, `branchChats`, `tailoringOrders`, `storefrontSessions` | `storefrontSessions` allows anonymous storefront telemetry create/update; staff-only reads & 24h chat cleanup. |
| **Vendors & B2B Trade** | `suppliers`, `supplierTransactions`, `purchaseOrders`, `inwardPurchaseOrders`, `goodsReceivedNotes`, `wholesaleOrders` | Vendor delete safely cascades POs/GRNs/txs after backup export while preserving `fabrics`. |
| **Inter-Branch Logistics** | `stockTransfers`, `stockTransferNotes`, `interBranchSettlements` | Tracks STN transfers and cross-branch return/exchange clearing balances. |
| **Accounting & Banking** | `customerCreditAccounts`, `customerCreditTxs`, `bankAccounts`, `cashTransactions`, `cheques`, `handExchanges` | Full drawer/bank/credit/cheque separation and maturity alerts. |
| **Security & Governance** | `staffUsers`, `terminalSessions`, `storeSettings`, `activityLogs` | Bootstrap mode active while `/storeSettings/global_config` is absent; full RBAC once saved. |

### Offline IndexedDB Vault (`TextilePOS_Enterprise_DB`)
3 dedicated IndexedDB object stores (`src/utils/indexedDBStorage.ts`):
1. `keyval`: High-capacity mirror of operational collections exceeding `localStorage`'s 5MB ceiling.
2. `images`: Compressed fabric swatches, product photos, logos, and uploaded barcode/receipt assets.
3. `offline_queue`: Pending offline POS invoices, inventory edits, and credit collections awaiting automatic cloud replay on reconnect.

### Live MySQL Bridge & `.SQL` Exporter (`server.ts`)
- `POST /api/db/mysql/test` — Verifies remote MySQL/MariaDB server connectivity & database readiness.
- `POST /api/db/mysql/migrate-now` — Creates database/tables directly from generated relational DDL/DML.
- `POST /api/db/mysql/mutate` — Live `REPLACE INTO` / `DELETE` row mirroring with local fallback buffering if unreachable.
- `POST /api/db/mysql/fetch-table` — Sanitized `SELECT * LIMIT 1000` with automatic JSON column hydration.
- **1-Click `.SQL` Dump Export**: Download complete MySQL / PostgreSQL schema + data files for manual phpMyAdmin / pgAdmin import.

---

## 🛠️ Technology Stack

| Layer | Technologies & Versions |
| :--- | :--- |
| **Frontend UI** | React `19.0.1`, TypeScript `~5.8.2`, Vite `6.2.3`, Tailwind CSS `^4.1.14`, Lucide React `^0.546.0`, Motion `^12.23.24` |
| **Cloud Backend & Auth** | Firebase JS SDK `^12.18.0` (Cloud Firestore `(default)` + Anonymous Auth), Hardened `firestore.rules` |
| **Local Storage Engine** | Browser IndexedDB (`TextilePOS_Enterprise_DB`) + Navigator Persistent Storage API + `localStorage` state index |
| **Full-Stack Server** | Node.js, Express `^4.21.2`, `tsx` `^4.21.0`, `mysql2` `^3.24.6`, `dotenv` `^17.2.3` |
| **Quality & Security** | Vitest `^5.1.0`, TypeScript Compiler (`tsc --noEmit`), ESLint `^10.14.0` + `@firebase/eslint-plugin-security-rules` |

---

## 🚀 Getting Started & Deployment Guide

### Prerequisites
- **Node.js** `18+` (LTS `20+` recommended)
- **npm** `9+`
- A **Firebase project** with Cloud Firestore `(default)` provisioned

### Step 1: Install Dependencies
```bash
npm install
```

### Step 2: Configure Environment & Firebase

1. Copy `.env.example` if customizing runtime variables (`PORT`, `APP_URL`, optional MySQL defaults `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`).
2. Add your Firebase Web App credentials to `/firebase-applet-config.json`:
```json
{
  "apiKey": "YOUR_API_KEY",
  "authDomain": "YOUR_PROJECT.firebaseapp.com",
  "projectId": "YOUR_PROJECT_ID",
  "storageBucket": "YOUR_PROJECT.firebasestorage.app",
  "messagingSenderId": "YOUR_SENDER_ID",
  "appId": "YOUR_APP_ID",
  "firestoreDatabaseId": "(default)"
}
```

### Step 3: Enable Auth & Publish Firestore Rules
In **Firebase Console**:
1. Go to **Authentication → Sign-in method** and **Enable `Anonymous`** sign-in *(required for `/terminalSessions/{authUid}` staff session binding and storefront telemetry)*.
2. Go to **Firestore Database → Rules**, paste the contents of [`firestore.rules`](./firestore.rules), and click **Publish** *(review and customize rules before broad production rollout)*.

### Step 4: First-Time Custom Super Admin Setup (Fresh Database)
When connecting to a brand-new empty Firestore database, follow [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt) to create your bootstrap owner account:
1. Create collection **`staffUsers`** with Document ID **`usr_superadmin`** *(Document ID **must** equal the `id` field)*.
2. Sign in on the app with the temporary credentials from the guide (`username: "superadmin"`).
3. **Immediately** go to **Settings → Staff & Users** and change the temporary password & PIN (saving inside the app scrubs cleartext credentials to `[SECURED_...]` in Firestore).
4. Open **Settings → Organization Profile** and click **Save** to write `storeSettings/global_config`, automatically ending bootstrap mode and engaging full RBAC verification.

### Step 5: Run Development Server (Port `3000`)
```bash
npm run dev
```
Starts the Express API server + Vite SPA middleware on **`http://localhost:3000`**.

### Step 6: Verification, Tests & Production Build
```bash
npm run lint                 # Strict TypeScript check (tsc --noEmit)
npm test                     # Run all Vitest regression suites (4 suites)
npx eslint firestore.rules   # Static security audit of Firestore rules
npm run build                # Build optimized Vite production bundle to dist/
npm start                    # Serve hardened Express + static dist/ in production
```

<details>
<summary><strong>🧪 Automated Test Coverage Overview (4 Vitest Suites in <code>src/__tests__/</code>)</strong></summary>

| Test Suite | Verified Invariants |
| :--- | :--- |
| `profitCalculation.test.ts` | `computePnlMetrics()` gross sales, discounts, POS & standalone returns, COGS reversal, petty cash vs. sale refund exclusion, voided invoice exclusion, and margin accuracy. |
| `rbacAndInvoicing.test.ts` | 11-role permission matrices, `super_admin` privileges, and collision-free `branchcodeyymmddxxx` daily invoice sequence generation. |
| `accountingLoyaltyAndVendor.test.ts` | Cash-only loyalty accrual rules, zero-default cash drawer float calculations, net owner equity reconciliation, and backup-first vendor cascading cleanup. |
| `websiteAnalytics.test.ts` | Storefront visitor aggregation, dwell-time calculation, returning visitor rates, device splits, Most/Least/Zero-view ranking, and staff preview exclusion. |

</details>

---

## 📂 Repository Structure

```text
├── server.ts                                 # Hardened Express server (OWASP headers, SSRF firewall, MySQL bridge)
├── firestore.rules                           # 30-collection ABAC/RBAC Firestore security rules
├── firebase-blueprint.json                   # Entity schema & collection architecture blueprint
├── firebase-applet-config.json               # Firebase project SDK configuration
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules config
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # Custom /staffUsers/usr_superadmin bootstrap template & guide
├── FUTURE_PLANS.txt                          # Multi-phase roadmap (dye-lot batches, blind stocktake, WhatsApp API)
├── .env.example                              # Runtime environment template
└── src/
    ├── App.tsx                               # Public/Terminal routing, lazy module splitting, ErrorBoundary & theme sync
    ├── types.ts                              # Enterprise TypeScript domain contracts (2,000+ lines)
    ├── context/AppContext.tsx                # Central reactive state, offline sync queue & Firestore orchestration
    ├── lib/firebase.ts                       # Firebase SDK init, runTransaction stock deltas, structured diagnostics
    ├── data/                                 # Currencies & initial taxonomies/defaults
    ├── __tests__/                            # Vitest regression test suites (P&L, RBAC, Loyalty/Vendor, Analytics)
    ├── utils/
    │   ├── profitCalculation.ts              # Net sales, COGS reversal & operating expense accounting engine
    │   ├── indexedDBStorage.ts               # 3-store IndexedDB vault (keyval, images, offline_queue)
    │   ├── dbSchemaMigrator.ts               # Schema v2.4.0 self-healing sanitizer & health auditor
    │   ├── websiteAnalyticsUtils.ts          # Storefront visitor, product view & dwell-time aggregation engine
    │   ├── printBarcodes.ts                  # Zebra/TSC/Epson/Star Code128 label & 10-letter cost cipher renderer
    │   ├── printReceipt.ts                   # 58mm/80mm/A4 receipt renderer & typography weights
    │   ├── invoiceNumberUtils.ts             # Branch-scoped `branchcodeyymmddxxx` generator
    │   ├── vendorBackupUtils.ts              # Pre-deletion CSV/JSON vendor ledger archive generator
    │   ├── imageMatchingEngine.ts            # Bulk filename-to-SKU photo auto-matcher
    │   └── customFontManager.ts              # TTF/WOFF/WOFF2 receipt & organization brand font loader
    └── components/
        ├── Navbar.tsx                        # Responsive top bar, KPI ticker, branch/operator switcher & mobile drawer
        ├── auth/LoginScreen.tsx              # Staff username/password & PIN login portal
        ├── dashboard/                        # RoleDashboard & WebsiteAnalyticsSection
        ├── pos/                              # PosTerminal & BillTrackingModal
        ├── inventory/                        # InventoryManager & BarcodePrinterManager
        ├── remnants/                         # FabricRemnantsManager
        ├── tailoring/                        # TailoringManager
        ├── inward/                           # InwardPOManager (POs & GRNs)
        ├── transfers/                        # StockTransferManager (STNs)
        ├── vendors/                          # VendorManager
        ├── credit/                           # CustomerCreditLedger
        ├── accounting/                       # AccountingDashboard (P&L, Balance Sheet, Cheques, Hand Exchanges)
        ├── closing/                          # DayClosingManager (Z-Reports & Shift Audit)
        ├── wholesale/                        # WholesaleManager
        ├── reports/                          # SalesReports
        ├── analyse/                          # AnalyseDashboard
        ├── storefront/                       # CustomerStorefront (Public showcase, Flash Offers & Telemetry)
        ├── chat/                             # Branch Live Chat Inbox & 24h Auto-Cleanup Settings
        ├── notifications/                    # WhatsAppCenter
        └── settings/                         # SettingsManager + 18 specialized configuration modules
```

---

## 🗺️ Roadmap (`FUTURE_PLANS.txt`)

- **Dye-Lot & Shade Batch Tracking**: Prevent subtle color mismatches across garments by warning counters when cutting across two dye batches.
- **Mobile Blind Cycle Count Mode**: Barcode-assisted physical stocktake with shrinkage/overage approval gates for Auditors & Store Managers.
- **Multi-Counter Parked Cart Sync**: Hand off active multi-counter textile bills seamlessly across registers within a branch.
- **Automated Server-Side WhatsApp Business Cloud API**: Background PDF invoices, tailoring milestone alerts, and automated overdue reminders.
- **Full Online Checkout & GSTR-1 / Tally Exports**: Direct UPI/Card storefront checkout plus one-click statutory tax & accounting export bundles.

---

<div align="center">

**Textile POS & Accounting Suite** — *Engineered for precision meterage, verified accounting, and zero-compromise multi-branch retail operations.*

</div>
