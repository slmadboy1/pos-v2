import {
  ActiveTab,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  FabricItem,
  Location,
  SaleTransaction,
  Supplier,
  SupplierPaymentReminder,
} from '../types';
import { getFabricBranchStock, getFabricTotalStock } from './productInventoryUtils';

export type DashboardAlertCategory =
  | 'fast_moving_low_stock'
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
  vendorPaymentsDue: DashboardOperationalAlert[];
  overdueCustomers: DashboardOperationalAlert[];
  upcomingChequesReceived: DashboardOperationalAlert[];
  upcomingChequesIssued: DashboardOperationalAlert[];
  criticalCount: number;
  totalCount: number;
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
  } = params;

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
    const threshold = Math.max(fab.minStockAlert || 25, 10);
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

    // Include overdue, due within 10 days, or active recurring reminders due within 14 days
    if (dueDt && daysDelta > (isRecurring ? 14 : 10)) return;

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
    const isLongDueOrOverdue = effectiveLongDueDays > 0 || utilizationPct >= 80 || oldestAgeDays >= 25;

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

    // Show overdue cheques + upcoming cheques maturing within 14 days
    if (dueDt && daysDelta > 14) return;

    const severity: DashboardAlertSeverity =
      daysDelta < 0 ? 'critical' : daysDelta <= 2 ? 'warning' : 'upcoming';

    const timingLabel =
      daysDelta < 0
        ? `Overdue maturity by ${Math.abs(daysDelta)}d (${chq.dueDate})`
        : daysDelta === 0
        ? `Matures TODAY (${chq.dueDate})`
        : `Matures in ${daysDelta}d (${chq.dueDate})`;

    const isReceived = chq.type === 'received';
    const alertItem: DashboardOperationalAlert = {
      id: `alert_chq_${chq.id}`,
      category: isReceived ? 'cheque_received' : 'cheque_issued',
      severity,
      title: `Chq #${chq.chequeNumber} • ${chq.partyName}`,
      subtitle: `${chq.bankName} • ${timingLabel} • ${chq.status.toUpperCase()}`,
      metricPrimary: `${currencySymbol}${Number(chq.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      metricSecondary: isReceived ? 'WE HAVE (IN)' : 'WE GAVE (OUT)',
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

  const allAlerts = [
    ...fastMovingLowStock,
    ...vendorPaymentsDue,
    ...overdueCustomers,
    ...upcomingChequesReceived,
    ...upcomingChequesIssued,
  ].sort((a, b) => b.urgencyScore - a.urgencyScore);

  return {
    allAlerts,
    fastMovingLowStock,
    vendorPaymentsDue,
    overdueCustomers,
    upcomingChequesReceived,
    upcomingChequesIssued,
    criticalCount: allAlerts.filter((a) => a.severity === 'critical').length,
    totalCount: allAlerts.length,
  };
}
