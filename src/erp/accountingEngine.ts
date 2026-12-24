import {
  AccountClassification,
  AccountControlType,
  BalanceSheetReport,
  CashTransaction,
  ChartOfAccount,
  Customer,
  CustomerCreditAccount,
  FiscalPeriod,
  IncomeStatementReport,
  JournalEntry,
  JournalLine,
  JournalSourceModule,
  ReturnExchangeRecord,
  SaleTransaction,
  SubledgerReconciliationReport,
  Supplier,
  SupplierInvoice,
  TailoringOrder,
  TrialBalanceRow,
} from '../types';

function roundMoney(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

export function buildDefaultChartOfAccounts(): ChartOfAccount[] {
  const defs: Array<{
    code: string;
    name: string;
    classification: AccountClassification;
    controlType: AccountControlType;
    isControlAccount?: boolean;
  }> = [
    { code: '1010', name: 'Cash on Hand (POS Register)', classification: 'asset', controlType: 'cash', isControlAccount: true },
    { code: '1020', name: 'Bank Accounts', classification: 'asset', controlType: 'bank', isControlAccount: true },
    { code: '1030', name: 'Cheques in Hand / Clearing', classification: 'asset', controlType: 'cheque_clearing' },
    { code: '1100', name: 'Accounts Receivable (AR Control)', classification: 'asset', controlType: 'ar', isControlAccount: true },
    { code: '1200', name: 'Inventory Asset', classification: 'asset', controlType: 'inventory', isControlAccount: true },
    { code: '1210', name: 'Inventory In Transit', classification: 'asset', controlType: 'inventory_in_transit' },
    { code: '1220', name: 'Tailoring Work-in-Progress', classification: 'asset', controlType: 'tailoring_wip' },
    { code: '1300', name: 'Input Tax / GST Recoverable', classification: 'asset', controlType: 'input_tax' },

    { code: '2010', name: 'Accounts Payable (AP Control)', classification: 'liability', controlType: 'ap', isControlAccount: true },
    { code: '2020', name: 'Goods Received Not Invoiced (GRNI)', classification: 'liability', controlType: 'grni', isControlAccount: true },
    { code: '2100', name: 'Customer Return Voucher Liability', classification: 'liability', controlType: 'voucher_liability' },
    { code: '2200', name: 'Sales Tax / GST Output Payable', classification: 'liability', controlType: 'output_tax', isControlAccount: true },

    { code: '3100', name: 'Retained Earnings', classification: 'equity', controlType: 'retained_earnings', isControlAccount: true },
    { code: '3999', name: 'Opening Balance Equity', classification: 'equity', controlType: 'opening_balance_equity' },

    { code: '4010', name: 'Retail Fabric & Garment Sales', classification: 'revenue', controlType: 'sales_revenue' },
    { code: '4020', name: 'Wholesale B2B Sales', classification: 'revenue', controlType: 'wholesale_revenue' },
    { code: '4030', name: 'Tailoring & Stitching Revenue', classification: 'revenue', controlType: 'tailoring_revenue' },
    { code: '4100', name: 'Sales Discounts (Contra Revenue)', classification: 'revenue', controlType: 'sales_discount' },
    { code: '4110', name: 'Sales Returns & Allowances (Contra Revenue)', classification: 'revenue', controlType: 'sales_return' },

    { code: '5010', name: 'Cost of Goods Sold (COGS)', classification: 'cogs', controlType: 'cogs' },
    { code: '5020', name: 'Tailoring Material & Job Cost', classification: 'cogs', controlType: 'tailoring_cost' },
    { code: '5100', name: 'Inventory Shrinkage & Damage Loss', classification: 'expense', controlType: 'shrinkage_damage' },
    { code: '6010', name: 'Operating & Petty Cash Expenses', classification: 'expense', controlType: 'operating_expense' },
  ];

  return defs.map((d) => {
    // Contra-revenue accounts 4100/4110 still carry normal debit balance cleanly in TB
    const isContraRev = d.code === '4100' || d.code === '4110';
    const normalBalance =
      d.classification === 'asset' || d.classification === 'cogs' || d.classification === 'expense' || isContraRev
        ? 'debit'
        : 'credit';
    return {
      id: `coa_${d.code}`,
      code: d.code,
      name: d.name,
      classification: d.classification,
      normalBalance,
      isControlAccount: Boolean(d.isControlAccount),
      controlType: d.controlType,
      isSystemLocked: true,
      active: true,
    };
  });
}

export function buildDefaultFiscalPeriod(dateIso: string = new Date().toISOString().slice(0, 10)): FiscalPeriod {
  const yearMonth = dateIso.slice(0, 7);
  const [yrStr, moStr] = yearMonth.split('-');
  const yr = Number(yrStr) || new Date().getFullYear();
  const mo = Number(moStr) || 1;
  const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
  const monthLabel = new Date(Date.UTC(yr, mo - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return {
    id: `fp_${yearMonth}`,
    code: yearMonth,
    name: monthLabel,
    startDate: `${yearMonth}-01`,
    endDate: `${yearMonth}-${String(lastDay).padStart(2, '0')}`,
    status: 'open',
  };
}

export function findAccountByControl(
  coa: ChartOfAccount[],
  controlType: AccountControlType
): ChartOfAccount {
  const found = coa.find((a) => a.controlType === controlType && a.active);
  if (!found) {
    throw new Error(`Chart of Accounts is missing active system account for "${controlType}".`);
  }
  return found;
}

export function validateJournalBalance(
  lines: Array<{ debit: number; credit: number }>
): { totalDebit: number; totalCredit: number; balanced: boolean } {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('A journal entry requires at least two balanced lines.');
  }
  let totalDebit = 0;
  let totalCredit = 0;
  for (const l of lines) {
    const dr = roundMoney(l.debit);
    const cr = roundMoney(l.credit);
    if (dr < 0 || cr < 0) {
      throw new Error('Journal line debit and credit amounts must be non-negative.');
    }
    if (dr > 0 && cr > 0) {
      throw new Error('A single journal line cannot contain both positive debit and positive credit.');
    }
    totalDebit = roundMoney(totalDebit + dr);
    totalCredit = roundMoney(totalCredit + cr);
  }
  if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new Error(
      `Double-entry balance error: Total Debits (${totalDebit.toFixed(2)}) must equal Total Credits (${totalCredit.toFixed(2)}).`
    );
  }
  return { totalDebit, totalCredit, balanced: true };
}

export interface JournalDraftLine {
  controlType?: AccountControlType;
  accountId?: string;
  debit?: number;
  credit?: number;
  locationId?: string;
  partyType?: 'customer' | 'supplier';
  partyId?: string;
  taxRateCode?: string;
  memo?: string;
}

export interface CreatePostedJournalInput {
  postingDate: string;
  locationId: string;
  sourceModule: JournalSourceModule;
  sourceDocumentId: string;
  sourceReference?: string;
  description: string;
  idempotencyKey: string;
  createdBy: string;
  lines: JournalDraftLine[];
  saleChannel?: 'RETAIL' | 'WHOLESALE' | 'UNKNOWN';
}

export interface PostedJournalBundle {
  entry: JournalEntry;
  lines: JournalLine[];
  isDuplicate?: boolean;
}

/**
 * Validates fiscal period, resolves accounts, enforces DR === CR, and constructs a balanced GL journal bundle.
 */
export function postBalancedJournalEntry(params: {
  coa: ChartOfAccount[];
  fiscalPeriods: FiscalPeriod[];
  existingEntries: JournalEntry[];
  input: CreatePostedJournalInput;
}): PostedJournalBundle {
  const { coa, fiscalPeriods, existingEntries, input } = params;

  // 1. Idempotency check
  const dup = existingEntries.find((e) => e.idempotencyKey === input.idempotencyKey);
  if (dup) {
    return { entry: dup, lines: [], isDuplicate: true };
  }

  // 2. Fiscal period gate
  const postingDate = input.postingDate.slice(0, 10);
  const period = fiscalPeriods.find(
    (fp) => postingDate >= fp.startDate && postingDate <= fp.endDate
  );
  if (period && period.status === 'closed') {
    throw new Error(
      `Posting blocked: Fiscal period "${period.name}" (${period.code}) is closed.`
    );
  }
  const fiscalPeriodId = period?.id || `fp_${postingDate.slice(0, 7)}`;

  // 3. Filter zero-amount lines & resolve ChartOfAccount metadata
  const nonZeroLines = input.lines.filter(
    (l) => roundMoney(l.debit || 0) > 0 || roundMoney(l.credit || 0) > 0
  );
  const entryId = `je_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const entryNumber = `JE-${postingDate.replace(/-/g, '')}-${String(
    existingEntries.length + 1
  ).padStart(5, '0')}`;

  const resolvedLines: JournalLine[] = nonZeroLines.map((draft, idx) => {
    const account = draft.accountId
      ? coa.find((a) => a.id === draft.accountId)
      : draft.controlType
      ? findAccountByControl(coa, draft.controlType)
      : undefined;
    if (!account) {
      throw new Error(`Unable to resolve Chart of Account for journal line #${idx + 1}.`);
    }
    return {
      id: `${entryId}_l${idx + 1}`,
      journalEntryId: entryId,
      lineNumber: idx + 1,
      accountId: account.id,
      accountCode: account.code,
      accountName: account.name,
      debit: roundMoney(draft.debit || 0),
      credit: roundMoney(draft.credit || 0),
      locationId: draft.locationId || input.locationId,
      ...(draft.partyType ? { partyType: draft.partyType } : {}),
      ...(draft.partyId ? { partyId: draft.partyId } : {}),
      ...(draft.taxRateCode ? { taxRateCode: draft.taxRateCode } : {}),
      ...(draft.memo ? { memo: draft.memo } : {}),
    };
  });

  const { totalDebit, totalCredit } = validateJournalBalance(resolvedLines);

  const entry: JournalEntry = {
    id: entryId,
    entryNumber,
    postingDate,
    fiscalPeriodId,
    locationId: input.locationId,
    sourceModule: input.sourceModule,
    sourceDocumentId: input.sourceDocumentId,
    sourceReference: input.sourceReference,
    description: input.description,
    status: 'posted',
    idempotencyKey: input.idempotencyKey,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
    totalDebit,
    totalCredit,
    linesCount: resolvedLines.length,
    ...(input.saleChannel ? { saleChannel: input.saleChannel } : {}),
  };

  return { entry, lines: resolvedLines };
}

