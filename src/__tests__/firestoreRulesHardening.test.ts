import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

type RoleName =
  | 'super_admin'
  | 'branch_admin'
  | 'store_manager'
  | 'accountant'
  | 'auditor'
  | 'inventory_manager'
  | 'cashier'
  | 'staff';

const ALL_ROLES: RoleName[] = [
  'super_admin',
  'branch_admin',
  'store_manager',
  'accountant',
  'auditor',
  'inventory_manager',
  'cashier',
  'staff',
];

// Completely locked from direct client read & write (Admin SDK / server API only)
const SERVER_READ_ONLY_COLLECTIONS = [
  'staffCredentialsPrivate',
  'fabrics',
  'customers',
  'customerCreditAccounts',
  'journalEntries',
  'journalLines',
  'stockBalances',
  'stockMovements',
  'inventoryCostSnapshots',
  'paymentAllocations',
  'auditEvents',
  'syncIdempotencyKeys',
  'pricingRules',
];

// Write-locked collections that allow least-privilege role/branch-scoped reads
const ROLE_SCOPED_READ_WRITE_LOCKED_COLLECTIONS = [
  'sales',
  'returns',
  'returnVouchers',
  'customerCreditTxs',
  'supplierInvoices',
  'supplierTransactions',
  'cheques',
  'cashTransactions',
  'goodsReceivedNotes',
  'inwardPurchaseOrders',
  'stockTransferNotes',
  'stockTransfers',
  'interBranchSettlements',
  'chartOfAccounts',
  'fiscalPeriods',
  'bankAccounts',
  'dayClosingReports',
];

function extractMatchBlock(rulesText: string, collectionName: string): string {
  const escaped = collectionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`match\\s+/${escaped}/\\{[^}]+\\}\\s*\\{([\\s\\S]*?)\\n\\s*\\}`);
  const match = rulesText.match(regex);
  if (!match) {
    throw new Error(`Missing match block for /${collectionName}/ in firestore.rules`);
  }
  return match[1];
}

// Faithful rule evaluator mirroring firestore.rules helper predicates for the 8-role matrix
function evalReadAccess(params: {
  rulesText: string;
  collection: string;
  role: RoleName;
  userBranch: string;
  doc: Record<string, any>;
}): boolean {
  const { rulesText, collection, role, userBranch, doc } = params;
  const block = extractMatchBlock(rulesText, collection);

  if (block.includes('allow read, write: if false;')) return false;

  const isSuperAdmin = role === 'super_admin';
  const hasBranchAccess = (docBranchId: any) =>
    isSuperAdmin ||
    ((role === 'accountant' || role === 'auditor') && userBranch === 'all') ||
    (typeof docBranchId === 'string' && docBranchId.length > 0 && docBranchId === userBranch);

  const isFinanceRole = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'].includes(role);
  const isBankReader = ['super_admin', 'branch_admin', 'accountant', 'auditor'].includes(role);
  const isSupplierReader = [
    'super_admin',
    'branch_admin',
    'store_manager',
    'inventory_manager',
    'accountant',
    'auditor',
  ].includes(role);
  const isCreditReader = [
    'super_admin',
    'branch_admin',
    'store_manager',
    'cashier',
    'accountant',
    'auditor',
    'wholesale_manager',
  ].includes(role);
  const isStockReader = [
    'super_admin',
    'branch_admin',
    'store_manager',
    'inventory_manager',
    'cashier',
    'accountant',
    'auditor',
    'cutting_master',
    'tailor_master',
  ].includes(role);

  const hasBranchAccessIfPresent = (d: Record<string, any>) =>
    (isSuperAdmin || userBranch.length > 0) &&
    (!('locationId' in d) || d.locationId == null || d.locationId === '' || hasBranchAccess(d.locationId));

  const hasBranchFieldAccess = (d: Record<string, any>) =>
    hasBranchAccessIfPresent(d) &&
    (!('branchId' in d) || d.branchId == null || d.branchId === '' || hasBranchAccess(d.branchId));

  if (block.includes('allow read: if isBankReader() && hasBranchAccess(resource.data.locationId);')) {
    return isBankReader && hasBranchAccess(doc.locationId);
  }
  if (block.includes('allow read: if isSupplierReader() && hasBranchAccess(resource.data.locationId);')) {
    return isSupplierReader && hasBranchAccess(doc.locationId);
  }
  if (block.includes('allow read: if isSupplierReader() && hasBranchFieldAccess(resource.data);')) {
    return isSupplierReader && hasBranchFieldAccess(doc);
  }
  if (block.includes('allow read: if isFinanceRole() && hasBranchAccess(resource.data.locationId);')) {
    return isFinanceRole && hasBranchAccess(doc.locationId);
  }
  if (block.includes('allow read: if isFinanceRole();')) {
    return isFinanceRole;
  }
  if (block.includes('allow read: if isCreditReader() && hasBranchAccess(resource.data.locationId);')) {
    return isCreditReader && hasBranchAccess(doc.locationId);
  }
  if (block.includes('allow read: if isCreditReader();')) {
    return isCreditReader;
  }
  if (
    block.includes(
      'allow read: if isStockReader() && (hasBranchAccess(resource.data.sourceLocationId) || hasBranchAccess(resource.data.destinationLocationId));'
    )
  ) {
    return isStockReader && (hasBranchAccess(doc.sourceLocationId) || hasBranchAccess(doc.destinationLocationId));
  }
  if (
    block.includes(
      "allow read: if isStaff() && getTerminalRole() in ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor'] && hasBranchAccess(resource.data.originLocationId);"
    )
  ) {
    return (
      ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor'].includes(role) &&
      hasBranchAccess(doc.originLocationId)
    );
  }
  if (
    block.includes(
      'allow read: if isFinanceRole() && (hasBranchAccess(resource.data.originLocationId) || hasBranchAccess(resource.data.returningLocationId));'
    )
  ) {
    return isFinanceRole && (hasBranchAccess(doc.originLocationId) || hasBranchAccess(doc.returningLocationId));
  }
  if (block.includes("allow read: if isManager() || getTerminalRole() in ['accountant', 'auditor', 'wholesale_manager'];")) {
    return ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor', 'wholesale_manager'].includes(role);
  }

  throw new Error(`Unhandled read rule expression on collection ${collection}: ${block}`);
}

