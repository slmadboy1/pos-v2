import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { hashSecretScrypt, issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { SERVER_MYSQL_MIGRATIONS } from '../server/mysqlMigrations';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import type { UserRole } from '../types';
import {
  DEFAULT_DASHBOARD_VISIBILITY_SETTINGS,
  getAllDashboardToggleKeys,
  resolveDashboardVisibility,
} from '../utils/dashboardVisibility';
import {
  mergePreservedStoreSettings,
  unwrapMysqlStoreSettingsRow,
} from '../utils/systemBackupUtils';

const SIGNING_SECRET = 'dashboard_settings_mysql_test_secret_32!';
const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function tokenFor(role: UserRole) {
  return issueSessionTokenForUser(
    {
      id: `usr_${role}`,
      username: role,
      name: `Test ${role}`,
      role,
      assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : 'loc_main',
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

const SHOW_COLS: Record<string, string[]> = {
  store_settings: ['id', 'featureModules', 'settingsJson', 'updatedAt'],
  locations: ['id', 'name', 'code', 'type', 'address', 'phone', 'taxNumber', 'email', 'managerName', 'branchSettings'],
  staff_users: ['id', 'name', 'username', 'role', 'assignedLocationId', 'phone', 'email', 'active', 'sessionVersion'],
  audit_events: ['id', 'eventType', 'actorId', 'actorName', 'actorRole', 'targetEntity', 'targetId', 'summary', 'createdAt'],
  whatsapp_provider_secrets: ['id', 'metaAccessToken', 'twilioAuthToken', 'customWebhookSecret', 'updatedAt', 'updatedBy'],
};

async function createSettingsHarness() {
  const mysql = new AcidSqlCluster();
  const pw = hashSecretScrypt('SuperPass!123');
  for (const role of ['super_admin', 'branch_admin', 'accountant', 'cashier'] as UserRole[]) {
    mysql.seedTable('staff_users', [
      {
        id: `usr_${role}`,
        username: role,
        name: `Test ${role}`,
        role,
        assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : 'loc_main',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    mysql.seedTable('staff_credentials_private', [
      {
        staffId: `usr_${role}`,
        username: role,
        passwordHash: pw.hash,
        pinHash: '',
        credentialSalt: pw.salt,
      },
    ]);
  }
  mysql.seedTable('store_settings', [
    {
      id: 'global_config',
      featureModules: JSON.stringify({ enableAccounting: true }),
      settingsJson: JSON.stringify({
        businessName: 'RAZT Textiles',
        currencySymbol: 'PKR',
        databaseConfig: { activeProvider: 'mysql', host: 'db.local', port: 3306, password: 'SECRET' },
      }),
      updatedAt: '2026-06-01T00:00:00.000Z',
    },
  ]);

  const createConn = async () => {
    const conn: any = await mysql.createConnection();
    const origQuery = conn.query.bind(conn);
    conn.query = async (sqlRaw: string, params?: any[]) => {
      const m = String(sqlRaw || '').trim().match(/^SHOW\s+COLUMNS\s+FROM\s+`?([a-zA-Z0-9_]+)`?$/i);
      if (m && SHOW_COLS[m[1]]) return [SHOW_COLS[m[1]].map((Field) => ({ Field })), []];
      return origQuery(sqlRaw, params);
    };
    conn.execute = conn.query;
    return conn;
  };

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: createConn,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  activeServers.push(server);
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const post = async (route: string, body: any, role: UserRole) => {
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor(role)}`,
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };

  return { mysql, post };
}

describe('Dashboard & Widgets Settings + MySQL Persistence', () => {
  it('defaults every dashboard toggle to visible and merges partial overrides safely', () => {
    const defaults = resolveDashboardVisibility(undefined);
    expect(defaults.defaultViewMode).toBe('executive');
    for (const key of getAllDashboardToggleKeys()) {
      expect(defaults[key]).toBe(true);
    }

    const partial = resolveDashboardVisibility({
      defaultViewMode: 'operations',
      showWebsiteAnalytics: false,
      chequeShowWithParties: false,
    });
    expect(partial.defaultViewMode).toBe('operations');
    expect(partial.showWebsiteAnalytics).toBe(false);
    expect(partial.chequeShowWithParties).toBe(false);
    expect(partial.showChequeWidgetOnOperations).toBe(true);
    expect(partial.chequeShowDueToday).toBe(true);
  });

  it('persists dashboardSettings and chequeManagerSettings in MySQL store_settings.settingsJson and shares them with all roles', async () => {
    const { mysql, post } = await createSettingsHarness();

    const customDashboard = {
      ...DEFAULT_DASHBOARD_VISIBILITY_SETTINGS,
      defaultViewMode: 'operations' as const,
      showWebsiteAnalytics: false,
      showIntelCashTab: false,
      chequeShowQuickNavLinks: false,
    };
    const customChequeSettings = {
      validityDays: 120,
      expiryWarningDays: 10,
      autoExpiryReminders: true,
      backupRetentionDays: 45,
      autoDailyBackup: true,
      defaultBanksByPartyKey: { 'ali traders': 'HBL' },
    };

    // Non-super-admin cannot overwrite global settings in MySQL
    const forbidden = await post(
      '/api/erp/mysql/settings/save',
      { settings: { dashboardSettings: customDashboard } },
      'branch_admin'
    );
    expect(forbidden.status).toBe(403);

    // Super Admin saves settings authoritatively to MySQL
    const saved = await post(
      '/api/erp/mysql/settings/save',
      {
        settings: {
          businessName: 'RAZT Textiles',
          featureModules: { enableAccounting: true },
          dashboardSettings: customDashboard,
          chequeManagerSettings: customChequeSettings,
        },
      },
      'super_admin'
    );
    expect(saved.status).toBe(200);

    const row = mysql.getRows('store_settings')[0];
    const parsed = JSON.parse(row.settingsJson);
    expect(parsed.dashboardSettings).toEqual(customDashboard);
    expect(parsed.chequeManagerSettings).toEqual(customChequeSettings);

    // Every role receives dashboardSettings and chequeManagerSettings (without secrets)
    for (const role of ['super_admin', 'branch_admin', 'accountant', 'cashier'] as UserRole[]) {
      const q = await post('/api/erp/query/settings', {}, role);
      expect(q.status).toBe(200);
      expect(q.data.settings.dashboardSettings).toEqual(customDashboard);
      expect(q.data.settings.chequeManagerSettings).toEqual(customChequeSettings);
      if (role !== 'super_admin') {
        expect(q.data.settings.databaseConfig).toBeUndefined();
      }
    }

    // Backup/restore helpers preserve dashboardSettings and chequeManagerSettings while keeping live DB creds
    const unwrapped = unwrapMysqlStoreSettingsRow(row);
    expect(unwrapped?.dashboardSettings).toEqual(customDashboard);
    expect(unwrapped?.chequeManagerSettings).toEqual(customChequeSettings);

    const merged = mergePreservedStoreSettings(unwrapped!, {
      databaseConfig: { activeProvider: 'mysql', host: 'prod-db', port: 3306, password: 'LIVE' } as any,
    });
    expect(merged.dashboardSettings).toEqual(customDashboard);
    expect(merged.chequeManagerSettings).toEqual(customChequeSettings);
    expect((merged as any).databaseConfig.password).toBe('LIVE');
  });

  it('fails closed with 503 when store_settings.settingsJson or whatsapp_provider_secrets are missing in MySQL', async () => {
    const mysql = new AcidSqlCluster();
    const pw = hashSecretScrypt('SuperPass!123');
    mysql.seedTable('staff_users', [
      {
        id: 'usr_super_admin',
        username: 'super_admin',
        name: 'Test super_admin',
        role: 'super_admin',
        assignedLocationId: 'all',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    mysql.seedTable('staff_credentials_private', [
      {
        staffId: 'usr_super_admin',
        username: 'super_admin',
        passwordHash: pw.hash,
        pinHash: '',
        credentialSalt: pw.salt,
      },
    ]);
    mysql.seedTable('store_settings', [
      { id: 'global_config', featureModules: '{}', updatedAt: '2026-06-01T00:00:00.000Z' },
    ]);

    const legacyCols: Record<string, string[]> = {
      store_settings: ['id', 'featureModules', 'updatedAt'], // intentionally missing settingsJson
      staff_users: SHOW_COLS.staff_users,
      audit_events: SHOW_COLS.audit_events,
    };

    const createConn = async () => {
      const conn: any = await mysql.createConnection();
      const origQuery = conn.query.bind(conn);
      conn.query = async (sqlRaw: string, params?: any[]) => {
        const m = String(sqlRaw || '').trim().match(/^SHOW\s+COLUMNS\s+FROM\s+`?([a-zA-Z0-9_]+)`?$/i);
        if (m) return [(legacyCols[m[1]] || []).map((Field) => ({ Field })), []];
        return origQuery(sqlRaw, params);
      };
      conn.execute = conn.query;
      return conn;
    };

    const app = express();
    app.use(express.json({ limit: '2mb' }));
    registerErpServerRoutes({
      app,
      signingSecret: SIGNING_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'MySQL Error',
      createConnection: createConn,
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    activeServers.push(server);
    const addr = server.address() as any;

    const saveRes = await fetch(`http://127.0.0.1:${addr.port}/api/erp/mysql/settings/save`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor('super_admin')}`,
      },
      body: JSON.stringify({ settings: { businessName: 'Must Not Silently Drop' } }),
    });
    expect(saveRes.status).toBe(503);
    const saveJson = await saveRes.json();
    expect(saveJson.code).toBe('SCHEMA_COLUMN_MISSING');

    const waRes = await fetch(`http://127.0.0.1:${addr.port}/api/erp/whatsapp/config/save`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor('super_admin')}`,
      },
      body: JSON.stringify({ whatsAppSettings: { provider: 'wa_link' } }),
    });
    expect(waRes.status).toBe(503);
    const waJson = await waRes.json();
    expect(waJson.code).toBe('SCHEMA_TABLE_MISSING');
  });

  it('persists WhatsApp config + secrets, operational settings projection, and branch locations with branchSettings in MySQL', async () => {
    const { mysql, post } = await createSettingsHarness();
    mysql.seedTable('whatsapp_provider_secrets', []);
    mysql.seedTable('locations', []);

    // Persist WhatsApp config + secret
    const waSave = await post(
      '/api/erp/whatsapp/config/save',
      {
        whatsAppSettings: {
          enabled: true,
          provider: 'meta_cloud',
          metaPhoneNumberId: '9876543210',
          defaultCountryCode: '+94',
        },
        secrets: { metaAccessToken: 'tok_secret_xyz' },
      },
      'super_admin'
    );
    expect(waSave.status).toBe(200);
    expect(waSave.data.whatsAppSettings.hasMetaAccessToken).toBe(true);
    expect(waSave.data.whatsAppSettings.metaAccessToken).toBeUndefined();
    expect(mysql.getRows('whatsapp_provider_secrets')[0].metaAccessToken).toBe('tok_secret_xyz');

    // Operational settings projection shares non-secret UI/receipt/loyalty/printer settings with cashiers
    const fullSave = await post(
      '/api/erp/mysql/settings/save',
      {
        settings: {
          businessName: 'RAZT Silk',
          loyaltySettings: { enabled: true, pointsPerUnitCurrency: 2 },
          receiptColumns: { showSku: true, showDiscount: true },
          selectedReceiptPrinterId: 'printer_thermal_80',
          themeMode: 'dark',
          rolePermissions: { cashier: { canAccessPos: true, canManageSettings: false } },
          roleModuleFeatures: { cashier: { 'pos:discounts': false } },
        },
      },
      'super_admin'
    );
    expect(fullSave.status).toBe(200);

    const cashierSettings = await post('/api/erp/query/settings', {}, 'cashier');
    expect(cashierSettings.status).toBe(200);
    expect(cashierSettings.data.settings.loyaltySettings).toEqual({ enabled: true, pointsPerUnitCurrency: 2 });
    expect(cashierSettings.data.settings.selectedReceiptPrinterId).toBe('printer_thermal_80');
    expect(cashierSettings.data.settings.themeMode).toBe('dark');

    // Branch location with branchSettings JSON persists via MySQL operational commit
    const locRes = await post(
      '/api/erp/mysql/operational/commit',
      {
        operations: [
          {
            op: 'set',
            collection: 'locations',
            docId: 'loc_colombo',
            data: {
              id: 'loc_colombo',
              name: 'Colombo Flagship',
              code: 'CMB',
              type: 'showroom',
              address: '12 Galle Rd',
              phone: '+94112223344',
              taxNumber: 'VAT-123',
              email: 'colombo@razt.lk',
              managerName: 'Nadia',
              branchSettings: { useCustomReceiptProfile: true, branchInvoicePrefix: 'CMB' },
            },
          },
        ],
      },
      'super_admin'
    );
    expect(locRes.status).toBe(200);
    const locRow = mysql.getRows('locations').find((r: any) => r.id === 'loc_colombo');
    expect(locRow).toBeTruthy();
    expect(locRow.email).toBe('colombo@razt.lk');
    expect(locRow.managerName).toBe('Nadia');
    expect(JSON.parse(locRow.branchSettings)).toEqual({
      useCustomReceiptProfile: true,
      branchInvoicePrefix: 'CMB',
    });
  });

  it('includes migration_011 and canonical MySQL schema columns for locations, whatsapp_notifications, and whatsapp_crm_rules', () => {
    const mig = SERVER_MYSQL_MIGRATIONS.find((m) => m.version === 'migration_011');
    expect(mig).toBeTruthy();
    const joined = mig!.statements.join('\n');
    expect(joined).toContain('`locations` ADD COLUMN `email`');
    expect(joined).toContain('`locations` ADD COLUMN `managerName`');
    expect(joined).toContain('`locations` ADD COLUMN `branchSettings`');
    expect(joined).toContain('`whatsapp_notifications` ADD COLUMN `referenceId`');
    expect(joined).toContain('`whatsapp_crm_rules` ADD COLUMN `cooldownHours`');

    const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'database/razt_mysql_schema.sql'), 'utf8');
    expect(schemaSql).toContain('`branchSettings` JSON');
    expect(schemaSql).toContain('`referenceId` VARCHAR(128)');
    expect(schemaSql).toContain('`cooldownHours` INT NOT NULL DEFAULT 48');
  });
});