/**
 * Generates journal draft lines for a completed POS Sale (including Cash, Bank/Card/UPI, Cheque, AR Credit, Voucher Redemption, Discount, Tax, and COGS/Inventory).
 */
export function buildPosSaleJournalInput(
  sale: SaleTransaction,
  totalCogs: number,
  createdBy: string
): CreatePostedJournalInput {
  const lines: JournalDraftLine[] = [];
  const loc = sale.locationId;
  const voucherUsed = roundMoney(sale.returnVoucherCreditUsed || 0);
  const cashNet = roundMoney(Math.max(0, (sale.payments?.cash || 0) - (sale.balanceGiven || 0)));
  const bankAmt = roundMoney((sale.payments?.card || 0) + (sale.payments?.upiOnline || 0));
  const chequeAmt = roundMoney(sale.payments?.cheque || 0);
  const creditAmt = roundMoney(sale.payments?.creditHandExchange || 0);

  if (cashNet > 0) {
    lines.push({ controlType: 'cash', debit: cashNet, locationId: loc, memo: `POS Cash ${sale.invoiceNumber}` });
  }
  if (bankAmt > 0) {
    lines.push({ controlType: 'bank', debit: bankAmt, locationId: loc, memo: `Card/UPI ${sale.invoiceNumber}` });
  }
  if (chequeAmt > 0) {
    lines.push({
      controlType: 'cheque_clearing',
      debit: chequeAmt,
      locationId: loc,
      partyType: sale.customerId ? 'customer' : undefined,
      partyId: sale.customerId,
      memo: `Cheque ${sale.payments?.chequeNumber || sale.invoiceNumber}`,
    });
  }
  if (creditAmt > 0) {
    lines.push({
      controlType: 'ar',
      debit: creditAmt,
      locationId: loc,
      partyType: 'customer',
      partyId: sale.customerId,
      memo: `Credit sale ${sale.invoiceNumber}`,
    });
  }
  if (voucherUsed > 0) {
    lines.push({
      controlType: 'voucher_liability',
      debit: voucherUsed,
      locationId: loc,
      memo: `Return voucher redeemed ${sale.invoiceNumber}`,
    });
  }

  // Reconcile net revenue + tax vs total debits
  const taxTotal = roundMoney(sale.taxTotal || 0);
  const totalTenderedAndCredits = roundMoney(cashNet + bankAmt + chequeAmt + creditAmt + voucherUsed);
  const discountGiven = roundMoney((sale.discountTotal || 0) + (sale.loyaltyDiscount || 0));

  // Gross revenue before discounts = totalTenderedAndCredits + discountGiven - taxTotal
  const netExTax = roundMoney(Math.max(0, totalTenderedAndCredits - taxTotal));
  const grossExTax = roundMoney(netExTax + discountGiven);

  if (discountGiven > 0) {
    lines.push({
      controlType: 'sales_discount',
      debit: discountGiven,
      locationId: loc,
      memo: `Discounts & loyalty ${sale.invoiceNumber}`,
    });
  }

  if (grossExTax > 0) {
    lines.push({
      controlType: 'sales_revenue',
      credit: grossExTax,
      locationId: loc,
      memo: `Sales ${sale.invoiceNumber}`,
    });
  }

  if (taxTotal > 0) {
    if (Array.isArray(sale.taxBreakdown) && sale.taxBreakdown.length > 0) {
      let taxSum = 0;
      sale.taxBreakdown.forEach((tb, idx) => {
        const amt =
          idx === sale.taxBreakdown.length - 1
            ? roundMoney(taxTotal - taxSum)
            : roundMoney(tb.taxAmount || 0);
        taxSum = roundMoney(taxSum + amt);
        if (amt > 0) {
          lines.push({
            controlType: 'output_tax',
            credit: amt,
            locationId: loc,
            taxRateCode: `${tb.taxRate}%`,
            memo: `Tax ${tb.taxRate}% on ${sale.invoiceNumber}`,
          });
        }
      });
    } else {
      lines.push({
        controlType: 'output_tax',
        credit: taxTotal,
        locationId: loc,
        memo: `Output Tax ${sale.invoiceNumber}`,
      });
    }
  }

  // Simultaneous COGS / Inventory Asset entry
  const cogsAmt = roundMoney(Math.max(0, totalCogs));
  if (cogsAmt > 0) {
    lines.push({ controlType: 'cogs', debit: cogsAmt, locationId: loc, memo: `COGS ${sale.invoiceNumber}` });
    lines.push({ controlType: 'inventory', credit: cogsAmt, locationId: loc, memo: `Inventory issue ${sale.invoiceNumber}` });
  }

  return {
    postingDate: (sale.date || new Date().toISOString()).slice(0, 10),
    locationId: loc,
    sourceModule: 'pos_sale',
    sourceDocumentId: sale.id,
    sourceReference: sale.invoiceNumber,
    description: `POS Sale ${sale.invoiceNumber} (${sale.customerName})`,
    idempotencyKey: sale.idempotencyKey || `je_sale_${sale.id}`,
    createdBy,
    lines,
    ...(sale.saleChannel ? { saleChannel: sale.saleChannel } : {}),
  };
}

