import {
  ChequeAttachment,
  ChequeBackupSnapshot,
  ChequeManagerSettings,
  ChequeRecord,
  ChequeReminderConfig,
  ChequeReminderHistoryEntry,
  ChequeReminderPreset,
  ChequeReminderRepeatMode,
  ChequeStatus,
} from '../types';

export const CHEQUE_SETTINGS_STORAGE_KEY = 'razt_cheque_manager_settings_v1';
export const CHEQUE_BACKUPS_STORAGE_KEY = 'razt_cheque_manager_backups_v1';
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_ATTACHMENT_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

export const DEFAULT_CHEQUE_MANAGER_SETTINGS: ChequeManagerSettings = {
  validityDays: 180,
  expiryWarningDays: 15,
  autoExpiryReminders: true,
  backupRetentionDays: 30,
  autoDailyBackup: true,
  defaultBanksByPartyKey: {},
};

export interface ChequeStatusMeta {
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
  isOpen: boolean;
  isFinalized: boolean;
}

export const CHEQUE_STATUS_META: Record<ChequeStatus, ChequeStatusMeta> = {
  pending: {
    label: 'Pending / Received',
    shortLabel: 'Pending',
    badgeClass: 'bg-amber-100 text-amber-800 border border-amber-200',
    dotClass: 'bg-amber-500',
    isOpen: true,
    isFinalized: false,
  },
  deposited: {
    label: 'Deposited',
    shortLabel: 'Deposited',
    badgeClass: 'bg-blue-100 text-blue-800 border border-blue-200',
    dotClass: 'bg-blue-500',
    isOpen: true,
    isFinalized: false,
  },
  presented: {
    label: 'Presented',
    shortLabel: 'Presented',
    badgeClass: 'bg-indigo-100 text-indigo-800 border border-indigo-200',
    dotClass: 'bg-indigo-500',
    isOpen: true,
    isFinalized: false,
  },
  on_hold: {
    label: 'On Hold',
    shortLabel: 'On Hold',
    badgeClass: 'bg-orange-100 text-orange-800 border border-orange-200',
    dotClass: 'bg-orange-500',
    isOpen: true,
    isFinalized: false,
  },
  endorsed: {
    label: 'Endorsed / Passed On',
    shortLabel: 'Endorsed',
    badgeClass: 'bg-purple-100 text-purple-800 border border-purple-200',
    dotClass: 'bg-purple-500',
    isOpen: true,
    isFinalized: false,
  },
  cleared: {
    label: 'Cleared / Passed',
    shortLabel: 'Cleared',
    badgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
    dotClass: 'bg-emerald-500',
    isOpen: false,
    isFinalized: true,
  },
  bounced: {
    label: 'Bounced / Dishonored',
    shortLabel: 'Bounced',
    badgeClass: 'bg-red-100 text-red-800 border border-red-200',
    dotClass: 'bg-red-500',
    isOpen: false,
    isFinalized: true,
  },
  returned: {
    label: 'Returned',
    shortLabel: 'Returned',
    badgeClass: 'bg-rose-100 text-rose-800 border border-rose-200',
    dotClass: 'bg-rose-500',
    isOpen: false,
    isFinalized: true,
  },
  replaced: {
    label: 'Replaced',
    shortLabel: 'Replaced',
    badgeClass: 'bg-slate-200 text-slate-700 border border-slate-300',
    dotClass: 'bg-slate-500',
    isOpen: false,
    isFinalized: true,
  },
  cancelled: {
    label: 'Cancelled',
    shortLabel: 'Cancelled',
    badgeClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    dotClass: 'bg-slate-400',
    isOpen: false,
    isFinalized: true,
  },
};

export function getChequeStatusMeta(status: string): ChequeStatusMeta {
  return (
    CHEQUE_STATUS_META[status as ChequeStatus] || {
      label: status || 'Pending',
      shortLabel: status || 'Pending',
      badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
      dotClass: 'bg-slate-400',
      isOpen: true,
      isFinalized: false,
    }
  );
}

export function isChequeOpen(chq: Pick<ChequeRecord, 'status' | 'isArchived'>): boolean {
  if (!chq || chq.isArchived) return false;
  return Boolean(CHEQUE_STATUS_META[chq.status]?.isOpen);
}

export function isChequeInHand(chq: ChequeRecord): boolean {
  return (
    !chq.isArchived &&
    chq.type === 'received' &&
    !chq.isThirdPartyEndorsed &&
    (chq.status === 'pending' || chq.status === 'on_hold')
  );
}

export function isChequeWithParties(chq: ChequeRecord): boolean {
  return (
    !chq.isArchived &&
    (Boolean(chq.isThirdPartyEndorsed) || chq.status === 'endorsed') &&
    Boolean(CHEQUE_STATUS_META[chq.status]?.isOpen)
  );
}

export function toDateOnlyStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateOnlyMs(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const parsed = Date.parse(dateStr);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0).getTime();
}

export function addDaysToDateOnly(dateStr: string, days: number): string {
  const ms = parseDateOnlyMs(dateStr);
  const base = ms !== null ? new Date(ms) : new Date();
  base.setDate(base.getDate() + days);
  return toDateOnlyStr(base);
}

export function diffDaysFromToday(dateStr?: string | null, nowDate: Date = new Date()): number | null {
  const targetMs = parseDateOnlyMs(dateStr);
  if (targetMs === null) return null;
  const todayMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  return Math.round((targetMs - todayMs) / (24 * 60 * 60 * 1000));
}

export interface ChequeExpiryInfo {
  issueDate: string;
  expiryDate: string;
  daysUntilExpiry: number;
  state: 'expired' | 'expiring_soon' | 'valid' | 'closed';
}

export function getChequeExpiryInfo(
  chq: ChequeRecord,
  settings: Pick<ChequeManagerSettings, 'validityDays' | 'expiryWarningDays'> = DEFAULT_CHEQUE_MANAGER_SETTINGS,
  nowDate: Date = new Date()
): ChequeExpiryInfo {
  const baseDate = chq.issueDate || chq.dueDate || toDateOnlyStr(nowDate);
  const validityDays = Math.max(1, Number(settings.validityDays || 180));
  const warningDays = Math.max(1, Number(settings.expiryWarningDays || 15));
  const expiryDate = addDaysToDateOnly(baseDate, validityDays);
  const daysUntilExpiry = diffDaysFromToday(expiryDate, nowDate) ?? 0;

  if (!isChequeOpen(chq)) {
    return { issueDate: baseDate, expiryDate, daysUntilExpiry, state: 'closed' };
  }
  if (daysUntilExpiry < 0) {
    return { issueDate: baseDate, expiryDate, daysUntilExpiry, state: 'expired' };
  }
  if (daysUntilExpiry <= warningDays) {
    return { issueDate: baseDate, expiryDate, daysUntilExpiry, state: 'expiring_soon' };
  }
  return { issueDate: baseDate, expiryDate, daysUntilExpiry, state: 'valid' };
}

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeMoney(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function formatMoney(val: unknown, currencySymbol = 'Rs'): string {
  return `${currencySymbol} ${normalizeMoney(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizePartyKey(name: string): string {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function findDuplicateCheques(
  cheques: ChequeRecord[],
  chequeNumber: string,
  excludeId?: string
): ChequeRecord[] {
  const needle = String(chequeNumber || '').trim().toLowerCase();
  if (needle.length < 2) return [];
  return (cheques || []).filter(
    (c) =>
      c &&
      c.id !== excludeId &&
      String(c.chequeNumber || '').trim().toLowerCase() === needle
  );
}

// =========================================================================
// ALARM-STYLE RECURRING REMINDERS ENGINE
// =========================================================================

function makeReminderHistoryEntry(
  event: ChequeReminderHistoryEntry['event'],
  note?: string,
  actor?: string,
  snoozedUntil?: string,
  nowDate: Date = new Date()
): ChequeReminderHistoryEntry {
  return {
    id: `rem_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    timestamp: nowDate.toISOString(),
    event,
    note,
    actor,
    snoozedUntil,
  };
}

