import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { getOrgNameFontCssStyle } from '../utils/customFontManager';
import { safeImageSrc } from '../utils/imageUtils';
import { SYSTEM_MONOGRAM, SYSTEM_NAME, SYSTEM_VERSION, getOrgHeaderDisplay } from '../utils/systemBrand';
import {
  Store,
  ShoppingCart,
  Layers,
  Banknote,
  Truck,
  Globe,
  MessageSquare,
  BarChart3,
  TrendingUp,
  MapPin,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Sparkles,
  Building2,
  Settings,
  Barcode,
  ShieldCheck,
  UserCheck,
  EyeOff,
  Lock,
  Unlock,
  KeyRound,
  X,
  AlertTriangle,
  LogOut,
  FileText,
  ListChecks,
  Scissors,
  CreditCard,
  FileCheck,
  FileSpreadsheet,
  Sun,
  Moon,
  Monitor,
  Menu,
  LayoutDashboard,
  Database,
  Clock,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import { RolePermissions, StaffUser, ActiveTab } from '../types';
import { BillTrackingModal } from './pos/BillTrackingModal';
import { ActivityLogsModal } from './activity/ActivityLogsModal';
import { NavbarKpiBar } from './navbar/NavbarKpiBar';
import { MobileNavDrawer } from './navbar/MobileNavDrawer';
import { OfflineStatusIndicator } from './common/OfflineStatusIndicator';
import { SETTINGS_TAB_CATALOG } from '../data/moduleFeatures';

export type { ActiveTab };

interface NavbarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  onNavigateToWebsite?: () => void;
}

export const TAB_PERMISSIONS_MAP: Record<ActiveTab, keyof RolePermissions | null> = {
  dashboard: null,
  pos: 'canAccessPos',
  inventory: 'canManageInventory',
  barcodes: 'canPrintBarcodes',
  remnants: 'canManageRemnants',
  credit_ledger: 'canManageCustomerCredit',
  purchase_orders: 'canManageInwardPO',
  tailoring: 'canManageTailoring',
  day_closing: 'canAccessDayClosing',
  transfers: 'canTransferStock',
  vendors: 'canManageVendors',
  accounting: 'canAccessAccounting',
  wholesale: 'canManageWholesale',
  storefront: 'canAccessStorefront',
  whatsapp: 'canAccessPos',
  reports: 'canViewReports',
  analyse: 'canViewReports',
  settings: 'canManageSettings',
};

