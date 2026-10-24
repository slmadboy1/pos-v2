# Multi-Branch Stock Transfer Approval Workflow & Direct POS Hardware Automation

Comprehensive operational upgrade adding a formal **Two-Step Multi-Branch Stock Transfer Workflow** (source dispatch approval, in-transit gate pass, destination barcode scan check-in, discrepancy logging, and inventory rebalancing) and **Direct Billing Counter Hardware Integration** (direct WebUSB/WebSerial ESC/POS thermal printer spooling and automated cash drawer kick).

### User Review & Critical Decisions

> [!IMPORTANT]
> This plan reflects the priorities and operational specifications confirmed during review:

- **Confirmed Decision 1: Two-Step Branch Stock Governance**: Stock transfers are governed through a two-step custody chain:
  1. *Step 1 (Source Dispatch)*: Source branch creates the Stock Transfer Note (STN), assigns transport details (Driver name, Phone, Vehicle number), issues the Goods Outward Gate Pass, and marks status as `In-Transit`.
  2. *Step 2 (Destination Receipt & Verification)*: Destination store manager inspects or barcode-scans incoming fabric bolts/meters, records any shortages or transit damage, signs off with Manager PIN/Authorization, and triggers the automated branch inventory balance shift.
- **Confirmed Decision 2: Discrepancy & Variance Audit**: Any meter variance between dispatched quantity and received quantity automatically creates an audit record (Shortage / Damage / Excess) with manager notes and accounting cost adjustment.
- **Confirmed Decision 3: Direct Raw ESC/POS & Cash Drawer Kick**:
  - Direct byte-level ESC/POS printing via browser-native **WebUSB API** (`navigator.usb`) and **WebSerial API** (`navigator.serial`) for supported POS receipt printers.
  - Automatic cash drawer pulse (`0x1B 0x70 0x00 0x19 0xFA`) dispatched on cash tender checkout in `PosTerminal.tsx`.
  - Fallback: Transparently falls back to the clean 80mm/58mm browser print preview dialog if USB/Serial hardware is not connected or when running on unsupported platforms.
- **Confirmed Decision 4: Hardware Test & Diagnostics Console**: Adding dedicated "Test Cash Drawer Kick" and "Connect Direct USB/Serial Printer" controls within POS Settings.

---

### 1. Overview & Core Concept

- **What It Does**:
  1. Replaces instantaneous stock adjustments with an auditable transfer pipeline: **Draft Request → Manager Approval & Dispatch → In-Transit Tracking → Destination Check-In & Variance Verification → Inventory Balance Shift**.
  2. Provides instant, hardware-level POS checkout speed by sending raw ESC/POS commands directly to thermal printers and popping the cash drawer automatically when cash is received.
- **Target Audience / Persona**: Multi-location showroom managers, warehouse dispatchers, textile stock auditors, and checkout cashiers.
- **Key Value**: Prevents inventory leakage during inter-branch transfers, provides physical gate passes for transit police/tax inspections, and cuts transaction checkout time at the counter by 4–6 seconds per customer.

---

### 2. User Experience & Visual Design

