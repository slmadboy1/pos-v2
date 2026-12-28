# RAZT ERP Architecture, Ledger Integrity & Security Implementation Plan

A phased technical blueprint to evolve RAZT from an operationally rich single-context storefront/POS into an ERP-grade system built on double-entry accounting, an immutable stock movement ledger, branch-level Weighted Average costing (AVCO), unified purchasing, idempotent offline synchronization, and verified security—preserving all working POS, textile, and storefront interfaces while running natively on **Cloud Firestore** by default and switching seamlessly to **MySQL** upon migration.

---

## User Review & Critical Decisions

> [!IMPORTANT] Confirm these architectural defaults before execution begins. Your selection to keep **Cloud Firestore `(default)`** as the active primary database—and switch to **MySQL** whenever migrated—is locked in as the core persistence contract.

- **Confirmed Decision — Dual-Engine Persistence Parity (Firestore Default → MySQL on Migration)**: All new ERP ledgers, transaction boundaries, and security invariants will be implemented behind a unified Repository & Unit-of-Work abstraction driven by the active Database Authority Router. Stores operate on Cloud Firestore `(default)` immediately, and switching or migrating to MySQL engages the exact same accounting, inventory, and RBAC rules inside relational ACID transactions.
- **Recommended Default — Inventory Costing Method (Branch Weighted Average / AVCO)**: Selected over per-lot FIFO because textile roll cutting, remnants, and fractional meter sales map cleanly to a continuous per-SKU/per-branch moving average cost without lot-splitting friction while freezing historical COGS on every sale line. *(Alternative: per-branch FIFO cost layers if exact roll-by-roll purchase cost tracking is legally required.)*
- **Recommended Default — Authentication & Override Architecture**:
  - *Firestore Mode*: Transition primary staff login to Firebase Authentication mapped to server-trusted staff role mappings and enforced via hardened Firestore Security Rules + stateless Express ID-token verification (compatible with Starter-Tier Firebase projects where Admin SDK IAM is unavailable; upgrading to a Blaze project unlocks server-side Admin SDK ledger execution later with zero domain rewrite).
  - *MySQL Mode*: Server-side `scrypt`-hashed passwords and override PINs verified in Express, issuing signed `HttpOnly` sessions and short-lived manager override tokens.
- **Recommended Default — Non-Destructive Data Transition**: Backfill existing live balances (`opening_stock` ledger movements + Opening Balance journal entries) rather than resetting active store data.

---

## 1. Current Architecture

Today, the majority of state management, accounting approximations, stock updates, tax splits, and persistence orchestration live inside a single ~13,300-line client React Context, paired with split database adapters and partial Express endpoints.

```
┌────────────────────────────────────────────────────────────────────────────┐
│                        Browser / Client Application                        │
│  ┌──────────────────────┐   ┌───────────────────────────────────────────┐  │
│  │ Existing POS, Store, │◄─►│ Monolithic Application Context            │  │
│  │ Tailoring, GRN, &    │   │ • UI state + P&L / COGS / GST 45/55 guess │  │
│  │ Accounting Views     │   │ • Direct stock math (no movement ledger)  │  │
│  └──────────────────────┘   │ • Client-side PIN checks & plaintext seed │  │
│                             │ • Offline queue (sales mutations only)    │  │
│                             └───────────┬──────────────────┬────────────┘  │
└─────────────────────────────────────────┼──────────────────┼───────────────┘
                                          │                  │
              Active = Firestore (Default)│                  │ Active = MySQL
                                          ▼                  ▼
┌───────────────────────────────────────────┐   ┌────────────────────────────┐
│ Cloud Firestore Client SDK + Rules        │   │ Express Backend Server     │
│ • Anonymous Auth + client session doc     │   │ • Accepts client staff/role│
│ • Independent collection writes (no GL)   │   │ • Live fetch: 3 tables only│
│ • Schema drift (totalAmount vs grandTotal)│   │ • Live write: 6 paths only │
└───────────────────────────────────────────┘   │ • Simulated PG/SQLite stubs│
                                                └─────────────┬──────────────┘
                                                              ▼
                                                ┌────────────────────────────┐
                                                │ MySQL (Partial / Exported) │
                                                │ • Missing CoA, GL, Stock   │
                                                │ • No FKs; truncated dumps  │
                                                └────────────────────────────┘
```

