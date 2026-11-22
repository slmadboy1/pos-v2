import {
  ActiveTab,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  FabricItem,
  FloatDiscrepancyAlert,
  Location,
  SaleTransaction,
  Supplier,
  SupplierPaymentReminder,
  SystemAlertRecord,
  SystemAlertSeverity,
  SystemAlertSourceType,
  SystemAlertStatus,
} from '../types';
import { getFabricBranchStock, getFabricTotalStock, getProductExpiryStatus } from './productInventoryUtils';

export type DashboardAlertCategory =
  | 'fast_moving_low_stock'
  | 'product_expiry'
  | 'vendor_payment_due'
  | 'customer_overdue'
  | 'cheque_received'
  | 'cheque_issued';

export type DashboardAlertSeverity = 'critical' | 'warning' | 'upcoming';

export interface DashboardOperationalAlert {
  id: string;
  category: DashboardAlertCategory;
  severity: DashboardAlertSeverity;
  title: string;
  subtitle: string;
  metricPrimary: string;
  metricSecondary?: string;
  daysDelta?: number; // negative = overdue by abs days; 0 = due today; positive = due in N days
  urgencyScore: number; // higher = more urgent
  navTab: ActiveTab;
  navSubTab?: string;
  navFilter?: string;
  navId?: string;
}

export interface DashboardAlertsSummary {
  allAlerts: DashboardOperationalAlert[];
  fastMovingLowStock: DashboardOperationalAlert[];
  expiringOrExpiredProducts: DashboardOperationalAlert[];
  vendorPaymentsDue: DashboardOperationalAlert[];
  overdueCustomers: DashboardOperationalAlert[];
  upcomingChequesReceived: DashboardOperationalAlert[];
  upcomingChequesIssued: DashboardOperationalAlert[];
  criticalCount: number;
  totalCount: number;
  hiddenCount?: number;
}

export interface OperationalAlertThresholdOptions {
  lowStockFallbackThreshold?: number;
  expiryLookaheadDays?: number;
  vendorDueLookaheadDays?: number;
  chequeMaturityLookaheadDays?: number;
  customerLongDueDays?: number;
}

