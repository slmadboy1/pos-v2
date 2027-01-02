import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertSafeWebhookUrl,
  dispatchViaWhatsAppProvider,
  interpolateWhatsAppTemplate,
  isWithinQuietHours,
  normalizeWhatsAppPhone,
  stripWhatsAppSecretsFromSettings,
} from '../server/whatsappDispatcher';
import {
  buildCampaignAudience,
  enqueueOfflineWhatsAppItem,
  evaluateCrmRuleCandidates,
  flushWhatsAppOutboxQueue,
  formatReadableTimestamp,
  formatWhatsAppTemplateFromSettings,
  isTransientWhatsAppNetworkError,
  loadWhatsAppOutbox,
  normalizePhoneNumber,
  normalizeWhatsAppCampaign,
  normalizeWhatsAppCrmRule,
  normalizeWhatsAppNotification,
  renderWhatsAppTemplate,
  toDbWhatsAppCrmRule,
} from '../services/whatsappService';
import {
  INITIAL_STORE_SETTINGS,
  DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
  INITIAL_WHATSAPP_CRM_RULES,
} from '../data/initialData';
import {
  ALLOWED_MYSQL_TABLES,
  ATOMIC_ERP_ONLY_TABLES,
  BROAD_READ_DISABLED_TABLES,
  OPERATIONAL_WIPE_MYSQL_TABLES,
  authorizeMySqlOperation,
} from '../utils/mysqlSecurityPolicy';
import {
  SYSTEM_BACKUP_MAPPINGS,
  sanitizeStoreSettingsForBackup,
} from '../utils/systemBackupUtils';
import type {
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  SaleTransaction,
  StoreSettings,
  Supplier,
  SupplierPaymentReminder,
  TailoringOrder,
  WholesaleOrder,
} from '../types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
    get length() {
      return map.size;
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
  };
}