/**
 * Generates exact reversing double-entry GL lines for a voided POS Sale
 * (reverses revenue, output tax, discounts, cash/bank/cheque/AR/voucher settlements, and COGS/Inventory).
 */
export function buildSaleVoidJournalInput(
  sale: SaleTransaction,
  createdBy: string,
  reason?: string
): CreatePostedJournalInput | null {
  const lines: JournalDraftLine[] = [];
  const loc = sale.locationId;
  const voucherUsed = roundMoney(sale.returnVoucherCreditUsed || 0);
  const cashNet = roundMoney(Math.max(0, (sale.payments?.cash || 0) - (sale.balanceGiven || 0)));
  const bankAmt = roundMoney((sale.payments?.card || 0) + (sale.payments?.upiOnline || 0));
  const chequeAmt = roundMoney(sale.payments?.cheque || 0);
  const creditAmt = roundMoney(sale.payments?.creditHandExchange || 0);

  const taxTotal = roundMoney(sale.taxTotal || 0);
  const totalTenderedAndCredits = roundMoney(cashNet + bankAmt + chequeAmt + creditAmt + voucherUsed);
  const discountGiven = roundMoney((sale.discountTotal || 0) + (sale.loyaltyDiscount || 0));
  const netExTax = roundMoney(Math.max(0, totalTenderedAndCredits - taxTotal));
  const grossExTax = roundMoney(netExTax + discountGiven);

  if (grossExTax > 0) {
    lines.push({
      controlType: 'sales_revenue',
      debit: grossExTax,
      locationId: loc,
      memo: `Void revenue ${sale.invoiceNumber}`,
    });
  }

  if (taxTotal > 0) {
    if (Array.isArray(sale.taxBreakdown) && sale.taxBreakdown.length > 0) {
      let taxSum = 0;
      sale.taxBreakdown.forEach((tb, idx) => {
        const amt =
          idx === sale.taxBreakdown.length - 1
            ? roundMoney(taxTotal - taxSum)
            : roundMoney(tb.taxAmount || 0);
        taxSum = roundMoney(taxSum + amt);
        if (amt > 0) {
          lines.push({
            controlType: 'output_tax',
            debit: amt,
            locationId: loc,
            taxRateCode: `${tb.taxRate}%`,
            memo: `Void tax ${tb.taxRate}% ${sale.invoiceNumber}`,
          });
        }
      });
    } else {
      lines.push({
        controlType: 'output_tax',
        debit: taxTotal,
        locationId: loc,
        memo: `Void tax ${sale.invoiceNumber}`,
      });
    }
  }

  if (discountGiven > 0) {
    lines.push({
      controlType: 'sales_discount',
      credit: discountGiven,
      locationId: loc,
      memo: `Void discount ${sale.invoiceNumber}`,
    });
  }
  if (cashNet > 0) {
    lines.push({
      controlType: 'cash',
      credit: cashNet,
      locationId: loc,
      memo: `Void cash ${sale.invoiceNumber}`,
    });
  }
  if (bankAmt > 0) {
    lines.push({
      controlType: 'bank',
      credit: bankAmt,
      locationId: loc,
      memo: `Void Card/UPI ${sale.invoiceNumber}`,
    });
  }
  if (chequeAmt > 0) {
    lines.push({
      controlType: 'cheque_clearing',
      credit: chequeAmt,
      locationId: loc,
      partyType: sale.customerId ? 'customer' : undefined,
      partyId: sale.customerId,
      memo: `Void cheque ${sale.invoiceNumber}`,
    });
  }
  if (creditAmt > 0) {
    lines.push({
      controlType: 'ar',
      credit: creditAmt,
      locationId: loc,
      partyType: 'customer',
      partyId: sale.customerId,
      memo: `Void AR credit ${sale.invoiceNumber}`,
    });
  }
  if (voucherUsed > 0) {
    lines.push({
      controlType: 'voucher_liability',
      credit: voucherUsed,
      locationId: loc,
      memo: `Restore voided voucher ${sale.invoiceNumber}`,
    });
  }

  const cogsAmt = roundMoney(Math.max(0, Number(sale.costOfGoodsSold || 0)));
  if (cogsAmt > 0) {
    lines.push({
      controlType: 'inventory',
      debit: cogsAmt,
      locationId: loc,
      memo: `Restock void inventory ${sale.invoiceNumber}`,
    });
    lines.push({
      controlType: 'cogs',
      credit: cogsAmt,
      locationId: loc,
      memo: `Void COGS reversal ${sale.invoiceNumber}`,
    });
  }

  if (lines.length < 2) {
    return null;
  }

  return {
    postingDate: new Date().toISOString().slice(0, 10),
    locationId: loc,
    sourceModule: 'sale_void',
    sourceDocumentId: sale.id,
    sourceReference: sale.invoiceNumber,
    description: `Void Sale ${sale.invoiceNumber}${reason ? ` — ${reason}` : ''}`,
    idempotencyKey: `je_void_${sale.id}`,
    createdBy,
    lines,
    ...(sale.saleChannel ? { saleChannel: sale.saleChannel } : {}),
  };
}