function parseDateMidnight(rawDate?: string): Date | null {
  if (!rawDate) return null;
  const clean = String(rawDate).trim().slice(0, 10);
  const parts = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (parts) {
    const dt = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function diffDaysFromToday(targetDate: Date, todayMidnight: Date): number {
  const targetMidnight = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
  return Math.round((targetMidnight.getTime() - todayMidnight.getTime()) / (24 * 60 * 60 * 1000));
}

export function computeDashboardOperationalAlerts(params: {
  fabrics: FabricItem[];
  sales: SaleTransaction[];
  locations: Location[];
  operationalLocationId: string;
  isGlobalLocation: boolean;
  suppliers: Supplier[];
  supplierPaymentReminders: SupplierPaymentReminder[];
  customers: Customer[];
  customerCreditAccounts: CustomerCreditAccount[];
  cheques: ChequeRecord[];
  currencySymbol: string;
  referenceDate?: Date;
  resolvedIds?: string[];
  clearedIds?: string[];
  options?: OperationalAlertThresholdOptions;
}): DashboardAlertsSummary {
  const {
    fabrics,
    sales,
    locations,
    operationalLocationId,
    isGlobalLocation,
    suppliers,
    supplierPaymentReminders,
    customers,
    customerCreditAccounts,
    cheques,
    currencySymbol,
    referenceDate = new Date(),
    resolvedIds = [],
    clearedIds = [],
    options,
  } = params;

  const fallbackLowStock = Math.max(1, Number(options?.lowStockFallbackThreshold ?? 25) || 25);
  const expiryLookahead = Math.max(1, Number(options?.expiryLookaheadDays ?? 30) || 30);
  const vendorDueLookahead = Math.max(1, Number(options?.vendorDueLookaheadDays ?? 10) || 10);
  const chequeLookahead = Math.max(1, Number(options?.chequeMaturityLookaheadDays ?? 14) || 14);
  const customerLongDueThreshold = Math.max(1, Number(options?.customerLongDueDays ?? 25) || 25);

  const hiddenAlertIds = new Set([...(resolvedIds || []), ...(clearedIds || [])]);

  const todayMidnight = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  // ---------------------------------------------------------------
  // 1. Fast-Moving Low Stock Alerts
  // ---------------------------------------------------------------
  const thirtyDaysAgoMs = todayMidnight.getTime() - 30 * 24 * 60 * 60 * 1000;
  const recentVelocityByFabricId: Record<string, { qtySold: number; revenue: number; bills: number }> = {};

  (sales || []).forEach((s) => {
    const dt = parseDateMidnight(s.date);
    if (dt && dt.getTime() < thirtyDaysAgoMs) return;
    if (!isGlobalLocation && s.locationId && s.locationId !== operationalLocationId) return;

    (s.items || []).forEach((item) => {
      if (item.isReturn || !item.fabric?.id) return;
      const fid = item.fabric.id;
      const qty = Math.abs(Number(item.quantity || 0));
      if (!recentVelocityByFabricId[fid]) {
        recentVelocityByFabricId[fid] = { qtySold: 0, revenue: 0, bills: 0 };
      }
      recentVelocityByFabricId[fid].qtySold += qty;
      recentVelocityByFabricId[fid].revenue += qty * Number(item.unitPrice || item.fabric.retailPrice || 0);
      recentVelocityByFabricId[fid].bills += 1;
    });
  });

  const fastMovingLowStock: DashboardOperationalAlert[] = [];
  (fabrics || []).forEach((fab) => {
    const vel = recentVelocityByFabricId[fab.id];
    const currentStock = isGlobalLocation
      ? getFabricTotalStock(fab, locations)
      : getFabricBranchStock(fab, operationalLocationId);
    const threshold = Math.max(fab.minStockAlert || fallbackLowStock, 10);
    const isLowOrOut = currentStock <= threshold;

    if (!isLowOrOut) return;
    // Prioritize fast-moving items first; also surface critically low items if threshold hit
    const hasRecentVelocity = Boolean(vel && vel.qtySold > 0);
    if (!hasRecentVelocity && currentStock > Math.min(threshold, 8)) return;

    const unitLabel = fab.unit === 'pieces' ? 'pcs' : 'm';
    const avgDailyRate = vel ? vel.qtySold / 30 : 0;
    const daysLeft = avgDailyRate > 0 ? Math.max(0, Math.round(currentStock / avgDailyRate)) : undefined;
    const severity: DashboardAlertSeverity =
      currentStock <= 0 || (daysLeft !== undefined && daysLeft <= 3) || (hasRecentVelocity && currentStock <= threshold * 0.4)
        ? 'critical'
        : 'warning';

    fastMovingLowStock.push({
      id: `alert_fmls_${fab.id}`,
      category: 'fast_moving_low_stock',
      severity,
      title: `${fab.name} (${fab.code || fab.barcode})`,
      subtitle: hasRecentVelocity
        ? `Sold ${vel.qtySold.toFixed(1)} ${unitLabel} in 30d (${vel.bills} bill${vel.bills === 1 ? '' : 's'})${daysLeft !== undefined ? ` • ~${daysLeft}d cover` : ''}`
        : `Stock critically low below threshold (${threshold} ${unitLabel})`,
      metricPrimary:
        currentStock <= 0
          ? `OUT OF STOCK`
          : `${currentStock.toFixed(fab.unit === 'pieces' ? 0 : 1)} ${unitLabel} left`,
      metricSecondary: hasRecentVelocity ? `${vel.qtySold.toFixed(1)} ${unitLabel} sold/30d` : `Reorder <= ${threshold}`,
      daysDelta: daysLeft,
      urgencyScore: (severity === 'critical' ? 1000 : 400) + (vel?.qtySold || 0) * 5 - currentStock,
      navTab: 'inventory',
      navSubTab: 'matrix',
      navFilter: fab.code || fab.name,
      navId: fab.id,
    });
  });

  fastMovingLowStock.sort((a, b) => b.urgencyScore - a.urgencyScore);

  // ---------------------------------------------------------------
  // 1b. Product Expiry & Shelf-Life Alerts (e.g. diapers / packaged retail)
  // ---------------------------------------------------------------
  const expiringOrExpiredProducts: DashboardOperationalAlert[] = [];
  (fabrics || []).forEach((fab) => {
    if (!fab?.expiryDate) return;
    const currentStock = isGlobalLocation
      ? getFabricTotalStock(fab, locations)
      : getFabricBranchStock(fab, operationalLocationId);
    if (currentStock <= 0) return;

    const expiryInfo = getProductExpiryStatus(fab.expiryDate, expiryLookahead, todayMidnight);
    if (expiryInfo.status !== 'expired' && expiryInfo.status !== 'expiring_soon') return;
    if (expiryInfo.daysRemaining === null || !expiryInfo.normalizedExpiry) return;

    const daysDelta = expiryInfo.daysRemaining;
    const unitLabel = fab.unit === 'pieces' ? 'pcs' : 'm';
    const severity: DashboardAlertSeverity =
      daysDelta <= 0 ? 'critical' : daysDelta <= 7 ? 'warning' : 'upcoming';

    const timingLabel =
      daysDelta < 0
        ? `Expired ${Math.abs(daysDelta)}d ago (${expiryInfo.normalizedExpiry})`
        : daysDelta === 0
        ? `Expires TODAY (${expiryInfo.normalizedExpiry})`
        : `Expires in ${daysDelta}d (${expiryInfo.normalizedExpiry})`;

    const mfdNote = fab.mfdDate ? ` • MFD: ${fab.mfdDate}` : '';
    const batchNote = fab.batchNumber ? ` • Batch: ${fab.batchNumber}` : '';

    expiringOrExpiredProducts.push({
      id: `alert_exp_${fab.id}`,
      category: 'product_expiry',
      severity,
      title: `${fab.name} (${fab.code || fab.barcode})`,
      subtitle: `${timingLabel} • Stock: ${currentStock.toFixed(fab.unit === 'pieces' ? 0 : 1)} ${unitLabel}${mfdNote}${batchNote}`,
      metricPrimary:
        daysDelta < 0
          ? `EXPIRED (${Math.abs(daysDelta)}d)`
          : daysDelta === 0
          ? 'EXP TODAY'
          : `${daysDelta}d left`,
      metricSecondary: `EXP ${expiryInfo.normalizedExpiry}`,
      daysDelta,
      urgencyScore:
        daysDelta <= 0
          ? 1350 + Math.abs(daysDelta) * 15 + currentStock * 0.1
          : 820 - daysDelta * 12 + currentStock * 0.05,
      navTab: 'inventory',
      navSubTab: 'matrix',
      navFilter: fab.code || fab.name,
      navId: fab.id,
    });
  });

  expiringOrExpiredProducts.sort((a, b) => b.urgencyScore - a.urgencyScore);

  // ---------------------------------------------------------------
  // 2. Vendor / Supplier Payments Nearby, Overdue & Recurring
  // ---------------------------------------------------------------
  const vendorPaymentsDue: DashboardOperationalAlert[] = [];

  (supplierPaymentReminders || []).forEach((rem) => {
    if (rem.status !== 'active') return;
    const rawDue = rem.nextDueDate || rem.specificDate || rem.dueDate;
    const dueDt = parseDateMidnight(rawDue);
    const daysDelta = dueDt ? diffDaysFromToday(dueDt, todayMidnight) : 0;
    const isRecurring =
      rem.reminderType === 'recurring' || rem.reminderType === 'recurrent';

    // Include overdue, due within lookahead days, or active recurring reminders
    const maxLookahead = isRecurring ? Math.max(vendorDueLookahead + 4, 14) : vendorDueLookahead;
    if (dueDt && daysDelta > maxLookahead) return;

    const severity: DashboardAlertSeverity =
      daysDelta < 0 ? 'critical' : daysDelta <= 2 ? 'warning' : 'upcoming';

    const statusText =
      daysDelta < 0
        ? `Overdue by ${Math.abs(daysDelta)}d`
        : daysDelta === 0
        ? 'Due TODAY'
        : `Due in ${daysDelta}d (${rawDue})`;

    vendorPaymentsDue.push({
      id: `alert_sup_rem_${rem.id}`,
      category: 'vendor_payment_due',
      severity,
      title: `${rem.supplierName}${isRecurring ? ' • Recurring' : ''}`,
      subtitle: `${statusText}${rem.invoiceOrPoRef ? ` • Ref ${rem.invoiceOrPoRef}` : ''}${rem.notes ? ` • ${rem.notes}` : ''}`,
      metricPrimary: `${currencySymbol}${Number(rem.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      metricSecondary: isRecurring
        ? (rem.recurringFrequency || rem.recurrencePattern || 'Recurring').toUpperCase()
        : 'DUE REMINDER',
      daysDelta,
      urgencyScore: (daysDelta < 0 ? 1200 + Math.abs(daysDelta) * 20 : 650 - daysDelta * 30) + Number(rem.amount || 0) * 0.001,
      navTab: 'vendors',
      navSubTab: 'reminders',
      navFilter: rem.supplierName,
      navId: rem.supplierId,
    });
  });

  // Also check suppliers/vendors with outstanding payable balance without an active reminder already emitted
  const reminderSupplierIds = new Set(
    (supplierPaymentReminders || [])
      .filter((r) => r.status === 'active')
      .map((r) => r.supplierId)
  );

  (suppliers || []).forEach((sup) => {
    const payable = Number(sup.outstandingPayable || 0);
    if (payable <= 0) return;
    if (reminderSupplierIds.has(sup.id)) return;

    const isCustomerVendor = sup.category === 'Customer';
    const termsDays = Number(sup.paymentTermsDays || 30);

    vendorPaymentsDue.push({
      id: `alert_sup_bal_${sup.id}`,
      category: 'vendor_payment_due',
      severity: payable >= 50000 ? 'warning' : 'upcoming',
      title: `${sup.name} (${sup.category || 'Vendor'})`,
      subtitle: `${isCustomerVendor ? 'Vendor ledger balance open' : `Payable outstanding • Terms: Net ${termsDays}d`}`,
      metricPrimary: `${currencySymbol}${payable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      metricSecondary: `PAYABLE DUE`,
      urgencyScore: 300 + Math.min(400, payable * 0.01),
      navTab: 'vendors',
      navSubTab: 'suppliers',
      navFilter: sup.name,
      navId: sup.id,
    });
  });

  vendorPaymentsDue.sort((a, b) => b.urgencyScore - a.urgencyScore);

  // ---------------------------------------------------------------
  // 3. Long-Due & Overdue Customers (Credit Ledger / Receivables)
  // ---------------------------------------------------------------
  const overdueCustomers: DashboardOperationalAlert[] = [];
  const processedCustIds = new Set<string>();

  const evaluateCustomerOverdue = (
    customerId: string,
    customerName: string,
    customerPhone: string,
    outstanding: number,
    creditLimit: number,
    creditPeriodDays: number
  ) => {
    if (outstanding <= 0 || processedCustIds.has(customerId)) return;
    processedCustIds.add(customerId);

    const custCreditSales = (sales || []).filter(
      (s) =>
        (s.customerId === customerId ||
          (customerName && s.customerName?.toLowerCase() === customerName.toLowerCase())) &&
        (s.paymentStatus === 'credit' || s.paymentStatus === 'partial' || (s.payments?.creditHandExchange || 0) > 0)
    );

    let maxOverdueDays = 0;
    let oldestAgeDays = 0;
    let nearestDueDateStr = '';

    custCreditSales.forEach((s) => {
      const dueDt = parseDateMidnight(s.creditDueDate);
      if (dueDt) {
        const delta = diffDaysFromToday(dueDt, todayMidnight);
        if (delta < 0 && Math.abs(delta) > maxOverdueDays) {
          maxOverdueDays = Math.abs(delta);
          nearestDueDateStr = s.creditDueDate || '';
        }
      }
      const saleDt = parseDateMidnight(s.date);
      if (saleDt) {
        const age = Math.max(0, -diffDaysFromToday(saleDt, todayMidnight));
        if (age > oldestAgeDays) oldestAgeDays = age;
      }
    });

    const effectiveLongDueDays =
      maxOverdueDays > 0
        ? maxOverdueDays
        : oldestAgeDays > creditPeriodDays
        ? oldestAgeDays - creditPeriodDays
        : 0;

    const utilizationPct = creditLimit > 0 ? Math.round((outstanding / creditLimit) * 100) : 0;
    const isLongDueOrOverdue = effectiveLongDueDays > 0 || utilizationPct >= 80 || oldestAgeDays >= customerLongDueThreshold;

    if (!isLongDueOrOverdue) return;

    const severity: DashboardAlertSeverity =
      effectiveLongDueDays >= 15 || utilizationPct >= 95
        ? 'critical'
        : effectiveLongDueDays > 0 || utilizationPct >= 80
        ? 'warning'
        : 'upcoming';

    overdueCustomers.push({
      id: `alert_cust_od_${customerId}`,
      category: 'customer_overdue',
      severity,
      title: `${customerName}${customerPhone ? ` (${customerPhone})` : ''}`,
      subtitle:
        effectiveLongDueDays > 0
          ? `Overdue by ${effectiveLongDueDays} day${effectiveLongDueDays === 1 ? '' : 's'}${nearestDueDateStr ? ` (Due ${nearestDueDateStr})` : ''} • Limit ${utilizationPct}% used`
          : `Long-standing receivable (${oldestAgeDays}d open) • Limit ${utilizationPct}% used`,
      metricPrimary: `${currencySymbol}${outstanding.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      metricSecondary: effectiveLongDueDays > 0 ? `${effectiveLongDueDays}D OVERDUE` : `${oldestAgeDays}D OPEN`,
      daysDelta: -effectiveLongDueDays,
      urgencyScore: (severity === 'critical' ? 1100 : 550) + effectiveLongDueDays * 15 + outstanding * 0.005,
      navTab: 'credit_ledger',
      navSubTab: effectiveLongDueDays > 0 ? 'overdue' : 'accounts',
      navFilter: customerName,
      navId: customerId,
    });
  };

  (customerCreditAccounts || []).forEach((acc) => {
    evaluateCustomerOverdue(
      acc.customerId,
      acc.customerName,
      acc.customerPhone || '',
      Number(acc.outstandingBalance || 0),
      Number(acc.creditLimit || 15000),
      Number(acc.creditPeriodDays || 30)
    );
  });

  (customers || []).forEach((cust) => {
    evaluateCustomerOverdue(
      cust.id,
      cust.name,
      cust.phone || '',
      Number(cust.outstandingBalance || 0),
      Number(cust.creditLimit || 15000),
      30
    );
  });

  overdueCustomers.sort((a, b) => b.urgencyScore - a.urgencyScore);

  // ---------------------------------------------------------------
  // 4. Upcoming & Overdue Cheques (We Have vs We Gave)
  // ---------------------------------------------------------------
  const upcomingChequesReceived: DashboardOperationalAlert[] = [];
  const upcomingChequesIssued: DashboardOperationalAlert[] = [];

  (cheques || []).forEach((chq) => {
    if (chq.status !== 'pending' && chq.status !== 'deposited') return;
    if (!isGlobalLocation && chq.locationId && chq.locationId !== operationalLocationId) return;

    const dueDt = parseDateMidnight(chq.dueDate);
    const daysDelta = dueDt ? diffDaysFromToday(dueDt, todayMidnight) : 0;

    // Show overdue cheques + upcoming cheques maturing within lookahead days
    if (dueDt && daysDelta > chequeLookahead) return;

    const severity: DashboardAlertSeverity =
      daysDelta < 0 ? 'critical' : daysDelta <= 2 ? 'warning' : 'upcoming';

    const timingLabel =
      daysDelta < 0
        ? `Overdue maturity by ${Math.abs(daysDelta)}d (${chq.dueDate})`
        : daysDelta === 0
        ? `Matures TODAY (${chq.dueDate})`
        : `Matures in ${daysDelta}d (${chq.dueDate})`;

    const isReceived = chq.type === 'received';
    const isEndorsed = Boolean(chq.isThirdPartyEndorsed && chq.endorsedToSupplierName);
    const alertItem: DashboardOperationalAlert = {
      id: `alert_chq_${chq.id}`,
      category: isReceived ? 'cheque_received' : 'cheque_issued',
      severity,
      title: `Chq #${chq.chequeNumber} • ${chq.partyName}${isEndorsed ? ` ➔ ${chq.endorsedToSupplierName}` : ''}`,
      subtitle: `${chq.bankName} • ${timingLabel} • ${isEndorsed ? '3RD-PARTY ENDORSED' : chq.status.toUpperCase()}`,
      metricPrimary: `${currencySymbol}${Number(chq.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      metricSecondary: isEndorsed ? '3RD-PARTY (OUT)' : isReceived ? 'WE HAVE (IN)' : 'WE GAVE (OUT)',
      daysDelta,
      urgencyScore: (daysDelta < 0 ? 1150 + Math.abs(daysDelta) * 20 : 600 - daysDelta * 25) + Number(chq.amount || 0) * 0.001,
      navTab: 'accounting',
      navSubTab: 'cheques',
      navFilter: chq.chequeNumber,
      navId: chq.id,
    };

    if (isReceived) {
      upcomingChequesReceived.push(alertItem);
    } else {
      upcomingChequesIssued.push(alertItem);
    }
  });

  upcomingChequesReceived.sort((a, b) => b.urgencyScore - a.urgencyScore);
  upcomingChequesIssued.sort((a, b) => b.urgencyScore - a.urgencyScore);

  const isVisible = (a: DashboardOperationalAlert) => !hiddenAlertIds.has(a.id);

  const rawAllAlerts = [
    ...fastMovingLowStock,
    ...expiringOrExpiredProducts,
    ...vendorPaymentsDue,
    ...overdueCustomers,
    ...upcomingChequesReceived,
    ...upcomingChequesIssued,
  ];
  const hiddenCount = rawAllAlerts.filter((a) => hiddenAlertIds.has(a.id)).length;

  const visibleLowStock = fastMovingLowStock.filter(isVisible);
  const visibleExpiringProducts = expiringOrExpiredProducts.filter(isVisible);
  const visibleVendorDues = vendorPaymentsDue.filter(isVisible);
  const visibleOverdueCustomers = overdueCustomers.filter(isVisible);
  const visibleChequesReceived = upcomingChequesReceived.filter(isVisible);
  const visibleChequesIssued = upcomingChequesIssued.filter(isVisible);
  const allAlerts = rawAllAlerts.filter(isVisible).sort((a, b) => b.urgencyScore - a.urgencyScore);

  return {
    allAlerts,
    fastMovingLowStock: visibleLowStock,
    expiringOrExpiredProducts: visibleExpiringProducts,
    vendorPaymentsDue: visibleVendorDues,
    overdueCustomers: visibleOverdueCustomers,
    upcomingChequesReceived: visibleChequesReceived,
    upcomingChequesIssued: visibleChequesIssued,
    criticalCount: allAlerts.filter((a) => a.severity === 'critical').length,
    totalCount: allAlerts.length,
    hiddenCount,
  };
}

export interface DashboardSecurityAlert {
  id: string;
  actionType:
    | 'false_return_attempt'
    | 'fraud_scan_detected'
    | 'manual_stock_adjusted'
    | 'below_cost_sale'
    | 'below_cost_pricing';
  severity: 'warning' | 'critical';
  title: string;
  summary: string;
  details?: string;
  operatorName: string;
  locationId: string;
  timestamp: string;
  referenceId?: string;
  metadata?: Record<string, any>;
  navTab: ActiveTab;
  navFilter?: string;
  navId?: string;
}

/**
 * Extracts active security & fraud alerts (blocked false/duplicate return attempts,
 * inventory fraud scan detections, manual stock quantity adjustments, below-cost POS sales,
 * and below-cost inventory price edits) from activityLogs.
 */
export function computeSecurityAnomalyAlerts(params: {
  activityLogs: Array<{
    id: string;
    timestamp: string;
    operatorName: string;
    locationId: string;
    actionType: string;
    summary: string;
    details?: string;
    referenceId?: string;
    severity?: 'info' | 'warning' | 'critical';
    alertCategory?: string;
    metadata?: Record<string, any>;
  }>;
  acknowledgedIds?: string[];
  operationalLocationId?: string;
  isGlobalLocation?: boolean;
}): DashboardSecurityAlert[] {
  const { activityLogs = [], acknowledgedIds = [], operationalLocationId, isGlobalLocation = true } = params;
  const ackSet = new Set(acknowledgedIds || []);
  const results: DashboardSecurityAlert[] = [];

  for (const log of activityLogs) {
    if (!log || ackSet.has(log.id)) continue;
    const isSecurityType =
      log.actionType === 'false_return_attempt' ||
      log.actionType === 'fraud_scan_detected' ||
      log.actionType === 'manual_stock_adjusted' ||
      log.actionType === 'below_cost_sale' ||
      log.actionType === 'below_cost_pricing';
    if (!isSecurityType) continue;
    if (
      !isGlobalLocation &&
      operationalLocationId &&
      operationalLocationId !== 'all' &&
      log.locationId &&
      log.locationId !== 'all' &&
      log.locationId !== operationalLocationId
    ) {
      continue;
    }

    const actionType = log.actionType as DashboardSecurityAlert['actionType'];
    const severity: 'warning' | 'critical' =
      log.severity === 'warning' ? 'warning' : 'critical';

    const title =
      actionType === 'false_return_attempt'
        ? 'Blocked False / Excess Return Attempt'
        : actionType === 'fraud_scan_detected'
        ? 'Inventory Fraud Scan: False Return Detected'
        : actionType === 'manual_stock_adjusted'
        ? 'Manual Stock Quantity Adjusted'
        : actionType === 'below_cost_sale'
        ? 'Below-Cost POS Sale Executed'
        : 'Product Priced Below Cost';

    const fabricId = log.metadata?.fabricId ? String(log.metadata.fabricId) : undefined;
    const refFilter =
      log.metadata?.barcode ||
      log.metadata?.fabricCode ||
      log.metadata?.invoiceNumber ||
      log.referenceId ||
      '';

    results.push({
      id: log.id,
      actionType,
      severity,
      title,
      summary: log.summary,
      details: log.details,
      operatorName: log.operatorName || 'Staff',
      locationId: log.locationId || '',
      timestamp: log.timestamp,
      referenceId: log.referenceId,
      metadata: log.metadata,
      navTab: actionType === 'below_cost_pricing' || fabricId ? 'inventory' : 'pos',
      navFilter: refFilter,
      navId: fabricId,
    });
  }

  return results.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

// =========================================================================
// Persistent System Alerts Database Builders, Diffing & Analysis Engine
// =========================================================================

export const SECURITY_ANOMALY_ACTION_TYPES = new Set([
  'false_return_attempt',
  'fraud_scan_detected',
  'manual_stock_adjusted',
  'below_cost_sale',
  'below_cost_pricing',
]);

export function sanitizeAlertDocId(rawId: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 120);
  return cleaned || `alert_${Date.now()}`;
}

export function getSecuritySystemAlertId(logId: string): string {
  return sanitizeAlertDocId(logId.startsWith('sec_') ? logId : `sec_${logId}`);
}

export function getFloatSystemAlertId(floatAlertId: string): string {
  return sanitizeAlertDocId(floatAlertId.startsWith('float_') ? floatAlertId : `float_${floatAlertId}`);
}

export function getOperationalSystemAlertId(opAlertId: string): string {
  return sanitizeAlertDocId(opAlertId);
}

export function getSecurityAlertTitle(actionType: string): string {
  switch (actionType) {
    case 'false_return_attempt':
      return 'Blocked False / Excess Return Attempt';
    case 'fraud_scan_detected':
      return 'Inventory Fraud Scan: False Return Detected';
    case 'manual_stock_adjusted':
      return 'Manual Stock Quantity Adjusted';
    case 'below_cost_sale':
      return 'Below-Cost POS Sale Executed';
    case 'below_cost_pricing':
      return 'Product Priced Below Cost';
    default:
      return 'System Security Alert';
  }
}

export function getAlertCategoryLabel(category: string): string {
  switch (category) {
    case 'false_return_attempt':
      return 'False Return Attempt';
    case 'fraud_scan_detected':
      return 'Fraud Scan Alert';
    case 'manual_stock_adjusted':
      return 'Manual Stock Edit';
    case 'below_cost_sale':
      return 'Below-Cost POS Sale';
    case 'below_cost_pricing':
      return 'Below-Cost Pricing';
    case 'float_discrepancy':
      return 'Cash Drawer Float Variance';
    case 'fast_moving_low_stock':
      return 'Fast-Moving Low Stock';
    case 'product_expiry':
      return 'Product Expiry / Shelf Life';
    case 'vendor_payment_due':
      return 'Vendor Payment Due';
    case 'customer_overdue':
      return 'Customer Credit Overdue';
    case 'cheque_received':
      return 'Cheque Receivable Maturity';
    case 'cheque_issued':
      return 'Cheque Issued Maturity';
    default:
      return category.replace(/_/g, ' ');
  }
}

export function buildSystemAlertFromSecurityLog(
  log: {
    id: string;
    timestamp: string;
    operatorId?: string;
    operatorName?: string;
    locationId?: string;
    actionType: string;
    summary: string;
    details?: string;
    referenceId?: string;
    severity?: 'info' | 'warning' | 'critical';
    metadata?: Record<string, any>;
  },
  existing?: SystemAlertRecord,
  locationName?: string
): SystemAlertRecord {
  const id = getSecuritySystemAlertId(log.id);
  const ts = log.timestamp || new Date().toISOString();
  const severity: SystemAlertSeverity =
    log.severity === 'warning' ? 'warning' : log.severity === 'info' ? 'info' : 'critical';
  const fabricId = log.metadata?.fabricId ? String(log.metadata.fabricId) : undefined;
  const refFilter = String(
    log.metadata?.barcode ||
      log.metadata?.fabricCode ||
      log.metadata?.invoiceNumber ||
      log.referenceId ||
      ''
  ).slice(0, 180);

  return {
    id,
    sourceType: 'security',
    category: log.actionType,
    severity,
    status: existing?.status || 'active',
    title: getSecurityAlertTitle(log.actionType).slice(0, 140),
    summary: String(log.summary || 'Security alert triggered').slice(0, 250),
    details: log.details ? String(log.details).slice(0, 1200) : undefined,
    locationId: String(log.locationId || 'all'),
    locationName: locationName || existing?.locationName,
    operatorId: log.operatorId || existing?.operatorId,
    operatorName: String(log.operatorName || existing?.operatorName || 'Staff'),
    referenceId: log.referenceId ? String(log.referenceId).slice(0, 120) : undefined,
    sourceRecordId: log.id,
    metricPrimary: log.metadata?.direction
      ? String(log.metadata.direction).toUpperCase()
      : severity.toUpperCase(),
    metricSecondary: refFilter || undefined,
    navTab: log.actionType === 'below_cost_pricing' || fabricId ? 'inventory' : 'pos',
    navFilter: refFilter || undefined,
    navId: fabricId,
    signature: `${log.actionType}|${severity}|${log.referenceId || ''}`,
    createdAt: existing?.createdAt || ts,
    updatedAt: existing?.updatedAt || ts,
    timestamp: ts,
    ...(existing?.resolvedAt ? { resolvedAt: existing.resolvedAt } : {}),
    ...(existing?.resolvedBy ? { resolvedBy: existing.resolvedBy } : {}),
    ...(existing?.resolutionNotes ? { resolutionNotes: existing.resolutionNotes } : {}),
    ...(existing?.clearedAt ? { clearedAt: existing.clearedAt } : {}),
    ...(existing?.clearedBy ? { clearedBy: existing.clearedBy } : {}),
    ...(log.metadata ? { metadata: log.metadata } : {}),
  };
}

export function buildSystemAlertFromFloatAlert(
  floatAlert: FloatDiscrepancyAlert,
  existing?: SystemAlertRecord
): SystemAlertRecord {
  const id = getFloatSystemAlertId(floatAlert.id);
  const ts = floatAlert.timestamp || new Date().toISOString();
  const status: SystemAlertStatus =
    floatAlert.dismissed
      ? 'cleared'
      : floatAlert.resolved
      ? 'resolved'
      : existing?.status || 'active';

  const summaryText = `${floatAlert.operatorName} opened ${floatAlert.counterName || 'Terminal'} with new float ${Number(
    floatAlert.enteredOpeningFloat || 0
  ).toFixed(2)} instead of previous closing float ${Number(floatAlert.previousShiftClosingFloat || 0).toFixed(2)} (Diff: ${Number(
    floatAlert.discrepancyAmount || 0
  ).toFixed(2)}).`;

  return {
    id,
    sourceType: 'float_discrepancy',
    category: 'float_discrepancy',
    severity: 'critical',
    status,
    title: `Float Variance on ${floatAlert.counterName || 'Counter'}`.slice(0, 140),
    summary: summaryText.slice(0, 250),
    details: `Shift #${floatAlert.shiftNumber} at ${floatAlert.locationName || floatAlert.locationId}. Prev close: ${floatAlert.previousShiftClosingFloat}, Entered: ${floatAlert.enteredOpeningFloat}.`.slice(
      0,
      1200
    ),
    locationId: String(floatAlert.locationId || 'all'),
    locationName: floatAlert.locationName,
    operatorId: floatAlert.operatorId,
    operatorName: floatAlert.operatorName,
    referenceId: floatAlert.shiftNumber || floatAlert.shiftId,
    sourceRecordId: floatAlert.id,
    metricPrimary: `Diff ${Number(floatAlert.discrepancyAmount || 0).toFixed(2)}`,
    metricSecondary: floatAlert.counterName || 'Counter',
    urgencyScore: 1300 + Math.abs(Number(floatAlert.discrepancyAmount || 0)),
    navTab: 'day_closing',
    navFilter: floatAlert.shiftNumber,
    navId: floatAlert.shiftId,
    signature: `${status}|${floatAlert.discrepancyAmount}`,
    createdAt: existing?.createdAt || ts,
    updatedAt: floatAlert.resolvedAt || floatAlert.dismissedAt || existing?.updatedAt || ts,
    timestamp: ts,
    ...(floatAlert.resolvedAt || existing?.resolvedAt
      ? { resolvedAt: floatAlert.resolvedAt || existing?.resolvedAt }
      : {}),
    ...(floatAlert.resolvedBy || existing?.resolvedBy
      ? { resolvedBy: floatAlert.resolvedBy || existing?.resolvedBy }
      : {}),
    ...(floatAlert.resolutionNotes || existing?.resolutionNotes
      ? { resolutionNotes: floatAlert.resolutionNotes || existing?.resolutionNotes }
      : {}),
    ...(floatAlert.dismissedAt || existing?.clearedAt
      ? { clearedAt: floatAlert.dismissedAt || existing?.clearedAt }
      : {}),
    ...(floatAlert.dismissedBy || existing?.clearedBy
      ? { clearedBy: floatAlert.dismissedBy || existing?.clearedBy }
      : {}),
    metadata: {
      shiftId: floatAlert.shiftId,
      shiftNumber: floatAlert.shiftNumber,
      counterName: floatAlert.counterName,
      previousShiftClosingFloat: floatAlert.previousShiftClosingFloat,
      enteredOpeningFloat: floatAlert.enteredOpeningFloat,
      discrepancyAmount: floatAlert.discrepancyAmount,
    },
  };
}

export function buildSystemAlertFromOperationalAlert(
  opAlert: DashboardOperationalAlert,
  locationId: string,
  locationName?: string,
  existing?: SystemAlertRecord,
  nowIso: string = new Date().toISOString()
): SystemAlertRecord {
  const id = getOperationalSystemAlertId(opAlert.id);
  const signature = `${opAlert.severity}|${opAlert.metricPrimary}|${opAlert.metricSecondary || ''}|${opAlert.daysDelta ?? ''}`;
  const status: SystemAlertStatus = existing?.status || 'active';

  return {
    id,
    sourceType: 'operational',
    category: opAlert.category,
    severity: opAlert.severity,
    status,
    title: String(opAlert.title || '').slice(0, 140),
    summary: String(opAlert.subtitle || opAlert.title || '').slice(0, 250),
    details: `${getAlertCategoryLabel(opAlert.category)}: ${opAlert.title} — ${opAlert.subtitle} (${opAlert.metricPrimary})`.slice(
      0,
      1200
    ),
    locationId: String(locationId || 'all'),
    locationName: locationName || existing?.locationName || (locationId === 'all' ? 'All Branches' : undefined),
    referenceId: opAlert.navId || opAlert.navFilter || opAlert.id,
    sourceRecordId: opAlert.id,
    metricPrimary: opAlert.metricPrimary,
    metricSecondary: opAlert.metricSecondary,
    daysDelta: opAlert.daysDelta,
    urgencyScore: opAlert.urgencyScore,
    navTab: opAlert.navTab,
    navSubTab: opAlert.navSubTab,
    navFilter: opAlert.navFilter,
    navId: opAlert.navId,
    signature,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: existing && existing.signature === signature ? existing.updatedAt : nowIso,
    timestamp: existing?.timestamp || nowIso,
    ...(existing?.resolvedAt ? { resolvedAt: existing.resolvedAt } : {}),
    ...(existing?.resolvedBy ? { resolvedBy: existing.resolvedBy } : {}),
    ...(existing?.resolutionNotes ? { resolutionNotes: existing.resolutionNotes } : {}),
    ...(existing?.clearedAt ? { clearedAt: existing.clearedAt } : {}),
    ...(existing?.clearedBy ? { clearedBy: existing.clearedBy } : {}),
  };
}

/**
 * Computes only newly discovered or changed operational alerts to persist to the database,
 * preserving resolved/cleared statuses and preventing redundant write loops.
 */
export function computeOperationalAlertSyncDiff(params: {
  operationalAlerts: DashboardOperationalAlert[];
  existingSystemAlerts: SystemAlertRecord[];
  locationId: string;
  locationName?: string;
  nowIso?: string;
}): SystemAlertRecord[] {
  const { operationalAlerts, existingSystemAlerts, locationId, locationName, nowIso = new Date().toISOString() } = params;
  const existingMap = new Map<string, SystemAlertRecord>();
  existingSystemAlerts.forEach((a) => {
    if (a && a.id) existingMap.set(a.id, a);
  });

  const toUpsert: SystemAlertRecord[] = [];
  for (const opAlert of operationalAlerts) {
    const id = getOperationalSystemAlertId(opAlert.id);
    const existing = existingMap.get(id);
    const candidate = buildSystemAlertFromOperationalAlert(opAlert, locationId, locationName, existing, nowIso);
    if (!existing) {
      toUpsert.push(candidate);
      continue;
    }
    // Preserve resolved / cleared alerts without overwriting their status on background refresh,
    // while enriching minimal stub records (missing metrics/summary) using Firestore update-safe fields.
    if (existing.status === 'resolved' || existing.status === 'cleared') {
      const isStubRecord =
        !existing.metricPrimary ||
        (typeof existing.summary === 'string' && existing.summary.startsWith('Operational alert '));
      if (isStubRecord) {
        toUpsert.push({
          ...existing,
          severity: candidate.severity,
          title: candidate.title,
          summary: candidate.summary,
          details: candidate.details,
          metricPrimary: candidate.metricPrimary,
          metricSecondary: candidate.metricSecondary,
          daysDelta: candidate.daysDelta,
          urgencyScore: candidate.urgencyScore,
          signature: candidate.signature,
          status: existing.status,
          updatedAt: existing.updatedAt || nowIso,
        });
      }
      continue;
    }
    if (existing.signature !== candidate.signature) {
      toUpsert.push(candidate);
    }
  }
  return toUpsert;
}

/**
 * Extracts resolved/cleared alert source IDs directly from persisted systemAlerts DB records
 * so Dashboard alert widgets stay synchronized across devices and manager roles.
 */
export function extractResolvedAndClearedSetsFromSystemAlerts(systemAlerts: SystemAlertRecord[]): {
  acknowledgedSecurityIds: string[];
  resolvedSecurityIds: string[];
  clearedSecurityIds: string[];
  resolvedOperationalIds: string[];
  clearedOperationalIds: string[];
  resolvedFloatIds: string[];
  clearedFloatIds: string[];
} {
  const acknowledgedSecurityIds: string[] = [];
  const resolvedSecurityIds: string[] = [];
  const clearedSecurityIds: string[] = [];
  const resolvedOperationalIds: string[] = [];
  const clearedOperationalIds: string[] = [];
  const resolvedFloatIds: string[] = [];
  const clearedFloatIds: string[] = [];

  (systemAlerts || []).forEach((a) => {
    if (!a || a.status === 'active') return;
    const rawId = a.sourceRecordId || (a.id.startsWith('sec_') ? a.id.slice(4) : a.id);
    if (a.sourceType === 'security') {
      acknowledgedSecurityIds.push(rawId);
      if (a.status === 'resolved') {
        resolvedSecurityIds.push(rawId);
      } else if (a.status === 'cleared') {
        clearedSecurityIds.push(rawId);
      }
    } else if (a.sourceType === 'float_discrepancy') {
      const floatId = a.sourceRecordId || (a.id.startsWith('float_') ? a.id.slice(6) : a.id);
      if (a.status === 'resolved') {
        resolvedFloatIds.push(floatId);
      } else if (a.status === 'cleared') {
        clearedFloatIds.push(floatId);
      }
    } else if (a.sourceType === 'operational') {
      const opId = a.sourceRecordId || a.id;
      if (a.status === 'resolved') {
        resolvedOperationalIds.push(opId);
      } else if (a.status === 'cleared') {
        clearedOperationalIds.push(opId);
      }
    }
  });

  return {
    acknowledgedSecurityIds,
    resolvedSecurityIds,
    clearedSecurityIds,
    resolvedOperationalIds,
    clearedOperationalIds,
    resolvedFloatIds,
    clearedFloatIds,
  };
}

export interface SystemAlertsFilterOptions {
  sourceType?: 'all' | SystemAlertSourceType;
  category?: 'all' | string;
  severity?: 'all' | SystemAlertSeverity;
  status?: 'all' | SystemAlertStatus;
  locationId?: 'all' | string;
  staffId?: 'all' | string;
  staffName?: string;
  startDate?: Date | null;
  endDate?: Date | null;
  timeOfDay?: 'all' | 'morning' | 'afternoon' | 'evening';
  searchQuery?: string;
}

export interface SystemAlertsAuditSummary {
  rows: SystemAlertRecord[];
  totalInDb: number;
  filteredCount: number;
  activeCount: number;
  criticalActiveCount: number;
  warningCount: number;
  upcomingCount: number;
  resolvedCount: number;
  clearedCount: number;
  bySource: Record<SystemAlertSourceType, number>;
  availableCategories: string[];
}

export function filterAndSummarizeSystemAlerts(
  alerts: SystemAlertRecord[],
  filters: SystemAlertsFilterOptions = {}
): SystemAlertsAuditSummary {
  const {
    sourceType = 'all',
    category = 'all',
    severity = 'all',
    status = 'all',
    locationId = 'all',
    staffId = 'all',
    staffName,
    startDate,
    endDate,
    timeOfDay = 'all',
    searchQuery = '',
  } = filters;

  const list = Array.isArray(alerts) ? alerts : [];
  const q = searchQuery.trim().toLowerCase();

  let activeCount = 0;
  let criticalActiveCount = 0;
  let warningCount = 0;
  let upcomingCount = 0;
  let resolvedCount = 0;
  let clearedCount = 0;
  const bySource: Record<SystemAlertSourceType, number> = {
    security: 0,
    float_discrepancy: 0,
    operational: 0,
  };
  const catSet = new Set<string>();

  list.forEach((a) => {
    if (!a) return;
    if (a.category) catSet.add(a.category);
    if (a.sourceType in bySource) {
      bySource[a.sourceType] += 1;
    }
    if (a.status === 'active') {
      activeCount++;
      if (a.severity === 'critical') criticalActiveCount++;
    } else if (a.status === 'resolved') {
      resolvedCount++;
    } else if (a.status === 'cleared') {
      clearedCount++;
    }
    if (a.severity === 'warning') warningCount++;
    if (a.severity === 'upcoming') upcomingCount++;
  });

  const filtered = list.filter((a) => {
    if (!a) return false;
    if (sourceType !== 'all' && a.sourceType !== sourceType) return false;
    if (category !== 'all' && a.category !== category) return false;
    if (severity !== 'all' && a.severity !== severity) return false;
    if (status !== 'all' && a.status !== status) return false;
    if (
      locationId !== 'all' &&
      a.locationId &&
      a.locationId !== 'all' &&
      a.locationId !== locationId
    ) {
      return false;
    }
    if (staffId !== 'all') {
      const matchesStaffId = a.operatorId && a.operatorId === staffId;
      const matchesStaffName =
        staffName && a.operatorName && a.operatorName.toLowerCase() === staffName.toLowerCase();
      if (!matchesStaffId && !matchesStaffName) return false;
    }

    const dt = new Date(a.timestamp || a.updatedAt || a.createdAt || 0);
    if (!Number.isNaN(dt.getTime())) {
      if (startDate && dt < startDate) return false;
      if (endDate && dt > endDate) return false;
      if (timeOfDay !== 'all') {
        const hrs = dt.getHours();
        if (timeOfDay === 'morning' && hrs >= 12) return false;
        if (timeOfDay === 'afternoon' && (hrs < 12 || hrs >= 17)) return false;
        if (timeOfDay === 'evening' && hrs < 17) return false;
      }
    }

    if (q) {
      const hay = `${a.title || ''} ${a.summary || ''} ${a.details || ''} ${a.category || ''} ${
        a.operatorName || ''
      } ${a.locationName || ''} ${a.referenceId || ''} ${a.metricPrimary || ''} ${a.resolvedBy || ''} ${
        a.resolutionNotes || ''
      }`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  const severityWeight: Record<string, number> = {
    critical: 4,
    warning: 3,
    upcoming: 2,
    info: 1,
  };
  const statusWeight: Record<string, number> = {
    active: 3,
    resolved: 2,
    cleared: 1,
  };

  const rows = [...filtered].sort((a, b) => {
    const swDiff = (statusWeight[b.status] || 0) - (statusWeight[a.status] || 0);
    if (swDiff !== 0) return swDiff;
    const sevDiff = (severityWeight[b.severity] || 0) - (severityWeight[a.severity] || 0);
    if (sevDiff !== 0 && a.status === 'active') return sevDiff;
    return new Date(b.timestamp || b.updatedAt || 0).getTime() - new Date(a.timestamp || a.updatedAt || 0).getTime();
  });

  return {
    rows,
    totalInDb: list.length,
    filteredCount: rows.length,
    activeCount,
    criticalActiveCount,
    warningCount,
    upcomingCount,
    resolvedCount,
    clearedCount,
    bySource,
    availableCategories: Array.from(catSet).sort(),
  };
}