export function buildReminderConfigFromPreset(params: {
  dueDate: string;
  preset: ChequeReminderPreset;
  customDateTime?: string;
  repeatMode?: ChequeReminderRepeatMode;
  repeatUntilDate?: string;
  notes?: string;
  actor?: string;
  existingHistory?: ChequeReminderHistoryEntry[];
  isExpiryAuto?: boolean;
  nowDate?: Date;
}): ChequeReminderConfig {
  const {
    dueDate,
    preset,
    customDateTime,
    repeatMode = 'none',
    repeatUntilDate,
    notes,
    actor,
    existingHistory = [],
    isExpiryAuto = false,
    nowDate = new Date(),
  } = params;

  let scheduledDate: Date;
  if (preset === 'custom' && customDateTime) {
    const parsed = new Date(customDateTime);
    scheduledDate = Number.isFinite(parsed.getTime()) ? parsed : nowDate;
  } else {
    const offset =
      preset === '7d_before' ? -7 : preset === '3d_before' ? -3 : preset === '1d_before' ? -1 : 0;
    const targetStr = addDaysToDateOnly(dueDate || toDateOnlyStr(nowDate), offset);
    const ms = parseDateOnlyMs(targetStr);
    scheduledDate = ms !== null ? new Date(ms) : new Date(nowDate);
    scheduledDate.setHours(9, 0, 0, 0);
  }

  const presetLabel =
    preset === '7d_before'
      ? '7 days before'
      : preset === '3d_before'
      ? '3 days before'
      : preset === '1d_before'
      ? '1 day before'
      : preset === 'on_date'
      ? 'On cheque date'
      : 'Custom schedule';

  return {
    enabled: true,
    preset,
    scheduledAt: scheduledDate.toISOString(),
    repeatMode,
    repeatUntilDate: repeatUntilDate || undefined,
    notes: notes || undefined,
    isExpiryAuto,
    snoozedUntil: undefined,
    dismissedAt: undefined,
    completedAt: undefined,
    history: [
      ...existingHistory,
      makeReminderHistoryEntry(
        isExpiryAuto ? 'expiry_scheduled' : 'created',
        `${presetLabel}${repeatMode !== 'none' ? ` • Repeats ${repeatMode}` : ''}${repeatUntilDate ? ` until ${repeatUntilDate}` : ''}`,
        actor,
        undefined,
        nowDate
      ),
    ],
  };
}

export type SnoozeOption = '10m' | '30m' | '1h' | '2h' | 'tomorrow' | 'custom';

export function computeSnoozeTarget(
  option: SnoozeOption,
  customDateTime?: string,
  nowDate: Date = new Date()
): string {
  const next = new Date(nowDate.getTime());
  if (option === '10m') next.setMinutes(next.getMinutes() + 10);
  else if (option === '30m') next.setMinutes(next.getMinutes() + 30);
  else if (option === '1h') next.setHours(next.getHours() + 1);
  else if (option === '2h') next.setHours(next.getHours() + 2);
  else if (option === 'tomorrow') {
    next.setDate(next.getDate() + 1);
    next.setHours(9, 0, 0, 0);
  } else if (option === 'custom' && customDateTime) {
    const parsed = new Date(customDateTime);
    if (Number.isFinite(parsed.getTime())) return parsed.toISOString();
    next.setHours(next.getHours() + 1);
  }
  return next.toISOString();
}

export function getEffectiveReminderConfig(chq: ChequeRecord): ChequeReminderConfig | null {
  if (chq.reminderConfig && typeof chq.reminderConfig === 'object') {
    return {
      ...chq.reminderConfig,
      history: Array.isArray(chq.reminderConfig.history) ? chq.reminderConfig.history : [],
    };
  }
  if (chq.reminderEnabled && chq.reminderDate) {
    const ms = parseDateOnlyMs(chq.reminderDate);
    const d = ms !== null ? new Date(ms) : new Date();
    d.setHours(9, 0, 0, 0);
    return {
      enabled: true,
      preset:
        chq.reminderDaysBefore === 7
          ? '7d_before'
          : chq.reminderDaysBefore === 3
          ? '3d_before'
          : chq.reminderDaysBefore === 1
          ? '1d_before'
          : chq.reminderDaysBefore === 0
          ? 'on_date'
          : 'custom',
      scheduledAt: d.toISOString(),
      repeatMode: 'none',
      notes: chq.reminderNotes,
      history: [],
    };
  }
  return null;
}

export function isRepeatWindowExpired(cfg: ChequeReminderConfig, nowDate: Date = new Date()): boolean {
  if (!cfg.repeatUntilDate) return false;
  const endMs = parseDateOnlyMs(cfg.repeatUntilDate);
  if (endMs === null) return false;
  const endOfDay = endMs + 24 * 60 * 60 * 1000 - 1;
  return nowDate.getTime() > endOfDay;
}

export function isReminderDue(
  chq: ChequeRecord,
  nowDate: Date = new Date()
): boolean {
  if (!isChequeOpen(chq)) return false;
  const cfg = getEffectiveReminderConfig(chq);
  if (!cfg || !cfg.enabled || cfg.completedAt) return false;
  if (cfg.repeatMode !== 'none' && isRepeatWindowExpired(cfg, nowDate)) return false;

  const nowMs = nowDate.getTime();
  // Active snooze postpones firing
  if (cfg.snoozedUntil) {
    const snoozeMs = Date.parse(cfg.snoozedUntil);
    if (Number.isFinite(snoozeMs) && nowMs < snoozeMs) return false;
    if (Number.isFinite(snoozeMs) && nowMs >= snoozeMs) return true;
  }

  const schedMs = Date.parse(cfg.scheduledAt);
  if (!Number.isFinite(schedMs) || nowMs < schedMs) return false;

  // Repeating alarm: if dismissed, re-fires after repeat interval until Done is clicked!
  if (cfg.repeatMode === 'hourly' || cfg.repeatMode === 'daily') {
    const intervalMs = cfg.repeatMode === 'hourly' ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    const lastAckMs = cfg.dismissedAt ? Date.parse(cfg.dismissedAt) : NaN;
    if (Number.isFinite(lastAckMs)) {
      return nowMs - lastAckMs >= intervalMs;
    }
    return true;
  }

  // Non-repeating alarm: stays due until explicitly marked Done (dismiss hides toast transiently)
  if (cfg.dismissedAt) {
    // Allow resurfacing in alarm center / missed list, avoid instant re-toast within 5 min
    const disMs = Date.parse(cfg.dismissedAt);
    if (Number.isFinite(disMs) && nowMs - disMs < 5 * 60 * 1000) return false;
  }
  return true;
}

