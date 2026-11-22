import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { StoreFeatureModules } from '../../types';
import {
  ToggleLeft,
  ToggleRight,
  Sliders,
  Scissors,
  CreditCard,
  FileCheck,
  Truck,
  FileSpreadsheet,
  Save,
  Check,
  CheckCircle2,
  Store,
  Layers,
  Barcode,
  Building2,
  Banknote,
  BarChart3,
  TrendingUp,
  Globe,
  MessageSquare,
  FileText,
  ListChecks,
  Image as ImageIcon,
  DollarSign,
  Award,
  Printer,
  Sparkles,
  Search,
  Filter,
  ShieldCheck,
  HelpCircle,
  RefreshCw,
} from 'lucide-react';

export const FeatureModulesTab: React.FC = () => {
  const {
    storeSettings,
    updateStoreSettings,
    addActivityLog,
    currentUser,
    isDummyAdminActive,
    checkPermission,
    checkModuleFeature,
  } = useApp();

  const canModifyFeatureModules =
    currentUser.role === 'super_admin' ||
    isDummyAdminActive ||
    checkPermission('canManageSettings') ||
    checkModuleFeature('settings', 'toggle_feature_modules') ||
    checkModuleFeature('settings', 'tab_feature_modules');

  const defaultModules: StoreFeatureModules = {
    // Navigation Tabs
    enablePos: true,
    enableInventory: true,
    enableBarcodes: true,
    enableRemnants: true,
    enableTailoring: true,
    enableBranchTransfers: true,
    enableStockTransfers: true,
    enableVendors: true,
    enablePurchaseOrders: true,
    enableInwardPO: true,
    enableAccounting: true,
    enableCustomerCredit: true,
    enableDayClosingZReport: true,
    enableWholesale: true,
    enableReports: true,
    enableAnalyse: true,
    enableStorefront: true,
    enableWhatsapp: true,

    // Specialized Sub-Features
    enableBulkCsv: true,
    enableBulkImages: true,
    enableSameBarcodeMultiPrice: true,
    enableOverseasPricing: true,
    enableLoyaltyProgram: true,
    enableActivityLogs: true,
    enablePettyCash: true,
    enableThermalPrinting: true,

    // Parameters
    remnantThresholdMeters: 2.0,
    remnantDiscountPercent: 35,
    autoFlagRemnantOnCut: true,
    remnantBarcodePrefix: 'REM-',

    defaultCustomerCreditLimit: 15000,
    defaultCreditPeriodDays: 30,
    allowOverLimitCreditSale: false,
    allowSalesExceedingLimit: false,
    autoWhatsAppCreditReminder: true,

    requireGrnInspection: true,
    autoGenerateRtvOnShortage: true,
    poPrefix: 'PO-',
    grnPrefix: 'GRN-',

    defaultTailoringLeadDays: 5,
    defaultTailoringDeliveryDays: 5,
    enableTrialFittingStage: true,
    autoNotifyTailoringReady: true,
    defaultStitchingCharges: 450,

    requireDenominationBreakdown: true,
    requireManagerZReportApproval: true,
    allowCashVarianceOverride: true,
    maxAllowableCashVariance: 50,
    denominationsList: [2000, 500, 200, 100, 50, 20, 10, 5, 2, 1],

    requireTransferVerification: true,
    requireDestinationReceiptSignoff: true,
    stnPrefix: 'STN-',
  };

  const currentModules: StoreFeatureModules = {
    ...defaultModules,
    ...(storeSettings.featureModules || {}),
  };

  const [modules, setModules] = useState<StoreFeatureModules>(currentModules);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'tabs' | 'features'>('all');

  const handleToggle = (key: keyof StoreFeatureModules) => {
    if (!canModifyFeatureModules) return;
    setModules((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      // Sync aliases
      if (key === 'enableBranchTransfers') next.enableStockTransfers = next.enableBranchTransfers;
      if (key === 'enableStockTransfers') next.enableBranchTransfers = next.enableStockTransfers;
      if (key === 'enablePurchaseOrders') next.enableInwardPO = next.enablePurchaseOrders;
      if (key === 'enableInwardPO') next.enablePurchaseOrders = next.enableInwardPO;
      return next;
    });
  };

  const handleNumberChange = (key: keyof StoreFeatureModules, val: number) => {
    if (!canModifyFeatureModules) return;
    setModules((prev) => ({
      ...prev,
      [key]: val,
    }));
  };

  const handleStringChange = (key: keyof StoreFeatureModules, val: string) => {
    if (!canModifyFeatureModules) return;
    setModules((prev) => ({
      ...prev,
      [key]: val,
    }));
  };

  const handleSave = () => {
    if (!canModifyFeatureModules) return;
    updateStoreSettings({
      featureModules: modules,
    });

    addActivityLog({
      actionType: 'settings_updated',
      summary: 'Store Feature Modules configuration updated',
      details: 'Feature toggles and operational parameters updated and synchronized with navigation',
      isEditedAction: true,
    });

    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3500);
  };

  const handleEnableAll = () => {
    setModules((prev) => ({
      ...prev,
      enablePos: true,
      enableInventory: true,
      enableBarcodes: true,
      enableRemnants: true,
      enableTailoring: true,
      enableBranchTransfers: true,
      enableStockTransfers: true,
      enableVendors: true,
      enablePurchaseOrders: true,
      enableInwardPO: true,
      enableAccounting: true,
      enableCustomerCredit: true,
      enableDayClosingZReport: true,
      enableWholesale: true,
      enableReports: true,
      enableAnalyse: true,
      enableStorefront: true,
      enableWhatsapp: true,
      enableBulkCsv: true,
      enableBulkImages: true,
      enableSameBarcodeMultiPrice: true,
      enableOverseasPricing: true,
      enableLoyaltyProgram: true,
      enableActivityLogs: true,
      enablePettyCash: true,
      enableThermalPrinting: true,
    }));
  };

  const handleDisableNonEssential = () => {
    setModules((prev) => ({
      ...prev,
      enableRemnants: false,
      enableTailoring: false,
      enableBranchTransfers: false,
      enableStockTransfers: false,
      enablePurchaseOrders: false,
      enableInwardPO: false,
      enableCustomerCredit: false,
      enableDayClosingZReport: false,
      enableWholesale: false,
      enableStorefront: false,
      enableWhatsapp: false,
      enableSameBarcodeMultiPrice: false,
      enableOverseasPricing: false,
      enableLoyaltyProgram: false,
    }));
  };

  const handleResetDefaults = () => {
    setModules(defaultModules);
  };

  // Module items definitions
  interface ModuleCardDef {
    id: keyof StoreFeatureModules;
    name: string;
    description: string;
    tabTarget?: string;
    category: 'tabs' | 'features';
    icon: React.ReactNode;
    iconBg: string;
    iconColor: string;
    renderCustomParams?: () => React.ReactNode;
  }

  const allModulesList: ModuleCardDef[] = [
    // -------------------------------------------------------------
    // NAVIGATION TABS & CORE MODULES
    // -------------------------------------------------------------
    {
      id: 'enablePos',
      name: 'POS Terminal & Express Checkout',
      description: 'Quick barcode scanning, multiple tender modes (Cash, UPI, Card), split payments, draft holds, and thermal printing.',
      tabTarget: 'POS Terminal (Tab: pos)',
      category: 'tabs',
      icon: <Store className="w-5 h-5" />,
      iconBg: 'bg-emerald-50 dark:bg-emerald-950/50',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      id: 'enableInventory',
      name: 'Inventory Master & Fabric Bolts',
      description: 'Track rolls, continuous yards/meters, piece goods, cost prices, suppliers, multi-branch stock levels, and threshold alerts.',
      tabTarget: 'Inventory (Tab: inventory)',
      category: 'tabs',
      icon: <Layers className="w-5 h-5" />,
      iconBg: 'bg-indigo-50 dark:bg-indigo-950/50',
      iconColor: 'text-indigo-600 dark:text-indigo-400',
    },
    {
      id: 'enableBarcodes',
      name: 'Barcode Tag Center & Label Printing',
      description: 'Thermal sticker generation, industrial label formats (50x25, 100x50), secret price cipher encoding, and batch printing.',
      tabTarget: 'Barcodes (Tab: barcodes)',
      category: 'tabs',
      icon: <Barcode className="w-5 h-5" />,
      iconBg: 'bg-amber-50 dark:bg-amber-950/50',
      iconColor: 'text-amber-600 dark:text-amber-400',
    },
    {
      id: 'enableRemnants',
      name: 'Fabric Remnants & Cut-Pieces Clearance',
      description: 'Segregate leftover end-of-bolt fabric pieces into discounted clearance bins with unique barcode stickers.',
      tabTarget: 'Remnants (Tab: remnants)',
      category: 'tabs',
      icon: <Scissors className="w-5 h-5" />,
      iconBg: 'bg-pink-50 dark:bg-pink-950/50',
      iconColor: 'text-pink-600 dark:text-pink-400',
      renderCustomParams: () => (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Cutoff Threshold (Meters)
            </label>
            <input
              type="number"
              step="0.1"
              value={modules.remnantThresholdMeters || 2.0}
              onChange={(e) => handleNumberChange('remnantThresholdMeters', parseFloat(e.target.value) || 2.0)}
              className="w-full px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Clearance Discount %
            </label>
            <input
              type="number"
              value={modules.remnantDiscountPercent || 35}
              onChange={(e) => handleNumberChange('remnantDiscountPercent', parseInt(e.target.value, 10) || 0)}
              className="w-full px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Sticker Prefix
            </label>
            <input
              type="text"
              value={modules.remnantBarcodePrefix || 'REM-'}
              onChange={(e) => handleStringChange('remnantBarcodePrefix', e.target.value)}
              className="w-full px-2.5 py-1 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
        </div>
      ),
    },
    {
      id: 'enableTailoring',
      name: 'Custom Tailoring & Stitching Job-Work',
      description: 'Manage client measurement profiles, tailor job slips, trial fittings, garment stages, and automated delivery notifications.',
      tabTarget: 'Tailoring (Tab: tailoring)',
      category: 'tabs',
      icon: <Scissors className="w-5 h-5" />,
      iconBg: 'bg-purple-50 dark:bg-purple-950/50',
      iconColor: 'text-purple-600 dark:text-purple-400',
      renderCustomParams: () => (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Stitching Turnaround (Days)
            </label>
            <input
              type="number"
              value={modules.defaultTailoringDeliveryDays || 5}
              onChange={(e) => handleNumberChange('defaultTailoringDeliveryDays', parseInt(e.target.value, 10) || 5)}
              className="w-full px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              id="notifyTailor"
              checked={modules.autoNotifyTailoringReady !== false}
              onChange={() => handleToggle('autoNotifyTailoringReady')}
              className="w-4 h-4 text-purple-600 rounded border-slate-300"
            />
            <label htmlFor="notifyTailor" className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              Auto-notify client via WhatsApp on "Ready for Trial" / "Delivered"
            </label>
          </div>
        </div>
      ),
    },
    {
      id: 'enableBranchTransfers',
      name: 'Inter-Branch Stock Transfers (STN)',
      description: 'Dispatch fabric rolls and pieces between locations, generate delivery gate passes, and require destination sign-off.',
      tabTarget: 'Transfers (Tab: transfers)',
      category: 'tabs',
      icon: <Truck className="w-5 h-5" />,
      iconBg: 'bg-teal-50 dark:bg-teal-950/50',
      iconColor: 'text-teal-600 dark:text-teal-400',
      renderCustomParams: () => (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Transfer Prefix
            </label>
            <input
              type="text"
              value={modules.stnPrefix || 'STN-'}
              onChange={(e) => handleStringChange('stnPrefix', e.target.value)}
              className="w-full px-2.5 py-1 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              id="reqDestSign"
              checked={modules.requireDestinationReceiptSignoff !== false}
              onChange={() => handleToggle('requireDestinationReceiptSignoff')}
              className="w-4 h-4 text-teal-600 rounded border-slate-300"
            />
            <label htmlFor="reqDestSign" className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              Require physical destination receipt verification before stock credits
            </label>
          </div>
        </div>
      ),
    },
    {
      id: 'enableVendors',
      name: 'Suppliers, Mills & Vendor Sourcing',
      description: 'Maintain mill directories, purchase histories, outstanding payables, payment vouchers, and bank transfers.',
      tabTarget: 'Vendors (Tab: vendors)',
      category: 'tabs',
      icon: <Building2 className="w-5 h-5" />,
      iconBg: 'bg-sky-50 dark:bg-sky-950/50',
      iconColor: 'text-sky-600 dark:text-sky-400',
    },
    {
      id: 'enablePurchaseOrders',
      name: 'Inward Purchase Orders (PO) & GRN Shortage',
      description: 'Issue procurement orders to mills, record Goods Received Notes (GRN), inspect rolled meters, and debit shortages.',
      tabTarget: 'Inward PO (Tab: purchase_orders)',
      category: 'tabs',
      icon: <FileCheck className="w-5 h-5" />,
      iconBg: 'bg-blue-50 dark:bg-blue-950/50',
      iconColor: 'text-blue-600 dark:text-blue-400',
      renderCustomParams: () => (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              PO Prefix
            </label>
            <input
              type="text"
              value={modules.poPrefix || 'PO-'}
              onChange={(e) => handleStringChange('poPrefix', e.target.value)}
              className="w-full px-2.5 py-1 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              GRN Prefix
            </label>
            <input
              type="text"
              value={modules.grnPrefix || 'GRN-'}
              onChange={(e) => handleStringChange('grnPrefix', e.target.value)}
              className="w-full px-2.5 py-1 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              id="autoRtv"
              checked={modules.autoGenerateRtvOnShortage !== false}
              onChange={() => handleToggle('autoGenerateRtvOnShortage')}
              className="w-4 h-4 text-blue-600 rounded border-slate-300"
            />
            <label htmlFor="autoRtv" className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              Auto-generate RTV Debit Note on delivery shortage
            </label>
          </div>
        </div>
      ),
    },
    {
      id: 'enableAccounting',
      name: 'Double-Entry Accounting & Financial Ledgers',
      description: 'Petty cash registers, day book, profit & loss statement, balance sheet, trial balance, and supplier expense reconciliation.',
      tabTarget: 'Accounting (Tab: accounting)',
      category: 'tabs',
      icon: <Banknote className="w-5 h-5" />,
      iconBg: 'bg-emerald-50 dark:bg-emerald-950/50',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      id: 'enableCustomerCredit',
      name: 'Customer Credit Ledger & Khatabook Accounts',
      description: 'Allow trusted customers to purchase on credit with tracked balances, due dates, credit limits, and WhatsApp reminders.',
      tabTarget: 'Credit Ledger (Tab: credit_ledger)',
      category: 'tabs',
      icon: <CreditCard className="w-5 h-5" />,
      iconBg: 'bg-amber-50 dark:bg-amber-950/50',
      iconColor: 'text-amber-600 dark:text-amber-400',
      renderCustomParams: () => (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Default Credit Limit ({storeSettings.currencySymbol})
            </label>
            <input
              type="number"
              value={modules.defaultCustomerCreditLimit || 15000}
              onChange={(e) => handleNumberChange('defaultCustomerCreditLimit', parseFloat(e.target.value) || 15000)}
              className="w-full px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Credit Period (Days)
            </label>
            <input
              type="number"
              value={modules.defaultCreditPeriodDays || 30}
              onChange={(e) => handleNumberChange('defaultCreditPeriodDays', parseInt(e.target.value, 10) || 30)}
              className="w-full px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              id="allowOverCredit"
              checked={modules.allowSalesExceedingLimit || false}
              onChange={() => handleToggle('allowSalesExceedingLimit')}
              className="w-4 h-4 text-amber-600 rounded border-slate-300"
            />
            <label htmlFor="allowOverCredit" className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              Allow cashiers to exceed limit with manager prompt
            </label>
          </div>
        </div>
      ),
    },
    {
      id: 'enableDayClosingZReport',
      name: 'Day-End Cashier Handover & Z-Reports',
      description: 'Enforce register closure, physical currency denomination counting, manager signoffs, and variance explanations.',
      tabTarget: 'Day Closing (Tab: day_closing)',
      category: 'tabs',
      icon: <FileSpreadsheet className="w-5 h-5" />,
      iconBg: 'bg-violet-50 dark:bg-violet-950/50',
      iconColor: 'text-violet-600 dark:text-violet-400',
      renderCustomParams: () => (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Max Allowable Cash Variance ({storeSettings.currencySymbol})
            </label>
            <input
              type="number"
              value={modules.maxAllowableCashVariance || 50}
              onChange={(e) => handleNumberChange('maxAllowableCashVariance', parseFloat(e.target.value) || 50)}
              className="w-full px-2.5 py-1 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
            />
          </div>
          <div className="flex items-center gap-2 pt-4">
            <input
              type="checkbox"
              id="reqManagerZ"
              checked={modules.requireManagerZReportApproval !== false}
              onChange={() => handleToggle('requireManagerZReportApproval')}
              className="w-4 h-4 text-violet-600 rounded border-slate-300"
            />
            <label htmlFor="reqManagerZ" className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              Require Manager approval before sealing shift report
            </label>
          </div>
        </div>
      ),
    },
    {
      id: 'enableWholesale',
      name: 'Wholesale B2B & Tier Pricing',
      description: 'Bulk order processing, tiered discounts (25m+, 100m+), B2B tax invoicing, and wholesale client catalogs.',
      tabTarget: 'Wholesale (Tab: wholesale)',
      category: 'tabs',
      icon: <Truck className="w-5 h-5" />,
      iconBg: 'bg-blue-50 dark:bg-blue-950/50',
      iconColor: 'text-blue-600 dark:text-blue-400',
    },
    {
      id: 'enableReports',
      name: 'Executive Sales Reports & Analytics',
      description: 'Comprehensive revenue dashboards, tender breakdowns, item profitability, operator performance, and CSV exports.',
      tabTarget: 'Reports (Tab: reports)',
      category: 'tabs',
      icon: <BarChart3 className="w-5 h-5" />,
      iconBg: 'bg-indigo-50 dark:bg-indigo-950/50',
      iconColor: 'text-indigo-600 dark:text-indigo-400',
    },
    {
      id: 'enableAnalyse',
      name: 'Enterprise Deep Business Analytics & BI',
      description: 'Multi-dimensional data intelligence: fast-moving weaves, peak billing hours, supplier cost trends, and customer metrics.',
      tabTarget: 'Analyse (Tab: analyse)',
      category: 'tabs',
      icon: <TrendingUp className="w-5 h-5" />,
      iconBg: 'bg-amber-50 dark:bg-amber-950/50',
      iconColor: 'text-amber-600 dark:text-amber-400',
    },
    {
      id: 'enableStorefront',
      name: 'Digital Online Storefront & Showcase',
      description: 'Public-facing web catalog for retail and wholesale customers with live stock indicators and WhatsApp ordering.',
      tabTarget: 'Web Storefront (Tab: storefront)',
      category: 'tabs',
      icon: <Globe className="w-5 h-5" />,
      iconBg: 'bg-cyan-50 dark:bg-cyan-950/50',
      iconColor: 'text-cyan-600 dark:text-cyan-400',
    },
    {
      id: 'enableWhatsapp',
      name: 'WhatsApp Marketing & Automated CRM Alerts',
      description: 'Auto-send digital checkout receipts, payment vouchers, stock transfer dispatches, and broadcast promotions to customers.',
      tabTarget: 'WhatsApp Center (Tab: whatsapp)',
      category: 'tabs',
      icon: <MessageSquare className="w-5 h-5" />,
      iconBg: 'bg-emerald-50 dark:bg-emerald-950/50',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },

    // -------------------------------------------------------------
    // SPECIALIZED OPERATIONAL SUB-FEATURES
    // -------------------------------------------------------------
    {
      id: 'enableBulkCsv',
      name: 'Bulk CSV Data Import & Export Engine',
      description: 'Zero-autofill bulk inventory ingestion with intelligent column mapping, stock allocations, and instant preview verification.',
      category: 'features',
      icon: <FileText className="w-5 h-5" />,
      iconBg: 'bg-purple-50 dark:bg-purple-950/50',
      iconColor: 'text-purple-600 dark:text-purple-400',
    },
    {
      id: 'enableBulkImages',
      name: 'AI & Barcode Bulk Product Image Matcher',
      description: 'Drag-and-drop batch product photography with auto-matching by SKU, fabric name, or barcode digits.',
      category: 'features',
      icon: <ImageIcon className="w-5 h-5" />,
      iconBg: 'bg-emerald-50 dark:bg-emerald-950/50',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      id: 'enableSameBarcodeMultiPrice',
      name: 'Same Barcode Multi-Price Variants',
      description: 'Assign different pricing tiers (Clearance, Standard, Wholesale, Promotion) under a single shared physical barcode sticker.',
      category: 'features',
      icon: <DollarSign className="w-5 h-5" />,
      iconBg: 'bg-blue-50 dark:bg-blue-950/50',
      iconColor: 'text-blue-600 dark:text-blue-400',
    },
    {
      id: 'enableOverseasPricing',
      name: 'Overseas & Multi-Currency Sourcing Pricing',
      description: 'Foreign base currency calculation (USD, INR, EUR, AED) with automated import duty, freight multiplier, and retail margins.',
      category: 'features',
      icon: <Globe className="w-5 h-5" />,
      iconBg: 'bg-teal-50 dark:bg-teal-950/50',
      iconColor: 'text-teal-600 dark:text-teal-400',
    },
    {
      id: 'enableLoyaltyProgram',
      name: 'Customer Loyalty Points & Rewards Program',
      description: 'Award points per currency spent, tier levels (Silver, Gold, Platinum), and one-click checkout redemption discounts.',
      category: 'features',
      icon: <Award className="w-5 h-5" />,
      iconBg: 'bg-amber-50 dark:bg-amber-950/50',
      iconColor: 'text-amber-600 dark:text-amber-400',
    },
    {
      id: 'enableActivityLogs',
      name: 'System Activity Audit Trail & Log Tracker',
      description: 'Permanent event record of shifts, deletions, edits, and password updates with Super Admin triple confirmation protection.',
      category: 'features',
      icon: <ListChecks className="w-5 h-5" />,
      iconBg: 'bg-purple-50 dark:bg-purple-950/50',
      iconColor: 'text-purple-600 dark:text-purple-400',
    },
    {
      id: 'enablePettyCash',
      name: 'Petty Cash & Daily Expense Register',
      description: 'Record counter disbursements (tea, stationery, maintenance, logistics) with immediate cashier drawer debit.',
      category: 'features',
      icon: <Banknote className="w-5 h-5" />,
      iconBg: 'bg-yellow-50 dark:bg-yellow-950/50',
      iconColor: 'text-yellow-600 dark:text-yellow-400',
    },
    {
      id: 'enableThermalPrinting',
      name: 'Thermal Receipt & Label Hardware Printing',
      description: 'Hardware driver support for 80mm/58mm thermal rolls, custom receipt bolding, and high-contrast ESC/POS rendering.',
      category: 'features',
      icon: <Printer className="w-5 h-5" />,
      iconBg: 'bg-slate-50 dark:bg-slate-800',
      iconColor: 'text-slate-600 dark:text-slate-300',
    },
  ];

  const filteredCards = useMemo(() => {
    return allModulesList.filter((card) => {
      if (selectedCategory !== 'all' && card.category !== selectedCategory) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        card.name.toLowerCase().includes(q) ||
        card.description.toLowerCase().includes(q) ||
        (card.tabTarget && card.tabTarget.toLowerCase().includes(q))
      );
    });
  }, [allModulesList, selectedCategory, searchQuery]);

  const enabledCount = useMemo(() => {
    return allModulesList.filter((m) => modules[m.id] !== false).length;
  }, [allModulesList, modules]);

  return (
    <div className="space-y-6">
      {/* Header & Control Center */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-semibold text-xs tracking-wider uppercase">
            <Sliders className="w-4 h-4" />
            <span>Modular Enterprise Engine</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1">
            Feature Modules & Tab Toggle Controls
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Turn specific business modules, navigation tabs, and operational tools ON or OFF. Disabled modules are immediately hidden from desktop navbar, mobile drawer, and quick menus.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleEnableAll}
            disabled={!canModifyFeatureModules}
            className="px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 rounded-lg transition-colors disabled:opacity-50"
          >
            Enable All ({allModulesList.length})
          </button>
          <button
            type="button"
            onClick={handleDisableNonEssential}
            disabled={!canModifyFeatureModules}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50"
            title="Keep only basic POS, Inventory, Accounts and Reports"
          >
            Lean Store Mode
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={!canModifyFeatureModules}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!canModifyFeatureModules}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all disabled:opacity-50"
          >
            {saveSuccess ? <Check className="w-4 h-4 text-emerald-300" /> : <Save className="w-4 h-4" />}
            <span>{saveSuccess ? 'Changes Saved!' : 'Save Module Configuration'}</span>
          </button>
        </div>
      </div>

      {/* Non-Destructive Complete Hiding Notice */}
      <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl flex items-center gap-2.5 text-indigo-900 dark:text-indigo-200 text-xs">
        <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
        <span>
          <strong>Non-Destructive Hide Mode:</strong> When any tab or sub-feature is toggled OFF, it is completely hidden from every navigation bar, mobile drawer, dashboard shortcut, and settings section as if it does not exist — while preserving all historical data. Re-enabling it restores everything instantly.
        </span>
      </div>

      {/* Success Notification Banner */}
      {saveSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2.5 text-emerald-800 dark:text-emerald-200 text-xs font-medium animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Feature modules updated successfully! Navigation tabs and operational features have synchronized across the entire application.</span>
        </div>
      )}

      {/* Search & Category Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              selectedCategory === 'all'
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-2xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            All Modules ({allModulesList.length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedCategory('tabs')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              selectedCategory === 'tabs'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            Navigation Tabs ({allModulesList.filter((m) => m.category === 'tabs').length})
          </button>
          <button
            type="button"
            onClick={() => setSelectedCategory('features')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
              selectedCategory === 'features'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            Operational Sub-Features ({allModulesList.filter((m) => m.category === 'features').length})
          </button>
        </div>

        <div className="relative min-w-[240px] max-w-sm flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search module or tab by name..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-indigo-500"
          />
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
          {enabledCount} of {allModulesList.length} enabled
        </div>
      </div>

      {/* Modules Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredCards.map((card) => {
          const isEnabled = modules[card.id] !== false;

          return (
            <div
              key={card.id}
              className={`p-4 rounded-xl border transition-all flex flex-col justify-between ${
                isEnabled
                  ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-2xs'
                  : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800/60 opacity-70'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className={`p-2.5 rounded-lg shrink-0 ${card.iconBg} ${card.iconColor}`}>
                      {card.icon}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                          {card.name}
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isEnabled
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {isEnabled ? 'Enabled' : 'Disabled'}
                        </span>
                        {card.tabTarget && (
                          <span className="font-mono text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-1.5 py-0.2 rounded">
                            {card.tabTarget}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {card.description}
                      </p>
                    </div>
                  </div>

                  {/* Toggle Button */}
                  <button
                    type="button"
                    onClick={() => handleToggle(card.id)}
                    className={`text-2xl transition-colors p-1 shrink-0 cursor-pointer ${
                      isEnabled ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-300 dark:text-slate-600 hover:text-slate-400'
                    }`}
                    title={isEnabled ? 'Click to disable' : 'Click to enable'}
                  >
                    {isEnabled ? (
                      <ToggleRight className="w-8 h-8" />
                    ) : (
                      <ToggleLeft className="w-8 h-8" />
                    )}
                  </button>
                </div>

                {/* Additional parameters if enabled */}
                {isEnabled && card.renderCustomParams && card.renderCustomParams()}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Save Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row justify-between items-center gap-3">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Disabled modules will be hidden across top bar tabs, mobile navigation drawer, and bottom ribbons. Settings tab is always protected.
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="flex items-center gap-1.5 px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-bold shadow-xs transition-all w-full sm:w-auto justify-center"
        >
          {saveSuccess ? <Check className="w-4 h-4 text-emerald-300" /> : <Save className="w-4 h-4" />}
          <span>{saveSuccess ? 'Configuration Saved!' : 'Save Module Configuration'}</span>
        </button>
      </div>
    </div>
  );
};