/**
 * Computes Trial Balance directly from posted journal_lines.
 */
export function computeTrialBalance(
  coa: ChartOfAccount[],
  entries: JournalEntry[],
  lines: JournalLine[],
  options: { locationId?: string; asOfDate?: string } = {}
): TrialBalanceRow[] {
  const validEntryIds = new Set(
    entries
      .filter((e) => {
        if (e.status !== 'posted') return false;
        if (options.asOfDate && e.postingDate > options.asOfDate) return false;
        return true;
      })
      .map((e) => e.id)
  );

  const totals = new Map<string, { dr: number; cr: number }>();
  for (const line of lines) {
    if (!validEntryIds.has(line.journalEntryId)) continue;
    if (options.locationId && options.locationId !== 'all' && line.locationId !== options.locationId) {
      continue;
    }
    const prev = totals.get(line.accountId) || { dr: 0, cr: 0 };
    prev.dr = roundMoney(prev.dr + Number(line.debit || 0));
    prev.cr = roundMoney(prev.cr + Number(line.credit || 0));
    totals.set(line.accountId, prev);
  }

  return coa
    .map((acc) => {
      const t = totals.get(acc.id) || { dr: 0, cr: 0 };
      const netBalance =
        acc.normalBalance === 'debit'
          ? roundMoney(t.dr - t.cr)
          : roundMoney(t.cr - t.dr);
      return {
        accountId: acc.id,
        accountCode: acc.code,
        accountName: acc.name,
        classification: acc.classification,
        totalDebit: t.dr,
        totalCredit: t.cr,
        netBalance,
      };
    })
    .filter((r) => Math.abs(r.totalDebit) > 0.001 || Math.abs(r.totalCredit) > 0.001)
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode));
}

/**
 * Generates Profit & Loss (Income Statement) strictly from GL journal_lines (never from raw POS arrays).
 */
