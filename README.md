# 🧵 Textile POS & Accounting Suite

> **From Cut-Meter Counter to Consolidated Balance Sheet & Live Storefront Intelligence**  
> Built specifically for **fabric showrooms, multi-branch retail chains, bespoke tailoring workshops, and B2B textile wholesalers**.

Retail POS tools break the moment you cut **2.75 meters** from a 40-meter bolt, recover **1.2-meter remnants** for clearance, reverse returned fabric cost out of COGS, track post-dated cheques, reconcile cross-branch returns, or keep billing during Wi-Fi outages.

**Textile POS & Accounting Suite** unifies **POS Billing, Bolt & Remnant Inventory, Bespoke Tailoring, Vendor SCM, Multi-Branch Clearing, Full Double-Entry Style Accounting, and a Live Customer Storefront with Visitor Analytics** into one fast, offline-capable platform.

---

## ✨ Key System Highlights

| Capability | How It Protects Revenue & Saves Hours |
| :--- | :--- |
| **True Profit & COGS Reversal** | Net Sales (`Gross Sales − Discounts − Returns`) automatically reverses returned fabric cost out of **COGS**, preventing phantom margin inflation after returns or credit-note adjustments. |
| **Cash Drawer & Equity Precision** | **Zero default phantom float** on drawer open; separates **Cash in Drawer**, **Card / Bank Transfers**, **Cheques**, and **Credit Collections** cleanly; computes verified **Net Owner Equity** across assets and liabilities. |
| **Cash-Only Loyalty Protection** | Loyalty points accrue **exclusively on paid tenders** (`Cash`, `Card`, `Bank`, `Cheque`)—unpaid **Credit** invoices award zero points until settled. |
| **Cheque Vault & Due Reminders** | Manages incoming and issued cheques across `Pending → Deposited → Cleared / Bounced` lifecycles with automatic maturity alerts and **cheque & vendor payable due reminders**. |
| **Backup-First Vendor Deletion** | Enforces mandatory pre-deletion **account & ledger backup export** (`CSV` / `JSON`) before cascading vendor-scoped payables, POs, and GRNs—while keeping physical fabric stock intact. |
| **Website Visitor & Product Analytics** | Captures live storefront **visitors, dwell time, search queries, device splits, conversion inquiries, Most Viewed / Least Viewed / Zero-View fabrics**, and filterable session logs with **CSV export**. |
| **Atomic Multi-Counter Stock** | Uses **Firestore `runTransaction()`** stock deltas so simultaneous POS registers cutting from the same branch bolt never overwrite each other. |
| **Offline-First IndexedDB Vault** | Stores multi-GB product catalogs and queues POS invoices locally during network drops, syncing automatically once back online. |

---

## 🧭 Architecture & Module Suite

### 1. ⚡ High-Speed Textile POS Counter
- **Fractional Cut-Meter & Unit Billing**: Sell by meters, yards, pieces, or rolls with exact decimal deduction from bolts.
- **Multi-Tender Split Payments**: Combine `Cash`, `Card`, `Bank/UPI`, `Cheque`, and `Store Credit` on a single bill.
- **Multi-Device Register Shifts**: Shift locking, prior closing carry-forward suggestions (with clean `0` default when unconfigured), denomination counting (`Notes & Coins`), and automatic **Float Discrepancy Alerts**.
- **Returns, Exchanges & Invoice Lookup**: Full cash refunds, exchanges, and customer credit-note adjustments with **Manager PIN Overrides** and automatic cross-branch inventory restocking.
- **Print Studio (`58mm`, `80mm`, `A4`)**: Custom thermal headers/footers, monochrome logos, GST/VAT breakdowns, and uploaded **TTF / WOFF / WOFF2 Brand Fonts**.

