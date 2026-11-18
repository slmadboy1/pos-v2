<div align="center">

# 🧵 Textile POS & Accounting Suite

### **Enterprise Multi-Branch Textile ERP · Cut-Meter & Multi-Variant POS · Bolt & Remnant Inventory · Cash-Flow Accounting · Deferred Return Vouchers · Bespoke Tailoring · Printable Reports & Peak/Visitor Intelligence**

*Purpose-built from the ground up for flagship fabric showrooms, multi-branch textile retail chains, bespoke tailoring workshops, and B2B mill wholesalers.*

<p>
  <img alt="React 19" src="https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=0B1120" />
  <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />
  <img alt="Firebase Firestore" src="https://img.shields.io/badge/Cloud_Firestore-31_Collections-FFCA28?style=for-the-badge&logo=firebase&logoColor=0B1120" />
  <img alt="Express + MySQL Bridge" src="https://img.shields.io/badge/Express_%2B_SQL_Bridge-OWASP_Hardened-10B981?style=for-the-badge&logo=express&logoColor=white" />
  <img alt="Vitest 79 Tests" src="https://img.shields.io/badge/Vitest-13_Suites_%C2%B7_79_Tests-729B1B?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

[Why This System Exists](#-why-this-system-exists) ·
[Architecture](#%EF%B8%8F-system-architecture) ·
[Feature Deep Dive](#-complete-feature--module-guide) ·
[POS, Vouchers & Anti-Double-Return](#-smart-pos-billing-deferred-return-vouchers--anti-double-return-engine) ·
[Cash Flow & Profit Math](#-accounting-cash-drawer--profit-engine) ·
[Security & RBAC](#%EF%B8%8F-11-role-rbac--zero-trust-firestore-security) ·
[Database & Offline Vault](#%EF%B8%8F-data-architecture-31-firestore-collections--offline-vault) ·
[Getting Started](#-getting-started--deployment-guide) ·
[Project Structure](#-repository-structure)

</div>

---

## 🎯 Why This System Exists

Generic retail POS software breaks the moment a store cuts fractional meterage off a bolt, shares one barcode across multiple colors/sizes, issues deferred cross-branch return vouchers, prevents repeat returns on already-returned bills, or verifies real cash drawer liquidity before payouts. **Textile POS & Accounting Suite** solves every one of these textile-specific pain points natively:

| Real-World Textile Challenge | How **Textile POS & Accounting Suite** Solves It |
| :--- | :--- |
| **Fractional Bolt Cutting** (`2.75m` off a `40m` roll) | Exact decimal deduction per branch (`stockByLocation`) with **atomic Firestore `runTransaction()`** updates so simultaneous counters never overwrite stock. |
| **One Barcode, Multiple Colors & Sizes** | Optional **Single-Barcode Multi-Variant Mode** attaches Color + Size + Variant SKU/Price/Branch Stock to one master barcode, triggering an instant variant picker at scan time and rolling stock up automatically. |
| **Negotiated Line Totals** ("Take 4m for 2,000") | Edit any cart line's **Total Amount** directly; the difference locks as a fixed discount, and reducing qty (`4 -> 3`) preserves the negotiated rate (`500/m -> 1,500`) automatically. |
| **Customer Returns Without Immediate Exchange** | Issue a scannable **Deferred Return Credit Voucher (`<BRANCH>RV<YY><MM><DD><XXX>`)** with a Code-128 barcode right beside Refunds. Scanning that barcode at **any branch** loads customer credit and product details instantly. |
| **Same-Bill Double-Return Fraud (Same & Cross Branch)** | **`computeSaleReturnStatus()` & `validateBillReturnQuantities()`** aggregate all refunds, exchanges, credit adjustments, inline returns, and active `RV` vouchers across **all branches**—disabling and blocking returns on already-returned quantities. |
| **Overpaying on Discounted Returns** | Returns always calculate the **actual post-discount net price paid** (item discounts + proportional invoice discounts + loyalty redemption), never full sticker MRP. |
| **Branch Bleed in POS Web Offers & Notice** | `filterWebOfferProductsForTerminal()` restricts Web Offer toggles to **stocked products inside the operator's active branch**; only `super_admin` in **Global** mode accesses cross-branch catalog offers. |
| **Unwanted Thermal/A4 Print Misalignment** | **5-Section Unified Document Paper Settings** (`posReceipt`, `returnVoucher`, `ledgers`, `reports`, `operations`) let stores map each document class to `58mm`, `80mm`, `A4`, or `A5` (Portrait/Landscape) with per-branch overrides and adaptive CSS reflow. |
| **Phantom Cash Drawer Payouts** | Every supplier payout, expense, deposit, and cash refund checks **live physical Cash Flow + open shift float** first—blocking outflows when the drawer lacks cash. |
| **Missed Stockouts, Dues & Cheque Maturities** | **Actionable Dashboard Operational Alerts** surface fast-moving low stock, upcoming/overdue/recurring vendor & customer dues, and maturing cheques (`We Have` vs `We Gave`)—each clickable to jump directly to its origin screen. |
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
        Context["AppContext Reactive Store & Sync Engine<br/>(Schema Self-Healer v2.4.0 · Variant & Return Lock Engines)"]
        IDB[("IndexedDB Vault<br/>TextilePOS_Enterprise_DB<br/>keyval · images · offline_queue")]
    end

    subgraph Cloud["☁️ Firebase Cloud Platform"]
        Auth["Firebase Auth<br/>(Anonymous Terminal Auth)"]
        Sessions["/terminalSessions/{authUid}<br/>Cryptographic Role Bridge"]
        FS[("Cloud Firestore (default)<br/>31 Governed Collections<br/>Atomic runTransaction()")]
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

### 1. 📊 Role-Adapted Command Dashboard & Click-to-Origin Alerts (`dashboardAlertsUtils.ts`)
- **Personalized KPI Deck**: Adapts metrics, quick actions, and warnings to the active operator's role (`Super Admin`, `Cashier`, `Accountant`, `Inventory Manager`, `Tailor Master`, etc.) and branch/Global scope.
- **Actionable Operational Alerts Center (`computeDashboardOperationalAlerts`)**:
  - **Fast-Moving Low Stock**: Computes 30-day branch/global sales velocity alongside remaining meterage/pieces and estimated **days of cover left** (`~Nd cover`).
  - **Vendor & Supplier Dues (`vendor_payment_due`)**: Surfaces overdue invoices, payments due within 10 days, recurring payment reminders (within 14 days), and large open supplier payables.
  - **Long-Due & Overdue Customers (`customer_overdue`)**: Tracks overdue bill credit days, oldest unpaid aging, and credit limit utilization (`>= 80%`).
  - **Upcoming & Overdue Cheques (`cheque_received` vs `cheque_issued`)**: Separately alerts on **"We Have (IN)"** customer cheques and **"We Gave (OUT)"** supplier cheques maturing within 14 days or overdue.
  - **Click-to-Origin Navigation**: Clicking any alert dispatches a navigation payload (`navTab`, `navSubTab`, `navFilter`, `navId`) that jumps directly to the matching module, pre-selects the relevant sub-tab (e.g., `Cheques`, `Reminders`, `Overdue`), and filters down to the exact item/party.
- **Live Storefront Visitor Snapshot (`WebsiteAnalyticsSection.tsx`)**: Tracks unique visitors, average dwell time, device split, and catalog spotlight (`Most Viewed`, `Longest Inspected`, `Least Viewed`, `Zero-View` products) with CSV export.

---

### 2. ⚡ Smart POS Billing, Deferred Return Vouchers & Anti-Double-Return Engine

The POS Counter (`PosTerminal.tsx`) supports fast retail & wholesale checkout while safeguarding stock, discounts, and cross-branch returns:

#### Precision Billing, Variants & Branch-Isolated Web Offers
- **Fractional Meterage & Wholesale Tiers**: Sell cut lengths (`0.25m`, `2.75m`, `yards`, `pieces`, `rolls`) with automatic wholesale pricing once `minWholesaleQty` is met.
- **Single-Barcode Multi-Variant Scan Popup**: Scanning a barcode linked to Color/Size variants pops up an instant **Variant Selector** showing live active-branch stock, retail/wholesale rate, and shade badge before adding the exact `variantId` to the cart.
- **Direct Product Line Total Editing (`posCartLineUtils.ts`)**: Edit the total amount of any line (`e.g., 4 units -> 2,000`); the remainder locks as a fixed discount, and reducing qty (`4 -> 3`) preserves the negotiated rate (`500/unit -> 1,500`).
- **Same-Barcode Multi-Price Popups**: Supports products carrying multiple price batches (`Standard`, `Clearance`, `Wholesale`, `Grade B`, `Promo`).
- **Strict Branch Isolation in POS Web Offers & Notice (`filterWebOfferProductsForTerminal`)**:
  - Branch staff, branch managers, and even `super_admin` viewing a specific branch **only see and toggle Web Offers for stocked products in that active branch**.
  - Only `super_admin` switched to **Global Mode** views and controls Web Offers across all branches.
- **Quick Loyalty -> Vendor Customer Auto-Sync**: Quick-registering a customer by phone creates/links a **`Customer`-category Vendor ledger account** simultaneously.
- **Split Tenders & Branch-Stamped Invoice IDs**: Combine `Cash`, `Card`, `Bank/UPI`, `Cheque`, `Store Credit`, and **Scanned Return Credit Vouchers (`RV`)** under daily collision-free invoice IDs (`branchcodeyymmddxxx`, e.g., `MFS261115001`).

#### Unified 3-Tab Return Product Workflow & Return Voucher Distribution (`ReturnProductFromBillModal.tsx`)
Clicking **RETURN PRODUCT (`-Deduct from Bill`)** opens a single unified modal supporting **4 return resolution paths** right next to Refund/Cart Deduction:

| Return Tab | How It Works | Key Protections |
| :--- | :--- | :--- |
| **1. From Branch Bill** | Searches past invoices strictly belonging to the **active branch**. | Auto-computes **net post-discount unit price** (line + bill + loyalty discounts) and locks already-returned line quantities. |
| **2. Manual Return (No Bill)** | Searches catalog products (including variants) + customers across **Loyalty & Vendor `Customer` accounts**. | Cashier sets quantity and editable **"Price We Gave"** rate when a customer has lost their bill. |
| **3. Multi-Branch Bill** | Accepts an exact `branchcodeyymmddxxx` invoice number without exposing other branches' bill lists. | Verifies origin invoice across branches, restocks into the **receiving branch**, and auto-creates an **Inter-Branch Settlement**. |

##### Distributing a Deferred Return Credit Voucher (`<BRANCH>RV<YY><MM><DD><XXX>`)
- **Action Button Near Refund**: Inside both the **3-Tab Return Modal** and **POS Checkout / Bill Tracking**, cashiers can choose **"Issue Return Voucher (No Refund Yet)"** instead of paying cash or requiring an immediate exchange.
- **What Happens When Issued (`issueReturnVoucher`)**:
  1. Generates a unique daily voucher number & scannable Code-128 barcode in `<BRANCHCODE>RV<YY><MM><DD><XXX>` format (e.g., `MFSRV261117001`).
  2. Immediately takes the goods back into the receiving branch's inventory (including variant-level stock updates via `applyVariantStockDelta`).
  3. Logs a cross-branch settlement if the origin bill belonged to another branch.
  4. Prints a customer handover slip formatted per **Document Paper Settings → Return Credit Vouchers (RV)** (`generateReturnVoucherSlipHtml`).
- **Cross-Branch Redemption**: Scanning or typing any active `RV` barcode into the main POS barcode scanner, the **Redeem Voucher** picker, or Checkout **any branch** opens the voucher details (returned items, credit balance, expiry/status, issuing branch, customer) and applies up to the voucher's remaining credit toward the new purchase—automatically settling inter-branch clearing balances if redeemed at a different outlet.

#### Same-Branch & Cross-Branch Anti-Double-Return Lock (`returnPriceUtils.ts`)
- **`computeSaleReturnStatus()` & `validateBillReturnQuantities()`** trace every return channel linked to an original invoice across **all branches**:
  - Standalone cash/credit returns (`returns` collection)
  - Deferred Return Credit Vouchers (`returnVouchers`, excluding `voided` vouchers and deduplicating linked `returnId` records)
  - Inline exchange/return items inside subsequent `sales` invoices (both same-branch and cross-branch)
- **Enforcement at Every Layer**:
  1. **Return Modal UI**: Shows per-line `Purchased`, `Already Returned` (with reference bill/voucher numbers & branch badges), `Available`, and disables fully returned lines (`0 left`).
  2. **POS Cart Steppers**: Clamps inline return quantities so operators cannot push qty above `remainingReturnableQty`.
  3. **Checkout & `AppContext` Guard**: `completeSale()` and `issueReturnVoucher()` validate live state before saving or adjusting stock, rejecting any attempt to return more than the remaining returnable quantity.

---

### 3. 🏢 Strict Multi-Branch Isolation & Inter-Branch Logistics
- **Branch-Scoped Views Everywhere**: Switching branches isolates **POS stock, Web Offers, bills, shifts, returns, cash drawers, alerts, and reports** strictly to that branch.
- **Super Admin Global Mode**: Selecting **Global** aggregates metrics across outlets and lets Accounting Cash Entry modals pick any branch drawer with its live balance.
- **Stock Transfers (`StockTransferManager.tsx`)**: Issue printable **Stock Transfer Notes (STN)** / Gate Passes (`Pending → Dispatched → Received`) between warehouse and retail branches.
- **Automated Inter-Branch Clearing**: Reconciles cross-branch returns, exchanges, and cross-branch Return Credit Voucher redemptions (`interBranchSettlements`).

---

### 4. 📦 Multi-Branch Bolt & Variant Inventory, Selectable CSV Studio & Landed Cost
- **Rich Textile Master Data**: Track `SKU`, `Barcode`, `Category`, `Weave`, `Color Hex`, `Width (inches)`, `GSM`, `Roll ID`, `Dye Lot`, `Batch`, `Loom`, `HSN Code`, `Tax Slab %`, `Wastage`, `Arrival Date`, and per-branch meterage (`stockByLocation`).
- **Optional Single-Barcode Multi-Variant Support (`InventoryManager.tsx`)**: Toggle **"Multiple Color & Size Variants (Single Barcode)"** to define unlimited Color × Size rows under one shared barcode, each with its own variant SKU, retail/wholesale overrides, and per-branch stock (`stockByLocation`). Stock rollups keep parent catalog totals synchronized automatically (`recomputeFabricStockFromVariants`).
- **Selectable-Column Bulk CSV Studio (`csvHelpers.ts`)**:
  - Choose exactly which column headers to include via **Column Presets** (`Essential Catalog`, `Full Master`, `Variants & Attributes`, `Stock Only`, or custom manual toggles) before downloading a **CSV Import Template** or **Live Inventory CSV Export**.
  - Built-in support for `HasVariants`, `VariantsJson`, and `VariantColor` / `VariantSize` rows sharing the same barcode, auto-grouping them cleanly on import.
- **Overseas Landed-Cost Calculator & Bulk Image Auto-Matcher**: Convert supplier invoices (`USD`, `EUR`, `AED`, `INR`, etc.) via Customs/VAT % + FX Rate and auto-match product photos by filename/SKU/barcode (`imageMatchingEngine.ts` + `imageOptimizer.ts`).

---

### 5. 🏷️ Industrial Barcode & Cost Cipher Studio (`barcodes`)
- **10-Letter Secret Cost Cipher**: Encode numeric cost digits (`0–9`) into a configurable 10-letter store alphabet (e.g., `B L A C K H O R S E`) on shelf/bolt tags.
- **7 Hardware Presets**: `tag_50x25`, `swatch_60x40`, `bale_100x60`, `tag_38x25`, `tag_50x35`, `sheet_a4_24` (24-up A4 grid), and custom millimeter sizes for **Zebra, TSC, Epson, and Star** printers.
- **Visual Layout Customizer**: Position Organization Name (`left_vertical`, `top_header`, `right_vertical`, `bottom`), Price, Cipher, SKU, and Barcode text cleanly before printing.

---

### 6. ✂️ Fabric Remnants & 📐 Bespoke Tailoring Workshop
- **Fabric Remnants Clearance (`remnants`)**: Cut `<1.5m` offcuts from master bolts into discounted remnant SKUs with printable stickers ready for counter clearance.
- **Bespoke Tailoring & Stitching (`tailoring`)**: Record structured body measurements, link fabric POS orders, assign `Cutting Master` & `Tailor Master`, track due dates, print Job Cards, and advance stages:
  `Intake → Cutting → Stitching → Fitting → Ready → Delivered`.

---

### 7. 🤝 Vendors, Purchase Orders, GRNs & Date-Range Summary Ledgers
- **Complete Vendor Editing (`vendorProfileUtils.ts`)**: Create and edit vendors across all categories (`Mill / Manufacturer`, `Wholesaler`, `Trader`, `Job Worker`, `Customer`, etc.) with duplicate phone/name validation.
- **Purchase Orders & GRNs (`inward`)**: Issue supplier POs, verify arriving bales with printable **Goods Received Notes (GRN)**, push received meterage into branch stock, and process **Vendor Returns & Debit Notes**.
- **Date-Range Summary Vendor Ledger Printing (`vendorLedgerUtils.ts`)**: Filter any vendor or `Customer`-category account by `[From Date, To Date]`, reconcile **Opening Balance B/F → Summary Vouchers → Closing & Current Balance**, and print/export PDFs sized cleanly by **Document Paper Settings → Ledgers**.
- **Backup-Before-Delete Guardrail (`vendorBackupUtils.ts`)**: Enforces downloading a complete **Vendor Backup Archive (`CSV` + `JSON`)** before deleting a vendor while preserving catalog fabric inventory.

---

### 8. 💼 Cash-Flow Accounting, Cheques Vault, Credit Ledger & Day Closing
- **Unified Cash Drawer Engine (`cashDrawerUtils.ts`)**: Calculates live available drawer cash from **Cash Flow ledger** (`cashTransactions`) + active **open-shift opening floats** (without double-counting), pre-validating every **Supplier Payment**, **Petty Cash Expense**, **Bank Deposit**, and **POS Cash Refund**.
- **Cheques Vault**: Track incoming customer cheques (`We Have`) and outgoing supplier cheques (`We Gave`) across `Pending → Deposited → Cleared / Bounced` with maturity alerts.
- **Hand Exchanges Ledger**: Track informal trade cash/stock advances separately from formal POS/bank revenue.
- **Customer Credit Ledger (`credit_ledger`)**: Manage credit limits, overdue aging, partial/full repayments (`Cash`, `Card`, `Bank`, `Cheque`), loyalty settlements, and 1-click WhatsApp reminders.
- **Statutory Day Closing & Z-Report (`day_closing`)**: Reconcile physical note/coin denominations against expected shift cash, log **Float Discrepancy Alerts**, lock shifts, and enforce **Super Admin–only** closed-shift reopening.

---

### 9. 📈 Printable Reports Suite & Deep Peak/Visitor Analytics (`reports`, `analyse`)

#### Printable Statement Reports Center (`SalesReports.tsx` & `printDocumentGenerators.ts`)
Every statement tab includes comprehensive filters (**Date Presets & Custom Range**, **Time-of-Day (`Morning / Afternoon / Evening`)**, **Branch**, **Category**, **Weave**, **Product Type**, **Vendor**, **Sales Staff**, **Payment Method/Status**, **Search**, and **Sort Order**) plus **1-Click Print Statement** and **CSV Export**:
1. **Sales & Tax Schedule**: Detailed invoice register, taxable bases, GST/VAT splits, discounts, and tender totals.
2. **Party Balances Statement (To Collect / To Pay)**: Consolidated ledger of Suppliers, Customers, and Supplier-Customers filterable by **Direction (`To Collect` / `To Pay` / `Unsettled` / `Settled`)**, party type, category, city, and minimum balance threshold.
3. **Inventory Valuation & Stock Report**: Live branch/global stock qty, cost valuation, retail valuation, and potential margin filterable by stock state.
4. **Dead Stock & Unsold Audit**: Dedicated filters for **"Never Sold Since Arrival"** (not a single piece/meter moved since arrival date), **"Unsold in Selected Time Range"**, and stale inventory age thresholds—filterable by vendor, category, weave, and branch.
5. **Sales by Vendor Statement**: Ranks suppliers/mills by units sold, gross/net revenue, returns, COGS, and gross margin.
6. **Sales by Staff Statement**: Tracks cashier/salesperson bills handled, average ticket size, discounts given, returns handled, revenue, and net profit contribution.

#### Detailed Analytics Workspace (`AnalyseDashboard.tsx`)
9 dedicated analytical modules with universal cross-filtering and printable dossiers:
- **P&L & Margin Deep Dive** (`pnl`)
- **Peak Hours & Peak Days Intelligence** (`peak_time` / `PeakTimeAnalyticsPanel.tsx`): Hourly transaction/revenue heat breakdowns (`00:00–23:00`), Day-of-Week performance (`Mon–Sun`), Daypart mix (`Morning`, `Afternoon`, `Evening`, `Night`), Peak Day/Hour highlights, and Printable Peak Time Dossier.
- **Web Visitors & Traffic Intelligence** (`web_visitors` / `WebVisitorsAnalyticsPanel.tsx`): Storefront traffic over time, **Peak Visitor Hours & Peak Days**, new vs. returning split, average session dwell time, device breakdown (`Mobile / Tablet / Desktop`), product view/inquiry funnel, zero-view dead catalog detection, staff-preview exclusion filter, and Printable Visitor Statement.
- **Product Performance & Matrix** (`products`)
- **Inventory Velocity & Reorder Alerts** (`inventory_alerts`)
- **Customer Cohorts & Credit Health** (`customers`)
- **Vendor Performance & Sourcing Mix** (`vendors`)
- **Staff Leaderboard & Discount Audit** (`staff`)
- **Operations Pulse** (`operations` / `OperationsPulsePanel.tsx`): Live operational health across Wholesale Orders, Tailoring Jobs, Cheques, Hand Exchanges, Stock Transfers, Remnants, Branch Chats, and Float Discrepancies.

---

### 10. 🖨️ Unified Document Paper Settings, Storefront, Live Chat & 23-Tab Settings

#### Unified Document Paper Settings (`Settings → Invoicing & Receipt Paper` & `documentPaperUtils.ts`)
All printable HTML/thermal/PDF outputs across the ERP resolve their layout dynamically from **5 configurable document sections**:

| Section Key | Covered Documents | Default Paper & Orientation |
| :--- | :--- | :--- |
| **`posReceipt`** | Customer tax invoices, checkout cash slips, exchange slips & Day Closing Z-Reports | Inherit Global/Branch (`80mm` default) · Auto |
| **`returnVoucher`** | Scannable **Deferred Return Credit Voucher (`RV`)** barcode handover slips | Inherit (`58mm` / `80mm` / `A4` / `A5`) · Portrait |
| **`ledgers`** | Vendor/Supplier date-range statements, Customer Credit aging & Party Balances (`To Collect / To Pay`) | `A4 Sheet` · Portrait |
| **`reports`** | Sales & Tax schedules, Inventory Valuation, Dead Stock audits, Vendor/Staff Sales & Analytics dossiers | `A4 Sheet` · Landscape |
| **`operations`** | Vendor Debit Notes, Purchase Orders, GRNs, Inter-Branch Gate Passes/STNs, Tailoring Job Cards & Cheque slips | `A4 Sheet` · Portrait |

- **Per-Section Controls**: Choose `Inherit`, `Thermal 80mm`, `Thermal 58mm`, `A4 Sheet`, or `A5 Half-Sheet`, set `Portrait / Landscape`, toggle **Store Header visibility**, and enable **Compact Print Density**.
- **Branch Overrides & Adaptive CSS**: Any outlet can enable **Branch Custom Receipt Profile** (`BranchCustomSettingsTab.tsx`) to override global paper settings for its local printers; `buildAdaptiveDocumentCss()` automatically shrinks/reflows tables, KPI grids, and headers cleanly when printing reports or ledgers on `58mm`/`80mm` thermal rolls.

#### Customer Storefront, Live Chat & 23-Tab Enterprise Settings
- **Storefront & Live Chat (`storefront`, `whatsapp`)**: Public fabric showroom with announcement ticker, branch stock indicators, **Flash Web Offers**, real-time **Branch Live Chat** (24h auto-expiry), and **WhatsApp Notification Center**.
- **23-Tab Enterprise Settings Suite (`SettingsManager.tsx`)**: Covers Company Profile, Branch Outlets & Overrides, Inter-Branch Clearing, Web Customizer, POS Rules, Terminals, Feature Modules, Loyalty Tiers, Branch Chat Admin, Invoicing & Unified Document Paper Settings, **Receipt Font Studio** (custom `TTF/WOFF/WOFF2` fonts & styling across **31 receipt elements**), Common Printers, Barcode & Cipher Studio, Master Categories/Taxonomies, Bank Accounts, Bulk Image Studio, Logos & Favicons, WhatsApp Templates, Access Control, **Dummy Admin Sandbox**, **Offline IndexedDB Manager**, **SQL Migration Bridge**, and Authorized Backup/Wipe.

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
| **Total Sales** | All non-voided POS retail, exchange, and wholesale invoices across **all tenders** (`Cash`, `Card`, `Bank`, `Cheque`, `Credit`, `Return Voucher`). | Credit collection repayments (prevents double-counting revenue) & manual drawer top-ups. |
| **Physical Cash in Drawer** | `Open Shift Float` + `Cash Flow Inflows` + `Cash Sales` + `Cash Credit Collections` − `Cash Refunds` − `Expenses` − `Supplier Cash Payouts` − `Bank Deposits`. | **Card**, **Bank/UPI**, **Pending Cheques**, **Redeemed Return Vouchers**, and unpaid **Credit Sales**. |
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
| **Executive Tier** | `super_admin` | Global multi-branch visibility, global Web Offers, staff & role management, authorized database wipes, Dummy Admin approvals, closed Z-report reopening. |
| **Managerial Tier** | `branch_admin`, `store_manager` | Branch POS overrides, invoice voiding (requires `voidReason` + `authorizedBy`), supplier & credit management, branch shifts & deletions. |
| **Specialist Managers** | `accountant`, `inventory_manager`, `wholesale_manager` | Domain authority across P&L/Balance Sheet/Cheques, bolt/variant inventory/POs/remnants, or B2B wholesale ledgers. |
| **Counter & Workshop** | `cashier`, `cutting_master`, `tailor_master`, `staff` | Fast POS checkout, deferred Return Voucher issue/redeem, branch-scoped Web Offers, live chat, tailoring stages, and counter shift operations. |
| **Oversight** | `auditor` | Organization-wide reporting, discrepancy inspection, stock & cash audits without destructive write access. |

### OWASP Hardening on Express Server (`server.ts` & `mysqlSecurityPolicy.ts`)
- **HTTP Security Headers**: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`.
- **Rate Limiting**: `45 requests / minute / IP` with `Retry-After` headers on `/api/db/mysql/*`.
- **SSRF Firewall**: Blocks loopback (`127.0.0.1`, `localhost`, `::1`), cloud metadata (`169.254.169.254`, `metadata.google.internal`), RFC-1918 private networks, and non-DB ports.
- **SQL Injection Defense**: Strict identifier regex allowlists (`/^[a-zA-Z0-9_]{1,64}$/`), dangerous SQL DDL/drop blockers (`isDangerousMigrationSql`), parameterized `REPLACE INTO` / `DELETE` statements, and disabled raw unauthenticated `GET /api/db/mysql/:table` (`403 Forbidden`).

---

## 🗄️ Data Architecture (31 Firestore Collections & Offline Vault)

Governed by `firebase-blueprint.json`, `firestore.rules`, and **Schema Self-Healer v2.4.0** (`src/utils/dbSchemaMigrator.ts`):

| Domain | Collections (`31 Total`) | Sync & Protection Highlights |
| :--- | :--- | :--- |
| **Catalog & Clearance** | `fabrics`, `fabricRemnants` | Atomic `runTransaction()` meterage & variant stock deltas (`applyAtomicFabricStockDeltasToFirestore`) on sales/returns. |
| **POS, Vouchers & Shifts** | `sales`, `returns`, `returnVouchers`, `posShifts`, `floatDiscrepancyAlerts`, `dayClosingReports` | Voiding requires `voidReason` + `authorizedBy`; `returnVouchers` enforces cross-branch barcode credit tracking & anti-double-return checks. |
| **Storefront & Customers** | `customers`, `branchChats`, `tailoringOrders`, `storefrontSessions` | Anonymous storefront telemetry write; staff-only reads & 24h TTL chat cleanup. |
| **Vendors & B2B Trade** | `suppliers`, `supplierTransactions`, `purchaseOrders`, `inwardPurchaseOrders`, `goodsReceivedNotes`, `wholesaleOrders` | Vendor delete cascades POs/GRNs/txs cleanly after mandatory backup while keeping `fabrics`. |
| **Inter-Branch Logistics** | `stockTransfers`, `stockTransferNotes`, `interBranchSettlements` | Tracks STN transfers and cross-branch return/exchange/voucher clearing balances. |
| **Accounting & Banking** | `customerCreditAccounts`, `customerCreditTxs`, `bankAccounts`, `cashTransactions`, `cheques`, `handExchanges` | Strict drawer/bank/credit/cheque separation and maturity reminders. |
| **Security & Governance** | `staffUsers`, `terminalSessions`, `storeSettings`, `activityLogs` | Bootstrap mode active until `/storeSettings/global_config` is saved; full RBAC enforced thereafter. |

### 3-Store Offline IndexedDB Vault (`TextilePOS_Enterprise_DB`)
1. `keyval`: High-capacity offline mirror surpassing `localStorage`'s 5MB cap (including `returnVouchers`, `fabrics`, `sales`, and ledgers).
2. `images`: Compressed fabric swatches, variant photos, logos, and custom receipt fonts.
3. `offline_queue`: Queued offline POS invoices, inventory edits, and cash collections replayed automatically when back online.

---

## 🛠️ Technology Stack

| Layer | Technologies & Versions |
| :--- | :--- |
| **Frontend UI** | React `19.0.1`, TypeScript `~5.8.2`, Vite `6.2.3`, Tailwind CSS `^4.1.14`, Lucide React `^0.546.0`, Motion `^12.23.24` |
| **Cloud Backend & Auth** | Firebase JS SDK `^12.18.0` (Cloud Firestore `(default)` + Anonymous Auth), Audited `firestore.rules` |
| **Local Storage Engine** | Browser IndexedDB (`TextilePOS_Enterprise_DB`) + Navigator Persistent Storage API + `localStorage` cache |
| **Full-Stack Server** | Node.js, Express `^4.21.2`, `tsx` `^4.21.0`, `mysql2` `^3.24.6`, `dotenv` `^17.2.3` |
| **Testing & Quality** | Vitest `^5.1.0` (**13 test files · 79 tests**), `tsc --noEmit`, ESLint `^10.14.0` + `@firebase/eslint-plugin-security-rules` |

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

### 2. Configure Environment & `firebase-applet-config.json`
1. Copy `.env.example` if customizing `PORT`, `APP_URL`, or optional MySQL defaults (`MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`).
2. Add your Firebase Web App credentials *(from **Firebase Console → Project Settings → General → Your apps**)* to `/firebase-applet-config.json` — full field-by-field instructions are also in [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt):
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
> **Note**: Leave `"firestoreDatabaseId": "(default)"` for standard Firestore databases, or set it to your named Firestore database ID (`src/lib/firebase.ts` routes connections automatically). `measurementId` is optional.

### 3. Enable Auth & Publish Security Rules
In **Firebase Console**:
1. **Firestore Database**: Create your database in Production mode (`(default)` or custom named ID matching `firebase-applet-config.json`).
2. **Authentication → Sign-in method**: Enable **Anonymous** sign-in *(required for `/terminalSessions/{authUid}` staff role verification and storefront telemetry)*.
3. **Firestore Database → Rules**: Paste [`firestore.rules`](./firestore.rules) and click **Publish**.

### 4. First-Time Super Admin Setup (Fresh Database)
Follow [`FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt`](./FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt):
1. Create `/staffUsers/usr_superadmin` in Firestore *(Document ID **must** match the `id` field, and `isDummyAdmin` must be `false`)*.
2. Sign in with the temporary `superadmin` credentials, then immediately update the password & PIN in **Settings → Access Control** (auto-scrubs cleartext credentials in Firestore as `[SECURED_...]`).
3. Open **Settings → Company Profile** and click **Save** to create `storeSettings/global_config`, completing bootstrap mode and locking all 31 collections under strict RBAC.

### 5. Run Locally & Verify
```bash
npm run dev                  # Start Express + Vite dev server on http://localhost:3000
npm test                     # Run all 13 Vitest suites (79 tests)
npm run lint                 # Strict TypeScript check (tsc --noEmit)
npx eslint firestore.rules   # Static security audit of Firestore rules
npm run build                # Build production bundle to dist/
npm start                    # Serve hardened Express + dist/ in production
```

<details>
<summary><strong>🧪 Automated Test Coverage (13 Suites · 79 Tests in <code>src/__tests__/</code>)</strong></summary>

| Test Suite | Tests | Verified Domain Rules |
| :--- | :---: | :--- |
| `profitCalculation.test.ts` | 3 | `computePnlMetrics()` net sales, deduplicated item/bill/loyalty discounts, COGS reversal, petty cash vs. sale refund isolation, and voided bill exclusion. |
| `rbacAndInvoicing.test.ts` | 6 | 11-role permission matrices, `super_admin` authority, and collision-free `branchcodeyymmddxxx` daily invoice sequencing. |
| `accountingLoyaltyAndVendor.test.ts` | 8 | Cash-only loyalty accrual, zero-default cash drawer float calculations, net owner equity reconciliation, and backup-first vendor deletion. |
| `posCashBranchReturnsLedger.test.ts` | 8 | Cash Flow + open shift float drawer balance (no double counting), POS cart total override & unit-rate lock on qty reduction, multi-branch parsing, and date-range vendor ledger calculations. |
| `ledgerStagingLoyaltyReceipt.test.ts` | 9 | Ledger running balance accuracy, dummy-admin staging queues, loyalty receipt formatting, and post-discount return pricing. |
| `productInventoryUtils.test.ts` | 5 | Per-branch `stockByLocation` normalization, negative-stock guards, and multi-unit inventory calculations. |
| `csvBulkImport.test.ts` | 4 | Bulk CSV fabric parsing, field validation, and self-healing SKU/tax/unit defaults. |
| `websiteAnalytics.test.ts` | 5 | Storefront visitor aggregation, dwell-time computation, device splits, Most/Least/Zero-view ranking, and staff preview exclusion. |
| `auditRegressionFixes.test.ts` | 5 | Cross-module regression protections covering floating-point precision, void handling, and branch scope edge cases. |
| `mysqlSecurityPolicy.test.ts` | 8 | MySQL table allowlists, SQL identifier regex validation, dangerous migration blocking, SSRF rules, and role authorization checks. |
| `reportingAnalytics.test.ts` | 6 | Party Receivable/Payable balance statements, dead stock / unsold-from-arrival date ranges, vendor/staff breakdowns, peak hour/day clustering, and web visitor filtering. |
| `variantsVouchersAlerts.test.ts` | 5 | Single-barcode multi-variant stock rollups & CSV template column selection, `<BRANCH>RV<YY><MM><DD><XXX>` voucher parsing, and dashboard operational alerts ranking & navigation targets. |
| `returnsLockPaperWebOffers.test.ts` | 7 | Same-branch & cross-branch anti-double-return lock (excluding voided vouchers & deduplicating records), 5-section Document Paper profile resolution & branch overrides, and strict branch Web Offer filtering. |

</details>

---

## 📂 Repository Structure

```text
├── server.ts                                 # Hardened Express server (OWASP headers, SSRF firewall, MySQL bridge)
├── firestore.rules                           # 31-collection ABAC/RBAC Firestore security rules
├── firebase-blueprint.json                   # Entity schema & collection architecture blueprint
├── firebase-applet-config.json               # Firebase project Web SDK & Firestore database ID configuration
├── eslint.config.mjs                         # ESLint + @firebase/eslint-plugin-security-rules config
├── FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt # Complete firebase-applet-config.json, Console & /staffUsers/usr_superadmin setup guide
├── FUTURE_PLANS.txt                          # Product roadmap
└── src/
    ├── App.tsx                               # Public/Terminal routing, lazy code splitting, ErrorBoundary & theme sync
    ├── types.ts                              # Core TypeScript domain contracts (Variants, ReturnVouchers, DocumentPaper, etc.)
    ├── context/AppContext.tsx                # Central reactive state, offline sync queue, return locks & Firestore orchestration
    ├── lib/firebase.ts                       # Firebase SDK init, atomic runTransaction stock deltas & diagnostics
    ├── data/                                 # Currencies & default store taxonomies
    ├── __tests__/                            # 13 Vitest regression suites (79 tests)
    ├── utils/
    │   ├── profitCalculation.ts              # Deduplicated P&L, COGS reversal & margin accounting engine
    │   ├── cashDrawerUtils.ts                # Cash Flow + open shift float availability validator
    │   ├── posCartLineUtils.ts               # Line total override & unit-rate lock calculator
    │   ├── returnPriceUtils.ts               # Post-discount return pricer, invoice parser & anti-double-return lock engine
    │   ├── productInventoryUtils.ts          # Per-branch stock, multi-variant stock deltas & strict Web Offer filter
    │   ├── csvHelpers.ts                     # Selectable-column CSV template/export builder & multi-variant importer
    │   ├── dashboardAlertsUtils.ts           # Actionable fast-moving stock, dues & cheque alert engine with deep links
    │   ├── reportingAnalyticsUtils.ts        # Party balances, dead stock, vendor/staff breakdowns, peak time & traffic engine
    │   ├── documentPaperUtils.ts             # 5-section Document Paper resolver, branch overrides & adaptive print CSS
    │   ├── printDocumentGenerators.ts        # Printable statements, dossiers, GRNs, STNs, job cards, Z-reports & RV barcode slips
    │   ├── printBarcodes.ts                  # Zebra/TSC/Epson/Star Code128 label & 10-letter cost cipher renderer
    │   ├── printReceipt.ts                   # 58mm/80mm/A4/A5 receipt, debit note & adaptive print spooler
    │   ├── invoiceNumberUtils.ts             # Branch-scoped `branchcodeyymmddxxx` & `<BRANCH>RV<YY><MM><DD><XXX>` generator
    │   ├── vendorProfileUtils.ts             # Vendor profile CRUD validation & duplicate guard
    │   ├── vendorLedgerUtils.ts              # Date-range opening-to-current vendor ledger builder
    │   ├── vendorBackupUtils.ts              # Pre-deletion CSV/JSON vendor archive generator
    │   ├── mysqlSecurityPolicy.ts            # MySQL table/identifier/SSRF & migration security policy engine
    │   ├── dummyAdminUtils.ts                # Dummy Admin sandbox approval staging engine
    │   ├── indexedDBStorage.ts               # 3-store IndexedDB vault (keyval, images, offline_queue)
    │   ├── dbSchemaMigrator.ts               # Schema v2.4.0 self-healing sanitizer & health auditor
    │   ├── websiteAnalyticsUtils.ts          # Storefront visitor, dwell-time & product view engine
    │   ├── imageMatchingEngine.ts            # Bulk filename-to-SKU photo auto-matcher
    │   ├── imageOptimizer.ts                 # Client-side image compression
    │   ├── unitUtils.ts / currencyUtils.ts   # Textile unit & multi-currency formatters
    │   └── customFontManager.ts              # TTF/WOFF/WOFF2 receipt & brand font loader
    └── components/
        ├── Navbar.tsx                        # Responsive top bar, live KPI bar, branch/operator switcher & drawer
        ├── auth/LoginScreen.tsx              # Staff username/password & PIN login portal
        ├── dashboard/                        # RoleDashboard (with Click-to-Origin Alerts) & WebsiteAnalyticsSection
        ├── pos/                              # PosTerminal (Variant Popup, RV Redeem, Branch Web Offers), ReturnProductFromBillModal, BillTrackingModal & ReceiptPrintModal
        ├── inventory/                        # InventoryManager (Multi-Variant + Selectable CSV), BarcodePrinterManager & ProductDetailAuditModal
        ├── remnants/                         # FabricRemnantsManager
        ├── tailoring/                        # TailoringManager
        ├── inward/                           # InwardPOManager (POs & GRNs)
        ├── transfers/                        # StockTransferManager (STNs)
        ├── vendors/                          # VendorManager & VendorReturnModal
        ├── credit/                           # CustomerCreditLedger
        ├── accounting/                       # AccountingDashboard (P&L, Balance Sheet, Cheques, Hand Exchanges)
        ├── closing/                          # DayClosingManager (Z-Reports & Shift Audit)
        ├── wholesale/                        # WholesaleManager
        ├── reports/                          # SalesReports (6 Printable Filtered Statement Tabs)
        ├── analyse/                          # AnalyseDashboard, PeakTimeAnalyticsPanel, WebVisitorsAnalyticsPanel & OperationsPulsePanel
        ├── storefront/                       # CustomerStorefront (Public showcase, Flash Offers & Telemetry)
        ├── chat/                             # Branch Live Chat Inbox
        ├── notifications/                    # WhatsAppCenter
        └── settings/                         # SettingsManager (5-Section Document Paper Settings + 17 specialized config tabs)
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