export function computeIncomeStatementFromGl(
  coa: ChartOfAccount[],
  entries: JournalEntry[],
  lines: JournalLine[],
  options: { locationId?: string; fromDate?: string; toDate?: string } = {}
): IncomeStatementReport {
  const validEntryIds = new Set(
    entries
      .filter((e) => {
        if (e.status !== 'posted') return false;
        if (e.sourceModule === 'period_close') return false; // Closing entry zeroes accounts; report pre-close operating activity
        if (options.fromDate && e.postingDate < options.fromDate) return false;
        if (options.toDate && e.postingDate > options.toDate) return false;
        return true;
      })
      .map((e) => e.id)
  );

  const byAcc = new Map<string, number>();
  for (const line of lines) {
    if (!validEntryIds.has(line.journalEntryId)) continue;
    if (options.locationId && options.locationId !== 'all' && line.locationId !== options.locationId) {
      continue;
    }
    const acc = coa.find((a) => a.id === line.accountId);
    if (!acc) continue;
    if (!['revenue', 'cogs', 'expense'].includes(acc.classification)) continue;
    const prev = byAcc.get(acc.id) || 0;
    const delta =
      acc.normalBalance === 'credit'
        ? Number(line.credit || 0) - Number(line.debit || 0)
        : Number(line.debit || 0) - Number(line.credit || 0);
    byAcc.set(acc.id, roundMoney(prev + delta));
  }

  let grossRevenue = 0;
  let salesDiscounts = 0;
  let salesReturns = 0;
  let cogs = 0;
  let tailoringCost = 0;
  let shrinkageAndDamage = 0;
  let operatingExpenses = 0;

  const reportLines: IncomeStatementReport['lines'] = [];

  for (const acc of coa) {
    const amt = byAcc.get(acc.id) || 0;
    if (Math.abs(amt) < 0.001) continue;
    reportLines.push({
      accountCode: acc.code,
      accountName: acc.name,
      classification: acc.classification,
      amount: amt,
    });
    if (acc.controlType === 'sales_discount') {
      salesDiscounts = roundMoney(salesDiscounts + amt);
    } else if (acc.controlType === 'sales_return') {
      salesReturns = roundMoney(salesReturns + amt);
    } else if (acc.classification === 'revenue') {
      grossRevenue = roundMoney(grossRevenue + amt);
    } else if (acc.controlType === 'tailoring_cost') {
      tailoringCost = roundMoney(tailoringCost + amt);
    } else if (acc.classification === 'cogs') {
      cogs = roundMoney(cogs + amt);
    } else if (acc.controlType === 'shrinkage_damage') {
      shrinkageAndDamage = roundMoney(shrinkageAndDamage + amt);
    } else if (acc.classification === 'expense') {
      operatingExpenses = roundMoney(operatingExpenses + amt);
    }
  }

  const netRevenue = roundMoney(grossRevenue - salesDiscounts - salesReturns);
  const grossProfit = roundMoney(netRevenue - cogs - tailoringCost);
  const netProfit = roundMoney(grossProfit - shrinkageAndDamage - operatingExpenses);

  return {
    fromDate: options.fromDate,
    toDate: options.toDate,
    locationId: options.locationId || 'all',
    grossRevenue,
    salesDiscounts,
    salesReturns,
    netRevenue,
    cogs,
    tailoringCost,
    grossProfit,
    shrinkageAndDamage,
    operatingExpenses,
    netProfit,
    lines: reportLines,
  };
}

/**
 * Generates Balance Sheet strictly from GL Trial Balance + current period net profit.
 */
export function computeBalanceSheetFromGl(
  coa: ChartOfAccount[],
  entries: JournalEntry[],
  lines: JournalLine[],
  options: { locationId?: string; asOfDate?: string } = {}
): BalanceSheetReport {
  const tb = computeTrialBalance(coa, entries, lines, options);

  const assets: BalanceSheetReport['assets'] = [];
  const liabilities: BalanceSheetReport['liabilities'] = [];
  const equity: BalanceSheetReport['equity'] = [];

  let unclosedCredits = 0;
  let unclosedDebits = 0;

  for (const row of tb) {
    if (row.classification === 'asset') {
      assets.push({ accountCode: row.accountCode, accountName: row.accountName, balance: row.netBalance });
    } else if (row.classification === 'liability') {
      liabilities.push({ accountCode: row.accountCode, accountName: row.accountName, balance: row.netBalance });
    } else if (row.classification === 'equity') {
      equity.push({ accountCode: row.accountCode, accountName: row.accountName, balance: row.netBalance });
    } else if (['revenue', 'cogs', 'expense'].includes(row.classification)) {
      const acc = coa.find((a) => a.id === row.accountId);
      if (acc?.normalBalance === 'credit') {
        unclosedCredits = roundMoney(unclosedCredits + row.netBalance);
      } else {
        unclosedDebits = roundMoney(unclosedDebits + row.netBalance);
      }
    }
  }

  const unclosedNetProfit = roundMoney(unclosedCredits - unclosedDebits);
  const totalAssets = roundMoney(assets.reduce((s, x) => s + x.balance, 0));
  const totalLiabilities = roundMoney(liabilities.reduce((s, x) => s + x.balance, 0));
  const baseEquity = roundMoney(equity.reduce((s, x) => s + x.balance, 0));
  const totalEquity = roundMoney(baseEquity + unclosedNetProfit);

  return {
    asOfDate: options.asOfDate,
    locationId: options.locationId || 'all',
    assets,
    liabilities,
    equity,
    totalAssets,
    totalLiabilities,
    totalEquity,
    currentPeriodNetProfit: unclosedNetProfit,
    isBalanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) <= 0.05,
  };
}

/**
 * Closes a fiscal period by zeroing revenue/expense accounts into Retained Earnings (3100)
 * and locking the fiscal period against subsequent backdated postings.
 */