### 2. 📦 Bolt Inventory, Secret Cost-Cipher Barcodes & Remnants
- **Multi-Branch Inventory Matrix**: Track roll meterage, weaves, grades, widths, finishes, wholesale/retail tiers, and branch stock allocations.
- **13 Master Taxonomies**: Standardized Categories, Weaves, Units, Grades, Widths, Finishes, Tax Slabs, Counters, Petty Cash Heads, and Vendor Categories.
- **10-Letter Secret Cost Cipher**: Encode wholesale cost digits (`0–9`) directly onto Code128 labels printed for **Zebra, TSC, Epson, and Star** hardware.
- **Bulk CSV Importer & Bulk Image Auto-Matcher**: Match 10–200+ product photos automatically to SKUs and barcodes in batches.
- **Fabric Remnants Clearance Marketplace**: Isolate short bolt ends (`<1.5m`) with instant markdown pricing to turn scrap cutoffs into revenue.

### 3. ✂️ Bespoke Tailoring & Stitching Workshop
- Store structured customer body measurements for suiting, bridal, and custom orders.
- Assign job cards directly to **Cutting Masters** and **Tailor Masters** with delivery deadlines and live pipeline stages (`Intake → Cutting → Stitching → Fitting → Ready → Delivered`).

### 4. 🚚 Supply Chain, Vendor Protection & Inter-Branch Clearing
- **POs & Goods Received Notes (GRN)**: Verify bale deliveries against mill purchase orders and push approved meterage into branch stock.
- **Safe Vendor Offboarding**: Before deleting a supplier, generates a downloadable **Vendor Archive Bundle** and cleanly cascades deletions across supplier transactions, inward POs, and GRNs without destroying physical inventory items.
- **Stock Transfer Notes (STN) & Clearing Ledger**: Move fabric between branches with printable STNs and automated **Inter-Branch Settlement** tracking (including cross-branch customer returns).
- **B2B Wholesale Desk**: Minimum Order Quantities (MOQ), tiered trade margins, bulk invoicing, and transport waybills.

### 5. 💰 Accounting, Banking, Cheques & Credit Control
- **Consolidated Statements**: Real-time **Profit & Loss**, **Balance Sheet**, **Cashflow**, and **GST/VAT Tax Schedules**.
- **Drawer & Tender Separation**: Instant audit split between physical counter cash, card/bank deposits, cheque inflows, credit receivables, and petty cash expenses.
- **Customer Credit Ledger**: Enforce credit limits, track invoice aging, record partial/full repayments (cash or bank), and trigger one-click **WhatsApp Payment Reminders**.
- **Cheques Vault & Hand Exchanges**: Full bounce/clearance handling for post-dated cheques alongside informal **Textile Hand Exchanges** (weaver/karigar/merchant advances).
- **Statutory Day Closing (Z-Report)**: Guided cash drawer reconciliation with **Super Admin–gated** closed-shift reopening.

### 6. 🌐 Public Storefront, Live Branch Chat & Visitor Analytics
- **Live Brand Storefront**: Customer-facing lookbook synced directly to branch stock, prices, hero banners, announcement tickers, and flash **Web Offers**.
- **Real-Time Branch Live Chat**: Visitors chat directly with counter cashiers in an integrated inbox featuring **24-hour auto-cleanup** for resolved/unreplied chats.
- **Website Visitor & Activity Analytics Dashboard**:
  - Track **Unique Visitors, Returning vs. New Ratio, Avg. Time on Site, Product Views, and Inquiries**.
  - Rank **Most Viewed, Least Viewed, and Unviewed Products** with total inspection time and inquiry conversion counts.
  - Monitor **Top Search Queries, Browsed Categories, 7-Day Traffic Trends, Device Splits, and Recent Visitor Sessions** (with Staff Preview exclusion toggle and CSV export).

### 7. 👥 11-Role RBAC & Database-Verified Security
Tailored views, navbar KPI visibility, and per-user permission matrices across **11 industry roles**:
`Super Admin` · `Branch Admin` · `Store Manager` · `Cashier` · `Accountant` · `Wholesale Manager` · `Inventory Manager` · `Cutting Master` · `Tailor Master` · `Auditor` · `Floor Staff`

