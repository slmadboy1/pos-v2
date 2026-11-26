import { describe, it, expect } from 'vitest';
import {
  buildSystemAlertFromSecurityLog,
  buildSystemAlertFromFloatAlert,
  buildSystemAlertFromOperationalAlert,
  computeOperationalAlertSyncDiff,
  extractResolvedAndClearedSetsFromSystemAlerts,
  filterAndSummarizeSystemAlerts,
  computeDashboardOperationalAlerts,
} from '../utils/dashboardAlertsUtils';
import { DEFAULT_ROLE_MODULE_FEATURES } from '../data/moduleFeatures';
import { sanitizeSystemAlertForFirestore } from '../lib/firebase';
import {
  FloatDiscrepancyAlert,
  SupplierPaymentReminder,
  SystemAlertRecord,
} from '../types';

describe('Persistent System Alerts DB Engine', () => {
  it('converts a security anomaly activity log into a SystemAlertRecord', () => {
    const rec = buildSystemAlertFromSecurityLog(
      {
        id: 'log_991',
        timestamp: '2026-11-18T10:30:00.000Z',
        operatorId: 'u_cashier_1',
        operatorName: 'Maya',
        locationId: 'loc_1',
        actionType: 'manual_stock_adjusted',
        summary: 'Stock decreased by 5m on Royal Silk',
        details: 'Adjusted from 20m to 15m',
        referenceId: 'FAB-100',
        severity: 'warning',
        metadata: {
          fabricId: 'fab_100',
          fabricCode: 'FAB-100',
          direction: 'decrease',
        },
      },
      undefined,
      'Main Showroom'
    );

    expect(rec.id).toBe('sec_log_991');
    expect(rec.sourceType).toBe('security');
    expect(rec.category).toBe('manual_stock_adjusted');
    expect(rec.severity).toBe('warning');
    expect(rec.status).toBe('active');
    expect(rec.navTab).toBe('inventory');
    expect(rec.navId).toBe('fab_100');
    expect(rec.metricPrimary).toBe('DECREASE');
    expect(rec.locationName).toBe('Main Showroom');
  });

  it('converts a FloatDiscrepancyAlert preserving resolved / dismissed statuses', () => {
    const floatAlert: FloatDiscrepancyAlert = {
      id: 'flt_201',
      timestamp: '2026-11-18T08:00:00.000Z',
      locationId: 'loc_1',
      locationName: 'Main Branch',
      shiftId: 'shift_88',
      shiftNumber: 'SHF-088',
      counterName: 'Counter 2',
      operatorId: 'u_2',
      operatorName: 'Rohan',
      previousShiftClosingFloat: 5000,
      enteredOpeningFloat: 2000,
      discrepancyAmount: -3000,
      resolved: true,
      resolvedAt: '2026-11-18T09:00:00.000Z',
      resolvedBy: 'Store Manager',
      resolutionNotes: 'Cash moved to vault',
    };

    const rec = buildSystemAlertFromFloatAlert(floatAlert);
    expect(rec.id).toBe('float_flt_201');
    expect(rec.sourceType).toBe('float_discrepancy');
    expect(rec.status).toBe('resolved');
    expect(rec.resolvedBy).toBe('Store Manager');
    expect(rec.resolutionNotes).toBe('Cash moved to vault');
    expect(rec.navTab).toBe('day_closing');
  });

  it('computes operational sync diff without overwriting resolved/cleared alerts or unchanged signatures', () => {
    const opA = {
      id: 'alert_fmls_fab_1',
      category: 'fast_moving_low_stock' as const,
      severity: 'critical' as const,
      title: 'Banarasi Silk',
      subtitle: 'Sold 30m in 30d',
      metricPrimary: '2.0 m left',
      urgencyScore: 1050,
      navTab: 'inventory' as const,
      navId: 'fab_1',
    };
    const opB = {
      ...opA,
      id: 'alert_fmls_fab_2',
      title: 'Cotton Voile',
      metricPrimary: '1.0 m left',
    };
    const opC = {
      ...opA,
      id: 'alert_fmls_fab_3',
      title: 'Linen Suiting',
      metricPrimary: '4.0 m left',
    };

    const existingA = {
      ...buildSystemAlertFromOperationalAlert(opA, 'loc_1', 'Main Branch'),
      status: 'resolved' as const,
      resolvedBy: 'Admin',
    };
    const existingB = buildSystemAlertFromOperationalAlert(opB, 'loc_1', 'Main Branch');

    const diff = computeOperationalAlertSyncDiff({
      operationalAlerts: [opA, opB, opC],
      existingSystemAlerts: [existingA, existingB],
      locationId: 'loc_1',
      locationName: 'Main Branch',
      nowIso: '2026-11-18T12:00:00.000Z',
    });

    // opA is resolved -> skipped; opB is identical signature -> skipped; opC is new -> included
    expect(diff).toHaveLength(1);
    expect(diff[0].id).toBe('alert_fmls_fab_3');
  });

  it('extracts resolved and cleared sets back into dashboard suppression lists across all alert sources', () => {
    const records: SystemAlertRecord[] = [
      {
        id: 'sec_log_10',
        sourceType: 'security',
        category: 'below_cost_sale',
        severity: 'critical',
        status: 'resolved',
        title: 'Below Cost',
        summary: 'Sold below cost',
        locationId: 'loc_1',
        sourceRecordId: 'log_10',
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:05:00.000Z',
        timestamp: '2026-11-18T00:00:00.000Z',
      },
      {
        id: 'sec_log_11',
        sourceType: 'security',
        category: 'fraud_scan_detected',
        severity: 'warning',
        status: 'cleared',
        title: 'Cleared Fraud Finding',
        summary: 'Cleared from Dashboard',
        locationId: 'loc_1',
        sourceRecordId: 'log_11',
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:05:00.000Z',
        timestamp: '2026-11-18T00:00:00.000Z',
      },
      {
        id: 'float_flt_501',
        sourceType: 'float_discrepancy',
        category: 'float_discrepancy',
        severity: 'critical',
        status: 'cleared',
        title: 'Float Discrepancy Cleared',
        summary: 'Drawer variance cleared on dashboard',
        locationId: 'loc_1',
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:05:00.000Z',
        timestamp: '2026-11-18T00:00:00.000Z',
      },
      {
        id: 'float_flt_502',
        sourceType: 'float_discrepancy',
        category: 'float_discrepancy',
        severity: 'warning',
        status: 'resolved',
        title: 'Float Discrepancy Resolved',
        summary: 'Resolved',
        locationId: 'loc_1',
        sourceRecordId: 'flt_502',
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:05:00.000Z',
        timestamp: '2026-11-18T00:00:00.000Z',
      },
      {
        id: 'alert_fmls_f1',
        sourceType: 'operational',
        category: 'fast_moving_low_stock',
        severity: 'warning',
        status: 'cleared',
        title: 'Low Stock',
        summary: '3m left',
        locationId: 'loc_1',
        sourceRecordId: 'alert_fmls_f1',
        createdAt: '2026-11-18T00:00:00.000Z',
        updatedAt: '2026-11-18T00:05:00.000Z',
        timestamp: '2026-11-18T00:00:00.000Z',
      },
    ];

    const sets = extractResolvedAndClearedSetsFromSystemAlerts(records);
    expect(sets.acknowledgedSecurityIds).toContain('log_10');
    expect(sets.acknowledgedSecurityIds).toContain('log_11');
    expect(sets.resolvedSecurityIds).toContain('log_10');
    expect(sets.clearedSecurityIds).toContain('log_11');
    expect(sets.clearedFloatIds).toContain('flt_501');
    expect(sets.resolvedFloatIds).toContain('flt_502');
    expect(sets.clearedOperationalIds).toContain('alert_fmls_f1');
  });

  it('enriches cleared stub operational records without reverting cleared status back to active', () => {
    const op = {
      id: 'op_stock_fab_9',
      category: 'fast_moving_low_stock' as const,
      severity: 'critical' as const,
      title: 'Kanjivaram Gold',
      subtitle: 'Only 1.5 m left',
      metricPrimary: '1.5 m left',
      urgencyScore: 990,
      navTab: 'inventory' as const,
      navId: 'fab_9',
    };
    const stubCleared: SystemAlertRecord = {
      id: 'op_stock_fab_9',
      sourceType: 'operational',
      category: 'fast_moving_low_stock',
      severity: 'warning',
      status: 'cleared',
      title: 'op_stock_fab_9',
      summary: 'Operational alert op_stock_fab_9',
      locationId: 'loc_1',
      sourceRecordId: 'op_stock_fab_9',
      clearedAt: '2026-11-18T08:00:00.000Z',
      clearedBy: 'Store Manager',
      createdAt: '2026-11-18T07:00:00.000Z',
      updatedAt: '2026-11-18T08:00:00.000Z',
      timestamp: '2026-11-18T07:00:00.000Z',
    };

    const diff = computeOperationalAlertSyncDiff({
      operationalAlerts: [op],
      existingSystemAlerts: [stubCleared],
      locationId: 'loc_1',
      locationName: 'Main Branch',
      nowIso: '2026-11-18T12:00:00.000Z',
    });

    expect(diff).toHaveLength(1);
    expect(diff[0].status).toBe('cleared');
    expect(diff[0].clearedBy).toBe('Store Manager');
    expect(diff[0].title).toBe('Kanjivaram Gold');
    expect(diff[0].metricPrimary).toBe('1.5 m left');
  });

  it('filters and summarizes persisted systemAlerts by source, severity, status, branch & query', () => {
    const sampleAlerts: SystemAlertRecord[] = [
      {
        id: 'sec_1',
        sourceType: 'security',
        category: 'false_return_attempt',
        severity: 'critical',
        status: 'active',
        title: 'Blocked False Return',
        summary: 'Staff tried returning unsold item',
        locationId: 'loc_1',
        locationName: 'Flagship',
        operatorId: 'u_1',
        operatorName: 'Maya',
        createdAt: '2026-11-18T14:00:00.000Z',
        updatedAt: '2026-11-18T14:00:00.000Z',
        timestamp: '2026-11-18T14:00:00.000Z',
      },
      {
        id: 'alert_fmls_9',
        sourceType: 'operational',
        category: 'fast_moving_low_stock',
        severity: 'warning',
        status: 'resolved',
        title: 'Mulberry Silk (SLK-01)',
        summary: '2m left',
        locationId: 'loc_2',
        locationName: 'Mall Branch',
        resolvedBy: 'Manager',
        createdAt: '2026-11-18T09:00:00.000Z',
        updatedAt: '2026-11-18T11:00:00.000Z',
        timestamp: '2026-11-18T09:00:00.000Z',
      },
    ];

    const filteredSec = filterAndSummarizeSystemAlerts(sampleAlerts, {
      sourceType: 'security',
      status: 'active',
      searchQuery: 'unsold',
    });

    expect(filteredSec.totalInDb).toBe(2);
    expect(filteredSec.activeCount).toBe(1);
    expect(filteredSec.criticalActiveCount).toBe(1);
    expect(filteredSec.resolvedCount).toBe(1);
    expect(filteredSec.rows).toHaveLength(1);
    expect(filteredSec.rows[0].id).toBe('sec_1');
  });

  it('honors configured vendorDueLookaheadDays inside computeDashboardOperationalAlerts', () => {
    const reminders: SupplierPaymentReminder[] = [
      {
        id: 'rem_near',
        supplierId: 'sup_1',
        supplierName: 'Varanasi Mills',
        amount: 25000,
        reminderType: 'one_time',
        dueDate: '2026-11-25', // 15 days out from Nov 10
        status: 'active',
        createdAt: '2026-11-01',
      },
    ];

    const baseParams = {
      fabrics: [],
      sales: [],
      locations: [],
      operationalLocationId: 'all',
      isGlobalLocation: true,
      suppliers: [],
      supplierPaymentReminders: reminders,
      customers: [],
      customerCreditAccounts: [],
      cheques: [],
      currencySymbol: '$',
      referenceDate: new Date(2026, 10, 10), // Nov 10 2026
    };

    const narrow = computeDashboardOperationalAlerts({
      ...baseParams,
      options: { vendorDueLookaheadDays: 7 },
    });
    expect(narrow.vendorPaymentsDue).toHaveLength(0);

    const wide = computeDashboardOperationalAlerts({
      ...baseParams,
      options: { vendorDueLookaheadDays: 20 },
    });
    expect(wide.vendorPaymentsDue).toHaveLength(1);
  });

  it('grants analyse:view_alerts to super_admin, branch_admin, store_manager, accountant, and auditor by default', () => {
    expect(DEFAULT_ROLE_MODULE_FEATURES.super_admin['analyse:view_alerts']).toBe(true);
    expect(DEFAULT_ROLE_MODULE_FEATURES.branch_admin['analyse:view_alerts']).toBe(true);
    expect(DEFAULT_ROLE_MODULE_FEATURES.store_manager['analyse:view_alerts']).toBe(true);
    expect(DEFAULT_ROLE_MODULE_FEATURES.accountant['analyse:view_alerts']).toBe(true);
    expect(DEFAULT_ROLE_MODULE_FEATURES.auditor['analyse:view_alerts']).toBe(true);
    expect(DEFAULT_ROLE_MODULE_FEATURES.cashier['analyse:view_alerts']).toBe(false);
  });

  it('sanitizes systemAlert payloads to satisfy firestore.rules ID and length constraints', () => {
    const clean = sanitizeSystemAlertForFirestore({
      id: 'alert_exp_pack.1/2:3',
      sourceType: 'operational',
      category: '',
      severity: 'critical',
      status: 'active',
      title: 'T'.repeat(250),
      summary: 'S'.repeat(600),
      details: 'D'.repeat(2000),
      resolutionNotes: 'R'.repeat(800),
      locationId: '',
      createdAt: '2026-11-21T00:00:00.000Z',
      updatedAt: '2026-11-21T00:00:00.000Z',
      timestamp: '2026-11-21T00:00:00.000Z',
    });

    expect(clean).not.toBeNull();
    expect(clean?.id).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(clean?.category).toBe('general_alert');
    expect(clean?.locationId).toBe('all');
    expect(clean?.title.length).toBeLessThanOrEqual(200);
    expect(clean?.summary.length).toBeLessThanOrEqual(500);
    expect((clean?.details || '').length).toBeLessThanOrEqual(1500);
    expect((clean?.resolutionNotes || '').length).toBeLessThanOrEqual(600);

    // Regression check: absent optional fields like resolutionNotes/details must be omitted (not converted to null)
    const activeClean = sanitizeSystemAlertForFirestore({
      id: 'alert_fmls_fab_1793955018319_buqn',
      sourceType: 'operational',
      category: 'fast_moving_low_stock',
      severity: 'warning',
      status: 'active',
      title: 'Cotton Poplin',
      summary: 'Low stock alert',
      details: undefined,
      resolutionNotes: undefined,
      daysDelta: undefined,
      locationId: 'all',
      createdAt: '2026-11-22T00:00:00.000Z',
      updatedAt: '2026-11-22T00:00:00.000Z',
      timestamp: '2026-11-22T00:00:00.000Z',
    });

    expect(activeClean).not.toBeNull();
    expect('resolutionNotes' in (activeClean || {})).toBe(false);
    expect('details' in (activeClean || {})).toBe(false);
    expect('daysDelta' in (activeClean || {})).toBe(false);
  });

  it('decodes Firestore REST v1 document values cleanly for timeout fallback', async () => {
    const { decodeFirestoreRestValue } = await import('../lib/firebase');
    const decoded = decodeFirestoreRestValue({
      mapValue: {
        fields: {
          businessName: { stringValue: 'Royal Silk House' },
          isTaxEnabled: { booleanValue: true },
          taxRate: { doubleValue: 5.5 },
          defaultCreditPeriodDays: { integerValue: '30' },
          notes: { nullValue: null },
          tags: {
            arrayValue: {
              values: [{ stringValue: 'silk' }, { integerValue: '2' }],
            },
          },
        },
      },
    });
    expect(decoded).toEqual({
      businessName: 'Royal Silk House',
      isTaxEnabled: true,
      taxRate: 5.5,
      defaultCreditPeriodDays: 30,
      notes: null,
      tags: ['silk', 2],
    });
  });
});
