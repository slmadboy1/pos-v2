import React, { useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { ActiveTab, UserRole } from '../../types';
import { TAB_PERMISSIONS_MAP } from '../Navbar';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { computePnlMetrics } from '../../utils/profitCalculation';
import { ActivityLogsModal } from '../activity/ActivityLogsModal';
import { WebsiteAnalyticsSection } from './WebsiteAnalyticsSection';
import { IntelTab, ManagementIntelligenceDashboard } from './intelligence/ManagementIntelligenceDashboard';
import { ChequeDashboardWidget } from './ChequeDashboardWidget';
import { resolveDashboardVisibility } from '../../utils/dashboardVisibility';
import {
  Store,
  Layers,
  Barcode,
  Scissors,
  Truck,
  Building2,
  Receipt,
  CreditCard,
  FileSpreadsheet,
  BarChart3,
  TrendingUp,
  Settings,
  ShieldCheck,
  ShieldAlert,
  Clock,
  User,
  Users,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Sparkles,
  Package,
  DollarSign,
  FileText,
  FileCheck,
  ListChecks,
  Printer,
  ChevronRight,
  Globe,
  Sliders,
  Calendar,
  Lock,
  Bell,
  ArrowUpRight,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import {
  computeDashboardOperationalAlerts,
  computeSecurityAnomalyAlerts,
  DashboardAlertCategory,
  DashboardOperationalAlert,
  DashboardSecurityAlert,
} from '../../utils/dashboardAlertsUtils';
import { SETTINGS_TAB_CATALOG } from '../../data/moduleFeatures';

interface RoleDashboardProps {
  onNavigate: (tab: ActiveTab) => void;
}

export const RoleDashboard: React.FC<RoleDashboardProps> = ({ onNavigate }) => {
  const {
    currentUser,
    currentUserId,
    staffUsers,
    locations,
    currentLocation,
    isGlobalLocation,
    sales,
    returns,
    fabrics,
    cart,
    cashTransactions,
    suppliers,
    tailoringOrders,
    fabricRemnants,
    stockTransfers,
    wholesaleOrders,
    inwardPurchaseOrders,
    activityLogs,
    storeSettings,
    checkPermission,
    checkModuleFeature,
    isDummyAdminActive,
    currentShift,
    floatDiscrepancyAlerts,
    resolveFloatDiscrepancyAlert,
    deleteFloatDiscrepancyAlert,
    resolveAllFloatDiscrepancyAlerts,
    clearAllFloatDiscrepancyAlerts,
    acknowledgeSecurityAlert,
    acknowledgeAllSecurityAlerts,
    resolveSecurityAlert,
    deleteSecurityAlert,
    clearAllSecurityAlerts,
    resolveOperationalAlert,
    deleteOperationalAlert,
    resolveAllOperationalAlerts,
    clearAllOperationalAlerts,
    restoreOperationalAlerts,
    storefrontSessions,
    clearStorefrontAnalytics,
    getRegisterBalance,
    navigateTo,
    customers = [],
    customerCreditAccounts = [],
    supplierPaymentReminders = [],
    cheques = [],
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);
  const activeUser = staffUsers.find((u) => u.id === currentUserId) || currentUser;
  const userRole: UserRole = isDummyAdminActive ? 'super_admin' : activeUser.role;

  // Feature Modules conditional flags
  const fm = storeSettings.featureModules || {};
  const isPosEnabled = fm.enablePos !== false;
  const isInventoryEnabled = fm.enableInventory !== false;
  const isBarcodesEnabled = fm.enableBarcodes !== false;
  const isRemnantsEnabled = fm.enableRemnants !== false;
  const isTailoringEnabled = fm.enableTailoring !== false;
  const isTransfersEnabled = fm.enableBranchTransfers !== false && (fm as any).enableStockTransfers !== false;
  const isVendorsEnabled = fm.enableVendors !== false;
  const isPoEnabled = fm.enablePurchaseOrders !== false && (fm as any).enableInwardPO !== false;
  const isAccountingEnabled = fm.enableAccounting !== false;
  const isCreditEnabled = fm.enableCustomerCredit !== false;
  const isDayClosingEnabled = fm.enableDayClosingZReport !== false;
  const isWholesaleEnabled = fm.enableWholesale !== false;
  const isReportsEnabled = fm.enableReports !== false;
  const isAnalyseEnabled = fm.enableAnalyse !== false;
  const isStorefrontEnabled = fm.enableStorefront !== false;
  const isActivityLogsEnabled = fm.enableActivityLogs !== false;

  const [deniedBanner, setDeniedBanner] = React.useState<string | null>(null);
  const [resolvingAlertId, setResolvingAlertId] = React.useState<string | null>(null);
  const [resolutionNotes, setResolutionNotes] = React.useState<string>('');
  const [showAuditModal, setShowAuditModal] = React.useState<boolean>(false);

  const dashVis = useMemo(
    () => resolveDashboardVisibility(storeSettings.dashboardSettings),
    [storeSettings.dashboardSettings]
  );

  const visibleIntelTabs = useMemo<IntelTab[]>(() => {
    const tabs: IntelTab[] = [];
    if (dashVis.showIntelOverviewTab) tabs.push('overview');
    if (dashVis.showIntelProfitTab) tabs.push('profit');
    if (dashVis.showIntelTextileTab) tabs.push('textile');
    if (dashVis.showIntelBranchesTab) tabs.push('branches');
    if (dashVis.showIntelCashTab) tabs.push('cash');
    return tabs;
  }, [
    dashVis.showIntelOverviewTab,
    dashVis.showIntelProfitTab,
    dashVis.showIntelTextileTab,
    dashVis.showIntelBranchesTab,
    dashVis.showIntelCashTab,
  ]);

  const isExecutiveRole = [
    'super_admin',
    'branch_admin',
    'store_manager',
    'accountant',
    'auditor',
    'wholesale_manager',
    'inventory_manager',
  ].includes(userRole);
  const canViewExecutiveIntelligence =
    isExecutiveRole && dashVis.showExecutiveIntelligence && visibleIntelTabs.length > 0;

  const preferredView: 'executive' | 'operations' =
    canViewExecutiveIntelligence && dashVis.defaultViewMode === 'executive' ? 'executive' : 'operations';

  const [dashboardView, setDashboardView] = React.useState<'executive' | 'operations'>(preferredView);

  React.useEffect(() => {
    setDashboardView(preferredView);
  }, [preferredView, userRole]);

  // Dashboard RBAC Controls (granular per role / per feature matrix + global Dashboard Settings)
  const canViewSalesKpi = dashVis.showKpiCardsRow && dashVis.showSalesKpi && checkModuleFeature('dashboard', 'view_sales_kpi');
  const canViewInventoryKpi = dashVis.showKpiCardsRow && dashVis.showInventoryKpi && checkModuleFeature('dashboard', 'view_inventory_kpi') && isInventoryEnabled;
  const canViewOpsKpi = dashVis.showKpiCardsRow && dashVis.showOpsKpi && checkModuleFeature('dashboard', 'view_ops_kpi');
  const canViewTransfersKpi = dashVis.showKpiCardsRow && dashVis.showTransfersKpi && checkModuleFeature('dashboard', 'view_transfers_kpi') && isTransfersEnabled;

  const canAlertStock = dashVis.showOperationalAlertCenter && checkModuleFeature('dashboard', 'alerts_stock') && isInventoryEnabled;
  const canAlertExpiry = dashVis.showOperationalAlertCenter && (checkModuleFeature('dashboard', 'alerts_expiry') || canAlertStock) && isInventoryEnabled;
  const canAlertVendors = dashVis.showOperationalAlertCenter && checkModuleFeature('dashboard', 'alerts_vendors') && isVendorsEnabled;
  const canAlertCustomers = dashVis.showOperationalAlertCenter && checkModuleFeature('dashboard', 'alerts_customers') && isCreditEnabled;
  const canAlertCheques = dashVis.showOperationalAlertCenter && checkModuleFeature('dashboard', 'alerts_cheques') && isAccountingEnabled;
  const canViewChequeDashboard =
    isAccountingEnabled &&
    checkPermission('canManageCheques') &&
    checkModuleFeature('accounting', 'cheque_management');
  const openChequeManagerView = (filter: string) => {
    navigateTo('accounting', { subTab: 'cheques', filter, timestamp: Date.now() });
  };
  const canAlertFloat = dashVis.showFloatAlerts && checkModuleFeature('dashboard', 'alerts_float');
  const canAlertSecurity = dashVis.showSecurityAlerts && checkModuleFeature('dashboard', 'alerts_security');
  const canResolveAlerts = checkModuleFeature('dashboard', 'resolve_alerts');

  const canViewWebsiteAnalytics = dashVis.showWebsiteAnalytics && checkModuleFeature('dashboard', 'website_analytics') && isStorefrontEnabled;
  const canViewQuickActions = dashVis.showQuickActions && checkModuleFeature('dashboard', 'quick_actions');
  const canViewRoleWorkspace = dashVis.showRoleWorkspace && checkModuleFeature('dashboard', 'role_workspace');

  // Float Discrepancy Alerts for authorized managers / admins
  const activeFloatAlerts = useMemo(() => {
    if (!canAlertFloat || !floatDiscrepancyAlerts || floatDiscrepancyAlerts.length === 0) return [];
    const suppressedFloatIds = new Set<string>([
      ...(storeSettings.resolvedFloatAlertIds || []),
      ...(storeSettings.clearedFloatAlertIds || []),
    ]);
    const unresolved = floatDiscrepancyAlerts.filter(
      (a) => !a.resolved && !a.dismissed && !suppressedFloatIds.has(a.id)
    );
    if (isGlobalLocation) return unresolved;
    if (userRole === 'super_admin' || userRole === 'branch_admin' || userRole === 'store_manager' || canAlertFloat) {
      const userBranch = currentLocation?.id || activeUser.assignedLocationId;
      return unresolved.filter((a) => a.locationId === userBranch || userBranch === 'all');
    }
    return [];
  }, [
    canAlertFloat,
    floatDiscrepancyAlerts,
    storeSettings.resolvedFloatAlertIds,
    storeSettings.clearedFloatAlertIds,
    isGlobalLocation,
    userRole,
    activeUser.assignedLocationId,
    currentLocation,
  ]);

  // Security & Integrity Anomaly Alerts (False Returns & Below-Cost Pricing/Sales)
  const securityAlerts = useMemo(() => {
    if (!canAlertSecurity) return [];
    return computeSecurityAnomalyAlerts({
      activityLogs: activityLogs || [],
      acknowledgedIds: storeSettings.acknowledgedSecurityAlertIds || [],
      operationalLocationId: currentLocation?.id || activeUser.assignedLocationId || 'all',
      isGlobalLocation,
    });
  }, [
    canAlertSecurity,
    activityLogs,
    storeSettings.acknowledgedSecurityAlertIds,
    currentLocation?.id,
    activeUser.assignedLocationId,
    isGlobalLocation,
  ]);

  const handleResolveAlert = (alertId: string) => {
    resolveFloatDiscrepancyAlert(alertId, resolutionNotes.trim() || `Verified & audited by ${activeUser.name}`);
    setResolvingAlertId(null);
    setResolutionNotes('');
  };

  const [alertCategoryFilter, setAlertCategoryFilter] = React.useState<'all' | DashboardAlertCategory>('all');

  const hasAnySettingsSubTab =
    checkPermission('canManageSettings') ||
    checkModuleFeature('settings', 'toggle_feature_modules') ||
    checkModuleFeature('settings', 'rbac_staff') ||
    (Array.isArray(activeUser.allowedSettingsTabs) && activeUser.allowedSettingsTabs.length > 0) ||
    SETTINGS_TAB_CATALOG.some((t) => checkModuleFeature('settings', `tab_${t.key}`));

  // Per-user overrides & role permissions check
  const isTabAllowedForUser = (tab: ActiveTab): boolean => {
    if (tab === 'dashboard') return true;
    if (Array.isArray(activeUser.allowedModules)) {
      if (!activeUser.allowedModules.includes(tab)) return false;
    }
    if (tab === 'settings') {
      return hasAnySettingsSubTab;
    }
    const requiredPerm = TAB_PERMISSIONS_MAP[tab];
    if (requiredPerm) {
      return checkPermission(requiredPerm);
    }
    return true;
  };

  const handleNavigate = (tab: ActiveTab) => {
    if (!isTabAllowedForUser(tab)) {
      setDeniedBanner(`Access Restricted: The module "${tab.toUpperCase()}" is not permitted for your profile.`);
      return;
    }
    setDeniedBanner(null);
    onNavigate(tab);
  };

  const canViewAnalyseAlerts =
    isAnalyseEnabled && isTabAllowedForUser('analyse') && checkModuleFeature('analyse', 'view_alerts');

  const alertsSummary = useMemo(() => {
    const cfg = storeSettings.alertSettings;
    return computeDashboardOperationalAlerts({
      fabrics,
      sales,
      locations,
      operationalLocationId: currentLocation?.id || activeUser.assignedLocationId || 'all',
      isGlobalLocation,
      suppliers,
      supplierPaymentReminders,
      customers,
      customerCreditAccounts,
      cheques,
      currencySymbol: currency,
      resolvedIds: storeSettings.resolvedOperationalAlertIds || [],
      clearedIds: storeSettings.clearedOperationalAlertIds || [],
      options: {
        lowStockFallbackThreshold: storeSettings.defaultLowStockThreshold,
        expiryLookaheadDays: cfg?.expiryLookaheadDays,
        vendorDueLookaheadDays: cfg?.vendorDueLookaheadDays,
        chequeMaturityLookaheadDays: cfg?.chequeMaturityLookaheadDays,
        customerLongDueDays: cfg?.customerLongDueDays,
      },
    });
  }, [
    fabrics,
    sales,
    locations,
    currentLocation?.id,
    activeUser.assignedLocationId,
    isGlobalLocation,
    suppliers,
    supplierPaymentReminders,
    customers,
    customerCreditAccounts,
    cheques,
    currency,
    storeSettings.resolvedOperationalAlertIds,
    storeSettings.clearedOperationalAlertIds,
    storeSettings.defaultLowStockThreshold,
    storeSettings.alertSettings,
  ]);

  const isAlertCategoryPermitted = (cat: DashboardAlertCategory): boolean => {
    switch (cat) {
      case 'fast_moving_low_stock':
        return canAlertStock;
      case 'product_expiry':
        return canAlertExpiry;
      case 'vendor_payment_due':
        return canAlertVendors;
      case 'customer_overdue':
        return canAlertCustomers;
      case 'cheque_received':
      case 'cheque_issued':
        return canAlertCheques;
      default:
        return true;
    }
  };

  const hasAnyOperationalAlertPermission =
    canAlertStock || canAlertExpiry || canAlertVendors || canAlertCustomers || canAlertCheques;

  const permittedAlerts = useMemo(
    () =>
      alertsSummary.allAlerts.filter(
        (a) => isAlertCategoryPermitted(a.category) && isTabAllowedForUser(a.navTab)
      ),
    [
      alertsSummary.allAlerts,
      activeUser.allowedModules,
      userRole,
      canAlertStock,
      canAlertExpiry,
      canAlertVendors,
      canAlertCustomers,
      canAlertCheques,
    ]
  );

  const visibleOperationalAlerts = useMemo(() => {
    if (alertCategoryFilter === 'all') return permittedAlerts;
    return permittedAlerts.filter((a) => a.category === alertCategoryFilter);
  }, [permittedAlerts, alertCategoryFilter]);

  const handleAlertNavigate = (alert: DashboardOperationalAlert) => {
    if (!isTabAllowedForUser(alert.navTab)) {
      setDeniedBanner(`Access Restricted: The module "${alert.navTab.toUpperCase()}" is not permitted for your profile.`);
      return;
    }
    setDeniedBanner(null);
    navigateTo(alert.navTab, {
      subTab: alert.navSubTab,
      filter: alert.navFilter,
      id: alert.navId,
    });
  };

  const handleSecurityAlertNavigate = (alert: DashboardSecurityAlert) => {
    if (!isTabAllowedForUser(alert.navTab)) {
      setDeniedBanner(`Access Restricted: The module "${alert.navTab.toUpperCase()}" is not permitted for your profile.`);
      return;
    }
    setDeniedBanner(null);
    navigateTo(alert.navTab, {
      filter: alert.navFilter,
      id: alert.navId,
    });
  };

  // Compute Today's Date String
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Filter Sales for Today & Active Location (only show all branches when Global 'all' is selected)
  const branchFilteredSales = useMemo(() => {
    if (isGlobalLocation) {
      return sales;
    }
    const branchLoc = currentLocation?.id || activeUser.assignedLocationId;
    return sales.filter((s) => s.locationId === branchLoc);
  }, [sales, isGlobalLocation, activeUser.assignedLocationId, currentLocation]);

  const todaySales = useMemo(() => {
    return branchFilteredSales.filter((s) => (s.date || '').slice(0, 10) === todayStr);
  }, [branchFilteredSales, todayStr]);

  const branchFilteredReturns = useMemo(() => {
    if (isGlobalLocation) {
      return returns || [];
    }
    const branchLoc = currentLocation?.id || activeUser.assignedLocationId;
    return (returns || []).filter((r) => r.locationId === branchLoc);
  }, [returns, isGlobalLocation, activeUser.assignedLocationId, currentLocation]);

  const todayReturns = useMemo(() => {
    return branchFilteredReturns.filter((r) => (r.date || '').slice(0, 10) === todayStr);
  }, [branchFilteredReturns, todayStr]);

  const branchFilteredCashTx = useMemo(() => {
    if (isGlobalLocation) {
      return cashTransactions || [];
    }
    const branchLoc = currentLocation?.id || activeUser.assignedLocationId;
    return (cashTransactions || []).filter((t) => t.locationId === branchLoc);
  }, [cashTransactions, isGlobalLocation, activeUser.assignedLocationId, currentLocation]);

  const todayCashTx = useMemo(() => {
    return branchFilteredCashTx.filter((t) => (t.date || '').slice(0, 10) === todayStr);
  }, [branchFilteredCashTx, todayStr]);

  const todayPnl = useMemo(
    () =>
      computePnlMetrics({
        sales: todaySales,
        returns: todayReturns,
        fabrics,
        cashTransactions: todayCashTx,
      }),
    [todaySales, todayReturns, fabrics, todayCashTx]
  );

  const todayRevenue = todayPnl.netSalesExclTax;

  // Cashier specific sales
  const mySalesToday = useMemo(() => {
    return todaySales.filter(
      (s) => s.cashierId === currentUserId || s.cashierName === activeUser.name
    );
  }, [todaySales, currentUserId, activeUser.name]);

  const myReturnsToday = useMemo(() => {
    return todayReturns.filter((r) => !activeUser.name || r.processedBy === activeUser.name);
  }, [todayReturns, activeUser.name]);

  const myRevenueToday = useMemo(() => {
    const myPnl = computePnlMetrics({
      sales: mySalesToday,
      returns: myReturnsToday,
      fabrics,
      cashTransactions: [],
    });
    return myPnl.netSalesExclTax;
  }, [mySalesToday, myReturnsToday, fabrics]);

  // Inventory Metrics (scoped strictly to active branch unless Global)
  const lowStockFabrics = useMemo(() => {
    return fabrics.filter((f) => {
      const stock = isGlobalLocation
        ? Object.values(f.stockByLocation || {}).reduce<number>((a, b) => a + (Number(b) || 0), 0)
        : Number(f.stockByLocation?.[currentLocation.id] || 0);
      return stock > 0 && stock <= 10;
    });
  }, [fabrics, isGlobalLocation, currentLocation.id]);

  const outOfStockFabrics = useMemo(() => {
    return fabrics.filter((f) => {
      const stock = isGlobalLocation
        ? Object.values(f.stockByLocation || {}).reduce<number>((a, b) => a + (Number(b) || 0), 0)
        : Number(f.stockByLocation?.[currentLocation.id] || 0);
      return stock <= 0;
    });
  }, [fabrics, isGlobalLocation, currentLocation.id]);

  // Tailoring Stats
  const activeTailoringJobs = useMemo(() => {
    return (tailoringOrders || []).filter((o) => o.status !== 'delivered' && o.status !== 'cancelled');
  }, [tailoringOrders]);

  // Remnants Stats
  const activeRemnants = useMemo(() => {
    return (fabricRemnants || []).filter((r) => r.status === 'available');
  }, [fabricRemnants]);

  // Pending Transfers
  const pendingTransfers = useMemo(() => {
    const active = (stockTransfers || []).filter((t) => t.status === 'in_transit');
    if (isGlobalLocation) return active;
    return active.filter(
      (t) => t.fromLocationId === currentLocation.id || t.toLocationId === currentLocation.id
    );
  }, [stockTransfers, isGlobalLocation, currentLocation.id]);

  // Staff on duty at this branch
  const staffOnDuty = useMemo(() => {
    if (isGlobalLocation) return staffUsers.filter((u) => u.active);
    const branchId = currentLocation?.id || activeUser.assignedLocationId;
    return staffUsers.filter(
      (u) => u.active && (u.assignedLocationId === branchId || u.assignedLocationId === 'all')
    );
  }, [staffUsers, isGlobalLocation, currentLocation?.id, activeUser.assignedLocationId]);

  // Role display label & styling
  const roleDisplay = useMemo(() => {
    switch (userRole) {
      case 'super_admin':
        return {
          title: 'Super Administrator',
          subtitle: 'Multi-Branch Enterprise Command Center',
          badgeBg: 'bg-purple-600 text-white',
          themeColor: 'purple',
        };
      case 'branch_admin':
        return {
          title: 'Branch Administrator',
          subtitle: `${currentLocation?.name || 'Branch'} Executive Dashboard`,
          badgeBg: 'bg-indigo-600 text-white',
          themeColor: 'indigo',
        };
      case 'store_manager':
        return {
          title: 'Store Operations Manager',
          subtitle: `${currentLocation?.name || 'Store'} Operations & Floor Hub`,
          badgeBg: 'bg-blue-600 text-white',
          themeColor: 'blue',
        };
      case 'cashier':
        return {
          title: 'Cashier & POS Billing Specialist',
          subtitle: 'Point of Sale Terminal & Cash Drawer Register',
          badgeBg: 'bg-emerald-600 text-white',
          themeColor: 'emerald',
        };
      case 'accountant':
        return {
          title: 'Chief Accountant & Comptroller',
          subtitle: 'Financial Ledgers, Tax & Cashflow Cockpit',
          badgeBg: 'bg-cyan-700 text-white',
          themeColor: 'cyan',
        };
      case 'inventory_manager':
        return {
          title: 'Inventory & Warehouse Manager',
          subtitle: 'Fabric Bolts, Barcodes & Inward Shipments',
          badgeBg: 'bg-amber-600 text-white',
          themeColor: 'amber',
        };
      case 'cutting_master':
        return {
          title: 'Cutting Master & Fabric Technician',
          subtitle: 'Bolt Measurement, Precision Cuts & Remnants',
          badgeBg: 'bg-rose-600 text-white',
          themeColor: 'rose',
        };
      case 'tailor_master':
        return {
          title: 'Tailoring & Alterations Master',
          subtitle: 'Customer Garments, Measurement Cards & Stitching Queue',
          badgeBg: 'bg-orange-600 text-white',
          themeColor: 'orange',
        };
      case 'wholesale_manager':
        return {
          title: 'Wholesale & B2B Trade Director',
          subtitle: 'Mill Purchase Orders, Bulk Buyers & Tier Pricing',
          badgeBg: 'bg-teal-600 text-white',
          themeColor: 'teal',
        };
      case 'auditor':
        return {
          title: 'Independent Compliance Auditor',
          subtitle: 'Audit Logs, Price Overrides & Regulatory Inspection',
          badgeBg: 'bg-red-700 text-white',
          themeColor: 'red',
        };
      default:
        return {
          title: 'Showroom Sales Staff',
          subtitle: 'Sales Floor & Customer Fabric Assistant',
          badgeBg: 'bg-slate-700 text-white',
          themeColor: 'slate',
        };
    }
  }, [userRole, currentLocation]);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6 animate-fadeIn">
      {canViewExecutiveIntelligence && dashVis.showViewModeSwitcher && (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="inline-flex border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 bg-slate-50 dark:bg-slate-800/70">
            <button
              type="button"
              onClick={() => setDashboardView('executive')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                dashboardView === 'executive'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Executive Intelligence
            </button>
            <button
              type="button"
              onClick={() => setDashboardView('operations')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                dashboardView === 'operations'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Operations & Alerts
            </button>
          </div>
          {dashboardView === 'executive' && (
            <button
              type="button"
              onClick={() => setDashboardView('operations')}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Quick actions & security stations →
            </button>
          )}
        </div>
      )}

      {canViewExecutiveIntelligence && dashboardView === 'executive' ? (
        <div className="space-y-6">
          <ManagementIntelligenceDashboard
            currency={currency}
            defaultBranchId={isGlobalLocation ? 'all' : currentLocation?.id || activeUser.assignedLocationId || 'all'}
            onNavigate={onNavigate}
            visibleTabs={visibleIntelTabs}
          />
          {canViewChequeDashboard && dashVis.showChequeWidgetOnExecutive && (
            <ChequeDashboardWidget
              cheques={cheques}
              currency={currency}
              onOpenChequeView={openChequeManagerView}
              visibility={dashVis}
              chequeSettings={storeSettings.chequeManagerSettings}
            />
          )}
        </div>
      ) : (
      <>
      {/* Denied Tab Access Notification */}
      {deniedBanner && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-semibold flex items-center justify-between shadow-xs animate-fadeIn">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
            <span>{deniedBanner}</span>
          </div>
          <button
            onClick={() => setDeniedBanner(null)}
            className="text-rose-700 hover:text-rose-900 font-bold px-2 py-1 rounded hover:bg-rose-100 transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SECURITY & FRAUD ANOMALY ALERTS (False Returns & Below-Cost Pricing/Sales) */}
      {canAlertSecurity && securityAlerts.length > 0 && (
        <div className="bg-red-50/95 dark:bg-red-950/40 border-2 border-red-300 dark:border-red-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-red-200 dark:border-red-800/80 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-red-600 text-white rounded-xl shadow-xs">
                <ShieldAlert className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-black text-red-950 dark:text-red-100 uppercase tracking-tight">
                    Security & Pricing Integrity Alerts ({securityAlerts.length})
                  </h3>
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-red-200 dark:bg-red-900 text-red-900 dark:text-red-200 px-2 py-0.5 rounded-full">
                    Immediate Review
                  </span>
                </div>
                <p className="text-xs text-red-700 dark:text-red-300 mt-0.5">
                  Triggered by blocked false/excess return attempts, fraud scans, manual stock quantity adjustments (+/-), below-cost POS checkout overrides, or pricing below cost.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
              {canViewAnalyseAlerts && (
                <button
                  type="button"
                  onClick={() => navigateTo('analyse', { subTab: 'alerts', filter: 'security' })}
                  className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 text-xs font-bold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Alert DB &amp; History</span>
                </button>
              )}
              {isActivityLogsEnabled && (checkPermission('canViewAuditLogs') || checkModuleFeature('settings', 'activity_logs_view')) && (
                <button
                  type="button"
                  onClick={() => setShowAuditModal(true)}
                  className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-red-300 dark:border-red-700 text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/40 text-xs font-bold rounded-lg transition-colors cursor-pointer"
                >
                  Inspect Full Logs
                </button>
              )}
              {canResolveAlerts && (
                <>
                  <button
                    type="button"
                    onClick={() => acknowledgeAllSecurityAlerts(securityAlerts.map((a) => a.id))}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Resolve All</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => clearAllSecurityAlerts(securityAlerts.map((a) => a.id))}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
            {securityAlerts.map((alert) => {
              const badgeLabel =
                alert.actionType === 'false_return_attempt'
                  ? 'FALSE RETURN BLOCKED'
                  : alert.actionType === 'fraud_scan_detected'
                  ? 'FRAUD SCAN DETECTED'
                  : alert.actionType === 'manual_stock_adjusted'
                  ? alert.metadata?.direction === 'increase'
                    ? 'STOCK INCREASED (+/-)'
                    : alert.metadata?.direction === 'decrease'
                    ? 'STOCK DECREASED (+/-)'
                    : 'STOCK ADJUSTED'
                  : alert.actionType === 'below_cost_sale'
                  ? 'BELOW-COST SALE'
                  : 'PRICED BELOW COST';

              return (
                <div
                  key={alert.id}
                  className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-xl p-3 sm:p-3.5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                      <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/70 text-red-800 dark:text-red-200">
                        {badgeLabel}
                      </span>
                      <span className="text-slate-400">•</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        Staff: <strong className="text-slate-900 dark:text-white">{alert.operatorName}</strong>
                      </span>
                      <span className="text-slate-400">•</span>
                      <span className="text-slate-500 font-mono">
                        {new Date(alert.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      {alert.summary}
                    </div>
                    {alert.details && (
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        {alert.details}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isTabAllowedForUser(alert.navTab) && (
                      <button
                        type="button"
                        onClick={() => handleSecurityAlertNavigate(alert)}
                        className="px-2.5 py-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 border border-indigo-200 dark:border-indigo-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>Inspect Origin</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canResolveAlerts && (
                      <>
                        <button
                          type="button"
                          onClick={() => resolveSecurityAlert(alert.id)}
                          title="Mark this security alert as resolved"
                          className="px-2.5 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Resolved</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSecurityAlert(alert.id)}
                          title="Clear from Dashboard (retained in Analysis Alerts DB)"
                          className="px-2.5 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 border border-rose-200 dark:border-rose-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* POS Cash Drawer Float Discrepancy Alerts */}
      {canAlertFloat && activeFloatAlerts.length > 0 && (
        <div className="bg-rose-50/90 dark:bg-rose-950/40 border-2 border-rose-300 dark:border-rose-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-rose-200 dark:border-rose-800/80 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-rose-600 text-white rounded-xl shadow-xs">
                <ShieldAlert className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-black text-rose-950 dark:text-rose-100 uppercase tracking-tight">
                    Cash Drawer Float Audit Alerts ({activeFloatAlerts.length})
                  </h3>
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-rose-200 dark:bg-rose-900 text-rose-900 dark:text-rose-200 px-2 py-0.5 rounded-full">
                    Action Required
                  </span>
                </div>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5">
                  Cashiers initiated a shift with a <strong>New Float</strong> while leftover cash remained in the terminal drawer. Please audit drawer balance.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
              {canViewAnalyseAlerts && (
                <button
                  type="button"
                  onClick={() => navigateTo('analyse', { subTab: 'alerts' })}
                  className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 text-xs font-bold rounded-lg transition-colors inline-flex items-center gap-1 cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Alert DB &amp; History</span>
                </button>
              )}
              {canResolveAlerts && (
                <>
                  <button
                    type="button"
                    onClick={() => resolveAllFloatDiscrepancyAlerts(activeFloatAlerts.map((a) => a.id))}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1 shadow-2xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Resolve All</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => clearAllFloatDiscrepancyAlerts(activeFloatAlerts.map((a) => a.id))}
                    title="Clear from Dashboard (retained in Analysis Alerts DB)"
                    className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-xs font-bold rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                </>
              )}
              {isPosEnabled && isTabAllowedForUser('pos') && (
                <button
                  onClick={() => handleNavigate('pos')}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Go to POS</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {activeFloatAlerts.map((alert) => (
              <div
                key={alert.id}
                className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-xl p-3.5 sm:p-4 shadow-2xs space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-white">
                        {alert.counterName || 'Terminal'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">•</span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {alert.locationName}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">•</span>
                      <span className="text-[11px] font-mono text-slate-500">
                        Shift #{alert.shiftNumber}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Cashier: <strong className="text-slate-800 dark:text-slate-200">{alert.operatorName}</strong>
                      <span className="text-slate-400 text-[11px] ml-2">
                        {new Date(alert.timestamp).toLocaleString()}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                        Leftover Drawer Cash
                      </span>
                      <span className="font-mono font-black text-rose-700 dark:text-rose-400 text-sm">
                        {currency} {(alert.previousShiftClosingFloat || 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="text-right pl-3 border-l border-slate-200 dark:border-slate-800">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                        New Float Started
                      </span>
                      <span className="font-mono font-bold text-slate-700 dark:text-slate-300 text-sm">
                        {currency} {(alert.enteredOpeningFloat || 0).toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                {canResolveAlerts && resolvingAlertId === alert.id ? (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2 animate-in fade-in duration-100">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Audit Verification Notes (Recorded in System Activity Log):
                    </label>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="text"
                        value={resolutionNotes}
                        onChange={(e) => setResolutionNotes(e.target.value)}
                        placeholder="e.g. Leftover cash counted & transferred to branch safe by Store Manager"
                        className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-rose-500"
                        autoFocus
                      />
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setResolvingAlertId(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResolveAlert(alert.id)}
                          className="px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-2xs transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirm Audit & Resolve</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-rose-800 dark:text-rose-300">
                      Physical drawer verification required to ensure leftover cash was safely accounted for.
                    </span>
                    {canResolveAlerts && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setResolvingAlertId(alert.id);
                            setResolutionNotes(`Leftover ${currency} ${alert.previousShiftClosingFloat.toFixed(2)} verified and deposited by ${activeUser.name}`);
                          }}
                          className="px-2.5 py-1 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
                        >
                          Audit Note
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            resolveFloatDiscrepancyAlert(
                              alert.id,
                              `Leftover ${currency} ${(alert.previousShiftClosingFloat || 0).toFixed(2)} verified & resolved by ${activeUser.name}`
                            )
                          }
                          className="px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Resolved</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteFloatDiscrepancyAlert(alert.id)}
                          title="Clear from Dashboard (retained in Analysis Alerts DB)"
                          className="px-2.5 py-1 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 border border-rose-200 dark:border-rose-800 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top Welcome & Role Banner */}
      {dashVis.showWelcomeBanner && (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/5 dark:bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider ${roleDisplay.badgeBg}`}
              >
                {roleDisplay.title}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 font-medium">
                <Building2 className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {userRole === 'super_admin' || activeUser.assignedLocationId === 'all'
                    ? 'Universal Access (All Branches)'
                    : currentLocation?.name || 'Assigned Branch'}
                </span>
              </span>
              {currentShift?.status === 'open' && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>Shift Active ({currentShift.counterName || 'Counter 1'})</span>
                </span>
              )}
            </div>

            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              Welcome back, {activeUser.name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {roleDisplay.subtitle} — Tailored operational controls and real-time metrics.
            </p>
          </div>

          {/* Quick Primary Actions tailored to role & actual module permissions */}
          {canViewQuickActions && (
            <div className="flex flex-wrap items-center gap-2.5">
              {isPosEnabled && isTabAllowedForUser('pos') && (
                <button
                  id="role-dashboard-btn-pos"
                  onClick={() => handleNavigate('pos')}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Store className="w-4 h-4" />
                  <span>Open POS Terminal</span>
                  {cart.length > 0 && (
                    <span className="px-1.5 py-0.2 bg-white text-indigo-700 rounded-full font-mono text-[10px] font-black">
                      {cart.reduce((s, i) => s + i.quantity, 0)}
                    </span>
                  )}
                </button>
              )}

              {isInventoryEnabled && isTabAllowedForUser('inventory') && (
                <button
                  onClick={() => handleNavigate('inventory')}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <span>Inventory Rolls</span>
                </button>
              )}

              {isTailoringEnabled && userRole === 'tailor_master' && isTabAllowedForUser('tailoring') && (
                <button
                  onClick={() => handleNavigate('tailoring')}
                  className="px-4 py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Scissors className="w-4 h-4 text-white" />
                  <span>Stitching Queue ({activeTailoringJobs.length})</span>
                </button>
              )}

              {isWholesaleEnabled && userRole === 'wholesale_manager' && isTabAllowedForUser('wholesale') && (
                <button
                  onClick={() => handleNavigate('wholesale')}
                  className="px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Truck className="w-4 h-4 text-white" />
                  <span>Wholesale Orders ({(wholesaleOrders || []).length})</span>
                </button>
              )}

              {isAccountingEnabled && userRole === 'accountant' && isTabAllowedForUser('accounting') && (
                <button
                  onClick={() => handleNavigate('accounting')}
                  className="px-4 py-2.5 bg-cyan-700 hover:bg-cyan-800 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-white" />
                  <span>Ledgers & Day Cash</span>
                </button>
              )}

              {isActivityLogsEnabled && (checkPermission('canViewAuditLogs') || checkModuleFeature('settings', 'activity_logs_view')) && userRole === 'auditor' && (
                <button
                  onClick={() => setShowAuditModal(true)}
                  className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <ShieldAlert className="w-4 h-4 text-white" />
                  <span>Audit Logs ({(activityLogs || []).length})</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      )}

      {/* KPI Cards Row (Role- & Dashboard-RBAC-Tailored) */}
      {(canViewSalesKpi || canViewInventoryKpi || canViewOpsKpi || canViewTransfersKpi) && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {/* Card 1: Sales / Tailor KPI */}
          {canViewSalesKpi && (
            userRole === 'tailor_master' || userRole === 'cutting_master' ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl shadow-xs space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                  <span>{userRole === 'tailor_master' ? 'Workshop Queue' : 'Low Bolt Ends'}</span>
                  <div className="p-1.5 bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 rounded-lg">
                    <Scissors className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                  {userRole === 'tailor_master' ? activeTailoringJobs.length : lowStockFabrics.length}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 font-medium">
                  <Clock className="w-3.5 h-3.5 text-amber-500" />
                  <span>
                    {userRole === 'tailor_master' ? 'Pending cutting / stitching jobs' : 'Rolls under 10m remaining'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl shadow-xs space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                  <span>{userRole === 'cashier' ? 'My Net Sales Today' : "Today's Net Sales"}</span>
                  <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-lg">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                  {currency}
                  {(userRole === 'cashier' ? myRevenueToday : todayRevenue).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>
                    {userRole === 'cashier' ? mySalesToday.length : todaySales.length} Invoices (net of returns)
                  </span>
                </div>
              </div>
            )
          )}

          {/* Card 2: Fabric Inventory Health */}
          {canViewInventoryKpi && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl shadow-xs space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                <span>Fabric Inventory</span>
                <div className="p-1.5 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 rounded-lg">
                  <Layers className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                {fabrics.length}{' '}
                <span className="text-xs font-normal text-slate-500">Designs</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between font-medium">
                <span className={lowStockFabrics.length > 0 ? 'text-amber-600 font-bold' : ''}>
                  {lowStockFabrics.length} Low Stock
                </span>
                <span className={outOfStockFabrics.length > 0 ? 'text-rose-600 font-bold' : ''}>
                  {outOfStockFabrics.length} Depleted
                </span>
              </div>
            </div>
          )}

          {/* Card 3: Role Specific Operational Focus */}
          {canViewOpsKpi && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl shadow-xs space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                <span>
                  {userRole === 'tailor_master'
                    ? 'Stitching Jobs'
                    : userRole === 'cutting_master'
                    ? 'Active Remnants'
                    : userRole === 'inventory_manager'
                    ? 'Low Stock Alerts'
                    : userRole === 'wholesale_manager'
                    ? 'Wholesale Orders'
                    : userRole === 'accountant'
                    ? 'Cash Register'
                    : 'Branch Staff'}
                </span>
                <div className="p-1.5 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-lg">
                  {userRole === 'tailor_master' ? (
                    <Scissors className="w-4 h-4" />
                  ) : userRole === 'cutting_master' ? (
                    <Scissors className="w-4 h-4 text-pink-500" />
                  ) : userRole === 'inventory_manager' ? (
                    <Package className="w-4 h-4 text-amber-500" />
                  ) : userRole === 'wholesale_manager' ? (
                    <Truck className="w-4 h-4 text-teal-500" />
                  ) : userRole === 'accountant' ? (
                    <Receipt className="w-4 h-4" />
                  ) : (
                    <Users className="w-4 h-4" />
                  )}
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                {userRole === 'tailor_master'
                  ? activeTailoringJobs.length
                  : userRole === 'cutting_master'
                  ? activeRemnants.length
                  : userRole === 'inventory_manager'
                  ? lowStockFabrics.length
                  : userRole === 'wholesale_manager'
                  ? (wholesaleOrders || []).length
                  : userRole === 'accountant'
                  ? `${currency}${getRegisterBalance(isGlobalLocation ? 'all' : currentLocation.id).toFixed(0)}`
                  : staffOnDuty.length}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                {userRole === 'tailor_master'
                  ? 'Garments in progress'
                  : userRole === 'cutting_master'
                  ? 'Cut pieces for clearance'
                  : userRole === 'inventory_manager'
                  ? 'Fabrics needing reorder'
                  : userRole === 'wholesale_manager'
                  ? 'Active B2B consignments'
                  : userRole === 'accountant'
                  ? 'Current drawer balance'
                  : 'Active colleagues on duty'}
              </div>
            </div>
          )}

          {/* Card 4: Transfers & Inward / Day Status */}
          {canViewTransfersKpi && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl shadow-xs space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-semibold">
                <span>Inter-Branch STN</span>
                <div className="p-1.5 bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-lg">
                  <Truck className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono">
                {pendingTransfers.length}{' '}
                <span className="text-xs font-normal text-slate-500">In-Transit</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium flex items-center justify-between">
                <span>{locations.length} Locations</span>
                <span className="text-emerald-600 font-bold">100% Synced</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* LIVE CHEQUE MANAGER OVERVIEW (Click any card to open Cheque Manager pre-filtered) */}
      {canViewChequeDashboard && dashVis.showChequeWidgetOnOperations && (
        <ChequeDashboardWidget
          cheques={cheques}
          currency={currency}
          onOpenChequeView={openChequeManagerView}
          visibility={dashVis}
          chequeSettings={storeSettings.chequeManagerSettings}
        />
      )}

      {/* OPERATIONAL ALERT CENTER (Click any alert to open its origin module pre-filtered) */}
      {dashVis.showOperationalAlertCenter && hasAnyOperationalAlertPermission && (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-400 shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Operational Alert Center
                </h3>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  · {permittedAlerts.length} active
                  {permittedAlerts.filter((a) => a.severity === 'critical').length > 0
                    ? ` · ${permittedAlerts.filter((a) => a.severity === 'critical').length} critical`
                    : ''}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click any alert to jump directly to its origin record with filters applied.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
            {(
              [
                { id: 'all' as const, label: 'All Alerts', count: permittedAlerts.length, visible: true },
                { id: 'fast_moving_low_stock' as const, label: 'Fast-Moving Low Stock', count: permittedAlerts.filter((a) => a.category === 'fast_moving_low_stock').length, visible: canAlertStock },
                { id: 'product_expiry' as const, label: 'Product Expiry', count: permittedAlerts.filter((a) => a.category === 'product_expiry').length, visible: canAlertExpiry },
                { id: 'vendor_payment_due' as const, label: 'Vendor Payments / Recurring', count: permittedAlerts.filter((a) => a.category === 'vendor_payment_due').length, visible: canAlertVendors },
                { id: 'customer_overdue' as const, label: 'Overdue Customers', count: permittedAlerts.filter((a) => a.category === 'customer_overdue').length, visible: canAlertCustomers },
                { id: 'cheque_received' as const, label: 'Cheques We Have', count: permittedAlerts.filter((a) => a.category === 'cheque_received').length, visible: canAlertCheques },
                { id: 'cheque_issued' as const, label: 'Cheques We Gave', count: permittedAlerts.filter((a) => a.category === 'cheque_issued').length, visible: canAlertCheques },
              ]
            )
              .filter((tab) => tab.visible)
              .map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAlertCategoryFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer font-mono tabular-nums ${
                  alertCategoryFilter === tab.id
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}

            {canResolveAlerts && visibleOperationalAlerts.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => resolveAllOperationalAlerts(visibleOperationalAlerts.map((a) => a.id), visibleOperationalAlerts)}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Resolve All</span>
                </button>
                <button
                  type="button"
                  onClick={() => clearAllOperationalAlerts(visibleOperationalAlerts.map((a) => a.id), visibleOperationalAlerts)}
                  title="Clear from Dashboard (retained in Analysis Alerts DB)"
                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear All</span>
                </button>
              </>
            )}

            {canViewAnalyseAlerts && (
              <button
                type="button"
                onClick={() => navigateTo('analyse', { subTab: 'alerts' })}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Alert History &amp; DB Filters</span>
              </button>
            )}

            {canResolveAlerts && (alertsSummary.hiddenCount || 0) > 0 && (
              <button
                type="button"
                onClick={restoreOperationalAlerts}
                title="Restore resolved or cleared operational alerts"
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore ({alertsSummary.hiddenCount})</span>
              </button>
            )}
          </div>
        </div>

        {visibleOperationalAlerts.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto mb-1.5" />
            <div>
              All monitored stock, vendor dues, customer receivables, and cheque maturities are clear for this view.
            </div>
            {canResolveAlerts && (alertsSummary.hiddenCount || 0) > 0 && (
              <button
                type="button"
                onClick={restoreOperationalAlerts}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore {alertsSummary.hiddenCount} resolved / cleared alert(s)</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
            {visibleOperationalAlerts.slice(0, 25).map((alert) => {
              const categoryLabel =
                alert.category === 'fast_moving_low_stock'
                  ? 'INVENTORY'
                  : alert.category === 'product_expiry'
                  ? 'EXPIRY'
                  : alert.category === 'vendor_payment_due'
                  ? 'VENDOR DUE'
                  : alert.category === 'customer_overdue'
                  ? 'RECEIVABLE'
                  : alert.category === 'cheque_received'
                  ? 'CHEQUE IN'
                  : 'CHEQUE OUT';

              const severityClass =
                alert.severity === 'critical'
                  ? 'text-red-700 dark:text-red-400'
                  : alert.severity === 'warning'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-indigo-700 dark:text-indigo-400';

              return (
                <div
                  key={alert.id}
                  className="px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 group"
                >
                  <button
                    type="button"
                    onClick={() => handleAlertNavigate(alert)}
                    className="min-w-0 flex-1 text-left space-y-0.5 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider">
                      <span className={severityClass}>{alert.severity}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-slate-500 dark:text-slate-400">{categoryLabel}</span>
                      {alert.metricSecondary && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">{alert.metricSecondary}</span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                      {alert.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {alert.subtitle}
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
                    <span className={`text-sm font-bold font-mono tabular-nums mr-1 ${severityClass}`}>
                      {alert.metricPrimary}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAlertNavigate(alert)}
                      className="px-2 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 border border-indigo-200 dark:border-indigo-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Open</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    {canResolveAlerts && (
                      <>
                        <button
                          type="button"
                          onClick={() => resolveOperationalAlert(alert.id, alert.title, alert)}
                          title="Mark this alert as resolved"
                          className="px-2 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Resolved</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteOperationalAlert(alert.id, alert.title, alert)}
                          title="Clear from Dashboard (retained in Analysis Alerts DB)"
                          className="px-2 py-1 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 border border-rose-200 dark:border-rose-800 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* ROLE SPECIFIC DASHBOARD WORKSPACE */}

      {/* 1. CASHIER SPECIFIC WORKSPACE */}
      {canViewRoleWorkspace && userRole === 'cashier' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  My Recent Invoices Issued Today
                </h3>
                <p className="text-xs text-slate-500">Fast lookup, re-print and customer receipt</p>
              </div>
              {isPosEnabled && (
                <button
                  onClick={() => handleNavigate('pos')}
                  className="px-3 py-1.5 bg-indigo-600 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 hover:bg-indigo-700"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>New Sale</span>
                </button>
              )}
            </div>

            {mySalesToday.length === 0 ? (
              <div className="text-center py-10 text-slate-400 space-y-2">
                <Store className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-xs">No sales billed during this shift yet. Open POS to begin!</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold">
                      <th className="pb-2">Invoice #</th>
                      <th className="pb-2">Customer</th>
                      <th className="pb-2">Payment</th>
                      <th className="pb-2 text-right">Items</th>
                      <th className="pb-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                    {mySalesToday.slice(0, 5).map((sale) => {
                      const paySummary = (() => {
                        const parts = [];
                        if ((sale.payments?.cash || 0) > 0) parts.push('Cash');
                        if ((sale.payments?.card || 0) > 0) parts.push('Card');
                        if ((sale.payments?.upiOnline || 0) > 0) parts.push('UPI');
                        if ((sale.payments?.creditHandExchange || 0) > 0) parts.push('Credit');
                        if ((sale.payments?.cheque || 0) > 0) parts.push('Cheque');
                        return parts.length > 0 ? parts.join(' + ') : (sale.paymentStatus || 'Paid');
                      })();

                      return (
                        <tr key={sale.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 font-bold text-indigo-600 dark:text-indigo-400">
                            {sale.invoiceNumber || sale.id}
                          </td>
                          <td className="py-2.5 font-sans text-slate-800 dark:text-slate-200">
                            {sale.customerName || 'Walk-in Customer'}
                          </td>
                          <td className="py-2.5 uppercase text-[10px] text-indigo-600 dark:text-indigo-400 font-bold font-sans">
                            {paySummary}
                          </td>
                          <td className="py-2.5 text-right font-sans text-slate-600">
                            {sale.items.length}
                          </td>
                          <td className="py-2.5 text-right font-bold text-slate-900 dark:text-white">
                            {currency}
                            {(sale.grandTotal || 0).toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Cashier Quick Shortcuts */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">Cashier Terminal Tools</h3>
            <div className="space-y-2.5">
              {isDayClosingEnabled && (
                <button
                  onClick={() => handleNavigate('day_closing')}
                  className="w-full p-3 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100 border border-violet-200 dark:border-violet-800 rounded-xl text-left flex items-center justify-between cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <FileSpreadsheet className="w-4 h-4 text-violet-600" />
                    <div>
                      <div className="font-bold text-xs text-violet-950 dark:text-violet-200">
                        Day Closing & Handover
                      </div>
                      <div className="text-[10px] text-violet-700 dark:text-violet-400">
                        Count drawer cash & denominations
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-violet-400" />
                </button>
              )}

              {isCreditEnabled && (
                <button
                  onClick={() => handleNavigate('credit_ledger')}
                  className="w-full p-3 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800 rounded-xl text-left flex items-center justify-between cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <CreditCard className="w-4 h-4 text-emerald-600" />
                    <div>
                      <div className="font-bold text-xs text-emerald-950 dark:text-emerald-200">
                        Customer Credit Dues
                      </div>
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                        Accept customer payment on balance
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-emerald-400" />
                </button>
              )}

              {isBarcodesEnabled && (
                <button
                  onClick={() => handleNavigate('barcodes')}
                  className="w-full p-3 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 border border-amber-200 dark:border-amber-800 rounded-xl text-left flex items-center justify-between cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Barcode className="w-4 h-4 text-amber-600" />
                    <div>
                      <div className="font-bold text-xs text-amber-950 dark:text-amber-200">
                        Barcode Label Re-print
                      </div>
                      <div className="text-[10px] text-amber-700 dark:text-amber-400">
                        Tag replacement for damaged bolt labels
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-amber-400" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. ACCOUNTANT SPECIFIC WORKSPACE */}
      {canViewRoleWorkspace && userRole === 'accountant' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">
              Financial Reconciliation Summary
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400">Cash Receipts Today</span>
                <div className="text-base font-black text-slate-900 dark:text-white font-mono">
                  {currency}
                  {todaySales
                    .reduce((a, b) => a + (b.payments?.cash || 0), 0)
                    .toFixed(2)}
                </div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400">Card & UPI Digital</span>
                <div className="text-base font-black text-slate-900 dark:text-white font-mono">
                  {currency}
                  {todaySales
                    .reduce(
                      (a, b) =>
                        a +
                        (b.payments?.card || 0) +
                        (b.payments?.upiOnline || 0) +
                        (b.payments?.cheque || 0),
                      0
                    )
                    .toFixed(2)}
                </div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400">Total Billed Credit</span>
                <div className="text-base font-black text-rose-600 font-mono">
                  {currency}
                  {todaySales
                    .reduce((a, b) => a + (b.payments?.creditHandExchange || 0), 0)
                    .toFixed(2)}
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between">
              <span className="text-xs text-slate-500">Need complete ledger journals or trial balance?</span>
              {isAccountingEnabled && (
                <button
                  onClick={() => handleNavigate('accounting')}
                  className="px-3.5 py-2 bg-cyan-700 hover:bg-cyan-800 text-white font-bold rounded-lg text-xs flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Open Accounting Ledgers</span>
                </button>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">Quick Financial Links</h3>
            <div className="space-y-2">
              {isCreditEnabled && (
                <button
                  onClick={() => handleNavigate('credit_ledger')}
                  className="w-full p-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg text-left text-xs font-semibold text-slate-800 flex items-center justify-between"
                >
                  <span>Customer Credit Aging</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
              {isVendorsEnabled && (
                <button
                  onClick={() => handleNavigate('vendors')}
                  className="w-full p-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg text-left text-xs font-semibold text-slate-800 flex items-center justify-between"
                >
                  <span>Vendor Outstanding Payables</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
              {isReportsEnabled && (
                <button
                  onClick={() => handleNavigate('reports')}
                  className="w-full p-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg text-left text-xs font-semibold text-slate-800 flex items-center justify-between"
                >
                  <span>Sales & Tax Reports (GST)</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. TAILOR MASTER SPECIFIC WORKSPACE */}
      {canViewRoleWorkspace && userRole === 'tailor_master' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                Active Stitching & Tailoring Orders Queue
              </h3>
              <p className="text-xs text-slate-500">Customer garments currently assigned to workshop</p>
            </div>
            {isTailoringEnabled && (
              <button
                onClick={() => handleNavigate('tailoring')}
                className="px-3.5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Manage All Tailoring Orders</span>
              </button>
            )}
          </div>

          {activeTailoringJobs.length === 0 ? (
            <div className="text-center py-8 text-slate-400">
              <Scissors className="w-8 h-8 mx-auto text-slate-300 mb-2" />
              <p className="text-xs">No pending stitching jobs in the queue.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {activeTailoringJobs.slice(0, 6).map((job) => (
                <div
                  key={job.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-orange-600 font-mono">{job.orderNumber}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-amber-100 text-amber-800">
                      {job.status}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {job.customerName}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Garment: <strong className="text-slate-700">{job.garmentType}</strong>
                  </div>
                  <div className="text-[10px] text-slate-400">Due: {job.trialDate || job.deliveryDate || 'Flexible'}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. CUTTING MASTER SPECIFIC WORKSPACE */}
      {canViewRoleWorkspace && userRole === 'cutting_master' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                Bolt Cutting & Remnants Clearance Hub
              </h3>
              <p className="text-xs text-slate-500">
                Wastage reduction, cut-piece pricing & bolt roll balance
              </p>
            </div>
            {isRemnantsEnabled && (
              <button
                onClick={() => handleNavigate('remnants')}
                className="px-3.5 py-2 bg-pink-600 hover:bg-pink-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Open Remnants Hub</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-pink-50/60 dark:bg-pink-950/20 border border-pink-200 dark:border-pink-900 rounded-xl space-y-1">
              <span className="text-xs font-bold text-pink-900 dark:text-pink-300">Active Remnants</span>
              <div className="text-2xl font-black text-pink-950 dark:text-white font-mono">
                {activeRemnants.length} Pieces
              </div>
              <p className="text-[11px] text-pink-700 dark:text-pink-400">
                Ready for discount clearance on sales counter
              </p>
            </div>
            <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 rounded-xl space-y-1">
              <span className="text-xs font-bold text-amber-900 dark:text-amber-300">Low Bolt Ends</span>
              <div className="text-2xl font-black text-amber-950 dark:text-white font-mono">
                {lowStockFabrics.length} Rolls
              </div>
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                Rolls under 10 meters needing clearance tag
              </p>
            </div>
            {isBarcodesEnabled && (
              <div className="p-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl space-y-1">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Barcode Tag Station</span>
                <div className="text-2xl font-black text-slate-900 dark:text-white font-mono">
                  Code128
                </div>
                <button
                  onClick={() => handleNavigate('barcodes')}
                  className="text-xs text-indigo-600 font-bold hover:underline"
                >
                  Print Bolt Hangtags →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. AUDITOR COMPLIANCE WORKSPACE */}
      {canViewRoleWorkspace && userRole === 'auditor' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  Forensic Audit Trail & Sensitive Operations
                </h3>
                <p className="text-xs text-slate-500">Real-time ledger edits, voids, returns, and role events</p>
              </div>
              {isActivityLogsEnabled && checkPermission('canViewAuditLogs') && (
                <button
                  onClick={() => setShowAuditModal(true)}
                  className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  <span>Open Full Audit Log</span>
                </button>
              )}
            </div>

            {(activityLogs || []).length === 0 ? (
              <div className="text-center py-8 text-slate-400 text-xs">
                No audit events logged yet.
              </div>
            ) : (
              <div className="space-y-2">
                {(activityLogs || []).slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-slate-100 truncate">{log.summary}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {log.operatorName} &bull; {new Date(log.timestamp).toLocaleString()}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold shrink-0 ${
                        log.isDeletedAction
                          ? 'bg-rose-100 text-rose-800'
                          : log.isEditedAction
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {log.actionType.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">Compliance Inspection Shortcuts</h3>
            <div className="space-y-2">
              {isReportsEnabled && isTabAllowedForUser('reports') && (
                <button
                  onClick={() => handleNavigate('reports')}
                  className="w-full p-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg text-left text-xs font-semibold text-slate-800 flex items-center justify-between cursor-pointer"
                >
                  <span>Sales & GST Verification</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
              {isAnalyseEnabled && isTabAllowedForUser('analyse') && (
                <button
                  onClick={() => handleNavigate('analyse')}
                  className="w-full p-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg text-left text-xs font-semibold text-slate-800 flex items-center justify-between cursor-pointer"
                >
                  <span>True Profit & Margin Analytics</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
              {isDayClosingEnabled && isTabAllowedForUser('day_closing') && (
                <button
                  onClick={() => handleNavigate('day_closing')}
                  className="w-full p-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg text-left text-xs font-semibold text-slate-800 flex items-center justify-between cursor-pointer"
                >
                  <span>Z-Report & Cash Variance</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
              {isAccountingEnabled && isTabAllowedForUser('accounting') && (
                <button
                  onClick={() => handleNavigate('accounting')}
                  className="w-full p-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg text-left text-xs font-semibold text-slate-800 flex items-center justify-between cursor-pointer"
                >
                  <span>Accounting & Cheque Ledger</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. WHOLESALE MANAGER WORKSPACE */}
      {canViewRoleWorkspace && userRole === 'wholesale_manager' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                B2B Wholesale Orders & Dispatch Pipeline
              </h3>
              <p className="text-xs text-slate-500">Bulk textile consignments, transporter waybills & buyer status</p>
            </div>
            {isWholesaleEnabled && isTabAllowedForUser('wholesale') && (
              <button
                onClick={() => handleNavigate('wholesale')}
                className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>Manage Wholesale Desk</span>
              </button>
            )}
          </div>

          {(wholesaleOrders || []).length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-xs">
              No wholesale consignments recorded yet. Open Wholesale Desk to book an order.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(wholesaleOrders || []).slice(0, 6).map((wo) => (
                <div
                  key={wo.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-teal-700 dark:text-teal-400">{wo.orderNumber}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase bg-teal-100 text-teal-800">
                      {wo.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-white">{wo.companyName || wo.buyerName}</div>
                  <div className="text-[11px] text-slate-500">
                    {wo.destinationCity} &bull; <strong className="font-mono">{currency}{(wo.totalAmount || 0).toLocaleString()}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 7. INVENTORY MANAGER WORKSPACE */}
      {canViewRoleWorkspace && userRole === 'inventory_manager' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                Replenishment Alerts & Inward Procurement
              </h3>
              <p className="text-xs text-slate-500">Low/depleted bolts requiring restocking, PO intake, or barcode tags</p>
            </div>
            {isPoEnabled && isTabAllowedForUser('purchase_orders') && (
              <button
                onClick={() => handleNavigate('purchase_orders')}
                className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <FileCheck className="w-3.5 h-3.5" />
                <span>Inward PO / GRN ({(inwardPurchaseOrders || []).length})</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 rounded-xl space-y-1">
              <span className="text-xs font-bold text-amber-900 dark:text-amber-300">Low Stock Bolts (&le;10m)</span>
              <div className="text-2xl font-black text-amber-950 dark:text-white font-mono">{lowStockFabrics.length}</div>
              <p className="text-[11px] text-amber-700 dark:text-amber-400">Schedule mill reorder or inter-branch transfer</p>
            </div>
            <div className="p-4 bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 rounded-xl space-y-1">
              <span className="text-xs font-bold text-rose-900 dark:text-rose-300">Depleted SKUs</span>
              <div className="text-2xl font-black text-rose-950 dark:text-white font-mono">{outOfStockFabrics.length}</div>
              <p className="text-[11px] text-rose-700 dark:text-rose-400">Zero available stock across branches</p>
            </div>
            <div className="p-4 bg-indigo-50/70 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900 rounded-xl space-y-1">
              <span className="text-xs font-bold text-indigo-900 dark:text-indigo-300">Total Active Catalog</span>
              <div className="text-2xl font-black text-indigo-950 dark:text-white font-mono">{fabrics.length} SKUs</div>
              <p className="text-[11px] text-indigo-700 dark:text-indigo-400">Synced across {locations.length} branch locations</p>
            </div>
          </div>
        </div>
      )}

      {/* WEBSITE VISITOR & PRODUCT ACTIVITY ANALYTICS */}
      {canViewWebsiteAnalytics &&
        (userRole === 'super_admin' ||
          userRole === 'branch_admin' ||
          userRole === 'store_manager' ||
          userRole === 'auditor' ||
          userRole === 'accountant' ||
          checkPermission('canAccessStorefront') ||
          checkPermission('canViewReports') ||
          checkModuleFeature('dashboard', 'website_analytics')) && (
          <WebsiteAnalyticsSection
            sessions={storefrontSessions || []}
            fabrics={fabrics}
            currency={currency}
            canClearAnalytics={userRole === 'super_admin' || userRole === 'branch_admin'}
            onClearAnalytics={clearStorefrontAnalytics}
            onOpenStorefront={() => handleNavigate('storefront')}
          />
        )}

      {/* 8. GENERAL MODULE ACCESS GRID FOR ALL ROLES (Toggled-off modules completely hidden) */}
      {dashVis.showModuleDirectory && (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">
              Operational Modules & Feature Directory
            </h3>
            <p className="text-xs text-slate-500">
              Active system modules permitted for your profile
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Current Operator: @{activeUser.username}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
          {[
            { tab: 'pos' as ActiveTab, label: 'POS Billing', sub: 'Retail Invoicing', enabled: isPosEnabled, icon: Store, color: 'text-indigo-600' },
            { tab: 'inventory' as ActiveTab, label: 'Fabric Catalog', sub: `${fabrics.length} Rolls`, enabled: isInventoryEnabled, icon: Layers, color: 'text-teal-600' },
            { tab: 'barcodes' as ActiveTab, label: 'Barcode Tags', sub: 'Label Designer', enabled: isBarcodesEnabled, icon: Barcode, color: 'text-amber-500' },
            { tab: 'remnants' as ActiveTab, label: 'Remnants', sub: 'Cut-Pieces Hub', enabled: isRemnantsEnabled, icon: Scissors, color: 'text-pink-500' },
            { tab: 'tailoring' as ActiveTab, label: 'Tailoring', sub: `${activeTailoringJobs.length} Jobs`, enabled: isTailoringEnabled, icon: Scissors, color: 'text-orange-500' },
            { tab: 'transfers' as ActiveTab, label: 'Branch Transfers', sub: 'STN Dispatch', enabled: isTransfersEnabled, icon: Truck, color: 'text-teal-600' },
            { tab: 'vendors' as ActiveTab, label: 'Vendors & Mills', sub: `${suppliers.length} Parties`, enabled: isVendorsEnabled, icon: Building2, color: 'text-slate-700 dark:text-slate-300' },
            { tab: 'purchase_orders' as ActiveTab, label: 'Inward PO / GRN', sub: `${(inwardPurchaseOrders || []).length} Receipts`, enabled: isPoEnabled, icon: FileCheck, color: 'text-sky-600' },
            { tab: 'accounting' as ActiveTab, label: 'Accounting', sub: 'General Ledger', enabled: isAccountingEnabled, icon: FileSpreadsheet, color: 'text-cyan-700' },
            { tab: 'credit_ledger' as ActiveTab, label: 'Credit Ledger', sub: 'Receivables', enabled: isCreditEnabled, icon: CreditCard, color: 'text-emerald-600' },
            { tab: 'day_closing' as ActiveTab, label: 'Day Closing', sub: 'Z-Report Shift', enabled: isDayClosingEnabled, icon: FileSpreadsheet, color: 'text-violet-600' },
            { tab: 'wholesale' as ActiveTab, label: 'Wholesale B2B', sub: `${(wholesaleOrders || []).length} Orders`, enabled: isWholesaleEnabled, icon: Truck, color: 'text-blue-600' },
            { tab: 'reports' as ActiveTab, label: 'Sales Reports', sub: 'Tax & GST', enabled: isReportsEnabled, icon: BarChart3, color: 'text-indigo-500' },
            { tab: 'analyse' as ActiveTab, label: 'Enterprise BI', sub: 'Deep Analytics', enabled: isAnalyseEnabled, icon: TrendingUp, color: 'text-amber-500' },
            { tab: 'storefront' as ActiveTab, label: 'Web Storefront', sub: 'Public Catalog', enabled: isStorefrontEnabled, icon: Globe, color: 'text-cyan-600' },
            { tab: 'settings' as ActiveTab, label: 'Settings', sub: 'Modules & Roles', enabled: isTabAllowedForUser('settings'), icon: Settings, color: 'text-purple-600' },
          ]
            .filter((mod) => mod.enabled)
            .map((mod) => {
            const IconComp = mod.icon;
            const rolePermitted = isTabAllowedForUser(mod.tab);

            return (
              <button
                key={mod.tab}
                onClick={() => handleNavigate(mod.tab)}
                className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between h-28 ${
                  rolePermitted
                    ? 'bg-slate-50 dark:bg-slate-800/60 hover:bg-indigo-50/50 hover:border-indigo-300 border-slate-200 dark:border-slate-700 cursor-pointer'
                    : 'bg-slate-50/60 dark:bg-slate-800/30 opacity-75 border-slate-200 dark:border-slate-800 hover:border-amber-300 cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <IconComp className={`w-4 h-4 ${rolePermitted ? mod.color : 'text-slate-400'}`} />
                  {!rolePermitted ? (
                    <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-amber-100 text-amber-800 inline-flex items-center gap-0.5">
                      <Lock className="w-2.5 h-2.5" />
                      <span>LOCKED</span>
                    </span>
                  ) : (
                    <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-emerald-100 text-emerald-800">
                      ACTIVE
                    </span>
                  )}
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-white truncate">{mod.label}</div>
                  <div className="text-[10px] text-slate-500 truncate">{mod.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
      )}

      </>
      )}

      {/* Direct Audit Logs Modal (Accessible from Auditor Compliance Station) */}
      <ActivityLogsModal isOpen={showAuditModal} onClose={() => setShowAuditModal(false)} />
    </div>
  );
};
