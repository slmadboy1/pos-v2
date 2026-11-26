import { SaleTransaction, ReturnExchangeRecord } from '../types';

export interface AuthoritativeTaxLineInput {
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRatePercent: number;
  taxInclusivePricing?: boolean;
  isTaxEnabled?: boolean;
}

export interface AuthoritativeTaxLineResult {
  grossLineAmount: number;
  netTaxableAmount: number;
  taxAmount: number;
  lineTotal: number;
  effectiveTaxRate: number;
}

export interface AuthoritativeTaxSlabSummary {
  taxRate: number;
  label: string;
  taxableAmount: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  transactionCount: number;
}

export interface AuthoritativeTaxSchedule {
  totalTaxableAmount: number;
  totalOutputTax: number;
  totalReturnTaxAdjustment: number;
  netTaxLiabilityToRemit: number;
  slabs: AuthoritativeTaxSlabSummary[];
}

function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Single authoritative tax calculator for line items across POS, Returns, Wholesale, Purchasing, and Accounting.
 */
export function computeAuthoritativeLineTax(input: AuthoritativeTaxLineInput): AuthoritativeTaxLineResult {
  const qty = Math.abs(Number(input.quantity || 0));
  const unitPrice = Math.max(0, Number(input.unitPrice || 0));
  const discount = Math.max(0, Number(input.discountAmount || 0));
  const gross = roundMoney(qty * unitPrice);
  const netAfterDiscount = Math.max(0, roundMoney(gross - discount));
  const rate = input.isTaxEnabled === false ? 0 : Math.max(0, Number(input.taxRatePercent || 0));

  if (rate <= 0 || netAfterDiscount <= 0) {
    return {
      grossLineAmount: gross,
      netTaxableAmount: netAfterDiscount,
      taxAmount: 0,
      lineTotal: netAfterDiscount,
      effectiveTaxRate: 0,
    };
  }

  if (input.taxInclusivePricing) {
    const taxable = roundMoney(netAfterDiscount / (1 + rate / 100));
    const tax = roundMoney(netAfterDiscount - taxable);
    return {
      grossLineAmount: gross,
      netTaxableAmount: taxable,
      taxAmount: tax,
      lineTotal: netAfterDiscount,
      effectiveTaxRate: rate,
    };
  }

  const tax = roundMoney((netAfterDiscount * rate) / 100);
  return {
    grossLineAmount: gross,
    netTaxableAmount: netAfterDiscount,
    taxAmount: tax,
    lineTotal: roundMoney(netAfterDiscount + tax),
    effectiveTaxRate: rate,
  };
}

/**
 * Builds persisted taxBreakdown buckets from invoice line items so POS, GL, and Reporting use identical numbers.
 */
export function buildSaleTaxBreakdownFromLines(
  lines: Array<{
    taxRate: number;
    taxableAmount: number;
    taxAmount: number;
  }>
): Array<{ taxRate: number; taxableAmount: number; taxAmount: number }> {
  const map = new Map<number, { taxRate: number; taxableAmount: number; taxAmount: number }>();
  for (const line of lines) {
    const rate = Number(line.taxRate || 0);
    const existing = map.get(rate) || { taxRate: rate, taxableAmount: 0, taxAmount: 0 };
    existing.taxableAmount = roundMoney(existing.taxableAmount + Number(line.taxableAmount || 0));
    existing.taxAmount = roundMoney(existing.taxAmount + Number(line.taxAmount || 0));
    map.set(rate, existing);
  }
  return Array.from(map.values()).sort((a, b) => a.taxRate - b.taxRate);
}

/**
 * Authoritative statutory tax aggregation built strictly from persisted sale/return tax lines
 * (replaces legacy hardcoded 45%/55% revenue guesses).
 */
