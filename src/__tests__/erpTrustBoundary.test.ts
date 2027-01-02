import { describe, expect, it } from 'vitest';
import {
  ATOMIC_ERP_ONLY_TABLES,
  authorizeMySqlOperation,
  isAtomicErpOnlyTable,
} from '../utils/mysqlSecurityPolicy';
import {
  consumeOverrideToken,
  extractErpSessionFromRequest,
  hashSecretScrypt,
  issueOverrideToken,
  issueSessionTokenForUser,
  rolePermitsAction,
  signErpToken,
  userHasBranchAccess,
  verifyErpToken,
  verifySecretAgainstStoredHash,
} from '../server/erpAuth';

const TEST_SIGNING_SECRET = 'razt-test-hmac-secret-99887766';

describe('ERP Trust Boundary, Credential Hardening & Override Governance', () => {
  describe('1. Generic /api/db/mysql/mutate Closure on Authoritative ERP Tables', () => {
    const expectedLockedTables = [
      'journal_entries',
      'journal_lines',
      'stock_balances',
      'stock_movements',
      'inventory_cost_snapshots',
      'audit_events',
      'sync_idempotency_keys',
      'payment_allocations',
      'sales',
      'returns',
      'return_vouchers',
      'customer_credit_accounts',
      'customer_credit_txs',
      'supplier_invoices',
      'supplier_transactions',
      'goods_received_notes',
      'purchase_orders',
      'inward_purchase_orders',
      'wholesale_orders',
      'day_closing_reports',
      'fabric_remnants',
      'pricing_rules',
      'warehouse_locations',
      'bank_accounts',
      'cash_transactions',
      'pos_shifts',
      'cheques',
      'hand_exchanges',
      'stock_transfer_notes',
      'stock_transfers',
      'inter_branch_settlements',
      'staff_credentials_private',
      'whatsapp_provider_secrets',
    ];

    it('locks all 33 authoritative ERP ledger, financial, balance, and credential tables', () => {
      expect(ATOMIC_ERP_ONLY_TABLES.size).toBe(expectedLockedTables.length);
      for (const table of expectedLockedTables) {
        expect(isAtomicErpOnlyTable(table)).toBe(true);
        for (const op of ['INSERT', 'UPDATE', 'DELETE'] as const) {
          const res = authorizeMySqlOperation({
            table,
            operation: op,
            data: { id: 'doc_1' },
            auth: { authenticated: true, role: 'super_admin', staffId: 'usr_superadmin' },
          });
          expect(res.allowed).toBe(false);
          expect(res.statusCode).toBe(403);
          expect(res.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
        }
      }
    });

    it('blocks direct stockByLocation and retailPrice writes on fabrics even for managers while permitting metadata-only edits', () => {
      const blocked = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'UPDATE',
        data: {
          id: 'fab_1',
          name: 'Royal Silk',
          retailPrice: 1200,
          stockByLocation: { loc_main: 9999 },
        },
        auth: { authenticated: true, role: 'super_admin', staffId: 'usr_superadmin' },
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

      const blockedPrice = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'UPDATE',
        data: {
          id: 'fab_1',
          name: 'Royal Silk Updated',
          retailPrice: 1250,
        },
        auth: { authenticated: true, role: 'store_manager', staffId: 'usr_mgr', assignedLocationId: 'loc_main' },
      });
      expect(blockedPrice.allowed).toBe(false);
      expect(blockedPrice.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

      const allowed = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'UPDATE',
        data: {
          id: 'fab_1',
          name: 'Royal Silk Updated',
        },
        auth: { authenticated: true, role: 'store_manager', staffId: 'usr_mgr', assignedLocationId: 'loc_main' },
      });
      expect(allowed.allowed).toBe(true);
    });

    it('blocks client reads of private staff_credentials_private even for super_admin', () => {
      const readPriv = authorizeMySqlOperation({
        table: 'staff_credentials_private',
        operation: 'READ',
        auth: { authenticated: true, role: 'super_admin', staffId: 'usr_superadmin' },
      });
      expect(readPriv.allowed).toBe(false);
      expect(readPriv.code).toBe('CREDENTIAL_ISOLATED');
    });
  });

  describe('2. Server-Verified Session Tokens & Credential Hashing (No Plaintext Fallback)', () => {
    it('hashes credentials with scrypt and rejects plaintext strings or tampered digests', () => {
      const { hash, salt } = hashSecretScrypt('P@ssword123!');
      expect(hash.startsWith('scrypt$')).toBe(true);
      expect(verifySecretAgainstStoredHash('P@ssword123!', hash, salt)).toBe(true);
      expect(verifySecretAgainstStoredHash('WrongPassword', hash, salt)).toBe(false);
      // Plaintext stored in storedHash must NEVER match
      expect(verifySecretAgainstStoredHash('P@ssword123!', 'P@ssword123!')).toBe(false);
      // Empty / missing credentials must NEVER match
      expect(verifySecretAgainstStoredHash('', hash, salt)).toBe(false);
      expect(verifySecretAgainstStoredHash('P@ssword123!', null, salt)).toBe(false);
    });

    it('issues HMAC-signed terminal tokens and rejects tampered role or branch claims', () => {
      const token = issueSessionTokenForUser(
        {
          id: 'usr_cashier_1',
          username: 'cashier1',
          name: 'Amara',
          role: 'cashier',
          assignedLocationId: 'loc_branch_a',
        },
        TEST_SIGNING_SECRET
      );

      const verified = verifyErpToken(token, TEST_SIGNING_SECRET);
      expect(verified).not.toBeNull();
      expect(verified?.role).toBe('cashier');
      expect(verified?.assignedLocationId).toBe('loc_branch_a');

      // Simulate client tampering payload segment to escalate cashier -> super_admin
      const [, originalSig] = token.split('.');
      const spoofedBody = Buffer.from(
        JSON.stringify({
          staffId: 'usr_cashier_1',
          username: 'cashier1',
          role: 'super_admin',
          assignedLocationId: 'all',
          iat: Date.now(),
          exp: Date.now() + 60000,
        })
      )
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
      const tamperedToken = `${spoofedBody}.${originalSig}`;
      expect(verifyErpToken(tamperedToken, TEST_SIGNING_SECRET)).toBeNull();

      // Unsigned header / wrong secret extraction returns null
      const fakeReq = {
        headers: {
          authorization: `Bearer ${tamperedToken}`,
          'x-staff-role': 'super_admin',
        },
      } as any;
      expect(extractErpSessionFromRequest(fakeReq, TEST_SIGNING_SECRET)).toBeNull();

      // Valid bearer extraction derives authoritative role & branch strictly from signed token
      const validReq = {
        headers: {
          authorization: `Bearer ${token}`,
          'x-staff-role': 'super_admin', // Spoofed header ignored
        },
      } as any;
      const extracted = extractErpSessionFromRequest(validReq, TEST_SIGNING_SECRET);
      expect(extracted?.staffId).toBe('usr_cashier_1');
      expect(extracted?.role).toBe('cashier');
      expect(userHasBranchAccess(extracted!, 'loc_branch_a')).toBe(true);
      expect(userHasBranchAccess(extracted!, 'loc_branch_b')).toBe(false);
    });

    it('rejects expired tokens', () => {
      const expired = signErpToken(
        {
          staffId: 'usr_mgr',
          username: 'mgr',
          role: 'store_manager',
          assignedLocationId: 'loc_main',
          iat: Date.now() - 120000,
          exp: Date.now() - 1000,
        },
        TEST_SIGNING_SECRET
      );
      expect(verifyErpToken(expired, TEST_SIGNING_SECRET)).toBeNull();
    });
  });

  describe('3. Single-Use Manager Override Tokens & RBAC Action Matrix', () => {
    it('enforces single-use override consumption, branch binding, action binding, and RBAC', () => {
      expect(rolePermitsAction('cashier', 'sale_void')).toBe(false);
      expect(rolePermitsAction('cashier', 'stock_adjustment')).toBe(false);
      expect(rolePermitsAction('store_manager', 'sale_void')).toBe(true);

      // Cashier-signed override token must fail consumption even if HMAC is valid
      const cashierOverride = issueOverrideToken(
        { id: 'usr_cashier_1', name: 'Amara', role: 'cashier' },
        'stock_adjustment',
        'loc_main',
        TEST_SIGNING_SECRET
      );
      const deniedCashier = consumeOverrideToken(
        cashierOverride,
        'stock_adjustment',
        'loc_main',
        TEST_SIGNING_SECRET
      );
      expect(deniedCashier.valid).toBe(false);

      // Manager-signed override token succeeds once, then replay fails
      const mgrOverride = issueOverrideToken(
        { id: 'usr_mgr_1', name: 'Kavi', role: 'store_manager' },
        'stock_adjustment',
        'loc_main',
        TEST_SIGNING_SECRET
      );

      // Branch mismatch fails before consumption
      const wrongBranch = consumeOverrideToken(
        mgrOverride,
        'stock_adjustment',
        'loc_other',
        TEST_SIGNING_SECRET
      );
      expect(wrongBranch.valid).toBe(false);

      // Action mismatch fails before consumption
      const wrongAction = consumeOverrideToken(
        mgrOverride,
        'sale_void',
        'loc_main',
        TEST_SIGNING_SECRET
      );
      expect(wrongAction.valid).toBe(false);

      // Matching action & branch succeeds once
      const firstUse = consumeOverrideToken(
        mgrOverride,
        'stock_adjustment',
        'loc_main',
        TEST_SIGNING_SECRET
      );
      expect(firstUse.valid).toBe(true);
      expect(firstUse.claims?.approverId).toBe('usr_mgr_1');

      // Replay must fail immediately
      const replay = consumeOverrideToken(
        mgrOverride,
        'stock_adjustment',
        'loc_main',
        TEST_SIGNING_SECRET
      );
      expect(replay.valid).toBe(false);
      expect(replay.reason).toContain('already used');
    });
  });
});
