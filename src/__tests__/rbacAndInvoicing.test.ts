import { describe, it, expect } from 'vitest';
import { DEFAULT_ROLE_PERMISSIONS } from '../data/initialData';
import { generateStandardInvoiceNumber } from '../utils/invoiceNumberUtils';
import { Location, SaleTransaction, UserRole } from '../types';

const ALL_SYSTEM_ROLES: UserRole[] = [
  'super_admin',
  'branch_admin',
  'store_manager',
  'cashier',
  'accountant',
  'wholesale_manager',
  'inventory_manager',
  'cutting_master',
  'tailor_master',
  'auditor',
  'staff',
];

describe('DEFAULT_ROLE_PERMISSIONS invariants', () => {
  it('defines explicit permission maps for all 11 system roles', () => {
    ALL_SYSTEM_ROLES.forEach((role) => {
      expect(DEFAULT_ROLE_PERMISSIONS[role]).toBeDefined();
    });
  });

  it('restricts system administration and DB reset strictly to super_admin', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.super_admin.canManageSettings).toBe(true);
    expect(DEFAULT_ROLE_PERMISSIONS.super_admin.canManageStaffAndRoles).toBe(true);
    expect(DEFAULT_ROLE_PERMISSIONS.super_admin.canExportOrResetDb).toBe(true);
    expect(DEFAULT_ROLE_PERMISSIONS.super_admin.canConfigureDummyAdmin).toBe(true);

    ALL_SYSTEM_ROLES.filter((r) => r !== 'super_admin').forEach((role) => {
      expect(DEFAULT_ROLE_PERMISSIONS[role].canManageSettings).toBe(false);
      expect(DEFAULT_ROLE_PERMISSIONS[role].canManageStaffAndRoles).toBe(false);
      expect(DEFAULT_ROLE_PERMISSIONS[role].canExportOrResetDb).toBe(false);
      expect(DEFAULT_ROLE_PERMISSIONS[role].canConfigureDummyAdmin).toBe(false);
    });
  });

  it('keeps POS-only web offer toggle disabled for non-POS inventory_manager', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.inventory_manager.canAccessPos).toBe(false);
    expect(DEFAULT_ROLE_PERMISSIONS.inventory_manager.canSetWebOffersFromPos).toBe(false);
  });

  it('keeps auditor read-focused with audit log visibility and zero mutating POS/inventory rights', () => {
    const auditor = DEFAULT_ROLE_PERMISSIONS.auditor;
    expect(auditor.canViewAuditLogs).toBe(true);
    expect(auditor.canViewReports).toBe(true);
    expect(auditor.canAccessAccounting).toBe(true);
    expect(auditor.canAccessPos).toBe(false);
    expect(auditor.canManageInventory).toBe(false);
    expect(auditor.canDeleteInventoryRolls).toBe(false);
    expect(auditor.canVoidReceipts).toBe(false);
  });
});

describe('generateStandardInvoiceNumber', () => {
  const mainBranch: Location = {
    id: 'loc_main',
    code: 'MFS-01',
    name: 'Main Flagship Store',
    type: 'showroom',
    address: '100 Main St',
    phone: '0000000',
    taxNumber: 'TAX-001',
  };

  it('generates branchcodeyymmddxxx and avoids collisions with existing invoices', () => {
    const fixedDate = new Date(2026, 10, 13, 12, 0, 0); // Nov 13, 2026
    const existing: Partial<SaleTransaction>[] = [
      { id: '1', locationId: 'loc_main', invoiceNumber: 'MFS261113001' },
      { id: '2', locationId: 'loc_main', invoiceNumber: 'MFS261113002' },
    ];

    const nextInv = generateStandardInvoiceNumber(
      mainBranch,
      existing as SaleTransaction[],
      undefined,
      fixedDate
    );

    expect(nextInv).toBe('MFS261113003');
  });

  it('always uses the configured Branch Code (location.code) even if custom receipt branchInvoicePrefix differs', () => {
    const fixedDate = new Date(2026, 10, 14, 10, 0, 0);
    const branchWithLegacyPrefix: Location = {
      ...mainBranch,
      code: 'CMB-01',
      branchSettings: {
        useCustomReceiptProfile: true,
        branchInvoicePrefix: 'KKY-INV-',
      },
    };

    const nextInv = generateStandardInvoiceNumber(branchWithLegacyPrefix, [], undefined, fixedDate);
    expect(nextInv).toBe('CMB261114001');
  });
});
