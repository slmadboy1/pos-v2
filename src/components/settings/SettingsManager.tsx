import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { getActiveDatabaseProvider } from '../../lib/databaseRouter';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  Building2,
  MapPin,
  Receipt,
  Sliders,
  MessageSquare,
  Landmark,
  Database,
  Save,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Edit3,
  Download,
  Upload,
  RotateCcw,
  Store,
  Printer,
  FileSpreadsheet,
  Check,
  X,
  Search,
  Sparkles,
  Image as ImageIcon,
  Tag,
  ShieldCheck,
  ShieldAlert,
  Lock,
  KeyRound,
  FileCheck,
  Eye,
  Bold,
  Type,
  Barcode,
  EyeOff,
  Globe,
  Award,
  Sun,
  Moon,
  Monitor,
  Columns,
  HardDrive,
  ArrowRightLeft,
  Cloud,
  CloudOff,
  RefreshCw,
  Zap,
  LayoutDashboard,
} from 'lucide-react';
import { Location, StoreSettings, ReceiptPartKey, ReceiptFontWeightLevel, ReceiptPartPreference, InvoiceHeaderSettings, DocumentPaperSectionKey, DocumentSectionPaperConfig } from '../../types';
import { DEFAULT_WEB_CUSTOMIZER, INITIAL_STORE_SETTINGS } from '../../data/initialData';
import { DOCUMENT_PAPER_SECTIONS, resolveDocumentPaperProfile } from '../../utils/documentPaperUtils';
import { WORLD_CURRENCIES } from '../../data/currencies';
import {
  buildEmergencyBackupFilename,
  getSuperuserWipeAuthMode,
  verifySuperuserWipeCredentials,
  WIPE_CONFIRMATION_PHRASE,
} from '../../utils/wipeSecurityUtils';
import { validateBackupJsonStructure } from '../../utils/securityUtils';
import {
  BackupSnapshotSummary,
  buildSystemBackupFilename,
  summarizeBackupSnapshot,
} from '../../utils/systemBackupUtils';
import { LogosBrandingTab } from './LogosBrandingTab';
import { CategoriesMastersTab } from './CategoriesMastersTab';
import { AccessControlTab } from './AccessControlTab';
import { DummyAdminTab } from './DummyAdminTab';
import { CommonPrintersTab } from './CommonPrintersTab';
import { BarcodeSettingsTab } from './BarcodeSettingsTab';
import { DatabaseMigrationTab } from './DatabaseMigrationTab';
import { InvoiceHeaderCustomizer } from './InvoiceHeaderCustomizer';
import { FeatureModulesTab } from './FeatureModulesTab';
import { DashboardSettingsTab } from './DashboardSettingsTab';
import { WhatsAppSettingsTab } from './WhatsAppSettingsTab';
import { LoyaltySettingsTab } from './LoyaltySettingsTab';
import { WebCustomizerTab } from './WebCustomizerTab';
import { BulkImageSettingsTab } from './BulkImageSettingsTab';
import { BranchChatManagementSettings } from '../chat/BranchChatManagementSettings';
import { OfflineStorageManagerTab } from './OfflineStorageManagerTab';
import { BranchCustomSettingsTab } from './BranchCustomSettingsTab';
import { InterBranchSettlementTab } from './InterBranchSettlementTab';
import { InventoryVisibilitySettingsTab } from './InventoryVisibilitySettingsTab';
import { resolveFontFamilyCss, getOrgNameFontCssStyle } from '../../utils/customFontManager';
import { extractCleanBranchCode } from '../../utils/invoiceNumberUtils';
import { PosTerminalsSettingsTab } from './PosTerminalsSettingsTab';
import { ReceiptFontStudio } from './ReceiptFontStudio';
import { printTestReceipt, getPartStyle, RECEIPT_WEIGHT_MAP } from '../../utils/printReceipt';
import { useLiveClock, formatLiveReceiptDateTime, resolveReceiptFontSizes } from '../../utils/liveDateTime';

type SettingsTab =
  | 'company'
  | 'pos_terminals'
  | 'web_customizer'
  | 'branch_chat'
  | 'offline_storage'
  | 'feature_modules'
  | 'dashboard_settings'
  | 'bulk_images'
  | 'loyalty'
  | 'logos'
  | 'categories'
  | 'inventory_fields'
  | 'access_control'
  | 'dummy_admin'
  | 'printers'
  | 'barcodes'
  | 'locations'
  | 'inter_branch_clearing'
  | 'invoice'
  | 'receipt_fonts'
  | 'pos_rules'
  | 'whatsapp'
  | 'banks'
  | 'backup'
  | 'database_migration';

export type SettingsCategoryGroup =
  | 'all'
  | 'store_branches'
  | 'pos_sales'
  | 'receipts_hardware'
  | 'catalogs_finance'
  | 'security_system';

export interface SettingsCategoryGroupMeta {
  id: Exclude<SettingsCategoryGroup, 'all'>;
  label: string;
  shortLabel: string;
  icon: string;
  desc: string;
}

export const SETTINGS_CATEGORY_GROUPS: SettingsCategoryGroupMeta[] = [
  { id: 'store_branches', label: 'Store & Multi-Branch', shortLabel: 'Store & Branch', icon: '🏬', desc: 'HQ profile, branch outlets, clearing & web store' },
  { id: 'pos_sales', label: 'POS & Billing Registers', shortLabel: 'POS & Sales', icon: '🖥️', desc: 'Rules, terminals, feature modules, loyalty & chat' },
  { id: 'receipts_hardware', label: 'Receipts, Printing & Hardware', shortLabel: 'Receipts & Print', icon: '🧾', desc: 'Invoicing formats, fonts, thermal printers & barcodes' },
  { id: 'catalogs_finance', label: 'Catalogs, Banking & Automation', shortLabel: 'Catalogs & Finance', icon: '🏷️', desc: 'Master catalogs, bank ledgers, bulk images & WhatsApp' },
  { id: 'security_system', label: 'Security, Cloud & System', shortLabel: 'System & Security', icon: '🛡️', desc: 'Staff roles, offline storage, database & backup' },
];

export interface ReceiptElementDef {
  key: ReceiptPartKey;
  label: string;
  category: 'header' | 'meta' | 'table' | 'totals' | 'footer';
  categoryLabel: string;
  desc: string;
  defaultWeight: ReceiptFontWeightLevel;
}