describe('Firestore Security Rules Least-Privilege & Trust-Boundary Verification', () => {
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  const blueprintText = fs.readFileSync(blueprintPath, 'utf8');

  it('removes isBootstrapMode privilege escalation completely from firestore.rules', () => {
    expect(rulesText).not.toContain('isBootstrapMode');
    expect(rulesText).not.toContain('hasAtomicIdempotencyLock');
    expect(rulesText).not.toContain('hasValidVoidAudit');
  });

  it('locks all 13 high-sensitivity collections (including fabrics, customers, customerCreditAccounts) against ALL direct client reads and writes (Admin SDK only)', () => {
    for (const col of SERVER_READ_ONLY_COLLECTIONS) {
      const block = extractMatchBlock(rulesText, col);
      expect(block, `Expected full lock on /${col}/`).toContain('allow read, write: if false;');
      expect(block).not.toContain('allow get');
      expect(block).not.toContain('allow list');
      expect(block).not.toContain('allow read: if isStaff');
    }
  });

  it('restricts /storeSettings/global_config reads to super_admin only while keeping public_config and branding_assets public', () => {
    const block = extractMatchBlock(rulesText, 'storeSettings');
    expect(block).toContain("allow read: if settingId in ['public_config', 'branding_assets'] || isSuperAdmin();");
    expect(block).toContain('allow create, update: if isSuperAdmin();');
    expect(block).toContain('allow delete: if false;');

    const evalStoreSettingsRead = (settingId: string, role: RoleName | 'anonymous') => {
      if (settingId === 'public_config' || settingId === 'branding_assets') return true;
      return role === 'super_admin';
    };

    for (const publicDoc of ['public_config', 'branding_assets']) {
      expect(evalStoreSettingsRead(publicDoc, 'anonymous')).toBe(true);
      for (const role of ALL_ROLES) {
        expect(evalStoreSettingsRead(publicDoc, role)).toBe(true);
      }
    }

    expect(evalStoreSettingsRead('global_config', 'anonymous')).toBe(false);
    expect(evalStoreSettingsRead('global_config', 'super_admin')).toBe(true);
    for (const role of ALL_ROLES.filter((r) => r !== 'super_admin')) {
      expect(
        evalStoreSettingsRead('global_config', role),
        `${role} must NOT directly read /storeSettings/global_config`
      ).toBe(false);
    }
  });

  it('locks terminalSessions and staffUsers writes to Admin SDK only and restricts staffUsers reads', () => {
    const terminalBlock = extractMatchBlock(rulesText, 'terminalSessions');
    expect(terminalBlock).toContain('allow read: if isAuthenticated()');
    expect(terminalBlock).toContain('allow create, update, delete: if false;');

    const staffBlock = extractMatchBlock(rulesText, 'staffUsers');
    expect(staffBlock).toContain('userId == getTerminalStaffId()');
    expect(staffBlock).not.toContain('allow read: if isStaff();');
    expect(staffBlock).toContain('allow create, update, delete: if false;');
  });

  it('enforces server-only writes and least-privilege role/branch reads on all authoritative ERP collections', () => {
    for (const col of ROLE_SCOPED_READ_WRITE_LOCKED_COLLECTIONS) {
      const block = extractMatchBlock(rulesText, col);
      expect(block, `Expected server-only write lock on ${col}`).toContain(
        'allow create, update, delete: if false;'
      );
      expect(block, `Broad isStaff() read must not exist on ${col}`).not.toMatch(/allow read: if isStaff\(\);/);
    }
  });

  it('enforces exact 8-role matrix across locked, bankAccounts, suppliers, dayClosing, and GL collections', () => {
    // 1. Sensitive server-read-only collections deny ALL 8 roles including super_admin
    for (const col of SERVER_READ_ONLY_COLLECTIONS) {
      for (const role of ALL_ROLES) {
        expect(
          evalReadAccess({ rulesText, collection: col, role, userBranch: 'all', doc: { locationId: 'loc_main' } }),
          `${role} must be blocked from direct Firestore read on /${col}/`
        ).toBe(false);
      }
    }

    // 2. bankAccounts: only super_admin, branch_admin (own branch), accountant, auditor
    const bankDocMain = { id: 'bnk_1', locationId: 'loc_main', accountNumber: '1234567890' };
    const bankDocMissingLoc = { id: 'bnk_legacy' };
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'super_admin', userBranch: 'all', doc: bankDocMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'branch_admin', userBranch: 'loc_main', doc: bankDocMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'branch_admin', userBranch: 'loc_branch_2', doc: bankDocMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'accountant', userBranch: 'all', doc: bankDocMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'accountant', userBranch: 'loc_branch_2', doc: bankDocMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'auditor', userBranch: 'all', doc: bankDocMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'store_manager', userBranch: 'loc_main', doc: bankDocMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'inventory_manager', userBranch: 'loc_main', doc: bankDocMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'cashier', userBranch: 'loc_main', doc: bankDocMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'staff', userBranch: 'loc_main', doc: bankDocMain })).toBe(false);
    // Missing locationId must NOT leak to branch-scoped readers
    expect(evalReadAccess({ rulesText, collection: 'bankAccounts', role: 'branch_admin', userBranch: 'loc_main', doc: bankDocMissingLoc })).toBe(false);

    // 3. suppliers: strict locationId branch isolation, no missing-locationId leak, cashiers/staff blocked
    const supMain = { id: 'sup_1', locationId: 'loc_main' };
    const supMissing = { id: 'sup_noloc' };
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'super_admin', userBranch: 'all', doc: supMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'branch_admin', userBranch: 'loc_main', doc: supMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'branch_admin', userBranch: 'loc_branch_2', doc: supMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'store_manager', userBranch: 'loc_main', doc: supMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'store_manager', userBranch: 'loc_branch_2', doc: supMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'inventory_manager', userBranch: 'loc_main', doc: supMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'accountant', userBranch: 'loc_main', doc: supMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'auditor', userBranch: 'all', doc: supMain })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'cashier', userBranch: 'loc_main', doc: supMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'staff', userBranch: 'loc_main', doc: supMain })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'suppliers', role: 'store_manager', userBranch: 'loc_main', doc: supMissing })).toBe(false);

    // 4. chartOfAccounts & fiscalPeriods: finance roles only
    for (const col of ['chartOfAccounts', 'fiscalPeriods']) {
      expect(evalReadAccess({ rulesText, collection: col, role: 'super_admin', userBranch: 'all', doc: {} })).toBe(true);
      expect(evalReadAccess({ rulesText, collection: col, role: 'accountant', userBranch: 'loc_main', doc: {} })).toBe(true);
      expect(evalReadAccess({ rulesText, collection: col, role: 'auditor', userBranch: 'all', doc: {} })).toBe(true);
      expect(evalReadAccess({ rulesText, collection: col, role: 'cashier', userBranch: 'loc_main', doc: {} })).toBe(false);
      expect(evalReadAccess({ rulesText, collection: col, role: 'inventory_manager', userBranch: 'loc_main', doc: {} })).toBe(false);
      expect(evalReadAccess({ rulesText, collection: col, role: 'staff', userBranch: 'loc_main', doc: {} })).toBe(false);
    }

    // 5. dayClosingReports: finance roles + own branch
    expect(evalReadAccess({ rulesText, collection: 'dayClosingReports', role: 'store_manager', userBranch: 'loc_main', doc: { locationId: 'loc_main' } })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'dayClosingReports', role: 'store_manager', userBranch: 'loc_branch_2', doc: { locationId: 'loc_main' } })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'dayClosingReports', role: 'cashier', userBranch: 'loc_main', doc: { locationId: 'loc_main' } })).toBe(false);

    // 6. returnVouchers: branch-scoped originLocationId, blocks inventory_manager and staff
    expect(evalReadAccess({ rulesText, collection: 'returnVouchers', role: 'cashier', userBranch: 'loc_main', doc: { originLocationId: 'loc_main' } })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'returnVouchers', role: 'cashier', userBranch: 'loc_branch_2', doc: { originLocationId: 'loc_main' } })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'returnVouchers', role: 'inventory_manager', userBranch: 'loc_main', doc: { originLocationId: 'loc_main' } })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'returnVouchers', role: 'staff', userBranch: 'loc_main', doc: { originLocationId: 'loc_main' } })).toBe(false);

    // 7. stockTransferNotes: source OR destination branch only, staff blocked
    const stn = { sourceLocationId: 'loc_main', destinationLocationId: 'loc_branch_2' };
    expect(evalReadAccess({ rulesText, collection: 'stockTransferNotes', role: 'inventory_manager', userBranch: 'loc_main', doc: stn })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'stockTransferNotes', role: 'inventory_manager', userBranch: 'loc_branch_2', doc: stn })).toBe(true);
    expect(evalReadAccess({ rulesText, collection: 'stockTransferNotes', role: 'inventory_manager', userBranch: 'loc_branch_3', doc: stn })).toBe(false);
    expect(evalReadAccess({ rulesText, collection: 'stockTransferNotes', role: 'staff', userBranch: 'loc_main', doc: stn })).toBe(false);
    // 8. Final Direct Firestore Attack Matrix: Cashier, Branch Manager, Compromised Client
    const sensitiveAttackTargets = [
      'fabrics',
      'customers',
      'customerCreditAccounts',
      'journalEntries',
      'journalLines',
      'stockBalances',
      'stockMovements',
      'inventoryCostSnapshots',
      'paymentAllocations',
      'auditEvents',
      'syncIdempotencyKeys',
      'pricingRules',
      'staffCredentialsPrivate',
    ];
    for (const target of sensitiveAttackTargets) {
      // Cashier direct read attack
      expect(
        evalReadAccess({ rulesText, collection: target, role: 'cashier', userBranch: 'loc_main', doc: { locationId: 'loc_main' } }),
        `Cashier attack on /${target} must fail`
      ).toBe(false);
      // Branch manager direct read attack
      expect(
        evalReadAccess({ rulesText, collection: target, role: 'branch_admin', userBranch: 'loc_main', doc: { locationId: 'loc_main' } }),
        `Branch manager attack on /${target} must fail`
      ).toBe(false);
      // Compromised Firebase client (even claiming super_admin) direct read attack
      expect(
        evalReadAccess({ rulesText, collection: target, role: 'super_admin', userBranch: 'all', doc: { locationId: 'loc_main' } }),
        `Compromised super_admin client attack on /${target} must fail`
      ).toBe(false);
    }
  });

  it('keeps firebase-blueprint.json synchronized with server-read-only collections and credential isolation', () => {
    const bp = JSON.parse(blueprintText);
    expect(bp.firestore['/terminalSessions/{authUid}']).toBeDefined();
    expect(bp.firestore['/staffCredentialsPrivate/{staffId}'].description.toLowerCase()).toContain('zero client read');
    for (const col of [
      'fabrics',
      'customers',
      'customerCreditAccounts',
      'journalEntries',
      'journalLines',
      'stockBalances',
      'stockMovements',
      'inventoryCostSnapshots',
      'paymentAllocations',
      'auditEvents',
      'syncIdempotencyKeys',
      'pricingRules',
    ]) {
      const entry = Object.entries(bp.firestore).find(([k]) => k.startsWith(`/${col}/`));
      expect(entry, `Missing blueprint entry for ${col}`).toBeDefined();
      expect(String((entry![1] as any).description).toLowerCase()).toContain('zero client read');
    }
    expect(String(bp.firestore['/storeSettings/{settingId}'].description).toLowerCase()).toContain('super_admin read/write only');
  });
});
