# Textile POS & Accounting Suite

A production-grade, multi-location Textile Point of Sale (POS), Fabric Inventory Management, Supply Chain Management (SCM), and Accounting ERP system with real-time cloud database synchronization.

----

## 🌟 Key Features & Functional Modules

### 1. Point of Sale (POS) & Checkout
- **Barcode & SKU Scanning**: Fast lookup across fabric rolls, pre-cut meterages, and remnants.
- **Dynamic Pricing & Discounts**: Volume tiers, promotional discounts, and customer loyalty rewards.
- **Flexible Payments**: Split tenders across Cash, Credit Cards, Cheques, and Store Credit Accounts.
- **Thermal Receipt Printing**: Customizable thermal receipts (58mm / 80mm) with GST/Tax breakdown and store branding.
- **Offline Mode**: Built-in IndexedDB queue allowing uninterrupted checkouts even during internet outages, auto-syncing when reconnected.

### 2. Textile Inventory & Remnant Management
- **Fabric Rolls & Cuts**: Track fabrics by total roll length, cutting history, and piece dimensions.
- **Remnant Marketplace**: Automatically log remnants (<1.5m cutoffs) into a dedicated discount clearance catalog.
- **Multi-Branch Stock Allocation**: Allocate inventory across Flagship Showrooms, Central Warehouses, and Mall Boutiques.
- **Bulk Image Uploader**: Batch upload 10–200+ fabric product photos with auto-matching by SKU/Barcode and atomic database writes.

### 3. Supply Chain & Procurement (SCM)
- **Supplier & Mill Directory**: Manage textile mills, weavers, and dyeing house contacts.
- **Purchase Orders (PO)**: Generate, approve, and track inward procurement orders.
- **Goods Received Notes (GRN)**: Inspect delivered fabric bales, record quality notes, and update inventory counts.
- **Stock Transfer Notes (STN)**: Formal dispatch and delivery challans for inter-branch transfers.

### 4. Accounting, Ledgers & Financial Statements
- **Purchases & Vendor Bills**: Full ledger of stock purchases, invoices, and payment disbursements with delete/clear options.
- **Customer Credit Accounts**: Accounts Receivable management with customizable credit limits, repayment histories, and WhatsApp reminders.
- **Cheques Vault**: Track incoming and issued cheques across `pending`, `deposited`, `cleared`, and `bounced` statuses with maturity alerts.
- **Textile Hand Exchanges**: Track informal cash advances to master weavers or emergency change floats taken from partner merchants.
- **Cash Register Float Management**: Real-time cash-in/cash-out tracking with opening float reconciliation and discrepancy alerts.
- **Dynamic Financial Reports**: Accrual-basis Profit & Loss (P&L), Consolidated Balance Sheet, and Automated GST/VAT Schedules calculated in real time.

### 5. Multi-Device Shifts & Security Audit Trail
- **Cashier Shifts**: Multi-device shift sessions with register drawer reconciliation and float verification.
- **Role-Based Access Control (RBAC)**: Fine-grained permissions for Super Admin, Branch Admin, Inventory Manager, Cashier, Accountant, and Cutting Master.
- **Activity & Security Audit Trail**: Real-time logging of sensitive actions (deletions, modifications, returns, voids) with Super Admin authorization.

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend Framework** | React 19, TypeScript, Vite |
| **Styling & Icons** | Tailwind CSS v4, Lucide React, Motion |
| **Cloud Database** | Google Cloud Firestore (Live Multi-Device Sync & Caching) |
| **Local Offline Cache** | IndexedDB & LocalStorage |
| **Security & Auth** | Google Cloud Firestore Security Rules, Firebase Auth |
| **Deployment Target** | Google Cloud Run (Containerized Web Application) |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js**: Version 18.x or 20.x+
- **npm**: Version 9.x or higher

### 1. Installation
Clone the repository and install all project dependencies:
```bash
npm install
```

### 2. Environment Configuration
The application automatically reads its cloud configuration from `firebase-applet-config.json`. 

Ensure your `firebase-applet-config.json` is located in the root directory:
```json
{
  "apiKey": "YOUR_API_KEY",
  "authDomain": "YOUR_PROJECT.firebaseapp.com",
  "projectId": "YOUR_PROJECT_ID",
  "storageBucket": "YOUR_PROJECT.appspot.com",
  "messagingSenderId": "YOUR_SENDER_ID",
  "appId": "YOUR_APP_ID",
  "firestoreDatabaseId": "ai-studio-textileposaccoun-1490c59a-7db4-4f69-aced-689ac66a4f93"
}
```

