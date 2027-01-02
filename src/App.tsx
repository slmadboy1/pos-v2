import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar, ActiveTab, TAB_PERMISSIONS_MAP } from './components/Navbar';
import { PosTerminal } from './components/pos/PosTerminal';
import { CustomerStorefront } from './components/storefront/CustomerStorefront';
import { WhatsAppCenter } from './components/notifications/WhatsAppCenter';
import { LoginScreen } from './components/auth/LoginScreen';
import { RoleDashboard } from './components/dashboard/RoleDashboard';
import { ModuleErrorBoundary } from './components/common/ModuleErrorBoundary';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { formatDocumentTitle } from './utils/systemBrand';
import { DatabaseSetupWizardModal, AdminCreatedPayload } from './components/settings/DatabaseSetupWizardModal';
import { fetchSystemSetupStatus, SystemSetupStatus } from './lib/mysqlAdapter';

// Code-split secondary ERP modules so POS & Storefront load fast (with dynamic-import retry recovery)
const InventoryManager = lazyWithRetry(() =>
  import('./components/inventory/InventoryManager').then((m) => ({ default: m.InventoryManager }))
);
const VendorManager = lazyWithRetry(() =>
  import('./components/vendors/VendorManager').then((m) => ({ default: m.VendorManager }))
);
const AccountingDashboard = lazyWithRetry(() =>
  import('./components/accounting/AccountingDashboard').then((m) => ({ default: m.AccountingDashboard }))
);
const WholesaleManager = lazyWithRetry(() =>
  import('./components/wholesale/WholesaleManager').then((m) => ({ default: m.WholesaleManager }))
);
const SalesReports = lazyWithRetry(() =>
  import('./components/reports/SalesReports').then((m) => ({ default: m.SalesReports }))
);
const AnalyseDashboard = lazyWithRetry(() =>
  import('./components/analyse/AnalyseDashboard').then((m) => ({ default: m.AnalyseDashboard }))
);
const SettingsManager = lazyWithRetry(() =>
  import('./components/settings/SettingsManager').then((m) => ({ default: m.SettingsManager }))
);
const BarcodePrinterManager = lazyWithRetry(() =>
  import('./components/inventory/BarcodePrinterManager').then((m) => ({ default: m.BarcodePrinterManager }))
);
const FabricRemnantsManager = lazyWithRetry(() =>
  import('./components/remnants/FabricRemnantsManager').then((m) => ({ default: m.FabricRemnantsManager }))
);
const CustomerCreditLedger = lazyWithRetry(() =>
  import('./components/credit/CustomerCreditLedger').then((m) => ({ default: m.CustomerCreditLedger }))
);
const InwardPOManager = lazyWithRetry(() =>
  import('./components/inward/InwardPOManager').then((m) => ({ default: m.InwardPOManager }))
);
const TailoringManager = lazyWithRetry(() =>
  import('./components/tailoring/TailoringManager').then((m) => ({ default: m.TailoringManager }))
);
const DayClosingManager = lazyWithRetry(() =>
  import('./components/closing/DayClosingManager').then((m) => ({ default: m.DayClosingManager }))
);
const StockTransferManager = lazyWithRetry(() =>
  import('./components/transfers/StockTransferManager').then((m) => ({ default: m.StockTransferManager }))
);

function ModuleLoadingFallback() {
  return (
    <div className="flex items-center justify-center min-h-[50vh] p-8">
      <div className="flex items-center gap-3 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs text-xs font-semibold text-slate-600 dark:text-slate-300">
        <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
        <span>Loading module workspace...</span>
      </div>
    </div>
  );
}

type AppRouteView = 'website' | 'login' | 'pos';