export function buildPeriodClosingJournalInput(params: {
  coa: ChartOfAccount[];
  entries: JournalEntry[];
  lines: JournalLine[];
  fiscalPeriod: FiscalPeriod;
  locationId: string;
  closedBy: string;
}): {
  journalInput: CreatePostedJournalInput | null;
  netProfitClosed: number;
} {
  const tb = computeTrialBalance(params.coa, params.entries, params.lines, {
    asOfDate: params.fiscalPeriod.endDate,
  });

  const closeLines: JournalDraftLine[] = [];
  let totalCreditOffsets = 0; // revenue balances being zeroed (DR)
  let totalDebitOffsets = 0; // cogs/expense/contra balances being zeroed (CR)

  for (const row of tb) {
    if (!['revenue', 'cogs', 'expense'].includes(row.classification)) continue;
    if (Math.abs(row.netBalance) < 0.01) continue;
    const acc = params.coa.find((a) => a.id === row.accountId);
    if (!acc) continue;

    if (acc.normalBalance === 'credit') {
      // Zero credit-normal revenue by debiting it
      closeLines.push({
        accountId: acc.id,
        debit: row.netBalance,
        locationId: params.locationId,
        memo: `Close ${acc.code} to Retained Earnings`,
      });
      totalCreditOffsets = roundMoney(totalCreditOffsets + row.netBalance);
    } else {
      // Zero debit-normal COGS/Expense/Contra-Revenue by crediting it
      closeLines.push({
        accountId: acc.id,
        credit: row.netBalance,
        locationId: params.locationId,
        memo: `Close ${acc.code} to Retained Earnings`,
      });
      totalDebitOffsets = roundMoney(totalDebitOffsets + row.netBalance);
    }
  }

  const netProfitClosed = roundMoney(totalCreditOffsets - totalDebitOffsets);
  if (closeLines.length === 0) {
    return { journalInput: null, netProfitClosed: 0 };
  }

  if (netProfitClosed > 0) {
    closeLines.push({
      controlType: 'retained_earnings',
      credit: netProfitClosed,
      locationId: params.locationId,
      memo: `Net profit transferred to Retained Earnings (${params.fiscalPeriod.code})`,
    });
  } else if (netProfitClosed < 0) {
    closeLines.push({
      controlType: 'retained_earnings',
      debit: Math.abs(netProfitClosed),
      locationId: params.locationId,
      memo: `Net loss transferred to Retained Earnings (${params.fiscalPeriod.code})`,
    });
  }

  return {
    journalInput: {
      postingDate: params.fiscalPeriod.endDate,
      locationId: params.locationId,
      sourceModule: 'period_close',
      sourceDocumentId: params.fiscalPeriod.id,
      sourceReference: params.fiscalPeriod.code,
      description: `Fiscal Period Close — ${params.fiscalPeriod.name}`,
      idempotencyKey: `je_close_${params.fiscalPeriod.id}`,
      createdBy: params.closedBy,
      lines: closeLines,
    },
    netProfitClosed,
  };
}

/**
 * Reconciles AR (Customer Credit) & AP (Supplier Payable) subledger sums against GL Control Accounts 1100 & 2010.
 */
export function reconcileArApSubledgersWithGl(params: {
  coa: ChartOfAccount[];
  entries: JournalEntry[];
  lines: JournalLine[];
  creditAccounts: CustomerCreditAccount[];
  customers?: Customer[];
  suppliers: Supplier[];
}): SubledgerReconciliationReport {
  const tb = computeTrialBalance(params.coa, params.entries, params.lines);
  const arRow = tb.find((r) => r.accountCode === '1100');
  const apRow = tb.find((r) => r.accountCode === '2010');

  const arGlControlBalance = roundMoney(arRow?.netBalance || 0);
  const apGlControlBalance = roundMoney(apRow?.netBalance || 0);

  // Sum customer AR across customerCreditAccounts (authoritative AR subledger)
  const arSubledgerTotal = roundMoney(
    params.creditAccounts.reduce((s, acc) => s + Number(acc.outstandingBalance || 0), 0)
  );
  const apSubledgerTotal = roundMoney(
    params.suppliers.reduce((s, sup) => s + Number(sup.outstandingPayable || 0), 0)
  );

  const arDifference = roundMoney(arGlControlBalance - arSubledgerTotal);
  const apDifference = roundMoney(apGlControlBalance - apSubledgerTotal);

  return {
    arSubledgerTotal,
    arGlControlBalance,
    arDifference,
    arReconciled: Math.abs(arDifference) <= 0.05,
    apSubledgerTotal,
    apGlControlBalance,
    apDifference,
    apReconciled: Math.abs(apDifference) <= 0.05,
  };
}

/**
 * Helper builders for remaining ERP events (Returns, Customer Payment, GRN, Supplier Invoice, Supplier Payment, Cash Expense, Transfer, Tailoring).
 */
