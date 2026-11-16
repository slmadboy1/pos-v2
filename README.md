<div align="center">

# 🧵 Textile POS & Accounting Suite

### **Enterprise Multi-Branch Textile ERP · Cut-Meter POS · Bolt & Remnant Inventory · Cash-Flow Accounting · Bespoke Tailoring · Live Storefront & Visitor Intelligence**

*Purpose-built from the ground up for flagship fabric showrooms, multi-branch textile retail chains, bespoke tailoring workshops, and B2B mill wholesalers.*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Firebase Firestore" src="https://img.shields.io/badge/Cloud_Firestore-30_Collections-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="Express + MySQL Bridge" src="https://img.shields.io/badge/Express_%2B_SQL_Bridge-OWASP_Hardened-10B981?style=for-the-badge&logo=express&logoColor=white" />
  <img alt="Vitest 47 Tests" src="https://img.shields.io/badge/Vitest-8_Suites_%C2%B7_47_Tests-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Why This System Exists](#-why-this-system-exists) ·
[Architecture](#%EF%B8%8F-system-architecture) ·
[Feature Deep Dive](#-complete-feature--module-guide) ·
[POS & Returns Engine](#-smart-pos-billing--3-tab-returns-engine) ·
[Cash Flow & Profit Math](#-accounting-cash-drawer--profit-engine) ·
[Security & RBAC](#%EF%B8%8F-11-role-rbac--zero-trust-firestore-security) ·
[Database & Offline Vault](#%EF%B8%8F-data-architecture-30-firestore-collections--offline-vault) ·
[Getting Started](#-getting-started--deployment-guide) ·
[Project Structure](#-repository-structure)

</div>

---

## 🎯 Why This System Exists

Generic retail POS software breaks the moment a store sells fabric off a bolt, settles post-dated mill cheques, handles cross-branch returns, or tracks real drawer cash across shifts. **Textile POS & Accounting Suite** solves these textile-specific pain points natively:

| Real-World Textile Challenge | How **Textile POS & Accounting Suite** Solves It |
| :--- | :--- |
| **Fractional Bolt Cutting** (`2.75m` off a `40m` roll) | Exact decimal deduction per branch (`stockByLocation`) with **atomic Firestore `runTransaction()`** updates so simultaneous counters never overwrite stock. |
| **Negotiated Line Totals** ("Take 4 meters for 2,000") | Edit any cart item's **Total Amount** directly; the remainder locks as a fixed discount, and reducing quantity (`4 -> 3`) preserves the negotiated rate (`500/m -> 1,500`) automatically. |
| **Overpaying on Discounted Returns** | Returns always calculate the **actual post-discount net price paid** (item discounts + proportional invoice discounts + loyalty redemption), never the full sticker MRP. |
| **Lost Customer Bills & Cross-Branch Returns** | **Manual Return (No Bill)** looks up products by barcode/SKU/name and customers across **Loyalty + Vendor `Customer` accounts**; **Multi-Branch Return** strictly verifies `branchcodeyymmddxxx` invoices before restocking & logging inter-branch clearing. |
| **Phantom Cash Drawer Payouts** | Every supplier payout, expense, deposit, and cash refund checks **live physical Cash Flow + open shift float** first—blocking outflows when the drawer lacks cash. |
| **Double-Counted Loyalty Discounts in Profit** | `computePnlMetrics()` isolates line, bill, and loyalty discounts accurately across both current and historical bills, reversing returned COGS so **Net Profit is exact**. |
| **Multi-Branch Data Bleed** | Switching branches strictly isolates **POS stock, bills, shifts, returns, cash drawers, and reports** to that branch; **Global** mode aggregates everything for Super Admins. |
| **End-of-Bolt Offcuts** | Dedicated **Fabric Remnants Clearance** turns `<1.5m` scrap cuts into tracked, discounted SKUs instead of unrecorded shrinkage. |
| **Wi-Fi Dropouts During Counter Rush** | **Offline-First 3-Store IndexedDB Vault** (`TextilePOS_Enterprise_DB`) stores multi-GB product catalogs/images and replays queued POS sales once reconnected. |

---

## 🏗️ System Architecture

### High-Level Platform Topology

```mermaid
flowchart TB
    subgraph Client["🖥️ Browser Client (React 19 + Vite 6 + Tailwind v4)"]
        direction TB
        Router["RootAppRouter<br/>Public Storefront · Staff Login · POS Terminal"]
        Boundary["ModuleErrorBoundary + React.lazy() Code Splitting"]
        Context["AppContext Reactive Store & Sync Engine<br/>(Schema Self-Healer v2.4.0)"]
        IDB[("IndexedDB Vault<br/>TextilePOS_Enterprise_DB<br/>keyval · images · offline_queue")]
    end

    subgraph Cloud["☁️ Firebase Cloud Platform"]
        Auth["Firebase Auth<br/>(Anonymous Terminal Auth)"]
        Sessions["/terminalSessions/{authUid}<br/>Cryptographic Role Bridge"]
        FS[("Cloud Firestore (default)<br/>30 Governed Collections<br/>Atomic runTransaction()")]
    end

    subgraph Server["🛡️ Hardened Node.js / Express Server (server.ts · Port 3000)"]
        SecHeaders["OWASP Security Middleware<br/>CSP · HSTS · X-Frame · Rate Limiter (45/min)"]
        SSRF["SSRF & SQL Identifier Firewall<br/>RFC-1918 & Cloud Metadata Blocker"]
        MySQL[("External MySQL / Cloud SQL<br/>or 1-Click .SQL Dump Exporter")]
    end

    Router --> Boundary --> Context
    Context <-->|"Offline Cache & Queue"| IDB
    Context <-->|"Auth + Role Session"| Auth --> Sessions
    Context <-->|"Real-Time Cloud Sync"| FS
    Sessions -.->|"get() Role Check in firestore.rules"| FS
    Context -->|"POST /api/db/mysql/*"| SecHeaders --> SSRF --> MySQL
```

### Multi-Entry Routing & Fault Isolation
- **Public-First Storefront**: Root URLs (`/`, `/store`, `#/store`, `?view=store`) open the **Customer Storefront** first for instant showroom browsing—even before staff log in.
- **Direct Terminal Deep-Links**: `/pos`, `/terminal`, `/app`, `/admin`, `/dashboard`, or `/login` route directly to the ERP workspace (or Staff Login / PIN screen).
- **Isolated Module Fault Boundaries**: Every workspace runs inside `<ModuleErrorBoundary resetKey={activeTab} />` with lazy-loaded bundles (`React.lazy()` + `<Suspense>`). An error in Accounting or Reports never interrupts an active POS checkout.
- **Live Theme & Favicon Sync**: `Light`, `Dark`, and `System OS` themes synchronize across `documentElement`, `localStorage`, and Firestore `storeSettings`, alongside dynamic tab favicon updates.

---

## 🧩 Complete Feature & Module Guide

### 1. 📊 Role-Adapted Command Dashboard & Storefront Analytics
- **Personalized KPI Deck**: Dynamically adapts cards, operational warnings, and shortcuts to the active operator's role (`Super Admin`, `Cashier`, `Accountant`, `Inventory Manager`, `Tailor Master`, etc.) and selected branch (or `Global` view).
- **Live Website Visitor & Activity Intelligence (`WebsiteAnalyticsSection.tsx`)**:
  - **Timeframes**: `Today`, `Last 7 Days`, `Last 30 Days`, `All Time` + toggle to exclude Staff Preview sessions.
  - **Visitor Telemetry**: Tracks unique visitors (`Visitor #XXXXX`), total sessions, new vs. returning ratio, average dwell time, product views, inquiries, and device split (`Desktop / Tablet / Mobile`).
  - **Catalog Spotlight**: **Most Viewed Product**, **Longest Inspected Product**, **Least Viewed Active Product**, and **Zero-View Catalog Products** (dead-stock alerts) with live branch stock and a 1-click **Product Audit Drawer** + **CSV Export**.

---

### 2. ⚡ Smart POS Billing & 3-Tab Returns Engine

The POS Counter (`PosTerminal.tsx`) is engineered for maximum counter speed without sacrificing textile precision:

#### Precision Billing & Cart Controls
- **Fractional Meterage & Wholesale Tiers**: Sell cut lengths (`0.25m`, `2.75m`, `yards`, `pieces`, `rolls`) with automatic wholesale tier pricing once `minWholesaleQty` is reached.
- **Direct Product Line Total Editing (`posCartLineUtils.ts`)**: Click/edit the total amount of any specific line item (`e.g. 4 units -> 2,000`). The difference automatically becomes a fixed line discount, and decreasing quantity (`4 -> 3`) preserves the derived unit price (`500/unit -> 1,500`) until a new override is entered.
- **Same-Barcode Multi-Price Popups**: Scan a single barcode that carries multiple batches or price tiers (`Standard`, `Clearance`, `Wholesale`, `Grade B`, `Promo`) and pick the exact price on the fly.
- **Quick Loyalty -> Vendor Customer Auto-Sync**: Quick-registering a customer by phone number at checkout simultaneously creates/links a **`Customer`-category Vendor ledger account**, ensuring walk-in loyalty members can always be traced even if they misplace paper bills.
- **Live Stock Guardrails & Product Audit**: Quick search shows only the active branch's stock (`getFabricBranchStock`), displays staff confidential **Cost Cipher** (`Pcode`), lets staff inspect product lifecycle/sourcing via the Eye button, and allows publishing **Web Flash Offers & Storefront Notices** straight from the counter.
- **Split Tenders & Receipt Breakdown**: Combine `Cash`, `Card`, `Bank/UPI`, `Cheque`, and `Store Credit`; view and print receipts with separate **Item Discounts**, **Additional Bill Discounts**, and **Loyalty Points Discount** lines (`58mm / 80mm / A4`).
- **Branch-Stamped Invoice IDs (`branchcodeyymmddxxx`)**: Generates collision-free daily invoice numbers encoding Branch + Year + Month + Day + Sequence (e.g., `MFS261115001`).

#### Unified 3-Tab Return Product Workflow (`ReturnProductFromBillModal.tsx`)
Clicking **RETURN PRODUCT (`-Deduct from Bill`)** opens a single unified workspace that flows straight into the main POS bill (handling exchanges, net cash refunds with drawer balance verification, and customer credit balance adjustments):

| Return Tab | How It Works | Key Built-In Protections |
| :--- | :--- | :--- |
| **1. From Branch Bill** | Searches past invoices belonging strictly to the **active branch**. | Automatically computes **net post-discount unit price** (line + bill + loyalty discounts) so refunds never overpay. |
| **2. Manual Return (No Bill)** | Searches products by **barcode, SKU, name, or color** + optional customer search across **Loyalty & Vendor `Customer` accounts**. | Cashier sets quantity and editable **"Price We Gave"** unit rate when a customer lost their receipt. |
| **3. Multi-Branch Bill** | Accepts an exact invoice number in `branchcodeyymmddxxx` format without pre-listing other branches' bills. | Verifies origin bill only after valid entry, restocks returned meters into the **receiving branch**, and auto-creates an **Inter-Branch Settlement** entry. |

---

### 3. 🏢 Strict Multi-Branch Isolation & Super Admin Global Mode
- **Branch-Scoped Views Everywhere**: Selecting a branch filters POS products, stock quantities, bills, returns, shifts, drawer cash, reports, and analytics strictly to that branch.
- **Super Admin Global Mode**: Selecting **Global** aggregates metrics across all outlets and equips Accounting **Cash Entry** modals with a live **Branch Drawer Selector** displaying each branch's real-time available cash balance.
- **Stock Transfers (`StockTransferManager.tsx`)**: Issue printable **Stock Transfer Notes (STN)** (`Pending -> Dispatched -> Received`) between warehouse and retail outlets.
- **Automated Inter-Branch Clearing**: Reconciles cross-branch return/exchange balances transparently (`interBranchSettlements`).

---

### 4. 📦 Multi-Branch Bolt Inventory, Bulk Images & Landed Cost
- **Rich Textile Master Data**: Track `SKU`, `Barcode`, `Category`, `Weave`, `Color Hex`, `Width (inches)`, `GSM`, `Roll ID`, `Dye Lot`, `Batch`, `Loom`, `HSN Code`, `Tax Slab %`, `Wastage`, and per-branch meterage (`stockByLocation`).
- **Overseas Landed-Cost Calculator**: Convert supplier invoices from foreign currencies (`USD`, `EUR`, `AED`, `INR`, etc.) using **Customs/VAT % + FX Rate** or a **Multiplier Factor**.
- **Bulk CSV Onboarding & Image Auto-Matcher (`imageMatchingEngine.ts`)**: Import hundreds of SKUs via CSV and batch-match dozens of product photos automatically by filename/SKU/barcode with client-side image compression (`imageOptimizer.ts`).

---

### 5. 🏷️ Industrial Barcode & Cost Cipher Studio (`barcodes`)
- **10-Letter Secret Cost Cipher**: Encode numeric cost digits (`0–9`) into a configurable 10-letter store alphabet (e.g., `B L A C K H O R S E`) on shelf/bolt tags so staff can verify floor margins privately.
- **7 Hardware Presets**: `tag_50x25`, `swatch_60x40`, `bale_100x60`, `tag_38x25`, `tag_50x35`, `sheet_a4_24` (24-up A4 grid), and custom millimeter sizes for **Zebra, TSC, Epson, and Star** printers.
- **Visual Layout Customizer**: Position Organization Name (`left_vertical`, `top_header`, `right_vertical`, `bottom`), Price, Cipher, SKU, and Barcode text cleanly before printing.

---

### 6. ✂️ Fabric Remnants & 📐 Bespoke Tailoring Workshop
- **Fabric Remnants Clearance (`remnants`)**: Cut `<1.5m` offcuts from master bolts into discounted remnant SKUs ready for instant barcode sale or clearance display.
- **Bespoke Tailoring & Stitching (`tailoring`)**: Record structured body measurements (Jacket/Shirt/Trouser/Bridal/Custom), link fabric POS orders, assign `Cutting Master` & `Tailor Master`, track due dates, and advance job cards through:
  `Intake → Cutting → Stitching → Fitting → Ready → Delivered`.

---

### 7. 🤝 Vendors, Full Profile Editing, Purchase Orders & Statement Printing
- **Complete Vendor Editing (`vendorProfileUtils.ts`)**: Create and edit vendor profiles across all categories (`Mill / Manufacturer`, `Wholesaler`, `Trader`, `Job Worker`, `Customer`, etc.) with duplicate phone/name validation.
- **Purchase Orders & GRNs (`inward`)**: Issue supplier POs, verify arriving bales with **Goods Received Notes (GRN)**, push received meterage into branch stock, and process **Vendor Returns & Debit Notes** (`executePrintDebitNote`).
- **Date-Range Summary Vendor Ledger Printing (`vendorLedgerUtils.ts` + `generateVendorLedgerHtml`)**:
  - Filter any vendor or `Customer`-category account by `[From Date, To Date]`.
  - Starts accurately with **Opening Balance B/F** on the start date, lists concise summary vouchers (omitting noisy product breakdowns), and reconciles to **Closing & Current Balance**.
  - **Clean Print & PDF Output**: `@media print` rules strictly suppress on-screen **Print** and **Close** toolbars in both browser print previews and exported PDFs.
- **Backup-Before-Delete Guardrail (`vendorBackupUtils.ts`)**: Requires downloading a complete **Vendor Backup Archive (`CSV` + `JSON`)** before deleting a vendor, safely cascading payables/POs/GRNs while **preserving catalog fabric inventory**.

---

### 8. 💼 Cash-Flow Accounting, Cheques Vault, Credit Ledger & Day Closing
- **Unified Cash Drawer Engine (`cashDrawerUtils.ts`)**:
  - Calculates live available drawer cash from the complete **Cash Flow ledger** (`cashTransactions`) plus active **open-shift opening floats** (without double-counting), preserving manual `Cash In` inflows across sales and expenses.
  - Pre-validates every **Supplier Payment**, **Petty Cash Expense**, **Bank Deposit**, and **POS Cash Refund** before allowing execution.
- **Cheques Vault**: Manage incoming customer cheques and outgoing vendor cheques across `Pending → Deposited → Cleared / Bounced` with maturity due alerts.
- **Hand Exchanges Ledger**: Track informal trade cash/stock advances with weavers, karigars, and partner merchants separately from formal POS/bank revenue.
- **Customer Credit Ledger (`credit_ledger`)**: Track credit limits, overdue aging, partial/full repayments (`Cash`, `Card`, `Bank`, `Cheque`), loyalty settlements on cash repayment, and 1-click WhatsApp reminders.
- **Statutory Day Closing & Z-Report (`day_closing`)**: Reconcile physical note/coin denominations against expected shift cash, log **Float Discrepancy Alerts**, lock shifts, and enforce **Super Admin–only** closed-shift reopening.

---

### 9. 🏭 B2B Wholesale, 📈 Reports & Analytics, 🌐 Storefront & ⚙️ 23-Tab Settings
- **B2B Wholesale Desk (`wholesale`)**: MOQ validation, wholesale price sheets, dealer credit terms, and trade dispatch bills.
- **Reports & Margin Intelligence (`reports`, `analyse`)**: Multi-branch comparisons, category/weave velocity, cashier performance, GST/VAT tax schedules, and discount-adjusted product profitability.
- **Customer Storefront, Live Chat & WhatsApp (`storefront`, `whatsapp`)**: Brand hero banner, announcement ticker, live branch stock indicators, **Flash Web Offers**, real-time **Branch Live Chat** (with 24-hour auto-expiry), and **WhatsApp Notification Center**.
- **23-Tab Enterprise Settings Suite (`settings`)**:
  - *Store & Multi-Branch*: Company Profile, Branch Outlets & Receipt Profiles, Inter-Branch Clearing, Storefront Customizer.
  - *POS & Registers*: POS Rules, Terminals, Feature Module Switches, Loyalty Tiers, Branch Chat Admin.
  - *Printing & Fonts*: Invoice Header Customizer, **Receipt Font Studio** (upload custom `TTF/WOFF/WOFF2` fonts & control weight/size across **19+ receipt elements**), Thermal/A4 Printers, Barcode & Cipher Studio.
  - *Catalogs & Media*: 13 Master Taxonomies, Bank Accounts, Bulk Image Studio, Logos & Favicons, WhatsApp Templates.
  - *Security & Infrastructure*: 11-Role Access Control, **Dummy Admin Sandbox Staging**, **Offline IndexedDB Vault Manager**, **SQL Migration Bridge & `.SQL` Exporter**, and Backup/Authorized Wipe.

---

## 💰 Accounting, Cash Drawer & Profit Engine

All revenue, margin, and cash drawer calculations run through pure, unit-tested domain engines (`src/utils/profitCalculation.ts` & `src/utils/cashDrawerUtils.ts`):

### Profit & Loss (`computePnlMetrics`)
$$\text{Net Sales (Excl. Tax)} = \text{Gross Sales} - \text{Discounts (Item + Bill + Loyalty, deduplicated)} - \text{Returns (POS + Standalone)}$$
$$\text{Net COGS} = \max\Big(0,\ \text{Sold Fabric Cost} - \text{Returned Fabric Cost}\Big)$$
$$\text{Gross Profit} = \text{Net Sales (Excl. Tax)} - \text{Net COGS}$$
$$\text{Operating Expenses} = \sum \text{Cash Outflows where } \text{category} \in \{\text{'petty\_cash'},\ \text{'expense'}\}$$
$$\text{Net Profit} = \text{Gross Profit} - \text{Operating Expenses}$$

> **Accuracy Guarantees**:
> - Legacy bills where `loyaltyDiscount` was already baked into `discountTotal` are auto-detected so loyalty discounts are **never double-subtracted**.
> - Cashier KPI profit metrics always compute real revenue minus COGS & expenses (zero hardcoded fallback percentages).
> - Voided invoices (`status === 'VOIDED'` or `paymentStatus === 'VOIDED'`) and non-expense payouts (supplier payments, bank deposits, sale refunds) are excluded from Operating Expenses.

### Cash in Drawer vs. Total Sales Separation

| Metric | What Counts Toward It | What Does NOT Count |
| :--- | :--- | :--- |
| **Total Sales** | All non-voided POS retail, exchange, and wholesale invoices across **all tenders** (`Cash`, `Card`, `Bank`, `Cheque`, `Credit`). | Credit collection repayments (prevents double-counting revenue) & manual drawer top-ups. |
| **Physical Cash in Drawer** | `Open Shift Float` + `Cash Flow Inflows` + `Cash Sales` + `Cash Credit Collections` − `Cash Refunds` − `Expenses` − `Supplier Cash Payouts` − `Bank Deposits`. | **Card**, **Bank/UPI**, **Pending Cheques**, and unpaid **Credit Sales**. |
| **Card & Bank Balances** | Direct card terminal swipes, bank/UPI transfers, cleared incoming cheques, and bank-mode credit collections. | Physical drawer cash & uncollected credit receivables. |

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
    App->>DB: Read/Write Collections (checked via getTerminalRole())
```

### Role Hierarchy (`firestore.rules` & `src/types.ts`)

| Tier | Roles | Key Authority & Enforcement |
| :--- | :--- | :--- |
| **Executive Tier** | `super_admin` | Global multi-branch visibility, staff & role management, authorized database wipes, Dummy Admin approvals, closed Z-report reopening. |
| **Managerial Tier** | `branch_admin`, `store_manager` | Branch POS overrides, invoice voiding (requires `voidReason` + `authorizedBy`), supplier & credit management, branch shifts & deletions. |
| **Specialist Managers** | `accountant`, `inventory_manager`, `wholesale_manager` | Domain authority across P&L/Balance Sheet/Cheques, bolt inventory/POs/remnants, or B2B wholesale ledgers. |
| **Counter & Workshop** | `cashier`, `cutting_master`, `tailor_master`, `staff` | Fast POS checkout, live chat, assigned tailoring stages, and counter shift operations. |
| **Oversight** | `auditor` | Organization-wide reporting, discrepancy inspection, stock & cash audits without destructive write access. |

### OWASP Hardening on Express Server (`server.ts`)
- **HTTP Security Headers**: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`.
- **Rate Limiting**: `45 requests / minute / IP` with `Retry-After` headers on `/api/db/mysql/*`.
- **SSRF Firewall**: Blocks loopback (`127.0.0.1`, `localhost`, `::1`), cloud metadata (`169.254.169.254`, `metadata.google.internal`), RFC-1918 private networks, and non-DB ports.
- **SQL Injection Defense**: Strict identifier regex allowlists (`/^[a-zA-Z0-9_]{1,64}$/`), parameterized `REPLACE INTO` / `DELETE` statements, and disabled raw unauthenticated `GET /api/db/mysql/:table` (`403 Forbidden`).

---

## 🗄️ Data Architecture (30 Firestore Collections & Offline Vault)

Governed by `firebase-blueprint.json`, `firestore.rules`, and **Schema Self-Healer v2.4.0** (`src/utils/dbSchemaMigrator.ts`):

| Domain | Collections (`30 Total`) | Sync & Protection Highlights |
| :--- | :--- | :--- |
| **Catalog & Clearance** | `fabrics`, `fabricRemnants` | Atomic `runTransaction()` meterage deltas (`applyAtomicFabricStockDeltasToFirestore`) on sales. |
| **POS & Drawer Shifts** | `sales`, `returns`, `posShifts`, `floatDiscrepancyAlerts`, `dayClosingReports` | Voiding requires `voidReason` + `authorizedBy`; shifts track real opening float & Cash Flow inflows. |
| **Storefront & Customers** | `customers`, `branchChats`, `tailoringOrders`, `storefrontSessions` | Anonymous storefront telemetry write; staff-only reads & 24h TTL chat cleanup. |
| **Vendors & B2B Trade** | `suppliers`, `supplierTransactions`, `purchaseOrders`, `inwardPurchaseOrders`, `goodsReceivedNotes`, `wholesaleOrders` | Vendor delete cascades POs/GRNs/txs cleanly after mandatory backup while keeping `fabrics`. |
| **Inter-Branch Logistics** | `stockTransfers`, `stockTransferNotes`, `interBranchSettlements` | Tracks STN transfers and cross-branch return/exchange clearing balances. |
| **Accounting & Banking** | `customerCreditAccounts`, `customerCreditTxs`, `bankAccounts`, `cashTransactions`, `cheques`, `handExchanges` | Strict drawer/bank/credit/cheque separation and maturity reminders. |
| **Security & Governance** | `staffUsers`, `terminalSessions`, `storeSettings`, `activityLogs` | Bootstrap mode active until `/storeSettings/global_config` is saved; full RBAC enforced thereafter. |

### 3-Store Offline IndexedDB Vault (`TextilePOS_Enterprise_DB`)
1. `keyval`: High-capacity offline mirror surpassing `localStorage`'s 5MB cap.
2. `images`: Compressed fabric swatches, product photos, logos, and custom receipt fonts.
3. `offline_queue`: Queued offline POS invoices, inventory edits, and cash collections replayed automatically when back online.

---

## 🛠️ Technology Stack

| Layer | Technologies & Versions |
| :--- | :--- |
| **Frontend UI** | React `19.0.1`, TypeScript `~5.8.2`, Vite `6.2.3`, Tailwind CSS `^4.1.14`, Lucide React `^0.546.0`, Motion `^12.23.24` |
| **Cloud Backend & Auth** | Firebase JS SDK `^12.18.0` (Cloud Firestore `(default)` + Anonymous Auth), Audited `firestore.rules` |
| **Local Storage Engine** | Browser IndexedDB (`TextilePOS_Enterprise_DB`) + Navigator Persistent Storage API + `localStorage` cache |
| **Full-Stack Server** | Node.js, Express `^4.21.2`, `tsx` `^4.21.0`, `mysql2` `^3.24.6`, `dotenv` `^17.2.3` |
| **Testing & Quality** | Vitest `^5.1.0` (8 test files · 47 tests), `tsc --noEmit`, ESLint `^10.14.0` + `@firebase/eslint-plugin-security-rules` |

---

## 🚀 Getting Started & Deployment Guide

### Prerequisites
- **Node.js** `18+` (`20+` LTS recommended)
- **npm** `9+`
- A **Firebase project** with Cloud Firestore `(default)` provisioned

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment & Firebase
1. Copy `.env.example` if customizing `PORT`, `APP_URL`, or optional MySQL defaults (`MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`).
2. Add your Firebase Web App config to `/firebase-applet-config.json`:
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

### 3. Enable Auth & Publish Security Rules
In **Firebase Console**:
1. **Authentication → Sign-in method**: Enable **Anonymous** sign-in *(required for `/terminalSessions/{authUid}` staff role verification and storefront telemetry)*.
2. **Firestore Database → Rules**: Paste [`firestore.rules`](./firestore.rules) and click **Publish**.

### 4. First-Time Super Admin Setup (Fresh Database)
Follow [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt):
1. Create `/staffUsers/usr_superadmin` in Firestore *(Document ID **must** match the `id` field)*.
2. Sign in with the temporary `superadmin` credentials, then immediately update the password & PIN in **Settings → Access Control** (auto-scrubs cleartext credentials in Firestore).
3. Open **Settings → Company Profile** and click **Save** to create `storeSettings/global_config`, engaging full RBAC mode.

### 5. Run Locally & Verify
```bash
npm run dev                  # Start Express + Vite dev server on http://localhost:3000
npm test                     # Run all 8 Vitest suites (47 tests)
npm run lint                 # Strict TypeScript check (tsc --noEmit)
npx eslint firestore.rules   # Static security audit of Firestore rules
npm run build                # Build production bundle to dist/
npm start                    # Serve hardened Express + dist/ in production
```

<details>
<summary><strong>🧪 Automated Test Coverage (8 Suites · 47 Tests in <code>src/__tests__/</code>)</strong></summary>

| Test Suite | Verified Domain Rules |
| :--- | :--- |
| `profitCalculation.test.ts` | `computePnlMetrics()` net sales, deduplicated item/bill/loyalty discounts, COGS reversal, petty cash vs. sale refund isolation, and voided bill exclusion. |
| `rbacAndInvoicing.test.ts` | 11-role permission matrices, `super_admin` authority, and collision-free `branchcodeyymmddxxx` daily invoice sequencing. |
| `accountingLoyaltyAndVendor.test.ts` | Cash-only loyalty accrual, zero-default cash drawer float calculations, net owner equity reconciliation, and backup-first vendor deletion. |
| `posCashBranchReturnsLedger.test.ts` | Cash Flow + open shift float drawer balance (no double counting), POS cart total override & unit-rate lock on qty reduction, multi-branch `branchcodeyymmddxxx` parsing, and date-range vendor ledger calculations. |
| `ledgerStagingLoyaltyReceipt.test.ts` | Ledger running balance accuracy, dummy-admin staging queues, loyalty receipt formatting, and post-discount return pricing. |
| `productInventoryUtils.test.ts` | Per-branch `stockByLocation` normalization, negative-stock guards, and multi-unit inventory calculations. |
| `csvBulkImport.test.ts` | Bulk CSV fabric parsing, field validation, and self-healing SKU/tax/unit defaults. |
| `websiteAnalytics.test.ts` | Storefront visitor aggregation, dwell-time computation, device splits, Most/Least/Zero-view ranking, and staff preview exclusion. |

</details>

---

## 📂 Repository Structure

```text
├── server.ts                                 # Hardened Express server (OWASP headers, SSRF firewall, MySQL bridge)
├── firestore.rules                           # 30-collection ABAC/RBAC Firestore security rules
├── firebase-blueprint.json                   # Entity schema & collection architecture blueprint
├── firebase-applet-config.json               # Firebase project SDK configuration
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules config
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # Custom /staffUsers/usr_superadmin bootstrap guide
├── FUTURE_PLANS.txt                          # Product roadmap
└── src/
    ├── App.tsx                               # Public/Terminal routing, lazy code splitting, ErrorBoundary & theme sync
    ├── types.ts                              # Core TypeScript domain contracts
    ├── context/AppContext.tsx                # Central reactive state, offline sync queue & Firestore orchestration
    ├── lib/firebase.ts                       # Firebase SDK init, atomic runTransaction stock deltas & diagnostics
    ├── data/                                 # Currencies & default store taxonomies
    ├── __tests__/                            # 8 Vitest regression suites (47 tests)
    ├── utils/
    │   ├── profitCalculation.ts              # Deduplicated P&L, COGS reversal & margin accounting engine
    │   ├── cashDrawerUtils.ts                # Cash Flow + open shift float availability validator
    │   ├── posCartLineUtils.ts               # Line total override & unit-rate lock calculator
    │   ├── returnPriceUtils.ts               # Post-discount return pricer & branchcodeyymmddxxx parser
    │   ├── vendorProfileUtils.ts             # Vendor profile CRUD validation & duplicate guard
    │   ├── vendorLedgerUtils.ts              # Date-range opening-to-current vendor ledger builder
    │   ├── vendorBackupUtils.ts              # Pre-deletion CSV/JSON vendor archive generator
    │   ├── indexedDBStorage.ts               # 3-store IndexedDB vault (keyval, images, offline_queue)
    │   ├── dbSchemaMigrator.ts               # Schema v2.4.0 self-healing sanitizer & health auditor
    │   ├── websiteAnalyticsUtils.ts          # Storefront visitor, dwell-time & product view engine
    │   ├── printBarcodes.ts                  # Zebra/TSC/Epson/Star Code128 label & 10-letter cost cipher renderer
    │   ├── printReceipt.ts                   # 58mm/80mm/A4 receipt, debit note & summary ledger HTML/print spooler
    │   ├── invoiceNumberUtils.ts             # Branch-scoped `branchcodeyymmddxxx` generator
    │   ├── imageMatchingEngine.ts            # Bulk filename-to-SKU photo auto-matcher
    │   └── customFontManager.ts              # TTF/WOFF/WOFF2 receipt & brand font loader
    └── components/
        ├── Navbar.tsx                        # Responsive top bar, live KPI bar, branch/operator switcher & drawer
        ├── auth/LoginScreen.tsx              # Staff username/password & PIN login portal
        ├── dashboard/                        # RoleDashboard & WebsiteAnalyticsSection
        ├── pos/                              # PosTerminal, ReturnProductFromBillModal, BillTrackingModal & ReceiptPrintModal
        ├── inventory/                        # InventoryManager, BarcodePrinterManager & ProductDetailAuditModal
        ├── remnants/                         # FabricRemnantsManager
        ├── tailoring/                        # TailoringManager
        ├── inward/                           # InwardPOManager (POs & GRNs)
        ├── transfers/                        # StockTransferManager (STNs)
        ├── vendors/                          # VendorManager & VendorReturnModal
        ├── credit/                           # CustomerCreditLedger
        ├── accounting/                       # AccountingDashboard (P&L, Balance Sheet, Cheques, Hand Exchanges)
        ├── closing/                          # DayClosingManager (Z-Reports & Shift Audit)
        ├── wholesale/                        # WholesaleManager
        ├── reports/                          # SalesReports
        ├── analyse/                          # AnalyseDashboard
        ├── storefront/                       # CustomerStorefront (Public showcase, Flash Offers & Telemetry)
        ├── chat/                             # Branch Live Chat Inbox
        ├── notifications/                    # WhatsAppCenter
        └── settings/                         # SettingsManager + 17 specialized configuration tabs
```

---

## 🗺️ Roadmap (`FUTURE_PLANS.txt`)

- **Dye-Lot & Shade Batch Tracking**: Alert counter staff before cutting across different dye batches on the same order.
- **Mobile Blind Cycle Count Mode**: Barcode-assisted stocktake with discrepancy approval gates for Auditors & Store Managers.
- **Multi-Counter Parked Cart Sync**: Seamless multi-terminal bill handoffs within a branch.
- **Server-Side WhatsApp Business Cloud API**: Background PDF invoices, tailoring milestone alerts, and automated overdue reminders.
- **Full Online Storefront Checkout & Statutory GSTR-1 / Tally Exports**: Direct Card/UPI storefront checkout and one-click accounting exports.

---

<div align="center">

**Textile POS & Accounting Suite** — *Engineered for precision meterage, verified cash flow, and zero-compromise multi-branch textile operations.*

</div>