export function isReminderMissed(
  chq: ChequeRecord,
  nowDate: Date = new Date()
): boolean {
  if (!isChequeOpen(chq)) return false;
  const cfg = getEffectiveReminderConfig(chq);
  if (!cfg || !cfg.enabled || cfg.completedAt) return false;
  const schedMs = Date.parse(cfg.scheduledAt);
  if (!Number.isFinite(schedMs)) return false;
  const overdueHours = (nowDate.getTime() - schedMs) / (60 * 60 * 1000);
  if (overdueHours < 24) return false;
  if (cfg.snoozedUntil && Date.parse(cfg.snoozedUntil) > nowDate.getTime()) return false;
  return true;
}

/**
 * Applies an alarm action while strictly enforcing:
 * - "dismiss": records dismissal, hides alert temporarily, NEVER marks completedAt and NEVER disables repeating alarms.
 * - "done": sets completedAt, disables alarm, stops repeats permanently.
 */
export function applyReminderAction(params: {
  config: ChequeReminderConfig;
  action: 'trigger' | 'snooze' | 'dismiss' | 'done' | 'missed';
  snoozedUntil?: string;
  actor?: string;
  note?: string;
  nowDate?: Date;
}): ChequeReminderConfig {
  const { config, action, snoozedUntil, actor, note, nowDate = new Date() } = params;
  const iso = nowDate.toISOString();
  const next: ChequeReminderConfig = {
    ...config,
    history: Array.isArray(config.history) ? [...config.history] : [],
  };

  if (action === 'trigger') {
    next.lastTriggeredAt = iso;
    next.history.push(makeReminderHistoryEntry('triggered', note || 'Alarm triggered', actor, undefined, nowDate));
  } else if (action === 'snooze') {
    next.snoozedUntil = snoozedUntil || computeSnoozeTarget('10m', undefined, nowDate);
    next.dismissedAt = undefined;
    next.history.push(
      makeReminderHistoryEntry(
        'snoozed',
        note || `Snoozed until ${new Date(next.snoozedUntil).toLocaleString()}`,
        actor,
        next.snoozedUntil,
        nowDate
      )
    );
  } else if (action === 'dismiss') {
    // CRITICAL: Dismissing a notification NEVER completes the reminder!
    next.dismissedAt = iso;
    next.history.push(
      makeReminderHistoryEntry(
        'dismissed',
        note || (next.repeatMode !== 'none' ? 'Dismissed (will repeat until Done)' : 'Notification dismissed (still active)'),
        actor,
        undefined,
        nowDate
      )
    );
  } else if (action === 'done') {
    next.completedAt = iso;
    next.enabled = false;
    next.snoozedUntil = undefined;
    next.history.push(makeReminderHistoryEntry('completed', note || 'Marked Done', actor, undefined, nowDate));
  } else if (action === 'missed') {
    next.history.push(makeReminderHistoryEntry('missed', note || 'Reminder missed', actor, undefined, nowDate));
  }

  return next;
}

export function getChequesNeedingExpiryAutoReminder(
  cheques: ChequeRecord[],
  settings: ChequeManagerSettings,
  nowDate: Date = new Date()
): Array<{ cheque: ChequeRecord; nextConfig: ChequeReminderConfig; expiryDate: string }> {
  if (!settings.autoExpiryReminders) return [];
  const results: Array<{ cheque: ChequeRecord; nextConfig: ChequeReminderConfig; expiryDate: string }> = [];

  for (const chq of cheques || []) {
    if (!isChequeOpen(chq)) continue;
    const expiry = getChequeExpiryInfo(chq, settings, nowDate);
    if (expiry.state !== 'expiring_soon') continue;

    const existing = getEffectiveReminderConfig(chq);
    if (existing && (existing.enabled || existing.isExpiryAuto || existing.completedAt)) continue;

    const nextConfig = buildReminderConfigFromPreset({
      dueDate: expiry.expiryDate,
      preset: 'custom',
      customDateTime: `${toDateOnlyStr(nowDate)}T09:00`,
      repeatMode: 'daily',
      repeatUntilDate: expiry.expiryDate,
      notes: `Auto expiry alert: Cheque #${chq.chequeNumber} expires on ${expiry.expiryDate}`,
      isExpiryAuto: true,
      actor: 'System',
      nowDate,
    });
    results.push({ cheque: chq, nextConfig, expiryDate: expiry.expiryDate });
  }
  return results;
}

// =========================================================================
// ATTACHMENTS VALIDATION
// =========================================================================

export function validateChequeAttachment(file: {
  name: string;
  type: string;
  size: number;
}): { ok: boolean; error?: string } {
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';
  const allowedExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf']);
  if (!ALLOWED_ATTACHMENT_MIMES.has(mime) && !allowedExts.has(ext)) {
    return {
      ok: false,
      error: 'Unsupported file type. Allowed formats: JPG, PNG, WebP, GIF, or PDF.',
    };
  }
  if (Number(file.size || 0) > MAX_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: 'File exceeds the 2 MB limit. Please compress or resize before uploading.',
    };
  }
  return { ok: true };
}