function getInitialRoute(): AppRouteView {
  if (typeof window === 'undefined') return 'website';
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  const search = window.location.search.toLowerCase();

  let isAuth = false;
  let savedView: string | null = null;
  try {
    isAuth = localStorage.getItem('textile_auth_status') === 'true' && Boolean(localStorage.getItem('textile_current_user_id'));
    savedView = localStorage.getItem('textile_current_view');
  } catch {}

  // If user is already authenticated:
  if (isAuth) {
    // If explicitly viewing public store website, preserve website view
    if (
      path === '/store' ||
      path === '/storefront' ||
      hash === '#store' ||
      hash === '#/store' ||
      hash === '#storefront' ||
      search.includes('view=store') ||
      search.includes('route=store') ||
      savedView === 'website'
    ) {
      return 'website';
    }
    // If working in terminal or on any ERP page or on refresh, stay in terminal!
    return 'pos';
  }

  // If unauthenticated:
  // Explicit login requests
  if (
    path === '/login' ||
    hash === '#login' ||
    hash === '#/login' ||
    search.includes('view=login') ||
    search.includes('route=login')
  ) {
    return 'login';
  }

  // Explicit POS / Terminal / ERP requests
  if (
    path === '/pos' ||
    path === '/terminal' ||
    path === '/app' ||
    path === '/admin' ||
    path === '/dashboard' ||
    hash === '#pos' ||
    hash === '#/pos' ||
    hash === '#terminal' ||
    hash === '#/terminal' ||
    hash === '#app' ||
    hash === '#/app' ||
    hash === '#admin' ||
    hash === '#/admin' ||
    search.includes('view=pos') ||
    search.includes('route=pos') ||
    search.includes('view=terminal')
  ) {
    return 'pos';
  }

  // Explicit store / website requests
  if (
    path === '/store' ||
    path === '/storefront' ||
    hash === '#store' ||
    hash === '#/store' ||
    hash === '#storefront' ||
    search.includes('view=store') ||
    search.includes('route=store')
  ) {
    return 'website';
  }

  // Default for root link, searched app link, or store routes:
  // "Logged in or not,first it should show the website. If we go or searched app link."
  return 'website';
}

interface MainAppContentProps {
  onNavigateToWebsite?: () => void;
}

import { SETTINGS_TAB_CATALOG } from './data/moduleFeatures';