#### Multi-Branch Transfer Pipeline Architecture

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ MULTI-BRANCH STOCK TRANSFER CONSOLE                                                                    │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ [All Transfers (14)]  [Pending Dispatch (3)]  [In-Transit (4)]  [Awaiting Receipt (2)]  [Completed (5)]│
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ┌────────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ STN-2026-089 · Main Showroom ➔ North Outlet · Dispatched 2h ago · Vehicle: TN-38-AX-9912          │ │
│ │ 3 Items · 185.0 Meters Total · Value: Rs 42,500                                                    │ │
│ │ Status: IN-TRANSIT                                [Print Gate Pass]  [Receive & Verify Stock ➔]    │ │
│ └────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Destination Receiving & Discrepancy Modal

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ GOODS RECEIVING & VERIFICATION: STN-2026-089                                                           │
│ Origin: Main Showroom · Destination: North Outlet · Transporter: Ramesh (Ph: 98401-22910)              │
├────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ [ 🔍 Quick Barcode Scanner / SKU Lookup to auto-match roll ]                                           │
│                                                                                                        │
│ Fabric Item                 Dispatched   Received Qty    Condition / Discrepancy       Status          │
│ ────────────────────────────────────────────────────────────────────────────────────────────────────── │
│ Pure Kanchipuram Silk        50.0 m      [ 50.0 ] m      (●) Good  ( ) Short  ( ) Damaged [✓ Verified]   │
│ Mercerized Cotton Suiting    75.0 m      [ 73.5 ] m      ( ) Good  (●) Short (-1.5m)      [⚠️ Variance]   │
│ Chanderi Brocade Gold        60.0 m      [ 60.0 ] m      (●) Good  ( ) Short  ( ) Damaged [✓ Verified]   │
│                                                                                                        │
│ Discrepancy Summary: Shortage: -1.5m (Value: Rs 360) · Transit Loss Accounted                         │
│ Receiving Manager PIN: [ • • • • ]    Manager Notes: "Bolt 2 had 1.5m fabric fold cut during transit" │
│                                                                                                        │
│ [Cancel]                                            [CONFIRM GOODS RECEIPT & UPDATE BRANCH INVENTORY]  │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Hardware & Cash Drawer Integration Experience
- **Checkout Flow**:
  1. Cashier enters cash amount tendered and presses `[Enter]`.
  2. The system executes the sale, calculates balance change, and instantly pulses the cash drawer solenoid via WebUSB/WebSerial.
  3. Raw thermal receipt feeds and cuts cleanly without freezing the screen with a print dialog.
  4. If WebUSB/Serial is not configured, a non-intrusive toast notification notes `"Cash Drawer: Triggered / Receipt Ready"` and opens the standard preview.
- **Hardware Diagnostic Console**:
  - Located in **Settings ➔ Printers & Hardware**.
  - Interactive "Test Cash Drawer Pulse" button.
  - "Pair USB Printer" and "Pair Serial Printer" browser pairing dialogs.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Two-Step vs. Single-Step Inventory Shift**
  - *Chosen Approach*: When a transfer is dispatched from Branch A, stock is deducted from Branch A and placed into an virtual `in_transit` state. Only when Branch B completes physical receipt verification is the stock added to Branch B's local inventory.
  - *Why*: Eliminates phantom inventory at Branch B while the truck is still on the road, while preventing Branch A from accidentally selling stock that has already left the building.
  - *Discrepancy Treatment*: If Branch B receives 73.5m out of 75m dispatched, 73.5m enters Branch B stock, and 1.5m is written off as transit shrinkage with an audit entry.

- **Decision 2: Direct Raw ESC/POS vs. Browser `window.print()`**
  - *Chosen Approach*: Dual-layer hardware engine. First attempts direct raw ESC/POS byte streaming via modern WebUSB / WebSerial APIs. If hardware permissions are not granted or unavailable, automatically falls back to clean HTML thermal print preview.
  - *Why*: Direct ESC/POS printing is instantaneous (zero-latency cut & cash drawer kick), which is critical for busy counters, while the fallback ensures 100% device compatibility.

- **Decision 3: Zero Breaking Changes to Existing Billing & Cloud Sync**
  - *Chosen Approach*: Implement `hardwareBridge.ts` as a standalone utility with hooks into `PosTerminal.tsx` and `SettingsManager.tsx`. Enhance `StockTransferManager.tsx` with the formal verification dialog and link into `AppContext.tsx`.
  - *Why*: Preserves 100% of existing POS speeds, receipt templates, and Firestore synchronization.

---

### 4. Technical Architecture & Data Strategy

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ REACT UI LAYER                                                                                 │
│ ┌───────────────────────────────┐ ┌──────────────────────────────┐ ┌─────────────────────────┐ │
│ │ StockTransferManager.tsx      │ │ PosTerminal.tsx              │ │ CommonPrintersTab.tsx   │ │
│ │ - Transfer Request & Dispatch │ │ - Fast Numpad Checkout       │ │ - Direct ESC/POS Config │ │
│ │ - Goods Inward Verification   │ │ - Cash Drawer Auto-Pulse     │ │ - Drawer Kick Test      │ │
│ │ - Discrepancy & Gate Pass     │ │ - Instant Thermal Spooler    │ │ - WebUSB/Serial Pairing │ │
│ └──────────────┬────────────────┘ └──────────────┬───────────────┘ └────────────┬────────────┘ │
└────────────────┼─────────────────────────────────┼──────────────────────────────┼──────────────┘
                 │                                 │                              │