export function aggregateAuthoritativeTaxSchedule(
  sales: SaleTransaction[],
  returns: ReturnExchangeRecord[] = [],
  locationId: string = 'all'
): AuthoritativeTaxSchedule {
  const slabMap = new Map<number, AuthoritativeTaxSlabSummary>();
  let totalReturnTaxAdjustment = 0;

  const ensureSlab = (rate: number): AuthoritativeTaxSlabSummary => {
    const normalizedRate = roundMoney(rate);
    const existing = slabMap.get(normalizedRate);
    if (existing) return existing;
    const created: AuthoritativeTaxSlabSummary = {
      taxRate: normalizedRate,
      label: normalizedRate === 0 ? 'Exempt / 0% Tax' : `Tax Slab ${normalizedRate}%`,
      taxableAmount: 0,
      taxAmount: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      transactionCount: 0,
    };
    slabMap.set(normalizedRate, created);
    return created;
  };

  for (const sale of sales) {
    if (!sale || sale.status === 'VOIDED' || (sale.paymentStatus as string) === 'VOIDED') continue;
    if (locationId !== 'all' && sale.locationId !== locationId) continue;

    if (Array.isArray(sale.taxBreakdown) && sale.taxBreakdown.length > 0) {
      for (const tb of sale.taxBreakdown) {
        const rate = Number(tb.taxRate || 0);
        const slab = ensureSlab(rate);
        const taxable = Number(tb.taxableAmount || 0);
        const tax = Number(tb.taxAmount || 0);
        slab.taxableAmount = roundMoney(slab.taxableAmount + taxable);
        slab.taxAmount = roundMoney(slab.taxAmount + tax);
        slab.cgstAmount = roundMoney(slab.taxAmount / 2);
        slab.sgstAmount = roundMoney(slab.taxAmount - slab.cgstAmount);
        slab.transactionCount += 1;
      }
      continue;
    }

    // Fallback to stored invoice item tax rates if legacy invoice lacked taxBreakdown array
    if (Array.isArray(sale.items) && sale.items.length > 0 && sale.isTaxEnabled !== false) {
      const derivedLines = sale.items.map((item) => {
        const sign = item.isReturn ? -1 : 1;
        const rate = Number(item.taxRatePercent ?? item.fabric?.taxRatePercent ?? 0);
        const lineCalc = computeAuthoritativeLineTax({
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountAmount: (item.discountAmount || 0) + (item.allocatedAdditionalDiscount || 0),
          taxRatePercent: rate,
          isTaxEnabled: (Number(sale.taxTotal || 0) > 0 || rate > 0) && sale.isTaxEnabled !== false,
        });
        return {
          taxRate: rate,
          taxableAmount: sign * lineCalc.netTaxableAmount,
          taxAmount: sign * (Number(sale.taxTotal || 0) > 0 ? lineCalc.taxAmount : 0),
        };
      });
      for (const dl of buildSaleTaxBreakdownFromLines(derivedLines)) {
        const slab = ensureSlab(dl.taxRate);
        slab.taxableAmount = roundMoney(slab.taxableAmount + dl.taxableAmount);
        slab.taxAmount = roundMoney(slab.taxAmount + dl.taxAmount);
        slab.cgstAmount = roundMoney(slab.taxAmount / 2);
        slab.sgstAmount = roundMoney(slab.taxAmount - slab.cgstAmount);
        slab.transactionCount += 1;
      }
    }
  }

  for (const ret of returns) {
    if (!ret) continue;
    if (locationId !== 'all' && ret.locationId !== locationId) continue;
    // Standalone returns reverse proportional output tax where original items exist
    const retItems = ret.returnedItems || [];
    for (const ri of retItems) {
      const rate = Number((ri as any).taxRatePercent ?? 0);
      if (rate <= 0) continue;
      const calc = computeAuthoritativeLineTax({
        quantity: ri.quantity,
        unitPrice: ri.unitPrice,
        taxRatePercent: rate,
        taxInclusivePricing: true,
        isTaxEnabled: true,
      });
      const slab = ensureSlab(rate);
      slab.taxableAmount = roundMoney(slab.taxableAmount - calc.netTaxableAmount);
      slab.taxAmount = roundMoney(slab.taxAmount - calc.taxAmount);
      slab.cgstAmount = roundMoney(slab.taxAmount / 2);
      slab.sgstAmount = roundMoney(slab.taxAmount - slab.cgstAmount);
      totalReturnTaxAdjustment = roundMoney(totalReturnTaxAdjustment + calc.taxAmount);
    }
  }

  const slabs = Array.from(slabMap.values()).sort((a, b) => a.taxRate - b.taxRate);
  const totalTaxableAmount = roundMoney(slabs.reduce((s, x) => s + x.taxableAmount, 0));
  const totalOutputTax = roundMoney(slabs.reduce((s, x) => s + x.taxAmount, 0));

  return {
    totalTaxableAmount,
    totalOutputTax,
    totalReturnTaxAdjustment,
    netTaxLiabilityToRemit: Math.max(0, roundMoney(totalOutputTax)),
    slabs,
  };
}
