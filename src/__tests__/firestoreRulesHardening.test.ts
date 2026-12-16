import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

const AUTHORITATIVE_LOCKED_COLLECTIONS = [
  'sales',
  'returns',
  'returnVouchers',
  'customerCreditAccounts',
  'customerCreditTxs',
  'journalEntries',
  'journalLines',
  'stockBalances',
  'stockMovements',
  'inventoryCostSnapshots',
  'auditEvents',
  'syncIdempotencyKeys',
  'supplierInvoices',
  'paymentAllocations',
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

describe('Firestore Security Rules Trust-Boundary Verification', () => {
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  const blueprintText = fs.readFileSync(blueprintPath, 'utf8');

  it('removes isBootstrapMode privilege escalation completely from firestore.rules', () => {
    expect(rulesText).not.toContain('isBootstrapMode');
    expect(rulesText).not.toContain('hasAtomicIdempotencyLock');
    expect(rulesText).not.toContain('hasValidVoidAudit');
  });

  it('locks staffCredentialsPrivate against all client reads and writes (server Admin SDK only)', () => {
    const block = extractMatchBlock(rulesText, 'staffCredentialsPrivate');
    expect(block).toContain('allow read, write: if false;');
    expect(block).not.toContain('allow get');
    expect(block).not.toContain('allow list');
  });

  it('locks terminalSessions and staffUsers writes to Admin SDK only', () => {
    const terminalBlock = extractMatchBlock(rulesText, 'terminalSessions');
    expect(terminalBlock).toContain('allow read: if isAuthenticated()');
    expect(terminalBlock).toContain('allow create, update, delete: if false;');

    const staffBlock = extractMatchBlock(rulesText, 'staffUsers');
    expect(staffBlock).toContain('allow read: if isStaff()');
    expect(staffBlock).not.toContain('allow read: if isAuthenticated();');
    expect(staffBlock).toContain('allow create, update, delete: if false;');
  });

  it('locks all 24 authoritative ERP collections to read-only for staff (create/update/delete strictly false)', () => {
    for (const col of AUTHORITATIVE_LOCKED_COLLECTIONS) {
      const block = extractMatchBlock(rulesText, col);
      expect(block, `Expected staff-scoped read rule on ${col}`).toMatch(
        /allow read: if isStaff\(\)(\s*&&\s*hasBranchAccess(?:IfPresent)?\([^)]+\))?;/
      );
      expect(block, `Expected server-only write lock on ${col}`).toContain(
        'allow create, update, delete: if false;'
      );
    }
    expect(extractMatchBlock(rulesText, 'sales')).toContain(
      'allow read: if isStaff() && hasBranchAccess(resource.data.locationId);'
    );
    expect(extractMatchBlock(rulesText, 'cashTransactions')).toContain(
      'allow read: if isStaff() && hasBranchAccess(resource.data.locationId);'
    );
  });

  it('enforces authenticated RBAC role checks strictly from server-minted terminalSessions', () => {
    expect(rulesText).toContain('function isSuperAdmin()');
    expect(rulesText).toContain('return isAuthenticated() && getTerminalRole() == \'super_admin\';');
    expect(rulesText).toContain(
      'return isAuthenticated() && getTerminalRole() in [\'super_admin\', \'branch_admin\', \'store_manager\'];'
    );
  });

  it('keeps firebase-blueprint.json synchronized with terminalSessions and server-only credential isolation', () => {
    const bp = JSON.parse(blueprintText);
    expect(bp.firestore['/terminalSessions/{authUid}']).toBeDefined();
    expect(bp.firestore['/staffCredentialsPrivate/{staffId}'].description.toLowerCase()).toContain(
      'zero client read'
    );
  });
});