function MainAppContent({ onNavigateToWebsite }: MainAppContentProps) {
  const {
    storeSettings,
    activeTab,
    setActiveTab,
    currentUser,
    checkPermission,
    checkModuleFeature,
    updateDatabaseConfig,
    serverCapabilities,
    refreshServerCapabilities,
  } = useApp();
  const [showWhatsAppCenter, setShowWhatsAppCenter] = useState(false);
  const [selectedBarcodeFabricId, setSelectedBarcodeFabricId] = useState<string | undefined>(undefined);
  const [showSetupWizard, setShowSetupWizard] = useState(false);
  const [wizardConflict, setWizardConflict] = useState(false);
  const [wizardInitialSetup, setWizardInitialSetup] = useState(false);

  // Maintain active terminal view state in localStorage to ensure page refresh stays in POS/ERP
  React.useEffect(() => {
    try {
      localStorage.setItem('textile_current_view', 'pos');
    } catch {}
  }, []);

  React.useEffect(() => {
    if (!serverCapabilities) return;
    if (serverCapabilities.setupRequired || serverCapabilities.conflict) {
      setWizardConflict(Boolean(serverCapabilities.conflict));
      setWizardInitialSetup(Boolean(serverCapabilities.setupRequired));
      setShowSetupWizard(true);
    } else {
      setShowSetupWizard(false);
    }
  }, [serverCapabilities]);

  const hasSettingsAccess =
    checkPermission('canManageSettings') ||
    checkModuleFeature('settings', 'toggle_feature_modules') ||
    checkModuleFeature('settings', 'rbac_staff') ||
    (Array.isArray(currentUser.allowedSettingsTabs) && currentUser.allowedSettingsTabs.length > 0) ||
    SETTINGS_TAB_CATALOG.some((t) => checkModuleFeature('settings', `tab_${t.key}`));

  // Auto fallback to role dashboard if activeTab is not permitted for current user
  React.useEffect(() => {
    if (activeTab === 'dashboard') return;
    if (Array.isArray(currentUser.allowedModules) && !currentUser.allowedModules.includes(activeTab)) {
      if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
      }
      return;
    }
    if (activeTab === 'settings') {
      if (!hasSettingsAccess) {
        setActiveTab('dashboard');
      }
      return;
    }
    const requiredPerm = TAB_PERMISSIONS_MAP[activeTab];
    if (requiredPerm && !checkPermission(requiredPerm)) {
      if (activeTab !== 'dashboard') {
        setActiveTab('dashboard');
      }
    }
  }, [activeTab, currentUser.id, currentUser.role, currentUser.allowedModules, currentUser.customPermissions, hasSettingsAccess]);

  // Fallback to enabled tab if user was on a tab that was subsequently disabled in Feature Modules settings
  React.useEffect(() => {
    const modules = storeSettings.featureModules;
    if (modules?.enableWhatsapp === false && showWhatsAppCenter) {
      setShowWhatsAppCenter(false);
    }
    if (!modules || activeTab === 'settings') return;

    const checkTabOff = (tab: ActiveTab): boolean => {
      switch (tab) {
        case 'pos': return modules.enablePos === false;
        case 'inventory': return modules.enableInventory === false;
        case 'barcodes': return modules.enableBarcodes === false;
        case 'remnants': return modules.enableRemnants === false;
        case 'tailoring': return modules.enableTailoring === false;
        case 'transfers': return modules.enableBranchTransfers === false || (modules as any).enableStockTransfers === false;
        case 'vendors': return modules.enableVendors === false;
        case 'purchase_orders': return modules.enablePurchaseOrders === false || (modules as any).enableInwardPO === false;
        case 'accounting': return modules.enableAccounting === false;
        case 'credit_ledger': return modules.enableCustomerCredit === false;
        case 'day_closing': return modules.enableDayClosingZReport === false;
        case 'wholesale': return modules.enableWholesale === false;
        case 'reports': return modules.enableReports === false;
        case 'analyse': return modules.enableAnalyse === false;
        case 'storefront': return modules.enableStorefront === false;
        case 'whatsapp': return modules.enableWhatsapp === false;
        default: return false;
      }
    };

    const isPermitted = (tab: ActiveTab): boolean => {
      if (tab === 'dashboard') return true;
      if (tab === 'settings') return hasSettingsAccess;
      const req = TAB_PERMISSIONS_MAP[tab];
      return !req || checkPermission(req);
    };

    if (checkTabOff(activeTab)) {
      const candidateTabs: ActiveTab[] = ['dashboard', 'pos', 'inventory', 'accounting', 'reports', 'settings'];
      const target = candidateTabs.find((t) => !checkTabOff(t) && isPermitted(t)) || 'dashboard';
      if (target !== activeTab) {
        setActiveTab(target);
      }
    }
  }, [activeTab, storeSettings.featureModules, showWhatsAppCenter, hasSettingsAccess]);

  const handleTabChange = (tab: ActiveTab) => {
    if (tab === 'whatsapp') {
      if (storeSettings.featureModules?.enableWhatsapp === false) return;
      setShowWhatsAppCenter(true);
    } else if (tab !== activeTab) {
      setActiveTab(tab);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-col font-sans antialiased transition-colors duration-150">
      <Navbar
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        onNavigateToWebsite={onNavigateToWebsite}
      />

      <main className="flex-1 w-full pb-16 md:pb-0">
        <ModuleErrorBoundary
          resetKey={typeof activeTab === 'string' ? activeTab : 'dashboard'}
          moduleName={String(activeTab || 'dashboard').replace(/_/g, ' ').toUpperCase()}
          onReturnHome={() => setActiveTab('dashboard')}
        >
          <Suspense fallback={<ModuleLoadingFallback />}>
            {activeTab === 'dashboard' && (
              <RoleDashboard onNavigate={(tab) => handleTabChange(tab)} />
            )}
            {activeTab === 'pos' && (
              <PosTerminal
                onExit={() => {
                  if (onNavigateToWebsite) {
                    onNavigateToWebsite();
                  } else {
                    setActiveTab('storefront');
                  }
                }}
                onOpenBarcodePrinter={(fabricId) => {
                  setSelectedBarcodeFabricId(fabricId);
                  setActiveTab('barcodes');
                }}
              />
            )}
            {activeTab === 'inventory' && (
              <InventoryManager
                onOpenBarcodePrinter={(fabricId) => {
                  setSelectedBarcodeFabricId(fabricId);
                  setActiveTab('barcodes');
                }}
              />
            )}
            {activeTab === 'barcodes' && (
              <BarcodePrinterManager
                initialFabricId={selectedBarcodeFabricId}
                onBackToInventory={() => setActiveTab('inventory')}
              />
            )}
            {activeTab === 'remnants' && <FabricRemnantsManager />}
            {activeTab === 'tailoring' && <TailoringManager />}
            {activeTab === 'transfers' && <StockTransferManager />}
            {activeTab === 'purchase_orders' && <InwardPOManager />}
            {activeTab === 'credit_ledger' && <CustomerCreditLedger />}
            {activeTab === 'day_closing' && <DayClosingManager />}
            {activeTab === 'vendors' && <VendorManager />}
            {activeTab === 'accounting' && <AccountingDashboard />}
            {activeTab === 'wholesale' && <WholesaleManager />}
            {activeTab === 'storefront' && (
              <CustomerStorefront
                isLandingPage={false}
                onNavigateToTerminal={() => setActiveTab('pos')}
              />
            )}
            {activeTab === 'reports' && <SalesReports />}
            {activeTab === 'analyse' && <AnalyseDashboard />}
            {activeTab === 'settings' && <SettingsManager />}
          </Suspense>
        </ModuleErrorBoundary>
      </main>

      {/* Persistent WhatsApp Stream Modal */}
      <WhatsAppCenter
        isOpen={showWhatsAppCenter}
        onClose={() => setShowWhatsAppCenter(false)}
      />

      <DatabaseSetupWizardModal
        isOpen={showSetupWizard}
        isConflict={wizardConflict}
        isInitialSetup={wizardInitialSetup}
        onComplete={async (cfg) => {
          await refreshServerCapabilities();
          updateDatabaseConfig(cfg);
          setShowSetupWizard(false);
        }}
      />
    </div>
  );
}