### 3. Running in Development
Start the local Vite development server on port 3000:
```bash
npm run dev
```
Open your browser and navigate to `http://localhost:3000`.

### 4. Type Checking & Verification
Validate TypeScript types and verify that there are no syntax or build errors:
```bash
npm run lint
```

### 5. Building for Production
Create an optimized production bundle:
```bash
npm run build
```

---

## 🗄️ Database Architecture & Collections

The application uses Google Cloud Firestore with 28 organized collections:

1. `fabrics`: Product catalog, roll lengths, fabric types, cost, and retail pricing.
2. `staffUsers`: Staff profiles, credentials, PINs, and RBAC roles.
3. `storeSettings`: Organization details, tax IDs, invoice headers, and module toggles.
4. `sales`: Invoices, line items, customer details, tax breakdowns, and payment tenders.
5. `posShifts`: Terminal drawer shift sessions and opening/closing float reconciliations.
6. `floatDiscrepancyAlerts`: Drawer cash variance notifications.
7. `branchChats`: Customer showroom website inquiries and branch messaging.
8. `customerCreditAccounts`: Accounts receivable balances and credit limits.
9. `customerCreditTxs`: Credit transactions, invoice debts, and repayment receipts.
10. `bankAccounts`: Bank accounts and liquidity balances.
11. `cashTransactions`: POS cash drawer inflows, petty cash outflows, and owner capital.
12. `customers`: Customer directory, loyalty points, and purchase histories.
13. `suppliers`: Textile mills, yarn suppliers, and contractor contacts.
14. `fabricRemnants`: Short-end fabric remnants (<1.5m) and clearance pricing.
15. `tailoringOrders`: Custom stitching, alteration measurements, and job status.
16. `cheques`: Cheques received and issued with maturity dates.
17. `handExchanges`: Informal advances to weavers and emergency partner floats.
18. `wholesaleOrders`: Bulk B2B invoices and wholesale dispatch orders.
19. `purchaseOrders`: Outgoing vendor procurement orders.
20. `inwardPurchaseOrders`: Inward shipment delivery tracking.
21. `goodsReceivedNotes`: Quality inspection and bale receipt records.
22. `stockTransfers`: Inter-branch inventory dispatch and receipt entries.
23. `stockTransferNotes`: Printable transfer challans.
24. `returns`: Customer returns, credit notes, and restocking records.
25. `dayClosingReports`: End-of-day statutory Z-Reports and tax reconciliation.
26. `interBranchSettlements`: Financial reconciliations between showroom branches.
27. `supplierTransactions`: Vendor bills, purchase ledgers, and payment vouchers.
28. `activityLogs`: Immutable audit logs of sensitive system operations.

---

## 🔒 Security & Firestore Rules

Security is enforced at the database level via `firestore.rules`.
- **Public Showroom Queries**: Fabric catalogs and store settings allow public read access for customer self-service.
- **Staff Operations**: Creation and updates validate data types, non-negative prices, and valid branch IDs.
- **Admin Overrides**: Destructive actions (deleting sales, purging vouchers, clearing audit trails) require Super Admin authorization.

To deploy or update security rules to Google Cloud:
```bash
# Deployed automatically via the AI Studio Firebase toolchain
```

---

## 🔄 Relational SQL (PostgreSQL / MySQL) Migration Path

If your organization requires migrating from Cloud Firestore to a relational SQL database in the future:
1. **Drizzle ORM Integration**: Schema definitions can be declared in `src/db/schema.ts` mapping all 28 collections into relational tables.
2. **Automated Table Creation**: Running `drizzle-kit push` automatically creates all tables, foreign keys, and indexes in PostgreSQL or MySQL.
3. **Backend API**: The Express server (`server.ts`) mounts connection pools (`pg.Pool`) and serves type-safe REST endpoints (`/api/*`).
4. **Decoupled Architecture**: Because all POS checkout calculations and accounting modules operate on TypeScript interfaces, the user interface remains unchanged.

---

## 📄 License & Compliance
This software is built for enterprise textile retail, multi-location showrooms, and wholesale distribution.
Ensure statutory GST/VAT regulations and localized tax identification numbers are entered in **Settings** before processing legal tax invoices.
