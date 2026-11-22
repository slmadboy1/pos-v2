import { describe, it, expect } from 'vitest';
import {
  normalizeProductDateInput,
  getProductExpiryStatus,
} from '../utils/productInventoryUtils';
import {
  computeDashboardOperationalAlerts,
  buildSystemAlertFromOperationalAlert,
  getAlertCategoryLabel,
} from '../utils/dashboardAlertsUtils';
import { sanitizeFabricItem } from '../utils/dbSchemaMigrator';
import { DEFAULT_ROLE_MODULE_FEATURES } from '../data/moduleFeatures';
import { INITIAL_STORE_SETTINGS } from '../data/initialData';
import { FabricItem, Location } from '../types';

const TEST_LOCATIONS: Location[] = [
  {
    id: 'loc_1',
    name: 'Main Store',
    code: 'MS-01',
    type: 'showroom',
    address: '',
    phone: '',
    taxNumber: '',
  },
];

function makeProduct(overrides: Partial<FabricItem>): FabricItem {
  return {
    id: 'fab_pack_1',
    code: 'DP-100',
    barcode: '8901111222233',
    name: 'Baby Soft Diapers L (48 Packs)',
    category: 'Baby Care',
    weave: 'Packaged',
    color: 'White',
    colorHex: '#ffffff',
    widthInches: 0,
    gsm: 0,
    rollId: '',
    batchNumber: 'BATCH-D01',
    unit: 'pieces',
    productType: 'ready_made',
    stockByLocation: { loc_1: 12 },
    costPrice: 1200,
    retailPrice: 1650,
    wholesalePrice: 1450,
    minWholesaleQty: 5,
    minStockAlert: 3,
    taxRatePercent: 5,
    hsnCode: '9619',
    featuredImage: '',
    description: 'Diaper retail pack',
    addedDate: '2026-01-01',
    ...overrides,
  };
}

