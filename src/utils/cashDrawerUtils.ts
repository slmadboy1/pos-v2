import { CashTransaction, PosShift } from '../types';

export const GLOBAL_LOCATION_ID = 'all';

/**
 * Computes raw physical cash drawer balance from cashTransactions alone
 * for a single branch location or across all locations ('all').
 * Excludes bank-sourced or bank-destined entries that do not touch physical cash drawers.
 */
function computeTxOnlyCashBalance(
  cashTransactions: CashTransaction[],
  locationId: string
): number {
  let balance = 0;
  const scoped =
    locationId === GLOBAL_LOCATION_ID
      ? cashTransactions
      : cashTransactions.filter((t) => t.locationId === locationId);

  scoped.forEach((t) => {
    const amt = Number(t.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) return;
    if (t.type === 'cash_in') {
      if (t.toType !== 'bank') balance += amt;
    } else {
      if (t.fromType !== 'bank') balance -= amt;
    }
  });

  return Math.max(0, Number(balance.toFixed(2)));
}

/**
 * Computes the physical cash drawer balance for a specific branch location,
 * or across all branches when locationId === GLOBAL_LOCATION_ID ('all').
 * Includes any active open-shift opening float that is not yet reflected
 * as a Cash Flow transaction (preventing false zero-cash blocks when a shift
 * starts with cash in the drawer).
 */
export function computeCashRegisterBalance(
  cashTransactions: CashTransaction[],
  locationId: string,
  shifts: PosShift[] = []
): number {
  let balance = computeTxOnlyCashBalance(cashTransactions, locationId);

  if (Array.isArray(shifts) && shifts.length > 0) {
    const openShifts = shifts.filter(
      (s) =>
        s &&
        s.status === 'open' &&
        (Number(s.openingFloat) || 0) > 0 &&
        (locationId === GLOBAL_LOCATION_ID || s.locationId === locationId)
    );

    openShifts.forEach((shift) => {
      const floatAmt = Number(shift.openingFloat) || 0;
      const hasShiftFloatTx = cashTransactions.some(
        (t) => t.referenceId === shift.id && t.type === 'cash_in'
      );
      if (hasShiftFloatTx) return;

      if (shift.floatSource !== 'carried_from_previous') {
        balance += floatAmt;
      } else {
        // Legacy carried shift float may not have a prior cash_in ledger entry
        const branchTxBalance = computeTxOnlyCashBalance(cashTransactions, shift.locationId);
        if (branchTxBalance < floatAmt) {
          balance += floatAmt - branchTxBalance;
        }
      }
    });
  }

  return Math.max(0, Number(balance.toFixed(2)));
}

export interface CashOutValidationResult {
  allowed: boolean;
  available: number;
  requested: number;
  shortfall: number;
  message?: string;
}

/**
 * Checks whether a cash drawer outflow can be covered by the branch's physical cash balance.
 * Transactions funded directly from a bank account (fromType === 'bank') or non-cash methods bypass the drawer check.
 */
export function validateCashDrawerOutflow(params: {
  amount: number;
  locationId: string;
  cashTransactions: CashTransaction[];
  shifts?: PosShift[];
  fromType?: CashTransaction['fromType'];
  paymentMethod?: string;
  locationName?: string;
  currencySymbol?: string;
}): CashOutValidationResult {
  const requested = Number(params.amount || 0);
  const available = computeCashRegisterBalance(
    params.cashTransactions,
    params.locationId,
    params.shifts
  );

  if (!Number.isFinite(requested) || requested <= 0) {
    return {
      allowed: false,
      available,
      requested: 0,
      shortfall: 0,
      message: 'Disbursement amount must be greater than zero.',
    };
  }

  // Direct bank / card / cheque / credit outflows do not withdraw from the physical cash drawer
  if (params.fromType === 'bank') {
    return { allowed: true, available, requested, shortfall: 0 };
  }
  const nonDrawerMethods = new Set(['bank_transfer', 'cheque', 'card', 'upi', 'store_credit']);
  if (params.paymentMethod && nonDrawerMethods.has(params.paymentMethod)) {
    return { allowed: true, available, requested, shortfall: 0 };
  }

  if (requested > available + 0.009) {
    const shortfall = Number((requested - available).toFixed(2));
    const sym = params.currencySymbol || 'Rs';
    const branchLabel = params.locationName ? ` at ${params.locationName}` : '';
    return {
      allowed: false,
      available,
      requested,
      shortfall,
      message: `Insufficient cash in drawer${branchLabel}. Available: ${sym} ${available.toFixed(2)}, Required: ${sym} ${requested.toFixed(2)} (Shortfall: ${sym} ${shortfall.toFixed(2)}).`,
    };
  }

  return { allowed: true, available, requested, shortfall: 0 };
}