export function buildReturnJournalInput(params: {
  ret: ReturnExchangeRecord;
  restockedCostTotal: number;
  taxReversedTotal: number;
  createdBy: string;
}): CreatePostedJournalInput {
  const { ret, restockedCostTotal, taxReversedTotal, createdBy } = params;
  const loc = ret.locationId;
  const refundAmt = roundMoney(ret.totalRefundValue || 0);
  const netReturnExTax = roundMoney(Math.max(0, refundAmt - taxReversedTotal));
  const lines: JournalDraftLine[] = [];

  if (netReturnExTax > 0) {
    lines.push({ controlType: 'sales_return', debit: netReturnExTax, locationId: loc, memo: `Return ${ret.returnNumber}` });
  }
  if (taxReversedTotal > 0) {
    lines.push({ controlType: 'output_tax', debit: taxReversedTotal, locationId: loc, memo: `Tax reversed ${ret.returnNumber}` });
  }

  if (ret.type === 'deferred_voucher' || ret.settlementMethod === 'return_voucher') {
    lines.push({ controlType: 'voucher_liability', credit: refundAmt, locationId: loc, memo: `Return voucher ${ret.returnNumber}` });
  } else if (ret.type === 'credit_adjustment' || ret.settlementMethod === 'store_credit') {
    lines.push({
      controlType: 'ar',
      credit: refundAmt,
      locationId: loc,
      partyType: 'customer',
      partyId: ret.customerId,
      memo: `AR credit note ${ret.returnNumber}`,
    });
  } else if (ret.settlementMethod === 'card' || ret.settlementMethod === 'upi') {
    lines.push({ controlType: 'bank', credit: refundAmt, locationId: loc, memo: `Bank refund ${ret.returnNumber}` });
  } else {
    lines.push({ controlType: 'cash', credit: refundAmt, locationId: loc, memo: `Cash refund ${ret.returnNumber}` });
  }

  if (restockedCostTotal > 0) {
    const cost = roundMoney(restockedCostTotal);
    lines.push({ controlType: 'inventory', debit: cost, locationId: loc, memo: `Restock return ${ret.returnNumber}` });
    lines.push({ controlType: 'cogs', credit: cost, locationId: loc, memo: `COGS reversal ${ret.returnNumber}` });
  }

  return {
    postingDate: (ret.date || new Date().toISOString()).slice(0, 10),
    locationId: loc,
    sourceModule: 'sale_return',
    sourceDocumentId: ret.id,
    sourceReference: ret.returnNumber,
    description: `Sales Return ${ret.returnNumber}`,
    idempotencyKey: `je_return_${ret.id}`,
    createdBy,
    lines,
    ...(ret.saleChannel ? { saleChannel: ret.saleChannel } : {}),
  };
}

export function buildCustomerPaymentJournalInput(params: {
  txId: string;
  customerId: string;
  customerName: string;
  locationId: string;
  date: string;
  amount: number;
  paymentMode: string;
  referenceNumber?: string;
  createdBy: string;
}): CreatePostedJournalInput {
  const amt = roundMoney(params.amount);
  const debitControl: AccountControlType =
    params.paymentMode === 'cheque'
      ? 'cheque_clearing'
      : params.paymentMode === 'cash'
      ? 'cash'
      : 'bank';
  return {
    postingDate: params.date.slice(0, 10),
    locationId: params.locationId,
    sourceModule: 'customer_payment',
    sourceDocumentId: params.txId,
    sourceReference: params.referenceNumber,
    description: `AR Payment from ${params.customerName}`,
    idempotencyKey: `je_ar_pay_${params.txId}`,
    createdBy: params.createdBy,
    lines: [
      { controlType: debitControl, debit: amt, locationId: params.locationId, memo: `Customer receipt ${params.referenceNumber || params.txId}` },
      { controlType: 'ar', credit: amt, locationId: params.locationId, partyType: 'customer', partyId: params.customerId, memo: `AR settlement ${params.customerName}` },
    ],
  };
}

export function buildGrnJournalInput(params: {
  grnId: string;
  grnNumber: string;
  supplierId: string;
  supplierName: string;
  locationId: string;
  date: string;
  acceptedAmount: number;
  createdBy: string;
}): CreatePostedJournalInput {
  const amt = roundMoney(params.acceptedAmount);
  return {
    postingDate: params.date.slice(0, 10),
    locationId: params.locationId,
    sourceModule: 'grn',
    sourceDocumentId: params.grnId,
    sourceReference: params.grnNumber,
    description: `GRN Inventory Receipt ${params.grnNumber} (${params.supplierName})`,
    idempotencyKey: `je_grn_${params.grnId}`,
    createdBy: params.createdBy,
    lines: [
      { controlType: 'inventory', debit: amt, locationId: params.locationId, memo: `Stock received ${params.grnNumber}` },
      { controlType: 'grni', credit: amt, locationId: params.locationId, partyType: 'supplier', partyId: params.supplierId, memo: `GRNI accrual ${params.grnNumber}` },
    ],
  };
}

export function buildSupplierInvoiceJournalInput(
  invoice: SupplierInvoice,
  createdBy: string
): CreatePostedJournalInput {
  const netSub = roundMoney(invoice.subtotal);
  const taxAmt = roundMoney(invoice.taxTotal);
  const grand = roundMoney(invoice.grandTotal);
  const lines: JournalDraftLine[] = [
    {
      controlType: invoice.grnId ? 'grni' : 'inventory',
      debit: netSub,
      locationId: invoice.locationId,
      partyType: 'supplier',
      partyId: invoice.supplierId,
      memo: `Supplier bill ${invoice.supplierBillNumber}`,
    },
  ];
  if (taxAmt > 0) {
    lines.push({
      controlType: 'input_tax',
      debit: taxAmt,
      locationId: invoice.locationId,
      memo: `Input tax ${invoice.supplierBillNumber}`,
    });
  }
  lines.push({
    controlType: 'ap',
    credit: grand,
    locationId: invoice.locationId,
    partyType: 'supplier',
    partyId: invoice.supplierId,
    memo: `AP Bill ${invoice.invoiceNumber} (${invoice.supplierName})`,
  });

  return {
    postingDate: invoice.invoiceDate.slice(0, 10),
    locationId: invoice.locationId,
    sourceModule: 'supplier_invoice',
    sourceDocumentId: invoice.id,
    sourceReference: invoice.invoiceNumber,
    description: `Supplier Invoice ${invoice.invoiceNumber} — ${invoice.supplierName}`,
    idempotencyKey: `je_sup_inv_${invoice.id}`,
    createdBy,
    lines,
  };
}

