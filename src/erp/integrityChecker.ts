import {
  buildDefaultChartOfAccounts,
  computeBalanceSheetFromGl,
  computeTrialBalance,
  reconcileArApSubledgersWithGl,
} from './accountingEngine';
import { explainSkuStockBalance } from './stockLedgerEngine';
import {
  ChartOfAccount,
  Customer,
  CustomerCreditAccount,
  FabricItem,
  FiscalPeriod,
  GoodsReceivedNote,
  JournalEntry,
  JournalLine,
  PaymentAllocation,
  ReturnExchangeRecord,
  SaleTransaction,
  StockBalance,
  StockMovement,
  StockTransferNote,
  Supplier,
  SupplierInvoice,
  SyncIdempotencyRecord,
  TailoringOrder,
} from '../types';

export type IntegrityStatus = 'PASS' | 'WARNING' | 'CRITICAL';

export interface ErpIntegrityInvariantResult {
  id: string;
  code: string;
  title: string;
  status: IntegrityStatus;
  summary: string;
  affectedIds: string[];
}

export interface ErpIntegrityReport {
  checkedAt: string;
  overallStatus: IntegrityStatus;
  passedCount: number;
  warningCount: number;
  criticalCount: number;
  invariants: ErpIntegrityInvariantResult[];
  summaryText: string;
}

