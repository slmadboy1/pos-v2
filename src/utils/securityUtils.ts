/**
 * Security & Input Sanitization Utilities
 * Hardened for OWASP Top 10 compliance:
 * - A01: Broken Access Control & Role Permissions
 * - A03: Injection (XSS, CSV / Excel Formula Injection)
 * - A04: Insecure Design & Input Boundaries
 * - A07: Identification & Authentication Failures (Brute Force Lockout)
 * - A08: Software & Data Integrity Failures (Safe JSON Deserialization)
 */

/**
 * Escapes HTML characters to prevent XSS (Cross-Site Scripting)
 */
export function escapeHtml(text?: string | null): string {
  if (text === null || text === undefined) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Sanitizes CSV cell content to prevent CSV Formula Injection (OWASP A03).
 * If a cell begins with '=', '+', '-', '@', '\t', '\r', spreadsheet software
 * (Excel, LibreOffice, Google Sheets) may execute it as an executable formula.
 * Prepending an apostrophe forces the spreadsheet to treat it strictly as text.
 */
export function sanitizeCsvField(field: unknown): string {
  if (field === null || field === undefined) return '""';
  let str = String(field);

  // Check for dangerous leading formula characters
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  // Escape internal double quotes by doubling them and enclose in quotes
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Safely parses and validates numbers, enforcing minimum and maximum boundaries (OWASP A04).
 */
export function sanitizeNumber(
  value: unknown,
  fallback = 0,
  min: number = 0,
  max: number = Number.MAX_SAFE_INTEGER
): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value));
  if (isNaN(num) || !isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

// -------------------------------------------------------------
// Authentication Brute-Force & Lockout Protection (OWASP A07)
// -------------------------------------------------------------
interface LoginAttemptRecord {
  count: number;
  firstAttemptTime: number;
  lockoutUntil: number;
}

const MAX_LOGIN_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 2 * 60 * 1000; // 2 minutes window
const LOCKOUT_DURATION_MS = 60 * 1000; // 60 seconds lockout

const STORAGE_KEY = 'textile_security_login_attempts';

function getAttemptRecords(): Record<string, LoginAttemptRecord> {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : {};
  } catch {
    return {};
  }
}

function saveAttemptRecords(records: Record<string, LoginAttemptRecord>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore localStorage failures
  }
}

export function checkLoginLockout(username: string): { isLocked: boolean; remainingSeconds: number } {
  const key = (username || '').trim().toLowerCase();
  const records = getAttemptRecords();
  const record = records[key];

  if (!record) {
    return { isLocked: false, remainingSeconds: 0 };
  }

  const now = Date.now();
  if (record.lockoutUntil && record.lockoutUntil > now) {
    const remaining = Math.ceil((record.lockoutUntil - now) / 1000);
    return { isLocked: true, remainingSeconds: remaining };
  }

  // Expired lockout
  if (record.lockoutUntil && record.lockoutUntil <= now) {
    delete records[key];
    saveAttemptRecords(records);
  }

  return { isLocked: false, remainingSeconds: 0 };
}

export function recordFailedLogin(username: string): { isLocked: boolean; remainingSeconds: number } {
  const key = (username || '').trim().toLowerCase();
  const records = getAttemptRecords();
  const now = Date.now();

  const record = records[key] || { count: 0, firstAttemptTime: now, lockoutUntil: 0 };

  // Reset window if expired
  if (now - record.firstAttemptTime > ATTEMPT_WINDOW_MS) {
    record.count = 1;
    record.firstAttemptTime = now;
    record.lockoutUntil = 0;
  } else {
    record.count += 1;
  }

  if (record.count >= MAX_LOGIN_ATTEMPTS) {
    record.lockoutUntil = now + LOCKOUT_DURATION_MS;
    records[key] = record;
    saveAttemptRecords(records);
    return { isLocked: true, remainingSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000) };
  }

  records[key] = record;
  saveAttemptRecords(records);
  return { isLocked: false, remainingSeconds: 0 };
}

export function recordSuccessfulLogin(username: string): void {
  const key = (username || '').trim().toLowerCase();
  const records = getAttemptRecords();
  if (records[key]) {
    delete records[key];
    saveAttemptRecords(records);
  }
}

// -------------------------------------------------------------
// Safe JSON Deserialization Validator (OWASP A08)
// -------------------------------------------------------------
export function validateBackupJsonStructure(parsed: any): { valid: boolean; reason?: string } {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, reason: 'Invalid payload: Root must be a valid JSON object.' };
  }

  // Validate that if specific known arrays exist, they are indeed arrays
  const arrayFields = [
    'fabrics',
    'sales',
    'customers',
    'suppliers',
    'supplierTransactions',
    'supplierPaymentReminders',
    'locations',
    'staffUsers',
    'bankAccounts',
    'cheques',
    'cashTransactions',
    'handExchanges',
    'wholesaleOrders',
    'purchaseOrders',
    'inwardPurchaseOrders',
    'goodsReceivedNotes',
    'tailoringOrders',
    'dayClosingReports',
    'stockTransferNotes',
    'stockTransfers',
    'interBranchSettlements',
    'fabricRemnants',
    'customerCreditAccounts',
    'customerCreditTxs',
    'shifts',
    'returns',
    'returnVouchers',
    'vendorReturns',
    'activityLogs',
    'whatsAppNotifications',
    'branchChats',
    'storefrontSessions',
    'floatDiscrepancyAlerts',
    'systemAlerts',
    'chartOfAccounts',
    'fiscalPeriods',
    'journalEntries',
    'journalLines',
    'warehouseLocations',
    'stockBalances',
    'stockMovements',
    'rfqs',
    'supplierQuotations',
    'supplierInvoices',
    'paymentAllocations',
    'auditEvents',
    'syncIdempotencyKeys',
    'pricingRules',
    'storefrontOrders',
  ];

  for (const field of arrayFields) {
    if (field in parsed && !Array.isArray(parsed[field])) {
      return { valid: false, reason: `Data integrity violation: "${field}" must be an array of records.` };
    }
  }

  // Validate settings if present
  if ('storeSettings' in parsed && (typeof parsed.storeSettings !== 'object' || parsed.storeSettings === null)) {
    return { valid: false, reason: 'Data integrity violation: "storeSettings" must be a valid object.' };
  }

  return { valid: true };
}