export function buildChequeAttachmentFromDataUrl(params: {
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  uploadedBy?: string;
}): ChequeAttachment {
  return {
    id: `att_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    name: params.name,
    mimeType: params.mimeType || 'application/octet-stream',
    size: Number(params.size || 0),
    dataUrl: params.dataUrl,
    uploadedAt: new Date().toISOString(),
    uploadedBy: params.uploadedBy,
  };
}

// =========================================================================
// DASHBOARD METRICS, FILTERING & SORTING
// =========================================================================

export type ChequeQuickScope =
  | 'all'
  | 'in_hand'
  | 'with_parties'
  | 'pending'
  | 'expiring_soon'
  | 'expired'
  | 'needing_attention'
  | 'due_today'
  | 'needing_deposit'
  | 'follow_ups'
  | 'active_reminders'
  | 'upcoming_7'
  | 'upcoming_30'
  | 'received'
  | 'issued'
  | 'cleared'
  | 'bounced'
  | 'archived';

export interface BucketSummary {
  count: number;
  total: number;
}

export interface ChequeDashboardMetrics {
  today: {
    needingAttention: BucketSummary;
    dueToday: BucketSummary;
    needingDeposit: BucketSummary;
    followUps: BucketSummary;
    activeReminders: BucketSummary;
  };
  upcoming: {
    next7Days: BucketSummary;
    next30Days: BucketSummary;
  };
  expiry: {
    expiringSoon: BucketSummary;
    expired: BucketSummary;
  };
  summary: {
    totalOpen: BucketSummary;
    inHand: BucketSummary;
    withParties: BucketSummary;
    receivedTotal: BucketSummary;
    issuedTotal: BucketSummary;
    clearedTotal: BucketSummary;
    bouncedTotal: BucketSummary;
    archivedCount: number;
  };
}

function addToBucket(b: BucketSummary, amount: number): void {
  b.count += 1;
  b.total = normalizeMoney(b.total + normalizeMoney(amount));
}

export function matchesChequeQuickScope(
  chq: ChequeRecord,
  scope: ChequeQuickScope,
  settings: ChequeManagerSettings = DEFAULT_CHEQUE_MANAGER_SETTINGS,
  nowDate: Date = new Date()
): boolean {
  if (scope === 'archived') return Boolean(chq.isArchived);
  if (chq.isArchived) return false;

  const open = isChequeOpen(chq);
  const daysToDue = diffDaysFromToday(chq.dueDate, nowDate);
  const daysToDeposit = diffDaysFromToday(chq.expectedDepositDate || chq.dueDate, nowDate);
  const expiry = getChequeExpiryInfo(chq, settings, nowDate);
  const remCfg = getEffectiveReminderConfig(chq);

  switch (scope) {
    case 'all':
      return true;
    case 'in_hand':
      return isChequeInHand(chq);
    case 'with_parties':
      return isChequeWithParties(chq);
    case 'pending':
      return open;
    case 'expiring_soon':
      return expiry.state === 'expiring_soon';
    case 'expired':
      return expiry.state === 'expired';
    case 'due_today':
      return open && daysToDue === 0;
    case 'needing_deposit':
      return isChequeInHand(chq) && daysToDeposit !== null && daysToDeposit <= 0;
    case 'follow_ups':
      return open && (chq.status === 'on_hold' || chq.status === 'deposited' || chq.status === 'presented' || (daysToDue !== null && daysToDue < 0));
    case 'active_reminders':
      return open && Boolean(remCfg && remCfg.enabled && !remCfg.completedAt);
    case 'needing_attention':
      return (
        open &&
        (daysToDue !== null && daysToDue <= 0 ||
          expiry.state === 'expired' ||
          expiry.state === 'expiring_soon' ||
          isReminderDue(chq, nowDate) ||
          chq.status === 'on_hold')
      );
    case 'upcoming_7':
      return open && daysToDue !== null && daysToDue >= 0 && daysToDue <= 7;
    case 'upcoming_30':
      return open && daysToDue !== null && daysToDue >= 0 && daysToDue <= 30;
    case 'received':
      return chq.type === 'received';
    case 'issued':
      return chq.type === 'issued';
    case 'cleared':
      return chq.status === 'cleared';
    case 'bounced':
      return chq.status === 'bounced';
    default:
      return true;
  }
}

export function computeChequeDashboardMetrics(
  cheques: ChequeRecord[],
  settings: ChequeManagerSettings = DEFAULT_CHEQUE_MANAGER_SETTINGS,
  nowDate: Date = new Date()
): ChequeDashboardMetrics {
  const empty = (): BucketSummary => ({ count: 0, total: 0 });
  const metrics: ChequeDashboardMetrics = {
    today: {
      needingAttention: empty(),
      dueToday: empty(),
      needingDeposit: empty(),
      followUps: empty(),
      activeReminders: empty(),
    },
    upcoming: {
      next7Days: empty(),
      next30Days: empty(),
    },
    expiry: {
      expiringSoon: empty(),
      expired: empty(),
    },
    summary: {
      totalOpen: empty(),
      inHand: empty(),
      withParties: empty(),
      receivedTotal: empty(),
      issuedTotal: empty(),
      clearedTotal: empty(),
      bouncedTotal: empty(),
      archivedCount: 0,
    },
  };

  for (const chq of cheques || []) {
    if (!chq) continue;
    if (chq.isArchived) {
      metrics.summary.archivedCount += 1;
      continue;
    }
    const amt = normalizeMoney(chq.amount);
    if (matchesChequeQuickScope(chq, 'needing_attention', settings, nowDate)) addToBucket(metrics.today.needingAttention, amt);
    if (matchesChequeQuickScope(chq, 'due_today', settings, nowDate)) addToBucket(metrics.today.dueToday, amt);
    if (matchesChequeQuickScope(chq, 'needing_deposit', settings, nowDate)) addToBucket(metrics.today.needingDeposit, amt);
    if (matchesChequeQuickScope(chq, 'follow_ups', settings, nowDate)) addToBucket(metrics.today.followUps, amt);
    if (matchesChequeQuickScope(chq, 'active_reminders', settings, nowDate)) addToBucket(metrics.today.activeReminders, amt);
    if (matchesChequeQuickScope(chq, 'upcoming_7', settings, nowDate)) addToBucket(metrics.upcoming.next7Days, amt);
    if (matchesChequeQuickScope(chq, 'upcoming_30', settings, nowDate)) addToBucket(metrics.upcoming.next30Days, amt);
    if (matchesChequeQuickScope(chq, 'expiring_soon', settings, nowDate)) addToBucket(metrics.expiry.expiringSoon, amt);
    if (matchesChequeQuickScope(chq, 'expired', settings, nowDate)) addToBucket(metrics.expiry.expired, amt);

    if (isChequeOpen(chq)) addToBucket(metrics.summary.totalOpen, amt);
    if (isChequeInHand(chq)) addToBucket(metrics.summary.inHand, amt);
    if (isChequeWithParties(chq)) addToBucket(metrics.summary.withParties, amt);
    if (chq.type === 'received') addToBucket(metrics.summary.receivedTotal, amt);
    if (chq.type === 'issued') addToBucket(metrics.summary.issuedTotal, amt);
    if (chq.status === 'cleared') addToBucket(metrics.summary.clearedTotal, amt);
    if (chq.status === 'bounced') addToBucket(metrics.summary.bouncedTotal, amt);
  }
  return metrics;
}

export interface ChequeFilterState {
  scope: ChequeQuickScope;
  search: string;
  type: 'all' | 'received' | 'issued';
  status: 'all' | ChequeStatus;
  bank: string;
  party: string;
  dateFrom: string;
  dateTo: string;
  sortBy: 'due_asc' | 'due_desc' | 'amount_desc' | 'amount_asc' | 'issue_desc' | 'party_asc';
}

export function filterAndSortCheques(
  cheques: ChequeRecord[],
  filter: ChequeFilterState,
  settings: ChequeManagerSettings = DEFAULT_CHEQUE_MANAGER_SETTINGS,
  nowDate: Date = new Date()
): ChequeRecord[] {
  const q = filter.search.trim().toLowerCase();
  const bankQ = filter.bank.trim().toLowerCase();
  const partyQ = filter.party.trim().toLowerCase();

  const filtered = (cheques || []).filter((chq) => {
    if (!chq) return false;
    if (!matchesChequeQuickScope(chq, filter.scope, settings, nowDate)) return false;
    if (filter.type !== 'all' && chq.type !== filter.type) return false;
    if (filter.status !== 'all' && chq.status !== filter.status) return false;
    if (bankQ && !String(chq.bankName || '').toLowerCase().includes(bankQ)) return false;
    if (partyQ) {
      const partyMatch =
        String(chq.partyName || '').toLowerCase().includes(partyQ) ||
        String(chq.endorsedToSupplierName || '').toLowerCase().includes(partyQ) ||
        String(chq.originalOwnerName || '').toLowerCase().includes(partyQ);
      if (!partyMatch) return false;
    }
    if (filter.dateFrom) {
      const d = String(chq.dueDate || chq.issueDate || '').slice(0, 10);
      if (d && d < filter.dateFrom) return false;
    }
    if (filter.dateTo) {
      const d = String(chq.dueDate || chq.issueDate || '').slice(0, 10);
      if (d && d > filter.dateTo) return false;
    }
    if (q) {
      const hay = [
        chq.chequeNumber,
        chq.partyName,
        chq.bankName,
        chq.branchName,
        chq.accountReference,
        chq.originalOwnerName,
        chq.originalOwnerAccount,
        chq.endorsedToSupplierName,
        chq.relatedInvoiceOrPo,
        chq.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filter.sortBy) {
      case 'due_asc':
        return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
      case 'due_desc':
        return String(b.dueDate || '').localeCompare(String(a.dueDate || ''));
      case 'amount_desc':
        return normalizeMoney(b.amount) - normalizeMoney(a.amount);
      case 'amount_asc':
        return normalizeMoney(a.amount) - normalizeMoney(b.amount);
      case 'issue_desc':
        return String(b.issueDate || '').localeCompare(String(a.issueDate || ''));
      case 'party_asc':
        return String(a.partyName || '').localeCompare(String(b.partyName || ''));
      default:
        return 0;
    }
  });
  return sorted;
}

// =========================================================================
// 12 NON-ACCOUNTING REPORTS
// =========================================================================

export type ChequeReportType =
  | 'received'
  | 'issued'
  | 'in_hand'
  | 'with_parties'
  | 'pending'
  | 'cleared'
  | 'bounced'
  | 'upcoming'
  | 'reminder'
  | 'date_range'
  | 'bank_wise'
  | 'party_wise';

export const CHEQUE_REPORT_TYPES: Array<{ id: ChequeReportType; label: string; description: string }> = [
  { id: 'received', label: 'Received Cheques', description: 'All cheques received from customers or parties' },
  { id: 'issued', label: 'Issued Cheques', description: 'All cheques issued to suppliers or parties' },
  { id: 'in_hand', label: 'In Hand', description: 'Received cheques physically in hand awaiting action' },
  { id: 'with_parties', label: 'With Parties', description: 'Endorsed / passed-on cheques currently with suppliers' },
  { id: 'pending', label: 'Pending Open', description: 'All open, un-cleared, non-bounced cheques' },
  { id: 'cleared', label: 'Cleared', description: 'All cleared / passed cheques' },
  { id: 'bounced', label: 'Bounced', description: 'Dishonored and bounced cheques' },
  { id: 'upcoming', label: 'Upcoming (30 Days)', description: 'Open cheques maturing within the next 30 days' },
  { id: 'reminder', label: 'Reminder Report', description: 'Cheques with active, snoozed, or missed reminders' },
  { id: 'date_range', label: 'Date Range', description: 'Cheques filtered by selected cheque/due date window' },
  { id: 'bank_wise', label: 'Bank-Wise Summary', description: 'Cheque count and total amount grouped by bank' },
  { id: 'party_wise', label: 'Party-Wise Summary', description: 'Cheque count and total amount grouped by party' },
];

export interface ChequeReportResult {
  type: ChequeReportType;
  title: string;
  generatedAt: string;
  columns: string[];
  rows: string[][];
  summary: { totalCount: number; totalAmount: number };
}

export function buildChequeReport(params: {
  type: ChequeReportType;
  cheques: ChequeRecord[];
  dateFrom?: string;
  dateTo?: string;
  currencySymbol?: string;
  settings?: ChequeManagerSettings;
  nowDate?: Date;
}): ChequeReportResult {
  const {
    type,
    cheques,
    dateFrom,
    dateTo,
    currencySymbol = 'Rs',
    settings = DEFAULT_CHEQUE_MANAGER_SETTINGS,
    nowDate = new Date(),
  } = params;

  const active = (cheques || []).filter((c) => c && !c.isArchived);
  const label = CHEQUE_REPORT_TYPES.find((r) => r.id === type)?.label || 'Cheque Report';

  const pickList = (): ChequeRecord[] => {
    switch (type) {
      case 'received':
        return active.filter((c) => c.type === 'received');
      case 'issued':
        return active.filter((c) => c.type === 'issued');
      case 'in_hand':
        return active.filter((c) => isChequeInHand(c));
      case 'with_parties':
        return active.filter((c) => isChequeWithParties(c));
      case 'pending':
        return active.filter((c) => isChequeOpen(c));
      case 'cleared':
        return active.filter((c) => c.status === 'cleared');
      case 'bounced':
        return active.filter((c) => c.status === 'bounced');
      case 'upcoming':
        return active.filter((c) => matchesChequeQuickScope(c, 'upcoming_30', settings, nowDate));
      case 'reminder':
        return active.filter((c) => {
          const cfg = getEffectiveReminderConfig(c);
          return Boolean(cfg && (cfg.enabled || cfg.snoozedUntil || (cfg.history || []).length > 0));
        });
      case 'date_range':
        return active.filter((c) => {
          const d = String(c.dueDate || c.issueDate || '').slice(0, 10);
          if (dateFrom && d < dateFrom) return false;
          if (dateTo && d > dateTo) return false;
          return true;
        });
      default:
        return active;
    }
  };

  if (type === 'bank_wise') {
    const groups = new Map<string, { count: number; openAmt: number; clearedAmt: number; totalAmt: number }>();
    for (const c of active) {
      const bank = (c.bankName || 'Unspecified Bank').trim();
      const g = groups.get(bank) || { count: 0, openAmt: 0, clearedAmt: 0, totalAmt: 0 };
      g.count += 1;
      const amt = normalizeMoney(c.amount);
      g.totalAmt = normalizeMoney(g.totalAmt + amt);
      if (isChequeOpen(c)) g.openAmt = normalizeMoney(g.openAmt + amt);
      if (c.status === 'cleared') g.clearedAmt = normalizeMoney(g.clearedAmt + amt);
      groups.set(bank, g);
    }
    const rows = Array.from(groups.entries())
      .sort((a, b) => b[1].totalAmt - a[1].totalAmt)
      .map(([bank, g]) => [
        bank,
        String(g.count),
        formatMoney(g.openAmt, currencySymbol),
        formatMoney(g.clearedAmt, currencySymbol),
        formatMoney(g.totalAmt, currencySymbol),
      ]);
    const totalAmount = active.reduce((s, c) => normalizeMoney(s + normalizeMoney(c.amount)), 0);
    return {
      type,
      title: label,
      generatedAt: nowDate.toISOString(),
      columns: ['Bank', 'Cheque Count', 'Open Amount', 'Cleared Amount', 'Total Amount'],
      rows,
      summary: { totalCount: active.length, totalAmount },
    };
  }

  if (type === 'party_wise') {
    const groups = new Map<string, { type: string; count: number; openAmt: number; bouncedCount: number; totalAmt: number }>();
    for (const c of active) {
      const party = (c.partyName || 'Unknown Party').trim();
      const g = groups.get(party) || {
        type: c.partyType || (c.type === 'received' ? 'customer' : 'supplier'),
        count: 0,
        openAmt: 0,
        bouncedCount: 0,
        totalAmt: 0,
      };
      g.count += 1;
      const amt = normalizeMoney(c.amount);
      g.totalAmt = normalizeMoney(g.totalAmt + amt);
      if (isChequeOpen(c)) g.openAmt = normalizeMoney(g.openAmt + amt);
      if (c.status === 'bounced') g.bouncedCount += 1;
      groups.set(party, g);
    }
    const rows = Array.from(groups.entries())
      .sort((a, b) => b[1].totalAmt - a[1].totalAmt)
      .map(([party, g]) => [
        party,
        g.type,
        String(g.count),
        String(g.bouncedCount),
        formatMoney(g.openAmt, currencySymbol),
        formatMoney(g.totalAmt, currencySymbol),
      ]);
    const totalAmount = active.reduce((s, c) => normalizeMoney(s + normalizeMoney(c.amount)), 0);
    return {
      type,
      title: label,
      generatedAt: nowDate.toISOString(),
      columns: ['Party', 'Type', 'Cheques', 'Bounced', 'Open Amount', 'Total Amount'],
      rows,
      summary: { totalCount: active.length, totalAmount },
    };
  }

  const list = pickList().sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')));
  const totalAmount = list.reduce((s, c) => normalizeMoney(s + normalizeMoney(c.amount)), 0);

  if (type === 'reminder') {
    const rows = list.map((c) => {
      const cfg = getEffectiveReminderConfig(c);
      const state = cfg?.completedAt
        ? 'Completed'
        : isReminderMissed(c, nowDate)
        ? 'Missed'
        : cfg?.snoozedUntil
        ? `Snoozed (${new Date(cfg.snoozedUntil).toLocaleString()})`
        : cfg?.enabled
        ? 'Active'
        : 'Off';
      return [
        c.chequeNumber,
        c.partyName,
        c.bankName,
        c.dueDate || '',
        formatMoney(c.amount, currencySymbol),
        cfg?.scheduledAt ? new Date(cfg.scheduledAt).toLocaleString() : '-',
        cfg?.repeatMode || 'none',
        state,
      ];
    });
    return {
      type,
      title: label,
      generatedAt: nowDate.toISOString(),
      columns: ['Cheque #', 'Party', 'Bank', 'Due Date', 'Amount', 'Scheduled At', 'Repeat', 'Reminder Status'],
      rows,
      summary: { totalCount: list.length, totalAmount },
    };
  }

  const rows = list.map((c) => [
    c.chequeNumber,
    c.type === 'received' ? 'Received' : 'Issued',
    c.partyName,
    c.endorsedToSupplierName ? `With ${c.endorsedToSupplierName}` : c.isOwnCheque === false ? `3rd-Party (${c.originalOwnerName || 'Other'})` : 'Own',
    `${c.bankName || ''}${c.branchName ? ` / ${c.branchName}` : ''}`,
    c.issueDate || '',
    c.dueDate || '',
    getChequeStatusMeta(c.status).shortLabel,
    formatMoney(c.amount, currencySymbol),
  ]);

  return {
    type,
    title: dateFrom || dateTo ? `${label} (${dateFrom || 'Start'} to ${dateTo || 'End'})` : label,
    generatedAt: nowDate.toISOString(),
    columns: ['Cheque #', 'Type', 'Party', 'Holder / Owner', 'Bank / Branch', 'Cheque Date', 'Due Date', 'Status', 'Amount'],
    rows,
    summary: { totalCount: list.length, totalAmount },
  };
}

// =========================================================================
// SAFE PRINTING (HIDDEN IFRAME — NO window.open / NO window.alert) & EXPORTS
// =========================================================================

export function printHtmlInHiddenIframe(html: string): boolean {
  if (typeof document === 'undefined') return false;
  const existing = document.getElementById('cheque-print-iframe');
  if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

  const iframe = document.createElement('iframe');
  iframe.id = 'cheque-print-iframe';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) return false;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 180);
  return true;
}

export function downloadBlobFile(content: string, filename: string, mimeType: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 200);
}

function buildA4Wrapper(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
    body { color: #0f172a; margin: 0; padding: 12px; font-size: 12px; line-height: 1.4; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 16px; }
    .hdr h1 { margin: 0; font-size: 20px; letter-spacing: -0.02em; }
    .hdr .sub { color: #475569; font-size: 11px; margin-top: 2px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; }
    .num { text-align: right; white-space: nowrap; }
    .total-row td { font-weight: 700; background: #f8fafc; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; margin-top: 48px; }
    .sig-box { border-top: 1px solid #334155; padding-top: 6px; text-align: center; font-size: 11px; color: #334155; }
    .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; background: #e2e8f0; font-size: 10px; font-weight: 600; }
    .footer { margin-top: 20px; font-size: 10px; color: #64748b; text-align: center; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

export function buildDepositSlipHtml(params: {
  cheques: ChequeRecord[];
  bankAccountLabel?: string;
  businessName?: string;
  currencySymbol?: string;
  slipDate?: string;
}): string {
  const {
    cheques,
    bankAccountLabel = 'Deposit Bank Account',
    businessName = 'Cheque Manager',
    currencySymbol = 'Rs',
    slipDate = toDateOnlyStr(new Date()),
  } = params;

  const total = cheques.reduce((s, c) => normalizeMoney(s + normalizeMoney(c.amount)), 0);
  const rows = cheques
    .map(
      (c, i) => `<tr>
        <td>${i + 1}</td>
        <td><strong>${escapeHtml(c.chequeNumber)}</strong></td>
        <td>${escapeHtml(c.issueDate || '-')}</td>
        <td>${escapeHtml(c.bankName)}${c.branchName ? ` — ${escapeHtml(c.branchName)}` : ''}</td>
        <td>${escapeHtml(c.partyName)}${c.isOwnCheque === false && c.originalOwnerName ? `<br/><span style="color:#64748b;font-size:10px">Owner: ${escapeHtml(c.originalOwnerName)}</span>` : ''}</td>
        <td>${escapeHtml(c.accountReference || '-')}</td>
        <td class="num">${escapeHtml(formatMoney(c.amount, currencySymbol))}</td>
      </tr>`
    )
    .join('');

  return buildA4Wrapper(
    `Bank Deposit Slip - ${slipDate}`,
    `<div class="hdr">
      <div>
        <h1>BANK DEPOSIT SLIP</h1>
        <div class="sub">${escapeHtml(businessName)}</div>
      </div>
      <div style="text-align:right">
        <div><strong>Date:</strong> ${escapeHtml(slipDate)}</div>
        <div><strong>Cheques:</strong> ${cheques.length}</div>
      </div>
    </div>
    <div class="meta">
      <div><strong>Deposit To:</strong><br/>${escapeHtml(bankAccountLabel)}</div>
      <div><strong>Slip Reference:</strong><br/>DS-${escapeHtml(slipDate.replace(/-/g, ''))}-${String(cheques.length).padStart(2, '0')}</div>
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Cheque No.</th>
          <th>Cheque Date</th>
          <th>Bank / Branch</th>
          <th>Drawer / Party</th>
          <th>A/C Ref</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
        <tr class="total-row">
          <td colspan="6" style="text-align:right">TOTAL DEPOSIT AMOUNT (${cheques.length} Cheque${cheques.length === 1 ? '' : 's'})</td>
          <td class="num">${escapeHtml(formatMoney(total, currencySymbol))}</td>
        </tr>
      </tbody>
    </table>
    <div class="sigs">
      <div class="sig-box">Prepared By</div>
      <div class="sig-box">Deposited By</div>
      <div class="sig-box">Bank Teller Stamp &amp; Signature</div>
    </div>
    <div class="footer">Generated on ${escapeHtml(new Date().toLocaleString())}</div>`
  );
}

export function buildHandoverReceiptHtml(params: {
  cheque: ChequeRecord;
  recipientName: string;
  recipientPhone?: string;
  businessName?: string;
  currencySymbol?: string;
  notes?: string;
}): string {
  const {
    cheque,
    recipientName,
    recipientPhone,
    businessName = 'Cheque Manager',
    currencySymbol = 'Rs',
    notes,
  } = params;

  const isEndorsed = Boolean(cheque.isThirdPartyEndorsed);
  return buildA4Wrapper(
    `Cheque Handover Receipt - ${cheque.chequeNumber}`,
    `<div class="hdr">
      <div>
        <h1>CHEQUE HANDOVER RECEIPT</h1>
        <div class="sub">${escapeHtml(businessName)}</div>
      </div>
      <div style="text-align:right">
        <div><strong>Receipt Date:</strong> ${escapeHtml(cheque.endorsedDate || toDateOnlyStr(new Date()))}</div>
        <div><span class="badge">${isEndorsed ? '3RD-PARTY ENDORSEMENT' : cheque.type.toUpperCase()}</span></div>
      </div>
    </div>
    <div class="meta">
      <div>
        <strong>Handed Over To:</strong><br/>
        ${escapeHtml(recipientName || cheque.endorsedToSupplierName || cheque.partyName)}
        ${recipientPhone ? `<br/><span style="color:#475569">${escapeHtml(recipientPhone)}</span>` : ''}
      </div>
      <div>
        <strong>Original Source / Drawer:</strong><br/>
        ${escapeHtml(cheque.isOwnCheque === false && cheque.originalOwnerName ? cheque.originalOwnerName : cheque.partyName)}
        ${cheque.originalOwnerAccount ? `<br/><span style="color:#475569">A/C: ${escapeHtml(cheque.originalOwnerAccount)}</span>` : ''}
      </div>
    </div>
    <table>
      <tbody>
        <tr><th style="width:32%">Cheque Number</th><td><strong>${escapeHtml(cheque.chequeNumber)}</strong></td></tr>
        <tr><th>Bank &amp; Branch</th><td>${escapeHtml(cheque.bankName)}${cheque.branchName ? ` — ${escapeHtml(cheque.branchName)}` : ''}</td></tr>
        <tr><th>Cheque Date</th><td>${escapeHtml(cheque.issueDate || '-')}</td></tr>
        <tr><th>Due / Expected Date</th><td>${escapeHtml(cheque.dueDate || '-')}</td></tr>
        <tr><th>Amount</th><td><strong>${escapeHtml(formatMoney(cheque.amount, currencySymbol))}</strong></td></tr>
        <tr><th>Account / Ref No.</th><td>${escapeHtml(cheque.accountReference || cheque.relatedInvoiceOrPo || '-')}</td></tr>
        <tr><th>Notes / Terms</th><td>${escapeHtml(notes || cheque.endorsedNotes || cheque.notes || 'Received in good condition subject to realization.')}</td></tr>
      </tbody>
    </table>
    <div class="sigs">
      <div class="sig-box">Issued By (${escapeHtml(businessName)})</div>
      <div class="sig-box">Witness</div>
      <div class="sig-box">Received By (${escapeHtml(recipientName)})</div>
    </div>
    <div class="footer">Generated on ${escapeHtml(new Date().toLocaleString())}</div>`
  );
}

export function buildChequeReportHtml(
  report: ChequeReportResult,
  businessName = 'Cheque Manager',
  currencySymbol = 'Rs'
): string {
  const thead = `<tr>${report.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>`;
  const tbody = report.rows.length
    ? report.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
        .join('')
    : `<tr><td colspan="${report.columns.length}" style="text-align:center;color:#64748b">No matching cheques found.</td></tr>`;

  return buildA4Wrapper(
    report.title,
    `<div class="hdr">
      <div>
        <h1>${escapeHtml(report.title)}</h1>
        <div class="sub">${escapeHtml(businessName)} • Non-Accounting Cheque Report</div>
      </div>
      <div style="text-align:right">
        <div><strong>Records:</strong> ${report.summary.totalCount}</div>
        <div><strong>Total:</strong> ${escapeHtml(formatMoney(report.summary.totalAmount, currencySymbol))}</div>
      </div>
    </div>
    <table><thead>${thead}</thead><tbody>${tbody}</tbody></table>
    <div class="footer">Generated on ${escapeHtml(new Date(report.generatedAt).toLocaleString())}</div>`
  );
}

export function buildExcelHtmlTable(
  title: string,
  columns: string[],
  rows: Array<Array<string | number>>
): string {
  const header = `<tr>${columns.map((c) => `<th style="background:#e2e8f0;font-weight:bold;border:1px solid #94a3b8;padding:6px;">${escapeHtml(c)}</th>`).join('')}</tr>`;
  const body = rows
    .map(
      (r) =>
        `<tr>${r
          .map((cell) => `<td style="border:1px solid #cbd5e1;padding:5px;">${escapeHtml(cell)}</td>`)
          .join('')}</tr>`
    )
    .join('');
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title></head><body><table>${header}${body}</table></body></html>`;
}

export function downloadChequeExcelExport(
  cheques: ChequeRecord[],
  filename = `cheques_export_${toDateOnlyStr(new Date())}.xls`
): void {
  const columns = [
    'Cheque #',
    'Type',
    'Status',
    'Party',
    'Party Type',
    'Own/Party',
    'Original Owner',
    'Original A/C',
    'Endorsed To',
    'Bank',
    'Branch',
    'Account Ref',
    'Amount',
    'Cheque Date',
    'Due Date',
    'Received/Issued Date',
    'Expected Deposit',
    'Invoice/PO',
    'Notes',
  ];
  const rows = cheques.map((c) => [
    c.chequeNumber,
    c.type,
    c.status,
    c.partyName,
    c.partyType || '',
    c.isOwnCheque === false ? 'Party Cheque' : 'Own Cheque',
    c.originalOwnerName || '',
    c.originalOwnerAccount || '',
    c.endorsedToSupplierName || '',
    c.bankName,
    c.branchName || '',
    c.accountReference || '',
    normalizeMoney(c.amount),
    c.issueDate || '',
    c.dueDate || '',
    c.receivedOrIssuedDate || '',
    c.expectedDepositDate || '',
    c.relatedInvoiceOrPo || '',
    c.notes || '',
  ]);
  const html = buildExcelHtmlTable('Cheques Export', columns, rows);
  downloadBlobFile(html, filename, 'application/vnd.ms-excel;charset=utf-8');
}

export function downloadChequeReportExcel(report: ChequeReportResult): void {
  const html = buildExcelHtmlTable(report.title, report.columns, report.rows);
  const slug = report.type.replace(/[^a-z0-9_]+/gi, '_');
  downloadBlobFile(
    html,
    `cheque_report_${slug}_${toDateOnlyStr(new Date())}.xls`,
    'application/vnd.ms-excel;charset=utf-8'
  );
}

// =========================================================================
// SETTINGS & BACKUP / RESTORE SAFETY
// =========================================================================

export function loadChequeSettings(): ChequeManagerSettings {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_CHEQUE_MANAGER_SETTINGS };
    const raw = localStorage.getItem(CHEQUE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CHEQUE_MANAGER_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      validityDays: Math.max(1, Number(parsed.validityDays || DEFAULT_CHEQUE_MANAGER_SETTINGS.validityDays)),
      expiryWarningDays: Math.max(1, Number(parsed.expiryWarningDays || DEFAULT_CHEQUE_MANAGER_SETTINGS.expiryWarningDays)),
      autoExpiryReminders: parsed.autoExpiryReminders !== false,
      backupRetentionDays: Math.max(1, Number(parsed.backupRetentionDays || DEFAULT_CHEQUE_MANAGER_SETTINGS.backupRetentionDays)),
      autoDailyBackup: parsed.autoDailyBackup !== false,
      defaultBanksByPartyKey:
        parsed.defaultBanksByPartyKey && typeof parsed.defaultBanksByPartyKey === 'object'
          ? parsed.defaultBanksByPartyKey
          : {},
    };
  } catch {
    return { ...DEFAULT_CHEQUE_MANAGER_SETTINGS };
  }
}