export function buildSupplierPaymentJournalInput(params: {
  txId: string;
  supplierId: string;
  supplierName: string;
  locationId: string;
  date: string;
  amount: number;
  paymentMethod: string;
  referenceNumber?: string;
  createdBy: string;
}): CreatePostedJournalInput {
  const amt = roundMoney(params.amount);
  const creditControl: AccountControlType =
    params.paymentMethod === 'cheque'
      ? 'cheque_clearing'
      : params.paymentMethod === 'cash'
      ? 'cash'
      : 'bank';
  return {
    postingDate: params.date.slice(0, 10),
    locationId: params.locationId,
    sourceModule: 'supplier_payment',
    sourceDocumentId: params.txId,
    sourceReference: params.referenceNumber,
    description: `Supplier Payment to ${params.supplierName}`,
    idempotencyKey: `je_ap_pay_${params.txId}`,
    createdBy: params.createdBy,
    lines: [
      { controlType: 'ap', debit: amt, locationId: params.locationId, partyType: 'supplier', partyId: params.supplierId, memo: `AP payment ${params.referenceNumber || params.txId}` },
      { controlType: creditControl, credit: amt, locationId: params.locationId, memo: `Disbursement ${params.paymentMethod}` },
    ],
  };
}

export function buildCashExpenseJournalInput(
  tx: CashTransaction,
  createdBy: string
): CreatePostedJournalInput {
  const amt = roundMoney(tx.amount);
  const creditSource: AccountControlType = tx.fromType === 'bank' ? 'bank' : 'cash';
  return {
    postingDate: (tx.date || new Date().toISOString()).slice(0, 10),
    locationId: tx.locationId,
    sourceModule: 'cash_expense',
    sourceDocumentId: tx.id,
    sourceReference: tx.referenceId,
    description: `${tx.category}: ${tx.description}`,
    idempotencyKey: `je_cash_exp_${tx.id}`,
    createdBy,
    lines: [
      { controlType: 'operating_expense', debit: amt, locationId: tx.locationId, memo: tx.description },
      { controlType: creditSource, credit: amt, locationId: tx.locationId, memo: `Cash out ${tx.id}` },
    ],
  };
}

export function buildStockTransferDispatchJournalInput(params: {
  stnId: string;
  stnNumber: string;
  fromLocationId: string;
  date: string;
  totalTransferCost: number;
  createdBy: string;
}): CreatePostedJournalInput {
  const cost = roundMoney(params.totalTransferCost);
  return {
    postingDate: params.date.slice(0, 10),
    locationId: params.fromLocationId,
    sourceModule: 'stock_transfer_out',
    sourceDocumentId: params.stnId,
    sourceReference: params.stnNumber,
    description: `STN Dispatch ${params.stnNumber} to In-Transit`,
    idempotencyKey: `je_stn_out_${params.stnId}`,
    createdBy: params.createdBy,
    lines: [
      { controlType: 'inventory_in_transit', debit: cost, locationId: params.fromLocationId, memo: `In-Transit ${params.stnNumber}` },
      { controlType: 'inventory', credit: cost, locationId: params.fromLocationId, memo: `Dispatched ${params.stnNumber}` },
    ],
  };
}

export function buildStockTransferReceiptJournalInput(params: {
  stnId: string;
  stnNumber: string;
  fromLocationId: string;
  toLocationId: string;
  date: string;
  receivedCost: number;
  shortageLossCost: number;
  createdBy: string;
}): CreatePostedJournalInput {
  const receivedCost = roundMoney(params.receivedCost);
  const lossCost = roundMoney(params.shortageLossCost);
  const totalOutOfTransit = roundMoney(receivedCost + lossCost);
  const lines: JournalDraftLine[] = [];
  if (receivedCost > 0) {
    lines.push({ controlType: 'inventory', debit: receivedCost, locationId: params.toLocationId, memo: `Received ${params.stnNumber}` });
  }
  if (lossCost > 0) {
    lines.push({ controlType: 'shrinkage_damage', debit: lossCost, locationId: params.toLocationId, memo: `Transit shortage ${params.stnNumber}` });
  }
  lines.push({ controlType: 'inventory_in_transit', credit: totalOutOfTransit, locationId: params.fromLocationId, memo: `Clear transit ${params.stnNumber}` });

  return {
    postingDate: params.date.slice(0, 10),
    locationId: params.toLocationId,
    sourceModule: 'stock_transfer_in',
    sourceDocumentId: params.stnId,
    sourceReference: params.stnNumber,
    description: `STN Receipt Confirmed ${params.stnNumber}`,
    idempotencyKey: `je_stn_in_${params.stnId}`,
    createdBy: params.createdBy,
    lines,
  };
}

export function buildTailoringConsumptionJournalInput(params: {
  order: TailoringOrder;
  materialCost: number;
  createdBy: string;
}): CreatePostedJournalInput {
  const cost = roundMoney(params.materialCost);
  return {
    postingDate: (params.order.bookingDate || new Date().toISOString()).slice(0, 10),
    locationId: params.order.locationId,
    sourceModule: 'tailoring_consumption',
    sourceDocumentId: params.order.id,
    sourceReference: params.order.orderNumber,
    description: `Tailoring Cloth Consumption ${params.order.orderNumber}`,
    idempotencyKey: `je_tlr_cons_${params.order.id}`,
    createdBy: params.createdBy,
    lines: [
      { controlType: 'tailoring_wip', debit: cost, locationId: params.order.locationId, memo: `Fabric issued to ${params.order.orderNumber}` },
      { controlType: 'inventory', credit: cost, locationId: params.order.locationId, memo: `Fabric consumed ${params.order.orderNumber}` },
    ],
  };
}