┌────────────────▼─────────────────────────────────▼──────────────────────────────▼──────────────┐
│ CORE LOGIC & HARDWARE SERVICES                                                                 │
│ ┌──────────────────────────────────────────────┐ ┌───────────────────────────────────────────┐ │
│ │ AppContext.tsx & types.ts                    │ │ hardwareBridge.ts                         │ │
│ │ - StockTransferNote (in_transit, verified)   │ │ - WebUSB / WebSerial ESC/POS Driver       │ │
│ │ - Stock rebalancing: Branch A -> Branch B   │ │ - Drawer Kick: 0x1B 0x70 0x00 0x19 0xFA    │ │
│ │ - Variance log & Shrinkage accounting        │ │ - Fallback detection & status telemetry   │ │
│ └──────────────────────┬───────────────────────┘ └───────────────────────────────────────────┘ │
└────────────────────────┼───────────────────────────────────────────────────────────────────────┘
                         │
┌────────────────────────▼───────────────────────────────────────────────────────────────────────┐
│ PERSISTENCE & SYNC                                                                             │
│ - LocalStorage (Immediate offline persistence)                                                 │
│ - Firestore Database (`stock_transfers`, `inventory_discrepancies`, `store_settings`)          │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### New Data Entities & Extensions (`types.ts`)
1. **StockTransferDiscrepancy**:
   - `itemId: string`
   - `fabricId: string`
   - `dispatchedMeters: number`
   - `receivedMeters: number`
   - `varianceMeters: number` (negative = shortage, positive = excess)
   - `condition: 'good' | 'shortage' | 'damaged' | 'excess'`
   - `varianceCost: number`
   - `notes: string`
2. **TransferVerificationSignoff**:
   - `verifiedAt: string`
   - `verifiedByUserId: string`
   - `verifiedByName: string`
   - `managerNotes: string`
   - `discrepancies: StockTransferDiscrepancy[]`
   - `signatureOrPin: string`
3. **HardwareConfig (`StoreSettings.hardwareConfig`)**:
   - `directEscPosEnabled: boolean`
   - `autoDrawerKickOnCash: boolean`
   - `drawerKickPin: 'pin2' | 'pin5'`
   - `printerInterface: 'browser' | 'webusb' | 'webserial'`
   - `usbVendorId?: number`
   - `usbProductId?: number`
   - `serialBaudRate?: number`

---

### 5. Step-by-Step Implementation Sequence

1. **Step 1: Data Model & Context Extensions**
   - Extend `types.ts` with `StockTransferDiscrepancy`, `TransferVerificationSignoff`, and `HardwareConfig`.
   - Update `AppContext.tsx` with `confirmAndReceiveTransferWithVariance()` which handles the two-step stock movement (deduct from origin, add to destination, record discrepancy log, and save).
2. **Step 2: Hardware Engine (`src/utils/hardwareBridge.ts`)**
   - Create direct ESC/POS byte generator (init, drawer kick command, text format, cut command).
   - Implement WebUSB and WebSerial connection and write routines.
   - Provide fallback execution for standard browsers.
3. **Step 3: Two-Step Transfer Verification in `StockTransferManager.tsx`**
   - Add "Receive & Verify Stock" action on in-transit transfers.
   - Create the Receiving Inspection modal with barcode search, quantity adjustments, shortage/damage condition selection, variance calculation, and manager sign-off.
   - Enhance the Gate Pass print generator with transporter details and QR verification code.
4. **Step 4: POS Counter Drawer Kick Integration in `PosTerminal.tsx`**
   - Link `triggerCashDrawerKick()` into the checkout completion routine whenever `Cash` or `Split with Cash` is tendered.
   - Add status notice and quick test option.
5. **Step 5: Hardware Settings & Diagnostics Console**
   - Add direct WebUSB/Serial printer pairing and a "Test Drawer Kick" button in `CommonPrintersTab.tsx`.
6. **Step 6: Compilation & Verification**
   - Run `lint_applet` and `compile_applet` to ensure seamless execution.