export const Navbar: React.FC<NavbarProps> = ({ activeTab, setActiveTab, onNavigateToWebsite }) => {
  const {
    locations,
    currentLocation,
    setCurrentLocationId,
    cart,
    whatsAppNotifications,
    storeSettings,
    updateStoreSettings,
    currentUser,
    staffUsers,
    switchUser,
    logout,
    checkPermission,
    checkModuleFeature,
    isDummyAdminActive,
    dummyPendingApprovals = [],
    approveDummyChange,
    rejectDummyChange,
    approveAllDummyChanges,
    rejectAllDummyChanges,
  } = useApp();

  const [deniedTabMeta, setDeniedTabMeta] = useState<{ tab: ActiveTab; label: string } | null>(null);
  const [showBillTrackingModal, setShowBillTrackingModal] = useState(false);
  const [showActivityLogsModal, setShowActivityLogsModal] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showOperatorDropdown, setShowOperatorDropdown] = useState(false);
  const [showDummyApprovalsModal, setShowDummyApprovalsModal] = useState(false);
  const [switchingTargetUser, setSwitchingTargetUser] = useState<StaffUser | null>(null);
  const [switchPinInput, setSwitchPinInput] = useState('');
  const [switchPinError, setSwitchPinError] = useState<string | null>(null);

  const pendingApprovalsList = useMemo(
    () => (dummyPendingApprovals || []).filter((a) => a.status === 'pending'),
    [dummyPendingApprovals]
  );

  // Role-based User Switcher Filtering:
  // - superadmin (or dummy admin acting as superadmin): all users
  // - manager (branch_admin / store_manager): only branch managers / staff under their branch management
  // - others (cashier, accountant, cutting_master, tailor_master, auditor, staff, etc.): no one
  const switchableUsers = useMemo(() => {
    if (currentUser.role === 'super_admin' || isDummyAdminActive) {
      return staffUsers;
    }
    if (currentUser.role === 'branch_admin' || currentUser.role === 'store_manager') {
      return staffUsers.filter((u) => {
        if (u.role === 'super_admin' || u.isDummyAdmin) return false;
        if (!currentUser.assignedLocationId || currentUser.assignedLocationId === 'all') return true;
        return u.assignedLocationId === currentUser.assignedLocationId;
      });
    }
    return [];
  }, [staffUsers, currentUser, isDummyAdminActive]);

  const canSwitchUsers = switchableUsers.length > 0;
  const isTrueSuperAdmin =
    currentUser.role === 'super_admin' && !isDummyAdminActive && !currentUser.isDummyAdmin && !currentUser.isStaged;

  // Sidewards Scrollable Navigation State & Handlers
  const navScrollRef = useRef<HTMLElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkScrollability = () => {
    const el = navScrollRef.current;
    if (el) {
      setCanScrollLeft(el.scrollLeft > 6);
      setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 6);
    }
  };

  useEffect(() => {
    const el = navScrollRef.current;
    if (!el) return;
    checkScrollability();
    el.addEventListener('scroll', checkScrollability, { passive: true });
    window.addEventListener('resize', checkScrollability);

    // Also support horizontal scrolling with mouse wheel
    const handleWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      el.removeEventListener('scroll', checkScrollability);
      window.removeEventListener('resize', checkScrollability);
      el.removeEventListener('wheel', handleWheel);
    };
  }, []);

  const scrollNav = (direction: 'left' | 'right') => {
    const el = navScrollRef.current;
    if (el) {
      const scrollAmount = direction === 'left' ? -240 : 240;
      el.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  const cartItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const unreadAlerts = whatsAppNotifications.length;

  const hasAnySettingsSubTab =
    checkPermission('canManageSettings') ||
    checkModuleFeature('settings', 'toggle_feature_modules') ||
    checkModuleFeature('settings', 'rbac_staff') ||
    (Array.isArray(currentUser.allowedSettingsTabs) && currentUser.allowedSettingsTabs.length > 0) ||
    SETTINGS_TAB_CATALOG.some((t) => checkModuleFeature('settings', `tab_${t.key}`));

  // Check if a tab is permitted for the active user based on allowedModules and role permissions
  const isTabPermitted = (tab: ActiveTab): boolean => {
    if (tab === 'dashboard') return true;
    if (Array.isArray(currentUser.allowedModules)) {
      if (!currentUser.allowedModules.includes(tab)) return false;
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

  const handleTabClick = (tab: ActiveTab, label: string) => {
    // Check if user has specific allowedModules override (including empty array [])
    if (tab !== 'dashboard' && Array.isArray(currentUser.allowedModules)) {
      if (!currentUser.allowedModules.includes(tab)) {
        setDeniedTabMeta({ tab, label });
        return;
      }
    }

    if (tab === 'settings') {
      if (!hasAnySettingsSubTab) {
        setDeniedTabMeta({ tab, label });
        return;
      }
    } else {
      const requiredPerm = TAB_PERMISSIONS_MAP[tab];
      if (requiredPerm) {
        const hasAccess = checkPermission(requiredPerm);
        if (!hasAccess) {
          setDeniedTabMeta({ tab, label });
          return;
        }
      }
    }
    if (tab !== activeTab) {
      setActiveTab(tab);
    }
  };

  const canOpenBillTracking =
    checkPermission('canManageBillTracking') &&
    checkModuleFeature('pos', 'bill_tracking');
  const canOpenAuditLogs =
    checkPermission('canViewAuditLogs') ||
    checkModuleFeature('settings', 'activity_logs_view');

  const handleOpenBillTracking = () => {
    if (!canOpenBillTracking) {
      setDeniedTabMeta({ tab: 'dashboard', label: 'Bill Tracking' });
      return;
    }
    setShowBillTrackingModal(true);
  };

  const handleOpenActivityLogs = () => {
    if (!canOpenAuditLogs) {
      setDeniedTabMeta({ tab: 'dashboard', label: 'Activity & Audit Logs' });
      return;
    }
    setShowActivityLogsModal(true);
  };

  // Branch switching is accessible to Super Admin and Dummy Admin (acting as Super Admin)
  const isSuperAdmin = currentUser.role === 'super_admin' || isDummyAdminActive;

  // Feature Modules conditional visibility
  const featureModules = storeSettings.featureModules;
  const isPosEnabled = featureModules ? featureModules.enablePos !== false : true;
  const isInventoryEnabled = featureModules ? featureModules.enableInventory !== false : true;
  const isBarcodesEnabled = featureModules ? featureModules.enableBarcodes !== false : true;
  const isRemnantsEnabled = featureModules ? featureModules.enableRemnants !== false : true;
  const isTailoringEnabled = featureModules ? featureModules.enableTailoring !== false : true;
  const isTransfersEnabled = featureModules
    ? featureModules.enableBranchTransfers !== false && (featureModules as any).enableStockTransfers !== false
    : true;
  const isVendorsEnabled = featureModules ? featureModules.enableVendors !== false : true;
  const isPoEnabled = featureModules
    ? featureModules.enablePurchaseOrders !== false && (featureModules as any).enableInwardPO !== false
    : true;
  const isAccountingEnabled = featureModules ? featureModules.enableAccounting !== false : true;
  const isCreditEnabled = featureModules ? featureModules.enableCustomerCredit !== false : true;
  const isDayClosingEnabled = featureModules ? featureModules.enableDayClosingZReport !== false : true;
  const isWholesaleEnabled = featureModules ? featureModules.enableWholesale !== false : true;
  const isReportsEnabled = featureModules ? featureModules.enableReports !== false : true;
  const isAnalyseEnabled = featureModules ? featureModules.enableAnalyse !== false : true;
  const isStorefrontEnabled = featureModules ? featureModules.enableStorefront !== false : true;
  const isWhatsappEnabled = featureModules ? featureModules.enableWhatsapp !== false : true;
  const isActivityLogsEnabled = featureModules ? featureModules.enableActivityLogs !== false : true;

  return (
    <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-40 shadow-xs select-none">
      <div className="w-full px-2 sm:px-4 py-2 flex items-center justify-between gap-2 sm:gap-4 md:flex-wrap md:gap-y-1.5">
        {/* Brand & Logo (Left) */}
        <div className="flex items-center gap-2 shrink-0">
          {safeImageSrc(storeSettings.dashboardLogoUrl) ? (
            <img
              src={safeImageSrc(storeSettings.dashboardLogoUrl)}
              alt="Dashboard Logo"
              className="h-8 max-w-[120px] object-contain rounded bg-white/10 p-0.5"
            />
          ) : (
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-indigo-500 rounded flex items-center justify-center font-bold text-white text-xs sm:text-sm tracking-tighter shadow-xs">
              {SYSTEM_MONOGRAM}
            </div>
          )}
          <div>
            <div className="flex items-center gap-1.5">
              {(() => {
                const { orgLabel, hasCustomOrg } = getOrgHeaderDisplay(storeSettings.businessName);
                return (
                  <>
                    <span
                      className="font-semibold text-sm sm:text-base tracking-tight text-white whitespace-nowrap max-w-[160px] sm:max-w-[220px] truncate"
                      style={getOrgNameFontCssStyle(storeSettings, { includeSize: false })}
                      title={orgLabel}
                    >
                      {orgLabel}
                    </span>
                    <span
                      className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 inline-flex items-center gap-1 tracking-wider shrink-0"
                      title={`${SYSTEM_NAME} System (${SYSTEM_VERSION})`}
                    >
                      {hasCustomOrg && <span>{SYSTEM_NAME}</span>}
                      <span className={hasCustomOrg ? 'hidden sm:inline opacity-75 font-normal' : ''}>
                        {SYSTEM_VERSION}
                      </span>
                    </span>
                  </>
                );
              })()}
              <button
                type="button"
                onClick={() => handleTabClick('settings', 'System Settings')}
                title={`Active Database: ${(storeSettings.databaseConfig?.activeProvider || 'firestore').toUpperCase()} (Click to open Database Settings)`}
                className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hidden sm:inline-flex items-center gap-1 hover:bg-emerald-500/30 transition-colors cursor-pointer"
              >
                <Database className="w-2.5 h-2.5" />
                <span className="uppercase">{storeSettings.databaseConfig?.activeProvider || 'firestore'}</span>
              </button>
            </div>
          </div>

          {/* Mobile Hamburger Menu Toggle (Visible on md and smaller) */}
          <button
            type="button"
            onClick={() => setShowMobileMenu(true)}
            className="md:hidden p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer border border-slate-700/60 flex items-center justify-center ml-1"
            title="Open Mobile Navigation Menu"
            aria-label="Open Mobile Navigation Menu"
          >
            <Menu className="w-4 h-4 text-indigo-400" />
          </button>
        </div>

        {/* Center: Sidewards Scrollable Navigation (Tablet & Desktop only; on mobile, sleek bottom bar & drawer are used) */}
        <div className="hidden md:flex flex-1 min-w-0 relative items-center group md:order-3 md:basis-full md:w-full md:border-t md:border-slate-800/80 md:pt-1">
          {/* Scroll Left Button */}
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollNav('left')}
              className="absolute left-0 z-20 h-7 w-6 flex items-center justify-center rounded-r-md bg-slate-900/95 hover:bg-slate-800 text-slate-300 hover:text-white border-y border-r border-slate-700 shadow-md backdrop-blur-xs transition-colors cursor-pointer"
              title="Scroll navigation left"
              aria-label="Scroll navigation left"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Nav Tabs with Access Matrix Protection - Horizontal Sidewards Scrollable */}
          <nav
            ref={navScrollRef}
            className="w-full flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap scroll-smooth py-1 px-1 text-xs scrollbar-thin scrollbar-thumb-slate-700/80 hover:scrollbar-thumb-slate-600 scrollbar-track-transparent"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {/* Role-Specific Executive & Operations Dashboard */}
            <button
              id="nav-dashboard"
              onClick={() => handleTabClick('dashboard', 'Role Dashboard')}
              className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTab === 'dashboard'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-indigo-400" />
              <span>DASHBOARD</span>
            </button>

            {isPosEnabled && (
              <button
                onClick={() => handleTabClick('pos', 'POS Terminal')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'pos'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Store className="w-3.5 h-3.5" />
                <span>POS TERMINAL</span>
                {!isTabPermitted('pos') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
                {cartItemCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded bg-white text-slate-900 text-[10px] font-mono font-bold">
                    {cartItemCount}m
                  </span>
                )}
              </button>
            )}

            {isInventoryEnabled && (
              <button
                onClick={() => handleTabClick('inventory', 'Inventory')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'inventory'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>INVENTORY</span>
                {!isTabPermitted('inventory') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isBarcodesEnabled && (
              <button
                id="nav-barcodes"
                onClick={() => handleTabClick('barcodes', 'Barcode Tag Center')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'barcodes'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Barcode className="w-3.5 h-3.5 text-amber-400" />
                <span>BARCODES</span>
                {!isTabPermitted('barcodes') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Modular Operational Feature: Fabric Remnants & Cut-Pieces */}
            {isRemnantsEnabled && (
              <button
                id="nav-remnants"
                onClick={() => handleTabClick('remnants', 'Fabric Remnants')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'remnants'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
                title="Cut-piece clearance & bolt end management"
              >
                <Scissors className="w-3.5 h-3.5 text-pink-400" />
                <span>REMNANTS</span>
                {!isTabPermitted('remnants') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Modular Operational Feature: Custom Tailoring & Alteration Tracker */}
            {isTailoringEnabled && (
              <button
                id="nav-tailoring"
                onClick={() => handleTabClick('tailoring', 'Tailoring & Alterations')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'tailoring'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
                title="Tailoring, measurement cards & stitching job tracker"
              >
                <Scissors className="w-3.5 h-3.5 text-amber-300" />
                <span>TAILORING</span>
                {!isTabPermitted('tailoring') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Modular Operational Feature: Inter-Branch Stock Transfers */}
            {isTransfersEnabled && (
              <button
                id="nav-transfers"
                onClick={() => handleTabClick('transfers', 'Stock Transfers')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'transfers'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
                title="Inter-branch stock transfer notes (STN)"
              >
                <Truck className="w-3.5 h-3.5 text-teal-400" />
                <span>TRANSFERS</span>
                {!isTabPermitted('transfers') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isVendorsEnabled && (
              <button
                id="nav-vendors"
                onClick={() => handleTabClick('vendors', 'Vendor Management')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'vendors'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>VENDORS</span>
                {!isTabPermitted('vendors') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Modular Operational Feature: Inward Purchase Orders & Delivery Notes */}
            {isPoEnabled && (
              <button
                id="nav-purchase-orders"
                onClick={() => handleTabClick('purchase_orders', 'Inward PO & Deliveries')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'purchase_orders'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
                title="Purchase orders, goods receipt notes (GRN) & mill deliveries"
              >
                <FileCheck className="w-3.5 h-3.5 text-sky-400" />
                <span>INWARD PO</span>
                {!isTabPermitted('purchase_orders') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isAccountingEnabled && (
              <button
                onClick={() => handleTabClick('accounting', 'Accounting & Ledgers')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'accounting'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>ACCOUNTING</span>
                {!isTabPermitted('accounting') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Modular Operational Feature: Customer Credit Ledger */}
            {isCreditEnabled && (
              <button
                id="nav-credit-ledger"
                onClick={() => handleTabClick('credit_ledger', 'Customer Credit Ledger')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'credit_ledger'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
                title="Customer credit accounts, aging ledgers & payment collection reminders"
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
                <span>CREDIT LEDGER</span>
                {!isTabPermitted('credit_ledger') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Modular Operational Feature: Day Closing Cash & Denomination Register */}
            {isDayClosingEnabled && (
              <button
                id="nav-day-closing"
                onClick={() => handleTabClick('day_closing', 'Day Closing & Cash Register')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'day_closing'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
                title="Cashier shift handover, currency denominations & Z-Report"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-violet-400" />
                <span>DAY CLOSING</span>
                {!isTabPermitted('day_closing') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isWholesaleEnabled && (
              <button
                onClick={() => handleTabClick('wholesale', 'Wholesale & SCM')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'wholesale'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>WHOLESALE & SCM</span>
                {!isTabPermitted('wholesale') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isReportsEnabled && (
              <button
                onClick={() => handleTabClick('reports', 'Reports & Analytics')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'reports'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>REPORTS</span>
                {!isTabPermitted('reports') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isAnalyseEnabled && (
              <button
                id="nav-analyse"
                onClick={() => handleTabClick('analyse', 'Enterprise Analysis')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'analyse'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
                <span>ANALYSE</span>
                {!isTabPermitted('analyse') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Navbar Direct Access: Bill Tracking */}
            {isPosEnabled && (
              <button
                onClick={handleOpenBillTracking}
                className="px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap text-sky-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                title="Search bills by branchcodeyymmddxxx, add custom notes, view audit timeline"
              >
                <FileText className="w-3.5 h-3.5 text-sky-400" />
                <span>BILL TRACKING</span>
                {!canOpenBillTracking && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {/* Navbar Direct Access: Activity Logs */}
            {isActivityLogsEnabled && (
              <button
                onClick={handleOpenActivityLogs}
                className="px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap text-purple-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                title="View system activity audit trail & shift events"
              >
                <ListChecks className="w-3.5 h-3.5 text-purple-400" />
                <span>LOGS</span>
                {!canOpenAuditLogs && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isStorefrontEnabled && (
              <button
                onClick={() => handleTabClick('storefront', 'Web Storefront')}
                className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  activeTab === 'storefront'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-indigo-300 hover:bg-slate-800 hover:text-indigo-200'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>WEB STORE</span>
                {!isTabPermitted('storefront') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
              </button>
            )}

            {isWhatsappEnabled && (
              <button
                onClick={() => handleTabClick('whatsapp', 'WhatsApp Center')}
                className="px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap text-emerald-400 hover:bg-slate-800 hover:text-emerald-300"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>WHATSAPP</span>
                {!isTabPermitted('whatsapp') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
                {unreadAlerts > 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                )}
              </button>
            )}

            <button
              id="nav-settings"
              onClick={() => handleTabClick('settings', 'System Settings')}
              className={`px-2.5 py-1.5 rounded-md font-semibold tracking-tight text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTab === 'settings'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>SETTINGS</span>
              {!isTabPermitted('settings') && <Lock className="w-2.5 h-2.5 text-amber-300 ml-0.5 opacity-80" />}
            </button>
          </nav>

          {/* Scroll Right Button */}
          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollNav('right')}
              className="absolute right-0 z-20 h-7 w-6 flex items-center justify-center rounded-l-md bg-slate-900/95 hover:bg-slate-800 text-slate-300 hover:text-white border-y border-l border-slate-700 shadow-md backdrop-blur-xs transition-colors cursor-pointer"
              title="Scroll navigation right"
              aria-label="Scroll navigation right"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Right Section: Desktop & Mobile responsive controls */}
        <div className="flex items-center gap-2 text-xs shrink-0">
          {/* Offline / Storage Status Indicator */}
          <OfflineStatusIndicator />

          {/* Mobile Quick Action Indicators (Visible on < md) */}
          <div className="flex items-center gap-1.5 md:hidden">
            {isPosEnabled && cartItemCount > 0 && (
              <button
                type="button"
                onClick={() => handleTabClick('pos', 'POS Terminal')}
                className="px-2 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                title="Go to POS Cart"
              >
                <Store className="w-3.5 h-3.5 text-emerald-400" />
                <span>{cartItemCount}</span>
              </button>
            )}

            {isWhatsappEnabled && unreadAlerts > 0 && (
              <button
                type="button"
                onClick={() => handleTabClick('whatsapp', 'WhatsApp')}
                className="p-1.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-bold cursor-pointer"
                title="Unread Alerts"
              >
                <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
              </button>
            )}

            {/* Compact Mobile User Avatar Button */}
            <button
              type="button"
              onClick={() => setShowMobileMenu(true)}
              className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-left cursor-pointer"
              title={`Logged in as ${currentUser.name} (${currentUser.role.replace('_', ' ')})`}
            >
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] text-white ${
                  currentUser.role === 'super_admin' || isDummyAdminActive
                    ? 'bg-purple-600'
                    : currentUser.role === 'branch_admin'
                    ? 'bg-indigo-600'
                    : 'bg-emerald-600'
                }`}
              >
                {currentUser.name.charAt(0).toUpperCase()}
              </div>
              <span className="text-[10px] font-mono text-slate-300 uppercase max-w-[50px] truncate">
                {isDummyAdminActive ? 'super' : currentUser.role.split('_')[0]}
              </span>
            </button>
          </div>

          {/* Desktop User Badge & Quick Switcher Dropdown (Hidden on mobile) */}
          <div className="hidden md:flex items-center gap-1.5 relative">
            {isTrueSuperAdmin && pendingApprovalsList.length > 0 && (
              <button
                type="button"
                onClick={() => setShowDummyApprovalsModal(true)}
                title="Review pending Dummy Admin staged changes and dummy users"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold transition-colors cursor-pointer animate-pulse"
              >
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Approvals ({pendingApprovalsList.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (canSwitchUsers) setShowOperatorDropdown(!showOperatorDropdown);
              }}
              title={canSwitchUsers ? 'Click to quickly switch operator or role' : `${currentUser.name} (${currentUser.role.replace('_', ' ')})`}
              className={`flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-left transition-colors ${
                canSwitchUsers ? 'hover:bg-slate-700/80 cursor-pointer' : 'cursor-default opacity-95'
              }`}
            >
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[11px] text-white ${
                  currentUser.role === 'super_admin' || isDummyAdminActive
                    ? 'bg-purple-600'
                    : currentUser.role === 'branch_admin'
                    ? 'bg-indigo-600'
                    : 'bg-emerald-600'
                }`}
              >
                {currentUser.role === 'super_admin' || isDummyAdminActive ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : currentUser.role === 'branch_admin' ? (
                  <Building2 className="w-3.5 h-3.5" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5" />
                )}
              </div>
              <div>
                <div className="text-[11px] font-bold text-white leading-tight flex items-center gap-1">
                  <span>{currentUser.name}</span>
                  {canSwitchUsers && <ChevronDown className="w-3 h-3 text-slate-400" />}
                </div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <span>{isDummyAdminActive ? 'super admin' : currentUser.role.replace('_', ' ')}</span>
                </div>
              </div>
            </button>

            {/* Operator Quick Switcher Popover */}
            {showOperatorDropdown && canSwitchUsers && (
              <div className="absolute top-full right-0 mt-1 w-72 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl py-2 z-50 text-slate-100">
                <div className="px-3 py-1.5 border-b border-slate-800 flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Switch Role / Operator ({switchableUsers.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowOperatorDropdown(false)}
                    className="text-slate-400 hover:text-white p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto py-1 divide-y divide-slate-850">
                  {switchableUsers.map((u) => {
                    const isActive = u.id === currentUser.id;
                    const loc = u.assignedLocationId === 'all'
                      ? 'All Branches'
                      : locations.find((l) => l.id === u.assignedLocationId)?.name || 'Main Showroom';

                    let roleBadgeClass = 'bg-slate-800 text-slate-300 border-slate-700';
                    if (u.role === 'super_admin') roleBadgeClass = 'bg-purple-900/60 text-purple-300 border-purple-700/60';
                    else if (u.role === 'branch_admin') roleBadgeClass = 'bg-indigo-900/60 text-indigo-300 border-indigo-700/60';
                    else if (u.role === 'store_manager') roleBadgeClass = 'bg-blue-900/60 text-blue-300 border-blue-700/60';
                    else if (u.role === 'cashier') roleBadgeClass = 'bg-emerald-900/60 text-emerald-300 border-emerald-700/60';
                    else if (u.role === 'accountant') roleBadgeClass = 'bg-cyan-900/60 text-cyan-300 border-cyan-700/60';
                    else if (u.role === 'wholesale_manager') roleBadgeClass = 'bg-teal-900/60 text-teal-300 border-teal-700/60';
                    else if (u.role === 'inventory_manager') roleBadgeClass = 'bg-amber-900/60 text-amber-300 border-amber-700/60';
                    else if (u.role === 'cutting_master') roleBadgeClass = 'bg-rose-900/60 text-rose-300 border-rose-700/60';
                    else if (u.role === 'tailor_master') roleBadgeClass = 'bg-orange-900/60 text-orange-300 border-orange-700/60';
                    else if (u.role === 'auditor') roleBadgeClass = 'bg-red-900/60 text-red-300 border-red-700/60';

                    return (
                      <button
                        key={u.id}
                        type="button"
                        disabled={!u.active}
                        onClick={async () => {
                          if (!u.active) return;
                          if (u.id === currentUser.id) {
                            setShowOperatorDropdown(false);
                            return;
                          }
                          const ok = await switchUser(u.id);
                          if (!ok) {
                            setSwitchingTargetUser(u);
                            setSwitchPinInput('');
                            setSwitchPinError(null);
                            setShowOperatorDropdown(false);
                          } else {
                            setShowOperatorDropdown(false);
                          }
                        }}
                        title={!u.active ? 'Account disabled: contact administrator to re-enable' : undefined}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                          !u.active
                            ? 'opacity-40 bg-slate-900/40 cursor-not-allowed'
                            : 'hover:bg-slate-800/80 cursor-pointer'
                        } ${
                          isActive ? 'bg-indigo-950/70 border-l-2 border-indigo-500' : ''
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`font-semibold truncate ${isActive ? 'text-indigo-300' : u.active ? 'text-slate-200' : 'text-slate-400 line-through'}`}>
                              {u.name}
                            </span>
                            <span className={`text-[9px] font-mono uppercase px-1.5 py-0.2 rounded border ${roleBadgeClass}`}>
                              {u.role.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 truncate mt-0.5">
                            📍 {loc}
                          </div>
                        </div>
                        {isActive ? (
                          <span className="text-[10px] bg-indigo-500 text-white font-bold px-1.5 py-0.2 rounded-full shrink-0">
                            Current
                          </span>
                        ) : !u.active ? (
                          <span className="text-[9px] bg-rose-950/80 text-rose-300 border border-rose-800/60 font-bold px-1.5 py-0.2 rounded shrink-0">
                            Disabled
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {onNavigateToWebsite && (
              <button
                type="button"
                onClick={onNavigateToWebsite}
                title="View Public Customer Website"
                className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 hover:text-white border border-indigo-500/30 text-xs font-bold transition-colors cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-indigo-400" />
                <span>WEBSITE</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                logout();
                if (onNavigateToWebsite) {
                  onNavigateToWebsite();
                }
              }}
              title="Sign out of current user session"
              className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 hover:text-rose-200 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-rose-400" />
              <span>LOGOUT</span>
            </button>
          </div>

          {/* Desktop Theme Mode Switcher */}
          <div
            className="hidden md:flex items-center bg-slate-800 p-0.5 rounded-lg border border-slate-700"
            title="Switch Theme: Light / Dark / System OS"
          >
            <button
              type="button"
              onClick={() => updateStoreSettings({ themeMode: 'light' })}
              title="Light Theme"
              className={`p-1.5 rounded-md text-xs transition-all cursor-pointer ${
                (storeSettings.themeMode || 'light') === 'light'
                  ? 'bg-amber-500/25 text-amber-300 font-bold border border-amber-500/40 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => updateStoreSettings({ themeMode: 'dark' })}
              title="Dark Theme"
              className={`p-1.5 rounded-md text-xs transition-all cursor-pointer ${
                storeSettings.themeMode === 'dark'
                  ? 'bg-indigo-500/25 text-indigo-300 font-bold border border-indigo-500/40 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => updateStoreSettings({ themeMode: 'system' })}
              title="System Theme (Follow OS preference)"
              className={`p-1.5 rounded-md text-xs transition-all cursor-pointer ${
                storeSettings.themeMode === 'system'
                  ? 'bg-emerald-500/25 text-emerald-300 font-bold border border-emerald-500/40 shadow-xs'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-px h-6 bg-slate-700 hidden md:block"></div>

          {/* Desktop Active Branch Selector */}
          <div className="hidden md:flex flex-col items-end">
            <span className="text-slate-400 text-[9px] uppercase tracking-wider">Showroom Branch</span>
            <div className="flex items-center gap-1">
              <MapPin className="w-3 h-3 text-indigo-400" />
              {isSuperAdmin ? (
                <select
                  aria-label="Active Location"
                  value={currentLocation.id}
                  onChange={(e) => setCurrentLocationId(e.target.value)}
                  className="bg-slate-800 font-medium text-indigo-300 hover:text-indigo-200 focus:outline-none cursor-pointer text-xs px-2 py-0.5 rounded border border-indigo-400/40"
                >
                  <option value="all" className="bg-slate-900 text-emerald-300 font-bold py-1">
                    Global (All Branches)
                  </option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id} className="bg-slate-900 text-white py-1">
                      {loc.name} ({loc.code})
                    </option>
                  ))}
                </select>
              ) : (
                <div
                  title={`Branch locked for ${currentUser.name}: ${currentLocation.name}`}
                  className="font-medium text-slate-200 text-xs flex items-center gap-1 bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700"
                >
                  <Lock className="w-2.5 h-2.5 text-amber-400" />
                  <span>{currentLocation.name}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Horizontal Quick Navigation Strip (Visible on mobile < md only) */}
      <nav
        aria-label="Mobile Quick Access Ribbon"
        className="md:hidden bg-slate-950 border-t border-slate-800/80 px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap scrollbar-none shadow-inner"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <button
          type="button"
          onClick={() => handleTabClick('dashboard', 'Role Dashboard')}
          className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
            activeTab === 'dashboard'
              ? 'bg-indigo-600 text-white font-bold shadow-xs'
              : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
          }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5 text-indigo-400" />
          <span>Dashboard</span>
        </button>

        {isPosEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('pos', 'POS Terminal')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'pos'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Store className="w-3.5 h-3.5 text-emerald-400" />
            <span>POS</span>
            {cartItemCount > 0 && (
              <span className="px-1 py-0.2 bg-white text-slate-900 rounded font-mono font-bold text-[9px]">
                {cartItemCount}
              </span>
            )}
          </button>
        )}

        {isInventoryEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('inventory', 'Inventory')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'inventory'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-indigo-400" />
            <span>Stock</span>
          </button>
        )}

        {isBarcodesEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('barcodes', 'Barcode Tag Center')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'barcodes'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Barcode className="w-3.5 h-3.5 text-amber-400" />
            <span>Barcodes</span>
          </button>
        )}

        {isRemnantsEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('remnants', 'Fabric Remnants')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'remnants'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Scissors className="w-3.5 h-3.5 text-pink-400" />
            <span>Remnants</span>
          </button>
        )}

        {isTailoringEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('tailoring', 'Tailoring & Stitching')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'tailoring'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Scissors className="w-3.5 h-3.5 text-amber-300" />
            <span>Tailoring</span>
          </button>
        )}

        {isTransfersEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('transfers', 'Stock Transfers')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'transfers'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Truck className="w-3.5 h-3.5 text-teal-400" />
            <span>Transfers</span>
          </button>
        )}

        {isDayClosingEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('day_closing', 'Day Closing Register')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'day_closing'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-violet-400" />
            <span>Day Close</span>
          </button>
        )}

        {isAccountingEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('accounting', 'Accounting & Ledgers')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'accounting'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Banknote className="w-3.5 h-3.5 text-emerald-400" />
            <span>Ledgers</span>
          </button>
        )}

        {isCreditEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('credit_ledger', 'Customer Credit')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'credit_ledger'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
            <span>Credit</span>
          </button>
        )}

        {isPosEnabled && (
          <button
            type="button"
            onClick={handleOpenBillTracking}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors bg-slate-900 text-sky-300 hover:text-white border border-slate-800 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-sky-400" />
            <span>Bills</span>
            {!canOpenBillTracking && <Lock className="w-2.5 h-2.5 text-amber-300 opacity-80" />}
          </button>
        )}

        {isVendorsEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('vendors', 'Vendor Management')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'vendors'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 text-sky-400" />
            <span>Vendors</span>
          </button>
        )}

        {isWholesaleEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('wholesale', 'Wholesale & SCM')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'wholesale'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <Truck className="w-3.5 h-3.5 text-blue-400" />
            <span>Wholesale</span>
          </button>
        )}

        {isReportsEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('reports', 'Reports & Analytics')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'reports'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 text-indigo-400" />
            <span>Reports</span>
          </button>
        )}

        {isAnalyseEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('analyse', 'Enterprise Analysis')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
              activeTab === 'analyse'
                ? 'bg-indigo-600 text-white font-bold shadow-xs'
                : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
            <span>Analyse</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => handleTabClick('settings', 'System Settings')}
          className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${
            activeTab === 'settings'
              ? 'bg-indigo-600 text-white font-bold shadow-xs'
              : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
          }`}
        >
          <Settings className="w-3.5 h-3.5 text-slate-400" />
          <span>Settings</span>
        </button>
      </nav>

      {/* ACCESS RESTRICTED MODAL */}
      {deniedTabMeta && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 text-slate-900 space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="font-bold text-base text-slate-900">Access Restricted</h3>
              <p className="text-xs text-slate-600">
                Your role (<strong>{isDummyAdminActive ? 'super admin' : currentUser.role.replace('_', ' ')}</strong>) is not granted permission to access{' '}
                <strong>{deniedTabMeta.label}</strong>.
              </p>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500 text-left space-y-1">
              <div className="font-semibold text-slate-700">Super Admin Access Control:</div>
              <div>
                To unlock this module, please sign in with a <strong>Super Admin</strong> account credentials or request permissions from your system administrator.
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeniedTabMeta(null)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeniedTabMeta(null);
                  logout();
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out to Re-Authenticate</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Daily KPI Performance Strip */}
      <NavbarKpiBar />

      {/* Bill Tracking Modal (accessible globally from Navbar) */}
      <BillTrackingModal
        isOpen={showBillTrackingModal}
        onClose={() => setShowBillTrackingModal(false)}
      />

      {/* Activity Logs Modal (accessible globally from Navbar) */}
      <ActivityLogsModal
        isOpen={showActivityLogsModal}
        onClose={() => setShowActivityLogsModal(false)}
      />

      {/* Mobile Navigation Drawer */}
      <MobileNavDrawer
        isOpen={showMobileMenu}
        onClose={() => setShowMobileMenu(false)}
        activeTab={activeTab}
        onSelectTab={(tab, label) => handleTabClick(tab, label)}
        onOpenBillTracking={handleOpenBillTracking}
        onOpenActivityLogs={handleOpenActivityLogs}
        onNavigateToWebsite={onNavigateToWebsite}
      />

      {/* Mobile Bottom Navigation Bar (Visible on mobile screens < md) */}
      <nav
        aria-label="Mobile Navigation Bar"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-950/95 backdrop-blur-md border-t border-slate-800/90 px-1 py-1 flex items-center justify-around shadow-2xl"
      >
        {/* 1. POS Terminal */}
        {isPosEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('pos', 'POS Terminal')}
            className={`flex flex-col items-center justify-center flex-1 py-1 rounded-xl transition-all cursor-pointer relative ${
              activeTab === 'pos'
                ? 'text-indigo-400 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="relative">
              <Store className={`w-5 h-5 ${activeTab === 'pos' ? 'text-indigo-400 scale-105' : ''}`} />
              {cartItemCount > 0 && (
                <span className="absolute -top-1 -right-2 px-1 min-w-[15px] h-3.5 bg-indigo-600 text-white text-[9px] font-bold rounded-full flex items-center justify-center border border-slate-900">
                  {cartItemCount}
                </span>
              )}
            </div>
            <span className="text-[10px] mt-0.5 tracking-tight font-medium">POS</span>
          </button>
        )}

        {/* 2. Inventory */}
        {isInventoryEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('inventory', 'Inventory')}
            className={`flex flex-col items-center justify-center flex-1 py-1 rounded-xl transition-all cursor-pointer ${
              activeTab === 'inventory'
                ? 'text-indigo-400 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className={`w-5 h-5 ${activeTab === 'inventory' ? 'text-indigo-400 scale-105' : ''}`} />
            <span className="text-[10px] mt-0.5 tracking-tight font-medium">Stock</span>
          </button>
        )}

        {/* 3. Bill Tracking */}
        {isPosEnabled && (
          <button
            type="button"
            onClick={handleOpenBillTracking}
            className="flex flex-col items-center justify-center flex-1 py-1 rounded-xl transition-all cursor-pointer text-slate-400 hover:text-slate-200"
          >
            <FileText className="w-5 h-5 text-sky-400" />
            <span className="text-[10px] mt-0.5 tracking-tight font-medium">Bills</span>
          </button>
        )}

        {/* 4. Day Closing */}
        {isDayClosingEnabled && (
          <button
            type="button"
            onClick={() => handleTabClick('day_closing', 'Day Closing')}
            className={`flex flex-col items-center justify-center flex-1 py-1 rounded-xl transition-all cursor-pointer ${
              activeTab === 'day_closing'
                ? 'text-indigo-400 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileSpreadsheet className={`w-5 h-5 ${activeTab === 'day_closing' ? 'text-indigo-400 scale-105' : ''}`} />
            <span className="text-[10px] mt-0.5 tracking-tight font-medium">Day Close</span>
          </button>
        )}

        {/* 5. More / Menu Drawer */}
        <button
          type="button"
          onClick={() => setShowMobileMenu(true)}
          className={`flex flex-col items-center justify-center flex-1 py-1 rounded-xl transition-all cursor-pointer ${
            showMobileMenu
              ? 'text-indigo-400 font-bold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Menu className="w-5 h-5 text-indigo-400" />
          <span className="text-[10px] mt-0.5 tracking-tight font-medium">Menu</span>
        </button>
      </nav>

      {/* OPERATOR PIN SWITCHING MODAL */}
      {switchingTargetUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 text-white rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-600/30 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">Switch Operator</h3>
                  <p className="text-[11px] text-slate-400">{switchingTargetUser.name} ({switchingTargetUser.role.replace('_', ' ')})</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSwitchingTargetUser(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSwitchPinError(null);
                const ok = await switchUser(switchingTargetUser.id, switchPinInput);
                if (!ok) {
                  setSwitchPinError('Incorrect Security PIN. Authorization denied.');
                } else {
                  setSwitchingTargetUser(null);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">
                  Enter Account PIN:
                </label>
                <input
                  type="password"
                  autoFocus
                  maxLength={10}
                  value={switchPinInput}
                  onChange={(e) => setSwitchPinInput(e.target.value)}
                  placeholder="Security PIN"
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white font-mono text-center tracking-widest text-lg focus:outline-none focus:border-indigo-500"
                />
              </div>

              {switchPinError && (
                <div className="p-2 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs text-center font-medium">
                  {switchPinError}
                </div>
              )}

              <div className="text-[11px] text-slate-400 text-center leading-relaxed bg-slate-800/60 p-2.5 rounded-lg border border-slate-700/60">
                {switchingTargetUser.role === 'super_admin' ? (
                  <span>
                    Forgot Super Admin PIN? Re-authenticate via server-verified login or reset credentials in <code className="text-indigo-300 font-mono">staffCredentialsPrivate</code>.
                  </span>
                ) : (
                  <span>
                    Forgot PIN? Contact a <strong>Super Admin</strong> to reset your PIN under <strong>Settings ➔ Access Control</strong>.
                  </span>
                )}
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSwitchingTargetUser(null)}
                  className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30 cursor-pointer"
                >
                  Verify & Switch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUPER ADMIN: DUMMY ADMIN STAGED APPROVALS CENTER MODAL */}
      {showDummyApprovalsModal && isTrueSuperAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 text-white rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">Dummy Admin Pending Approvals ({pendingApprovalsList.length})</h3>
                  <p className="text-[11px] text-slate-400">
                    Review staged users and setting changes created by Dummy Admin before committing permanently to database.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDummyApprovalsModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {pendingApprovalsList.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  No pending Dummy Admin changes awaiting approval.
                </div>
              ) : (
                pendingApprovalsList.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          {item.actionType.replace('_', ' ')}
                        </span>
                        <span className="font-bold text-xs text-white truncate">{item.title}</span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-snug">{item.description}</p>
                      <div className="text-[10px] text-slate-400 font-mono">
                        By {item.submittedBy} &bull; {item.createdAt}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => approveDummyChange(item.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => rejectDummyChange(item.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 border border-rose-500/40 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {pendingApprovalsList.length > 0 && (
              <div className="flex items-center justify-between pt-3 border-t border-slate-800 shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    rejectAllDummyChanges();
                    setShowDummyApprovalsModal(false);
                  }}
                  className="px-3 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-bold cursor-pointer"
                >
                  Reject & Discard All
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await approveAllDummyChanges();
                    setShowDummyApprovalsModal(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Approve & Commit All ({pendingApprovalsList.length})</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

