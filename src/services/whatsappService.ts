import {
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  SaleTransaction,
  StoreSettings,
  Supplier,
  SupplierPaymentReminder,
  TailoringOrder,
  WhatsAppAutomationSettings,
  WhatsAppCampaign,
  WhatsAppCampaignAudience,
  WhatsAppCrmRule,
  WhatsAppNotification,
  WhatsAppOfflineOutboxItem,
  WholesaleOrder,
} from '../types';
import { DEFAULT_WHATSAPP_AUTOMATION_SETTINGS } from '../data/initialData';
import { isFirestoreActive, isMySqlActive } from '../lib/databaseRouter';
import { callAuthoritativeErpEndpoint } from '../lib/erpPersistence';

export const WHATSAPP_OUTBOX_STORAGE_KEY = 'textile_whatsapp_outbox';
export const WHATSAPP_CAMPAIGNS_STORAGE_KEY = 'textile_whatsapp_campaigns';
export const WHATSAPP_CRM_RULES_STORAGE_KEY = 'textile_whatsapp_crm_rules';

export function hasAuthoritativeWhatsAppBackend(): boolean {
  return isMySqlActive() || isFirestoreActive();
}

export function normalizePhoneNumber(phone: string, defaultCountryCode = '+94'): string {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  const hasPlus = raw.startsWith('+');
  let digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (hasPlus) return `+${digits}`;
  if (digits.startsWith('00')) {
    return `+${digits.slice(2)}`;
  }
  const ccDigits = String(defaultCountryCode || '+94').replace(/[^0-9]/g, '') || '94';
  if (digits.startsWith('0') && digits.length >= 9) {
    digits = `${ccDigits}${digits.slice(1)}`;
  } else if (digits.length <= 10 && !digits.startsWith(ccDigits)) {
    digits = `${ccDigits}${digits}`;
  }
  return `+${digits}`;
}

export function generateWaLink(phone: string, message: string, defaultCountryCode = '+94'): string {
  const norm = normalizePhoneNumber(phone, defaultCountryCode).replace(/[^0-9]/g, '');
  return `https://wa.me/${norm}?text=${encodeURIComponent(String(message || ''))}`;
}

export function renderWhatsAppTemplate(
  template: string,
  variables: Record<string, string | number | undefined | null>
): string {
  let output = String(template || '');
  for (const [key, val] of Object.entries(variables)) {
    const token = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'gi');
    output = output.replace(token, val !== undefined && val !== null ? String(val) : '');
  }
  return output.trim();
}

export function isQuietHoursNow(
  waSettings?: Partial<WhatsAppAutomationSettings> | null,
  now: Date = new Date()
): boolean {
  if (!waSettings?.quietHoursEnabled) return false;
  const parseMinutes = (hhmm?: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const startMin = parseMinutes(waSettings.quietHoursStart || '21:30');
  const endMin = parseMinutes(waSettings.quietHoursEnd || '08:30');
  if (startMin === null || endMin === null) return false;
  const curMin = now.getHours() * 60 + now.getMinutes();
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  return curMin >= startMin || curMin < endMin;
}

export function formatReadableTimestamp(isoOrStr?: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatLocal = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (!isoOrStr) {
    return formatLocal(new Date());
  }
  if (/^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(isoOrStr)) return isoOrStr;
  const parsed = new Date(isoOrStr);
  if (Number.isNaN(parsed.getTime())) return isoOrStr;
  return formatLocal(parsed);
}

export function formatWhatsAppTemplateFromSettings(
  settings: StoreSettings | undefined | null,
  templateKey: keyof WhatsAppAutomationSettings['templates'],
  variables: Record<string, string | number | undefined | null>,
  fallbackTemplate?: string
): string {
  const rawTemplate =
    settings?.whatsAppSettings?.templates?.[templateKey] ||
    DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates[templateKey] ||
    fallbackTemplate ||
    '';
  return renderWhatsAppTemplate(rawTemplate, variables);
}

export function isTransientWhatsAppNetworkError(errorMessage?: string): boolean {
  const msg = String(errorMessage || '').toLowerCase();
  if (!msg) return false;
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('unreachable') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('abort') ||
    msg.includes('offline') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('server error (5') ||
    /\bhttp\s*50[234]\b/.test(msg)
  );
}