- **Cryptographic Terminal Session Verification**: Staff sessions register into `/terminalSessions/{authUid}` and validate against server-side `/staffUsers/{staffId}` roles inside `firestore.rules`.
- **Fault Isolation & Fast Load**: Code-split heavy analytics/settings modules via `React.lazy()` and isolated per-tab `ModuleErrorBoundary` wrappers so a fault in one screen never disrupts POS billing.
- **OWASP Server Hardening (`server.ts`)**: Strict CSP, HSTS, `X-Frame-Options`, payload caps, IP rate limiting on SQL bridge endpoints, and SSRF protection blocking private IP/metadata ranges.

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript (`~5.8`), Vite 6, Tailwind CSS v4, Lucide React, Motion |
| **Cloud Database & Auth** | Google Cloud Firestore (**30 collections**), Firebase Auth, Hardened `firestore.rules` + ESLint Security Rules |
| **Offline Persistence** | Multi-GB IndexedDB Engine (`src/utils/indexedDBStorage.ts`) + `localStorage` cache |
| **Backend & SQL Bridge** | Node.js, Express, `tsx`, `mysql2`, MySQL / PostgreSQL `.sql` Schema & Dump Exporter |
| **Testing & Quality** | Vitest (`src/__tests__/*`), TypeScript `tsc --noEmit`, `@firebase/eslint-plugin-security-rules` |

---

## 🗄️ Data Architecture (30 Collections)

Defined in `firebase-blueprint.json` and governed by `firestore.rules`:

| Domain | Collections |
| :--- | :--- |
| **Catalog & Clearance** | `fabrics`, `fabricRemnants` |
| **POS & Drawer Shifts** | `sales`, `returns`, `posShifts`, `floatDiscrepancyAlerts`, `dayClosingReports` |
| **Storefront & Customers** | `customers`, `branchChats`, `tailoringOrders`, `storefrontSessions` |
| **Vendors & B2B Trade** | `suppliers`, `supplierTransactions`, `purchaseOrders`, `inwardPurchaseOrders`, `goodsReceivedNotes`, `wholesaleOrders` |
| **Inter-Branch Logistics** | `stockTransfers`, `stockTransferNotes`, `interBranchSettlements` |
| **Accounting & Banking** | `customerCreditAccounts`, `customerCreditTxs`, `bankAccounts`, `cashTransactions`, `cheques`, `handExchanges` |
| **Security & Governance** | `staffUsers`, `terminalSessions`, `storeSettings`, `activityLogs` |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** `18+` or `20+`
- **npm** `9+`

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Firebase (`firebase-applet-config.json`)
Place your Firebase web configuration in `firebase-applet-config.json` at the project root:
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
> **Important Firebase Console Setup:**
> 1. Under **Authentication → Sign-in method**, enable **Anonymous** sign-in so staff terminal sessions and dashboard listeners verify cleanly.
> 2. Under **Firestore Database → Rules**, publish the rules from `firestore.rules` (always review and tailor security rules before broad production rollout).

### 3. Start Development Server (Port `3000`)
```bash
npm run dev
```
Runs Express + Vite middleware at `http://localhost:3000`.

### 4. Verify Types, Tests & Security Rules
```bash
npm run lint                 # TypeScript type-check (tsc --noEmit)
npm test                     # Vitest regression suite (P&L, RBAC, Loyalty/Equity/Vendor, Analytics)
npx eslint firestore.rules   # Firestore security rules audit
```

### 5. Build & Run in Production
```bash
npm run build
npm start
```

---

## 🗺️ Roadmap

See [`FUTURE_PLANS.txt`](./FUTURE_PLANS.txt) for planned upcoming milestones including dye-lot shade batch tracking, blind mobile stocktake counts, parked cross-terminal carts, automated WhatsApp Business Cloud API alerts, and full storefront checkout.

---

*Built for flagship fabric showrooms, multi-branch textile chains, bespoke tailoring houses, and B2B wholesalers operating on verified numbers.*