export function saveChequeSettings(settings: ChequeManagerSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CHEQUE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function loadChequeBackups(): ChequeBackupSnapshot[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CHEQUE_BACKUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistChequeBackups(snapshots: ChequeBackupSnapshot[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CHEQUE_BACKUPS_STORAGE_KEY, JSON.stringify(snapshots));
  } catch {
    // If localStorage is tight (e.g. large scans), keep only the 2 newest snapshots
    try {
      localStorage.setItem(CHEQUE_BACKUPS_STORAGE_KEY, JSON.stringify(snapshots.slice(0, 2)));
    } catch {
      // ignore
    }
  }
}

export function pruneChequeBackups(
  snapshots: ChequeBackupSnapshot[],
  retentionDays: number,
  nowDate: Date = new Date()
): ChequeBackupSnapshot[] {
  const maxAgeMs = Math.max(1, Number(retentionDays || 30)) * 24 * 60 * 60 * 1000;
  return snapshots.filter((snap) => {
    const createdMs = Date.parse(snap.createdAt);
    if (!Number.isFinite(createdMs)) return true;
    return nowDate.getTime() - createdMs <= maxAgeMs;
  });
}

export function createChequeBackupSnapshot(
  cheques: ChequeRecord[],
  source: ChequeBackupSnapshot['source'] = 'manual',
  retentionDays = 30,
  nowDate: Date = new Date()
): ChequeBackupSnapshot {
  const safeCheques = JSON.parse(JSON.stringify(cheques || [])) as ChequeRecord[];
  const snapshot: ChequeBackupSnapshot = {
    id: `chq_bkp_${nowDate.getTime()}_${Math.floor(Math.random() * 1000)}`,
    createdAt: nowDate.toISOString(),
    source,
    chequeCount: safeCheques.length,
    archivedCount: safeCheques.filter((c) => Boolean(c.isArchived)).length,
    cheques: safeCheques,
  };
  const existing = pruneChequeBackups(loadChequeBackups(), retentionDays, nowDate);
  const next = [snapshot, ...existing].slice(0, 30);
  persistChequeBackups(next);
  return snapshot;
}

export function runAutoDailyBackupIfNeeded(
  cheques: ChequeRecord[],
  settings: ChequeManagerSettings,
  nowDate: Date = new Date()
): ChequeBackupSnapshot | null {
  if (!settings.autoDailyBackup || !cheques || cheques.length === 0) return null;
  const today = toDateOnlyStr(nowDate);
  const existing = loadChequeBackups();
  const alreadyToday = existing.some(
    (s) => s.source === 'auto_daily' && String(s.createdAt || '').slice(0, 10) === today
  );
  if (alreadyToday) return null;
  return createChequeBackupSnapshot(cheques, 'auto_daily', settings.backupRetentionDays, nowDate);
}

export function downloadChequeBackupJson(snapshot: ChequeBackupSnapshot): void {
  const name = `cheque_backup_${String(snapshot.createdAt).slice(0, 10)}_${snapshot.source}.json`;
  downloadBlobFile(JSON.stringify(snapshot, null, 2), name, 'application/json;charset=utf-8');
}

export function parseChequeBackupJson(rawJson: string): ChequeRecord[] | null {
  try {
    const parsed = JSON.parse(rawJson);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.cheques) ? parsed.cheques : null;
    if (!list) return null;
    const valid = list.filter((c: any) => c && c.id && c.chequeNumber && c.type && c.amount !== undefined);
    return valid as ChequeRecord[];
  } catch {
    return null;
  }
}