export const RECEIPT_ELEMENTS: ReceiptElementDef[] = [
  // 1. Header & Store Branding
  { key: 'storeName', label: '1. Store / Brand Name', category: 'header', categoryLabel: 'Store Header', desc: 'Main business title at top of receipt (Heavy uppercase)', defaultWeight: 'extra_bold' },
  { key: 'storeTagline', label: '2. Store Tagline / Subtitle', category: 'header', categoryLabel: 'Store Header', desc: 'Tagline or boutique slogan below store name', defaultWeight: 'normal' },
  { key: 'storeAddress', label: '3. Store Address & Location', category: 'header', categoryLabel: 'Store Header', desc: 'Showroom address, complex, and street location', defaultWeight: 'bold' },
  { key: 'storeContact', label: '4. Phone & Email Contact', category: 'header', categoryLabel: 'Store Header', desc: 'Customer support phone number and official email', defaultWeight: 'bold' },
  { key: 'storeGstin', label: '5. Store Tax ID / GSTIN', category: 'header', categoryLabel: 'Store Header', desc: 'Official merchant tax identification header line', defaultWeight: 'extra_bold' },
  { key: 'receiptTitle', label: '6. Receipt Title (e.g. TAX INVOICE)', category: 'header', categoryLabel: 'Store Header', desc: 'Top document header badge or title box', defaultWeight: 'extra_bold' },
  { key: 'welcomeMessage', label: '7. Welcome Notice Banner', category: 'header', categoryLabel: 'Store Header', desc: 'Greeting message above the store title', defaultWeight: 'bold' },

  // 2. Invoice Metadata & Cashier Info
  { key: 'invoiceNumber', label: '8. Bill / Invoice Number', category: 'meta', categoryLabel: 'Bill Metadata', desc: 'Official invoice identifier series & bill prefix', defaultWeight: 'extra_bold' },
  { key: 'invoiceDate', label: '9. Billing Date & Time', category: 'meta', categoryLabel: 'Bill Metadata', desc: 'Transaction timestamp of checkout', defaultWeight: 'extra_bold' },
  { key: 'counterAndCashier', label: '10. Terminal, Counter & Cashier', category: 'meta', categoryLabel: 'Bill Metadata', desc: 'Cashier name and register counter terminal', defaultWeight: 'bold' },
  { key: 'paymentMethod', label: '11. Payment Mode (CASH/CARD/UPI)', category: 'meta', categoryLabel: 'Bill Metadata', desc: 'Settlement mode: CASH, CARD, UPI, CREDIT', defaultWeight: 'extra_bold' },
  { key: 'customerDetails', label: '12. Customer Name & Phone', category: 'meta', categoryLabel: 'Bill Metadata', desc: 'Purchaser name and contact telephone', defaultWeight: 'extra_bold' },
  { key: 'customerTaxId', label: '13. Buyer Tax ID (GSTIN)', category: 'meta', categoryLabel: 'Bill Metadata', desc: 'B2B purchaser tax registration number', defaultWeight: 'bold' },

  // 3. Items Table Columns & Rows
  { key: 'tableHeaders', label: '14. Table Column Headers', category: 'table', categoryLabel: 'Item Table', desc: 'ITEM, CODE, QTY, RATE, DISC, NET column header bar', defaultWeight: 'extra_bold' },
  { key: 'itemNames', label: '15. Product & Fabric Item Names', category: 'table', categoryLabel: 'Item Table', desc: 'Cloth titles, weaves, and bolt descriptions', defaultWeight: 'extra_bold' },
  { key: 'itemCodes', label: '16. Product Code / SKU', category: 'table', categoryLabel: 'Item Table', desc: 'Inventory SKU or barcode identifier', defaultWeight: 'bold' },
  { key: 'itemQuantities', label: '17. Item Quantities & Units', category: 'table', categoryLabel: 'Item Table', desc: 'Meter lengths (m) or piece counts (pcs)', defaultWeight: 'bold' },
  { key: 'itemRates', label: '18. Unit Rates / Selling Prices', category: 'table', categoryLabel: 'Item Table', desc: 'Unit price per meter or piece', defaultWeight: 'bold' },
  { key: 'itemDiscounts', label: '19. Line Item Discounts', category: 'table', categoryLabel: 'Item Table', desc: 'Barcode discount and promotional deductions', defaultWeight: 'extra_bold' },
  { key: 'itemNetTotals', label: '20. Line Net Payable Totals', category: 'table', categoryLabel: 'Item Table', desc: 'Final line totals after discounts & deductions', defaultWeight: 'extra_bold' },

  // 4. Totals, Savings & Taxes
  { key: 'subtotalRow', label: '21. Subtotal / Gross Sales Row', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Gross total sum before bill-level discounts', defaultWeight: 'bold' },
  { key: 'itemDiscountSummary', label: '22. Item Discounts Summary Row', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Aggregated sum of all item-level discounts', defaultWeight: 'bold' },
  { key: 'billDiscountRow', label: '23. Additional Bill Discount Row', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Special invoice discount percentage or amount', defaultWeight: 'bold' },
  { key: 'totalSavedRow', label: '24. Total Saved (Total Discount) Row', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Total savings breakdown line below subtotal', defaultWeight: 'extra_bold' },
  { key: 'totalSavedBadge', label: '25. ★ TOTAL SAVED Star Highlight Banner ★', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Prominent highlight box showing total saved & percentage off', defaultWeight: 'extra_bold' },
  { key: 'taxBreakup', label: '26. Tax & GST Slabs Breakdown', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Taxable base value and GST calculation lines', defaultWeight: 'bold' },
  { key: 'grandTotal', label: '27. Grand Total Net Payable', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Final payable net bill amount (Largest font)', defaultWeight: 'extra_bold' },
  { key: 'paidAndChange', label: '28. Paid Tendered & Balance Change', category: 'totals', categoryLabel: 'Totals & Savings', desc: 'Cash paid by buyer and change refunded', defaultWeight: 'extra_bold' },

  // 5. Policy & Footer
  { key: 'barcodeQr', label: '29. Receipt Barcode & Serial', category: 'footer', categoryLabel: 'Policy & Footer', desc: 'Scannable barcode rule at bottom of bill', defaultWeight: 'bold' },
  { key: 'returnPolicy', label: '30. Terms & Return Policy Text', category: 'footer', categoryLabel: 'Policy & Footer', desc: 'Store return rules and fabric cutting policies', defaultWeight: 'bold' },
  { key: 'thankYouNote', label: '31. Thank You Tear-Off Closing Note', category: 'footer', categoryLabel: 'Policy & Footer', desc: 'Closing courtesy note: VISIT AGAIN', defaultWeight: 'bold' },
];

export const SettingsManager: React.FC = () => {
  const {
    storeSettings,
    updateStoreSettings,
    fabrics,
    locations,
    currentLocation,
    setCurrentLocationId,
    addLocation,
    updateLocation,
    deleteLocation,
    bankAccounts,
    addBankAccount,
    updateBankAccount,
    deleteBankAccount,
    updateBankAccountBalance,
    exportAllData,
    exportFullSystemBackup,
    restoreFullSystemBackup,
    wipeAllDataExceptSettings,
    currentUser,
    staffUsers,
    checkPermission,
    checkModuleFeature,
    isDummyAdminActive,
    navigationTarget,
    clearNavigationTarget,
    interBranchSettlements,
    cloudDbSyncState,
    lastCloudDbSyncTime,
    syncSettingsWithCloud,
    testCloudDbConnection,
    posTerminals,
  } = useApp();

  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const liveClockNow = useLiveClock();

  const isDummyAdmin = currentUser.isDummyAdmin || isDummyAdminActive;
  const isTrueSuperAdmin =
    currentUser.role === 'super_admin' && !isDummyAdmin && !currentUser.isStaged;
  const isSandboxAccount = isDummyAdmin || Boolean(currentUser.isStaged);
  const pendingInterBranchCount = (interBranchSettlements || []).filter((s) => s.status === 'pending').length;
  const [locationsSubTab, setLocationsSubTab] = useState<'directory' | 'branch_settings' | 'inter_branch'>('directory');

  // Sensitive tabs strictly forbidden for Dummy Admin & Dummy Users (never expose audit masking config)
  const DUMMY_ADMIN_FORBIDDEN_TABS: SettingsTab[] = [
    'dummy_admin',
    'backup',
    'database_migration',
  ];

  const canAccessSettingsTab = (tab: SettingsTab): boolean => {
    // 1. Dummy Admin and staged Dummy Users can NEVER access audit masking, backup, or migration tabs
    if (isSandboxAccount && DUMMY_ADMIN_FORBIDDEN_TABS.includes(tab)) {
      return false;
    }

    // 2. Non-destructive complete hiding for disabled Feature Modules (feature_modules itself is NEVER hidden)
    const fm = storeSettings.featureModules;
    if (fm && tab !== 'feature_modules') {
      if (tab === 'bulk_images' && fm.enableBulkImages === false) return false;
      if (tab === 'loyalty' && fm.enableLoyaltyProgram === false) return false;
      if (tab === 'barcodes' && fm.enableBarcodes === false) return false;
      if (tab === 'whatsapp' && fm.enableWhatsapp === false) return false;
      if (tab === 'web_customizer' && fm.enableStorefront === false) return false;
    }

    // 3. If user has explicit allowedSettingsTabs configured, enforce it strictly (including empty array [])
    if (Array.isArray(currentUser.allowedSettingsTabs)) {
      return currentUser.allowedSettingsTabs.includes(tab);
    }

    // 4. True Super admin or Dummy Admin acting as Super Admin can access all permitted tabs
    if (isTrueSuperAdmin || isDummyAdmin) {
      return true;
    }

    // 5. Granular RBAC Settings Tab matrix key (`settings:tab_<key>`)
    const hasGranularTabAccess = checkModuleFeature('settings', `tab_${tab}`);
    if (tab === 'feature_modules' && (hasGranularTabAccess || checkModuleFeature('settings', 'toggle_feature_modules'))) {
      return true;
    }

    // Sensitive tabs restricted from general non-super-admin staff unless explicitly granted
    if (tab === 'dummy_admin' || tab === 'database_migration') {
      return hasGranularTabAccess;
    }
    if (tab === 'backup') {
      return hasGranularTabAccess || checkPermission('canExportOrResetDb');
    }

    if (hasGranularTabAccess) {
      return true;
    }

    // 6. Legacy fallback permission checks for specialized settings tabs
    if (tab === 'access_control') return checkPermission('canManageStaffAndRoles');
    if (tab === 'locations' || tab === 'inter_branch_clearing') return checkPermission('canManageLocations');
    if (tab === 'categories') return checkPermission('canManageMasterCatalogs');
    if (tab === 'printers') return checkPermission('canManagePrinters');
    if (tab === 'barcodes') return checkPermission('canManageBarcodeCipher') || checkPermission('canPrintBarcodes');
    if (tab === 'loyalty') return checkPermission('canManageLoyalty');
    if (tab === 'web_customizer') return checkPermission('canManageWebCustomizer');
    if (tab === 'bulk_images') return checkPermission('canManageBulkImages');
    if (tab === 'banks') return checkPermission('canAccessAccounting');
    if (tab === 'whatsapp') return checkPermission('canAccessPos') || checkPermission('canManageCustomerCredit');

    return checkPermission('canManageSettings');
  };

  const [activeTab, setActiveTab] = useState<SettingsTab>('company');
  const [settingsCategoryFilter, setSettingsCategoryFilter] = useState<SettingsCategoryGroup>('all');
  const [settingsSearchQuery, setSettingsSearchQuery] = useState('');
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Auto fallback if activeTab is not permitted for current user
  useEffect(() => {
    if (!canAccessSettingsTab(activeTab)) {
      const allTabs: SettingsTab[] = [
        'company', 'pos_terminals', 'feature_modules', 'dashboard_settings', 'bulk_images', 'loyalty', 'logos', 'categories',
        'printers', 'barcodes', 'locations', 'inter_branch_clearing', 'invoice', 'receipt_fonts', 'pos_rules',
        'branch_chat', 'whatsapp', 'banks', 'offline_storage', 'access_control', 'web_customizer',
        'dummy_admin', 'backup', 'database_migration'
      ];
      const firstAllowed = allTabs.find((t) => canAccessSettingsTab(t));
      if (firstAllowed) {
        setActiveTab(firstAllowed);
      }
    }
  }, [activeTab, isDummyAdmin, currentUser.allowedSettingsTabs, currentUser.role, currentUser.customPermissions]);

  // Deep linking to specific subTabs like Master Catalogue & Billing Counters
  useEffect(() => {
    if (navigationTarget && navigationTarget.tab === 'settings') {
      if (navigationTarget.subTab && canAccessSettingsTab(navigationTarget.subTab as SettingsTab)) {
        setActiveTab(navigationTarget.subTab as SettingsTab);
      }
    }
  }, [navigationTarget]);

  // Form states initialized from context settings
  const [formSettings, setFormSettings] = useState<StoreSettings>({ ...storeSettings });
  const formSettingsRef = useRef<StoreSettings>(formSettings);
  formSettingsRef.current = formSettings;

  useEffect(() => {
    setFormSettings({
      ...INITIAL_STORE_SETTINGS,
      ...storeSettings,
      webCustomizer: {
        ...DEFAULT_WEB_CUSTOMIZER,
        ...(INITIAL_STORE_SETTINGS.webCustomizer || {}),
        ...(storeSettings.webCustomizer || {}),
        ...(storeSettings.branchPhoneContacts ? { branchPhoneContacts: storeSettings.branchPhoneContacts } : {}),
      },
      invoiceHeader: {
        ...(INITIAL_STORE_SETTINGS.invoiceHeader || {}),
        ...(storeSettings.invoiceHeader || {}),
      },
      loyaltySettings: {
        ...(INITIAL_STORE_SETTINGS.loyaltySettings || {}),
        ...(storeSettings.loyaltySettings || {}),
      },
      receiptColumns: {
        ...(INITIAL_STORE_SETTINGS.receiptColumns || {}),
        ...(storeSettings.receiptColumns || {}),
      },
    });
  }, [storeSettings]);

  const [isTestingInvoicePrint, setIsTestingInvoicePrint] = useState(false);
  const [receiptElementFilter, setReceiptElementFilter] = useState<'all' | 'header' | 'meta' | 'table' | 'totals' | 'footer'>('all');
  const [receiptElementSearch, setReceiptElementSearch] = useState('');
  const [receiptPreviewPaper, setReceiptPreviewPaper] = useState<'80mm' | '58mm'>(() =>
    formSettings.receiptPaperSize === 'thermal_58mm' ? '58mm' : '80mm'
  );

  useEffect(() => {
    if (formSettings.receiptPaperSize === 'thermal_58mm') {
      setReceiptPreviewPaper('58mm');
    } else {
      setReceiptPreviewPaper('80mm');
    }
  }, [formSettings.receiptPaperSize]);

  const updateReceiptPart = (key: ReceiptPartKey, patch: Partial<ReceiptPartPreference>) => {
    const current = getPartStyle(formSettings, key);
    const newStyles: Partial<Record<ReceiptPartKey, ReceiptPartPreference>> = {
      ...(formSettings.receiptPartStyles || {}),
      [key]: {
        visible: patch.visible !== undefined ? patch.visible : current.visible,
        fontWeight: patch.fontWeight !== undefined ? patch.fontWeight : current.level,
      },
    };

    // Reflect visibility changes back into invoiceHeader to keep them 100% in sync
    const headerUpdates: Partial<InvoiceHeaderSettings> = {};
    if (patch.visible !== undefined) {
      if (key === 'storeContact') {
        headerUpdates.showPhone = patch.visible;
        headerUpdates.showEmail = patch.visible;
      }
      if (key === 'storeName') headerUpdates.showBusinessName = patch.visible;
      if (key === 'storeTagline') headerUpdates.showTagline = patch.visible;
      if (key === 'storeAddress') headerUpdates.showBranchAddress = patch.visible;
      if (key === 'storeGstin') headerUpdates.showGstin = patch.visible;
      if (key === 'counterAndCashier') {
        headerUpdates.showCashierName = patch.visible;
        headerUpdates.showTerminalOrCounter = patch.visible;
      }
      if (key === 'customerDetails') headerUpdates.showCustomerDetails = patch.visible;
      if (key === 'customerTaxId') headerUpdates.showCustomerGstin = patch.visible;
      if (key === 'returnPolicy') headerUpdates.showReturnPolicyNote = patch.visible;
    }

    const next = {
      ...formSettings,
      receiptPartStyles: newStyles,
      invoiceHeader: { ...(formSettings.invoiceHeader || {}), ...headerUpdates },
    };
    setFormSettings(next);
    updateStoreSettings(next);
  };

  const applyReceiptBoldPreset = (preset: 'dark_thermal' | 'standard' | 'light' | 'show_all') => {
    const currentStyles: Partial<Record<ReceiptPartKey, ReceiptPartPreference>> = { ...(formSettings.receiptPartStyles || {}) };
    RECEIPT_ELEMENTS.forEach((elem) => {
      const cur = getPartStyle(formSettings, elem.key);
      if (preset === 'dark_thermal') {
        currentStyles[elem.key] = { visible: cur.visible, fontWeight: 'extra_bold' };
      } else if (preset === 'standard') {
        currentStyles[elem.key] = { visible: cur.visible, fontWeight: elem.defaultWeight };
      } else if (preset === 'light') {
        currentStyles[elem.key] = { visible: cur.visible, fontWeight: 'normal' };
      } else if (preset === 'show_all') {
        currentStyles[elem.key] = { visible: true, fontWeight: cur.level };
      }
    });
    const nextSettings = {
      ...formSettings,
      receiptFontWeight: preset === 'dark_thermal' ? 'extra_bold' : preset === 'light' ? 'normal' : 'bold',
      receiptPartStyles: currentStyles,
    };
    setFormSettings(nextSettings);
    updateStoreSettings(nextSettings);
  };

  const handleInvoiceTestPrint = async () => {
    setIsTestingInvoicePrint(true);
    try {
      const locToUse: Location = {
        ...currentLocation,
        branchSettings: {
          ...(currentLocation.branchSettings || {}),
          useCustomReceiptProfile: false,
        },
      };
      await printTestReceipt(formSettings, locToUse);
      triggerSuccess(`Test bill dispatched to receipt printer with current settings (${formSettings.receiptPaperSize})!`);
    } catch (err) {
      console.error(err);
      triggerSuccess('Unable to launch printer. Please ensure popup blocker is disabled.');
    } finally {
      setIsTestingInvoicePrint(false);
    }
  };

  // Location modal / edit states
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [editingLocationId, setEditingLocationId] = useState<string | null>(null);
  const [locationForm, setLocationForm] = useState<Omit<Location, 'id'>>({
    name: '',
    code: '',
    type: 'showroom',
    address: '',
    phone: '',
    taxNumber: '',
  });

  // Bank account modal states
  const [showBankModal, setShowBankModal] = useState(false);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankForm, setBankForm] = useState<{
    bankName: string;
    accountNumber: string;
    accountType: 'Current Account' | 'Savings Account' | 'Cash Credit / Overdraft';
    branch: string;
    currentBalance: number;
    currency: string;
  }>({
    bankName: '',
    accountNumber: '',
    accountType: 'Current Account',
    branch: '',
    currentBalance: 5000,
    currency: formSettings.currencyCode || 'USD',
  });

  // Backup / restore states
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupStatus, setBackupStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const triggerSuccess = (msg: string) => {
    setSaveSuccessMsg(msg);
    setTimeout(() => {
      setSaveSuccessMsg(null);
    }, 3500);
  };

  const [lastSavedAt, setLastSavedAt] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  const handleSaveSettings = async (e?: React.FormEvent, customSettings?: StoreSettings): Promise<boolean> => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const settingsToSave = customSettings || formSettings;
    const ok = await updateStoreSettings(settingsToSave);
    setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    if (ok) {
      const provider = getActiveDatabaseProvider();
      const dbLabel =
        provider === 'mysql'
          ? 'MySQL Database'
          : provider === 'firestore'
          ? 'Cloud Database (Firestore)'
          : 'Local Storage';
      triggerSuccess(`Store & System Settings successfully persisted to ${dbLabel}!`);
    } else {
      triggerSuccess('Settings updated and stored in queue for cloud synchronization.');
    }
    return ok;
  };

  const updateSetting = <K extends keyof StoreSettings>(key: K, value: StoreSettings[K]) => {
    const next = { ...formSettings, [key]: value };
    setFormSettings(next);
    updateStoreSettings(next);
    setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  };

  const updateSettingsBatch = (patch: Partial<StoreSettings>) => {
    const next = { ...formSettings, ...patch };
    setFormSettings(next);
    updateStoreSettings(next);
    setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  };

  // -------------------------------------------------------------
  // Location Handlers
  // -------------------------------------------------------------
  const handleOpenNewLocation = () => {
    setEditingLocationId(null);
    setLocationForm({
      name: '',
      code: `LOC-${locations.length + 1}`,
      type: 'showroom',
      address: '',
      phone: formSettings.phone,
      taxNumber: formSettings.gstinTaxId,
    });
    setShowLocationModal(true);
  };

  const handleEditLocation = (loc: Location) => {
    setEditingLocationId(loc.id);
    setLocationForm({
      name: loc.name,
      code: loc.code,
      type: loc.type,
      address: loc.address,
      phone: loc.phone,
      taxNumber: loc.taxNumber,
    });
    setShowLocationModal(true);
  };

  const handleSaveLocation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationForm.name.trim() || !locationForm.code.trim()) {
      triggerSuccess('Location name and code are required.');
      return;
    }

    if (editingLocationId) {
      const existingLoc = locations.find((l) => l.id === editingLocationId);
      const nextUpdates: Partial<Location> = { ...locationForm };
      if (existingLoc?.branchSettings?.branchInvoicePrefix) {
        const oldShortFromCode = extractCleanBranchCode(existingLoc);
        const oldShortFromPrefix = extractCleanBranchCode(existingLoc, existingLoc.branchSettings.branchInvoicePrefix);
        if (
          existingLoc.code.trim().toUpperCase() !== locationForm.code.trim().toUpperCase() &&
          oldShortFromPrefix === oldShortFromCode
        ) {
          nextUpdates.branchSettings = {
            ...existingLoc.branchSettings,
            branchInvoicePrefix: '',
          };
        }
      }
      updateLocation(editingLocationId, nextUpdates);
      triggerSuccess(`Location "${locationForm.name}" successfully updated.`);
    } else {
      addLocation(locationForm);
      triggerSuccess(`New location "${locationForm.name}" registered successfully.`);
    }
    setShowLocationModal(false);
  };

  const handleDeleteLocation = (id: string, name: string) => {
    if (locations.length <= 1) {
      triggerSuccess('Cannot delete the primary location. At least one location must remain active.');
      return;
    }
    deleteLocation(id);
    triggerSuccess(`Location "${name}" removed.`);
  };

  // -------------------------------------------------------------
  // Bank Account Handlers
  // -------------------------------------------------------------
  const handleOpenNewBankAccount = () => {
    setEditingBankId(null);
    setBankForm({
      bankName: '',
      accountNumber: '',
      accountType: 'Current Account',
      branch: '',
      currentBalance: 5000,
      currency: formSettings.currencyCode || 'USD',
    });
    setShowBankModal(true);
  };

  const handleOpenEditBankAccount = (b: any) => {
    setEditingBankId(b.id);
    setBankForm({
      bankName: b.bankName,
      accountNumber: b.accountNumber,
      accountType: b.accountType || 'Current Account',
      branch: b.branch || '',
      currentBalance: b.currentBalance ?? 0,
      currency: b.currency || formSettings.currencyCode || 'USD',
    });
    setShowBankModal(true);
  };

  const handleDeleteBankAccount = (id: string, name: string) => {
    deleteBankAccount(id);
    triggerSuccess(`Bank account "${name}" removed from ledger.`);
  };

  const handleSaveBankAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankForm.bankName || !bankForm.accountNumber) {
      triggerSuccess('Bank name and account number are required.');
      return;
    }
    if (editingBankId) {
      updateBankAccount(editingBankId, bankForm);
      triggerSuccess(`Bank account at ${bankForm.bankName} successfully updated.`);
    } else {
      addBankAccount(bankForm);
      triggerSuccess(`Bank account at ${bankForm.bankName} added to accounting ledger.`);
    }
    setShowBankModal(false);
    setEditingBankId(null);
  };

  // -------------------------------------------------------------
  // Backup / Restore Handlers
  // -------------------------------------------------------------
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    jsonText: string;
    summary: BackupSnapshotSummary;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [downloadSafetyBeforeRestore, setDownloadSafetyBeforeRestore] = useState(true);

  const activeDbProviderLabel =
    formSettings.databaseConfig?.activeProvider === 'mysql'
      ? 'MySQL Server'
      : formSettings.databaseConfig?.activeProvider === 'firestore'
      ? 'Cloud Firestore'
      : 'Local Storage';

  const triggerJsonDownload = (jsonStr: string, fileName: string) => {
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadBackup = async () => {
    setIsExportingBackup(true);
    setBackupStatus(null);
    try {
      const result = await exportFullSystemBackup();
      const fileName = buildSystemBackupFilename(result.source);
      triggerJsonDownload(result.json, fileName);
      if (result.warning) {
        setBackupStatus({
          type: 'success',
          message: `Downloaded ${fileName} (${result.recordCount.toLocaleString()} records). Note: ${result.warning}`,
        });
      } else {
        setBackupStatus({
          type: 'success',
          message: `Downloaded complete ${result.source.toUpperCase()} backup: ${fileName} (${result.recordCount.toLocaleString()} records).`,
        });
      }
      triggerSuccess('Complete system backup JSON generated and downloaded.');
    } catch (err: any) {
      setBackupStatus({
        type: 'error',
        message: `Backup export failed: ${err?.message || 'Unexpected error'}`,
      });
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value so the same file can be re-selected immediately
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = String(event.target?.result || '');
        const parsed = JSON.parse(text);
        const validation = validateBackupJsonStructure(parsed);
        if (!validation.valid) {
          setBackupStatus({
            type: 'error',
            message: `Invalid backup file: ${validation.reason || 'Corrupt schema.'}`,
          });
          return;
        }
        const summary = summarizeBackupSnapshot(parsed);
        setRestoreMode('merge');
        setDownloadSafetyBeforeRestore(true);
        setBackupStatus(null);
        setPendingRestore({ fileName: file.name, jsonText: text, summary });
      } catch (err: any) {
        setBackupStatus({
          type: 'error',
          message: `Restore failed: ${err?.message || 'Invalid JSON file'}`,
        });
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setIsRestoringBackup(true);
    try {
      if (downloadSafetyBeforeRestore) {
        try {
          const safety = await exportFullSystemBackup();
          triggerJsonDownload(
            safety.json,
            `textile_suite_PRE_RESTORE_SAFETY_${new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')}.json`
          );
        } catch {
          triggerJsonDownload(
            exportAllData(),
            `textile_suite_PRE_RESTORE_SAFETY_${new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')}.json`
          );
        }
      }

      const result = await restoreFullSystemBackup(pendingRestore.jsonText, { mode: restoreMode });
      if (result.success) {
        setPendingRestore(null);
        setBackupStatus({
          type: 'success',
          message: result.message,
        });
        triggerSuccess('Backup restored successfully.');
      } else {
        setBackupStatus({
          type: 'error',
          message: result.message,
        });
      }
    } catch (err: any) {
      setBackupStatus({
        type: 'error',
        message: `Restore failed: ${err?.message || 'Unexpected error'}`,
      });
    } finally {
      setIsRestoringBackup(false);
    }
  };

  // -------------------------------------------------------------
  // High Security Wipe Protocol State & Handlers
  // -------------------------------------------------------------
  const [showWipeSecurityModal, setShowWipeSecurityModal] = useState(false);
  const [superuserPasswordInput, setSuperuserPasswordInput] = useState('');
  const [showSuperuserPassword, setShowSuperuserPassword] = useState(false);
  const [securityPhraseInput, setSecurityPhraseInput] = useState('');
  const [ackPurgeCheckbox, setAckPurgeCheckbox] = useState(false);
  const [ackSettingsPreserved, setAckSettingsPreserved] = useState(false);
  const [hasDownloadedEmergencyBackup, setHasDownloadedEmergencyBackup] = useState(false);
  const [emergencyBackupFilename, setEmergencyBackupFilename] = useState<string | null>(null);
  const [isDownloadingBackup, setIsDownloadingBackup] = useState(false);
  const [wipeSecurityError, setWipeSecurityError] = useState<string | null>(null);
  const [isWipingData, setIsWipingData] = useState(false);

  const [wipeDangerZoneError, setWipeDangerZoneError] = useState<string | null>(null);

  const getLocalStorageStaffUsers = () => {
    try {
      const raw = localStorage.getItem('textile_staff_users');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const wipeAuthMode = getSuperuserWipeAuthMode(
    currentUser,
    staffUsers,
    getLocalStorageStaffUsers()
  );

  // Mandatory Pre-Wipe Backup Download
  const handleDownloadEmergencyBackup = (): boolean => {
    try {
      setIsDownloadingBackup(true);
      const jsonStr = exportAllData();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const fileName = buildEmergencyBackupFilename();
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setHasDownloadedEmergencyBackup(true);
      setEmergencyBackupFilename(fileName);
      setWipeSecurityError(null);
      triggerSuccess(`Emergency system backup generated and downloaded: ${fileName}`);
      return true;
    } catch (err: any) {
      setWipeSecurityError(`Backup creation failed: ${err?.message || 'Unknown error'}`);
      return false;
    } finally {
      setIsDownloadingBackup(false);
    }
  };

  const handleOpenWipeSecurityModal = () => {
    if (!isTrueSuperAdmin) {
      const deniedMsg =
        'Access Denied: Only the primary Super Admin account can perform a full operational data wipe.';
      setWipeDangerZoneError(deniedMsg);
      setBackupStatus({
        type: 'error',
        message: deniedMsg,
      });
      return;
    }
    setWipeDangerZoneError(null);
    setWipeSecurityError(null);
    setSuperuserPasswordInput('');
    setShowSuperuserPassword(false);
    setSecurityPhraseInput('');
    setAckPurgeCheckbox(false);
    setAckSettingsPreserved(false);
    setHasDownloadedEmergencyBackup(false);
    setEmergencyBackupFilename(null);
    setShowWipeSecurityModal(true);
  };

  const handleExecuteAuthorizedWipe = async () => {
    setWipeSecurityError(null);

    if (!isTrueSuperAdmin) {
      setWipeSecurityError('Access Denied: Only the primary Super Admin can authorize an operational data wipe.');
      return;
    }

    // 1. Mandatory Superuser Credential Verification
    const credentialResult = verifySuperuserWipeCredentials({
      enteredCredential: superuserPasswordInput,
      currentUser,
      staffUsers,
      localStorageStaffUsers: getLocalStorageStaffUsers(),
    });

    if (!credentialResult.authorized) {
      setWipeSecurityError(
        credentialResult.error || 'Authentication failed: Incorrect superuser password. Access denied.'
      );
      return;
    }

    // 2. Strict Confirmation Phrase Check
    if (securityPhraseInput.trim().toUpperCase() !== WIPE_CONFIRMATION_PHRASE) {
      setWipeSecurityError(`Confirmation phrase mismatch. You must type "${WIPE_CONFIRMATION_PHRASE}" exactly.`);
      return;
    }

    // 3. Mandatory Safety Clauses
    if (!ackPurgeCheckbox || !ackSettingsPreserved) {
      setWipeSecurityError('You must acknowledge both security acknowledgment checkboxes.');
      return;
    }

    // 4. Mandatory Backup: Download immediately if user has not downloaded yet
    if (!hasDownloadedEmergencyBackup) {
      const ok = handleDownloadEmergencyBackup();
      if (!ok) {
        setWipeSecurityError('Cannot proceed: Failed to generate mandatory pre-wipe system backup.');
        return;
      }
    }

    // 5. Execute Permanent Cloud Database & Memory Wipe
    setIsWipingData(true);
    try {
      const result = await wipeAllDataExceptSettings();
      if (!result.success && result.errors.length > 0) {
        const previewErr = result.errors.slice(0, 2).join(' | ');
        const partialMsg = `Partial wipe: local & IndexedDB caches wiped (${result.deletedCount} cloud records removed), but ${result.errors.length} cloud collection(s) failed: ${previewErr}`;
        setWipeSecurityError(partialMsg);
        setWipeDangerZoneError(partialMsg);
        setBackupStatus({
          type: 'error',
          message: partialMsg,
        });
      } else {
        setShowWipeSecurityModal(false);
        setWipeDangerZoneError(null);
        const msg = `HIGH SECURITY PROTOCOL COMPLETE: Mandatory backup downloaded, local & IndexedDB caches wiped, and ${result.deletedCount} cloud record(s) removed. Store settings, branding, and branch locations preserved.`;
        setBackupStatus({ type: 'success', message: msg });
        triggerSuccess(msg);
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Unknown error during wipe';
      setWipeSecurityError(`Wipe failed: ${errMsg}`);
      setWipeDangerZoneError(`Wipe failed: ${errMsg}`);
      setBackupStatus({ type: 'error', message: `Wipe failed: ${errMsg}` });
    } finally {
      setIsWipingData(false);
    }
  };

  interface SettingsNavTabDef {
    id: SettingsTab;
    htmlId?: string;
    group: Exclude<SettingsCategoryGroup, 'all'>;
    title: string;
    subtitle: string;
    badge?: React.ReactNode;
    icon: React.ComponentType<{ className?: string }>;
    iconColor?: string;
    isVisible: boolean;
    keywords: string;
  }

  const allSettingsNavTabs: SettingsNavTabDef[] = [
    // 1. Store & Multi-Branch
    {
      id: 'company',
      group: 'store_branches',
      title: 'Global Organization',
      subtitle: 'Enterprise Profile, GSTIN, Currency',
      badge: <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${activeTab === 'company' ? 'bg-indigo-700 text-white' : 'bg-slate-200 text-slate-700'}`}>HQ</span>,
      icon: Building2,
      isVisible: canAccessSettingsTab('company'),
      keywords: 'organization hq company profile gstin pan address currency phone email name tax branch mode enterprise',
    },
    {
      id: 'locations',
      group: 'store_branches',
      title: 'Branch Settings',
      subtitle: 'Receipts, State GST & Outlets',
      badge: <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${activeTab === 'locations' ? 'bg-indigo-700 text-white' : 'bg-slate-200 text-slate-700'}`}>{locations.length}</span>,
      icon: MapPin,
      isVisible: canAccessSettingsTab('locations'),
      keywords: 'branch locations outlets multi branch custom receipt prefix phone address state gst outlets',
    },
    {
      id: 'inter_branch_clearing',
      group: 'store_branches',
      title: 'Inter-Branch Clearing',
      subtitle: 'Cross-Branch Return Accounts',
      badge: pendingInterBranchCount > 0 ? (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${activeTab === 'inter_branch_clearing' ? 'bg-amber-700 text-white' : 'bg-amber-100 text-amber-800'}`}>
          {pendingInterBranchCount} Due
        </span>
      ) : (
        <span className="text-[9px] px-1.5 py-0.2 rounded font-mono text-emerald-600 bg-emerald-50">
          Balanced
        </span>
      ),
      icon: ArrowRightLeft,
      iconColor: 'text-amber-500',
      isVisible: canAccessSettingsTab('inter_branch_clearing'),
      keywords: 'inter branch clearing settlement accounts transfer returns balancing due restock financial',
    },
    {
      id: 'web_customizer',
      htmlId: 'settings-tab-web-customizer',
      group: 'store_branches',
      title: 'Web Page Customizer',
      subtitle: 'Every Element, Offers & Hero',
      badge: <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${activeTab === 'web_customizer' ? 'bg-indigo-700 text-white' : 'bg-cyan-100 text-cyan-800'}`}>ONLINE</span>,
      icon: Globe,
      iconColor: 'text-cyan-500',
      isVisible: canAccessSettingsTab('web_customizer') && (currentUser.role === 'super_admin' || currentUser.role === 'branch_admin' || checkPermission('canManageWebCustomizer')),
      keywords: 'web customizer storefront online catalog hero offers banner colors theme website digital showcase',
    },

    // 2. POS, Registers & Sales
    {
      id: 'pos_rules',
      group: 'pos_sales',
      title: 'POS Terminal & Heading',
      subtitle: 'Heading, Announcement, Tax, Alerts',
      icon: Store,
      isVisible: canAccessSettingsTab('pos_rules'),
      keywords: 'pos rules operational alerts expiry lookahead cheque threshold database terminal counter marquee tax inclusive price floor scanner barcode discount round off',
    },
    {
      id: 'pos_terminals',
      htmlId: 'settings-tab-pos-terminals',
      group: 'pos_sales',
      title: 'POS Terminals',
      subtitle: 'Registers, Floats & Shift Sync',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'pos_terminals' ? 'bg-indigo-700 text-white' : 'bg-emerald-100 text-emerald-800'
        }`}>
          {posTerminals.length} Counters
        </span>
      ),
      icon: Monitor,
      iconColor: 'text-sky-500',
      isVisible: canAccessSettingsTab('pos_terminals'),
      keywords: 'pos terminals registers billing counters cash drawer opening float shifts terminal devices registers',
    },
    {
      id: 'feature_modules',
      group: 'pos_sales',
      title: 'Feature Modules',
      subtitle: 'Enable/Disable 6 Modules',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider ${
          activeTab === 'feature_modules' ? 'bg-indigo-700 text-white' : 'bg-emerald-100 text-emerald-800'
        }`}>
          Configurable
        </span>
      ),
      icon: Sliders,
      isVisible: canAccessSettingsTab('feature_modules'),
      keywords: 'feature modules toggles enable disable tailoring remnants cheques hand exchange petty cash bill tracking',
    },
    {
      id: 'dashboard_settings',
      htmlId: 'settings-tab-dashboard-settings',
      group: 'pos_sales',
      title: 'Dashboard & Widgets',
      subtitle: 'Show / Hide Cards, Alerts & BI Tabs',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider ${
          activeTab === 'dashboard_settings' ? 'bg-indigo-700 text-white' : 'bg-indigo-100 text-indigo-800'
        }`}>
          Layout
        </span>
      ),
      icon: LayoutDashboard,
      iconColor: 'text-indigo-500',
      isVisible: canAccessSettingsTab('dashboard_settings'),
      keywords: 'dashboard settings widgets toggle show hide kpi cards alerts cheque overview executive intelligence operations website analytics mysql',
    },
    {
      id: 'loyalty',
      htmlId: 'settings-tab-loyalty',
      group: 'pos_sales',
      title: 'Customer Loyalty',
      subtitle: 'Points, Discount Rules, Walk-in Phone',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'loyalty' ? 'bg-indigo-700 text-amber-200' : 'bg-amber-100 text-amber-900 border border-amber-300'
        }`}>
          REWARDS
        </span>
      ),
      icon: Award,
      iconColor: 'text-amber-500',
      isVisible: canAccessSettingsTab('loyalty'),
      keywords: 'customer loyalty rewards points tiers silver gold platinum spend discount redemption walk-in phone',
    },
    {
      id: 'branch_chat',
      htmlId: 'settings-tab-branch-chat',
      group: 'pos_sales',
      title: 'Branch Cashier Chat',
      subtitle: 'Auto-Delete, Inquiries & Settings',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'branch_chat' ? 'bg-indigo-700 text-white' : 'bg-amber-100 text-amber-800'
        }`}>
          24h TTL
        </span>
      ),
      icon: MessageSquare,
      iconColor: 'text-indigo-400',
      isVisible: canAccessSettingsTab('branch_chat'),
      keywords: 'branch cashier chat website customer inquiries 24h ttl sla messages live chat messaging',
    },

    // 3. Receipts, Printing & Hardware
    {
      id: 'invoice',
      group: 'receipts_hardware',
      title: 'Invoicing & Receipt Paper',
      subtitle: 'POS, RV, Ledgers, Reports & 80mm/58mm/A4',
      icon: Receipt,
      isVisible: canAccessSettingsTab('invoice'),
      keywords: 'invoice receipt paper size 80mm 58mm a4 a5 branchcodeyymmddxxx numbering prefix sequence terms return policy columns table ledger rv voucher report statement',
    },
    {
      id: 'receipt_fonts',
      group: 'receipts_hardware',
      title: 'Receipt Fonts & Uploads',
      subtitle: 'Custom Brand Fonts, Org & Branch',
      badge: (formSettings.customReceiptFonts?.length ?? 0) > 0 ? (
        <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-emerald-500 text-white font-bold">
          {formSettings.customReceiptFonts?.length}
        </span>
      ) : undefined,
      icon: Type,
      isVisible: canAccessSettingsTab('receipt_fonts'),
      keywords: 'receipt fonts font studio custom ttf woff woff2 brand typography apex branch sub-heading size boldness weight',
    },
    {
      id: 'printers',
      htmlId: 'settings-tab-printers',
      group: 'receipts_hardware',
      title: 'Common Printers',
      subtitle: 'Epson, Star, Zebra, TSC',
      badge: <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${activeTab === 'printers' ? 'bg-indigo-700 text-white' : 'bg-slate-200 text-slate-700'}`}>Hardware</span>,
      icon: Printer,
      iconColor: 'text-indigo-500',
      isVisible: canAccessSettingsTab('printers'),
      keywords: 'printers thermal esc pos epson star hardware cash drawer kick rj11 network ip cut paper receipt hardware',
    },
    {
      id: 'barcodes',
      htmlId: 'settings-tab-barcodes',
      group: 'receipts_hardware',
      title: 'Barcode & Price Cipher',
      subtitle: '0-9 Digits, Repeats, Zebra/TSC',
      badge: (
        <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'barcodes' ? 'bg-indigo-700 text-white' : 'bg-amber-100 text-amber-800'
        }`}>
          Industrial
        </span>
      ),
      icon: Barcode,
      iconColor: 'text-amber-500',
      isVisible: canAccessSettingsTab('barcodes'),
      keywords: 'barcode price cipher secret cost code industrial label sticker thermal printer format zebra tsc encrypt',
    },
    {
      id: 'logos',
      group: 'receipts_hardware',
      title: 'Brand & Printer Logos',
      subtitle: 'Dashboard & Thermal Printer',
      badge: (formSettings.dashboardLogoUrl || formSettings.printerLogoUrl) ? (
        <span className={`w-2 h-2 rounded-full ${activeTab === 'logos' ? 'bg-amber-300' : 'bg-emerald-500'}`} />
      ) : undefined,
      icon: ImageIcon,
      isVisible: canAccessSettingsTab('logos'),
      keywords: 'logos brand printer monochrome thermal logo dashboard favicon watermark image upload receipt branding',
    },

    // 4. Catalogs, Banking & Automation
    {
      id: 'categories',
      htmlId: 'settings-tab-master-catalogue',
      group: 'catalogs_finance',
      title: 'Master Catalogue Settings',
      subtitle: 'Billing Counters, Weaves, Tax Slabs, Units',
      badge: <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono ${activeTab === 'categories' ? 'bg-indigo-700 text-white' : 'bg-slate-200 text-slate-700'}`}>13 Catalogs</span>,
      icon: Tag,
      isVisible: canAccessSettingsTab('categories'),
      keywords: 'master catalogue categories weaves tax slabs units billing counters fabrics cuts grades finishes masters',
    },
    {
      id: 'inventory_fields',
      htmlId: 'settings-tab-inventory-fields',
      group: 'catalogs_finance',
      title: 'Product Form Visibility',
      subtitle: '42 Headers & Default Fields',
      icon: Columns,
      isVisible: canAccessSettingsTab('inventory_fields'),
      keywords: 'product form visibility 42 headers columns manual add fields show hide branch stock',
    },
    {
      id: 'banks',
      group: 'catalogs_finance',
      title: 'Bank Accounts & Ledger',
      subtitle: 'Current & Overdraft Accounts',
      icon: Landmark,
      isVisible: canAccessSettingsTab('banks'),
      keywords: 'banks bank accounts ledger current overdraft balance upi qr cheque clearing deposit reconciliation',
    },
    {
      id: 'bulk_images',
      htmlId: 'settings-tab-bulk-images',
      group: 'catalogs_finance',
      title: 'Bulk Image Upload',
      subtitle: 'Exact Name, SKU, Barcode, WebP',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'bulk_images' ? 'bg-indigo-700 text-white' : 'bg-emerald-100 text-emerald-800'
        }`}>
          Auto-Tag
        </span>
      ),
      icon: ImageIcon,
      iconColor: 'text-emerald-500',
      isVisible: canAccessSettingsTab('bulk_images'),
      keywords: 'bulk image upload matching catalog photos sku barcode webp media library asset pictures',
    },
    {
      id: 'whatsapp',
      group: 'catalogs_finance',
      title: 'WhatsApp Automation',
      subtitle: 'E-Bills, Dispatches, Alerts',
      icon: MessageSquare,
      iconColor: 'text-emerald-500',
      isVisible: canAccessSettingsTab('whatsapp'),
      keywords: 'whatsapp automation cloud api business phone e-bills digital receipts order updates notifications message alerts',
    },

    // 5. Security, Cloud & System
    {
      id: 'access_control',
      htmlId: 'settings-tab-access-control',
      group: 'security_system',
      title: 'Admin Controls & Roles',
      subtitle: 'Super Admin, Branch Admin, Staff',
      badge: <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-bold ${activeTab === 'access_control' ? 'bg-indigo-700 text-white' : 'bg-purple-100 text-purple-800'}`}>RBAC</span>,
      icon: ShieldCheck,
      iconColor: 'text-purple-500',
      isVisible: canAccessSettingsTab('access_control'),
      keywords: 'access control roles permissions rbac admin staff cashiers passcodes security privileges password',
    },
    {
      id: 'offline_storage',
      htmlId: 'settings-tab-offline-storage',
      group: 'security_system',
      title: 'Offline & IndexedDB',
      subtitle: 'Local Cache, Queue & Zero-Lag',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'offline_storage'
            ? 'bg-indigo-700 text-cyan-200'
            : 'bg-cyan-100 text-cyan-900 border border-cyan-300'
        }`}>
          MULTI-GB
        </span>
      ),
      icon: HardDrive,
      iconColor: 'text-cyan-600',
      isVisible: canAccessSettingsTab('offline_storage'),
      keywords: 'offline storage indexeddb local cache sync queue zero lag multi-gb transactions database network disconnected',
    },
    {
      id: 'database_migration',
      htmlId: 'settings-tab-database-migration',
      group: 'security_system',
      title: 'Database Migration',
      subtitle: 'MySQL, PostgreSQL, Cloud Firestore',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'database_migration'
            ? 'bg-indigo-700 text-amber-200'
            : 'bg-amber-100 text-amber-900 border border-amber-300'
        }`}>
          SQL / CLOUD
        </span>
      ),
      icon: Database,
      iconColor: 'text-emerald-600',
      isVisible: canAccessSettingsTab('database_migration'),
      keywords: 'database migration mysql postgresql cloud firestore sql connection authority switch push sync export schema',
    },
    {
      id: 'backup',
      group: 'security_system',
      title: 'Backup, Export & Reset',
      subtitle: 'JSON dump, Full Restore',
      icon: Database,
      iconColor: 'text-amber-500',
      isVisible: canAccessSettingsTab('backup'),
      keywords: 'backup export reset json dump download restore snapshot database archive recovery',
    },
    {
      id: 'dummy_admin',
      htmlId: 'settings-tab-dummy-admin',
      group: 'security_system',
      title: 'Dummy Admin & Masking',
      subtitle: 'Selective Visibility (4-5 of 10)',
      badge: (
        <span className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
          activeTab === 'dummy_admin' ? 'bg-indigo-700 text-amber-200' : 'bg-amber-100 text-amber-900 border border-amber-300'
        }`}>
          AUDIT
        </span>
      ),
      icon: EyeOff,
      iconColor: 'text-amber-500',
      isVisible: canAccessSettingsTab('dummy_admin'),
      keywords: 'dummy admin audit masking hide revenue disguise inspection compliance fake decoy',
    },
  ];

  const visibleNavTabs = allSettingsNavTabs.filter((t) => t.isVisible);

  const filteredNavTabs = visibleNavTabs.filter((t) => {
    if (settingsCategoryFilter !== 'all' && t.group !== settingsCategoryFilter) {
      return false;
    }
    if (settingsSearchQuery.trim()) {
      const q = settingsSearchQuery.toLowerCase().trim();
      const match =
        t.title.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        t.keywords.toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-4 py-4 space-y-4 animate-fadeIn">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-slate-900 text-white rounded-lg shadow-xs">
            <Sliders className="w-6 h-6 text-indigo-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900 tracking-tight">SYSTEM & STORE SETTINGS</h1>
              <span className="text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded">
                Master Config
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure enterprise business identity, branch locations, tax slabs, receipt formatting, and automated workflows.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-semibold shadow-2xs">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Auto-Saved Live</span>
            <span className="text-[10px] text-emerald-600 font-mono">({lastSavedAt})</span>
          </div>

          {/* Database Site Persistence Badge */}
          {cloudDbSyncState === 'syncing' ? (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 border border-blue-200 text-blue-800 rounded-lg text-xs font-semibold shadow-2xs">
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" />
              <span>Saving to DB...</span>
            </div>
          ) : cloudDbSyncState === 'offline' ? (
            <div
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-xs font-semibold shadow-2xs cursor-help"
              title="Saved in browser IndexedDB/localStorage. Will auto-sync to Cloud Firestore once connected."
            >
              <CloudOff className="w-3.5 h-3.5 text-amber-600" />
              <span>DB: Local Cache</span>
            </div>
          ) : (
            <div
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-lg text-xs font-semibold shadow-2xs cursor-help"
              title="All settings persisted on database site in Cloud Firestore document /storeSettings/global_config"
            >
              <Cloud className="w-3.5 h-3.5 text-indigo-600" />
              <span>DB Site: Synced</span>
              <span className="text-[10px] text-indigo-600 font-mono">({lastCloudDbSyncTime || 'Firestore'})</span>
            </div>
          )}

          <button
            type="button"
            onClick={async () => {
              setIsManualSyncing(true);
              const ok = await syncSettingsWithCloud();
              setIsManualSyncing(false);
              if (ok) {
                triggerSuccess('All settings successfully saved to Cloud Database (Firestore /storeSettings/global_config)!');
              } else {
                triggerSuccess('Settings updated locally. Cloud DB sync will retry automatically.');
              }
            }}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-xs flex items-center gap-1.5 border border-slate-300 shadow-xs transition-colors cursor-pointer"
            title="Force push current settings to Firestore database"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-600 ${isManualSyncing ? 'animate-spin' : ''}`} />
            <span>Sync with DB</span>
          </button>

          <button
            onClick={() => handleSaveSettings()}
            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save All</span>
          </button>
        </div>
      </div>

      {/* Cloud Database Site Synchronization Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-xl shadow-xs text-xs">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-indigo-500/20 text-indigo-300 rounded-md border border-indigo-500/30">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-white tracking-wide">DATABASE SITE PERSISTENCE:</span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                ACTIVE (FIRESTORE)
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              All settings tabs auto-save to Cloud Firestore (<code className="text-indigo-300 font-mono">/storeSettings/global_config</code>) with real-time multi-terminal replication.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const res = await testCloudDbConnection();
              if (res.success) {
                triggerSuccess(`Database connection verified! Cloud Firestore latency: ${res.latencyMs}ms`);
              } else {
                triggerSuccess(`Database status notice: ${res.error || 'Local cache active'}`);
              }
            }}
            className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white rounded text-[11px] font-semibold border border-white/20 transition-colors cursor-pointer flex items-center gap-1"
          >
            <Zap className="w-3 h-3 text-amber-300" />
            <span>Test DB Ping</span>
          </button>
        </div>
      </div>

      {/* Success Notification Alert */}
      {saveSuccessMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2 text-xs text-emerald-800 animate-fadeIn">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{saveSuccessMsg}</span>
          </div>
          <button
            onClick={() => setSaveSuccessMsg(null)}
            className="text-emerald-700 hover:text-emerald-900 text-xs font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Category Filter Pills & Search Bar (Shortens and organizes settings into 5 logical domains) */}
      <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 text-xs">
        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1 hidden sm:inline">
            Domain:
          </span>
          <button
            type="button"
            onClick={() => setSettingsCategoryFilter('all')}
            className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              settingsCategoryFilter === 'all'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <span>All Settings</span>
            <span
              className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                settingsCategoryFilter === 'all'
                  ? 'bg-indigo-700 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {visibleNavTabs.length}
            </span>
          </button>
          {SETTINGS_CATEGORY_GROUPS.map((grp) => {
            const count = visibleNavTabs.filter((t) => t.group === grp.id).length;
            if (count === 0) return null;
            const isSelected = settingsCategoryFilter === grp.id;
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => setSettingsCategoryFilter(grp.id)}
                className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
                title={grp.desc}
              >
                <span>{grp.icon}</span>
                <span>{grp.shortLabel}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    isSelected
                      ? 'bg-indigo-700 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Quick Search */}
        <div className="relative w-full md:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={settingsSearchQuery}
            onChange={(e) => setSettingsSearchQuery(e.target.value)}
            placeholder="Search settings (e.g. font, tax, printer, mysql)..."
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white text-slate-800"
          />
          {settingsSearchQuery && (
            <button
              type="button"
              onClick={() => setSettingsSearchQuery('')}
              className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Mobile & Tablet Quick Settings Module Selector (hidden on desktop) */}
      <div className="lg:hidden bg-white p-3 rounded-xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-700">Select Settings Module:</span>
          <span className="text-[10px] text-indigo-600 font-mono font-bold uppercase">
            Active: {activeTab.replace('_', ' ')}
          </span>
        </div>
        <select
          aria-label="Settings Module"
          value={activeTab}
          onChange={(e) => setActiveTab(e.target.value as SettingsTab)}
          className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {SETTINGS_CATEGORY_GROUPS.map((grp) => {
            const tabsInGrp = visibleNavTabs.filter((t) => t.group === grp.id);
            if (tabsInGrp.length === 0) return null;
            return (
              <optgroup key={grp.id} label={`${grp.icon} ${grp.label}`}>
                {tabsInGrp.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    {tab.title}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </div>

      {/* Main Settings Body */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Navigation Sidebar (hidden on mobile, visible on desktop) */}
        <div className="hidden lg:block lg:col-span-1 space-y-3 bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs h-fit max-h-[calc(100vh-140px)] overflow-y-auto">
          {/* Header indicator & filter status */}
          <div className="flex items-center justify-between px-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            <span>
              {settingsSearchQuery
                ? `Results (${filteredNavTabs.length})`
                : settingsCategoryFilter === 'all'
                ? 'All Settings (Grouped)'
                : SETTINGS_CATEGORY_GROUPS.find((g) => g.id === settingsCategoryFilter)?.label}
            </span>
            {(settingsCategoryFilter !== 'all' || settingsSearchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSettingsCategoryFilter('all');
                  setSettingsSearchQuery('');
                }}
                className="text-indigo-600 hover:underline normal-case font-semibold cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          {filteredNavTabs.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-lg border border-dashed border-slate-200">
              <p>No settings matching "{settingsSearchQuery}"</p>
              <button
                type="button"
                onClick={() => {
                  setSettingsSearchQuery('');
                  setSettingsCategoryFilter('all');
                }}
                className="mt-2 text-indigo-600 font-semibold hover:underline cursor-pointer block mx-auto text-xs"
              >
                Reset filters
              </button>
            </div>
          ) : settingsCategoryFilter !== 'all' || settingsSearchQuery ? (
            /* Compact list when filtered to a single category or active search query */
            <div className="space-y-1">
              {filteredNavTabs.map((tab) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={tab.htmlId}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isSelected ? 'text-white' : tab.iconColor || 'text-slate-500'}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">{tab.title}</span>
                        {tab.badge}
                      </div>
                      <div className={`text-[10px] truncate ${isSelected ? 'text-indigo-200' : 'text-slate-400'}`}>
                        {tab.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            /* Grouped layout with compact section headers when viewing "All" */
            <div className="space-y-3">
              {SETTINGS_CATEGORY_GROUPS.map((grp) => {
                const tabsInGrp = visibleNavTabs.filter((t) => t.group === grp.id);
                if (tabsInGrp.length === 0) return null;
                return (
                  <div key={grp.id} className="space-y-1">
                    <div className="flex items-center justify-between px-2 pt-1 pb-0.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-100">
                      <span className="flex items-center gap-1">
                        <span>{grp.icon}</span>
                        <span>{grp.label}</span>
                      </span>
                      <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                        {tabsInGrp.length}
                      </span>
                    </div>
                    {tabsInGrp.map((tab) => {
                      const Icon = tab.icon;
                      const isSelected = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          id={tab.htmlId}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${isSelected ? 'text-white' : tab.iconColor || 'text-slate-500'}`} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate">{tab.title}</span>
                              {tab.badge}
                            </div>
                            <div className={`text-[10px] truncate ${isSelected ? 'text-indigo-200' : 'text-slate-400'}`}>
                              {tab.subtitle}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Content Area */}
        <div className="lg:col-span-3">
          {/* TAB: POS TERMINALS & COUNTERS (SETTINGS ONLY) */}
          {activeTab === 'pos_terminals' && <PosTerminalsSettingsTab />}

          {/* TAB 1: COMPANY & STORE PROFILE */}
          {activeTab === 'company' && (
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-5">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Global Organization Settings (Enterprise HQ Master)
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200">
                    Master Organization Defaults
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Master organization identity, central tax registration, and default currency applied across all branches. Local showrooms and outlets can customize branch-wise receipts, contact details, state GSTINs, and cross-branch return rules in <strong>Branch Settings</strong>.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Company / Trade Name *</label>
                  <input
                    type="text"
                    value={formSettings.businessName}
                    onChange={(e) => updateSetting('businessName', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="e.g. Royal Silk Mills & Handloom Emporium"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Business Tagline / Subtitle</label>
                  <input
                    type="text"
                    value={formSettings.tagline}
                    onChange={(e) => updateSetting('tagline', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="e.g. Wholesale & Retail Master Weavers Since 1984"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Tax ID / Business Reg No *</label>
                  <input
                    type="text"
                    value={formSettings.gstinTaxId}
                    onChange={(e) => updateSetting('gstinTaxId', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none uppercase"
                    placeholder="e.g. TX-9921-M1"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Business Registration No / Tax Code</label>
                  <input
                    type="text"
                    value={formSettings.panNumber}
                    onChange={(e) => updateSetting('panNumber', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none uppercase"
                    placeholder="e.g. TX-9921M"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Official Contact Phone *</label>
                  <input
                    type="text"
                    value={formSettings.phone}
                    onChange={(e) => updateSetting('phone', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="e.g. +1 (555) 902-8821"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Official Accounts / Billing Email</label>
                  <input
                    type="email"
                    value={formSettings.email}
                    onChange={(e) => updateSetting('email', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="e.g. accounts@royalsilkmills.com"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">Registered Head Office Address</label>
                  <textarea
                    rows={2}
                    value={formSettings.address}
                    onChange={(e) => updateSetting('address', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="e.g. 42 Heritage Weaver Lane, Design District"
                  />
                </div>

                {/* Global Currency & Country Settings - English Universal, Sri Lanka Primary Focus */}
                <div className="sm:col-span-2 pt-3 border-t border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-slate-800 text-xs">
                        <Globe className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Currency & Country Settings (Worldwide English Standard)</span>
                      </div>
                      <span className="text-[11px] text-slate-500">
                        Works for any country globally in English. Primary market focus: Sri Lanka.
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        updateSettingsBatch({
                          currencyCode: 'LKR',
                          currencySymbol: 'Rs',
                        })
                      }
                      className="px-2.5 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      title="Quickly set store currency to Sri Lankan Rupee (LKR / Rs)"
                    >
                      <span>🇱🇰</span>
                      <span>Set to Sri Lanka (LKR - Rs)</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Country / Currency (English)
                      </label>
                      <select
                        value={
                          WORLD_CURRENCIES.find(
                            (c) =>
                              c.code === formSettings.currencyCode &&
                              c.symbol === formSettings.currencySymbol
                          )?.code ||
                          WORLD_CURRENCIES.find((c) => c.code === formSettings.currencyCode)?.code ||
                          'custom'
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === 'custom') return;
                          const found = WORLD_CURRENCIES.find((c) => c.code === val);
                          if (found) {
                            updateSettingsBatch({
                              currencyCode: found.code,
                              currencySymbol: found.symbol,
                            });
                          }
                        }}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                      >
                        <optgroup label="Primary Market & Featured">
                          <option value="LKR">🇱🇰 Sri Lanka (LKR - Rs) [PRIMARY]</option>
                          <option value="USD">🇺🇸 United States (USD - $)</option>
                          <option value="EUR">🇪🇺 European Union (EUR - €)</option>
                          <option value="GBP">🇬🇧 United Kingdom (GBP - £)</option>
                          <option value="INR">🇮🇳 India (INR - ₹)</option>
                          <option value="AED">🇦🇪 United Arab Emirates (AED - AED)</option>
                          <option value="SAR">🇸🇦 Saudi Arabia (SAR - SAR)</option>
                          <option value="SGD">🇸🇬 Singapore (SGD - S$)</option>
                          <option value="AUD">🇦🇺 Australia (AUD - A$)</option>
                          <option value="CAD">🇨🇦 Canada (CAD - C$)</option>
                          <option value="MVR">🇲🇻 Maldives (MVR - Rf)</option>
                        </optgroup>
                        <optgroup label="All Worldwide Countries (English)">
                          {WORLD_CURRENCIES.filter(
                            (c) =>
                              !['LKR', 'USD', 'EUR', 'GBP', 'INR', 'AED', 'SAR', 'SGD', 'AUD', 'CAD', 'MVR'].includes(
                                c.code
                              )
                          ).map((c) => (
                            <option key={`${c.country}-${c.code}`} value={c.code}>
                              {c.country} ({c.code} - {c.symbol})
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Custom">
                          <option value="custom">Other / Custom Currency</option>
                        </optgroup>
                      </select>
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Currency Symbol (Display) *
                      </label>
                      <input
                        type="text"
                        value={formSettings.currencySymbol}
                        onChange={(e) =>
                          updateSetting('currencySymbol', e.target.value)
                        }
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        placeholder="e.g. Rs, $, €, £"
                      />
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        ISO Currency Code *
                      </label>
                      <input
                        type="text"
                        value={formSettings.currencyCode}
                        onChange={(e) =>
                          updateSetting('currencyCode', e.target.value.toUpperCase().trim())
                        }
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        placeholder="e.g. LKR, USD, EUR"
                      />
                    </div>
                  </div>

                  {/* Formatted Price Preview Card */}
                  <div className="px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-indigo-900 font-medium">Price Display Preview:</span>
                      <span className="font-mono font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                        {formSettings.currencySymbol} 2,450.00
                      </span>
                      <span className="text-slate-400">|</span>
                      <span className="text-indigo-900 font-medium">Invoice Total:</span>
                      <span className="font-mono font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                        {formSettings.currencySymbol} 48,900.00
                      </span>
                    </div>
                    <span className="text-[10px] text-indigo-600 font-mono font-bold">
                      ISO: {formSettings.currencyCode || 'LKR'} (English Universal)
                    </span>
                  </div>
                </div>

                {/* System Theme Mode Selector (Light / Dark / System OS) */}
                <div className="sm:col-span-2 pt-3 border-t border-slate-200 space-y-3">
                  <div>
                    <div className="flex items-center gap-1.5 font-bold text-slate-800 text-xs">
                      <Sun className="w-3.5 h-3.5 text-amber-500" />
                      <span>System Theme Mode</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        LIGHT / DARK / SYSTEM
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Configure default interface appearance for POS terminals and backoffice workstations.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      {
                        mode: 'light',
                        title: 'Light Theme',
                        desc: 'Crisp, high-contrast light mode optimized for daytime showroom counters',
                        icon: Sun,
                        color: 'text-amber-500',
                        bg: 'bg-amber-50',
                      },
                      {
                        mode: 'dark',
                        title: 'Dark Theme',
                        desc: 'Deep slate dark interface reduces glare in evening and dim retail settings',
                        icon: Moon,
                        color: 'text-indigo-400',
                        bg: 'bg-slate-900 text-white',
                      },
                      {
                        mode: 'system',
                        title: 'System OS Match',
                        desc: 'Automatically adapts to operating system light or dark preferences',
                        icon: Monitor,
                        color: 'text-emerald-500',
                        bg: 'bg-emerald-50',
                      },
                    ].map((t) => {
                      const isSelected = (formSettings.themeMode || 'light') === t.mode;
                      const IconComp = t.icon;
                      return (
                        <button
                          key={t.mode}
                          type="button"
                          onClick={() => updateSetting('themeMode', t.mode as any)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                            isSelected
                              ? 'border-indigo-600 ring-2 ring-indigo-500/30 bg-indigo-50/50 shadow-xs'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                              <IconComp className="w-4 h-4" />
                            </div>
                            {isSelected && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 text-xs">{t.title}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{t.desc}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live Preview Box */}
              <div className="mt-4 p-4 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Invoice Header Preview</span>
                </div>
                <div className="bg-white p-3 border border-slate-300 rounded shadow-2xs text-center max-w-sm mx-auto space-y-1 font-mono text-xs">
                  <div
                    className="font-bold text-sm text-slate-900 uppercase tracking-wide"
                    style={getOrgNameFontCssStyle(formSettings, { includeSize: false })}
                  >
                    {formSettings.businessName || 'Business Name'}
                  </div>
                  <div className="text-[10px] text-slate-500 italic">{formSettings.tagline}</div>
                  <div className="text-[10px] text-slate-600">{formSettings.address}</div>
                  <div className="text-[10px] text-slate-700">
                    {formSettings.gstinTaxId ? <span>Tax ID: <strong>{formSettings.gstinTaxId}</strong></span> : null}
                    {formSettings.gstinTaxId && formSettings.phone ? <span> | </span> : null}
                    {formSettings.phone ? <span>Ph: <strong>{formSettings.phone}</strong></span> : <span className="text-slate-400 italic">No phone set</span>}
                  </div>
                </div>
              </div>

              {/* Quick shortcut to Logos tab */}
              <div className="mt-3 p-3 bg-indigo-50/50 border border-indigo-100 rounded-lg flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div className="text-xs text-slate-700">
                    <span className="font-bold">Looking to upload store logos?</span> Upload Dashboard & Thermal Printer graphics in Brand & Printer Logos.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('logos')}
                  className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 font-bold rounded text-xs border border-indigo-200 shrink-0 cursor-pointer"
                >
                  Manage Logos &rarr;
                </button>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end">
                <button
                  onClick={() => handleSaveSettings()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Store Profile</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB: FEATURE MODULES CONFIGURATION */}
          {activeTab === 'feature_modules' && <FeatureModulesTab />}

          {/* TAB: DASHBOARD LAYOUT & WIDGET VISIBILITY */}
          {activeTab === 'dashboard_settings' && (
            <DashboardSettingsTab onNotify={triggerSuccess} />
          )}

          {/* TAB: CUSTOMER LOYALTY DISCOUNT & REWARDS SETUP */}
          {activeTab === 'loyalty' && <LoyaltySettingsTab />}

          {/* TAB: BRAND LOGOS & PRINTER SETTINGS */}
          {activeTab === 'logos' && (
            <LogosBrandingTab
              formSettings={formSettings}
              setFormSettings={setFormSettings}
              currentLocation={currentLocation}
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
            />
          )}

          {/* TAB: MASTER CATALOGS & CATEGORIES */}
          {activeTab === 'categories' && (
            <CategoriesMastersTab
              formSettings={formSettings}
              setFormSettings={setFormSettings}
              fabrics={fabrics}
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
              initialCatalogFilter={navigationTarget?.tab === 'settings' ? navigationTarget.filter : undefined}
            />
          )}

          {/* TAB: PRODUCT FORM FIELD VISIBILITY (42 HEADERS) */}
          {activeTab === 'inventory_fields' && (
            <InventoryVisibilitySettingsTab
              formSettings={formSettings}
              setFormSettings={setFormSettings}
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
            />
          )}

          {/* TAB: WEB PAGE CUSTOMIZER */}
          {activeTab === 'web_customizer' && (
            <WebCustomizerTab
              formSettings={formSettings}
              setFormSettings={setFormSettings}
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
              onPreviewWebPage={() => {
                handleSaveSettings();
                try {
                  localStorage.setItem('textile_current_view', 'website');
                  window.location.hash = '#/store';
                  window.dispatchEvent(new Event('hashchange'));
                } catch {}
              }}
            />
          )}

          {/* TAB: WEBSITE-TO-BRANCH-CASHIER TEMPORARY CHAT */}
          {activeTab === 'branch_chat' && (
            <BranchChatManagementSettings />
          )}

          {/* TAB: OFFLINE MODE & INDEXEDDB CACHING ARCHITECTURE */}
          {activeTab === 'offline_storage' && (
            <OfflineStorageManagerTab />
          )}

          {/* TAB: ADMIN CONTROLS & STAFF ROLES */}
          {activeTab === 'access_control' && (
            <AccessControlTab
              formSettings={formSettings}
              setFormSettings={setFormSettings}
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
            />
          )}

          {/* TAB: DUMMY ADMIN & AUDIT MASKING */}
          {activeTab === 'dummy_admin' && canAccessSettingsTab('dummy_admin') && (
            <DummyAdminTab />
          )}

          {/* TAB: COMMON HARDWARE PRINTERS */}
          {activeTab === 'printers' && (
            <CommonPrintersTab
              formSettings={formSettings}
              setFormSettings={setFormSettings}
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
            />
          )}

          {/* TAB: BARCODE HARDWARE & SECRET PRICE CIPHER */}
          {activeTab === 'barcodes' && (
            <BarcodeSettingsTab
              formSettings={formSettings}
              setFormSettings={setFormSettings}
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
            />
          )}

          {/* TAB 2: BRANCH & SHOWROOM LOCATIONS */}
          {activeTab === 'locations' && (
            <div className="space-y-4">
              {/* Sub-Navigation for Branch Locations */}
              <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setLocationsSubTab('directory')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      locationsSubTab === 'directory'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Showrooms & Directory ({locations.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLocationsSubTab('branch_settings')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      locationsSubTab === 'branch_settings'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Custom Branch Settings & Receipts</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLocationsSubTab('inter_branch')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      locationsSubTab === 'inter_branch'
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>Inter-Branch Clearing</span>
                    {pendingInterBranchCount > 0 && (
                      <span className="text-[10px] px-1.5 py-0.2 rounded font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
                        {pendingInterBranchCount} Due
                      </span>
                    )}
                  </button>
                </div>

                {locationsSubTab === 'directory' && (
                  <button
                    onClick={handleOpenNewLocation}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Location</span>
                  </button>
                )}
              </div>

              {locationsSubTab === 'directory' && (
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                      Branch Showrooms & Warehouses ({locations.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Manage multi-location retail outlets, wholesale fulfillment centers, and weaving mill points.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {locations.map((loc) => {
                      const isCurrent = loc.id === currentLocation.id;

                      return (
                        <div
                          key={loc.id}
                          className={`p-3.5 rounded-lg border transition-all flex flex-wrap items-center justify-between gap-3 ${
                            isCurrent
                              ? 'border-indigo-500 bg-indigo-50/40 shadow-xs'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${isCurrent ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                              <MapPin className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-slate-900 text-xs sm:text-sm">{loc.name}</span>
                                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200 font-semibold">
                                  {loc.code}
                                </span>
                                <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800">
                                  {loc.type.replace('_', ' ')}
                                </span>
                                {isCurrent && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 flex items-center gap-0.5">
                                    <Check className="w-3 h-3" /> Active Terminal
                                  </span>
                                )}
                                {loc.branchSettings?.useCustomReceiptProfile && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 border border-purple-200">
                                    Custom Receipt Active
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 mt-1">{loc.address}</div>
                              <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                                Ph: {loc.phone} | GST: {loc.taxNumber}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setLocationsSubTab('branch_settings')}
                              className="px-2.5 py-1 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded transition-colors flex items-center gap-1 cursor-pointer"
                              title="Customize Receipts & Settings for this Branch"
                            >
                              <Receipt className="w-3 h-3" />
                              <span>Receipt & Settings</span>
                            </button>
                            {!isCurrent && (
                              <button
                                onClick={() => setCurrentLocationId(loc.id)}
                                className="px-2.5 py-1 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded transition-colors cursor-pointer"
                              >
                                Switch to This
                              </button>
                            )}
                            <button
                              onClick={() => handleEditLocation(loc)}
                              className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                              title="Edit Location"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteLocation(loc.id, loc.name)}
                              disabled={locations.length <= 1}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded disabled:opacity-30 transition-colors cursor-pointer"
                              title="Delete Location"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {locationsSubTab === 'branch_settings' && (
                <BranchCustomSettingsTab onNotify={triggerSuccess} />
              )}

              {locationsSubTab === 'inter_branch' && (
                <InterBranchSettlementTab onNotify={triggerSuccess} />
              )}
            </div>
          )}

          {/* TAB: DIRECT INTER-BRANCH CLEARING LEDGER */}
          {activeTab === 'inter_branch_clearing' && (
            <InterBranchSettlementTab onNotify={triggerSuccess} />
          )}

          {/* TAB 3: INVOICE, RECEIPT & PRINTING */}
          {activeTab === 'invoice' && (
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-6">
              {/* Granular Editable Invoice Header Section */}
              <InvoiceHeaderCustomizer
                settings={formSettings}
                location={currentLocation}
                onUpdateHeader={(newHeader) => {
                  const partStyles = { ...(formSettings.receiptPartStyles || {}) };
                  if (newHeader.showPhone !== undefined) {
                    partStyles.storeContact = {
                      ...(partStyles.storeContact || { weight: 'bold', visible: true }),
                      visible: newHeader.showPhone,
                    };
                  }
                  if (newHeader.showBusinessName !== undefined) {
                    partStyles.storeName = {
                      ...(partStyles.storeName || { weight: 'extra_bold', visible: true }),
                      visible: newHeader.showBusinessName,
                    };
                  }
                  if (newHeader.showTagline !== undefined) {
                    partStyles.storeTagline = {
                      ...(partStyles.storeTagline || { weight: 'normal', visible: true }),
                      visible: newHeader.showTagline,
                    };
                  }
                  if (newHeader.showBranchAddress !== undefined) {
                    partStyles.storeAddress = {
                      ...(partStyles.storeAddress || { weight: 'bold', visible: true }),
                      visible: newHeader.showBranchAddress,
                    };
                  }
                  if (newHeader.showGstin !== undefined) {
                    partStyles.storeGstin = {
                      ...(partStyles.storeGstin || { weight: 'extra_bold', visible: true }),
                      visible: newHeader.showGstin,
                    };
                  }
                  if (newHeader.showCashierName !== undefined || newHeader.showTerminalOrCounter !== undefined) {
                    partStyles.counterAndCashier = {
                      ...(partStyles.counterAndCashier || { weight: 'bold', visible: true }),
                      visible: (newHeader.showCashierName || newHeader.showTerminalOrCounter) ?? true,
                    };
                  }
                  if (newHeader.showCustomerDetails !== undefined) {
                    partStyles.customerDetails = {
                      ...(partStyles.customerDetails || { weight: 'extra_bold', visible: true }),
                      visible: newHeader.showCustomerDetails,
                    };
                  }
                  if (newHeader.showCustomerGstin !== undefined) {
                    partStyles.customerTaxId = {
                      ...(partStyles.customerTaxId || { weight: 'bold', visible: true }),
                      visible: newHeader.showCustomerGstin,
                    };
                  }
                  if (newHeader.showReturnPolicyNote !== undefined) {
                    partStyles.returnPolicy = {
                      ...(partStyles.returnPolicy || { weight: 'bold', visible: true }),
                      visible: newHeader.showReturnPolicyNote,
                    };
                  }
                  const next = {
                    ...formSettings,
                    invoiceHeader: newHeader,
                    showLogoOnReceipt: newHeader.showLogo ?? formSettings.showLogoOnReceipt,
                    receiptPartStyles: partStyles,
                  };
                  setFormSettings(next);
                  updateStoreSettings(next);
                }}
                onUpdateSettings={(updates) => {
                  const next = { ...formSettings, ...updates };
                  setFormSettings(next);
                  updateStoreSettings(next);
                }}
                onOpenFontStudio={() => setActiveTab('receipt_fonts')}
                onSave={() => handleSaveSettings()}
              />

              <div className="pt-4 border-t border-slate-200">
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                  Document Prefixes, Paper Formats & Terms
                </h3>
                <p className="text-xs text-slate-500">
                  Configure document numbering series, paper sizes, and legal terms on sales bills.
                </p>
              </div>

              {/* Invoice Numbering Architecture & Scope Selector */}
              <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                      <span>Invoice Numbering Scope & Branch Architecture</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono uppercase bg-indigo-200 text-indigo-800 font-bold">
                        Multi-Branch System
                      </span>
                    </h4>
                    <p className="text-[11px] text-indigo-800 mt-0.5">
                      Choose whether each showroom branch runs its own separate sequence or all branches share a single universal HQ number.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`relative flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                      (formSettings.invoiceNumberingScope || 'branch_unique') === 'branch_unique'
                        ? 'bg-white border-indigo-600 shadow-xs ring-2 ring-indigo-500/20'
                        : 'bg-white/60 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="invoiceNumberingScope"
                      value="branch_unique"
                      checked={(formSettings.invoiceNumberingScope || 'branch_unique') === 'branch_unique'}
                      onChange={() =>
                        updateSetting('invoiceNumberingScope', 'branch_unique')
                      }
                      className="mt-1 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 flex items-center gap-1.5">
                        <span>Unique Series for Each Branch</span>
                        <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-semibold">
                          Recommended
                        </span>
                      </div>
                      <p className="text-slate-600 text-[11px] mt-0.5 leading-relaxed">
                        Each branch generates standardized sequential receipts using <code>branchcodeyymmddxxx</code> (e.g. <code>MFS261110001</code>, <code>BTQ261110001</code>). Prevents invoice collisions across multiple branch registers.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`relative flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                      formSettings.invoiceNumberingScope === 'universal'
                        ? 'bg-white border-indigo-600 shadow-xs ring-2 ring-indigo-500/20'
                        : 'bg-white/60 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="invoiceNumberingScope"
                      value="universal"
                      checked={formSettings.invoiceNumberingScope === 'universal'}
                      onChange={() =>
                        updateSetting('invoiceNumberingScope', 'universal')
                      }
                      className="mt-1 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-900">
                        Universal (Centralized HQ Series)
                      </div>
                      <p className="text-slate-600 text-[11px] mt-0.5 leading-relaxed">
                        All sales across all branches increment a single continuous global sequence (format: <code>branchcodeyymmddxxx</code>, e.g. <code>{(formSettings.invoicePrefix || 'INV').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'INV'}261110001</code>).
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Sales Invoice Prefix / Code (Universal Mode)</label>
                  <input
                    type="text"
                    value={formSettings.invoicePrefix}
                    onChange={(e) => updateSetting('invoicePrefix', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="INV-"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block font-mono">
                    {(formSettings.invoiceNumberingScope || 'branch_unique') === 'branch_unique'
                      ? `Branch Unique (${currentLocation.name}): ${extractCleanBranchCode(currentLocation)}261110001`
                      : `Universal HQ Series: ${(formSettings.invoicePrefix || 'INV').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'INV'}261110001`}
                  </span>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Supplier Purchase Bill Prefix</label>
                  <input
                    type="text"
                    value={formSettings.purchaseBillPrefix}
                    onChange={(e) => updateSetting('purchaseBillPrefix', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="PB-"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block font-mono">Generates: {formSettings.purchaseBillPrefix}2026-99</span>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Branch Stock Transfer Prefix</label>
                  <input
                    type="text"
                    value={formSettings.transferPrefix}
                    onChange={(e) => updateSetting('transferPrefix', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="TRF-"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block font-mono">Generates: {formSettings.transferPrefix}2026-042</span>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Wholesale Order Prefix</label>
                  <input
                    type="text"
                    value={formSettings.wholesalePrefix}
                    onChange={(e) => updateSetting('wholesalePrefix', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="WO-"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block font-mono">Generates: {formSettings.wholesalePrefix}2026-105</span>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Default Receipt Paper Size</label>
                  <select
                    value={formSettings.receiptPaperSize}
                    onChange={(e) =>
                      updateSetting('receiptPaperSize', e.target.value as StoreSettings['receiptPaperSize'])
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  >
                    <option value="thermal_80mm">Thermal 80mm (Standard POS Roll)</option>
                    <option value="thermal_58mm">Thermal 58mm (Compact Mobile Roll)</option>
                    <option value="a4_standard">A4 Standard Sheet (Full B2B Invoice)</option>
                    <option value="a5_landscape">A5 Half Sheet (Voucher / Delivery Slip)</option>
                  </select>
                </div>

                <div className="flex items-center pt-5">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formSettings.showTaxBreakupOnReceipt}
                      onChange={(e) => updateSetting('showTaxBreakupOnReceipt', e.target.checked)}
                      className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                    />
                    <div>
                      <span className="font-semibold text-slate-800 block text-xs">Print Itemized Tax / GST Slabs</span>
                      <span className="text-[10px] text-slate-400">Shows separate taxable values for 5%, 12%, and 18% items</span>
                    </div>
                  </label>
                </div>

                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">
                    Receipt Terms, Refund Policy & Legal Conditions
                  </label>
                  <textarea
                    rows={4}
                    value={formSettings.termsAndConditions}
                    onChange={(e) => updateSetting('termsAndConditions', e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    placeholder="1. Goods once cut cannot be exchanged..."
                  />
                </div>
              </div>

              {/* DOCUMENT SECTION PAPER PROFILES (POS RECEIPTS, RETURN VOUCHERS RV, LEDGERS, REPORTS & OPS) */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
                      <Printer className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                        Printable Document Paper Sections (RV, Ledgers, Reports &amp; Vouchers)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Manage paper roll / sheet dimensions, orientation, and header density for every printable receipt, ledger, return voucher (RV), and statement across the ERP.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateSetting('documentPaperSettings', {
                          posReceipt: { paperSize: 'inherit', orientation: 'auto', showStoreHeader: true, compactMode: false },
                          returnVoucher: { paperSize: 'inherit', orientation: 'portrait', showStoreHeader: true, compactMode: false },
                          ledgers: { paperSize: 'inherit', orientation: 'portrait', showStoreHeader: true, compactMode: false },
                          reports: { paperSize: 'inherit', orientation: 'landscape', showStoreHeader: true, compactMode: false },
                          operations: { paperSize: 'inherit', orientation: 'portrait', showStoreHeader: true, compactMode: false },
                        })
                      }
                      className="px-2.5 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-semibold text-slate-700 cursor-pointer"
                    >
                      All Inherit Global ({formSettings.receiptPaperSize})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSetting('documentPaperSettings', INITIAL_STORE_SETTINGS.documentPaperSettings)
                      }
                      className="px-2.5 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-semibold text-indigo-700 cursor-pointer"
                    >
                      Reset Recommended
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                  {DOCUMENT_PAPER_SECTIONS.map((sec) => {
                    const currentCfg: DocumentSectionPaperConfig = {
                      paperSize: sec.recommendedPaper,
                      orientation: sec.defaultOrientation,
                      showStoreHeader: true,
                      compactMode: false,
                      ...(formSettings.documentPaperSettings?.[sec.key] || {}),
                    };
                    const resolved = resolveDocumentPaperProfile(formSettings, sec.key, currentLocation);
                    const patchSection = (patch: Partial<DocumentSectionPaperConfig>) => {
                      updateSetting('documentPaperSettings', {
                        ...(formSettings.documentPaperSettings || {}),
                        [sec.key]: {
                          ...currentCfg,
                          ...patch,
                        },
                      });
                    };

                    return (
                      <div
                        key={sec.key}
                        className="p-3 bg-white border border-slate-200 rounded-xl space-y-2.5 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                                {sec.shortCode}
                              </span>
                              <span className="font-bold text-slate-900">{sec.title}</span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{sec.description}</p>
                          </div>
                          <span className="font-mono text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded shrink-0">
                            {resolved.label}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 uppercase block mb-0.5">
                              Paper Size
                            </label>
                            <select
                              value={currentCfg.paperSize}
                              onChange={(e) =>
                                patchSection({
                                  paperSize: e.target.value as DocumentSectionPaperConfig['paperSize'],
                                })
                              }
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-slate-50 focus:bg-white focus:outline-none focus:border-indigo-500"
                            >
                              <option value="inherit">Inherit Global ({formSettings.receiptPaperSize})</option>
                              <option value="thermal_80mm">Thermal 80mm Roll</option>
                              <option value="thermal_58mm">Thermal 58mm Roll</option>
                              <option value="a4_standard">A4 Standard Sheet</option>
                              <option value="a5_landscape">A5 Half Sheet</option>
                            </select>
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-600 uppercase block mb-0.5">
                              Orientation
                            </label>
                            <select
                              value={currentCfg.orientation || 'auto'}
                              disabled={resolved.isThermal}
                              onChange={(e) =>
                                patchSection({
                                  orientation: e.target.value as DocumentSectionPaperConfig['orientation'],
                                })
                              }
                              className="w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-slate-50 disabled:opacity-50 focus:bg-white focus:outline-none focus:border-indigo-500"
                            >
                              <option value="auto">Auto (Document Default)</option>
                              <option value="portrait">Portrait</option>
                              <option value="landscape">Landscape</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px]">
                          <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                            <input
                              type="checkbox"
                              checked={currentCfg.showStoreHeader !== false}
                              onChange={(e) => patchSection({ showStoreHeader: e.target.checked })}
                              className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300"
                            />
                            <span>Show Store Header</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                            <input
                              type="checkbox"
                              checked={Boolean(currentCfg.compactMode)}
                              onChange={(e) => patchSection({ compactMode: e.target.checked })}
                              className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300"
                            />
                            <span>Compact Print Density</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* RECEIPT ITEM COLUMNS CUSTOMIZER (NAME, QTY, RATE, DISCOUNT, TAX, TOTAL, NET) */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
                      <Columns className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                        <span>Receipt Columns Customizer</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          Thermal & A4 Tables
                        </span>
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Enable or disable receipt table columns (Item Name, SKU Code, Quantity, Rate, Discount, Tax, Gross Total, Net Total) to fit your slip width.
                      </p>
                    </div>
                  </div>

                  {/* Quick Preset Buttons */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateSetting('receiptColumns', {
                          showName: true,
                          showCode: false,
                          showQty: true,
                          showRate: true,
                          showDiscount: true,
                          showTax: true,
                          showGrossTotal: false,
                          showNetTotal: true,
                        })
                      }
                      className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      Standard (Recommended)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSetting('receiptColumns', {
                          showName: true,
                          showCode: true,
                          showQty: true,
                          showRate: true,
                          showDiscount: true,
                          showTax: true,
                          showGrossTotal: true,
                          showNetTotal: true,
                        })
                      }
                      className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      All Columns (Full Tax)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSetting('receiptColumns', {
                          showName: true,
                          showCode: false,
                          showQty: true,
                          showRate: false,
                          showDiscount: false,
                          showTax: false,
                          showGrossTotal: false,
                          showNetTotal: true,
                        })
                      }
                      className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-[10px] font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      Compact 58mm
                    </button>
                  </div>
                </div>

                {/* 8 Column Switches */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    {
                      key: 'showName',
                      label: 'Item Description / Name',
                      desc: 'Fabric title and cut length notes',
                      required: true,
                    },
                    {
                      key: 'showCode',
                      label: 'Item SKU / Barcode',
                      desc: 'Unique inventory code (e.g. SILK-001)',
                      required: false,
                    },
                    {
                      key: 'showQty',
                      label: 'Quantity (Meters / Pcs)',
                      desc: 'Cut meters, rolls, or quantity',
                      required: true,
                    },
                    {
                      key: 'showRate',
                      label: 'Unit Rate / Price',
                      desc: 'Price per meter before discounts',
                      required: false,
                    },
                    {
                      key: 'showDiscount',
                      label: 'Discount Column',
                      desc: 'Item discount % or deduction',
                      required: false,
                    },
                    {
                      key: 'showTax',
                      label: 'Tax / GST Rate',
                      desc: 'Tax percentage (e.g. 5% GST)',
                      required: false,
                    },
                    {
                      key: 'showGrossTotal',
                      label: 'Gross Line Total',
                      desc: 'Pre-discount sum (Qty × Rate)',
                      required: false,
                    },
                    {
                      key: 'showNetTotal',
                      label: 'Net Payable Amount',
                      desc: 'Final line total after discount & tax',
                      required: true,
                    },
                  ].map((col) => {
                    const columns = formSettings.receiptColumns || {
                      showName: true,
                      showCode: false,
                      showQty: true,
                      showRate: true,
                      showDiscount: true,
                      showTax: true,
                      showGrossTotal: false,
                      showNetTotal: true,
                    };
                    const isEnabled = (columns as any)[col.key] !== false;

                    return (
                      <label
                        key={col.key}
                        className={`p-3 rounded-xl border flex items-start justify-between gap-3 cursor-pointer transition-all ${
                          isEnabled
                            ? 'bg-white border-indigo-200 ring-1 ring-indigo-500/20 shadow-2xs'
                            : 'bg-slate-100/70 border-slate-200 opacity-60'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <span>{col.label}</span>
                            {col.required && (
                              <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 text-slate-600 font-normal">
                                Essential
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 leading-snug">{col.desc}</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          onChange={(e) => {
                            updateSetting('receiptColumns', {
                              ...columns,
                              [col.key]: e.target.checked,
                            });
                          }}
                          className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 mt-0.5 shrink-0 cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>

                {/* Auto Re-align Columns on Extra Visibility Toggle */}
                <div className="p-3 bg-white border border-indigo-100 rounded-xl flex items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                      <Columns className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <span>Intelligent Column Alignment & Width Re-balancing</span>
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-semibold border border-indigo-200">
                          Recommended
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Automatically calculates proportional column widths, formats compact headers (ITM, QTY, RATE, DSC, NET), and aligns cells so receipts never squish or overflow on 58mm/80mm rolls.
                      </div>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={formSettings.receiptRealignColumnsOnExtraVisibility !== false}
                      onChange={(e) =>
                        updateSetting('receiptRealignColumnsOnExtraVisibility', e.target.checked)
                      }
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                  </label>
                </div>

                {/* Live Preview Table of the Receipt Columns */}
                <div className="p-3 bg-white border border-slate-300 rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 font-mono flex items-center gap-1">
                      <Columns className="w-3 h-3 text-indigo-600" />
                      <span>Live Receipt Table Column Preview</span>
                    </span>
                    <span className="text-[10px] text-indigo-700 font-mono">
                      Active: {Object.values(formSettings.receiptColumns || { showName: true, showQty: true, showRate: true, showDiscount: true, showTax: true, showNetTotal: true }).filter(Boolean).length} Columns
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] font-mono border-collapse border border-slate-300">
                      <thead>
                        <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300">
                          {(formSettings.receiptColumns?.showName ?? true) && (
                            <th className="p-1.5 text-left border-r border-slate-200">ITEM</th>
                          )}
                          {(formSettings.receiptColumns?.showCode ?? false) && (
                            <th className="p-1.5 text-left border-r border-slate-200">CODE</th>
                          )}
                          {(formSettings.receiptColumns?.showQty ?? true) && (
                            <th className="p-1.5 text-center border-r border-slate-200">QTY</th>
                          )}
                          {(formSettings.receiptColumns?.showRate ?? true) && (
                            <th className="p-1.5 text-right border-r border-slate-200">RATE</th>
                          )}
                          {(formSettings.receiptColumns?.showDiscount ?? true) && (
                            <th className="p-1.5 text-right border-r border-slate-200">DISC</th>
                          )}
                          {(formSettings.receiptColumns?.showTax ?? true) && (
                            <th className="p-1.5 text-right border-r border-slate-200">TAX</th>
                          )}
                          {(formSettings.receiptColumns?.showGrossTotal ?? false) && (
                            <th className="p-1.5 text-right border-r border-slate-200">TOTAL</th>
                          )}
                          {(formSettings.receiptColumns?.showNetTotal ?? true) && (
                            <th className="p-1.5 text-right">NET</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        <tr className="hover:bg-slate-50">
                          {(formSettings.receiptColumns?.showName ?? true) && (
                            <td className="p-1.5 text-left border-r border-slate-200 font-semibold">
                              Sample Item
                            </td>
                          )}
                          {(formSettings.receiptColumns?.showCode ?? false) && (
                            <td className="p-1.5 text-left border-r border-slate-200 text-slate-500">
                              ITEM-001
                            </td>
                          )}
                          {(formSettings.receiptColumns?.showQty ?? true) && (
                            <td className="p-1.5 text-center border-r border-slate-200">1 Pc</td>
                          )}
                          {(formSettings.receiptColumns?.showRate ?? true) && (
                            <td className="p-1.5 text-right border-r border-slate-200">
                              {formSettings.currencySymbol} 8,500.00
                            </td>
                          )}
                          {(formSettings.receiptColumns?.showDiscount ?? true) && (
                            <td className="p-1.5 text-right border-r border-slate-200 text-rose-600">
                              -5%
                            </td>
                          )}
                          {(formSettings.receiptColumns?.showTax ?? true) && (
                            <td className="p-1.5 text-right border-r border-slate-200 text-slate-600">
                              5%
                            </td>
                          )}
                          {(formSettings.receiptColumns?.showGrossTotal ?? false) && (
                            <td className="p-1.5 text-right border-r border-slate-200 text-slate-600">
                              {formSettings.currencySymbol} 8,500.00
                            </td>
                          )}
                          {(formSettings.receiptColumns?.showNetTotal ?? true) && (
                            <td className="p-1.5 text-right font-bold text-indigo-900">
                              {formSettings.currencySymbol} 8,478.75
                            </td>
                          )}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* RECEIPT TEXT BOLDING & TYPOGRAPHY SETTINGS */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
                      <Bold className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                        Receipt Text Bolding & Visibility Settings
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Choose exactly which receipt sections print in bold so faint text is eliminated on any thermal or laser printer.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold">
                      Weight: {formSettings.receiptFontWeight || 'bold'}
                    </span>
                    {formSettings.receiptHighContrastThermal && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 font-bold">
                        High Contrast ON
                      </span>
                    )}
                  </div>
                </div>

                {/* Overall Font Weight Selector */}
                <div>
                  <label className="font-semibold text-slate-700 block mb-1 text-xs">
                    Overall Receipt Font Weight (Base Density)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'normal', label: 'Normal (400)', desc: 'Slim & clean (inkjet/laser)', weightClass: 'font-normal' },
                      { id: 'medium', label: 'Medium (500)', desc: 'Balanced legibility', weightClass: 'font-medium' },
                      { id: 'bold', label: 'Bold (700)', desc: 'Standard POS thermal (recommended)', weightClass: 'font-bold' },
                      { id: 'extra_bold', label: 'Extra Bold (800)', desc: 'Ultra dark for faint printheads', weightClass: 'font-extrabold' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateSetting('receiptFontWeight', opt.id as StoreSettings['receiptFontWeight'])
                        }
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          (formSettings.receiptFontWeight || 'bold') === opt.id
                            ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200 text-indigo-950'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className={`text-xs ${opt.weightClass} flex items-center justify-between`}>
                          <span>{opt.label}</span>
                          {(formSettings.receiptFontWeight || 'bold') === opt.id && (
                            <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Configurable Global Receipt Font Size Controls (px) */}
                <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2.5 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Type className="w-4 h-4 text-indigo-600" />
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          Receipt Font Size Controls (Global px Typography)
                        </div>
                        <div className="text-[10.5px] text-slate-500">
                          Fine-tune printed &amp; preview text sizes across body copy, items table, bill metadata, and grand total.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        updateSetting('receiptBaseFontSizePx', undefined);
                        updateSetting('receiptTableFontSizePx', undefined);
                        updateSetting('receiptMetaFontSizePx', undefined);
                        updateSetting('receiptTotalsFontSizePx', undefined);
                      }}
                      className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300 cursor-pointer"
                    >
                      Reset Auto Sizes
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    {[
                      { key: 'receiptBaseFontSizePx', label: 'Base Body (px)', min: 8, max: 18, fallback: 11 },
                      { key: 'receiptTableFontSizePx', label: 'Items Table (px)', min: 8, max: 16, fallback: 10 },
                      { key: 'receiptMetaFontSizePx', label: 'Bill Meta / Date (px)', min: 8, max: 16, fallback: 10 },
                      { key: 'receiptTotalsFontSizePx', label: 'Grand Total (px)', min: 10, max: 22, fallback: 13 },
                    ].map((ctl) => {
                      const currentVal = (formSettings as any)[ctl.key] ?? ctl.fallback;
                      return (
                        <div key={ctl.key} className="p-2 bg-slate-50 rounded border border-slate-200 space-y-1">
                          <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-700">
                            <span>{ctl.label}</span>
                            <span className="font-mono text-indigo-700">{currentVal}px</span>
                          </div>
                          <input
                            type="range"
                            min={ctl.min}
                            max={ctl.max}
                            step={0.5}
                            value={currentVal}
                            onChange={(e) => updateSetting(ctl.key as keyof StoreSettings, Number(e.target.value) as any)}
                            className="w-full accent-indigo-600 cursor-pointer"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Total Saved Highlight Badge Toggle */}
                <div className="p-3 bg-white border border-emerald-200 rounded-lg flex items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <span>Display "Total Saved" (Total Discount) Highlight on Receipt</span>
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 font-bold border border-emerald-300">
                          Customer Delight
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Prints a prominent "★ TOTAL SAVED ON BILL: {formSettings.currencySymbol} XX.XX ★" highlight badge and savings percentage whenever discounts or offers are applied.
                      </div>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={formSettings.receiptShowTotalSaved !== false}
                      onChange={(e) =>
                        updateSetting('receiptShowTotalSaved', e.target.checked)
                      }
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                </div>

                {/* High Contrast Thermal Mode Toggle */}
                <div className="p-3 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Thermal Head High-Contrast Mode (Anti-Fading)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Forces subpixel geometric precision and heavy black thermal line density for worn or fading thermal printer heads.
                      </div>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={!!formSettings.receiptHighContrastThermal}
                      onChange={(e) =>
                        updateSetting('receiptHighContrastThermal', e.target.checked)
                      }
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                  </label>
                </div>

                {/* Comprehensive Part-by-Part Visibility & Bold Density Controls */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-indigo-100 text-indigo-700 rounded-lg">
                          <Bold className="w-4 h-4" />
                        </div>
                        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                          Receipt Elements Visibility & Bold Controls (Eliminate Faded Text)
                        </h4>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Toggle which elements appear on your receipt and choose exact font darkness (Normal 400, Medium 500, Bold 700, Extra Bold 900) for every single component.
                      </p>
                    </div>

                    {/* Quick Presets */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-400 font-semibold uppercase mr-1">Presets:</span>
                      <button
                        type="button"
                        onClick={() => applyReceiptBoldPreset('dark_thermal')}
                        className="px-2 py-1 text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-md shadow-2xs cursor-pointer transition-colors"
                        title="Sets all parts to Extra Bold (900) so faint thermal printheads print crisp and dark"
                      >
                        ⚡ Anti-Fading Thermal
                      </button>
                      <button
                        type="button"
                        onClick={() => applyReceiptBoldPreset('standard')}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-md cursor-pointer transition-colors"
                        title="Sets standard balanced boldness (Bold totals and clean content)"
                      >
                        Balanced
                      </button>
                      <button
                        type="button"
                        onClick={() => applyReceiptBoldPreset('show_all')}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-slate-100 text-emerald-700 border border-emerald-300 rounded-md cursor-pointer transition-colors"
                        title="Ensure all 31 receipt elements are set to Visible"
                      >
                        ✓ Show All 31
                      </button>
                    </div>
                  </div>

                  {/* Filter & Search Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white p-2.5 rounded-xl border border-slate-200">
                    {/* Category Filter Pills */}
                    <div className="flex flex-wrap items-center gap-1">
                      {[
                        { id: 'all', label: 'All Elements', count: RECEIPT_ELEMENTS.length },
                        { id: 'header', label: 'Store Header', count: RECEIPT_ELEMENTS.filter(e => e.category === 'header').length },
                        { id: 'meta', label: 'Bill & Customer', count: RECEIPT_ELEMENTS.filter(e => e.category === 'meta').length },
                        { id: 'table', label: 'Items Table', count: RECEIPT_ELEMENTS.filter(e => e.category === 'table').length },
                        { id: 'totals', label: 'Totals & Savings', count: RECEIPT_ELEMENTS.filter(e => e.category === 'totals').length },
                        { id: 'footer', label: 'Policy & Footer', count: RECEIPT_ELEMENTS.filter(e => e.category === 'footer').length },
                      ].map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setReceiptElementFilter(cat.id as any)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all flex items-center gap-1.5 ${
                            receiptElementFilter === cat.id
                              ? 'bg-indigo-600 text-white shadow-2xs'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          <span>{cat.label}</span>
                          <span className={`text-[10px] px-1 py-0.2 rounded-full font-mono ${
                            receiptElementFilter === cat.id ? 'bg-indigo-700 text-indigo-100' : 'bg-slate-200 text-slate-700'
                          }`}>
                            {cat.count}
                          </span>
                        </button>
                      ))}
                    </div>

                    {/* Quick Search Filter */}
                    <div className="w-full sm:w-56">
                      <input
                        type="text"
                        value={receiptElementSearch}
                        onChange={(e) => setReceiptElementSearch(e.target.value)}
                        placeholder="Search receipt part..."
                        className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded-lg focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 bg-slate-50"
                      />
                    </div>
                  </div>

                  {/* List of Receipt Elements */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {RECEIPT_ELEMENTS.filter((elem) => {
                      if (receiptElementFilter !== 'all' && elem.category !== receiptElementFilter) {
                        return false;
                      }
                      if (receiptElementSearch.trim()) {
                        const q = receiptElementSearch.toLowerCase();
                        return (
                          elem.label.toLowerCase().includes(q) ||
                          elem.desc.toLowerCase().includes(q) ||
                          elem.categoryLabel.toLowerCase().includes(q)
                        );
                      }
                      return true;
                    }).map((elem) => {
                      const style = getPartStyle(formSettings, elem.key);
                      const isVisible = style.visible;
                      const currentWeight = style.level;

                      return (
                        <div
                          key={elem.key}
                          className={`p-3 rounded-xl border transition-all ${
                            isVisible
                              ? 'bg-white border-slate-300 shadow-2xs'
                              : 'bg-slate-100/80 border-slate-200 opacity-60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            {/* Element Info */}
                            <div className="space-y-0.5 flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {elem.label}
                                </span>
                                <span className="text-[9px] px-1.5 py-0.2 rounded font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                  {elem.categoryLabel}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 leading-snug line-clamp-1">
                                {elem.desc}
                              </p>
                            </div>

                            {/* Visibility Toggle */}
                            <label className="relative inline-flex items-center cursor-pointer shrink-0" title={isVisible ? 'Visible on receipt' : 'Hidden from receipt'}>
                              <input
                                type="checkbox"
                                checked={isVisible}
                                onChange={(e) => updateReceiptPart(elem.key, { visible: e.target.checked })}
                                className="sr-only peer"
                              />
                              <div className="w-8 h-4.5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-emerald-600"></div>
                            </label>
                          </div>

                          {/* Bold Density Selector Buttons */}
                          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider shrink-0">
                              Print Boldness:
                            </span>

                            <div className="flex items-center gap-1 shrink-0">
                              {[
                                { id: 'normal', label: 'Normal', weight: 'font-normal', num: '400' },
                                { id: 'medium', label: 'Medium', weight: 'font-medium', num: '500' },
                                { id: 'bold', label: 'Bold', weight: 'font-bold', num: '700' },
                                { id: 'extra_bold', label: 'Heavy', weight: 'font-black', num: '900' },
                              ].map((lvl) => {
                                const isSelected = currentWeight === lvl.id;
                                return (
                                  <button
                                    key={lvl.id}
                                    type="button"
                                    disabled={!isVisible}
                                    onClick={() => updateReceiptPart(elem.key, { fontWeight: lvl.id as any })}
                                    className={`px-2 py-0.5 rounded text-[10px] cursor-pointer transition-colors ${lvl.weight} ${
                                      isSelected
                                        ? 'bg-indigo-600 text-white shadow-2xs ring-1 ring-indigo-600 font-bold'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                                    } ${!isVisible ? 'opacity-40 cursor-not-allowed' : ''}`}
                                    title={`${lvl.label} weight (${lvl.num})`}
                                  >
                                    {lvl.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Live Real-Time Thermal Receipt Typography Preview */}
                <div className="p-3 bg-slate-900 text-slate-100 rounded-xl space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase font-mono tracking-wider text-slate-300 font-bold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        <span>Live Real-Time Receipt Typography & Layout Preview</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-slate-400">Preview Roll:</span>
                      <div className="inline-flex rounded-md border border-slate-700 p-0.5 bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setReceiptPreviewPaper('80mm')}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                            receiptPreviewPaper === '80mm' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          80mm Roll
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptPreviewPaper('58mm')}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                            receiptPreviewPaper === '58mm' ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          58mm Roll
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Rendered Virtual Thermal Receipt Bill */}
                  {(() => {
                    const previewFontSizes = resolveReceiptFontSizes(
                      formSettings,
                      currentLocation,
                      receiptPreviewPaper
                    );
                    return (
                  <div
                    className={`p-3.5 bg-white text-black font-mono rounded shadow-inner mx-auto space-y-1.5 border border-slate-300 transition-all ${
                      receiptPreviewPaper === '58mm' ? 'max-w-[280px]' : 'max-w-[340px]'
                    }`}
                    style={{
                      fontSize: `${previewFontSizes.basePx}px`,
                      fontWeight:
                        formSettings.receiptFontWeight === 'normal'
                          ? 400
                          : formSettings.receiptFontWeight === 'medium'
                          ? 500
                          : formSettings.receiptFontWeight === 'extra_bold'
                          ? 800
                          : 700,
                      letterSpacing: formSettings.receiptHighContrastThermal ? '0.2px' : 'normal',
                    }}
                  >
                    {/* 1. Header & Store Branding */}
                    <div className="text-center">
                      {getPartStyle(formSettings, 'receiptTitle').visible && formSettings.invoiceHeader?.invoiceTitle && (
                        <div className="mb-1">
                          <span
                            className="inline-block border-2 border-black px-2 py-0.5 text-[10.5px] uppercase tracking-wider font-black"
                            style={{
                              fontFamily: resolveFontFamilyCss(
                                formSettings.invoiceHeader?.receiptTitleFont?.fontFamily || 'Cinzel',
                                formSettings.customReceiptFonts,
                                'serif'
                              ),
                            }}
                          >
                            {formSettings.invoiceHeader.invoiceTitle}
                          </span>
                        </div>
                      )}

                      {getPartStyle(formSettings, 'welcomeMessage').visible && formSettings.invoiceHeader?.customWelcomeMessage && (
                        <div
                          className="text-[9.5px] mb-0.5 font-bold tracking-wide"
                        >
                          {formSettings.invoiceHeader.customWelcomeMessage}
                        </div>
                      )}

                      {getPartStyle(formSettings, 'storeName').visible && (
                        <div
                          className="text-[13px] uppercase tracking-wide leading-tight"
                          style={getOrgNameFontCssStyle(formSettings, { includeSize: true })}
                        >
                          {formSettings.businessName || 'ROYAL SILK MILLS'}
                        </div>
                      )}

                      {/* Branch Sub-Heading */}
                      {currentLocation?.name &&
                        currentLocation.name.toLowerCase() !== (formSettings.businessName || '').toLowerCase() && (
                          <div
                            className="text-[10px] text-slate-800 italic font-medium mt-0.5"
                            style={{
                              fontFamily: resolveFontFamilyCss(
                                formSettings.invoiceHeader?.branchNameFont?.fontFamily ||
                                  formSettings.receiptBranchNameFont?.fontFamily ||
                                  'Outfit',
                                formSettings.customReceiptFonts,
                                'sans-serif'
                              ),
                            }}
                          >
                            {currentLocation.name}
                          </div>
                      )}

                      {getPartStyle(formSettings, 'storeTagline').visible && (formSettings.invoiceHeader?.subTitle || formSettings.tagline) && (
                        <div
                          className="text-[9px] italic text-slate-700 mt-0.5"
                        >
                          {formSettings.invoiceHeader?.subTitle || formSettings.tagline}
                        </div>
                      )}

                      {getPartStyle(formSettings, 'storeAddress').visible && (
                        <div
                          className="text-[9px] mt-0.5"
                          style={{ fontWeight: Number(getPartStyle(formSettings, 'storeAddress').weight) }}
                        >
                          {formSettings.address || 'Showroom 4, Silk Market Complex'}
                        </div>
                      )}

                      {(getPartStyle(formSettings, 'storeGstin').visible || getPartStyle(formSettings, 'storeContact').visible) && (
                        <div className="text-[9px] text-slate-800">
                          {getPartStyle(formSettings, 'storeGstin').visible && (
                            <span style={{ fontWeight: Number(getPartStyle(formSettings, 'storeGstin').weight) }}>
                              Tax ID: {formSettings.gstinTaxId || 'TAX-99201'}
                            </span>
                          )}
                          {getPartStyle(formSettings, 'storeContact').visible && (
                            <span
                              className="ml-1.5"
                              style={{ fontWeight: Number(getPartStyle(formSettings, 'storeContact').weight) }}
                            >
                              • Ph: {formSettings.phone || '+91 98765 43210'}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="border-b border-dashed border-black my-1" />

                    {/* 2. Bill Meta & Customer */}
                    {(getPartStyle(formSettings, 'invoiceNumber').visible || getPartStyle(formSettings, 'invoiceDate').visible) && (
                      <div
                        className="flex justify-between"
                        style={{ fontSize: `${resolveReceiptFontSizes(formSettings, currentLocation, receiptPreviewPaper).metaPx}px` }}
                      >
                        {getPartStyle(formSettings, 'invoiceNumber').visible && (
                          <span style={{ fontWeight: Number(getPartStyle(formSettings, 'invoiceNumber').weight) }}>
                            Bill: {formSettings.invoicePrefix || 'INV-'}2026-001
                          </span>
                        )}
                        {getPartStyle(formSettings, 'invoiceDate').visible && (
                          <span style={{ fontWeight: Number(getPartStyle(formSettings, 'invoiceDate').weight) }}>
                            {formatLiveReceiptDateTime(liveClockNow)}
                          </span>
                        )}
                      </div>
                    )}

                    {(getPartStyle(formSettings, 'counterAndCashier').visible || getPartStyle(formSettings, 'paymentMethod').visible) && (
                      <div className="flex justify-between text-[10px]">
                        {getPartStyle(formSettings, 'counterAndCashier').visible && (
                          <span style={{ fontWeight: Number(getPartStyle(formSettings, 'counterAndCashier').weight) }}>
                            Counter: Main Terminal (Operator: Rahul)
                          </span>
                        )}
                        {getPartStyle(formSettings, 'paymentMethod').visible && (
                          <span style={{ fontWeight: Number(getPartStyle(formSettings, 'paymentMethod').weight) }}>
                            Pay: CASH
                          </span>
                        )}
                      </div>
                    )}

                    {getPartStyle(formSettings, 'customerDetails').visible && (
                      <div
                        className="text-[10px] mt-0.5"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'customerDetails').weight) }}
                      >
                        Customer: Priya Sharma (+91 98451 22345)
                      </div>
                    )}

                    {getPartStyle(formSettings, 'customerTaxId').visible && (
                      <div
                        className="text-[9px] text-slate-700"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'customerTaxId').weight) }}
                      >
                        Buyer Tax ID: 29AABCU9603R1ZM
                      </div>
                    )}

                    <div className="border-b border-dashed border-black my-1" />

                    {/* 3. Items Table Header Row */}
                    {getPartStyle(formSettings, 'tableHeaders').visible && (
                      <div
                        className="flex justify-between border-b border-black pb-0.5 uppercase"
                        style={{
                          fontWeight: Number(getPartStyle(formSettings, 'tableHeaders').weight),
                          fontSize: `${previewFontSizes.tablePx}px`,
                        }}
                      >
                        <span className="flex-1 text-left">ITEM</span>
                        {(formSettings.receiptColumns?.showCode ?? false) && getPartStyle(formSettings, 'itemCodes').visible && (
                          <span className="w-12 text-left">CODE</span>
                        )}
                        {(formSettings.receiptColumns?.showQty ?? true) && getPartStyle(formSettings, 'itemQuantities').visible && (
                          <span className="w-8 text-center">QTY</span>
                        )}
                        {(formSettings.receiptColumns?.showRate ?? true) && getPartStyle(formSettings, 'itemRates').visible && (
                          <span className="w-12 text-right">RATE</span>
                        )}
                        {(formSettings.receiptColumns?.showDiscount ?? true) && getPartStyle(formSettings, 'itemDiscounts').visible && (
                          <span className="w-10 text-right">DISC</span>
                        )}
                        {(formSettings.receiptColumns?.showNetTotal ?? true) && getPartStyle(formSettings, 'itemNetTotals').visible && (
                          <span className="w-12 text-right">NET</span>
                        )}
                      </div>
                    )}

                    {/* Item 1 */}
                    <div
                      className="flex justify-between items-center"
                      style={{ fontSize: `${previewFontSizes.tablePx}px` }}
                    >
                      <span
                        className="flex-1 truncate pr-1"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'itemNames').weight) }}
                      >
                        Mulberry Jacquard Silk
                      </span>
                      {(formSettings.receiptColumns?.showCode ?? false) && getPartStyle(formSettings, 'itemCodes').visible && (
                        <span className="w-12 text-left text-[9px]" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemCodes').weight) }}>
                          MUL-01
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showQty ?? true) && getPartStyle(formSettings, 'itemQuantities').visible && (
                        <span className="w-8 text-center" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemQuantities').weight) }}>
                          4.5m
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showRate ?? true) && getPartStyle(formSettings, 'itemRates').visible && (
                        <span className="w-12 text-right" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemRates').weight) }}>
                          {getCurrencySymbol(formSettings)}48.00
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showDiscount ?? true) && getPartStyle(formSettings, 'itemDiscounts').visible && (
                        <span className="w-10 text-right text-rose-700" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemDiscounts').weight) }}>
                          -10%
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showNetTotal ?? true) && getPartStyle(formSettings, 'itemNetTotals').visible && (
                        <span className="w-12 text-right" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemNetTotals').weight) }}>
                          {getCurrencySymbol(formSettings)}194.40
                        </span>
                      )}
                    </div>

                    {/* Item 2 */}
                    <div
                      className="flex justify-between items-center"
                      style={{ fontSize: `${previewFontSizes.tablePx}px` }}
                    >
                      <span
                        className="flex-1 truncate pr-1"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'itemNames').weight) }}
                      >
                        Organic Khadi Cotton
                      </span>
                      {(formSettings.receiptColumns?.showCode ?? false) && getPartStyle(formSettings, 'itemCodes').visible && (
                        <span className="w-12 text-left text-[9px]" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemCodes').weight) }}>
                          COT-02
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showQty ?? true) && getPartStyle(formSettings, 'itemQuantities').visible && (
                        <span className="w-8 text-center" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemQuantities').weight) }}>
                          8.0m
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showRate ?? true) && getPartStyle(formSettings, 'itemRates').visible && (
                        <span className="w-12 text-right" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemRates').weight) }}>
                          {getCurrencySymbol(formSettings)}16.00
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showDiscount ?? true) && getPartStyle(formSettings, 'itemDiscounts').visible && (
                        <span className="w-10 text-right" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemDiscounts').weight) }}>
                          -
                        </span>
                      )}
                      {(formSettings.receiptColumns?.showNetTotal ?? true) && getPartStyle(formSettings, 'itemNetTotals').visible && (
                        <span className="w-12 text-right" style={{ fontWeight: Number(getPartStyle(formSettings, 'itemNetTotals').weight) }}>
                          {getCurrencySymbol(formSettings)}128.00
                        </span>
                      )}
                    </div>

                    <div className="border-b border-dashed border-black my-1" />

                    {/* 4. Subtotal, Discounts & Total Saved */}
                    {getPartStyle(formSettings, 'subtotalRow').visible && (
                      <div
                        className="flex justify-between text-[10px]"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'subtotalRow').weight) }}
                      >
                        <span>Subtotal:</span>
                        <span>{getCurrencySymbol(formSettings)}344.00</span>
                      </div>
                    )}

                    {getPartStyle(formSettings, 'itemDiscountSummary').visible && (
                      <div
                        className="flex justify-between text-[10px] text-slate-700"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'itemDiscountSummary').weight) }}
                      >
                        <span>Item Level Discounts:</span>
                        <span>-{getCurrencySymbol(formSettings)}21.60</span>
                      </div>
                    )}

                    {getPartStyle(formSettings, 'billDiscountRow').visible && (
                      <div
                        className="flex justify-between text-[10px] text-slate-700"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'billDiscountRow').weight) }}
                      >
                        <span>Addl. Bill Discount (Offer):</span>
                        <span>-{getCurrencySymbol(formSettings)}2.40</span>
                      </div>
                    )}

                    {/* Total Saved / Discount row */}
                    {getPartStyle(formSettings, 'totalSavedRow').visible && (
                      <div
                        className="flex justify-between text-[10px] text-black"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'totalSavedRow').weight) }}
                      >
                        <span>Total Saved (Discounts):</span>
                        <span>-{getCurrencySymbol(formSettings)}24.00</span>
                      </div>
                    )}

                    {/* Highlight Savings Banner Badge */}
                    {getPartStyle(formSettings, 'totalSavedBadge').visible && (
                      <div
                        className="border border-dashed border-black py-0.5 px-1 text-center text-[10px] my-1"
                        style={{
                          fontWeight: Number(getPartStyle(formSettings, 'totalSavedBadge').weight),
                          letterSpacing: '0.3px',
                        }}
                      >
                        ★ TOTAL SAVED ON BILL: {getCurrencySymbol(formSettings)}24.00 (10% OFF) ★
                      </div>
                    )}

                    {/* Tax Breakup */}
                    {getPartStyle(formSettings, 'taxBreakup').visible && (
                      <div
                        className="flex justify-between text-[10px]"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'taxBreakup').weight) }}
                      >
                        <span>Tax / GST (5%):</span>
                        <span>{getCurrencySymbol(formSettings)}16.00</span>
                      </div>
                    )}

                    {/* Grand Total */}
                    {getPartStyle(formSettings, 'grandTotal').visible ? (
                      <div>
                        <div className="border-b-2 border-black my-1" />
                        <div
                          className="flex justify-between"
                          style={{
                            fontWeight: Number(getPartStyle(formSettings, 'grandTotal').weight),
                            fontSize: `${previewFontSizes.totalsPx}px`,
                          }}
                        >
                          <span>GRAND TOTAL:</span>
                          <span>{getCurrencySymbol(formSettings)}336.00</span>
                        </div>
                      </div>
                    ) : (
                      <div className="border-b border-black my-1" />
                    )}

                    {/* 5. Payments, Policy & Footer */}
                    {getPartStyle(formSettings, 'paidAndChange').visible && (
                      <div
                        className="border-t border-dashed border-black pt-1 text-[9px] space-y-0.5"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'paidAndChange').weight) }}
                      >
                        <div className="flex justify-between">
                          <span>PAID (CASH):</span>
                          <span>{getCurrencySymbol(formSettings)}350.00</span>
                        </div>
                        <div className="flex justify-between text-emerald-800">
                          <span>CHANGE RETURNED:</span>
                          <span>{getCurrencySymbol(formSettings)}14.00</span>
                        </div>
                      </div>
                    )}

                    {getPartStyle(formSettings, 'barcodeQr').visible && (
                      <div className="text-center pt-1 border-t border-dashed border-black text-[9px]">
                        <div className="font-mono tracking-widest text-[11px]" style={{ fontWeight: Number(getPartStyle(formSettings, 'barcodeQr').weight) }}>
                          ||| | |||| || ||||| | |||
                        </div>
                        <div style={{ fontWeight: Number(getPartStyle(formSettings, 'barcodeQr').weight) }}>* INV-2026-001 *</div>
                      </div>
                    )}

                    {getPartStyle(formSettings, 'returnPolicy').visible && (
                      <div
                        className="border-t border-dotted border-black pt-1 text-center text-[8.5px] leading-tight text-slate-700 whitespace-pre-line"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'returnPolicy').weight) }}
                      >
                        {formSettings.invoiceHeader?.returnPolicyNote || formSettings.termsAndConditions || 'Goods once cut cannot be refunded. Exchange within 7 days.'}
                      </div>
                    )}

                    {getPartStyle(formSettings, 'thankYouNote').visible && (
                      <div
                        className="text-center text-[9px] font-bold leading-tight text-slate-800 pt-0.5"
                        style={{ fontWeight: Number(getPartStyle(formSettings, 'thankYouNote').weight) }}
                      >
                        {formSettings.invoiceHeader?.thankYouMessage || '*** THANK YOU FOR VISITING • VISIT AGAIN ***'}
                      </div>
                    )}
                  </div>
                    );
                  })()}
                </div>
              </div>

              {/* Thermal Printer Graphic & Calibration Test Card */}
              <div className="p-3.5 bg-amber-50/60 border border-amber-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center text-amber-800 shrink-0">
                    <Printer className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <span>Thermal Printer Output & Receipt Header</span>
                      {formSettings.printerLogoUrl ? (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-mono">
                          Custom Logo Active
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 font-mono">
                          Text Header
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Receipts print formatted for <strong>{formSettings.receiptPaperSize}</strong> with high reliability fallback.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('logos')}
                    className="px-2.5 py-1.5 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    Upload Logo &rarr;
                  </button>
                  <button
                    type="button"
                    onClick={handleInvoiceTestPrint}
                    disabled={isTestingInvoicePrint}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isTestingInvoicePrint ? 'Testing...' : 'Test Receipt Print'}</span>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex flex-wrap justify-between items-center gap-2">
                <span className="text-xs text-slate-400 font-mono">
                  Active paper: <strong>{formSettings.receiptPaperSize}</strong> • Last saved: {lastSavedAt}
                </span>
                <button
                  onClick={() => handleSaveSettings()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save All Invoicing & Paper Settings</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB: RECEIPT FONTS & TYPOGRAPHY STUDIO */}
          {activeTab === 'receipt_fonts' && (
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-6">
              <ReceiptFontStudio
                settings={formSettings}
                location={currentLocation}
                onUpdateSettings={(updates) => {
                  const next = { ...formSettings, ...updates };
                  setFormSettings(next);
                  updateStoreSettings(next);
                }}
                onUpdateHeader={(newHeader) => {
                  const next = {
                    ...formSettings,
                    invoiceHeader: newHeader,
                  };
                  setFormSettings(next);
                  updateStoreSettings(next);
                }}
                onNotify={triggerSuccess}
              />
            </div>
          )}

          {/* TAB 4: INVENTORY & POS BILLING RULES */}
          {activeTab === 'pos_rules' && (
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                  POS Terminal Header & Screen Customization
                </h3>
                <p className="text-xs text-slate-500">
                  Configure the brand title, counter subtitle, status badge, and marquee announcement shown on the POS billing screen.
                </p>
              </div>

              {/* POS Terminals Management Direct Shortcut */}
              <div className="p-4 bg-indigo-50/80 border border-indigo-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-indigo-600 text-white rounded-lg shrink-0">
                    <Monitor className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-indigo-950">
                      POS Terminals & Physical Counter Registers ({posTerminals.length} Configured)
                    </h4>
                    <p className="text-[11px] text-indigo-800 mt-0.5">
                      Terminals are managed at Settings only. Cashiers cannot add or modify counters in the POS checkout screen.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('pos_terminals')}
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 shadow-2xs"
                >
                  Manage POS Terminals &rarr;
                </button>
              </div>

              {/* POS Terminal Header Customization Section */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    <span className="font-bold text-slate-800 text-xs uppercase tracking-wider">POS Header Branding & Ticker</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      updateSettingsBatch({
                        posHeading: formSettings.businessName || 'Takkufy POS',
                        posSubheading: 'Main Billing Terminal • Counter 1',
                        posBadgeText: 'Live Billing Counter',
                        posAnnouncement: '',
                      });
                    }}
                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset to Business Name
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      POS Screen Heading (Terminal Brand Name)
                    </label>
                    <input
                      type="text"
                      value={formSettings.posHeading || ''}
                      onChange={(e) => updateSetting('posHeading', e.target.value)}
                      placeholder={formSettings.businessName || 'e.g. Royal Silk Mills POS'}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Prominently rendered in large bold text at top-left of the POS checkout screen.
                    </span>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      POS Counter Subheading / Terminal ID
                    </label>
                    <input
                      type="text"
                      value={formSettings.posSubheading || ''}
                      onChange={(e) => updateSetting('posSubheading', e.target.value)}
                      placeholder="e.g. Main Billing Terminal • Counter 1"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Helps cashiers identify which register or workstation they are operating.
                    </span>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      POS Header Badge Text
                    </label>
                    <input
                      type="text"
                      value={formSettings.posBadgeText || ''}
                      onChange={(e) => updateSetting('posBadgeText', e.target.value)}
                      placeholder="e.g. Live Billing Counter, Express Lane"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Pill badge shown next to heading on the POS top bar.
                    </span>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Cashier Notice / Announcement Marquee
                    </label>
                    <input
                      type="text"
                      value={formSettings.posAnnouncement || ''}
                      onChange={(e) => updateSetting('posAnnouncement', e.target.value)}
                      placeholder="e.g. Festival Loom Sale: Extra 10% on Pure Silk today!"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Alert bar shown right under the POS header to remind cashiers of current promotions.
                    </span>
                  </div>
                </div>

                {/* Live Preview Box */}
                <div className="mt-3 p-3 bg-white rounded-lg border border-slate-200 space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Live POS Screen Header Preview
                  </div>
                  <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center font-black">
                        <Sparkles className="w-4 h-4 text-emerald-600" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="text-base font-black tracking-tight text-slate-900"
                            style={getOrgNameFontCssStyle(formSettings, { includeSize: false })}
                          >
                            {formSettings.posHeading || formSettings.businessName || 'Takkufy POS'}
                          </span>
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                            {formSettings.posBadgeText || 'Live Counter'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 font-medium">
                          {formSettings.posSubheading || 'Billing Terminal'}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] font-mono text-slate-400 bg-white px-2 py-1 rounded border border-slate-200">
                      [Alt+S Scan Ready]
                    </div>
                  </div>

                  {formSettings.posAnnouncement && (
                    <div className="px-3 py-1.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                      <span className="text-[10px] px-1.5 py-0.2 bg-amber-200 text-amber-900 rounded font-bold uppercase">Notice</span>
                      <span>{formSettings.posAnnouncement}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Inventory & Scanner Rules Section */}
              <div className="pt-2">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-3">
                  Inventory, Scanner & GST Calculation Rules
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Barcode Scanner Mode</label>
                  <select
                    value={formSettings.scannerMode}
                    onChange={(e) =>
                      updateSetting('scannerMode', e.target.value as 'instant_add' | 'prompt_meters')
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  >
                    <option value="instant_add">Instant Add (Defaults to 1 meter/unit on scan)</option>
                    <option value="prompt_meters">Prompt Cut (Asks cashier for exact meters cut)</option>
                  </select>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Ideal for running fabric bolts vs. pre-packaged dress materials.
                  </span>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Default Low Stock Alert Threshold (Meters)</label>
                  <input
                    type="number"
                    value={formSettings.defaultLowStockThreshold}
                    onChange={(e) => updateSetting('defaultLowStockThreshold', parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    min="1"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Items with less than this yardage will be flagged in red in the Stock Matrix.
                  </span>
                </div>

                {/* Global Tax Toggle & Category Configuration */}
                <div className="sm:col-span-2 p-4 bg-indigo-50/50 rounded-xl border border-indigo-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-black ${
                        formSettings.isTaxEnabled !== false ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-500'
                      }`}>
                        %
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
                          <span>Sales Tax / GST / VAT Calculation</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase font-mono ${
                            formSettings.isTaxEnabled !== false
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : 'bg-slate-200 text-slate-700'
                          }`}>
                            {formSettings.isTaxEnabled !== false ? 'Tax Enabled' : 'Tax Disabled'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Toggle tax calculation on or off globally. When enabled, select a default tax category and value.
                        </p>
                      </div>
                    </div>

                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.isTaxEnabled !== false}
                        onChange={(e) => {
                          const val = e.target.checked;
                          const updated = {
                            ...formSettings,
                            isTaxEnabled: val,
                          };
                          setFormSettings(updated);
                          updateStoreSettings(updated);
                          triggerSuccess(`Store sales tax calculation ${val ? 'enabled' : 'disabled'}`);
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                      <span className="ml-2 text-xs font-bold text-slate-700">
                        {formSettings.isTaxEnabled !== false ? 'Enabled' : 'Disabled'}
                      </span>
                    </label>
                  </div>

                  {formSettings.isTaxEnabled !== false ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-indigo-200/60">
                      <div>
                        <label className="font-semibold text-slate-700 block mb-1">
                          Default Tax Category & Rate Value *
                        </label>
                        <select
                          value={formSettings.defaultTaxCategoryId || ''}
                          onChange={(e) => {
                            const catId = e.target.value;
                            const matchedSlab = (formSettings.customTaxSlabs || []).find((s) => s.id === catId);
                            updateSettingsBatch({
                              defaultTaxCategoryId: catId,
                              defaultTaxRatePercent: matchedSlab ? matchedSlab.rate : formSettings.defaultTaxRatePercent,
                            });
                          }}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none bg-white"
                        >
                          {(formSettings.customTaxSlabs || []).map((slab) => (
                            <option key={slab.id} value={slab.id}>
                              {slab.name} ({slab.rate}% Tax{slab.hsnCode ? ` • HSN: ${slab.hsnCode}` : ''})
                            </option>
                          ))}
                        </select>
                        <span className="text-[10px] text-slate-500 mt-0.5 block">
                          Applied to new billing carts and default product roll additions.
                        </span>
                      </div>

                      <div className="flex flex-col justify-between">
                        <div>
                          <label className="font-semibold text-slate-700 block mb-1">
                            Applied Tax Value Rate
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              value={formSettings.defaultTaxRatePercent}
                              onChange={(e) =>
                                updateSetting('defaultTaxRatePercent', parseFloat(e.target.value) || 0)
                              }
                              className="w-28 px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none bg-white"
                            />
                            <span className="font-bold text-slate-600">% GST / Sales Tax</span>
                            <button
                              type="button"
                              onClick={() => setActiveTab('categories')}
                              className="ml-auto text-xs text-indigo-600 hover:text-indigo-800 font-semibold underline cursor-pointer"
                            >
                              Manage Categories &rarr;
                            </button>
                          </div>
                        </div>
                        <span className="text-[10px] text-slate-500 mt-1 block">
                          Active Category: <strong>
                            {(formSettings.customTaxSlabs || []).find(
                              (s) => s.id === formSettings.defaultTaxCategoryId
                            )?.name || `${formSettings.defaultTaxRatePercent}% GST`}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs">
                      <strong>Tax Calculation is Globally Disabled.</strong> Cart subtotals in the POS terminal will have 0% tax added, and tax invoice lines will reflect zero tax. You can still re-enable it anytime or override tax per transaction in POS.
                    </div>
                  )}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Wholesale Minimum Order Quantity (Meters)</label>
                  <input
                    type="number"
                    value={formSettings.defaultWholesaleMinMeters}
                    onChange={(e) => updateSetting('defaultWholesaleMinMeters', parseFloat(e.target.value) || 30)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    min="5"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Standard wholesale discount threshold applied to bulk buyers.
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formSettings.taxInclusivePricing}
                      onChange={(e) => updateSetting('taxInclusivePricing', e.target.checked)}
                      className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                    />
                    <div>
                      <span className="font-semibold text-slate-900 block text-xs">Tax-Inclusive MRP Display</span>
                      <span className="text-[10px] text-slate-500">Retail price already includes GST/tax component</span>
                    </div>
                  </label>
                </div>

                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formSettings.allowNegativeStockSale}
                      onChange={(e) => updateSetting('allowNegativeStockSale', e.target.checked)}
                      className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                    />
                    <div>
                      <span className="font-semibold text-slate-900 block text-xs">Allow Negative Stock Billing</span>
                      <span className="text-[10px] text-slate-500">Permit billing even if system stock shows zero (e.g. unrecorded loom arrival)</span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Product Search, Sourcing Audit & Security Policies */}
              <div className="pt-3 border-t border-slate-200">
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide mb-3">
                  Product Search, Lifecycle Audit & Cashier Permissions
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.showSupplierInPosDetails ?? true}
                        onChange={(e) => updateSetting('showSupplierInPosDetails', e.target.checked)}
                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-semibold text-slate-900 block text-xs">Show Supplier in POS Product Audit</span>
                        <span className="text-[10px] text-slate-500">Displays mill name & contact details in cashier search eye modal</span>
                      </div>
                    </label>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.showCostPriceToCashiers ?? false}
                        onChange={(e) => updateSetting('showCostPriceToCashiers', e.target.checked)}
                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-semibold text-slate-900 block text-xs">Expose Mill Cost Price to Cashiers</span>
                        <span className="text-[10px] text-slate-500">Security default: Unchecked (protected and masked to admin only)</span>
                      </div>
                    </label>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.enableProductAuditPdfExport ?? true}
                        onChange={(e) => updateSetting('enableProductAuditPdfExport', e.target.checked)}
                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-semibold text-slate-900 block text-xs">Enable 1-Click PDF Dossier Export</span>
                        <span className="text-[10px] text-slate-500">Allow instant printable/PDF product lifecycle audits from search modal</span>
                      </div>
                    </label>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.requireReceiptForReturns ?? false}
                        onChange={(e) => updateSetting('requireReceiptForReturns', e.target.checked)}
                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-semibold text-slate-900 block text-xs">Require Original Receipt for Returns</span>
                        <span className="text-[10px] text-slate-500">Enforce strict return policy requiring existing invoice lookup</span>
                      </div>
                    </label>
                  </div>
                </div>
              </div>

              {/* System Alert Database & Lookahead Threshold Rules */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                    System Alert Database &amp; Threshold Rules
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Control how security, cash float, and operational risk alerts are persisted to the database and surfaced in Dashboard &amp; Analyse &rarr; Alerts DB.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.alertSettings?.persistOperationalAlertsToDb ?? true}
                        onChange={(e) =>
                          setFormSettings((prev) => ({
                            ...prev,
                            alertSettings: {
                              vendorDueLookaheadDays: prev.alertSettings?.vendorDueLookaheadDays ?? 10,
                              chequeMaturityLookaheadDays: prev.alertSettings?.chequeMaturityLookaheadDays ?? 14,
                              customerLongDueDays: prev.alertSettings?.customerLongDueDays ?? 25,
                              expiryLookaheadDays: prev.alertSettings?.expiryLookaheadDays ?? 30,
                              blockExpiredPosSale: prev.alertSettings?.blockExpiredPosSale ?? false,
                              autoResolveClearedStockAlerts: prev.alertSettings?.autoResolveClearedStockAlerts ?? false,
                              persistOperationalAlertsToDb: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-semibold text-slate-900 block text-xs">
                          Persist Operational Alerts to Database
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Automatically sync low-stock, expiry, vendor dues, receivables &amp; cheque alerts into /systemAlerts
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.alertSettings?.autoResolveClearedStockAlerts ?? false}
                        onChange={(e) =>
                          setFormSettings((prev) => ({
                            ...prev,
                            alertSettings: {
                              persistOperationalAlertsToDb: prev.alertSettings?.persistOperationalAlertsToDb ?? true,
                              vendorDueLookaheadDays: prev.alertSettings?.vendorDueLookaheadDays ?? 10,
                              chequeMaturityLookaheadDays: prev.alertSettings?.chequeMaturityLookaheadDays ?? 14,
                              customerLongDueDays: prev.alertSettings?.customerLongDueDays ?? 25,
                              expiryLookaheadDays: prev.alertSettings?.expiryLookaheadDays ?? 30,
                              blockExpiredPosSale: prev.alertSettings?.blockExpiredPosSale ?? false,
                              autoResolveClearedStockAlerts: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <div>
                        <span className="font-semibold text-slate-900 block text-xs">
                          Auto-Resolve Cleared Operational Alerts
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Automatically mark active operational DB alerts resolved once stock, expiry, dues, or cheques clear
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="p-3 bg-rose-50/50 rounded-lg border border-rose-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formSettings.alertSettings?.blockExpiredPosSale ?? false}
                        onChange={(e) =>
                          setFormSettings((prev) => ({
                            ...prev,
                            alertSettings: {
                              persistOperationalAlertsToDb: prev.alertSettings?.persistOperationalAlertsToDb ?? true,
                              vendorDueLookaheadDays: prev.alertSettings?.vendorDueLookaheadDays ?? 10,
                              chequeMaturityLookaheadDays: prev.alertSettings?.chequeMaturityLookaheadDays ?? 14,
                              customerLongDueDays: prev.alertSettings?.customerLongDueDays ?? 25,
                              expiryLookaheadDays: prev.alertSettings?.expiryLookaheadDays ?? 30,
                              autoResolveClearedStockAlerts: prev.alertSettings?.autoResolveClearedStockAlerts ?? false,
                              blockExpiredPosSale: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 text-rose-600 rounded border-slate-300 focus:ring-rose-500"
                      />
                      <div>
                        <span className="font-semibold text-slate-900 block text-xs">
                          Block Expired Products in POS Checkout
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Prevent cashiers from billing expired shelf-life items (when disabled, shows warning only)
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Product Expiry Lookahead (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={formSettings.alertSettings?.expiryLookaheadDays ?? 30}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(365, Math.floor(Number(e.target.value) || 30)));
                        setFormSettings((prev) => ({
                          ...prev,
                          alertSettings: {
                            persistOperationalAlertsToDb: prev.alertSettings?.persistOperationalAlertsToDb ?? true,
                            vendorDueLookaheadDays: prev.alertSettings?.vendorDueLookaheadDays ?? 10,
                            chequeMaturityLookaheadDays: prev.alertSettings?.chequeMaturityLookaheadDays ?? 14,
                            customerLongDueDays: prev.alertSettings?.customerLongDueDays ?? 25,
                            expiryLookaheadDays: val,
                            blockExpiredPosSale: prev.alertSettings?.blockExpiredPosSale ?? false,
                            autoResolveClearedStockAlerts: prev.alertSettings?.autoResolveClearedStockAlerts ?? false,
                          },
                        }));
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Vendor Due Lookahead (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={formSettings.alertSettings?.vendorDueLookaheadDays ?? 10}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(90, Math.floor(Number(e.target.value) || 10)));
                        setFormSettings((prev) => ({
                          ...prev,
                          alertSettings: {
                            persistOperationalAlertsToDb: prev.alertSettings?.persistOperationalAlertsToDb ?? true,
                            vendorDueLookaheadDays: val,
                            chequeMaturityLookaheadDays: prev.alertSettings?.chequeMaturityLookaheadDays ?? 14,
                            customerLongDueDays: prev.alertSettings?.customerLongDueDays ?? 25,
                            expiryLookaheadDays: prev.alertSettings?.expiryLookaheadDays ?? 30,
                            blockExpiredPosSale: prev.alertSettings?.blockExpiredPosSale ?? false,
                            autoResolveClearedStockAlerts: prev.alertSettings?.autoResolveClearedStockAlerts ?? false,
                          },
                        }));
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Cheque Maturity Lookahead (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={formSettings.alertSettings?.chequeMaturityLookaheadDays ?? 14}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(90, Math.floor(Number(e.target.value) || 14)));
                        setFormSettings((prev) => ({
                          ...prev,
                          alertSettings: {
                            persistOperationalAlertsToDb: prev.alertSettings?.persistOperationalAlertsToDb ?? true,
                            vendorDueLookaheadDays: prev.alertSettings?.vendorDueLookaheadDays ?? 10,
                            chequeMaturityLookaheadDays: val,
                            customerLongDueDays: prev.alertSettings?.customerLongDueDays ?? 25,
                            expiryLookaheadDays: prev.alertSettings?.expiryLookaheadDays ?? 30,
                            blockExpiredPosSale: prev.alertSettings?.blockExpiredPosSale ?? false,
                            autoResolveClearedStockAlerts: prev.alertSettings?.autoResolveClearedStockAlerts ?? false,
                          },
                        }));
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      Customer Long-Due Aging (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={formSettings.alertSettings?.customerLongDueDays ?? 25}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(180, Math.floor(Number(e.target.value) || 25)));
                        setFormSettings((prev) => ({
                          ...prev,
                          alertSettings: {
                            persistOperationalAlertsToDb: prev.alertSettings?.persistOperationalAlertsToDb ?? true,
                            vendorDueLookaheadDays: prev.alertSettings?.vendorDueLookaheadDays ?? 10,
                            chequeMaturityLookaheadDays: prev.alertSettings?.chequeMaturityLookaheadDays ?? 14,
                            customerLongDueDays: val,
                            expiryLookaheadDays: prev.alertSettings?.expiryLookaheadDays ?? 30,
                            blockExpiredPosSale: prev.alertSettings?.blockExpiredPosSale ?? false,
                            autoResolveClearedStockAlerts: prev.alertSettings?.autoResolveClearedStockAlerts ?? false,
                          },
                        }));
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end">
                <button
                  onClick={() => handleSaveSettings()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save POS Rules</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 5: WHATSAPP AUTOMATION & MARKETING API */}
          {activeTab === 'whatsapp' && (
            <WhatsAppSettingsTab
              formSettings={formSettings}
              onUpdateLegacyField={(field, value) => updateSetting(field, value)}
              onSaveLegacySettings={(customSettings) => handleSaveSettings(undefined, customSettings)}
              onNotify={triggerSuccess}
            />
          )}

          {/* TAB 6: LINKED BANK ACCOUNTS & LEDGER */}
          {activeTab === 'banks' && (
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Linked Bank Accounts & Merchant Facilities
                  </h3>
                  <p className="text-xs text-slate-500">
                    Accounts used for supplier disbursements, cheque clearances, and card terminal batch settlements.
                  </p>
                </div>
                <button
                  onClick={handleOpenNewBankAccount}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Link Bank Account</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {bankAccounts.map((b) => (
                  <div
                    key={b.id}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 hover:bg-white transition-colors flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
                            <Landmark className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 text-xs sm:text-sm">{b.bankName}</div>
                            <div className="text-[10px] text-slate-500">{b.branch} • {b.accountType}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEditBankAccount(b)}
                            title="Edit Account"
                            className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteBankAccount(b.id, b.bankName)}
                            title="Remove Account"
                            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 ml-1">
                            {b.currency}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-baseline justify-between">
                        <div>
                          <div className="text-[10px] text-slate-400 font-mono">A/C: {b.accountNumber}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-400 uppercase font-semibold">Ledger Balance</div>
                          <div className="text-sm font-mono font-bold text-slate-900">
                            {getCurrencySymbol(formSettings)}{b.currentBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 7: BACKUP, EXPORT & RESTORE */}
          {activeTab === 'backup' && (
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                  System Data Backup, Export & Restore
                </h3>
                <p className="text-xs text-slate-500">
                  Safeguard complete business records including inventory rolls, supplier ledgers, sales bills, and branch settings.
                </p>
              </div>

              {backupStatus && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    backupStatus.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {backupStatus.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span>{backupStatus.message}</span>
                  </div>
                  <button onClick={() => setBackupStatus(null)} className="text-xs font-semibold">
                    Dismiss
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Export Card */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900 font-bold text-xs">
                      <Download className="w-4 h-4 text-indigo-600" />
                      <span>Download Full System Backup</span>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {activeDbProviderLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Exports a complete JSON snapshot directly from {activeDbProviderLabel} including catalog, stock ledgers, sales, customers, suppliers, cheques (with reminders &amp; scans), accounting GL, alerts, and preferences. Passwords &amp; DB secrets are automatically redacted.
                  </p>
                  <button
                    onClick={handleDownloadBackup}
                    disabled={isExportingBackup}
                    className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-2 shadow-xs transition-colors"
                  >
                    {isExportingBackup ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>{isExportingBackup ? 'Exporting Full Snapshot...' : 'Download JSON Snapshot'}</span>
                  </button>
                </div>

                {/* Import Card */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900 font-bold text-xs">
                      <Upload className="w-4 h-4 text-emerald-600" />
                      <span>Restore from Backup File</span>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Preview First
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Select a previously exported JSON backup to inspect its record counts, choose Merge or Replace mode, and persist restored data back into {activeDbProviderLabel}. Existing staff passwords &amp; DB credentials remain preserved.
                  </p>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleRestoreFile}
                    accept=".json,application/json"
                    className="hidden"
                  />
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isRestoringBackup}
                    className="w-full py-2 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-800 font-bold rounded-lg text-xs border border-slate-300 flex items-center justify-center gap-2 transition-colors shadow-2xs"
                  >
                    <Upload className="w-4 h-4 text-slate-600" />
                    <span>{isRestoringBackup ? 'Restoring Data...' : 'Select Backup (.json) File'}</span>
                  </button>
                </div>
              </div>

              {!isTrueSuperAdmin && (
                <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Full server-side backup export and restore on {activeDbProviderLabel} require a verified Super Admin account.</span>
                </div>
              )}

              {/* Restore Preview & Confirmation Modal */}
              {pendingRestore && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
                  <div className="bg-white rounded-xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 space-y-4">
                    <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">Confirm System Backup Restore</h4>
                        <p className="text-xs text-slate-500 mt-0.5 break-all">{pendingRestore.fileName}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => !isRestoringBackup && setPendingRestore(null)}
                        className="p-1 rounded text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-semibold text-slate-500 uppercase">Total Records</div>
                        <div className="text-base font-extrabold text-slate-900 font-mono">
                          {pendingRestore.summary.totalRecords.toLocaleString()}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-semibold text-slate-500 uppercase">Version / Source</div>
                        <div className="text-xs font-bold text-slate-800 mt-1">
                          v{pendingRestore.summary.version} • {pendingRestore.summary.sourceBackend}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-semibold text-slate-500 uppercase">Target DB</div>
                        <div className="text-xs font-bold text-indigo-700 mt-1">{activeDbProviderLabel}</div>
                      </div>
                    </div>

                    {pendingRestore.summary.sectionCounts.length > 0 && (
                      <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {pendingRestore.summary.sectionCounts.map((sec) => (
                          <div key={sec.key} className="px-3 py-1.5 flex items-center justify-between text-xs">
                            <span className="text-slate-700">{sec.label}</span>
                            <span className="font-mono font-bold text-slate-900">{sec.count.toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-2 text-xs">
                      <div className="font-bold text-slate-800">Restore Mode</div>
                      <label className="flex items-start gap-2 p-2.5 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
                        <input
                          type="radio"
                          name="restoreMode"
                          checked={restoreMode === 'merge'}
                          onChange={() => setRestoreMode('merge')}
                          className="mt-0.5"
                        />
                        <span>
                          <span className="font-bold text-slate-900 block">Merge / Upsert (Recommended)</span>
                          <span className="text-slate-500">Adds missing records and updates matching IDs without deleting newer entries.</span>
                        </span>
                      </label>
                      {formSettings.databaseConfig?.activeProvider === 'mysql' && (
                        <label className="flex items-start gap-2 p-2.5 rounded-lg border border-amber-200 bg-amber-50/40 cursor-pointer hover:bg-amber-50">
                          <input
                            type="radio"
                            name="restoreMode"
                            checked={restoreMode === 'replace'}
                            onChange={() => setRestoreMode('replace')}
                            className="mt-0.5"
                          />
                          <span>
                            <span className="font-bold text-amber-900 block">Replace Matching Tables (Full Rollback)</span>
                            <span className="text-amber-800/80">Clears each included operational table inside a single MySQL transaction before restoring. Your active Super Admin login is always preserved.</span>
                          </span>
                        </label>
                      )}
                      <label className="flex items-center gap-2 pt-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={downloadSafetyBeforeRestore}
                          onChange={(e) => setDownloadSafetyBeforeRestore(e.target.checked)}
                        />
                        <span className="font-semibold text-slate-700">Download a safety backup of current data before restoring</span>
                      </label>
                    </div>

                    {pendingRestore.summary.warnings.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                        {pendingRestore.summary.warnings.map((w, i) => (
                          <div key={i}>• {w}</div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isRestoringBackup}
                        onClick={() => setPendingRestore(null)}
                        className="flex-1 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-50 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isRestoringBackup}
                        onClick={handleConfirmRestore}
                        className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {isRestoringBackup && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                        <span>{isRestoringBackup ? 'Restoring...' : 'Confirm & Restore'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Danger Zone */}
              <div className="p-4 rounded-xl border-2 border-rose-300 bg-rose-50/50 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-rose-900 font-extrabold text-xs">
                    <ShieldAlert className="w-4.5 h-4.5 text-rose-600 shrink-0" />
                    <span>Wipe All Operational Data (Fresh Production System)</span>
                  </div>
                  <span className="px-2 py-0.5 bg-rose-100 text-rose-800 text-[10px] font-black uppercase rounded tracking-wider flex items-center gap-1 border border-rose-300">
                    <Lock className="w-3 h-3 text-rose-600" />
                    <span>Superuser Password & Backup Required</span>
                  </span>
                </div>
                <p className="text-xs text-rose-800/90 leading-relaxed">
                  Permanently wipe all operational and sample data (fabrics inventory, POS sales, customer credit ledgers, cash register logs, system alerts, purchase orders, transfers, and chats) across every tab and from the cloud database. Your business settings, branding logos, tax rules, and branch locations are preserved.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    id="btn-wipe-operational-data"
                    onClick={handleOpenWipeSecurityModal}
                    disabled={isWipingData}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 disabled:opacity-50 text-white font-extrabold rounded-lg text-xs flex items-center gap-2 transition-all shadow-sm cursor-pointer border border-rose-700"
                  >
                    <Lock className="w-3.5 h-3.5 text-rose-200" />
                    <span>{isWipingData ? 'Wiping All Data...' : 'Wipe All Data Except Settings (Security Verification Required)'}</span>
                  </button>
                  <span className="text-[11px] text-rose-700 font-semibold flex items-center gap-1">
                    <Download className="w-3.5 h-3.5 text-rose-600" />
                    <span>Automatic system backup downloaded before wipe</span>
                  </span>
                </div>
                {wipeDangerZoneError && (
                  <div className="p-2.5 rounded-lg border border-rose-300 bg-rose-100/90 text-rose-900 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{wipeDangerZoneError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWipeDangerZoneError(null)}
                      className="text-xs font-semibold text-rose-700 hover:text-rose-900 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 12: DATABASE MIGRATION (SUPER ADMIN ONLY) */}
          {activeTab === 'database_migration' && (
            <DatabaseMigrationTab
              onSave={handleSaveSettings}
              triggerSuccess={triggerSuccess}
            />
          )}

          {/* TAB: BULK PRODUCT IMAGE MATCHING & UPLOADER */}
          {activeTab === 'bulk_images' && (
            <BulkImageSettingsTab />
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* MODAL: ADD / EDIT LOCATION */}
      {/* ------------------------------------------------------------- */}
      {showLocationModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="font-bold text-slate-900 text-sm">
                {editingLocationId ? 'EDIT BRANCH LOCATION' : 'REGISTER NEW BRANCH LOCATION'}
              </h3>
              <button
                onClick={() => setShowLocationModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveLocation} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-0.5">Location Name *</label>
                <input
                  type="text"
                  required
                  value={locationForm.name}
                  onChange={(e) => setLocationForm({ ...locationForm, name: e.target.value })}
                  placeholder="e.g. Metro Commercial Outlet"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Branch Code *</label>
                  <input
                    type="text"
                    required
                    value={locationForm.code}
                    onChange={(e) => setLocationForm({ ...locationForm, code: e.target.value.toUpperCase() })}
                    placeholder="SRR-05"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono uppercase text-slate-900 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Facility Type *</label>
                  <select
                    value={locationForm.type}
                    onChange={(e) =>
                      setLocationForm({
                        ...locationForm,
                        type: e.target.value as Location['type'],
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="showroom">Showroom</option>
                    <option value="boutique">Luxury Boutique</option>
                    <option value="warehouse">Warehouse</option>
                    <option value="mill_outlet">Mill Outlet</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-0.5">Full Physical Address</label>
                <input
                  type="text"
                  value={locationForm.address}
                  onChange={(e) => setLocationForm({ ...locationForm, address: e.target.value })}
                  placeholder="Plot 55, Textile Market Tower..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Contact Phone</label>
                  <input
                    type="text"
                    value={locationForm.phone}
                    onChange={(e) => setLocationForm({ ...locationForm, phone: e.target.value })}
                    placeholder="+1 (555) 234-8905"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Branch Tax ID / Business Reg</label>
                  <input
                    type="text"
                    value={locationForm.taxNumber}
                    onChange={(e) => setLocationForm({ ...locationForm, taxNumber: e.target.value.toUpperCase() })}
                    placeholder="TX-GST-9925"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500 font-mono uppercase"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowLocationModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs transition-colors"
                >
                  {editingLocationId ? 'Update Branch' : 'Register Location'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* MODAL: ADD BANK ACCOUNT */}
      {/* ------------------------------------------------------------- */}
      {showBankModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="font-bold text-slate-900 text-sm">
                {editingBankId ? 'EDIT BUSINESS BANK ACCOUNT' : 'LINK BUSINESS BANK ACCOUNT'}
              </h3>
              <button
                onClick={() => {
                  setShowBankModal(false);
                  setEditingBankId(null);
                }}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBankAccount} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-0.5">Bank Name *</label>
                <input
                  type="text"
                  required
                  value={bankForm.bankName}
                  onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                  placeholder="e.g. National Merchant Bank"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Account Number *</label>
                  <input
                    type="text"
                    required
                    value={bankForm.accountNumber}
                    onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                    placeholder="**** 8492"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-slate-900 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Account Type</label>
                  <select
                    value={bankForm.accountType}
                    onChange={(e) =>
                      setBankForm({
                        ...bankForm,
                        accountType: e.target.value as any,
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="Current Account">Current Account</option>
                    <option value="Cash Credit / Overdraft">Cash Credit / Overdraft</option>
                    <option value="Savings Account">Savings Account</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Branch / IFSC Code</label>
                  <input
                    type="text"
                    value={bankForm.branch}
                    onChange={(e) => setBankForm({ ...bankForm, branch: e.target.value })}
                    placeholder="Downtown Commercial Branch"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-0.5">Opening Balance ({getCurrencySymbol(formSettings)})</label>
                  <input
                    type="number"
                    step="0.01"
                    value={bankForm.currentBalance}
                    onChange={(e) => setBankForm({ ...bankForm, currentBalance: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono text-slate-900 focus:outline-none focus:border-indigo-500 font-bold"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowBankModal(false);
                    setEditingBankId(null);
                  }}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs transition-colors"
                >
                  {editingBankId ? 'Update Bank Account' : 'Link Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ------------------------------------------------------------- */}
      {/* MODAL: HIGH SECURITY SYSTEM DATA WIPE & RESET PROTOCOL */}
      {/* ------------------------------------------------------------- */}
      {showWipeSecurityModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border-2 border-rose-600 overflow-hidden space-y-0 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="bg-rose-950 px-5 py-4 border-b border-rose-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-rose-900/80 rounded-xl border border-rose-700/60 shadow-xs">
                  <ShieldAlert className="w-6 h-6 text-rose-300" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-sm tracking-wide text-white uppercase">
                      High Security Protocol: Data Wipe
                    </h3>
                    <span className="px-2 py-0.2 bg-rose-600/80 text-rose-100 text-[10px] font-black uppercase rounded tracking-wider border border-rose-500">
                      Tier 1 Superuser
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-200/80 mt-0.5">
                    Irreversible operational database purge with mandatory safety verification
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!isWipingData) setShowWipeSecurityModal(false);
                }}
                disabled={isWipingData}
                className="p-1.5 rounded-lg text-rose-300 hover:text-white hover:bg-rose-900/80 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content Body */}
            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
              {/* Purge / Retention Summary Banner */}
              <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-2">
                <div className="flex items-center gap-2 text-rose-900 font-extrabold">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Destructive Action Warning</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1">
                  <div className="bg-white/80 p-2 rounded-lg border border-rose-200">
                    <span className="font-extrabold text-rose-800 block mb-0.5">✕ Permanently Purged:</span>
                    <ul className="text-slate-600 list-disc list-inside space-y-0.5 text-[10.5px]">
                      <li>Fabric inventory rolls & stock</li>
                      <li>POS sales orders & receipt records</li>
                      <li>Customer ledgers & balances</li>
                      <li>Cash register shift logs & drawer entries</li>
                      <li>Supplier bills, returns & transfers</li>
                    </ul>
                  </div>
                  <div className="bg-white/80 p-2 rounded-lg border border-emerald-200">
                    <span className="font-extrabold text-emerald-800 block mb-0.5">✓ Intact & Preserved:</span>
                    <ul className="text-slate-600 list-disc list-inside space-y-0.5 text-[10.5px]">
                      <li>Business settings & branding</li>
                      <li>Tax slabs & GST HSN configurations</li>
                      <li>Branch locations & warehouses</li>
                      <li>Printer & thermal label settings</li>
                      <li>Superadmin login credentials</li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Requirement 1: Mandatory System Backup Download */}
              <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-indigo-950 flex items-center gap-1.5 text-xs">
                    <Download className="w-4 h-4 text-indigo-600" />
                    <span>Requirement 1: Mandatory Pre-Wipe Backup Snapshot</span>
                  </span>
                  <span className="px-1.5 py-0.5 bg-indigo-200/80 text-indigo-900 text-[9.5px] font-black uppercase rounded">
                    Strict Requirement
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Before performing a data wipe, a full JSON backup of the system must be downloaded to your workstation. If you proceed without manually clicking the download button, the system will automatically download it for you before purging.
                </p>

                {hasDownloadedEmergencyBackup ? (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-lg flex items-center justify-between gap-2 text-emerald-800">
                    <div className="flex items-center gap-2">
                      <FileCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div>
                        <span className="font-extrabold block text-xs">Emergency Backup Successfully Downloaded</span>
                        <span className="font-mono text-[10px] text-emerald-700 block truncate max-w-sm">
                          {emergencyBackupFilename || 'RoyalFabrics_EMERGENCY_PRE_WIPE_BACKUP.json'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadEmergencyBackup}
                      className="px-2 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded text-[10px] font-bold cursor-pointer"
                    >
                      Download Again
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleDownloadEmergencyBackup}
                    disabled={isDownloadingBackup}
                    className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-98 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer"
                  >
                    <Download className={`w-3.5 h-3.5 ${isDownloadingBackup ? 'animate-bounce' : ''}`} />
                    <span>{isDownloadingBackup ? 'Generating & Downloading...' : 'Download Pre-Wipe Backup Now (Required)'}</span>
                  </button>
                )}
              </div>

              {/* Requirement 2: Superuser Password Verification */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-extrabold text-slate-900 flex items-center gap-1.5 text-xs">
                    <KeyRound className="w-4 h-4 text-amber-600" />
                    <span>
                      Requirement 2: Superuser Password Verification{' '}
                      {wipeAuthMode === 'session_unconfigured' ? '(Optional)' : '*'}
                    </span>
                  </label>
                  <span className="text-[10px] text-slate-500 font-semibold">
                    Superuser: {currentUser.name} ({currentUser.role})
                  </span>
                </div>
                {wipeAuthMode === 'session_unconfigured' ? (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 leading-relaxed">
                    No superuser password or PIN is currently configured on this account. Your active Super Admin session and the exact security confirmation phrase below will authorize this wipe.
                  </p>
                ) : (
                  <div className="relative">
                    <input
                      type={showSuperuserPassword ? 'text' : 'password'}
                      value={superuserPasswordInput}
                      onChange={(e) => setSuperuserPasswordInput(e.target.value)}
                      placeholder="Enter superuser password"
                      className="w-full pl-3 pr-9 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 font-mono text-xs focus:ring-2 focus:ring-rose-500 focus:outline-none"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSuperuserPassword(!showSuperuserPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showSuperuserPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              {/* Requirement 3: Exact Confirmation Phrase */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <label className="font-extrabold text-slate-900 block text-xs">
                  <span>Requirement 3: Type Security Phrase *</span>
                  <span className="font-normal text-slate-500 block text-[11px] mt-0.5">
                    To prevent accidental clicks, type <span className="font-mono font-black text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded select-all">{WIPE_CONFIRMATION_PHRASE}</span> exactly below:
                  </span>
                </label>
                <input
                  type="text"
                  value={securityPhraseInput}
                  onChange={(e) => setSecurityPhraseInput(e.target.value)}
                  placeholder={WIPE_CONFIRMATION_PHRASE}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 font-mono font-bold text-xs focus:ring-2 focus:ring-rose-500 focus:outline-none uppercase"
                />
              </div>

              {/* Requirement 4: Explicit Safety Acknowledgments */}
              <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-2 text-[11px]">
                <label className="flex items-start gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ackPurgeCheckbox}
                    onChange={(e) => setAckPurgeCheckbox(e.target.checked)}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 mt-0.5 cursor-pointer"
                  />
                  <span className="font-semibold leading-tight">
                    I understand that all fabrics inventory, sales receipts, customer balances, and ledger logs will be wiped permanently from cloud database.
                  </span>
                </label>

                <label className="flex items-start gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ackSettingsPreserved}
                    onChange={(e) => setAckSettingsPreserved(e.target.checked)}
                    className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 mt-0.5 cursor-pointer"
                  />
                  <span className="font-semibold leading-tight">
                    I acknowledge that store identity, registered branch locations, tax rules, and system settings will remain preserved.
                  </span>
                </label>
              </div>

              {/* Security Error Banner */}
              {wipeSecurityError && (
                <div className="p-3 bg-rose-100 border border-rose-300 rounded-xl text-rose-900 font-bold text-xs flex items-center gap-2 animate-in shake duration-150">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{wipeSecurityError}</span>
                </div>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="bg-slate-100 px-5 py-3.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setShowWipeSecurityModal(false)}
                disabled={isWipingData}
                className="px-4 py-2 bg-white hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold rounded-lg text-xs transition-colors cursor-pointer"
              >
                Cancel & Abort
              </button>

              <button
                type="button"
                id="btn-confirm-authorized-wipe"
                onClick={handleExecuteAuthorizedWipe}
                disabled={
                  isWipingData ||
                  (wipeAuthMode !== 'session_unconfigured' && !superuserPasswordInput.trim()) ||
                  securityPhraseInput.trim().toUpperCase() !== WIPE_CONFIRMATION_PHRASE ||
                  !ackPurgeCheckbox ||
                  !ackSettingsPreserved
                }
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold rounded-lg text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer border border-rose-700"
              >
                <Lock className={`w-3.5 h-3.5 ${isWipingData ? 'animate-spin' : ''}`} />
                <span>{isWipingData ? 'Wiping All Data...' : 'Download Backup & Authorize Permanent Wipe'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
