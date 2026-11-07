import React, { useState, useEffect, useCallback } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar, ActiveTab, TAB_PERMISSIONS_MAP } from './components/Navbar';
import { PosTerminal } from './components/pos/PosTerminal';
import { InventoryManager } from './components/inventory/InventoryManager';
import { VendorManager } from './components/vendors/VendorManager';
import { AccountingDashboard } from './components/accounting/AccountingDashboard';
import { WholesaleManager } from './components/wholesale/WholesaleManager';
import { CustomerStorefront } from './components/storefront/CustomerStorefront';
import { SalesReports } from './components/reports/SalesReports';
import { AnalyseDashboard } from './components/analyse/AnalyseDashboard';
import { WhatsAppCenter } from './components/notifications/WhatsAppCenter';
import { SettingsManager } from './components/settings/SettingsManager';
import { BarcodePrinterManager } from './components/inventory/BarcodePrinterManager';
import { LoginScreen } from './components/auth/LoginScreen';
import { FabricRemnantsManager } from './components/remnants/FabricRemnantsManager';
import { CustomerCreditLedger } from './components/credit/CustomerCreditLedger';
import { InwardPOManager } from './components/inward/InwardPOManager';
import { TailoringManager } from './components/tailoring/TailoringManager';
import { DayClosingManager } from './components/closing/DayClosingManager';
import { StockTransferManager } from './components/transfers/StockTransferManager';
import { RoleDashboard } from './components/dashboard/RoleDashboard';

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

function MainAppContent({ onNavigateToWebsite }: MainAppContentProps) {
  const { storeSettings, activeTab, setActiveTab, currentUser, checkPermission } = useApp();
  const [showWhatsAppCenter, setShowWhatsAppCenter] = useState(false);
  const [selectedBarcodeFabricId, setSelectedBarcodeFabricId] = useState<string | undefined>(undefined);

  // Maintain active terminal view state in localStorage to ensure page refresh stays in POS/ERP
  React.useEffect(() => {
    try {
      localStorage.setItem('textile_current_view', 'pos');
    } catch {}
  }, []);

  // Auto fallback to role dashboard if activeTab is not permitted for current user
  React.useEffect(() => {
    if (activeTab === 'dashboard') return;
    if (Array.isArray(currentUser.allowedModules) && !currentUser.allowedModules.includes(activeTab)) {
      if (activeTab !== 'dashboard') {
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
  }, [activeTab, currentUser.id, currentUser.role, currentUser.allowedModules, currentUser.customPermissions]);

  // Fallback to enabled tab if user was on a tab that was subsequently disabled in Feature Modules settings
  React.useEffect(() => {
    const modules = storeSettings.featureModules;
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

    if (checkTabOff(activeTab)) {
      const candidateTabs: ActiveTab[] = ['pos', 'inventory', 'accounting', 'reports', 'settings'];
      const target = candidateTabs.find((t) => t === 'settings' || !checkTabOff(t)) || 'settings';
      if (target !== activeTab) {
        setActiveTab(target);
      }
    }
  }, [activeTab, storeSettings.featureModules]);

  const handleTabChange = (tab: ActiveTab) => {
    if (tab === 'whatsapp') {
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
      </main>

      {/* Persistent WhatsApp Stream Modal */}
      <WhatsAppCenter
        isOpen={showWhatsAppCenter}
        onClose={() => setShowWhatsAppCenter(false)}
      />
    </div>
  );
}

function RootAppRouter() {
  const { isAuthenticated, storeSettings } = useApp();
  const [currentView, setCurrentView] = useState<AppRouteView>(() => getInitialRoute());

  // Global Theme Synchronization across entire application (Light / Dark / System OS)
  useEffect(() => {
    const themeMode = storeSettings?.themeMode || (typeof window !== 'undefined' ? localStorage.getItem('app_theme_mode') : null) || 'light';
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
    <AppProvider>
      <RootAppRouter />
    </AppProvider>
  );
}