describe('Product MFD / EXP & Shelf-Life Expiry Alert Engine', () => {
  it('normalizes valid YYYY-MM-DD, YYYY/MM/DD, and DD/MM/YYYY dates and rejects invalid calendar dates', () => {
    expect(normalizeProductDateInput('2026-05-09')).toBe('2026-05-09');
    expect(normalizeProductDateInput('2026/5/9')).toBe('2026-05-09');
    expect(normalizeProductDateInput('09/05/2027')).toBe('2027-05-09');
    expect(normalizeProductDateInput('15-11-2026')).toBe('2026-11-15');
    expect(normalizeProductDateInput('2026-02-30')).toBeUndefined();
    expect(normalizeProductDateInput('')).toBeUndefined();
    expect(normalizeProductDateInput('not-a-date')).toBeUndefined();
  });

  it('classifies expiry status across expired, expiring_soon, fresh, and none', () => {
    const ref = new Date(2026, 10, 10); // Nov 10 2026
    expect(getProductExpiryStatus(undefined, 30, ref)).toEqual({
      status: 'none',
      daysRemaining: null,
    });

    const expiredYesterday = getProductExpiryStatus('2026-11-09', 30, ref);
    expect(expiredYesterday.status).toBe('expired');
    expect(expiredYesterday.daysRemaining).toBe(-1);

    const expiringIn5Days = getProductExpiryStatus('2026-11-15', 30, ref);
    expect(expiringIn5Days.status).toBe('expiring_soon');
    expect(expiringIn5Days.daysRemaining).toBe(5);

    const freshIn90Days = getProductExpiryStatus('2027-02-10', 30, ref);
    expect(freshIn90Days.status).toBe('fresh');
    expect(freshIn90Days.daysRemaining).toBeGreaterThan(30);
  });

  it('sanitizes and normalizes mfdDate & expiryDate inside sanitizeFabricItem', () => {
    const clean = sanitizeFabricItem({
      id: 'fab_x',
      name: 'Comfort Diapers',
      mfdDate: '01/03/2026',
      expiryDate: '2027/03/01',
    });
    expect(clean.mfdDate).toBe('2026-03-01');
    expect(clean.expiryDate).toBe('2027-03-01');

    const bad = sanitizeFabricItem({
      id: 'fab_y',
      name: 'Invalid Dates Item',
      mfdDate: '2026-02-30',
      expiryDate: 'garbage',
    });
    expect(bad.mfdDate).toBeUndefined();
    expect(bad.expiryDate).toBeUndefined();
  });

  it('generates critical/warning/upcoming product_expiry alerts for stocked items and respects lookahead & cleared/resolved suppression', () => {
    const ref = new Date(2026, 10, 10); // Nov 10 2026

    const expiredDiaper = makeProduct({
      id: 'dp_expired',
      code: 'DP-EXP',
      name: 'Expired Diaper Pack',
      mfdDate: '2025-11-01',
      expiryDate: '2026-11-05', // -5 days
      stockByLocation: { loc_1: 6 },
    });
    const urgentDiaper = makeProduct({
      id: 'dp_urgent',
      code: 'DP-URG',
      name: 'Urgent Diaper Pack',
      expiryDate: '2026-11-14', // +4 days
      stockByLocation: { loc_1: 8 },
    });
    const upcomingDiaper = makeProduct({
      id: 'dp_upcoming',
      code: 'DP-UP',
      name: 'Upcoming Diaper Pack',
      expiryDate: '2026-11-30', // +20 days
      stockByLocation: { loc_1: 10 },
    });
    const zeroStockExpired = makeProduct({
      id: 'dp_empty',
      code: 'DP-EMPTY',
      name: 'Out of Stock Expired',
      expiryDate: '2026-10-01',
      stockByLocation: { loc_1: 0 },
    });
    const freshDiaper = makeProduct({
      id: 'dp_fresh',
      code: 'DP-FRESH',
      name: 'Fresh Diaper Pack',
      expiryDate: '2027-06-01',
      stockByLocation: { loc_1: 20 },
    });

    const summaryDefault = computeDashboardOperationalAlerts({
      fabrics: [expiredDiaper, urgentDiaper, upcomingDiaper, zeroStockExpired, freshDiaper],
      sales: [],
      locations: TEST_LOCATIONS,
      operationalLocationId: 'loc_1',
      isGlobalLocation: false,
      suppliers: [],
      supplierPaymentReminders: [],
      customers: [],
      customerCreditAccounts: [],
      cheques: [],
      currencySymbol: '$',
      referenceDate: ref,
      options: { expiryLookaheadDays: 30 },
    });

    expect(summaryDefault.expiringOrExpiredProducts).toHaveLength(3);
    const byId = new Map(summaryDefault.expiringOrExpiredProducts.map((a) => [a.id, a]));
    expect(byId.get('alert_exp_dp_expired')?.severity).toBe('critical');
    expect(byId.get('alert_exp_dp_urgent')?.severity).toBe('warning');
    expect(byId.get('alert_exp_dp_upcoming')?.severity).toBe('upcoming');
    expect(byId.has('alert_exp_dp_empty')).toBe(false);
    expect(byId.has('alert_exp_dp_fresh')).toBe(false);

    // Tight 7-day lookahead excludes +20d item
    const narrowSummary = computeDashboardOperationalAlerts({
      fabrics: [expiredDiaper, urgentDiaper, upcomingDiaper],
      sales: [],
      locations: TEST_LOCATIONS,
      operationalLocationId: 'loc_1',
      isGlobalLocation: false,
      suppliers: [],
      supplierPaymentReminders: [],
      customers: [],
      customerCreditAccounts: [],
      cheques: [],
      currencySymbol: '$',
      referenceDate: ref,
      options: { expiryLookaheadDays: 7 },
    });
    expect(narrowSummary.expiringOrExpiredProducts.map((a) => a.id)).toEqual([
      'alert_exp_dp_expired',
      'alert_exp_dp_urgent',
    ]);

    // Cleared IDs remain suppressed from active dashboard summary
    const suppressedSummary = computeDashboardOperationalAlerts({
      fabrics: [expiredDiaper, urgentDiaper],
      sales: [],
      locations: TEST_LOCATIONS,
      operationalLocationId: 'loc_1',
      isGlobalLocation: false,
      suppliers: [],
      supplierPaymentReminders: [],
      customers: [],
      customerCreditAccounts: [],
      cheques: [],
      currencySymbol: '$',
      referenceDate: ref,
      clearedIds: ['alert_exp_dp_expired'],
      options: { expiryLookaheadDays: 30 },
    });
    expect(suppressedSummary.expiringOrExpiredProducts.map((a) => a.id)).toEqual([
      'alert_exp_dp_urgent',
    ]);

    // Converts cleanly to persistent SystemAlertRecord with readable category label
    const dbRec = buildSystemAlertFromOperationalAlert(
      summaryDefault.expiringOrExpiredProducts[0],
      'loc_1',
      'Main Store'
    );
    expect(dbRec.category).toBe('product_expiry');
    expect(getAlertCategoryLabel(dbRec.category)).toBe('Product Expiry / Shelf Life');
  });

  it('initializes expiry defaults in INITIAL_STORE_SETTINGS and grants dashboard:alerts_expiry to managers', () => {
    expect(INITIAL_STORE_SETTINGS.alertSettings?.expiryLookaheadDays).toBe(30);
    expect(INITIAL_STORE_SETTINGS.alertSettings?.blockExpiredPosSale).toBe(false);
    expect(DEFAULT_ROLE_MODULE_FEATURES.super_admin['dashboard:alerts_expiry']).toBe(true);
    expect(DEFAULT_ROLE_MODULE_FEATURES.branch_admin['dashboard:alerts_expiry']).toBe(true);
    expect(DEFAULT_ROLE_MODULE_FEATURES.store_manager['dashboard:alerts_expiry']).toBe(true);
  });
});
