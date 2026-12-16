import { describe, it, expect } from 'vitest';
import {
  authorizeMySqlOperation,
  hasValidVoidAudit,
  isDangerousMigrationSql,
  isValidSqlIdentifier,
  normalizeMysqlTableName,
} from '../utils/mysqlSecurityPolicy';

describe('MySQL Security Policy & RBAC Parity with Firestore Rules', () => {
  it('validates SQL identifiers and camelCase-to-snake_case normalization', () => {
    expect(isValidSqlIdentifier('staff_users')).toBe(true);
    expect(isValidSqlIdentifier('storeSettings')).toBe(true);
    expect(isValidSqlIdentifier('sales; DROP TABLE users;--')).toBe(false);
    expect(normalizeMysqlTableName('storeSettings')).toBe('store_settings');
    expect(normalizeMysqlTableName('cashTransactions')).toBe('cash_transactions');
  });

  it('rejects dangerous SQL migration statements', () => {
    expect(isDangerousMigrationSql('CREATE TABLE IF NOT EXISTS sales (id VARCHAR(64));')).toBeNull();
    expect(isDangerousMigrationSql('SELECT * FROM staff_users INTO OUTFILE "/tmp/dump.txt"')).toBe('INTO OUTFILE');
    expect(isDangerousMigrationSql('LOAD DATA LOCAL INFILE "/etc/passwd" INTO TABLE logs')).toBe('LOAD DATA LOCAL INFILE');
    expect(isDangerousMigrationSql('GRANT ALL PRIVILEGES ON *.* TO evil@localhost')).toBe('GRANT ALL');
  });

  it('requires super_admin privileges for SQL schema migration unless in bootstrap mode', () => {
    expect(
      authorizeMySqlOperation({
        table: '*',
        operation: 'MIGRATE',
        auth: { authenticated: true, role: 'cashier' },
      }).allowed
    ).toBe(false);

    expect(
      authorizeMySqlOperation({
        table: '*',
        operation: 'MIGRATE',
        auth: { authenticated: true, role: 'super_admin' },
      }).allowed
    ).toBe(true);

    expect(
      authorizeMySqlOperation({
        table: '*',
        operation: 'MIGRATE',
        auth: { authenticated: true, role: 'super_admin', isBootstrapMode: true },
      }).allowed
    ).toBe(true);
  });

  it('allows public reads only on public storefront tables and blocks sensitive financial tables for guests', () => {
    const guest = { authenticated: false, role: 'guest' };

    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'READ', auth: guest }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'pricing_rules', operation: 'READ', auth: guest }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'branch_chats', operation: 'READ', auth: guest }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'locations', operation: 'READ', auth: guest }).allowed).toBe(true);
    expect(authorizeMySqlOperation({ table: 'store_settings', operation: 'READ', auth: guest }).allowed).toBe(true);

    const salesRead = authorizeMySqlOperation({ table: 'sales', operation: 'READ', auth: guest });
    expect(salesRead.allowed).toBe(false);
    expect(salesRead.statusCode).toBe(401);

    expect(authorizeMySqlOperation({ table: 'staff_users', operation: 'READ', auth: guest }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'customers', operation: 'READ', auth: guest }).allowed).toBe(false);
  });

  it('blocks unauthenticated guest writes on branch_chats and enforces bounded guest writes for storefront_sessions only', () => {
    const guest = { authenticated: false, role: 'guest' };

    expect(
      authorizeMySqlOperation({
        table: 'branch_chats',
        operation: 'INSERT',
        data: { customerName: 'Asha', message: 'Do you have Kanchipuram silk?' },
        auth: guest,
      }).allowed
    ).toBe(false);

    expect(
      authorizeMySqlOperation({
        table: 'branch_chats',
        operation: 'INSERT',
        data: { customerName: 'Asha', message: 'x'.repeat(2005) },
        auth: guest,
      }).allowed
    ).toBe(false);

    expect(
      authorizeMySqlOperation({
        table: 'storefront_sessions',
        operation: 'INSERT',
        data: { durationSeconds: 120, deviceType: 'mobile' },
        auth: guest,
      }).allowed
    ).toBe(true);

    expect(
      authorizeMySqlOperation({
        table: 'storefront_sessions',
        operation: 'INSERT',
        data: { durationSeconds: 999999, deviceType: 'mobile' },
        auth: guest,
      }).allowed
    ).toBe(false);

    expect(
      authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'INSERT',
        data: { name: 'Hacked Fabric', retailPrice: 1 },
        auth: guest,
      }).allowed
    ).toBe(false);
  });

  it('restricts staff_users and store_settings mutations strictly to super_admin', () => {
    const manager = { authenticated: true, role: 'branch_admin', staffId: 'u_mgr' };
    const superAdmin = { authenticated: true, role: 'super_admin', staffId: 'u_admin' };

    expect(
      authorizeMySqlOperation({
        table: 'staff_users',
        operation: 'INSERT',
        data: { username: 'newcashier', role: 'cashier' },
        auth: manager,
      }).allowed
    ).toBe(false);

    expect(
      authorizeMySqlOperation({
        table: 'staff_users',
        operation: 'INSERT',
        data: { username: 'newcashier', role: 'cashier' },
        auth: superAdmin,
      }).allowed
    ).toBe(true);

    expect(
      authorizeMySqlOperation({
        table: 'store_settings',
        operation: 'UPDATE',
        data: { businessName: 'New Name' },
        auth: manager,
      }).allowed
    ).toBe(false);

    expect(
      authorizeMySqlOperation({
        table: 'store_settings',
        operation: 'UPDATE',
        data: { businessName: 'New Name' },
        auth: superAdmin,
      }).allowed
    ).toBe(true);
  });

  it('makes activity_logs append-only and enforces voidReason + authorizedBy for voided sales/cash transactions', () => {
    const superAdmin = { authenticated: true, role: 'super_admin', staffId: 'u_admin' };
    const cashier = { authenticated: true, role: 'cashier', staffId: 'u_cashier', assignedLocationId: 'loc_main' };

    expect(
      authorizeMySqlOperation({
        table: 'activity_logs',
        operation: 'INSERT',
        data: { action: 'LOGIN' },
        auth: cashier,
      }).allowed
    ).toBe(true);

    expect(
      authorizeMySqlOperation({
        table: 'activity_logs',
        operation: 'UPDATE',
        data: { action: 'TAMPERED' },
        auth: superAdmin,
      }).allowed
    ).toBe(false);

    expect(hasValidVoidAudit({ status: 'COMPLETED' })).toBe(true);
    expect(hasValidVoidAudit({ status: 'VOIDED', voidReason: 'x', authorizedBy: 'u_admin' })).toBe(false);
    expect(hasValidVoidAudit({ status: 'VOIDED', voidReason: 'Customer cancelled bill', authorizedBy: 'u_admin' })).toBe(true);

    // Generic mutate endpoint MUST block all direct sales & cash_transactions writes even with voidReason
    const genericSaleVoid = authorizeMySqlOperation({
      table: 'sales',
      operation: 'UPDATE',
      data: {
        status: 'VOIDED',
        voidReason: 'Duplicate bill entry',
        authorizedBy: 'u_admin',
        grandTotal: 1500,
      },
      auth: cashier,
    });
    expect(genericSaleVoid.allowed).toBe(false);
    expect(genericSaleVoid.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    const genericCashVoid = authorizeMySqlOperation({
      table: 'cash_transactions',
      operation: 'UPDATE',
      data: { status: 'VOIDED', voidReason: 'Misentry', authorizedBy: 'u_mgr' },
      auth: superAdmin,
    });
    expect(genericCashVoid.allowed).toBe(false);
    expect(genericCashVoid.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
  });

  it('validates prices, blocks direct stockByLocation writes on fabrics, and restricts master deletions by role', () => {
    const cashier = { authenticated: true, role: 'cashier', staffId: 'u_cashier', assignedLocationId: 'loc_main' };
    const manager = { authenticated: true, role: 'store_manager', staffId: 'u_mgr', assignedLocationId: 'loc_main' };
    const superAdmin = { authenticated: true, role: 'super_admin', staffId: 'u_admin' };

    expect(
      authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'INSERT',
        data: { name: 'Silk', retailPrice: -50 },
        auth: cashier,
      }).allowed
    ).toBe(false);

    const directStockUpdate = authorizeMySqlOperation({
      table: 'fabrics',
      operation: 'UPDATE',
      data: { name: 'Silk', retailPrice: 500, stockByLocation: { loc_main: 999 } },
      auth: superAdmin,
    });
    expect(directStockUpdate.allowed).toBe(false);
    expect(directStockUpdate.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    expect(
      authorizeMySqlOperation({
        table: 'bank_accounts',
        operation: 'INSERT',
        data: { accountNumber: '123456' },
        auth: cashier,
      }).allowed
    ).toBe(false);

    const mgrBankInsert = authorizeMySqlOperation({
      table: 'bank_accounts',
      operation: 'INSERT',
      data: { accountNumber: '123456' },
      auth: manager,
    });
    expect(mgrBankInsert.allowed).toBe(false);
    expect(mgrBankInsert.statusCode).toBe(403);
    expect(mgrBankInsert.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    expect(authorizeMySqlOperation({ table: 'sales', operation: 'DELETE', data: { id: 's1' }, auth: superAdmin }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'DELETE', data: { id: 'f1' }, auth: cashier }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'DELETE', data: { id: 'f1' }, auth: manager }).allowed).toBe(true);
  });
});