export function normalizeWhatsAppNotification(raw: any): WhatsAppNotification {
  const sentAtRaw = String(raw?.sentAt || raw?.timestamp || new Date().toISOString());
  const parsedSent = new Date(sentAtRaw);
  const sentAtIso = Number.isNaN(parsedSent.getTime()) ? new Date().toISOString() : parsedSent.toISOString();
  const rawStatus = String(raw?.status || 'delivered').toLowerCase();
  const status: WhatsAppNotification['status'] =
    rawStatus === 'queued_offline'
      ? 'queued_offline'
      : rawStatus === 'failed'
      ? 'failed'
      : rawStatus === 'sent'
      ? 'sent'
      : rawStatus === 'read'
      ? 'read'
      : 'delivered';

  return {
    id: String(raw?.id || `wa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
    timestamp: sentAtIso,
    recipientName: String(raw?.recipientName || raw?.customerName || 'Customer'),
    recipientPhone: String(raw?.recipientPhone || raw?.phoneNumber || ''),
    type: (raw?.type || 'receipt') as WhatsAppNotification['type'],
    message: String(raw?.message || raw?.messageText || ''),
    status,
    referenceId: raw?.referenceId || raw?.externalMessageId || undefined,
    provider: raw?.provider || undefined,
    locationId: raw?.locationId || undefined,
    campaignId: raw?.campaignId || undefined,
    crmRuleId: raw?.crmRuleId || undefined,
    templateKey: raw?.templateKey || undefined,
    externalMessageId: raw?.externalMessageId || undefined,
    errorMessage: raw?.errorMessage || undefined,
    queuedOffline: Boolean(raw?.queuedOffline ?? raw?.createdOffline),
    recipientType: raw?.recipientType || (raw?.supplierId ? 'supplier' : raw?.customerId ? 'customer' : undefined),
    recipientId: raw?.recipientId || raw?.customerId || raw?.supplierId || undefined,
  };
}

export function toDbWhatsAppNotification(
  notif: WhatsAppNotification,
  sentBy: string = 'System'
): Record<string, any> {
  const parsed = new Date(notif.timestamp);
  const isoSent = !Number.isNaN(parsed.getTime())
    ? parsed.toISOString()
    : new Date().toISOString();
  return {
    id: notif.id,
    locationId: notif.locationId || null,
    customerId: notif.recipientType === 'customer' ? notif.recipientId || null : null,
    supplierId: notif.recipientType === 'supplier' ? notif.recipientId || null : null,
    customerName: notif.recipientName,
    phoneNumber: notif.recipientPhone,
    type: notif.type,
    status: notif.status,
    provider: notif.provider || 'wa_link',
    externalMessageId: notif.externalMessageId || notif.referenceId || null,
    campaignId: notif.campaignId || null,
    crmRuleId: notif.crmRuleId || null,
    templateKey: notif.templateKey || null,
    messageText: notif.message,
    errorMessage: notif.errorMessage || null,
    waLinkUrl: generateWaLink(notif.recipientPhone, notif.message),
    sentBy,
    sentAt: isoSent,
    deliveredAt: notif.status === 'delivered' || notif.status === 'sent' ? isoSent : null,
    createdOffline: notif.queuedOffline ? 1 : 0,
  };
}

export function normalizeWhatsAppCampaign(raw: any): WhatsAppCampaign {
  const rawStatus = String(raw?.status || 'completed');
  const status: WhatsAppCampaign['status'] =
    rawStatus === 'partial' || rawStatus === 'partially_queued'
      ? 'partially_queued'
      : rawStatus === 'failed'
      ? 'failed'
      : rawStatus === 'draft'
      ? 'draft'
      : rawStatus === 'scheduled'
      ? 'scheduled'
      : 'completed';

  return {
    id: String(raw?.id || `wacamp_${Date.now()}`),
    name: String(raw?.name || 'Campaign'),
    audienceSegment: (raw?.audienceSegment || 'all_customers') as WhatsAppCampaignAudience,
    targetCity: raw?.targetCity || raw?.audienceFilterCity || undefined,
    minPurchases: raw?.minPurchases !== undefined ? Number(raw.minPurchases) : undefined,
    messageTemplate: String(raw?.messageTemplate || ''),
    recipientCount: Number(raw?.recipientCount || 0),
    sentCount: Number(raw?.sentCount || 0),
    queuedCount: Number(raw?.queuedCount ?? raw?.queuedOfflineCount ?? 0),
    failedCount: Number(raw?.failedCount || 0),
    status,
    locationId: String(raw?.locationId || 'all'),
    createdBy: String(raw?.createdBy || 'Staff'),
    createdAt: String(raw?.createdAt || new Date().toISOString()),
    sentAt: raw?.sentAt || raw?.completedAt || undefined,
    notes: raw?.notes || undefined,
  };
}

export function toDbWhatsAppCampaign(c: WhatsAppCampaign): Record<string, any> {
  return {
    id: c.id,
    name: c.name,
    locationId: c.locationId || null,
    templateKey: 'promo_campaign',
    messageTemplate: c.messageTemplate,
    audienceSegment: c.audienceSegment,
    audienceFilterCity: c.targetCity || null,
    recipientCount: Number(c.recipientCount || 0),
    sentCount: Number(c.sentCount || 0),
    failedCount: Number(c.failedCount || 0),
    queuedOfflineCount: Number(c.queuedCount || 0),
    status: c.status,
    provider: 'wa_link',
    scheduledAt: null,
    createdAt: c.createdAt,
    completedAt: c.sentAt || c.createdAt,
    createdBy: c.createdBy,
    recipientsSummary: null,
  };
}

export function normalizeWhatsAppCrmRule(raw: any): WhatsAppCrmRule {
  const cooldownHours =
    raw?.cooldownHours !== undefined
      ? Number(raw.cooldownHours)
      : raw?.cooldownDays !== undefined
      ? Math.max(1, Number(raw.cooldownDays) * 24)
      : 48;

  return {
    id: String(raw?.id || `crm_rule_${Date.now()}`),
    name: String(raw?.name || 'CRM Rule'),
    triggerType: (raw?.triggerType || 'credit_overdue') as WhatsAppCrmRule['triggerType'],
    enabled: raw?.enabled === undefined ? true : Boolean(raw.enabled),
    daysOffset: Number(raw?.daysOffset || 0),
    minAmountThreshold: raw?.minAmountThreshold !== undefined ? Number(raw.minAmountThreshold) : 0,
    cooldownHours,
    templateText: String(
      raw?.templateText ||
        raw?.customMessageTemplate ||
        DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates.promo_campaign
    ),
    locationId: String(raw?.locationId || 'all'),
    lastRunAt: raw?.lastRunAt || undefined,
    lastDispatchedCount: raw?.lastDispatchedCount !== undefined ? Number(raw.lastDispatchedCount) : undefined,
    createdBy: raw?.createdBy || undefined,
    updatedAt: raw?.updatedAt || undefined,
  };
}

export function toDbWhatsAppCrmRule(rule: WhatsAppCrmRule): Record<string, any> {
  const safeHours = Math.max(1, Number(rule.cooldownHours || 48));
  return {
    id: rule.id,
    name: rule.name,
    triggerType: rule.triggerType,
    enabled: rule.enabled ? 1 : 0,
    daysOffset: Number(rule.daysOffset || 0),
    cooldownHours: safeHours,
    cooldownDays: Math.max(1, Math.round(safeHours / 24)),
    minAmountThreshold: Number(rule.minAmountThreshold || 0),
    templateKey: rule.triggerType,
    customMessageTemplate: rule.templateText,
    locationId: rule.locationId || 'all',
    lastRunAt: rule.lastRunAt || null,
    lastDispatchedCount: Number(rule.lastDispatchedCount || 0),
    updatedAt: rule.updatedAt || new Date().toISOString(),
  };
}

export interface CampaignAudienceRecipient {
  customerId: string;
  name: string;
  phone: string;
  city?: string;
  loyaltyPoints?: number;
  outstandingAmount?: number;
  totalSpent?: number;
}

export function buildCampaignAudience(params: {
  segment: WhatsAppCampaignAudience;
  customers: Customer[];
  creditAccounts: CustomerCreditAccount[];
  tailoringOrders: TailoringOrder[];
  wholesaleOrders: WholesaleOrder[];
  sales: SaleTransaction[];
  targetCity?: string;
  minPurchases?: number;
  customCustomerIds?: string[];
  defaultCountryCode?: string;
}): CampaignAudienceRecipient[] {
  const {
    segment,
    customers,
    creditAccounts,
    tailoringOrders,
    wholesaleOrders,
    sales,
    targetCity,
    minPurchases,
    customCustomerIds,
    defaultCountryCode = '+94',
  } = params;

  const creditByCust = new Map<string, CustomerCreditAccount>();
  creditAccounts.forEach((acc) => {
    if (acc?.customerId) creditByCust.set(acc.customerId, acc);
  });

  const lastSaleMsByCust = new Map<string, number>();
  sales.forEach((s) => {
    if (!s?.customerId || s.status === 'voided') return;
    const ms = new Date(s.date).getTime();
    if (!Number.isFinite(ms)) return;
    const prev = lastSaleMsByCust.get(s.customerId) || 0;
    if (ms > prev) lastSaleMsByCust.set(s.customerId, ms);
  });

  const tailoringCustSet = new Set(tailoringOrders.map((t) => t.customerId).filter(Boolean));
  const wholesalePhoneSet = new Set(
    wholesaleOrders.map((w) => normalizePhoneNumber(w.phone || (w as any).contactPhone || '', defaultCountryCode)).filter(Boolean)
  );
  const customSet = new Set(customCustomerIds || []);
  const cityFilter = String(targetCity || '').trim().toLowerCase();
  const minSpent = Number(minPurchases || 0);
  const thirtyDaysAgoMs = Date.now() - 30 * 86_400_000;

  const seenPhones = new Set<string>();
  const recipients: CampaignAudienceRecipient[] = [];

  for (const c of customers) {
    if (!c?.id || !c.phone || !String(c.phone).trim()) continue;
    if (cityFilter && String(c.city || '').trim().toLowerCase() !== cityFilter) continue;
    if (minSpent > 0 && Number(c.totalPurchases || 0) < minSpent) continue;

    const normPhone = normalizePhoneNumber(c.phone, defaultCountryCode);
    if (!normPhone || seenPhones.has(normPhone)) continue;

    const creditAcc = creditByCust.get(c.id);
    const outstanding = Number(creditAcc?.outstandingBalance ?? (creditAcc as any)?.totalOutstanding ?? 0);

    let matches = false;
    switch (segment) {
      case 'all_customers':
        matches = true;
        break;
      case 'vip_loyalty':
        matches =
          c.loyaltyTier === 'Gold Silk' ||
          c.loyaltyTier === 'Platinum Brocade' ||
          Number(c.loyaltyPoints || 0) >= 300 ||
          Number(c.totalPurchases || 0) >= 50000;
        break;
      case 'overdue_credit':
        matches = outstanding > 0;
        break;
      case 'dormant_30d': {
        const lastMs = lastSaleMsByCust.get(c.id) || ((c as any).lastPurchaseDate ? new Date((c as any).lastPurchaseDate).getTime() : 0);
        matches = !lastMs || lastMs < thirtyDaysAgoMs;
        break;
      }
      case 'tailoring_customers':
        matches = tailoringCustSet.has(c.id);
        break;
      case 'wholesale_buyers':
        matches = wholesalePhoneSet.has(normPhone) || Number(c.totalPurchases || 0) >= 100000;
        break;
      case 'custom_selection':
        matches = customSet.has(c.id);
        break;
    }

    if (matches) {
      seenPhones.add(normPhone);
      recipients.push({
        customerId: c.id,
        name: c.name,
        phone: normPhone,
        city: c.city,
        loyaltyPoints: Number(c.loyaltyPoints || 0),
        outstandingAmount: outstanding,
        totalSpent: Number(c.totalPurchases || 0),
      });
    }
  }

  return recipients;
}

export interface CrmCandidatePayload {
  ruleId: string;
  triggerType: WhatsAppCrmRule['triggerType'];
  customerId?: string;
  supplierId?: string;
  recipientType: 'customer' | 'supplier';
  customerName: string;
  phoneNumber: string;
  messageText: string;
  referenceId?: string;
  locationId?: string;
  cooldownHours: number;
  cooldownDays: number;
  templateKey: string;
}

export function evaluateCrmRuleCandidates(params: {
  rules: WhatsAppCrmRule[];
  settings: StoreSettings;
  customers: Customer[];
  creditAccounts: CustomerCreditAccount[];
  cheques: ChequeRecord[];
  tailoringOrders: TailoringOrder[];
  suppliers: Supplier[];
  supplierPaymentReminders: SupplierPaymentReminder[];
  sales: SaleTransaction[];
  existingNotifications: WhatsAppNotification[];
  now?: Date;
}): CrmCandidatePayload[] {
  const {
    rules,
    settings,
    customers,
    creditAccounts,
    cheques,
    tailoringOrders,
    suppliers,
    supplierPaymentReminders,
    sales,
    existingNotifications,
    now = new Date(),
  } = params;

  const waSettings = settings.whatsAppSettings || DEFAULT_WHATSAPP_AUTOMATION_SETTINGS;
  const storeName = settings.businessName || (settings as any).storeName || 'Our Store';
  const currency = settings.currencySymbol || '₹';
  const defaultCc = waSettings.defaultCountryCode || '+94';
  const nowMs = now.getTime();
  const candidates: CrmCandidatePayload[] = [];

  const customerMap = new Map(customers.map((c) => [c.id, c]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));

  const isInCooldown = (ruleId: string, cooldownHours: number, targetId?: string, phone?: string): boolean => {
    const cooldownMs = Math.max(1, cooldownHours) * 3_600_000;
    const norm = phone ? normalizePhoneNumber(phone, defaultCc) : '';
    return existingNotifications.some((n) => {
      if (n.crmRuleId !== ruleId) return false;
      const sameTarget =
        (targetId && n.recipientId === targetId) ||
        (norm && normalizePhoneNumber(n.recipientPhone, defaultCc) === norm);
      if (!sameTarget) return false;
      const ts = new Date(n.timestamp).getTime();
      return Number.isFinite(ts) && nowMs - ts < cooldownMs;
    });
  };

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (waSettings.enabled === false) break;
    if (rule.triggerType === 'credit_overdue' && waSettings.autoSendCreditReminder === false) continue;
    if (rule.triggerType === 'cheque_due_soon' && waSettings.autoSendChequeDueAlert === false) continue;
    if (rule.triggerType === 'cheque_bounced' && waSettings.autoSendChequeBounceAlert === false) continue;
    if (rule.triggerType === 'tailoring_ready' && waSettings.autoSendTailoringReady === false) continue;
    if (rule.triggerType === 'supplier_payment_due' && waSettings.autoSendSupplierDueAlert === false) continue;
    if (rule.triggerType === 'loyalty_tier_vip' && waSettings.autoSendLoyaltyMilestone === false) continue;
    if (rule.triggerType === 'winback_inactive' && waSettings.autoSendWinbackAlert === false) continue;
    const cooldownHours = Math.max(1, rule.cooldownHours || waSettings.crmCooldownHours || 48);
    const cooldownDays = Math.max(1, Math.round(cooldownHours / 24));
    const minAmt = Number(rule.minAmountThreshold || 0);

    if (rule.triggerType === 'credit_overdue') {
      for (const acc of creditAccounts) {
        const bal = Number(acc.outstandingBalance ?? (acc as any).totalOutstanding ?? 0);
        if (bal <= Math.max(0, minAmt)) continue;
        const cust = customerMap.get(acc.customerId);
        const accLocationId: string | undefined = (acc as any).locationId || (cust as any)?.locationId || undefined;
        if (rule.locationId !== 'all' && accLocationId && accLocationId !== rule.locationId) continue;
        const phone = acc.customerPhone || cust?.phone || '';
        if (!phone) continue;
        const dueDateStr = acc.earliestOverdueDate || (acc as any).dueDate;
        if (dueDateStr) {
          const dueMs = new Date(dueDateStr).getTime();
          if (Number.isFinite(dueMs)) {
            const daysPast = (nowMs - dueMs) / 86_400_000;
            if (daysPast < (rule.daysOffset || 0)) continue;
          }
        }
        if (isInCooldown(rule.id, cooldownHours, acc.customerId, phone)) continue;
        const messageText = renderWhatsAppTemplate(rule.templateText, {
          customerName: acc.customerName || cust?.name || 'Valued Customer',
          storeName,
          currency,
          amount: bal.toFixed(2),
          dueDate: dueDateStr || 'Immediate',
        });
        candidates.push({
          ruleId: rule.id,
          triggerType: rule.triggerType,
          customerId: acc.customerId,
          recipientType: 'customer',
          customerName: acc.customerName || cust?.name || 'Customer',
          phoneNumber: normalizePhoneNumber(phone, defaultCc),
          messageText,
          referenceId: acc.customerId,
          locationId: accLocationId,
          cooldownHours,
          cooldownDays,
          templateKey: 'credit_overdue',
        });
      }
    } else if (rule.triggerType === 'cheque_due_soon') {
      const lookAheadMs = Math.max(0, rule.daysOffset || 3) * 86_400_000;
      for (const chq of cheques) {
        if (chq.status === 'cleared' || chq.status === 'bounced' || chq.status === 'cancelled' || chq.isArchived) continue;
        if (Number(chq.amount || 0) < minAmt) continue;
        if (rule.locationId !== 'all' && chq.locationId && chq.locationId !== rule.locationId) continue;
        const dueMs = new Date(chq.dueDate).getTime();
        if (!Number.isFinite(dueMs) || dueMs < nowMs - 86_400_000 || dueMs > nowMs + lookAheadMs) continue;
        const cust = chq.partyId ? customerMap.get(chq.partyId) : customers.find((c) => c.name === chq.partyName);
        const sup = chq.partyId ? supplierMap.get(chq.partyId) : suppliers.find((s) => s.name === chq.partyName);
        const phone = cust?.phone || sup?.phone || '';
        if (!phone) continue;
        const targetId = cust?.id || sup?.id || chq.id;
        if (isInCooldown(rule.id, cooldownHours, targetId, phone)) continue;
        const messageText = renderWhatsAppTemplate(rule.templateText, {
          customerName: chq.partyName,
          storeName,
          currency,
          amount: Number(chq.amount || 0).toFixed(2),
          chequeNumber: chq.chequeNumber,
          bankName: chq.bankName,
          dueDate: chq.dueDate,
        });
        candidates.push({
          ruleId: rule.id,
          triggerType: rule.triggerType,
          ...(cust ? { customerId: cust.id } : {}),
          ...(sup && !cust ? { supplierId: sup.id } : {}),
          recipientType: sup && !cust ? 'supplier' : 'customer',
          customerName: chq.partyName,
          phoneNumber: normalizePhoneNumber(phone, defaultCc),
          messageText,
          referenceId: chq.chequeNumber,
          locationId: chq.locationId,
          cooldownHours,
          cooldownDays,
          templateKey: 'cheque_due',
        });
      }
    } else if (rule.triggerType === 'cheque_bounced') {
      for (const chq of cheques) {
        if (chq.status !== 'bounced' || chq.isArchived) continue;
        if (Number(chq.amount || 0) < minAmt) continue;
        if (rule.locationId !== 'all' && chq.locationId && chq.locationId !== rule.locationId) continue;
        const cust = chq.partyId ? customerMap.get(chq.partyId) : customers.find((c) => c.name === chq.partyName);
        const phone = cust?.phone || '';
        if (!phone) continue;
        const targetId = cust?.id || chq.id;
        if (isInCooldown(rule.id, cooldownHours, targetId, phone)) continue;
        const messageText = renderWhatsAppTemplate(rule.templateText, {
          customerName: chq.partyName,
          storeName,
          currency,
          amount: Number(chq.amount || 0).toFixed(2),
          chequeNumber: chq.chequeNumber,
          bankName: chq.bankName,
          dueDate: chq.dueDate,
        });
        candidates.push({
          ruleId: rule.id,
          triggerType: rule.triggerType,
          ...(cust ? { customerId: cust.id } : {}),
          recipientType: 'customer',
          customerName: chq.partyName,
          phoneNumber: normalizePhoneNumber(phone, defaultCc),
          messageText,
          referenceId: chq.chequeNumber,
          locationId: chq.locationId,
          cooldownHours,
          cooldownDays,
          templateKey: 'cheque_bounced',
        });
      }
    } else if (rule.triggerType === 'tailoring_ready') {
      for (const ord of tailoringOrders) {
        if (ord.status !== 'ready_for_delivery' && (ord.status as string) !== 'ready_for_pickup') continue;
        if (rule.locationId !== 'all' && ord.locationId && ord.locationId !== rule.locationId) continue;
        const phone = ord.customerPhone || customerMap.get(ord.customerId)?.phone || '';
        if (!phone) continue;
        if (isInCooldown(rule.id, cooldownHours, ord.customerId || ord.id, phone)) continue;
        const messageText = renderWhatsAppTemplate(rule.templateText, {
          customerName: ord.customerName,
          storeName,
          currency,
          orderNumber: ord.orderNumber,
          garmentType: ord.garmentType,
          balanceDue: Number(ord.balanceDue || 0).toFixed(2),
        });
        candidates.push({
          ruleId: rule.id,
          triggerType: rule.triggerType,
          customerId: ord.customerId,
          recipientType: 'customer',
          customerName: ord.customerName,
          phoneNumber: normalizePhoneNumber(phone, defaultCc),
          messageText,
          referenceId: ord.orderNumber,
          locationId: ord.locationId,
          cooldownHours,
          cooldownDays,
          templateKey: 'tailoring_ready',
        });
      }
    } else if (rule.triggerType === 'supplier_payment_due') {
      const lookAheadMs = Math.max(0, rule.daysOffset || 2) * 86_400_000;
      for (const rem of supplierPaymentReminders) {
        if (rem.status !== 'active') continue;
        if (Number(rem.amount || 0) < minAmt) continue;
        const dueDateStr = rem.nextDueDate || rem.dueDate || rem.specificDate || '';
        const dueMs = new Date(dueDateStr).getTime();
        if (dueDateStr && Number.isFinite(dueMs) && dueMs > nowMs + lookAheadMs) continue;
        const sup = supplierMap.get(rem.supplierId);
        const phone = sup?.phone || '';
        if (!phone) continue;
        if (isInCooldown(rule.id, cooldownHours, rem.supplierId, phone)) continue;
        const messageText = renderWhatsAppTemplate(rule.templateText, {
          supplierName: rem.supplierName || sup?.name || 'Supplier',
          customerName: rem.supplierName || sup?.name || 'Supplier',
          storeName,
          currency,
          amount: Number(rem.amount || 0).toFixed(2),
          dueDate: dueDateStr || 'Scheduled',
          reference: rem.invoiceOrPoRef || rem.id,
        });
        candidates.push({
          ruleId: rule.id,
          triggerType: rule.triggerType,
          supplierId: rem.supplierId,
          recipientType: 'supplier',
          customerName: rem.supplierName || sup?.name || 'Supplier',
          phoneNumber: normalizePhoneNumber(phone, defaultCc),
          messageText,
          referenceId: rem.invoiceOrPoRef || rem.id,
          cooldownHours,
          cooldownDays,
          templateKey: 'supplier_remittance',
        });
      }
    } else if (rule.triggerType === 'loyalty_tier_vip') {
      for (const cust of customers) {
        if (!cust.phone) continue;
        const isVip = cust.loyaltyTier === 'Gold Silk' || cust.loyaltyTier === 'Platinum Brocade' || Number(cust.loyaltyPoints || 0) >= 500;
        if (!isVip) continue;
        if (isInCooldown(rule.id, cooldownHours, cust.id, cust.phone)) continue;
        const messageText = renderWhatsAppTemplate(rule.templateText, {
          customerName: cust.name,
          storeName,
          points: cust.loyaltyPoints || 0,
          tier: cust.loyaltyTier || 'Gold Silk',
        });
        candidates.push({
          ruleId: rule.id,
          triggerType: rule.triggerType,
          customerId: cust.id,
          recipientType: 'customer',
          customerName: cust.name,
          phoneNumber: normalizePhoneNumber(cust.phone, defaultCc),
          messageText,
          referenceId: cust.id,
          cooldownHours,
          cooldownDays,
          templateKey: 'loyalty_milestone',
        });
      }
    } else if (rule.triggerType === 'winback_inactive') {
      const cutoffDays = Math.max(7, rule.daysOffset || 30);
      const cutoffMs = nowMs - cutoffDays * 86_400_000;
      const latestSale = new Map<string, number>();
      for (const s of sales) {
        if (!s.customerId || s.status === 'voided') continue;
        const ms = new Date(s.date).getTime();
        if (Number.isFinite(ms) && ms > (latestSale.get(s.customerId) || 0)) {
          latestSale.set(s.customerId, ms);
        }
      }
      for (const cust of customers) {
        if (!cust.phone || Number(cust.totalPurchases || 0) < minAmt) continue;
        const lastMs = latestSale.get(cust.id) || ((cust as any).lastPurchaseDate ? new Date((cust as any).lastPurchaseDate).getTime() : 0);
        if (lastMs && lastMs >= cutoffMs) continue;
        if (isInCooldown(rule.id, cooldownHours, cust.id, cust.phone)) continue;
        const messageText = renderWhatsAppTemplate(rule.templateText, {
          customerName: cust.name,
          storeName,
          currency,
        });
        candidates.push({
          ruleId: rule.id,
          triggerType: rule.triggerType,
          customerId: cust.id,
          recipientType: 'customer',
          customerName: cust.name,
          phoneNumber: normalizePhoneNumber(cust.phone, defaultCc),
          messageText,
          referenceId: cust.id,
          cooldownHours,
          cooldownDays,
          templateKey: 'promo_campaign',
        });
      }
    }
  }

  return candidates;
}

export function loadWhatsAppOutbox(): WhatsAppOfflineOutboxItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(WHATSAPP_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWhatsAppOutbox(items: WhatsAppOfflineOutboxItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(WHATSAPP_OUTBOX_STORAGE_KEY, JSON.stringify(items));
  } catch {}
}

export function enqueueOfflineWhatsAppItem(
  item: Omit<WhatsAppOfflineOutboxItem, 'id' | 'createdAt' | 'retries' | 'status'>
): WhatsAppOfflineOutboxItem {
  const newItem: WhatsAppOfflineOutboxItem = {
    ...item,
    id: `wa_out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    retries: 0,
    status: 'pending',
  };
  const current = loadWhatsAppOutbox();
  saveWhatsAppOutbox([newItem, ...current]);
  return newItem;
}

export async function saveWhatsAppConfigOnServer(params: {
  whatsAppSettings: WhatsAppAutomationSettings;
  secrets?: {
    metaAccessToken?: string;
    twilioAuthToken?: string;
    customWebhookSecret?: string;
  };
  clearSecrets?: {
    metaAccessToken?: boolean;
    twilioAuthToken?: boolean;
    customWebhookSecret?: boolean;
  };
}): Promise<{ success: boolean; whatsAppSettings?: WhatsAppAutomationSettings; error?: string }> {
  if (!hasAuthoritativeWhatsAppBackend()) {
    return { success: true, whatsAppSettings: params.whatsAppSettings };
  }
  const serverSettingsPayload = {
    ...params.whatsAppSettings,
    rateLimitPerMinute: params.whatsAppSettings.maxMessagesPerMinute || 25,
    maxCampaignBatchSize: 50,
  };
  const res = await callAuthoritativeErpEndpoint<{ whatsAppSettings?: WhatsAppAutomationSettings }>(
    '/api/erp/whatsapp/config/save',
    {
      whatsAppSettings: serverSettingsPayload,
      secrets: params.secrets || {},
      clearSecrets: params.clearSecrets || {},
    }
  );
  if (!res.success) {
    return { success: false, error: res.error || 'Failed to save WhatsApp gateway configuration.' };
  }
  return {
    success: true,
    whatsAppSettings: res.data?.whatsAppSettings || params.whatsAppSettings,
  };
}

export async function sendWhatsAppTestOnServer(params: {
  phoneNumber: string;
  messageText: string;
  whatsAppSettings?: Partial<WhatsAppAutomationSettings>;
  secrets?: {
    metaAccessToken?: string;
    twilioAuthToken?: string;
    customWebhookSecret?: string;
  };
}): Promise<{
  success: boolean;
  notification?: WhatsAppNotification;
  waLinkUrl?: string;
  error?: string;
}> {
  if (!hasAuthoritativeWhatsAppBackend()) {
    const waLinkUrl = generateWaLink(params.phoneNumber, params.messageText);
    const notif = normalizeWhatsAppNotification({
      id: `wa_test_${Date.now().toString(36)}`,
      timestamp: formatReadableTimestamp(),
      recipientName: 'Gateway Test',
      recipientPhone: params.phoneNumber,
      type: 'test_message',
      message: params.messageText,
      status: 'sent',
      provider: params.whatsAppSettings?.provider || 'wa_link',
    });
    return { success: true, notification: notif, waLinkUrl };
  }
  const res = await callAuthoritativeErpEndpoint<{
    notification?: any;
    dispatchResult?: { ok: boolean; waLinkUrl?: string; errorMessage?: string };
  }>('/api/erp/whatsapp/test', params);
  if (!res.success) {
    return { success: false, error: res.error || 'Test dispatch failed.' };
  }
  const ok = res.data?.dispatchResult?.ok !== false;
  return {
    success: ok,
    notification: res.data?.notification ? normalizeWhatsAppNotification(res.data.notification) : undefined,
    waLinkUrl: res.data?.dispatchResult?.waLinkUrl,
    error: ok ? undefined : res.data?.dispatchResult?.errorMessage || 'Provider returned a delivery error.',
  };
}

export async function sendWhatsAppViaServer(params: {
  phoneNumber: string;
  customerName: string;
  messageText: string;
  type: WhatsAppNotification['type'];
  customerId?: string;
  supplierId?: string;
  locationId?: string;
  referenceId?: string;
  campaignId?: string;
  crmRuleId?: string;
  templateKey?: string;
  bypassQuietHours?: boolean;
  createdOffline?: boolean;
}): Promise<{
  success: boolean;
  notification?: WhatsAppNotification;
  waLinkUrl?: string;
  error?: string;
}> {
  const res = await callAuthoritativeErpEndpoint<{
    notification?: any;
    dispatchResult?: { ok: boolean; waLinkUrl?: string; errorMessage?: string };
  }>('/api/erp/whatsapp/send', params);

  if (!res.success) {
    return { success: false, error: res.error || 'WhatsApp dispatch failed.' };
  }

  return {
    success: res.data?.dispatchResult?.ok !== false,
    notification: res.data?.notification ? normalizeWhatsAppNotification(res.data.notification) : undefined,
    waLinkUrl: res.data?.dispatchResult?.waLinkUrl,
    error: res.data?.dispatchResult?.errorMessage,
  };
}

export async function launchWhatsAppCampaignOnServer(params: {
  name: string;
  audienceSegment: WhatsAppCampaignAudience;
  audienceFilterCity?: string;
  messageTemplate: string;
  recipients: CampaignAudienceRecipient[];
  ignoreQuietHours?: boolean;
}): Promise<{
  success: boolean;
  campaign?: WhatsAppCampaign;
  notifications?: WhatsAppNotification[];
  error?: string;
}> {
  const res = await callAuthoritativeErpEndpoint<{
    campaign?: any;
    notifications?: any[];
  }>('/api/erp/whatsapp/campaign/launch', params);

  if (!res.success) {
    return { success: false, error: res.error || 'Failed to launch campaign.' };
  }
  return {
    success: true,
    campaign: res.data?.campaign ? normalizeWhatsAppCampaign(res.data.campaign) : undefined,
    notifications: Array.isArray(res.data?.notifications)
      ? res.data!.notifications.map(normalizeWhatsAppNotification)
      : [],
  };
}

export async function runWhatsAppCrmOnServer(params: {
  candidates: CrmCandidatePayload[];
  ignoreQuietHours?: boolean;
}): Promise<{
  success: boolean;
  dispatchedCount?: number;
  skippedCooldownCount?: number;
  failedCount?: number;
  notifications?: WhatsAppNotification[];
  error?: string;
}> {
  const res = await callAuthoritativeErpEndpoint<{
    dispatchedCount?: number;
    skippedCooldownCount?: number;
    failedCount?: number;
    notifications?: any[];
  }>('/api/erp/whatsapp/crm/run', params);

  if (!res.success) {
    return { success: false, error: res.error || 'CRM automation run failed.' };
  }
  return {
    success: true,
    dispatchedCount: Number(res.data?.dispatchedCount || 0),
    skippedCooldownCount: Number(res.data?.skippedCooldownCount || 0),
    failedCount: Number(res.data?.failedCount || 0),
    notifications: Array.isArray(res.data?.notifications)
      ? res.data!.notifications.map(normalizeWhatsAppNotification)
      : [],
  };
}

export async function flushWhatsAppOutboxQueue(params: {
  outbox: WhatsAppOfflineOutboxItem[];
  isOnline: boolean;
  defaultCountryCode?: string;
  forceLocalFallback?: boolean;
  dispatchFn?: typeof sendWhatsAppViaServer;
}): Promise<{
  remaining: WhatsAppOfflineOutboxItem[];
  sentNotifications: WhatsAppNotification[];
  flushedCount: number;
  failedCount: number;
}> {
  const { outbox, isOnline, defaultCountryCode = '+94', forceLocalFallback = false, dispatchFn } = params;
  if (!isOnline || outbox.length === 0) {
    return { remaining: outbox, sentNotifications: [], flushedCount: 0, failedCount: 0 };
  }

  const remaining: WhatsAppOfflineOutboxItem[] = [];
  const sentNotifications: WhatsAppNotification[] = [];
  let flushedCount = 0;
  let failedCount = 0;
  const useServerDispatch = !forceLocalFallback && (Boolean(dispatchFn) || hasAuthoritativeWhatsAppBackend());
  const sender = dispatchFn || sendWhatsAppViaServer;

  for (const item of outbox) {
    if (useServerDispatch) {
      const res = await sender({
        phoneNumber: normalizePhoneNumber(item.recipientPhone, defaultCountryCode),
        customerName: item.recipientName,
        messageText: item.message,
        type: item.type,
        customerId: item.recipientType === 'customer' ? item.recipientId : undefined,
        supplierId: item.recipientType === 'supplier' ? item.recipientId : undefined,
        locationId: item.locationId,
        referenceId: item.referenceId,
        campaignId: item.campaignId,
        crmRuleId: item.crmRuleId,
        templateKey: item.templateKey,
        createdOffline: true,
      });
      if (res.success && res.notification) {
        flushedCount += 1;
        sentNotifications.push(res.notification);
      } else {
        failedCount += 1;
        remaining.push({
          ...item,
          retries: (item.retries || 0) + 1,
          status: 'failed',
          lastError: res.error || 'Delivery retry failed',
        });
      }
    } else {
      flushedCount += 1;
      sentNotifications.push(
        normalizeWhatsAppNotification({
          id: `wa_flush_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          timestamp: formatReadableTimestamp(),
          recipientName: item.recipientName,
          recipientPhone: normalizePhoneNumber(item.recipientPhone, defaultCountryCode),
          type: item.type,
          message: item.message,
          status: 'sent',
          provider: 'wa_link',
          referenceId: item.referenceId,
          campaignId: item.campaignId,
          crmRuleId: item.crmRuleId,
          templateKey: item.templateKey,
          locationId: item.locationId,
          queuedOffline: true,
          recipientType: item.recipientType,
          recipientId: item.recipientId,
        })
      );
    }
  }

  saveWhatsAppOutbox(remaining);
  return { remaining, sentNotifications, flushedCount, failedCount };
}