describe('WhatsApp Marketing, Automated CRM Alerts & MySQL Parity', () => {
  const originalLocalStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    if (typeof (globalThis as any).localStorage === 'undefined') {
      Object.defineProperty(globalThis, 'localStorage', {
        value: createMemoryStorage(),
        configurable: true,
        writable: true,
      });
    } else {
      (globalThis as any).localStorage.clear();
    }
  });

  afterEach(() => {
    if (originalLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        value: originalLocalStorage,
        configurable: true,
        writable: true,
      });
    }
  });

  describe('SSRF Guard & Webhook Validation', () => {
    it('rejects non-HTTPS, credentials-in-URL, localhost, RFC1918, cloud metadata, and IPv6 ULA/loopback URLs', () => {
      const blockedUrls = [
        '',
        'http://hooks.example.com/wa',
        'https://user:pass@hooks.example.com/wa',
        'https://localhost/webhook',
        'https://sub.localhost:8443/wa',
        'https://printer.local/wa',
        'https://service.internal/wa',
        'https://metadata.google.internal/computeMetadata/v1',
        'https://127.0.0.1/wa',
        'https://10.0.0.5/wa',
        'https://172.16.10.2/wa',
        'https://192.168.1.100/wa',
        'https://169.254.169.254/latest/meta-data',
        'https://[::1]/wa',
        'https://[fe80::1]/wa',
        'https://[fc00::1]/wa',
      ];
      for (const u of blockedUrls) {
        const res = assertSafeWebhookUrl(u);
        expect(res.ok, `Expected SSRF guard to block: ${u}`).toBe(false);
      }

      const valid = assertSafeWebhookUrl('https://hooks.example.com/api/whatsapp/send');
      expect(valid.ok).toBe(true);
    });
  });

  describe('Secret Redaction & Config Sanitization', () => {
    it('strips all WhatsApp gateway secrets while preserving non-secret settings and has* indicators', () => {
      const rawSettings = {
        ...INITIAL_STORE_SETTINGS,
        whatsAppSettings: {
          ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
          provider: 'meta_cloud' as const,
          metaPhoneNumberId: '1092837465',
          hasMetaAccessToken: true,
          metaAccessToken: 'EAAGm0PX4ZCpsBAK_SECRET_TOKEN',
          twilioAuthToken: 'twilio_secret_123',
          customWebhookSecret: 'whsec_super_secret',
        },
      };

      const serverStripped = stripWhatsAppSecretsFromSettings(rawSettings as any);
      expect(serverStripped.whatsAppSettings.metaAccessToken).toBeUndefined();
      expect(serverStripped.whatsAppSettings.twilioAuthToken).toBeUndefined();
      expect(serverStripped.whatsAppSettings.customWebhookSecret).toBeUndefined();
      expect(serverStripped.whatsAppSettings.hasMetaAccessToken).toBe(true);
      expect(serverStripped.whatsAppSettings.metaPhoneNumberId).toBe('1092837465');

      const backupStripped = sanitizeStoreSettingsForBackup(rawSettings as any);
      expect((backupStripped.whatsAppSettings as any).metaAccessToken).toBeUndefined();
      expect((backupStripped.whatsAppSettings as any).twilioAuthToken).toBeUndefined();
      expect((backupStripped.whatsAppSettings as any).customWebhookSecret).toBeUndefined();
      expect(backupStripped.whatsAppSettings?.hasMetaAccessToken).toBe(true);
    });
  });

  describe('Phone Normalization, Quiet Hours & Template Rendering', () => {
    it('normalizes local/international numbers and renders template placeholders cleanly', () => {
      expect(normalizeWhatsAppPhone('0771234567', '+94')).toBe('+94771234567');
      expect(normalizePhoneNumber('077 123 4567', '+94')).toBe('+94771234567');
      expect(normalizeWhatsAppPhone('+1 (555) 234-5678', '+94')).toBe('+15552345678');

      const serverMsg = interpolateWhatsAppTemplate(
        'Hi {{customerName}}, invoice {{invoiceNumber}} is {{currency}}{{amount}}.',
        { customerName: 'Nadia', invoiceNumber: 'MAIN260401001', currency: '₹', amount: '1250.00' }
      );
      expect(serverMsg).toBe('Hi Nadia, invoice MAIN260401001 is ₹1250.00.');

      const clientMsg = renderWhatsAppTemplate('Hello {{customerName}}! Points: {{points}}', {
        customerName: 'Arjun',
        points: 420,
      });
      expect(clientMsg).toBe('Hello Arjun! Points: 420');
    });

    it('detects overnight and daytime quiet hours accurately', () => {
      const overnightCfg = { quietHoursEnabled: true, quietHoursStart: '21:30', quietHoursEnd: '08:30' };
      expect(isWithinQuietHours(overnightCfg, new Date('2026-06-15T22:15:00'))).toBe(true);
      expect(isWithinQuietHours(overnightCfg, new Date('2026-06-15T06:45:00'))).toBe(true);
      expect(isWithinQuietHours(overnightCfg, new Date('2026-06-15T14:00:00'))).toBe(false);

      const offCfg = { quietHoursEnabled: false, quietHoursStart: '21:30', quietHoursEnd: '08:30' };
      expect(isWithinQuietHours(offCfg, new Date('2026-06-15T23:00:00'))).toBe(false);
    });
  });

  describe('Campaign Audience Segmentation', () => {
    const customers = [
      { id: 'c1', name: 'Kavya Silk House', phone: '0771112233', email: '', city: 'Colombo', loyaltyTier: 'Gold Silk', loyaltyPoints: 650, totalPurchases: 120000, creditLimit: 0, outstandingBalance: 0 },
      { id: 'c2', name: 'Rohan Traders', phone: '0772223344', email: '', city: 'Kandy', loyaltyTier: 'Silver Loom', loyaltyPoints: 80, totalPurchases: 25000, creditLimit: 50000, outstandingBalance: 14500 },
      { id: 'c3', name: 'Meera Boutique', phone: '0773334455', email: '', city: 'Colombo', loyaltyTier: 'Bronze Weaver', loyaltyPoints: 20, totalPurchases: 9000, creditLimit: 0, outstandingBalance: 0 },
      { id: 'c4', name: 'No Phone Walk-in', phone: '', email: '', city: 'Colombo', loyaltyTier: 'Bronze Weaver', loyaltyPoints: 0, totalPurchases: 1000, creditLimit: 0, outstandingBalance: 0 },
    ] as unknown as Customer[];

    const creditAccounts = [
      { customerId: 'c2', customerName: 'Rohan Traders', customerPhone: '0772223344', creditLimit: 50000, creditPeriodDays: 30, totalCreditSales: 14500, totalPaymentsReceived: 0, outstandingBalance: 14500, isBlocked: false },
    ] as unknown as CustomerCreditAccount[];

    const tailoringOrders = [
      { id: 't1', orderNumber: 'TLR-101', customerId: 'c3', customerName: 'Meera Boutique', status: 'ready_for_delivery' },
    ] as unknown as TailoringOrder[];

    const wholesaleOrders = [
      { id: 'w1', buyerName: 'Kavya Silk House', phone: '0771112233' },
    ] as unknown as WholesaleOrder[];

    const sales = [
      { id: 's1', customerId: 'c3', date: new Date().toISOString(), status: 'completed' },
    ] as unknown as SaleTransaction[];

    it('filters recipients cleanly across segments and targetCity without duplicate phone numbers', () => {
      const all = buildCampaignAudience({
        segment: 'all_customers',
        customers,
        creditAccounts,
        tailoringOrders,
        wholesaleOrders,
        sales,
      });
      expect(all.map((r) => r.customerId)).toEqual(['c1', 'c2', 'c3']);

      const colomboOnly = buildCampaignAudience({
        segment: 'all_customers',
        customers,
        creditAccounts,
        tailoringOrders,
        wholesaleOrders,
        sales,
        targetCity: 'Colombo',
      });
      expect(colomboOnly.map((r) => r.customerId)).toEqual(['c1', 'c3']);

      const vip = buildCampaignAudience({
        segment: 'vip_loyalty',
        customers,
        creditAccounts,
        tailoringOrders,
        wholesaleOrders,
        sales,
      });
      expect(vip.map((r) => r.customerId)).toEqual(['c1']);

      const overdue = buildCampaignAudience({
        segment: 'overdue_credit',
        customers,
        creditAccounts,
        tailoringOrders,
        wholesaleOrders,
        sales,
      });
      expect(overdue.map((r) => r.customerId)).toEqual(['c2']);

      const tailoring = buildCampaignAudience({
        segment: 'tailoring_customers',
        customers,
        creditAccounts,
        tailoringOrders,
        wholesaleOrders,
        sales,
      });
      expect(tailoring.map((r) => r.customerId)).toEqual(['c3']);
    });
  });

  describe('Automated CRM Trigger Evaluation & Cooldown Deduplication', () => {
    it('identifies matching customers/suppliers across credit, cheque, tailoring & supplier reminders while honoring cooldowns', () => {
      const now = new Date('2026-06-15T12:00:00Z');
      const settings: StoreSettings = {
        ...INITIAL_STORE_SETTINGS,
        businessName: 'RAZT Silk Mills',
        currencySymbol: '₹',
      };

      const customers = [
        { id: 'c1', name: 'Ananya Studio', phone: '+919876543210', email: '', city: 'Mumbai', loyaltyTier: 'Gold Silk', loyaltyPoints: 700, totalPurchases: 60000, creditLimit: 50000, outstandingBalance: 8200, locationId: 'loc_main' },
        { id: 'c2', name: 'Dev Fabrics', phone: '+919811112222', email: '', city: 'Surat', loyaltyTier: 'Silver Loom', loyaltyPoints: 100, totalPurchases: 15000, creditLimit: 50000, outstandingBalance: 4500, locationId: 'loc_main' },
      ] as unknown as Customer[];

      const creditAccounts = [
        { customerId: 'c1', customerName: 'Ananya Studio', customerPhone: '+919876543210', creditLimit: 50000, creditPeriodDays: 30, totalCreditSales: 8200, totalPaymentsReceived: 0, outstandingBalance: 8200, isBlocked: false, earliestOverdueDate: '2026-06-10' },
        { customerId: 'c2', customerName: 'Dev Fabrics', customerPhone: '+919811112222', creditLimit: 50000, creditPeriodDays: 30, totalCreditSales: 4500, totalPaymentsReceived: 0, outstandingBalance: 4500, isBlocked: false, earliestOverdueDate: '2026-06-10' },
      ] as unknown as CustomerCreditAccount[];

      const cheques = [
        { id: 'chq1', chequeNumber: '908112', type: 'received', partyId: 'c2', partyName: 'Dev Fabrics', partyType: 'customer', locationId: 'loc_main', amount: 12000, status: 'pending', dueDate: '2026-06-16', bankName: 'HDFC' },
        { id: 'chq2', chequeNumber: '908113', type: 'received', partyId: 'c1', partyName: 'Ananya Studio', partyType: 'customer', locationId: 'loc_main', amount: 9500, status: 'bounced', dueDate: '2026-06-12', bankName: 'ICICI' },
      ] as unknown as ChequeRecord[];

      const tailoringOrders = [
        { id: 't1', orderNumber: 'TLR-501', customerId: 'c2', customerName: 'Dev Fabrics', customerPhone: '+919811112222', locationId: 'loc_main', garmentType: 'Kurta Set', status: 'ready_for_delivery', balanceDue: 650 },
      ] as unknown as TailoringOrder[];

      const suppliers = [
        { id: 'sup1', name: 'Varanasi Looms', phone: '+919900001111' },
      ] as unknown as Supplier[];

      const supplierPaymentReminders = [
        { id: 'rem1', supplierId: 'sup1', supplierName: 'Varanasi Looms', amount: 42000, reminderType: 'one_time', nextDueDate: '2026-06-16', status: 'active', createdAt: '2026-06-01' },
      ] as unknown as SupplierPaymentReminder[];

      // Pretend c1 credit_overdue already fired 4 hours ago -> inside 48h cooldown window
      const recentCreditRuleId = INITIAL_WHATSAPP_CRM_RULES.find((r) => r.triggerType === 'credit_overdue')!.id;
      const existingNotifications = [
        normalizeWhatsAppNotification({
          id: 'wa_prev_1',
          timestamp: '2026-06-15T08:00:00Z',
          recipientName: 'Ananya Studio',
          recipientPhone: '+919876543210',
          recipientType: 'customer',
          recipientId: 'c1',
          type: 'credit_reminder',
          crmRuleId: recentCreditRuleId,
          message: 'Previous reminder',
          status: 'delivered',
        }),
      ];

      const candidates = evaluateCrmRuleCandidates({
        rules: INITIAL_WHATSAPP_CRM_RULES,
        settings,
        customers,
        creditAccounts,
        cheques,
        tailoringOrders,
        suppliers,
        supplierPaymentReminders,
        sales: [],
        existingNotifications,
        now,
      });

      // c1 skipped by cooldown, c2 triggered for credit_overdue
      const overdueHits = candidates.filter((c) => c.triggerType === 'credit_overdue');
      expect(overdueHits.map((c) => c.customerId)).toEqual(['c2']);

      expect(candidates.some((c) => c.triggerType === 'cheque_due_soon' && c.referenceId === '908112')).toBe(true);
      expect(candidates.some((c) => c.triggerType === 'cheque_bounced' && c.referenceId === '908113')).toBe(true);
      expect(candidates.some((c) => c.triggerType === 'tailoring_ready' && c.referenceId === 'TLR-501')).toBe(true);
      expect(candidates.some((c) => c.triggerType === 'supplier_payment_due' && c.supplierId === 'sup1')).toBe(true);
    });
  });

  describe('Offline Outbox Persistence & Reconnect Auto-Flush', () => {
    it('queues notifications while offline and flushes them when back online', async () => {
      const queued = enqueueOfflineWhatsAppItem({
        recipientName: 'Offline Customer',
        recipientPhone: '+94771234567',
        message: 'Receipt total 1,500',
        type: 'receipt',
        locationId: 'loc_main',
      });

      expect(loadWhatsAppOutbox()).toHaveLength(1);
      expect(loadWhatsAppOutbox()[0].id).toBe(queued.id);

      const paused = await flushWhatsAppOutboxQueue({
        outbox: loadWhatsAppOutbox(),
        isOnline: false,
        forceLocalFallback: true,
      });
      expect(paused.flushedCount).toBe(0);
      expect(paused.remaining).toHaveLength(1);

      const flushed = await flushWhatsAppOutboxQueue({
        outbox: loadWhatsAppOutbox(),
        isOnline: true,
        forceLocalFallback: true,
      });
      expect(flushed.flushedCount).toBe(1);
      expect(flushed.failedCount).toBe(0);
      expect(flushed.remaining).toHaveLength(0);
      expect(flushed.sentNotifications[0].queuedOffline).toBe(true);
      expect(loadWhatsAppOutbox()).toHaveLength(0);

      // Also verify authoritative server dispatch path updates and clears outbox
      const serverQueued = enqueueOfflineWhatsAppItem({
        recipientName: 'Server Sync Customer',
        recipientPhone: '+94775556677',
        message: 'Cheque due reminder',
        type: 'cheque_alert',
        locationId: 'loc_main',
      });
      expect(loadWhatsAppOutbox().some((x) => x.id === serverQueued.id)).toBe(true);

      const serverFlushed = await flushWhatsAppOutboxQueue({
        outbox: loadWhatsAppOutbox(),
        isOnline: true,
        dispatchFn: async (payload) => ({
          success: true,
          notification: normalizeWhatsAppNotification({
            id: 'wa_srv_1',
            customerName: payload.customerName,
            phoneNumber: payload.phoneNumber,
            messageText: payload.messageText,
            type: payload.type,
            status: 'delivered',
            provider: 'meta_cloud',
            createdOffline: payload.createdOffline,
          }),
        }),
      });
      expect(serverFlushed.flushedCount).toBe(1);
      expect(serverFlushed.failedCount).toBe(0);
      expect(serverFlushed.sentNotifications[0].provider).toBe('meta_cloud');
      expect(loadWhatsAppOutbox()).toHaveLength(0);
    });
  });

  describe('MySQL Security Policy, Schema Mappers & Backup Parity', () => {
    it('protects whatsapp_provider_secrets and registers all WhatsApp and extended MySQL tables', () => {
      const requiredTables = [
        'whatsapp_notifications',
        'whatsapp_campaigns',
        'whatsapp_crm_rules',
        'whatsapp_provider_secrets',
        'supplier_payment_reminders',
        'vendor_returns',
      ];
      for (const tbl of requiredTables) {
        expect(ALLOWED_MYSQL_TABLES.has(tbl), `Missing ${tbl} in ALLOWED_MYSQL_TABLES`).toBe(true);
      }

      expect(ATOMIC_ERP_ONLY_TABLES.has('whatsapp_provider_secrets')).toBe(true);
      expect(BROAD_READ_DISABLED_TABLES.has('whatsapp_notifications')).toBe(true);
      expect(BROAD_READ_DISABLED_TABLES.has('whatsapp_campaigns')).toBe(true);
      expect(BROAD_READ_DISABLED_TABLES.has('whatsapp_crm_rules')).toBe(true);

      const superAdmin = { authenticated: true, role: 'super_admin', staffId: 'usr_superadmin' };
      expect(
        authorizeMySqlOperation({ table: 'whatsapp_provider_secrets', operation: 'READ', auth: superAdmin }).allowed
      ).toBe(false);
      expect(
        authorizeMySqlOperation({ table: 'whatsapp_provider_secrets', operation: 'INSERT', data: { id: 'x' }, auth: superAdmin }).allowed
      ).toBe(false);

      const mappedKeys = new Set(SYSTEM_BACKUP_MAPPINGS.map((m) => m.jsonKey));
      expect(mappedKeys.has('whatsAppNotifications')).toBe(true);
      expect(mappedKeys.has('whatsAppCampaigns')).toBe(true);
      expect(mappedKeys.has('whatsAppCrmRules')).toBe(true);
      expect(mappedKeys.has('supplierPaymentReminders')).toBe(true);
      expect(mappedKeys.has('vendorReturns')).toBe(true);

      expect(OPERATIONAL_WIPE_MYSQL_TABLES).toContain('whatsapp_notifications');
      expect(OPERATIONAL_WIPE_MYSQL_TABLES).toContain('whatsapp_campaigns');
      expect(OPERATIONAL_WIPE_MYSQL_TABLES).toContain('whatsapp_crm_rules');
      expect(OPERATIONAL_WIPE_MYSQL_TABLES).toContain('supplier_payment_reminders');
      expect(OPERATIONAL_WIPE_MYSQL_TABLES).toContain('vendor_returns');

      const campaign = normalizeWhatsAppCampaign({
        id: 'wacamp_1',
        name: 'Festival Sale',
        audienceSegment: 'vip_loyalty',
        audienceFilterCity: 'Colombo',
        queuedOfflineCount: 2,
      });
      expect(campaign.targetCity).toBe('Colombo');
      expect(campaign.queuedCount).toBe(2);

      const rule = normalizeWhatsAppCrmRule({
        id: 'crm_1',
        name: 'Credit Overdue',
        triggerType: 'credit_overdue',
        cooldownDays: 3,
      });
      expect(rule.cooldownHours).toBe(72);

      const dbSubDayRule = toDbWhatsAppCrmRule({
        ...rule,
        cooldownHours: 6,
      });
      expect(dbSubDayRule.cooldownHours).toBe(6);
      expect(dbSubDayRule.cooldownDays).toBe(1);
    });
  });

  describe('Templates, Exact Timestamps, Toggles, Transient Errors & Dispatcher Hardening', () => {
    const origFetch = globalThis.fetch;

    afterEach(() => {
      globalThis.fetch = origFetch;
      vi.restoreAllMocks();
    });

    it('renders customized Template Studio templates and falls back when blank', () => {
      const customSettings: StoreSettings = {
        ...INITIAL_STORE_SETTINGS,
        whatsAppSettings: {
          ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
          templates: {
            ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates,
            pos_invoice: 'Receipt {{invoiceNumber}} for {{customerName}} = {{currency}}{{amount}}',
            cheque_bounced: '',
          },
        },
      };

      expect(
        formatWhatsAppTemplateFromSettings(
          customSettings,
          'pos_invoice',
          { invoiceNumber: 'INV-42', customerName: 'Maya', currency: 'Rs.', amount: '2,500' },
          'Fallback {{invoiceNumber}}'
        )
      ).toBe('Receipt INV-42 for Maya = Rs.2,500');

      expect(
        formatWhatsAppTemplateFromSettings(
          customSettings,
          'cheque_bounced',
          { storeName: 'RAZT', chequeNumber: '7788', currency: 'Rs.', amount: '5,000' },
          'Fallback bounce {{chequeNumber}}'
        )
      ).toContain('Cheque #7788');
    });

    it('preserves ISO timestamps for exact cooldowns and formats readable local timestamps consistently', () => {
      const iso = '2026-06-15T08:15:30.000Z';
      const notif = normalizeWhatsAppNotification({
        id: 'wa_iso_1',
        sentAt: iso,
        customerName: 'Test',
        phoneNumber: '+94771112222',
        messageText: 'Hello',
        type: 'receipt',
        status: 'delivered',
      });
      expect(notif.timestamp).toBe(iso);

      const formatted = formatReadableTimestamp(iso);
      const d = new Date(iso);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      expect(formatted).toContain(`${hh}:${mm}`);
      expect(formatted).toContain(String(d.getFullYear()));
    });

    it('classifies transient network/5xx errors for offline queueing while ignoring permanent 4xx errors', () => {
      expect(isTransientWhatsAppNetworkError('Failed to fetch')).toBe(true);
      expect(isTransientWhatsAppNetworkError('Meta Cloud API request timed out.')).toBe(true);
      expect(isTransientWhatsAppNetworkError('Twilio API HTTP 503')).toBe(true);
      expect(isTransientWhatsAppNetworkError('NetworkError when attempting to fetch resource.')).toBe(true);
      expect(isTransientWhatsAppNetworkError('HTTP 400 Invalid phone number')).toBe(false);
      expect(isTransientWhatsAppNetworkError('WhatsApp messaging is currently disabled in Settings.')).toBe(false);
    });

    it('enforces master enabled flag, per-trigger CRM toggles, and exact sub-day cooldownHours', () => {
      const now = new Date('2026-06-15T12:00:00Z');
      const customers = [
        { id: 'c1', name: 'Ananya Studio', phone: '+919876543210', email: '', city: 'Mumbai', loyaltyTier: 'Gold Silk', loyaltyPoints: 700, totalPurchases: 60000, creditLimit: 50000, outstandingBalance: 8200 },
      ] as unknown as Customer[];
      const creditAccounts = [
        { customerId: 'c1', customerName: 'Ananya Studio', customerPhone: '+919876543210', creditLimit: 50000, creditPeriodDays: 30, totalCreditSales: 8200, totalPaymentsReceived: 0, outstandingBalance: 8200, isBlocked: false, earliestOverdueDate: '2026-06-10' },
      ] as unknown as CustomerCreditAccount[];
      const rule = {
        ...INITIAL_WHATSAPP_CRM_RULES.find((r) => r.triggerType === 'credit_overdue')!,
        cooldownHours: 6,
      };

      const disabledMaster: StoreSettings = {
        ...INITIAL_STORE_SETTINGS,
        whatsAppSettings: { ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS, enabled: false },
      };
      expect(
        evaluateCrmRuleCandidates({
          rules: [rule],
          settings: disabledMaster,
          customers,
          creditAccounts,
          cheques: [],
          tailoringOrders: [],
          suppliers: [],
          supplierPaymentReminders: [],
          sales: [],
          existingNotifications: [],
          now,
        })
      ).toHaveLength(0);

      const disabledCreditToggle: StoreSettings = {
        ...INITIAL_STORE_SETTINGS,
        whatsAppSettings: { ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS, enabled: true, autoSendCreditReminder: false },
      };
      expect(
        evaluateCrmRuleCandidates({
          rules: [rule],
          settings: disabledCreditToggle,
          customers,
          creditAccounts,
          cheques: [],
          tailoringOrders: [],
          suppliers: [],
          supplierPaymentReminders: [],
          sales: [],
          existingNotifications: [],
          now,
        })
      ).toHaveLength(0);

      const enabledRes = evaluateCrmRuleCandidates({
        rules: [rule],
        settings: INITIAL_STORE_SETTINGS,
        customers,
        creditAccounts,
        cheques: [],
        tailoringOrders: [],
        suppliers: [],
        supplierPaymentReminders: [],
        sales: [],
        existingNotifications: [],
        now,
      });
      expect(enabledRes).toHaveLength(1);
      expect(enabledRes[0].cooldownHours).toBe(6);
    });

    it('sanitizes invalid metaApiVersion values to v21.0 in Meta Cloud dispatch', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ messages: [{ id: 'wamid.test123' }] }),
      });
      globalThis.fetch = fetchMock as any;

      const res = await dispatchViaWhatsAppProvider({
        settings: {
          provider: 'meta_cloud',
          metaPhoneNumberId: '1234567890',
          metaApiVersion: '../../evil/path',
          defaultCountryCode: '+94',
        },
        secrets: { metaAccessToken: 'tok_abc' },
        phoneNumber: '0771234567',
        messageText: 'Hello Meta',
      });

      expect(res.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('https://graph.facebook.com/v21.0/1234567890/messages');
    });

    it('uses configured customWebhookHeaderName and sanitizes invalid header names', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'hook_1' }),
      });
      globalThis.fetch = fetchMock as any;

      const resCustom = await dispatchViaWhatsAppProvider({
        settings: {
          provider: 'custom_webhook',
          customWebhookUrl: 'https://8.8.8.8/wa',
          customWebhookHeaderName: 'X-Custom-Hmac-256',
          defaultCountryCode: '+94',
        },
        secrets: { customWebhookSecret: 'sec_123' },
        phoneNumber: '0771234567',
        messageText: 'Hello Webhook',
      });
      expect(resCustom.ok).toBe(true);
      expect(fetchMock.mock.calls[0][1].headers['X-Custom-Hmac-256']).toMatch(/^sha256=/);
      expect(fetchMock.mock.calls[0][1].headers['X-Webhook-Signature']).toBeUndefined();

      const resInvalid = await dispatchViaWhatsAppProvider({
        settings: {
          provider: 'custom_webhook',
          customWebhookUrl: 'https://8.8.8.8/wa',
          customWebhookHeaderName: 'Bad Header\r\nEvil: 1',
          defaultCountryCode: '+94',
        },
        secrets: { customWebhookSecret: 'sec_123' },
        phoneNumber: '0771234567',
        messageText: 'Hello Webhook 2',
      });
      expect(resInvalid.ok).toBe(true);
      expect(fetchMock.mock.calls[1][1].headers['X-Webhook-Signature']).toMatch(/^sha256=/);
    });
  });
});
