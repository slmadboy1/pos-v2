import { SaleTransaction, FabricItem, CashTransaction, StaffUser, StoreSettings } from '../types';

/**
 * Deterministic hash-based visibility checker for Dummy Admin.
 * Calculates whether a specific entity should be visible to a dummy admin based on configured percentage.
 * Default is 45-50% (showing proportional share).
 * Real records are NEVER modified or deleted in storage/Firestore; this only controls presentation.
 */
export function isItemVisibleToDummyAdmin(
  entityId: string,
  percentage: number = 45
): boolean {
  if (!entityId) return false;

  // Simple string hash
  let hash = 5381;
  for (let i = 0; i < entityId.length; i++) {
    hash = (hash * 33) ^ entityId.charCodeAt(i);
    hash |= 0;
  }

  const score = Math.abs(hash) % 100;
  return score < percentage;
}

export function isSaleVisibleToDummyAdmin(
  saleIdOrInvoice: string,
  percentage: number = 45
): boolean {
  return isItemVisibleToDummyAdmin(saleIdOrInvoice, percentage);
}

/**
 * Determines whether the active logged-in user is operating under Dummy Admin mode.
 */
export function checkIsDummyAdmin(
  user?: StaffUser | null,
  settings?: StoreSettings | null
): boolean {
  if (!user) return false;
  if (user.isDummyAdmin) return true;

  const dummySettings = settings?.dummyAdminSettings;
  if (dummySettings?.enabled && dummySettings.username) {
    if (user.username && user.username.trim().toLowerCase() === dummySettings.username.trim().toLowerCase()) {
      return true;
    }
  }

  return false;
}

/**
 * Filters a list of sales for a dummy admin, guaranteeing deterministic results.
 * Real sales records are never deleted or modified; this only controls presentation.
 */
export function filterSalesForUser(
  sales: SaleTransaction[],
  user?: StaffUser | null,
  settings?: StoreSettings | null
): SaleTransaction[] {
  if (!checkIsDummyAdmin(user, settings)) {
    return sales;
  }

  const percentage = settings?.dummyAdminSettings?.salesVisibilityPercentage ?? 45;
  return sales.filter((sale) => isItemVisibleToDummyAdmin(sale.invoiceNumber || sale.id, percentage));
}

/**
 * Filters a list of inventory fabrics for a dummy admin deterministically.
 * Underlying inventory and stock remain completely intact in the database.
 */
export function filterFabricsForUser(
  fabrics: FabricItem[],
  user?: StaffUser | null,
  settings?: StoreSettings | null
): FabricItem[] {
  if (!checkIsDummyAdmin(user, settings)) {
    return fabrics;
  }

  const percentage = settings?.dummyAdminSettings?.salesVisibilityPercentage ?? 50;
  return fabrics.filter((fabric) => isItemVisibleToDummyAdmin(fabric.code || fabric.id || fabric.barcode, percentage));
}

/**
 * Filters cash transactions for a dummy admin deterministically.
 */
export function filterCashTransactionsForUser(
  transactions: CashTransaction[],
  user?: StaffUser | null,
  settings?: StoreSettings | null
): CashTransaction[] {
  if (!checkIsDummyAdmin(user, settings)) {
    return transactions;
  }

  const percentage = settings?.dummyAdminSettings?.salesVisibilityPercentage ?? 50;
  return transactions.filter((tx) => isItemVisibleToDummyAdmin(tx.id || tx.description, percentage));
}