export interface ErpIntegrityInput {
  chartOfAccounts?: ChartOfAccount[];
  fiscalPeriods?: FiscalPeriod[];
  journalEntries?: JournalEntry[];
  journalLines?: JournalLine[];
  stockBalances?: StockBalance[];
  stockMovements?: StockMovement[];
  fabrics?: FabricItem[];
  customers?: Customer[];
  creditAccounts?: CustomerCreditAccount[];
  suppliers?: Supplier[];
  supplierInvoices?: SupplierInvoice[];
  paymentAllocations?: PaymentAllocation[];
  sales?: SaleTransaction[];
  returns?: ReturnExchangeRecord[];
  stockTransferNotes?: StockTransferNote[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  syncIdempotencyKeys?: SyncIdempotencyRecord[];
  tailoringOrders?: TailoringOrder[];
  storeAllowsNegativeStock?: boolean;
}

function roundMoney(v: number): number {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}

function roundQty(v: number): number {
  return Math.round((Number(v || 0) + Number.EPSILON) * 10000) / 10000;
}

export function runErpIntegrityCheck(input: ErpIntegrityInput): ErpIntegrityReport {
  const coa =
    input.chartOfAccounts && input.chartOfAccounts.length > 0
      ? input.chartOfAccounts
      : buildDefaultChartOfAccounts();
  const entries = input.journalEntries || [];
  const lines = input.journalLines || [];
  const balances = input.stockBalances || [];
  const movements = input.stockMovements || [];
  const fabrics = input.fabrics || [];
  const creditAccounts = input.creditAccounts || [];
  const suppliers = input.suppliers || [];
  const supplierInvoices = input.supplierInvoices || [];
  const sales = input.sales || [];
  const stns = input.stockTransferNotes || [];
  const grns = input.goodsReceivedNotes || [];
  const idemKeys = input.syncIdempotencyKeys || [];

  const invariants: ErpIntegrityInvariantResult[] = [];

  // 1. GL Double-Entry Balance (per JE + global Trial Balance)
  const unbalancedJeIds: string[] = [];
  const linesByJe = new Map<string, JournalLine[]>();
  for (const l of lines) {
    const arr = linesByJe.get(l.journalEntryId) || [];
    arr.push(l);
    linesByJe.set(l.journalEntryId, arr);
  }
  for (const je of entries) {
    if (je.status !== 'posted') continue;
    const jeLines = linesByJe.get(je.id) || [];
    const sumDr = roundMoney(jeLines.reduce((s, l) => s + Number(l.debit || 0), 0));
    const sumCr = roundMoney(jeLines.reduce((s, l) => s + Number(l.credit || 0), 0));
    if (
      Math.abs(Number(je.totalDebit || 0) - Number(je.totalCredit || 0)) > 0.02 ||
      (jeLines.length > 0 && (Math.abs(sumDr - sumCr) > 0.02 || Math.abs(sumDr - Number(je.totalDebit || 0)) > 0.05))
    ) {
      unbalancedJeIds.push(je.id);
    }
  }
  const tb = computeTrialBalance(coa, entries, lines);
  const tbDr = roundMoney(tb.reduce((s, r) => s + r.totalDebit, 0));
  const tbCr = roundMoney(tb.reduce((s, r) => s + r.totalCredit, 0));
  const tbDiff = roundMoney(Math.abs(tbDr - tbCr));
  invariants.push({
    id: 'inv_01',
    code: 'GL_DOUBLE_ENTRY_BALANCE',
    title: 'General Ledger Double-Entry Balance (DR === CR)',
    status: unbalancedJeIds.length > 0 || tbDiff > 0.05 ? 'CRITICAL' : 'PASS',
    summary:
      unbalancedJeIds.length > 0 || tbDiff > 0.05
        ? `${unbalancedJeIds.length} unbalanced journal entries detected; Trial Balance delta = ${tbDiff.toFixed(2)}.`
        : `${entries.filter((e) => e.status === 'posted').length} posted entries balanced (DR ${tbDr.toFixed(2)} = CR ${tbCr.toFixed(2)}).`,
    affectedIds: unbalancedJeIds,
  });

  // 2. Balance Sheet Equation (A === L + E + Net Profit)
  const bs = computeBalanceSheetFromGl(coa, entries, lines);
  const bsGap = roundMoney(Math.abs(bs.totalAssets - (bs.totalLiabilities + bs.totalEquity)));
  invariants.push({
    id: 'inv_02',
    code: 'BALANCE_SHEET_EQUATION',
    title: 'Balance Sheet Fundamental Equation (Assets = Liabilities + Equity)',
    status: bs.isBalanced ? 'PASS' : 'CRITICAL',
    summary: bs.isBalanced
      ? `Assets (${bs.totalAssets.toFixed(2)}) equal Liabilities + Equity (${(bs.totalLiabilities + bs.totalEquity).toFixed(2)}).`
      : `Balance sheet out of balance by ${bsGap.toFixed(2)}.`,
    affectedIds: bs.isBalanced ? [] : ['balance_sheet'],
  });

  // 3. GL Referential Integrity (No orphan journal_lines)
  const jeIds = new Set(entries.map((e) => e.id));
  const orphanLineIds = lines.filter((l) => !jeIds.has(l.journalEntryId)).map((l) => l.id);
  invariants.push({
    id: 'inv_03',
    code: 'GL_LINES_REFERENTIAL_INTEGRITY',
    title: 'Journal Lines Referential Integrity',
    status: orphanLineIds.length > 0 ? 'CRITICAL' : 'PASS',
    summary:
      orphanLineIds.length > 0
        ? `${orphanLineIds.length} orphan journal lines lack a parent journal entry.`
        : `All ${lines.length} journal lines reference valid journal entries.`,
    affectedIds: orphanLineIds.slice(0, 50),
  });

  // 4. Immutable Stock Movement <-> StockBalance Reconciliation
  const unreconciledPairs: string[] = [];
  const seenBranchPairs = new Set<string>();
  for (const b of balances) {
    const key = `${b.fabricId}::${b.branchId}`;
    if (seenBranchPairs.has(key)) continue;
    seenBranchPairs.add(key);
    const fab = fabrics.find((f) => f.id === b.fabricId) || {
      id: b.fabricId,
      costPrice: b.avgUnitCost,
      stockByLocation: {},
    };
    const trace = explainSkuStockBalance(fab, b.branchId, balances, movements);
    if (!trace.isReconciled) {
      unreconciledPairs.push(key);
    }
  }
  invariants.push({
    id: 'inv_04',
    code: 'SKU_MOVEMENT_RECONCILIATION',
    title: 'Stock Balance vs. Immutable Movement Replay',
    status: unreconciledPairs.length > 0 ? 'CRITICAL' : 'PASS',
    summary:
      unreconciledPairs.length > 0
        ? `${unreconciledPairs.length} SKU/branch balances diverge from stockMovements history.`
        : `${seenBranchPairs.size} SKU/branch stock balances match immutable stockMovements sum.`,
    affectedIds: unreconciledPairs.slice(0, 50),
  });

  // 5. StockBalance Formula Consistency (available = onHand - reserved, non-negative inTransit/reserved)
  const badBalanceRows: string[] = [];
  for (const b of balances) {
    const expectedAvail = roundQty(Math.max(0, Number(b.onHandQty || 0) - Number(b.reservedQty || 0)));
    if (
      Math.abs(expectedAvail - Number(b.availableQty || 0)) > 0.01 ||
      Number(b.reservedQty || 0) < -0.001 ||
      Number(b.inTransitQty || 0) < -0.001
    ) {
      badBalanceRows.push(b.id);
    }
  }
  invariants.push({
    id: 'inv_05',
    code: 'STOCK_BALANCE_MATH_CONSISTENCY',
    title: 'Stock Balance Available / Reserved / In-Transit Math',
    status: badBalanceRows.length > 0 ? 'CRITICAL' : 'PASS',
    summary:
      badBalanceRows.length > 0
        ? `${badBalanceRows.length} stockBalances rows have invalid available/reserved/in-transit invariants.`
        : `All ${balances.length} stockBalances rows satisfy available = max(0, onHand - reserved).`,
    affectedIds: badBalanceRows.slice(0, 50),
  });

  // 6. Negative Stock Governance
  const negRows = balances.filter((b) => Number(b.onHandQty || 0) < -0.0001).map((b) => b.id);
  invariants.push({
    id: 'inv_06',
    code: 'NEGATIVE_STOCK_POLICY',
    title: 'Negative Stock Policy Compliance',
    status:
      negRows.length === 0
        ? 'PASS'
        : input.storeAllowsNegativeStock
        ? 'WARNING'
        : 'CRITICAL',
    summary:
      negRows.length === 0
        ? 'Zero negative on-hand stock balances detected.'
        : input.storeAllowsNegativeStock
        ? `${negRows.length} negative balance(s) present under store negative-stock setting.`
        : `${negRows.length} unauthorized negative stock balance(s) detected while negative stock is disabled.`,
    affectedIds: negRows.slice(0, 50),
  });

  // 7. Inventory Subledger Valuation vs. GL 1200 Inventory Asset
  const glInvRow = tb.find((r) => r.accountCode === '1200');
  const glInvBal = roundMoney(glInvRow?.netBalance || 0);
  const subInvBal = roundMoney(
    balances.reduce((s, b) => s + roundMoney(Number(b.onHandQty || 0) * Number(b.avgUnitCost || 0)), 0)
  );
  const invDiff = roundMoney(Math.abs(glInvBal - subInvBal));
  const invHasGl = entries.length > 0 && (balances.length > 0 || Math.abs(glInvBal) > 0.01);
  invariants.push({
    id: 'inv_07',
    code: 'INVENTORY_GL_1200_PARITY',
    title: 'Inventory Valuation vs. GL 1200 Inventory Control',
    status:
      !invHasGl || invDiff <= 0.5
        ? 'PASS'
        : invDiff <= 5
        ? 'WARNING'
        : 'CRITICAL',
    summary: !invHasGl
      ? 'No active inventory GL postings yet.'
      : invDiff <= 0.5
      ? `Stock ledger valuation (${subInvBal.toFixed(2)}) matches GL 1200 (${glInvBal.toFixed(2)}).`
      : `Inventory valuation (${subInvBal.toFixed(2)}) differs from GL 1200 (${glInvBal.toFixed(2)}) by ${invDiff.toFixed(2)}.`,
    affectedIds: invHasGl && invDiff > 0.5 ? ['coa_1200'] : [],
  });

  // 8. In-Transit Stock & GL 1210 Parity
  const transitCostTotal = roundMoney(
    balances.reduce((s, b) => s + roundMoney(Number(b.inTransitQty || 0) * Number(b.avgUnitCost || 0)), 0)
  );
  const glTransitRow = tb.find((r) => r.accountCode === '1210');
  const glTransitBal = roundMoney(glTransitRow?.netBalance || 0);
  const transitDiff = roundMoney(Math.abs(glTransitBal - transitCostTotal));
  const staleStns = stns
    .filter((t) => !['confirmed_received', 'received', 'cancelled'].includes(t.status) && t.inTransitDispatched)
    .map((t) => t.id);
  invariants.push({
    id: 'inv_08',
    code: 'IN_TRANSIT_TRANSFER_PARITY',
    title: 'In-Transit Transfer Inventory vs. GL 1210 Control',
    status:
      transitDiff <= 0.5
        ? staleStns.length > 0
          ? 'WARNING'
          : 'PASS'
        : 'CRITICAL',
    summary:
      transitDiff <= 0.5
        ? `In-transit stock (${transitCostTotal.toFixed(2)}) matches GL 1210 (${glTransitBal.toFixed(2)}). ${staleStns.length} active transfer(s) currently in transit.`
        : `In-transit balance (${transitCostTotal.toFixed(2)}) diverges from GL 1210 (${glTransitBal.toFixed(2)}) by ${transitDiff.toFixed(2)}.`,
    affectedIds: transitDiff > 0.5 ? ['coa_1210', ...staleStns] : staleStns,
  });

  // 9 & 10. AR 1100 and AP 2010 Subledger Reconciliation
  const recon = reconcileArApSubledgersWithGl({
    coa,
    entries,
    lines,
    creditAccounts,
    suppliers,
  });
  invariants.push({
    id: 'inv_09',
    code: 'AR_SUBLEDGER_1100_PARITY',
    title: 'Customer Credit AR Subledger vs. GL 1100 Control',
    status: recon.arReconciled ? 'PASS' : 'CRITICAL',
    summary: recon.arReconciled
      ? `Customer AR subledger (${recon.arSubledgerTotal.toFixed(2)}) reconciles with GL 1100 (${recon.arGlControlBalance.toFixed(2)}).`
      : `AR discrepancy: subledger=${recon.arSubledgerTotal.toFixed(2)}, GL 1100=${recon.arGlControlBalance.toFixed(2)} (diff ${recon.arDifference.toFixed(2)}).`,
    affectedIds: recon.arReconciled ? [] : ['coa_1100'],
  });

  invariants.push({
    id: 'inv_10',
    code: 'AP_SUBLEDGER_2010_PARITY',
    title: 'Supplier Payable AP Subledger vs. GL 2010 Control',
    status: recon.apReconciled ? 'PASS' : 'CRITICAL',
    summary: recon.apReconciled
      ? `Supplier AP subledger (${recon.apSubledgerTotal.toFixed(2)}) reconciles with GL 2010 (${recon.apGlControlBalance.toFixed(2)}).`
      : `AP discrepancy: subledger=${recon.apSubledgerTotal.toFixed(2)}, GL 2010=${recon.apGlControlBalance.toFixed(2)} (diff ${recon.apDifference.toFixed(2)}).`,
    affectedIds: recon.apReconciled ? [] : ['coa_2010'],
  });

  // 11. Purchasing GRN <-> Duplicate Invoice / GRNI Guard
  const grnInvoiceCount = new Map<string, string[]>();
  for (const inv of supplierInvoices) {
    if (inv.status === 'voided' || !inv.grnId) continue;
    const list = grnInvoiceCount.get(inv.grnId) || [];
    list.push(inv.id);
    grnInvoiceCount.set(inv.grnId, list);
  }
  const dupGrnIds = Array.from(grnInvoiceCount.entries())
    .filter(([, ids]) => ids.length > 1)
    .flatMap(([, ids]) => ids);
  const invoicedGrns = new Set(grnInvoiceCount.keys());
  const uninvoicedGrnVal = roundMoney(
    grns
      .filter((g) => !invoicedGrns.has(g.id))
      .reduce((s, g) => s + Number(g.totalAcceptedAmount || 0), 0)
  );
  const glGrniBal = roundMoney(tb.find((r) => r.accountCode === '2020')?.netBalance || 0);
  invariants.push({
    id: 'inv_11',
    code: 'GRNI_AND_THREE_WAY_MATCH',
    title: 'Purchasing Duplicate GRN Bill & GRNI 2020 Check',
    status:
      dupGrnIds.length > 0
        ? 'CRITICAL'
        : Math.abs(glGrniBal - uninvoicedGrnVal) > 5
        ? 'WARNING'
        : 'PASS',
    summary:
      dupGrnIds.length > 0
        ? `${dupGrnIds.length} duplicate supplier invoice(s) bill the same GRN.`
        : `Zero duplicate GRN bills. Un-invoiced GRN accrual=${uninvoicedGrnVal.toFixed(2)}, GL 2020=${glGrniBal.toFixed(2)}.`,
    affectedIds: dupGrnIds,
  });

  // 12. Idempotency & Audit Void Compliance
  const stuckProcessing = idemKeys
    .filter((k) => (k.status as string) === 'processing')
    .map((k) => k.idempotencyKey);
  const dupJeIdem: string[] = [];
  const seenJeIdem = new Set<string>();
  for (const je of entries) {
    if (!je.idempotencyKey) continue;
    if (seenJeIdem.has(je.idempotencyKey)) dupJeIdem.push(je.id);
    seenJeIdem.add(je.idempotencyKey);
  }
  const unauditedVoids = sales
    .filter(
      (s) =>
        ((s as any).status === 'VOIDED' || s.paymentStatus === 'VOIDED') &&
        (!s.voidReason || s.voidReason.trim().length < 3)
    )
    .map((s) => s.id);
  const issueIds12 = [...stuckProcessing, ...dupJeIdem, ...unauditedVoids];
  invariants.push({
    id: 'inv_12',
    code: 'IDEMPOTENCY_AND_DUPLICATE_GUARDS',
    title: 'Idempotency Keys, Duplicate GL Prevention & Void Audit Compliance',
    status:
      dupJeIdem.length > 0 || unauditedVoids.length > 0
        ? 'CRITICAL'
        : stuckProcessing.length > 0
        ? 'WARNING'
        : 'PASS',
    summary:
      issueIds12.length === 0
        ? `All ${entries.length} journal entries have unique idempotency keys and zero stuck locks or unaudited voids.`
        : `${dupJeIdem.length} duplicate GL key(s), ${stuckProcessing.length} stuck lock(s), ${unauditedVoids.length} unaudited void(s).`,
    affectedIds: issueIds12.slice(0, 50),
  });

  const passedCount = invariants.filter((i) => i.status === 'PASS').length;
  const warningCount = invariants.filter((i) => i.status === 'WARNING').length;
  const criticalCount = invariants.filter((i) => i.status === 'CRITICAL').length;
  const overallStatus: IntegrityStatus =
    criticalCount > 0 ? 'CRITICAL' : warningCount > 0 ? 'WARNING' : 'PASS';

  return {
    checkedAt: new Date().toISOString(),
    overallStatus,
    passedCount,
    warningCount,
    criticalCount,
    invariants,
    summaryText: `${overallStatus}: ${passedCount}/12 invariants passed, ${warningCount} warnings, ${criticalCount} critical.`,
  };
}