function RootAppRouter() {
  const {
    isAuthenticated,
    adoptAuthenticatedSession,
    storeSettings,
    updateDatabaseConfig,
    serverCapabilities,
    capabilitiesChecked,
    capabilitiesError,
    refreshServerCapabilities,
  } = useApp();
  const [currentView, setCurrentView] = useState<AppRouteView>(() => getInitialRoute());
  const [forceSetupWizard, setForceSetupWizard] = useState<boolean>(false);
  const [setupStatus, setSetupStatus] = useState<SystemSetupStatus | null>(null);
  const [setupStatusChecked, setSetupStatusChecked] = useState<boolean>(false);

  const checkSetupStatus = useCallback(async () => {
    const status = await fetchSystemSetupStatus();
    setSetupStatus(status);
    setSetupStatusChecked(true);
    return status;
  }, []);

  useEffect(() => {
    if (!capabilitiesChecked || !serverCapabilities) return;
    if (
      serverCapabilities.isStaticClientDeployment ||
      serverCapabilities.setupRequired ||
      serverCapabilities.conflict ||
      serverCapabilities.configError ||
      !serverCapabilities.effectiveAuthoritativeBackend
    ) {
      setSetupStatus(null);
      setSetupStatusChecked(true);
      return;
    }
    void checkSetupStatus();
  }, [
    capabilitiesChecked,
    serverCapabilities?.effectiveAuthoritativeBackend,
    serverCapabilities?.setupRequired,
    serverCapabilities?.conflict,
    serverCapabilities?.configError,
    serverCapabilities?.isStaticClientDeployment,
    checkSetupStatus,
  ]);

  // Once installation is initialized, visiting /setup, /first-run, or /bootstrap must redirect cleanly.
  useEffect(() => {
    if (setupStatus?.status !== 'initialized' || typeof window === 'undefined') return;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    const isSetupRoute =
      path === '/setup' ||
      path === '/first-run' ||
      path === '/bootstrap' ||
      hash === '#setup' ||
      hash === '#/setup' ||
      hash === '#first-run' ||
      hash === '#/first-run' ||
      hash === '#bootstrap' ||
      hash === '#/bootstrap';
    if (!isSetupRoute) return;
    const targetPath = isAuthenticated ? '/dashboard' : '/login';
    try {
      window.history.replaceState({}, '', targetPath);
      localStorage.setItem('textile_current_view', isAuthenticated ? 'pos' : 'login');
    } catch {}
    setCurrentView(isAuthenticated ? 'pos' : 'login');
  }, [setupStatus?.status, isAuthenticated]);

  // Global Theme Synchronization across entire application (Light / Dark / System OS)
  useEffect(() => {
    let storedTheme: string | null = null;
    if (typeof window !== 'undefined') {
      try {
        storedTheme = localStorage.getItem('app_theme_mode');
      } catch {
        storedTheme = null;
      }
    }
    const themeMode = storeSettings?.themeMode || storedTheme || 'light';
    const root = document.documentElement;
    const body = document.body;

    const applyTheme = (isDark: boolean) => {
      if (isDark) {
        root.classList.add('dark');
        body.classList.add('dark');
      } else {
        root.classList.remove('dark');
        body.classList.remove('dark');
      }
    };

    if (themeMode === 'dark') {
      applyTheme(true);
      try { localStorage.setItem('app_theme_mode', 'dark'); } catch {}
    } else if (themeMode === 'light') {
      applyTheme(false);
      try { localStorage.setItem('app_theme_mode', 'light'); } catch {}
    } else {
      // System mode: sync with OS color-scheme
      try { localStorage.setItem('app_theme_mode', 'system'); } catch {}
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      applyTheme(mediaQuery.matches);

      const listener = (e: MediaQueryListEvent) => {
        applyTheme(e.matches);
      };
      mediaQuery.addEventListener('change', listener);
      return () => mediaQuery.removeEventListener('change', listener);
    }
  }, [storeSettings?.themeMode]);

  // Dynamic Browser Tab Favicon Sync
  useEffect(() => {
    const iconUrl =
      storeSettings?.faviconUrl ||
      storeSettings?.webCustomizer?.faviconUrl ||
      storeSettings?.websiteLogoUrl ||
      storeSettings?.dashboardLogoUrl;
    if (iconUrl) {
      let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = iconUrl;
    }
  }, [
    storeSettings?.faviconUrl,
    storeSettings?.webCustomizer?.faviconUrl,
    storeSettings?.websiteLogoUrl,
    storeSettings?.dashboardLogoUrl,
  ]);

  // Dynamic Browser Tab Title Sync (keeps org name dynamic when changed, paired with RAZT system name)
  useEffect(() => {
    if (
      !capabilitiesChecked ||
      !serverCapabilities ||
      serverCapabilities.setupRequired ||
      serverCapabilities.conflict ||
      !serverCapabilities.effectiveAuthoritativeBackend
    ) {
      document.title = 'RAZT — Database Setup';
      return;
    }
    const activeOrgName =
      currentView === 'website'
        ? storeSettings?.webCustomizer?.headerTitle || storeSettings?.businessName
        : storeSettings?.businessName;
    document.title = formatDocumentTitle(activeOrgName);
  }, [
    capabilitiesChecked,
    serverCapabilities,
    storeSettings?.businessName,
    storeSettings?.webCustomizer?.headerTitle,
    currentView,
  ]);

  useEffect(() => {
    const handleUrlChange = () => {
      setCurrentView(getInitialRoute());
    };

    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  const navigateToLogin = useCallback(() => {
    try {
      localStorage.setItem('textile_current_view', 'login');
      if (window.location.hash !== '#/login') {
        window.location.hash = '#/login';
      }
    } catch {}
    setCurrentView('login');
  }, []);

  const navigateToTerminal = useCallback(() => {
    try {
      localStorage.setItem('textile_current_view', 'pos');
      if (window.location.hash !== '#/pos') {
        window.location.hash = '#/pos';
      }
    } catch {}
    setCurrentView('pos');
  }, []);

  const navigateToWebsite = useCallback(() => {
    try {
      localStorage.setItem('textile_current_view', 'website');
      if (window.location.hash !== '#/store' && window.location.hash !== '#') {
        window.location.hash = '#/store';
      }
    } catch {}
    setCurrentView('website');
  }, []);

  useEffect(() => {
    if (!capabilitiesChecked || serverCapabilities) return;
    const timer = setInterval(() => {
      void refreshServerCapabilities();
    }, 5000);
    return () => clearInterval(timer);
  }, [capabilitiesChecked, serverCapabilities, refreshServerCapabilities]);

  if (!capabilitiesChecked) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 px-5 py-3 bg-slate-900 border border-slate-800 rounded-xl shadow-lg text-xs font-semibold">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
          <span>Checking server database configuration...</span>
        </div>
      </div>
    );
  }

  if (forceSetupWizard) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <DatabaseSetupWizardModal
          isOpen={true}
          isConflict={false}
          isInitialSetup={true}
          onComplete={async (cfg) => {
            await refreshServerCapabilities();
            updateDatabaseConfig(cfg);
            setForceSetupWizard(false);
          }}
        />
      </div>
    );
  }

  if (capabilitiesError || !serverCapabilities) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 text-center">
          <h1 className="text-base font-bold text-white">Application Server Unavailable</h1>
          <p className="text-xs text-slate-400">
            {capabilitiesError || 'Unable to reach the backend server to check database configuration.'}
          </p>
          <p className="text-[11px] text-slate-500">
            Retrying automatically every few seconds. Once connected, the Database Setup Wizard will open if no database is configured.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
            <button
              type="button"
              onClick={() => void refreshServerCapabilities()}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              Retry Server Check
            </button>
            <button
              type="button"
              onClick={() => setForceSetupWizard(true)}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold rounded-xl cursor-pointer"
            >
              Launch Setup Wizard (Client Mode)
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleAdminCreated = async (payload: AdminCreatedPayload) => {
    if (payload.autoLogin && payload.user) {
      adoptAuthenticatedSession({
        user: payload.user,
        token: payload.token,
        rememberMe: Boolean(payload.rememberMe),
        expiresAt: payload.expiresAt,
      });
      await checkSetupStatus();
      await refreshServerCapabilities();
      navigateToTerminal();
      return;
    }
    await checkSetupStatus();
    await refreshServerCapabilities();
    navigateToLogin();
  };

  if (serverCapabilities.configError) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-rose-800/60 rounded-2xl p-6 space-y-4 text-center">
          <h1 className="text-base font-bold text-rose-200">Configuration Error</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {serverCapabilities.configError}
          </p>
          {serverCapabilities.configErrorCode && (
            <p className="text-[11px] font-mono text-rose-300/80">
              Diagnostic code: {serverCapabilities.configErrorCode}
            </p>
          )}
          <p className="text-[11px] text-slate-400">
            First-time setup is blocked to protect existing configuration. Verify the server configuration and retry.
          </p>
          <button
            type="button"
            onClick={() => void refreshServerCapabilities()}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            Retry Server Check
          </button>
        </div>
      </div>
    );
  }

  if (
    serverCapabilities.setupRequired ||
    serverCapabilities.conflict ||
    !serverCapabilities.effectiveAuthoritativeBackend
  ) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <DatabaseSetupWizardModal
          isOpen={true}
          isConflict={Boolean(serverCapabilities.conflict)}
          isInitialSetup={Boolean(serverCapabilities.setupRequired)}
          onComplete={async (cfg) => {
            await refreshServerCapabilities();
            updateDatabaseConfig(cfg);
            await checkSetupStatus();
          }}
          onAdminCreated={(payload) => void handleAdminCreated(payload)}
          onGoToLogin={() => {
            void checkSetupStatus();
            navigateToLogin();
          }}
        />
      </div>
    );
  }

  if (!serverCapabilities.isStaticClientDeployment && !setupStatusChecked) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 px-5 py-3 bg-slate-900 border border-slate-800 rounded-xl shadow-lg text-xs font-semibold">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
          <span>Verifying installation state...</span>
        </div>
      </div>
    );
  }

  if (
    setupStatus &&
    (setupStatus.status === 'partially_initialized' ||
      setupStatus.status === 'config_error' ||
      setupStatus.status === 'backend_unavailable')
  ) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-rose-800/60 rounded-2xl p-6 space-y-4 text-center">
          <h1 className="text-base font-bold text-rose-200">
            {setupStatus.status === 'backend_unavailable'
              ? 'Database Temporarily Unavailable'
              : 'Setup Recovery Required'}
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {setupStatus.message ||
              'Fresh setup cannot proceed because the database is unavailable or partially initialized.'}
          </p>
          {setupStatus.code && (
            <p className="text-[11px] font-mono text-rose-300/80">
              Diagnostic code: {setupStatus.code}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              void refreshServerCapabilities();
              void checkSetupStatus();
            }}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
          >
            Retry Readiness Check
          </button>
        </div>
      </div>
    );
  }

  if (setupStatus?.status === 'fresh_install') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <DatabaseSetupWizardModal
          isOpen={true}
          mode="create_admin"
          initialSetupStatus={setupStatus}
          onComplete={async (cfg) => {
            await refreshServerCapabilities();
            updateDatabaseConfig(cfg);
            await checkSetupStatus();
          }}
          onAdminCreated={(payload) => void handleAdminCreated(payload)}
          onGoToLogin={() => {
            void checkSetupStatus();
            navigateToLogin();
          }}
        />
      </div>
    );
  }

  // When user is viewing the website (DEFAULT on link visit/search, whether logged in or not)
  if (currentView === 'website') {
    return (
      <CustomerStorefront
        isLandingPage={true}
        onNavigateToLogin={navigateToLogin}
        onNavigateToTerminal={navigateToTerminal}
      />
    );
  }

  // When viewing Login portal
  if (currentView === 'login') {
    if (isAuthenticated) {
      return <MainAppContent onNavigateToWebsite={navigateToWebsite} />;
    }
    return (
      <LoginScreen
        onBackToWebsite={navigateToWebsite}
        onLoginSuccess={navigateToTerminal}
      />
    );
  }

  // When viewing POS / Terminal:
  // If user is authenticated, provide full ERP / POS system
  if (isAuthenticated) {
    return <MainAppContent onNavigateToWebsite={navigateToWebsite} />;
  }

  // If unauthenticated and attempted to access POS terminal directly, prompt login
  return (
    <LoginScreen
      onBackToWebsite={navigateToWebsite}
      onLoginSuccess={navigateToTerminal}
    />
  );
}

export default function App() {
  return (
    <ModuleErrorBoundary moduleName="Application Shell">
      <AppProvider>
        <RootAppRouter />
      </AppProvider>
    </ModuleErrorBoundary>
  );
}
