import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { ActiveTab, RolePermissions } from '../../types';
import { getOrgNameFontCssStyle } from '../../utils/customFontManager';
import { SYSTEM_MONOGRAM, SYSTEM_NAME } from '../../utils/systemBrand';
import {
  X,
  Search,
  ShoppingCart,
  Layers,
  Barcode,
  Scissors,
  Truck,
  Building2,
  FileCheck,
  Banknote,
  CreditCard,
  FileSpreadsheet,
  BarChart3,
  TrendingUp,
  FileText,
  ListChecks,
  Globe,
  MessageSquare,
  Settings,
  LogOut,
  MapPin,
  Lock,
  UserCheck,
  ShieldCheck,
  Sun,
  Moon,
  Monitor,
  ChevronRight,
  Sparkles,
  LayoutDashboard,
} from 'lucide-react';

interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab, label: string) => void;
  onOpenBillTracking: () => void;
  onOpenActivityLogs: () => void;
  onNavigateToWebsite?: () => void;
}

type NavCategory = 'all' | 'retail' | 'stock' | 'accounts' | 'admin';

interface NavItemDef {
  key: string;
  tab?: ActiveTab;
  label: string;
  category: 'retail' | 'stock' | 'accounts' | 'admin';
  icon: React.ReactNode;
  requiredPerm?: keyof RolePermissions | null;
  count?: number;
  isAction?: boolean;
  onClick?: () => void;
}

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
  isOpen,
  onClose,
  activeTab,
  onSelectTab,
  onOpenBillTracking,
  onOpenActivityLogs,
  onNavigateToWebsite,
}) => {
  const {
    currentUser,
    currentLocation,
    locations,
    setCurrentLocationId,
    logout,
    storeSettings,
    updateStoreSettings,
    cart,
    whatsAppNotifications,
    isDummyAdminActive,
    checkPermission,
    checkModuleFeature,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<NavCategory>('all');

  const isSuperAdmin = currentUser.role === 'super_admin' || isDummyAdminActive;
  const cartItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const unreadAlerts = whatsAppNotifications?.length || 0;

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

  // Master Navigation Items
  const allNavItems: NavItemDef[] = [
    {
      key: 'dashboard',
      tab: 'dashboard' as ActiveTab,
      label: 'Role Dashboard',
      category: 'retail' as const,
      icon: <LayoutDashboard className="w-4 h-4 text-indigo-400" />,
    },
    // 1. Retail & POS
    ...(isPosEnabled
      ? [
          {
            key: 'pos',
            tab: 'pos' as ActiveTab,
            label: 'POS Terminal',
            category: 'retail' as const,
            icon: <ShoppingCart className="w-4 h-4 text-emerald-400" />,
            requiredPerm: 'canAccessPos' as const,
            count: cartItemCount,
          },
        ]
      : []),
    ...(isTailoringEnabled
      ? [
          {
            key: 'tailoring',
            tab: 'tailoring' as ActiveTab,
            label: 'Tailoring & Stitching',
            category: 'retail' as const,
            icon: <Scissors className="w-4 h-4 text-amber-300" />,
            requiredPerm: 'canManageTailoring' as const,
          },
        ]
      : []),
    ...(isWhatsappEnabled
      ? [
          {
            key: 'whatsapp',
            tab: 'whatsapp' as ActiveTab,
            label: 'WhatsApp Center',
            category: 'retail' as const,
            icon: <MessageSquare className="w-4 h-4 text-emerald-400" />,
            requiredPerm: 'canAccessPos' as const,
            count: unreadAlerts,
          },
        ]
      : []),
    ...(isStorefrontEnabled
      ? [
          {
            key: 'storefront',
            tab: 'storefront' as ActiveTab,
            label: 'Web Storefront',
            category: 'retail' as const,
            icon: <Globe className="w-4 h-4 text-indigo-300" />,
            requiredPerm: 'canAccessStorefront' as const,
          },
        ]
      : []),

    // 2. Stock & Inventory
    ...(isInventoryEnabled
      ? [
          {
            key: 'inventory',
            tab: 'inventory' as ActiveTab,
            label: 'Inventory Master',
            category: 'stock' as const,
            icon: <Layers className="w-4 h-4 text-indigo-400" />,
            requiredPerm: 'canManageInventory' as const,
          },
        ]
      : []),
    ...(isBarcodesEnabled
      ? [
          {
            key: 'barcodes',
            tab: 'barcodes' as ActiveTab,
            label: 'Barcode Tag Center',
            category: 'stock' as const,
            icon: <Barcode className="w-4 h-4 text-amber-400" />,
            requiredPerm: 'canPrintBarcodes' as const,
          },
        ]
      : []),
    ...(isRemnantsEnabled
      ? [
          {
            key: 'remnants',
            tab: 'remnants' as ActiveTab,
            label: 'Fabric Remnants',
            category: 'stock' as const,
            icon: <Scissors className="w-4 h-4 text-pink-400" />,
            requiredPerm: 'canManageRemnants' as const,
          },
        ]
      : []),
    ...(isTransfersEnabled
      ? [
          {
            key: 'transfers',
            tab: 'transfers' as ActiveTab,
            label: 'Stock Transfers',
            category: 'stock' as const,
            icon: <Truck className="w-4 h-4 text-teal-400" />,
            requiredPerm: 'canTransferStock' as const,
          },
        ]
      : []),

    // 3. Accounts & Procurement
    ...(isAccountingEnabled
      ? [
          {
            key: 'accounting',
            tab: 'accounting' as ActiveTab,
            label: 'Accounting & Ledgers',
            category: 'accounts' as const,
            icon: <Banknote className="w-4 h-4 text-emerald-400" />,
            requiredPerm: 'canAccessAccounting' as const,
          },
        ]
      : []),
    ...(isDayClosingEnabled
      ? [
          {
            key: 'day_closing',
            tab: 'day_closing' as ActiveTab,
            label: 'Day Closing Register',
            category: 'accounts' as const,
            icon: <FileSpreadsheet className="w-4 h-4 text-violet-400" />,
            requiredPerm: 'canAccessDayClosing' as const,
          },
        ]
      : []),
    ...(isCreditEnabled
      ? [
          {
            key: 'credit_ledger',
            tab: 'credit_ledger' as ActiveTab,
            label: 'Customer Credit',
            category: 'accounts' as const,
            icon: <CreditCard className="w-4 h-4 text-emerald-400" />,
            requiredPerm: 'canManageCustomerCredit' as const,
          },
        ]
      : []),
    ...(isVendorsEnabled
      ? [
          {
            key: 'vendors',
            tab: 'vendors' as ActiveTab,
            label: 'Vendor Management',
            category: 'accounts' as const,
            icon: <Building2 className="w-4 h-4 text-sky-400" />,
            requiredPerm: 'canManageVendors' as const,
          },
        ]
      : []),
    ...(isPoEnabled
      ? [
          {
            key: 'purchase_orders',
            tab: 'purchase_orders' as ActiveTab,
            label: 'Inward PO & Deliveries',
            category: 'accounts' as const,
            icon: <FileCheck className="w-4 h-4 text-sky-400" />,
            requiredPerm: 'canManageInwardPO' as const,
          },
        ]
      : []),
    ...(isWholesaleEnabled
      ? [
          {
            key: 'wholesale',
            tab: 'wholesale' as ActiveTab,
            label: 'Wholesale & SCM',
            category: 'accounts' as const,
            icon: <Truck className="w-4 h-4 text-blue-400" />,
            requiredPerm: 'canManageWholesale' as const,
          },
        ]
      : []),

    // 4. Intelligence, Tools & Settings
    ...(isPosEnabled
      ? [
          {
            key: 'bill_tracking',
            label: 'Bill Tracking',
            category: 'admin' as const,
            icon: <FileText className="w-4 h-4 text-sky-400" />,
            requiredPerm: 'canManageBillTracking' as const,
            isAction: true,
            onClick: () => {
              onOpenBillTracking();
              onClose();
            },
          },
        ]
      : []),
    ...(isActivityLogsEnabled
      ? [
          {
            key: 'activity_logs',
            label: 'Activity Logs',
            category: 'admin' as const,
            icon: <ListChecks className="w-4 h-4 text-purple-400" />,
            requiredPerm: 'canViewAuditLogs' as const,
            isAction: true,
            onClick: () => {
              onOpenActivityLogs();
              onClose();
            },
          },
        ]
      : []),
    ...(isReportsEnabled
      ? [
          {
            key: 'reports',
            tab: 'reports' as ActiveTab,
            label: 'Reports & Analytics',
            category: 'admin' as const,
            icon: <BarChart3 className="w-4 h-4 text-indigo-400" />,
            requiredPerm: 'canViewReports' as const,
          },
        ]
      : []),
    ...(isAnalyseEnabled
      ? [
          {
            key: 'analyse',
            tab: 'analyse' as ActiveTab,
            label: 'Enterprise Analysis',
            category: 'admin' as const,
            icon: <TrendingUp className="w-4 h-4 text-amber-400" />,
            requiredPerm: 'canViewReports' as const,
          },
        ]
      : []),
    {
      key: 'settings',
      tab: 'settings',
      label: 'System Settings',
      category: 'admin',
      icon: <Settings className="w-4 h-4 text-slate-400" />,
      requiredPerm: 'canManageSettings',
    },
  ];

  // Filter items by Search Query and Category Chip
  const filteredNavItems = useMemo(() => {
    return allNavItems.filter((item) => {
      const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;
      const matchesQuery =
        !searchQuery.trim() ||
        item.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.category.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesQuery;
    });
  }, [allNavItems, selectedCategory, searchQuery]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex md:hidden animate-in fade-in duration-150">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs"
        onClick={onClose}
      />

      {/* Drawer */}
      <div className="relative w-5/6 max-w-sm bg-slate-900 border-r border-slate-800 text-white h-full flex flex-col z-10 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-black text-white text-sm shadow-sm">
              {SYSTEM_MONOGRAM}
            </div>
            <div>
              <div
                className="font-bold text-sm text-white leading-tight"
                style={getOrgNameFontCssStyle(storeSettings, { includeSize: false })}
              >
                {storeSettings.posHeading || storeSettings.businessName || SYSTEM_NAME}
              </div>
              <div className="text-[10px] text-slate-400">{SYSTEM_NAME} · Mobile Navigation & Hub</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mobile menu"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Search Input */}
        <div className="p-2.5 bg-slate-950/90 border-b border-slate-800/80">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search module or action... (e.g. tailor, stock)"
              className="w-full pl-8 pr-8 py-1.5 bg-slate-900 border border-slate-700/80 rounded-lg text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-2 p-0.5 text-slate-400 hover:text-white rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pt-2 pb-0.5 scrollbar-none text-[11px]">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-2 py-0.5 rounded-md whitespace-nowrap font-medium transition-colors cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              All ({allNavItems.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('retail')}
              className={`px-2 py-0.5 rounded-md whitespace-nowrap font-medium transition-colors cursor-pointer ${
                selectedCategory === 'retail'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Retail
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('stock')}
              className={`px-2 py-0.5 rounded-md whitespace-nowrap font-medium transition-colors cursor-pointer ${
                selectedCategory === 'stock'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Stock
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('accounts')}
              className={`px-2 py-0.5 rounded-md whitespace-nowrap font-medium transition-colors cursor-pointer ${
                selectedCategory === 'accounts'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Finance
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('admin')}
              className={`px-2 py-0.5 rounded-md whitespace-nowrap font-medium transition-colors cursor-pointer ${
                selectedCategory === 'admin'
                  ? 'bg-indigo-600 text-white font-bold'
                  : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              Admin
            </button>
          </div>
        </div>

        {/* Scrollable Navigation List */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {filteredNavItems.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              No modules match &quot;{searchQuery}&quot;
            </div>
          ) : (
            filteredNavItems.map((item) => {
              const isActive = item.tab && activeTab === item.tab;
              const isModuleAllowed = !item.tab || item.tab === 'dashboard' || !Array.isArray(currentUser.allowedModules) || currentUser.allowedModules.includes(item.tab);
              const billTrackingOverrideOk = item.key !== 'bill_tracking' || checkModuleFeature('pos', 'bill_tracking');
              const activityLogsOk =
                item.key !== 'activity_logs' ||
                checkPermission('canViewAuditLogs') ||
                checkModuleFeature('settings', 'activity_logs_view');
              const settingsOk =
                item.tab !== 'settings' ||
                checkPermission('canManageSettings') ||
                checkModuleFeature('settings', 'toggle_feature_modules') ||
                checkModuleFeature('settings', 'rbac_staff') ||
                (Array.isArray(currentUser.allowedSettingsTabs) && currentUser.allowedSettingsTabs.length > 0);
              const hasAccess =
                isModuleAllowed &&
                billTrackingOverrideOk &&
                activityLogsOk &&
                (item.tab === 'settings' ? settingsOk : item.requiredPerm ? checkPermission(item.requiredPerm) : true);

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    if (item.onClick) {
                      item.onClick();
                    } else if (item.tab) {
                      onSelectTab(item.tab, item.label);
                      onClose();
                    }
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all min-h-[44px] cursor-pointer text-left ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-md'
                      : 'text-slate-200 hover:bg-slate-800 hover:text-white bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="shrink-0">{item.icon}</div>
                    <span className="truncate">{item.label}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!hasAccess && (
                      <span
                        title="Permission required for current role"
                        className="p-1 rounded bg-slate-800 text-amber-400 flex items-center gap-1 text-[10px]"
                      >
                        <Lock className="w-3 h-3 text-amber-400" />
                      </span>
                    )}

                    {item.count !== undefined && item.count > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isActive
                            ? 'bg-white text-indigo-700'
                            : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}

                    <ChevronRight
                      className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-600'}`}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer: Branch selector, Theme switcher, User session */}
        <div className="p-3 border-t border-slate-800 bg-slate-950 space-y-2.5">
          {/* Branch & Theme */}
          <div className="p-2 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                <MapPin className="w-3.5 h-3.5 text-indigo-400" />
                <span>Showroom:</span>
              </div>
              {isSuperAdmin ? (
                <select
                  aria-label="Active Showroom Branch"
                  value={currentLocation.id}
                  onChange={(e) => setCurrentLocationId(e.target.value)}
                  className="bg-slate-800 font-medium text-indigo-300 focus:outline-none text-[11px] px-2 py-0.5 rounded border border-indigo-400/40"
                >
                  <option value="all" className="bg-slate-900 text-emerald-300 font-bold">
                    Global (All Branches)
                  </option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id} className="bg-slate-900 text-white">
                      {loc.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-[11px] font-bold text-white">{currentLocation.name}</span>
              )}
            </div>

            {/* Theme Toggle */}
            <div className="flex items-center justify-between pt-1 border-t border-slate-800/80 text-[11px]">
              <span className="text-slate-400">Theme:</span>
              <div className="flex items-center bg-slate-800 p-0.5 rounded-lg border border-slate-700">
                <button
                  type="button"
                  onClick={() => updateStoreSettings({ themeMode: 'light' })}
                  title="Light Theme"
                  className={`p-1 rounded-md transition-all ${
                    (storeSettings.themeMode || 'light') === 'light'
                      ? 'bg-amber-500/25 text-amber-300 font-bold border border-amber-500/40'
                      : 'text-slate-400'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateStoreSettings({ themeMode: 'dark' })}
                  title="Dark Theme"
                  className={`p-1 rounded-md transition-all ${
                    storeSettings.themeMode === 'dark'
                      ? 'bg-indigo-500/25 text-indigo-300 font-bold border border-indigo-500/40'
                      : 'text-slate-400'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateStoreSettings({ themeMode: 'system' })}
                  title="System Theme"
                  className={`p-1 rounded-md transition-all ${
                    storeSettings.themeMode === 'system'
                      ? 'bg-purple-500/25 text-purple-300 font-bold border border-purple-500/40'
                      : 'text-slate-400'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Quick Access: Public Website */}
          {onNavigateToWebsite && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateToWebsite();
              }}
              className="w-full py-2 px-3 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 hover:text-white flex items-center justify-between transition-colors cursor-pointer text-xs font-bold"
            >
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-indigo-400" />
                <span>View Public Customer Website</span>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-indigo-400/70" />
            </button>
          )}

          {/* User profile & direct Logout */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center font-bold text-xs text-white shrink-0">
                {currentUser.role === 'super_admin' || isDummyAdminActive ? (
                  <ShieldCheck className="w-4 h-4" />
                ) : (
                  <UserCheck className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{currentUser.name}</div>
                <div className="text-[9px] text-slate-400 uppercase tracking-wider">
                  {isDummyAdminActive ? 'super admin' : currentUser.role.replace('_', ' ')}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={logout}
              className="p-1.5 px-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              title="Logout"
            >
              <LogOut className="w-3.5 h-3.5 text-rose-400" />
              <span>Exit</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