### Target Architecture (Domain Services + Dual Persistence Adapters)

```
┌────────────────────────────────────────────────────────────────────────────┐
│                     Thin UI Modules (Preserved Screens)                    │
│  POS Terminal · Inventory · Unified Purchasing · Tailoring · GL Reports    │
└───────────────────────────────────────┬────────────────────────────────────┘
                                        │ Calls typed domain use-cases
                                        ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                Decoupled ERP Domain & Transaction Services                 │
│  AuthService · AccountingService · StockLedgerService · CostingEngine      │
│  PurchasingService · TaxEngine · WarehouseService · IdempotentSyncQueue    │
└──────────────┬───────────────────────────────────────────────┬─────────────┘
               │ Authority = Firestore                         │ Authority = MySQL
               ▼                                               ▼
┌────────────────────────────────────┐        ┌──────────────────────────────┐
│ Firestore Adapter & Security Rules │        │ Express `/api/erp/*` Engine  │
│ • Firebase Auth + UID role lookup  │        │ • scrypt login & override    │
│ • Atomic runTransaction batches    │        │ • Multi-table ACID SQL tx    │
│ • existsAfter & append-only rules  │        │ • Row locking (FOR UPDATE)   │
│ • Stateless verifyIdToken on server│        │ • Full 30+ table FK schema   │
└────────────────────────────────────┘        └──────────────────────────────┘
```

---

## 2. Existing Components to Retain

All operational workflows and user interfaces already working well in RAZT remain intact and are simply re-wired underneath to the new domain services:

- **POS Billing & Checkout Experience**: Multi-variant / shared-barcode product selector cards, fast barcode scan lookup, held-bill UI, receipt rendering, and return-voucher scanning.
- **Textile-Specific Operations**: End-of-bolt remnant cutting & barcode conversion, fabric roll/GSM/width attributes, bulk CSV column-grouped product import, and customer measurement/tailoring job tracking.
- **Customer Storefront & Live Communications**: Product grouping sliders, storefront analytics panels (peak-time, visitor dwell, operational pulse), and customer-to-cashier branch chat.
- **Shift & Cash Controls**: Terminal shift open/close float reconciliation, float discrepancy alert workflow, and day-closing Z-report summaries.
- **Hardware Command Builders & Local Durability**: Existing ESC/POS, ZPL, and TSPL template generators, IndexedDB offline cache layer, and the Single-Database Authority Router pattern.

---

## 3. Existing Components that Need Correction

| Area | Current Weakness | Required Correction |
| :--- | :--- | :--- |
| **Application Context** | Mixes React view state with pricing, stock math, P&L estimates, and persistence calls. | Extract business rules into pure domain services; Context becomes a thin reactive cache & UI dispatcher. |
| **Accounting & Tax Reporting** | P&L computed ad hoc from sales/expenses; Accounting Dashboard applies a hardcoded 45%/55% GST split; inter-branch journal entries are display strings only. | Replace with real GL postings, Trial Balance, Balance Sheet, Income Statement, and single authoritative `TaxEngine` aggregating stored invoice/return tax lines. |
| **Purchasing & GRN** | Two disconnected PO models (`purchaseOrders` vs `inwardPurchaseOrders`); GRN confirmation starts with an empty item list and no supplier bill step. | Consolidate into one lifecycle (`RFQ → Quotation → PO → GRN → Supplier Invoice → Payment`), repair GRN line builder from PO balance quantities, add 3-way matching. |
| **Stock & Inter-Branch Transfers** | Transfers deduct origin stock only when destination confirms; damaged/quarantine/reserved quantities lack separate states. | Track `On Hand`, `Reserved`, `In Transit`, and `Available`; deduct `On Hand` into `In Transit` at dispatch and settle at destination receipt. |
| **Tailoring Material Costing** | Tailoring orders record `fabricCharge: 0` and do not deduct fabric meters from stock. | Consume linked fabric meters via an immutable `tailoring_consumption` movement at branch AVCO cost and post WIP/material expense entries. |
| **Offline Sync Queue** | Only replays `actionType === 'sale'`; lacks server-enforced idempotency deduplication. | Queue all offline mutations (sales, returns, customer payments, adjustments, transfers, GRNs) with unique UUID idempotency keys and conflict resolution states. |
| **Database Routing & Exports** | MySQL live sync covers only 3 reads / 6 writes; Postgres/SQLite tests are simulated `setTimeout` stubs; SQL export truncates rows, skips FKs, and omits branch stock maps. | Wire all ERP entities through the active provider adapter; remove fake Postgres/SQLite test stubs; generate complete, un-truncated, properly escaped relational dumps. |
| **Schema Field Drift** | Rules check `grandTotal` / `total` while app writes `totalAmount`; return-voucher SQL columns mismatch TS field names. | Normalize field contracts identically across TypeScript models, Firestore rules, and MySQL DDL. |
| **POS & Printer Hardware** | POS Cash Drawer button displays a toast instead of firing drawer kick; ZPL/TSPL scripts render in settings preview only; held bills reset on refresh. | Bind drawer kick to ESC/POS transport with retry/error toast, connect printer dispatch in Barcode Printer Manager, persist held bills in IndexedDB, add split-tender/UPI POS buttons. |

---

## 4. Database Changes Required

Every new entity below is provisioned symmetrically as **Cloud Firestore collections** (with `firebase-blueprint.json` + `firestore.rules` coverage) AND as **normalized MySQL InnoDB tables** (with foreign keys, `DECIMAL(14,4)` monetary/quantity precision, and composite indexes).

### New ERP Collections & Tables

1. **Accounting Engine**
   - `chart_of_accounts`: Account code, name, normal balance (`debit` | `credit`), classification (`asset` | `liability` | `equity` | `revenue` | `cogs` | `expense`), parent account, control-ledger flag (`isControlAccount`), active status.
   - `fiscal_periods`: Period code (`YYYY-MM`), start/end dates, status (`open` | `soft_closed` | `closed`), closed timestamp, closed-by actor.
   - `journal_entries`: Header with sequence number, posting date, fiscal period ID, branch ID, source module (`pos_sale` | `sale_return` | `grn` | `supplier_invoice` | `payment` | `adjustment` | `transfer` | `tailoring` | `period_close` | `opening_balance`), source document ID, idempotency key, reversal reference, status (`posted` | `reversed`).
   - `journal_lines`: Line items referencing `journalEntryId`, `accountId`, debit amount, credit amount, branch ID, optional party subledger ID (`customer` | `supplier`), tax rate code.

2. **Warehouse & Immutable Stock Ledger**
   - `warehouse_locations`: Hierarchical nodes supporting `Company → Branch → Warehouse → Internal Location → Zone/Bin` plus mandatory logical types (`showroom`, `back_store`, `damaged`, `returns`, `quarantine`, `reserved`, `in_transit`).
   - `stock_balances`: Composite key `(productId, variantId, warehouseLocationId)` storing `onHandQty`, `reservedQty`, `inTransitQty`, `availableQty`, `avgUnitCost`, `totalValuation`, updated atomically alongside every movement.
   - `stock_movements`: Strictly **append-only** ledger recording movement ID, timestamp, product/variant ID, source/destination location IDs, delta quantity, movement type (`opening_stock`, `purchase_receipt`, `sale`, `return`, `stock_adjustment`, `transfer_out`, `transfer_in`, `damage`, `remnant`, `tailoring_consumption`, `production`), `unitCostAtEvent`, `totalCostImpact`, reference document type/ID, actor ID, reason, idempotency key.

3. **Unified Purchasing & Subledger Reconciliation**
   - `rfqs` & `supplier_quotations`: Request-for-quote headers, vendor response lines, unit quote pricing, lead time, and conversion link to PO.
   - `purchase_orders` (unified): Replaces dual PO stores; holds status (`draft` | `approved` | `sent` | `partially_received` | `fully_received` | `billed` | `closed` | `cancelled`) and normalized `purchase_order_lines`.
   - `goods_received_notes` & `grn_lines`: Linked to PO lines, tracking ordered vs received vs accepted/rejected quantities, unit landed cost, and branch warehouse destination.
   - `supplier_invoices` & `payment_allocations`: 3-way match verification (`PO Qty/Price` vs `GRN Qty` vs `Supplier Bill`), partial payment allocation against specific bills, and reconciliation reference to GL AP control account.
   - `ar_subledger_links` / `ap_subledger_links`: Explicit bridge tying every `customerCreditTxs` and `supplierTransactions` record to its posting `journalEntryId`.

4. **Security, Offline Sync & Append-Only Audit**
   - `staff_credentials_private` (Firestore isolated / MySQL column parity): Stores salted `scrypt` / WebCrypto hashes for quick-lock/override PINs and `authUid` links—never serialized into client-readable staff directories.
   - `audit_events`: Append-only security & compliance log capturing `actorId`, `actorRole`, `branchId`, `action`, `targetEntity`, `targetId`, `previousValue`, `newValue`, `reason`, `approvedById`, `referenceTxId`, and `serverTimestamp`.
   - `sync_idempotency_keys`: Stores processed offline operation keys (`idempotencyKey`, `operationType`, `status`, `resultDocId`, `processedAt`) so retries never double-post.

---

## 5. Backend/API & Adapter Changes Required

The Database Authority Router governs which execution adapter fulfills every ERP use-case call:

```
Domain Action (e.g., Post Sale / Receive GRN / Transfer Stock / Override Price)
                                    │
                                    ▼
                        ┌───────────────────────┐
                        │  ERP Transaction Port │
                        └───────────┬───────────┘
                   ┌────────────────┴────────────────┐
                   │ Firestore Active                │ MySQL Active
                   ▼                                 ▼
┌────────────────────────────────────┐ ┌────────────────────────────────────┐
│ FirestoreTransactionExecutor       │ │ HttpMySqlTransactionExecutor       │
│ • Single atomic runTransaction()   │ │ • POST /api/erp/<action>           │
│ • Reads stock_balances & settings  │ │ • Verifies HttpOnly/Bearer session │
│ • Computes AVCO + tax + GL lines   │ │ • Opens SQL BEGIN ... FOR UPDATE   │
│ • Writes sale + stock_movements +  │ │ • Checks idempotency table first   │
│   stock_balances + journal_entry + │ │ • Writes all SQL tables atomically │
│   audit_events + idempotency key   │ │ • Enforces SUM(DR) == SUM(CR)      │
│ • Validated by existsAfter() rules │ │ • COMMIT or full ROLLBACK          │
└────────────────────────────────────┘ └────────────────────────────────────┘
```

### Express API Endpoints Required

- **Authentication & Authorization (`/api/auth/*`)**
  - `POST /api/auth/login`: In MySQL mode, verifies username + password against `scrypt` hash and sets an `HttpOnly; Secure; SameSite=None; Partitioned` signed cookie (plus memory-held bearer fallback for iFrame environments). In Firestore mode, accepts a Firebase ID token and verifies it statelessly with `verifyIdToken()` for Express-assisted operations.
  - `POST /api/auth/verify-override`: Independently validates manager/super-admin PIN or re-authentication for sensitive actions (discounts above threshold, price overrides, voids, refunds, stock adjustments, period close) and mints a single-use 2-minute `overrideToken`.
  - `POST /api/auth/logout`: Invalidates server session / terminal binding.
- **Transactional ERP Endpoints (`/api/erp/*` — primary execution path in MySQL mode, mirrored 1:1 with Firestore transaction executors)**
  - `POST /api/erp/sales/post` and `POST /api/erp/sales/void`
  - `POST /api/erp/returns/post`
  - `POST /api/erp/purchasing/po`, `/grn/post`, `/invoice/match-and-post`, `/payment/allocate`
  - `POST /api/erp/inventory/adjust`, `/transfers/dispatch`, `/transfers/receive`
  - `POST /api/erp/tailoring/consume-and-complete`
  - `POST /api/erp/accounting/journal/post`, `/fiscal-period/close`
  - `POST /api/erp/sync/replay-batch` (idempotent offline batch processor returning per-operation `applied` | `duplicate_ignored` | `conflict` status)
- **Full MySQL Parity & Removal of Partial Shortcuts**
  - Retire the narrow 3-table fetch / 6-site mutation pattern by routing every collection/table read & write through typed repository adapters when `activeProvider === 'mysql'`.
  - Remove simulated `postgresql` and `sqlite` connection tests cleanly so the Migration tab only offers verified supported engines (**Cloud Firestore** and **MySQL / MariaDB**).

---

## 6. Migration Strategy

Transitioning both live Firestore stores and future Firestore-to-MySQL migrations follows a deterministic, non-destructive pipeline:

1. **Pre-Flight Normalization & Validation**: Reconcile mismatched legacy property names (`totalAmount` vs `grandTotal`/`total`, `return_vouchers` timestamp/amount fields) without deleting existing documents.
2. **Chart of Accounts & Warehouse Tree Bootstrap**: Seed default textile Chart of Accounts (locked system control codes + customizable branch accounts) and create default `Branch → Main Warehouse → Showroom / Back Store / Damaged / Returns / Quarantine / In Transit` nodes per active location.
3. **Opening Stock Ledger Backfill**: For every existing product/variant quantity per branch, generate one immutable `opening_stock` record in `stock_movements` using current `costPrice` as initial `avgUnitCost`, populating `stock_balances`.
4. **Opening Trial Balance Generation**: Post one balanced `opening_balance` journal entry establishing initial Inventory Asset, Cash/Bank floats, Customer AR (`customerCreditAccounts`), and Supplier AP (`suppliers.outstandingBalance`) offset against `Opening Balance Equity (3999)`, verifying `SUM(DR) == SUM(CR)` and `Subledger == GL Control`.
5. **Firestore-to-MySQL Cutover Pipeline**:
   - Export **all** operational, ledger, purchasing, warehouse, and credential-hash tables in topological foreign-key order with **zero row truncation** and full SQL string/JSON escaping.
   - Run automated post-migration parity checks comparing row counts, stock balance sums, Trial Balance totals, and AR/AP control balances between Firestore source and MySQL target **before** flipping `activeProvider` to `'mysql'`.

---

## 7. Transaction Boundaries

Every financial or stock-changing business event executes inside one atomic boundary. Partial updates (e.g., saving an invoice without deducting inventory or posting GL) are rejected at the transaction boundary.

```
[Trigger: POS Sale (Cash or Credit)]
  ├─1. Check sync_idempotency_keys(key) ──► If exists: return stored receipt (NO-OP)
  ├─2. Check fiscal_periods(txDate)      ──► If closed: abort transaction
  ├─3. Lock/Read stock_balances(SKU, loc)──► Verify availableQty >= soldQty
  ├─4. Freeze unitCostAtEvent = avgUnitCost; compute authoritative taxLines
  ├─5. Write in SINGLE atomic commit:
  │     ├─ sales document / row (with historical cost & taxBreakdown)
  │     ├─ stock_movements (-qty, type='sale', unitCostAtEvent)
  │     ├─ stock_balances (decrement onHandQty & availableQty)
  │     ├─ [if credit] customerCreditTxs + customerCreditAccounts (+balance)
  │     ├─ journal_entries + balanced journal_lines (Sale + Tax + COGS/Inv)
  │     ├─ audit_events (if discount/override applied)
  │     └─ sync_idempotency_keys (mark committed)
  └─ Commit or Rollback everything together
```

- **STN Transfer Dispatch Boundary**: Locks origin `stock_balances` → deducts origin `onHandQty` & `availableQty` → increments transit `inTransitQty` → writes `transfer_out` movement → updates STN status to `in_transit` → posts `DR Inventory In Transit / CR Inventory (Origin Branch)`.
- **STN Transfer Receipt Boundary**: Clears `inTransitQty` → increments destination `onHandQty` & `availableQty` (recalculating destination branch AVCO with any landed freight) → writes `transfer_in` movement → closes STN → posts `DR Inventory (Dest Branch) / CR Inventory In Transit`.
- **Tailoring Material Consumption Boundary**: Locks showroom/workroom fabric `stock_balances` → deducts meters (`tailoring_consumption`) at branch AVCO → writes real `materialCost` onto the tailoring order → posts `DR Tailoring WIP / Material Cost, CR Inventory` at consumption and `DR Cash/AR, CR Tailoring Revenue (+ COGS recognition)` on completion.
- **Offline Sync Queue Boundary**: Browser IndexedDB persists an ordered `OfflineMutationEnvelope` (`idempotencyKey`, `entityType`, `payload`, `deviceId`, `offlineCreatedAt`, `retryCount`, `status: queued | syncing | conflict | synced`). On reconnect, items replay sequentially; stock/price/closed-period conflicts pause cleanly into a guided resolution queue rather than corrupting ledgers or duplicating transactions.

---

## 8. Accounting Rules

All monetary postings enforce strict double-entry validation (`SUM(debit) === SUM(credit)` to 2 decimal places / sub-unit precision) inside an `open` fiscal period.

### Core Chart of Accounts Structure

- **1000–1999 Assets**: `1010 Cash on Hand (POS Register)`, `1020 Bank Accounts`, `1030 Cheques in Hand / Clearing`, `1100 Accounts Receivable (AR Control)`, `1200 Inventory Asset`, `1210 Inventory In Transit`, `1220 Tailoring Work-in-Progress`, `1300 Input Tax / VAT Recoverable`.
- **2000–2999 Liabilities**: `2010 Accounts Payable (AP Control)`, `2020 Goods Received Not Invoiced (GRNI Clearing)`, `2100 Customer Return Voucher Liability`, `2200 Sales Tax / GST Output Payable`, `2300 Accrued Expenses`.
- **3000–3999 Equity**: `3010 Owner Capital`, `3100 Retained Earnings`, `3999 Opening Balance Equity`.
- **4000–4999 Revenue**: `4010 Retail Fabric & Garment Sales`, `4020 Wholesale Sales`, `4030 Tailoring Service Revenue`, `4100 Sales Discounts (Contra)`, `4110 Sales Returns & Allowances (Contra)`.
- **5000–6999 COGS & Expenses**: `5010 Cost of Goods Sold (Retail/Wholesale)`, `5020 Tailoring Material & Labor Cost`, `5100 Inventory Shrinkage & Damage Loss`, `6010 Operating Cash Expenses`.

### Authoritative Journal Posting Rules

| Business Event | Debit Entry | Credit Entry |
| :--- | :--- | :--- |
| **POS Cash / Card / UPI Sale** | `1010 Cash` or `1020 Bank` (net tendered) + `4100 Sales Discounts` (if any) | `4010 Sales Revenue` (net ex-tax) + `2200 Tax Payable` (from authoritative invoice `taxBreakdown`) |
| **POS Sale COGS (Simultaneous)** | `5010 COGS` (sum of `qty * frozenUnitCost`) | `1200 Inventory Asset` |
| **POS Credit Sale** | `1100 Accounts Receivable` (+ AR customer subledger) | `4010/4020 Sales Revenue` + `2200 Tax Payable` *(plus simultaneous COGS DR / Inventory CR)* |
| **Customer Credit Payment** | `1010 Cash` or `1020 Bank` | `1100 Accounts Receivable` (- AR customer subledger) |
| **Sales Return / Refund or Voucher** | `4110 Sales Returns` + `2200 Tax Payable` *(and simultaneously `1200 Inventory / 5010 COGS` at original sale cost if restockable)* | `1010 Cash` or `1100 AR` or `2100 Return Voucher Liability` |
| **Goods Receipt Note (GRN)** | `1200 Inventory Asset` (+ `1300 Input Tax` if billed directly) | `2020 GRNI Clearing` |
| **Supplier Invoice (3-Way Match)** | `2020 GRNI Clearing` + `1300 Input Tax` | `2010 Accounts Payable` (+ AP supplier subledger) |
| **Supplier Payment** | `2010 Accounts Payable` (- AP supplier subledger) | `1010 Cash` or `1020 Bank` or `1030 Cheques Issued` |
| **Cheque Clearing / Dishonor** | Clear: `1020 Bank` (inbound) or `1030 Clearing` (outbound) | Clear: `1030 Cheques in Hand` / `1020 Bank` *(Bounce reverses customer/supplier receivable/payable)* |
| **Stock Adjustment / Damage** | Gain: `1200 Inventory` · Loss/Damage: `5100 Shrinkage & Damage` | Gain: `5100 Shrinkage & Damage` · Loss/Damage: `1200 Inventory` |
| **Stock Transfer (Dispatch / Receive)** | Dispatch: `1210 Inventory In Transit` · Receive: `1200 Inventory (Dest)` | Dispatch: `1200 Inventory (Origin)` · Receive: `1210 Inventory In Transit` |
| **Tailoring Material & Completion** | Consume: `1220 Tailoring WIP` · Complete: `1010/1100` + `5020 Tailoring Cost` | Consume: `1200 Inventory` · Complete: `4030 Tailoring Revenue` + `1220 Tailoring WIP` |
| **Fiscal Period Year-End Close** | All Revenue accounts (`4xxx`) to zero | All Expense/COGS accounts (`5xxx`–`6xxx`) to zero; net profit/loss transferred to `3100 Retained Earnings` |

- **Subledger Reconciliation Invariant**: At any timestamp, `SUM(customerCreditAccounts.outstandingBalance) === GL Account 1100 Balance` and `SUM(suppliers.outstandingBalance) === GL Account 2010 Balance`. All financial statements (Trial Balance, P&L, Balance Sheet) query exclusively from `journal_lines`, never by re-summing POS sales arrays.

---

## 9. Inventory Rules

1. **Single Source of Stock Truth**: Product stock quantities (`onHand`, `reserved`, `inTransit`, `available`) are maintained exclusively by `StockLedgerService` via `stock_movements`. Direct overwrites of product stock numbers from UI forms are blocked.
2. **Availability Equation**:
   $$\text{Available} = \text{OnHand} - \text{Reserved}$$
   POS checkout, wholesale allocation, and STN dispatch validate against **Available** stock (never allowing silent negative availability unless explicitly configured with an audited override policy). **In Transit** stock belongs to neither origin `Available` nor destination `Available` until received.
3. **Per-Branch Weighted Average Costing (AVCO)**:
   - On positive receipts (GRN, Transfer In, Positive Return at original unit cost):
     $$\text{New AVCO} = \frac{(\text{Prev OnHand} \times \text{Prev AVCO}) + (\text{Receipt Qty} \times \text{Receipt Unit Cost})}{\text{Prev OnHand} + \text{Receipt Qty}}$$
   - On outbound events (Sale, Transfer Out, Damage, Tailoring Consumption, Remnant Cut): Uses current branch `avgUnitCost` and stamps `unitCostAtEvent` permanently on both `stock_movements` and the transaction line (`SaleItem.costAtSale`). Future supplier price edits never retroactively distort historical gross margin.
4. **Full SKU Auditability**: Querying `stock_movements` ordered chronologically for `(productId, variantId, branchId)` reconstructs the running balance step by step (`opening_stock` + receipts - sales - transfers - tailoring ± adjustments === `onHand`), answering *"Why does this SKU show 37 units right now?"* with exact document links.

---

## 10. Security Changes

1. **Zero Plaintext Credentials Anywhere**:
   - Remove plaintext `password` and `pin` literals from application seed code, React state, `localStorage`, and client-readable Firestore `staffUsers` documents.
   - Use salted `scrypt` password/PIN hashing on Express (MySQL mode) and Firebase Auth + salted PIN hash verification in Firestore mode.
2. **True Identity & RBAC Verification (Zero Client Spoofing)**:
   - **MySQL Mode**: `/api/auth/terminal-session` no longer trusts client-supplied `staffId`/`role`; sessions are minted **only** after verifying credentials against `staff_users`, and every `/api/erp/*` route checks session signature, active flag, assigned branch scope, and role permissions against DB truth.
   - **Firestore Mode**: Retire anonymous auth + client-writable role assertions on `terminalSessions` for sensitive operations. Bind `staffUsers` to `request.auth.uid`, enforce `request.auth.token.email_verified` (or verified staff credential), lock immutable collections (`journal_entries`, `journal_lines`, `stock_movements`, `audit_events`) against all client `update`/`delete` writes, and enforce atomic `existsAfter`/`getAfter` batch pairing in `firestore.rules`.
3. **Protected Sensitive Actions (Requiring Verified Role + Override Verification + Audit Record)**:
   - Discounts exceeding role cap, manual price overrides, sale refunds/voids, manual stock adjustments, opening/closing/editing cash drawer movements, supplier payments, customer credit limit or balance adjustments, staff role/permission edits, fiscal period closing, and audit event viewing.
   - Remove the unauthenticated bypass in `deleteActivityLog` and eliminate the `localStorage`-based `DummyAdmin` privilege flow. `audit_events` is strictly **append-only** across both Firestore rules and MySQL endpoints (no updates, no deletes).

---

## 11. Testing Strategy

All verification relies on automated Vitest suites, security rules verification, and deterministic hardware transport tests:

- **Accounting Invariant Tests**: Verify every event (cash/credit/split sale, partial return, voucher redemption, GRN + 3-way supplier invoice, cheque bounce, transfer, tailoring, period close) produces balanced journals (`SUM(DR) === SUM(CR)`), updates Trial Balance, and rejects postings to closed periods.
- **Inventory & AVCO Tests**: Verify branch AVCO recalculation across mixed-cost GRNs, historical COGS immutability after subsequent cost increases, negative available-stock rejection, `InTransit` isolation during STNs, and exact sum reconciliation between `stock_movements` and `stock_balances`.
- **Subledger-to-GL Reconciliation Tests**: Fuzz sequences of customer credit sales/payments/returns and supplier bills/allocations verifying `AR Control === SUM(Customer Balances)` and `AP Control === SUM(Supplier Balances)`.
- **Offline Sync & Idempotency Tests**: Replay identical offline queue batches 3x under simulated network failures and verify exactly one ledger posting, one stock movement, and clean conflict isolation when stock was sold elsewhere while offline.
- **Security & RBAC Tests**: Run "Dirty Dozen" rule violation payloads against `firestore.rules` (shadow updates, role escalation, audit log mutation/deletion, out-of-range prices, unpaired sale without GL/stock movement) alongside Express `/api/erp/*` & `/api/auth/*` negative RBAC/branch-scope integration tests.
- **Hardware Integration Verification**: Test ESC/POS cash-drawer kick byte frames, ZPL/TSPL label serialization & print-queue dispatch with simulated printer disconnect/timeout recovery, barcode scanner input debouncing, and persistent held-bill recovery across browser reloads.

---

## 12. Rollout Order

Each phase keeps RAZT deployable and preserves working screens while upgrading the foundation underneath:

1. **Phase 0 (P0a) — Context Decomposition & Server/Rule Security Hardening**
   - Extract domain service boundaries out of `AppContext`.
   - Eliminate plaintext credentials/PINs, fix `DummyAdmin` & `deleteActivityLog`, lock `audit_events` as append-only, enforce server credential verification and tightened `firestore.rules` + schema field alignment.
2. **Phase 1 (P0b) — Real Double-Entry Accounting Engine**
   - Deploy `chart_of_accounts`, `fiscal_periods`, `journal_entries`, and `journal_lines` across Firestore + MySQL parity DDL.
   - Wire Sales, Cash Register, Expenses, Period Closing, Trial Balance, Balance Sheet, and GL-driven P&L.
3. **Phase 2 (P0c) — Immutable Stock Ledger, Branch AVCO & AR/AP Reconciliation**
   - Deploy `stock_balances` and `stock_movements`, backfill `opening_stock` + Opening Trial Balance.
   - Freeze `costAtSale` on all sales/returns and reconcile Customer Credit (AR) & Supplier Balances (AP) directly to GL control accounts.
4. **Phase 3 (P1a) — Unified Purchasing (`RFQ → PO → GRN → Invoice → Payment`) & Single Tax Engine**
   - Merge dual PO workflows, fix GRN item builder, add 3-way supplier invoice matching & bill-level payment allocations.
   - Remove hardcoded 45%/55% GST split and unify tax computation from persisted transaction tax lines.
5. **Phase 4 (P1b) — Transfer In-Transit States, Full Idempotent Offline Sync & Complete MySQL Parity**
   - Implement `OnHand / Reserved / InTransit / Available` states across STNs.
   - Expand offline queue to all ERP mutations with idempotency keys & conflict resolution.
   - Complete MySQL full-table live sync + un-truncated FK-ordered export/migration verifier; remove simulated Postgres/SQLite stubs.
6. **Phase 5 (P2) — Warehouse Hierarchy, Tailoring Cloth Consumption, Hardware & Commercial Completion**
   - Enable `Company → Branch → Warehouse → Location → Zone/Bin` structure.
   - Deduct fabric meters at AVCO cost on tailoring & cutting orders instead of `fabricCharge: 0`.
   - Wire real POS cash drawer kick, Barcode Printer ZPL/TSPL dispatch with failure handling, persistent held bills, split-tender/UPI tender, replenishment rules, and e-commerce checkout order posting.
