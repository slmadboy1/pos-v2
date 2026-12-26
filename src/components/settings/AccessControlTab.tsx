import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  UserCheck,
  UserPlus,
  KeyRound,
  Lock,
  Unlock,
  Building,
  CheckCircle2,
  XCircle,
  Save,
  RotateCcw,
  Sparkles,
  Users,
  Store,
  Sliders,
  Trash2,
  Edit2,
  HelpCircle,
  Eye,
  EyeOff,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Filter,
  Settings2,
  Check,
} from 'lucide-react';
import { UserRole, RolePermissions, StaffUser, StoreSettings, ActiveTab } from '../../types';
import { DEFAULT_ROLE_PERMISSIONS } from '../../data/initialData';
import {
  MODULE_FEATURE_GROUPS,
  DEFAULT_ROLE_MODULE_FEATURES,
  getModuleFeatures,
  SETTINGS_TAB_CATALOG,
} from '../../data/moduleFeatures';
import {
  INVENTORY_FORM_GROUPS,
  InventoryFormGroupId,
  getInventoryFieldDefinitions,
} from '../../utils/inventoryFieldConfig';

export const AVAILABLE_USER_MODULES: { tab: ActiveTab; label: string; desc: string }[] = [
  { tab: 'dashboard', label: 'Role Dashboard & Alerts', desc: 'KPI cards, alerts center, security anomalies & widgets' },
  { tab: 'pos', label: 'POS Terminal', desc: 'Retail invoice checkout, returns and billing' },
  { tab: 'inventory', label: 'Inventory Rolls', desc: 'Fabric catalog, multi-variants, cut meters & pricing' },
  { tab: 'barcodes', label: 'Barcode Tags', desc: 'Code128 barcode hang-tag printer' },
  { tab: 'remnants', label: 'Remnants Clearance', desc: 'Bolt end clearance & discounts' },
  { tab: 'tailoring', label: 'Tailoring & Alterations', desc: 'Measurement cards & stitching queue' },
  { tab: 'transfers', label: 'Branch Transfers', desc: 'Inter-branch stock transfer notes (STN)' },
  { tab: 'vendors', label: 'Vendors & Mills', desc: 'Supplier database, purchase bills & invoices' },
  { tab: 'purchase_orders', label: 'Inward PO / GRN', desc: 'Inward shipment inspection' },
  { tab: 'accounting', label: 'Accounting Ledgers', desc: 'Cash register, banking & cheque journal' },
  { tab: 'credit_ledger', label: 'Customer Credit', desc: 'Customer dues & aging ledger' },
  { tab: 'day_closing', label: 'Day Closing & Z-Report', desc: 'Cash drawer count & shift sign-off' },
  { tab: 'wholesale', label: 'Wholesale & B2B', desc: 'Bulk buyer orders & tier margins' },
  { tab: 'reports', label: 'Sales Reports', desc: 'Sales summaries & GST analytics' },
  { tab: 'analyse', label: 'Enterprise BI', desc: 'Deep business intelligence' },
  { tab: 'storefront', label: 'Web Storefront', desc: 'Customer catalog lookbook' },
  { tab: 'whatsapp', label: 'WhatsApp Center', desc: 'Automated CRM & dispatch stream' },
];

export const AVAILABLE_SETTINGS_TABS: { key: string; label: string; desc: string; category?: string }[] =
  SETTINGS_TAB_CATALOG.map((t) => ({
    key: t.key,
    label: t.label,
    desc: t.desc,
    category: t.category,
  }));

interface AccessControlTabProps {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  onSave: () => void;
  triggerSuccess: (msg: string) => void;
}

interface PermissionMeta {
  key: keyof RolePermissions;
  label: string;
  category: string;
  description: string;
}

const PERMISSION_DEFINITIONS: PermissionMeta[] = [
  {
    key: 'canAccessPos',
    label: 'POS Terminal & Cashier Billing',
    category: 'Sales & Terminal',
    description: 'Create retail invoices, scan fabric barcodes, accept cash/card/digital payments.',
  },
  {
    key: 'canApplyDiscounts',
    label: 'Custom Discounts & Overrides',
    category: 'Sales & Terminal',
    description: 'Grant line-item or invoice-level percentage/flat discounts at checkout.',
  },
  {
    key: 'canAccessStorefront',
    label: 'Customer Web Catalog & Showcase',
    category: 'Sales & Terminal',
    description: 'Browse client-facing fabric gallery and lookbook.',
  },
  {
    key: 'canManageInventory',
    label: 'Inventory Bolt & Roll Management',
    category: 'Inventory & Barcodes',
    description: 'Add new rolls, edit cut meters, modify retail pricing, record supplier receiving.',
  },
  {
    key: 'canPrintBarcodes',
    label: 'Barcode & Tag Roll Printing',
    category: 'Inventory & Barcodes',
    description: 'Generate Code128 barcode hang-tags and labels for bolts and rolls.',
  },
  {
    key: 'canTransferStock',
    label: 'Inter-Branch Stock Transfers',
    category: 'Inventory & Barcodes',
    description: 'Dispatch and receive fabric bolt transfers between showrooms and warehouses.',
  },
  {
    key: 'canViewCostPrices',
    label: 'View Purchase Costs & Margins',
    category: 'Financials & Accounts',
    description: 'Reveal wholesale cost per meter and gross profit percentages.',
  },
  {
    key: 'canManageVendors',
    label: 'Vendor & Mill Purchase Invoices',
    category: 'Financials & Accounts',
    description: 'Manage textile suppliers, record purchase invoices, and vendor credit accounts.',
  },
  {
    key: 'canAccessAccounting',
    label: 'Ledgers, Cheques & Bank Accounts',
    category: 'Financials & Accounts',
    description: 'View cash drawer register, deposit uncleared cheques, record hand exchanges.',
  },
  {
    key: 'canManageWholesale',
    label: 'B2B Wholesale Orders & SCM',
    category: 'Wholesale & B2B',
    description: 'Create wholesale consignments, verify MOQ rules, generate transport waybills.',
  },
  {
    key: 'canViewReports',
    label: 'Financial Analytics & GST Reports',
    category: 'Analytics & Audit',
    description: 'Review revenue trends, branch comparative performance, and GST tax slabs.',
  },
  {
    key: 'canManageSettings',
    label: 'Store Profile & Master Catalogs',
    category: 'System Admin',
    description: 'Update business Tax ID, terms, invoice numbering prefixes, and weave catalogs.',
  },
  {
    key: 'canManageStaffAndRoles',
    label: 'Staff User Management & Access Matrix',
    category: 'System Admin',
    description: 'Create staff accounts, reassign roles, and configure the permission matrix.',
  },
  {
    key: 'canExportOrResetDb',
    label: 'Database Snapshots & System Reset',
    category: 'System Admin',
    description: 'Export system-wide JSON backups and perform factory resets.',
  },
  {
    key: 'canAccessDayClosing',
    label: 'Day Closing & Cash Drawer Reconciliation',
    category: 'Financials & Accounts',
    description: 'Perform end-of-day Z-Report closing, count physical cash drawer, and record discrepancy logs.',
  },
  {
    key: 'canManageCustomerCredit',
    label: 'Customer Credit & Receivables Accounts',
    category: 'Financials & Accounts',
    description: 'Set customer credit limits, view outstanding receivable balances, and record collections.',
  },
  {
    key: 'canManageRemnants',
    label: 'Fabric Remnants & Clearance Rack',
    category: 'Inventory & Barcodes',
    description: 'Convert end-of-bolt remnants into discounted clearance items with specialized barcodes.',
  },
  {
    key: 'canManageInwardPO',
    label: 'Goods Inward, PO & GRN Verification',
    category: 'Inventory & Barcodes',
    description: 'Create purchase orders, inspect inward shipments, and generate Goods Received Notes (GRN).',
  },
  {
    key: 'canManageTailoring',
    label: 'Bespoke Tailoring & Stitching Orders',
    category: 'Sales & Terminal',
    description: 'Take customer body measurements, book stitching job cards, and manage tailor assignments.',
  },
  {
    key: 'canManageMultiPricing',
    label: 'Multi-Tier Pricing & Barcode Variants',
    category: 'Inventory & Barcodes',
    description: 'Configure wholesale, retail, and promotional price variants for identical fabric barcodes.',
  },
  {
    key: 'canOverridePrices',
    label: 'Price Override & Custom Rate Entry',
    category: 'Sales & Terminal',
    description: 'Manually override unit rates or enter custom pricing at the POS checkout counter.',
  },
  {
    key: 'canVoidReceipts',
    label: 'Void / Cancel Paid Receipts & Returns',
    category: 'Sales & Terminal',
    description: 'Approve sales invoice cancellations, return vouchers, and customer cash refunds.',
  },
  {
    key: 'canManageWebCustomizer',
    label: 'Web Page Customizer (Every Element)',
    category: 'Web & Storefront',
    description: 'Customize every element of the web storefront: hero banner, marquee notice, catalog style, and footer.',
  },
  {
    key: 'canSetWebOffersFromPos',
    label: 'Set Web Offers & Notice from POS Terminal',
    category: 'Web & Storefront',
    description: 'Publish flash deals, top announcement marquee, and toggle web showcase items directly from the POS.',
  },
  {
    key: 'canManageBulkImages',
    label: 'Bulk Product Image Matching & Uploads',
    category: 'Inventory & Barcodes',
    description: 'Bulk upload product photos with automated filename matching to exact fabric names and SKUs.',
  },
  {
    key: 'canEditSales',
    label: 'Edit Invoices & Correction Requests',
    category: 'Sales & Terminal',
    description: 'Request or submit alterations to finalized customer sales invoices.',
  },
  {
    key: 'canApproveSaleEdits',
    label: 'Approve Invoice Edits & Corrections',
    category: 'System Admin',
    description: 'Audit and approve cashier-requested adjustments to past completed sales transactions.',
  },
  {
    key: 'canManageBillTracking',
    label: 'Bill Tracking, Exchanges & Credit Notes',
    category: 'Sales & Terminal',
    description: 'Lookup past invoices by barcode or phone, issue credit notes, and process customer returns.',
  },
  {
    key: 'canViewAuditLogs',
    label: 'Activity & Audit Log Inspection',
    category: 'Analytics & Audit',
    description: 'Review timestamped system operational audits, price changes, and login events.',
  },
  {
    key: 'canConfigureDummyAdmin',
    label: 'Dummy Admin / Audit Masking',
    category: 'System Admin',
    description: 'Enable and configure the dummy admin sales volume masking ratio.',
  },
  {
    key: 'canManageLocations',
    label: 'Showroom Branches & Warehouses',
    category: 'System Admin',
    description: 'Register, edit, and configure physical showroom branches and warehouse locations.',
  },
  {
    key: 'canManagePrinters',
    label: 'Thermal & Barcode Hardware Setup',
    category: 'System Admin',
    description: 'Configure network/USB thermal receipt printers and industrial barcode label hardware.',
  },
  {
    key: 'canManageMasterCatalogs',
    label: 'Master Taxonomy & Attribute Catalogs',
    category: 'System Admin',
    description: 'Add, rename, and delete fabric categories, weaves, units of measure, grades, widths, and finishes.',
  },
  {
    key: 'canAccessPettyCash',
    label: 'Petty Cash Register & Draw Outs',
    category: 'Financials & Accounts',
    description: 'Record shop expenses (staff lunch, tea, courier, repairs) directly from the POS cash drawer.',
  },
  {
    key: 'canManageCheques',
    label: 'Cheque Registry & Clearance Ledger',
    category: 'Financials & Accounts',
    description: 'Record received and issued cheques, deposit cheques to bank, mark cleared or bounced.',
  },
  {
    key: 'canManageHandExchange',
    label: 'Hand-to-Hand Cash Advances & Loans',
    category: 'Financials & Accounts',
    description: 'Track cash advances to master weavers and temporary cash float exchanges with partners.',
  },
  {
    key: 'canDeleteInventoryRolls',
    label: 'Permanent Fabric Roll Deletion',
    category: 'Inventory & Barcodes',
    description: 'Permanently remove fabric items from database (restricted to high-level administrators).',
  },
  {
    key: 'canReopenClosedShift',
    label: 'Reopen & Adjust Closed POS Registers',
    category: 'Financials & Accounts',
    description: 'Reopen or rectify settled end-of-day register shifts and discrepancy reports.',
  },
  {
    key: 'canManageLoyalty',
    label: 'Loyalty Rewards & Customer Points',
    category: 'Sales & Terminal',
    description: 'Configure reward conversion points, tier rules, and manual point balance adjustments.',
  },
  {
    key: 'canExportData',
    label: 'Data Portability & Backups',
    category: 'System Admin',
    description: 'Export system-wide CSV and JSON backups, customer lists, and financial ledgers.',
  },
  {
    key: 'canManageBarcodeCipher',
    label: 'Secret Cost Price Cipher & Encoding',
    category: 'Inventory & Barcodes',
    description: 'Configure the 10-letter encryption key for encoding wholesale costs onto customer-facing barcode labels.',
  },
];

export const ALL_SYSTEM_ROLES: { role: UserRole; label: string; badge: string; desc: string }[] = [
  { role: 'super_admin', label: 'Super Admin', badge: 'bg-purple-100 text-purple-800 border-purple-200', desc: 'All Showrooms & Full Enterprise Control' },
  { role: 'branch_admin', label: 'Branch Admin', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200', desc: 'Assigned Showroom Location Manager' },
  { role: 'store_manager', label: 'Store Manager', badge: 'bg-blue-100 text-blue-800 border-blue-200', desc: 'Floor Supervisor & Operations Lead' },
  { role: 'cashier', label: 'Cashier', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200', desc: 'Counter POS Billing & Customer Invoicing' },
  { role: 'accountant', label: 'Accountant', badge: 'bg-amber-100 text-amber-800 border-amber-200', desc: 'Ledgers, Cheques, Day Closing & Audit' },
  { role: 'wholesale_manager', label: 'Wholesale Mgr', badge: 'bg-sky-100 text-sky-800 border-sky-200', desc: 'B2B Consignments & Transporters' },
  { role: 'inventory_manager', label: 'Inventory Mgr', badge: 'bg-teal-100 text-teal-800 border-teal-200', desc: 'Fabric Bolts, Receiving & Barcodes' },
  { role: 'cutting_master', label: 'Cutting Master', badge: 'bg-rose-100 text-rose-800 border-rose-200', desc: 'Fabric Cutting Table & Remnant Clearance' },
  { role: 'tailor_master', label: 'Tailor Master', badge: 'bg-orange-100 text-orange-800 border-orange-200', desc: 'Bespoke Stitching Job Cards' },
  { role: 'auditor', label: 'Auditor', badge: 'bg-slate-200 text-slate-800 border-slate-300', desc: 'Read-Only Auditing & Compliance' },
  { role: 'staff', label: 'Floor Staff', badge: 'bg-slate-100 text-slate-700 border-slate-200', desc: 'Terminal POS & Customer Service' },
];

export const AccessControlTab: React.FC<AccessControlTabProps> = ({
  formSettings,
  setFormSettings,
  onSave,
  triggerSuccess,
}) => {
  const {
    staffUsers,
    currentUserId,
    currentUser,
    switchUser,
    addStaffUserAsync,
    updateStaffUserAsync,
    updateStaffCredentials,
    deleteStaffUser,
    toggleStaffUserStatus,
    locations,
    isDummyAdminActive,
    checkPermission,
    checkModuleFeature,
  } = useApp();

  const [selectedRoleFilter, setSelectedRoleFilter] = useState<'all' | UserRole>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [matrixViewRole, setMatrixViewRole] = useState<'all' | UserRole>('all');
  const [permSearch, setPermSearch] = useState('');
  const [matrixMode, setMatrixMode] = useState<'module_features' | 'high_level' | 'inventory_fields'>('module_features');
  const [selectedFieldGroupFilter, setSelectedFieldGroupFilter] = useState<InventoryFormGroupId>('all');
  const [selectedModuleCategory, setSelectedModuleCategory] = useState<ActiveTab | 'all'>('dashboard');
  const [actionScopeFilter, setActionScopeFilter] = useState<'all' | 'view' | 'action' | 'admin'>('all');
  const [expandedUserModule, setExpandedUserModule] = useState<ActiveTab | null>('dashboard');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [revealedPins, setRevealedPins] = useState<Record<string, boolean>>({});
  const [modalSubTab, setModalSubTab] = useState<'profile' | 'modules' | 'permissions' | 'settings'>('profile');
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [userPermSearch, setUserPermSearch] = useState('');

  // Manager restrictions & Superadmin / RBAC Admin detection
  const isTrueSuperAdmin =
    currentUser.role === 'super_admin' && !currentUser.isDummyAdmin && !isDummyAdminActive && !currentUser.isStaged;
  const isSuperAdmin = currentUser.role === 'super_admin' || isDummyAdminActive;
  const canEditRbacMatrix =
    isSuperAdmin ||
    checkPermission('canManageStaffAndRoles') ||
    checkModuleFeature('settings', 'rbac_staff') ||
    checkModuleFeature('settings', 'tab_access_control');
  const isManagerRestricted = !isSuperAdmin && (currentUser.role === 'store_manager' || currentUser.role === 'branch_admin');
  const managerLocationId = currentUser.assignedLocationId || locations[0]?.id || 'loc_main';
  const visiblePermissionDefinitions = isTrueSuperAdmin
    ? PERMISSION_DEFINITIONS
    : PERMISSION_DEFINITIONS.filter((p) => p.key !== 'canConfigureDummyAdmin');

  // Superadmin Password Manager Modal States
  const [passwordModalUser, setPasswordModalUser] = useState<StaffUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [passwordModalError, setPasswordModalError] = useState<string | null>(null);

  // User form state for Add/Edit
  const [userFormData, setUserFormData] = useState<Omit<StaffUser, 'id' | 'createdAt'>>({
    name: '',
    username: '',
    role: 'staff',
    pin: '',
    assignedLocationId: 'loc_main',
    email: '',
    phone: '',
    active: true,
    isDummyAdmin: false,
    allowedModules: undefined,
    allowedSettingsTabs: undefined,
    customFeatureOverrides: undefined,
    customPermissions: undefined,
    shiftTiming: 'Morning (09:00 - 18:00)',
  });

  const handleOpenPasswordManager = (user: StaffUser) => {
    setPasswordModalUser(user);
    setNewPassword('');
    setNewPin('');
    setShowPasswordText(false);
    setPasswordModalError(null);
  };

  const handleSavePasswordModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser) return;
    setPasswordModalError(null);
    if (!newPassword && !newPin) {
      setPasswordModalError('Enter a new password or a 4-digit PIN.');
      return;
    }
    if (newPin && !/^\d{4}$/.test(newPin)) {
      setPasswordModalError('Security PIN must be exactly 4 digits.');
      return;
    }

    const result = await updateStaffCredentials(passwordModalUser.id, {
      ...(newPassword ? { password: newPassword } : {}),
      ...(newPin ? { pin: newPin } : {}),
    });

    if (!result.success) {
      setPasswordModalError(result.error || 'Failed to update credentials on the server.');
      return;
    }

    triggerSuccess(`Successfully updated credentials for ${passwordModalUser.name}.`);
    setPasswordModalUser(null);
    setPasswordModalError(null);
  };

  const handleGeneratePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    let pass = '';
    for (let i = 0; i < 10; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setNewPassword(pass);
    setShowPasswordText(true);
  };

  const handleGeneratePin = () => {
    const pin = Math.floor(1000 + Math.random() * 9000).toString();
    setNewPin(pin);
  };

  // Toggle permission in local formSettings
  const handleTogglePermission = (role: UserRole, permKey: keyof RolePermissions) => {
    if (!canEditRbacMatrix) {
      triggerSuccess('Only Super Admin or authorized RBAC Admins can modify the Role Access Control Matrix.');
      return;
    }

    // Protect Super Admin from revoking their own fundamental access
    if (role === 'super_admin' && (permKey === 'canManageStaffAndRoles' || permKey === 'canManageSettings')) {
      triggerSuccess('Super Admin must retain System Admin and Staff Management authority.');
      return;
    }

    const currentPerms = formSettings.rolePermissions?.[role] || DEFAULT_ROLE_PERMISSIONS[role];
    const updated = {
      ...currentPerms,
      [permKey]: !currentPerms[permKey],
    };

    setFormSettings({
      ...formSettings,
      rolePermissions: {
        ...formSettings.rolePermissions,
        [role]: updated,
      },
    });
  };

  const handleSetAllForRole = (role: UserRole, grant: boolean) => {
    if (!canEditRbacMatrix) return;
    const current = formSettings.rolePermissions?.[role] || DEFAULT_ROLE_PERMISSIONS[role];
    const updated: any = { ...current };
    visiblePermissionDefinitions.forEach((p) => {
      if (role === 'super_admin' && !grant && (p.key === 'canManageStaffAndRoles' || p.key === 'canManageSettings')) {
        return;
      }
      updated[p.key] = grant;
    });
    setFormSettings({
      ...formSettings,
      rolePermissions: {
        ...formSettings.rolePermissions,
        [role]: updated,
      },
    });
    triggerSuccess(`${grant ? 'Granted all' : 'Revoked all'} permissions for ${role.replace('_', ' ')}.`);
  };

  const handleResetToDefaults = () => {
    if (!canEditRbacMatrix) return;
    setFormSettings({
      ...formSettings,
      rolePermissions: DEFAULT_ROLE_PERMISSIONS,
      roleModuleFeatures: DEFAULT_ROLE_MODULE_FEATURES,
    });
    triggerSuccess('Role permissions and module features reset to factory defaults.');
  };

  const handleToggleRoleModuleFeature = (role: UserRole, featureKey: string) => {
    if (!canEditRbacMatrix) {
      triggerSuccess('Only Super Admin or authorized RBAC Admins can modify the Role Feature Matrix.');
      return;
    }

    const currentRoleFeatures = formSettings.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {};
    const fallbackDefault = DEFAULT_ROLE_MODULE_FEATURES[role]?.[featureKey] ?? false;
    const isCurrentlyActive =
      currentRoleFeatures[featureKey] !== undefined ? Boolean(currentRoleFeatures[featureKey]) : fallbackDefault;

    const updated = {
      ...currentRoleFeatures,
      [featureKey]: !isCurrentlyActive,
    };

    setFormSettings({
      ...formSettings,
      roleModuleFeatures: {
        ...(formSettings.roleModuleFeatures || DEFAULT_ROLE_MODULE_FEATURES),
        [role]: updated,
      },
    });
  };

  const handleSetAllModuleFeaturesForRole = (role: UserRole, moduleId: ActiveTab, grant: boolean) => {
    if (!canEditRbacMatrix) return;
    const currentRoleFeatures = { ...(formSettings.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {}) };
    const featuresForMod = MODULE_FEATURE_GROUPS.find((g) => g.moduleId === moduleId)?.features || [];
    featuresForMod.forEach((f) => {
      currentRoleFeatures[f.key] = grant;
    });

    setFormSettings({
      ...formSettings,
      roleModuleFeatures: {
        ...(formSettings.roleModuleFeatures || DEFAULT_ROLE_MODULE_FEATURES),
        [role]: currentRoleFeatures,
      },
    });
    triggerSuccess(`${grant ? 'Granted all' : 'Revoked all'} ${moduleId.toUpperCase()} features for ${role.replace('_', ' ')}.`);
  };

  const handleOpenAddUser = () => {
    setEditingUser(null);
    setUserFormData({
      name: '',
      username: '',
      role: 'cashier',
      pin: String(Math.floor(1000 + Math.random() * 9000)),
      assignedLocationId: isManagerRestricted ? managerLocationId : (locations[0]?.id || 'loc_main'),
      email: '',
      phone: '',
      active: true,
      isDummyAdmin: false,
      allowedModules: undefined,
      allowedSettingsTabs: undefined,
      customFeatureOverrides: undefined,
      customPermissions: undefined,
      shiftTiming: 'Morning (09:00 - 18:00)',
    });
    setModalSubTab('profile');
    setModalError(null);
    setUserPermSearch('');
    setShowAddUserModal(true);
  };

  const handleOpenEditUser = (user: StaffUser) => {
    setEditingUser(user);
    setUserFormData({
      name: user.name,
      username: user.username,
      role: user.role,
      pin: '',
      assignedLocationId: user.assignedLocationId || 'loc_main',
      email: user.email || '',
      phone: user.phone || '',
      active: user.active,
      isDummyAdmin: user.isDummyAdmin || false,
      allowedModules: user.allowedModules,
      allowedSettingsTabs: user.allowedSettingsTabs,
      customFeatureOverrides: user.customFeatureOverrides,
      customPermissions: user.customPermissions ? { ...user.customPermissions } : undefined,
      shiftTiming: user.shiftTiming || 'Morning (09:00 - 18:00)',
    });
    setModalSubTab('profile');
    setModalError(null);
    setUserPermSearch('');
    setShowAddUserModal(true);
  };

  const handleSaveUserForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingUser) return;
    setModalError(null);
    const trimmedName = userFormData.name.trim();
    const trimmedUsername = userFormData.username.trim().toLowerCase();

    if (!trimmedName || trimmedName.length < 2) {
      setModalError('Validation Error: Staff Full Name must be at least 2 characters.');
      setModalSubTab('profile');
      return;
    }

    if (!trimmedUsername || trimmedUsername.length < 3) {
      setModalError('Validation Error: Username / ID must be at least 3 characters.');
      setModalSubTab('profile');
      return;
    }

    // Check unique username
    const usernameTaken = staffUsers.some(
      (u) => u.username.toLowerCase() === trimmedUsername && u.id !== editingUser?.id
    );
    if (usernameTaken) {
      setModalError(`Validation Error: The username "@${trimmedUsername}" is already taken by another staff member. Please specify a unique username.`);
      setModalSubTab('profile');
      return;
    }

    if (!editingUser && (!userFormData.pin || userFormData.pin.length < 4 || !/^\d+$/.test(userFormData.pin))) {
      setModalError('Validation Error: Security PIN must be 4 to 6 numeric digits.');
      setModalSubTab('profile');
      return;
    }
    if (editingUser && userFormData.pin && (userFormData.pin.length < 4 || !/^\d+$/.test(userFormData.pin))) {
      setModalError('Validation Error: New Security PIN must be 4 to 6 numeric digits.');
      setModalSubTab('profile');
      return;
    }

    if (!userFormData.phone?.trim()) {
      setModalError('Validation Error: Staff Contact Phone Number is mandatory for branch communications and shift accountability.');
      setModalSubTab('profile');
      return;
    }

    // Branch assignment rule:
    // If role is cashier, store_manager, branch_admin, cutting_master, tailor_master, staff:
    const BRANCH_MANDATORY_ROLES: UserRole[] = [
      'cashier',
      'store_manager',
      'branch_admin',
      'cutting_master',
      'tailor_master',
      'staff',
    ];

    if (BRANCH_MANDATORY_ROLES.includes(userFormData.role)) {
      if (!userFormData.assignedLocationId || userFormData.assignedLocationId === 'all') {
        setModalError(
          `Validation Error: Role "${userFormData.role.replace('_', ' ')}" requires a specific branch showroom/warehouse location. Universal "All Branches" is only permissible for Super Admin and Global Auditors.`
        );
        setModalSubTab('profile');
        return;
      }
    }

    setIsSavingUser(true);
    try {
      if (editingUser) {
        const { pin: formPin, ...restProfile } = userFormData;
        const result = await updateStaffUserAsync(editingUser.id, {
          ...restProfile,
          ...(formPin ? { pin: formPin } : {}),
          name: trimmedName,
          username: trimmedUsername,
        });
        if (!result.success) {
          setModalError(result.error || 'Could not save staff account changes. No changes were committed.');
          return;
        }
        triggerSuccess(`Updated staff profile for ${trimmedName}`);
      } else {
        const result = await addStaffUserAsync({
          ...userFormData,
          name: trimmedName,
          username: trimmedUsername,
        });
        if (!result.success) {
          setModalError(result.error || 'Could not create staff account. No changes were committed.');
          return;
        }
        triggerSuccess(`Created new ${userFormData.role} account for ${trimmedName}`);
      }
      setShowAddUserModal(false);
      setEditingUser(null);
      setModalError(null);
    } finally {
      setIsSavingUser(false);
    }
  };

  const togglePinReveal = (userId: string) => {
    setRevealedPins((prev) => ({
      ...prev,
      [userId]: !prev[userId],
    }));
  };

  const handleQuickSwitchOperator = async (userId: string) => {
    const success = await switchUser(userId);
    if (success) {
      const user = staffUsers.find((u) => u.id === userId);
      triggerSuccess(`Switched active operator to ${user?.name} (${user?.role})`);
    } else {
      triggerSuccess('Account requires PIN verification — use the top-bar operator switcher.');
    }
  };

  return (
    <div className="space-y-6">
      {/* HEADER BANNER */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 rounded-xl border border-indigo-900/60 shadow-xs text-white">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-400" />
              <h2 className="text-base font-bold tracking-tight">
                Role-Based Access Control (RBAC) & Staff Security
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px] font-mono uppercase">
                Super Admin Master Control
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Define functional boundary rules for <strong>Super Admin</strong> (all branches & full settings),{' '}
              <strong>Branch Admin</strong> (restricted to their showroom inventory & staff), and{' '}
              <strong>Staff</strong> (terminal POS billing and customer orders).
            </p>
          </div>

          <div className="flex items-center gap-2 bg-slate-800/80 p-2.5 rounded-lg border border-slate-700 text-xs">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Current Active Operator</div>
              <div className="font-bold text-white flex items-center gap-1.5 justify-end">
                <span>{currentUser.name}</span>
                <span
                  className={`text-[9px] px-1.5 py-0.2 rounded font-mono uppercase ${
                    currentUser.role === 'super_admin' || isDummyAdminActive
                      ? 'bg-purple-500/30 text-purple-300 border border-purple-400/40'
                      : currentUser.role === 'branch_admin'
                      ? 'bg-indigo-500/30 text-indigo-300 border border-indigo-400/40'
                      : 'bg-emerald-500/30 text-emerald-300 border border-emerald-400/40'
                  }`}
                >
                  {isDummyAdminActive ? 'super admin' : currentUser.role.replace('_', ' ')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3 ROLE ARCHITECTURE CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Super Admin */}
        <div className="bg-white p-4 rounded-xl border border-purple-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-7 h-7 rounded-lg bg-purple-100 flex items-center justify-center text-purple-700">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
              Level 1: Master
            </span>
          </div>
          <div>
            <h4 className="font-bold text-slate-900 text-sm">Super Admin</h4>
            <p className="text-xs text-slate-500">
              Complete multi-branch authority. Configures the permission matrix, creates staff accounts, views financial ledgers, and manages database backups.
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100 text-[11px] text-purple-700 font-medium">
            &bull; All Showrooms &bull; Master Settings &bull; Audit Logs
          </div>
        </div>

        {/* Branch Admin */}
        <div className="bg-white p-4 rounded-xl border border-indigo-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-7 h-7 rounded-lg bg-indigo-100 flex items-center justify-center text-indigo-700">
              <Building className="w-4 h-4" />
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
              Level 2: Location Manager
            </span>
          </div>
          <div>
            <h4 className="font-bold text-slate-900 text-sm">Branch Admin</h4>
            <p className="text-xs text-slate-500">
              Manages local stock at their assigned showroom, conducts stock transfers, verifies retail register totals, and supervises local cashiers.
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100 text-[11px] text-indigo-700 font-medium">
            &bull; Scoped to Assigned Branch &bull; Local POS &bull; Transfers
          </div>
        </div>

        {/* Staff / Cashier */}
        <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="w-7 h-7 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-700">
              <Store className="w-4 h-4" />
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
              Level 3: Checkout Terminal
            </span>
          </div>
          <div>
            <h4 className="font-bold text-slate-900 text-sm">Staff / Cashier</h4>
            <p className="text-xs text-slate-500">
              Front-counter billing terminal access. Scans barcodes, enters cut meters, issues thermal invoices, and looks up loyal customers.
            </p>
          </div>
          <div className="pt-2 border-t border-slate-100 text-[11px] text-emerald-700 font-medium">
            &bull; POS Terminal &bull; Barcode Lookup &bull; Thermal Bill Print
          </div>
        </div>
      </div>

      {/* SECTION 1: SUPER ADMIN ACCESS SELECTION MATRIX (SELECTABLE PERMISSIONS) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                  Role-Based Feature & Access Control (RBAC) Matrix
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Configure granular sub-features allowed for each role across every module (POS, Inventory, Transfers, Tailoring, Day Closing, etc.)
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetToDefaults}
                className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-semibold border border-slate-300 rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSave();
                  triggerSuccess('Role Access & Module Feature Matrix successfully saved!');
                }}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Permissions Matrix</span>
              </button>
            </div>
          </div>

          {/* Mode Switcher: Granular Module Sub-Features vs High-Level System Permissions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-xl border border-slate-300/80">
              <button
                type="button"
                onClick={() => setMatrixMode('module_features')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  matrixMode === 'module_features'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-indigo-900 hover:bg-slate-100'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Module Sub-Features Matrix (Every Module)</span>
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode('high_level')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  matrixMode === 'high_level'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-indigo-900 hover:bg-slate-100'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Global System Permissions</span>
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode('inventory_fields')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  matrixMode === 'inventory_fields'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-indigo-900 hover:bg-slate-100'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Product Form Fields Access (42)</span>
              </button>
            </div>

            <div className="relative min-w-[220px]">
              <input
                type="text"
                value={permSearch}
                onChange={(e) => setPermSearch(e.target.value)}
                placeholder="Search feature or capability..."
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Role Navigation Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-thin pt-1">
            <span className="text-[10px] uppercase font-bold text-slate-400 mr-1 shrink-0">Role Filter:</span>
            <button
              type="button"
              onClick={() => setMatrixViewRole('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 transition-all cursor-pointer ${
                matrixViewRole === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              All Roles Grid
            </button>
            {ALL_SYSTEM_ROLES.map((r) => (
              <button
                key={r.role}
                type="button"
                onClick={() => setMatrixViewRole(r.role)}
                className={`px-2 py-1 rounded-lg text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                  matrixViewRole === r.role
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* 1. MODULE SUB-FEATURES MATRIX (EVERY MODULE & EXACT SUB-TOOL TOGGLES) */}
        {matrixMode === 'module_features' ? (
          <div>
            {/* Module Filter Pills */}
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto scrollbar-thin">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1 shrink-0">
                Tab:
              </span>
              <button
                type="button"
                onClick={() => setSelectedModuleCategory('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 transition-all cursor-pointer ${
                  selectedModuleCategory === 'all'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                All Tabs ({MODULE_FEATURE_GROUPS.reduce((acc, g) => acc + g.features.length, 0)})
              </button>
              {MODULE_FEATURE_GROUPS.map((group) => {
                const isSelected = selectedModuleCategory === group.moduleId;
                const shortLabel =
                  group.moduleId === 'dashboard'
                    ? 'Dashboard Controls'
                    : group.moduleName.split('&')[0].split('(')[0].trim();
                return (
                  <button
                    key={group.moduleId}
                    type="button"
                    onClick={() => setSelectedModuleCategory(group.moduleId)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? group.moduleId === 'dashboard'
                          ? 'bg-indigo-700 text-white shadow-xs'
                          : 'bg-indigo-600 text-white shadow-xs'
                        : group.moduleId === 'dashboard'
                        ? 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-300'
                        : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    <span>{shortLabel}</span>
                    <span
                      className={`text-[10px] px-1 rounded-full ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {group.features.length}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Action Scope Filter Bar (View vs Action vs Admin) */}
            <div className="px-3 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1">
                  Capability Scope:
                </span>
                {(
                  [
                    { id: 'all', label: 'All Capabilities' },
                    { id: 'view', label: 'View / Read Only' },
                    { id: 'action', label: 'Do / Operational Actions' },
                    { id: 'admin', label: 'High-Risk / Admin Controls' },
                  ] as const
                ).map((scope) => (
                  <button
                    key={scope.id}
                    type="button"
                    onClick={() => setActionScopeFilter(scope.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      actionScopeFilter === scope.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {scope.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500">
                Includes Dashboard KPIs/Alerts &amp; all {SETTINGS_TAB_CATALOG.length} Settings Sub-Tabs
              </span>
            </div>

            {/* Sub-Feature Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100/90 text-slate-700 font-bold border-b border-slate-200">
                    <th className="p-3.5 min-w-[280px]">
                      Tab &amp; Granular Action / View Capability
                    </th>
                    {ALL_SYSTEM_ROLES.filter((r) => matrixViewRole === 'all' || r.role === matrixViewRole).map((r) => (
                      <th key={r.role} className="p-3 text-center min-w-[105px]">
                        <div className="flex flex-col items-center">
                          <span className="font-bold whitespace-nowrap">{r.label}</span>
                          <span className="text-[9px] font-normal text-slate-400 capitalize">
                            {r.role.replace('_', ' ')}
                          </span>
                          {selectedModuleCategory !== 'all' && (
                            <div className="flex items-center gap-1 mt-1">
                              <button
                                type="button"
                                onClick={() => handleSetAllModuleFeaturesForRole(r.role, selectedModuleCategory, true)}
                                className="text-[9px] text-indigo-600 hover:underline font-semibold"
                                title="Grant all features in this module"
                              >
                                All
                              </button>
                              <span className="text-slate-300">/</span>
                              <button
                                type="button"
                                onClick={() => handleSetAllModuleFeaturesForRole(r.role, selectedModuleCategory, false)}
                                className="text-[9px] text-rose-600 hover:underline font-semibold"
                                title="Revoke all features in this module"
                              >
                                None
                              </button>
                            </div>
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-800">
                  {(selectedModuleCategory === 'all'
                    ? MODULE_FEATURE_GROUPS.flatMap((g) => g.features)
                    : MODULE_FEATURE_GROUPS.find((g) => g.moduleId === selectedModuleCategory)?.features || []
                  )
                    .filter((f) => {
                      const kind = f.actionKind || 'action';
                      if (actionScopeFilter !== 'all' && kind !== actionScopeFilter) return false;
                      if (!permSearch.trim()) return true;
                      const q = permSearch.toLowerCase();
                      return (
                        f.label.toLowerCase().includes(q) ||
                        f.description.toLowerCase().includes(q) ||
                        f.category.toLowerCase().includes(q) ||
                        f.key.toLowerCase().includes(q)
                      );
                    })
                    .map((feat) => {
                      const modPrefix = feat.key.split(':')[0].toUpperCase();
                      const kind = feat.actionKind || 'action';
                      const kindBadgeClass =
                        kind === 'admin'
                          ? 'bg-rose-100 text-rose-800 border-rose-200'
                          : kind === 'view'
                          ? 'bg-sky-100 text-sky-800 border-sky-200'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-200';
                      return (
                        <tr key={feat.key} className="hover:bg-slate-50 transition-colors">
                          <td className="p-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                {modPrefix}
                              </span>
                              <span className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase ${kindBadgeClass}`}>
                                {kind}
                              </span>
                              <div className="font-bold text-slate-900 text-xs">{feat.label}</div>
                            </div>
                            <div className="text-[11px] text-slate-500 leading-snug mt-0.5 pl-0.5">
                              {feat.description}
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-medium">
                                {feat.category}
                              </span>
                              <span className="text-[9px] text-slate-400 font-mono">
                                {feat.key}
                              </span>
                            </div>
                          </td>

                          {ALL_SYSTEM_ROLES.filter((r) => matrixViewRole === 'all' || r.role === matrixViewRole).map((r) => {
                            const roleMap = formSettings.roleModuleFeatures?.[r.role] || DEFAULT_ROLE_MODULE_FEATURES[r.role] || {};
                            const isAllowed = roleMap[feat.key] !== undefined
                              ? Boolean(roleMap[feat.key])
                              : (DEFAULT_ROLE_MODULE_FEATURES[r.role]?.[feat.key] ?? false);

                            return (
                              <td key={r.role} className="p-2.5 text-center">
                                <label className="inline-flex items-center justify-center cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={isAllowed}
                                    disabled={r.role === 'super_admin' || !canEditRbacMatrix}
                                    onChange={() => handleToggleRoleModuleFeature(r.role, feat.key)}
                                    className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer disabled:opacity-50"
                                  />
                                </label>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        ) : matrixMode === 'inventory_fields' ? (() => {
          const allFieldDefs = getInventoryFieldDefinitions(locations);
          const roleFieldAccessMap = formSettings.roleInventoryFieldAccess || {};
          const filteredFieldDefs = allFieldDefs.filter((f) => {
            if (selectedFieldGroupFilter !== 'all' && f.group !== selectedFieldGroupFilter) return false;
            if (!permSearch.trim()) return true;
            const q = permSearch.toLowerCase();
            return (
              f.key.toLowerCase().includes(q) ||
              f.label.toLowerCase().includes(q) ||
              f.description.toLowerCase().includes(q)
            );
          });

          const toggleGroupAccessForRole = (role: UserRole, groupId: string) => {
            if (role === 'super_admin' || !canEditRbacMatrix) return;
            setFormSettings((prev) => {
              const curMap = prev.roleInventoryFieldAccess || {};
              const roleEntry = curMap[role] || {};
              const curGroups = roleEntry.allowedGroups || {};
              const currentlyAllowed = curGroups[groupId] !== false;
              return {
                ...prev,
                roleInventoryFieldAccess: {
                  ...curMap,
                  [role]: {
                    ...roleEntry,
                    allowedGroups: {
                      ...curGroups,
                      [groupId]: !currentlyAllowed,
                    },
                  },
                },
              };
            });
          };

          const toggleFieldAccessForRole = (role: UserRole, fieldKey: string, required?: boolean) => {
            if (role === 'super_admin' || !canEditRbacMatrix || required || fieldKey === 'Name') return;
            setFormSettings((prev) => {
              const curMap = prev.roleInventoryFieldAccess || {};
              const roleEntry = curMap[role] || {};
              const curDenied = roleEntry.deniedFields || {};
              const nextDenied = { ...curDenied };
              if (curDenied[fieldKey] === true) {
                delete nextDenied[fieldKey];
              } else {
                nextDenied[fieldKey] = true;
              }
              return {
                ...prev,
                roleInventoryFieldAccess: {
                  ...curMap,
                  [role]: {
                    ...roleEntry,
                    deniedFields: nextDenied,
                  },
                },
              };
            });
          };

          const visibleRoles = ALL_SYSTEM_ROLES.filter(
            (r) => matrixViewRole === 'all' || r.role === matrixViewRole
          );

          return (
            <div>
              {/* Group Tabs */}
              <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mr-1 shrink-0">
                  Group:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedFieldGroupFilter('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                    selectedFieldGroupFilter === 'all'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  All ({allFieldDefs.length})
                </button>
                {INVENTORY_FORM_GROUPS.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => setSelectedFieldGroupFilter(grp.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                      selectedFieldGroupFilter === grp.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                    }`}
                  >
                    {grp.shortLabel}
                  </button>
                ))}
              </div>

              {/* Group-Level Role Access Bar */}
              <div className="overflow-x-auto border-b border-slate-200">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100/90 text-slate-700 font-semibold border-b border-slate-200">
                      <th className="p-3 min-w-[260px]">
                        Section Group Access (Tab Permission) &amp; Field Access
                      </th>
                      {visibleRoles.map((r) => (
                        <th key={r.role} className="p-2.5 text-center min-w-[100px]">
                          <div className="font-semibold whitespace-nowrap">{r.label}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {INVENTORY_FORM_GROUPS.filter(
                      (g) => selectedFieldGroupFilter === 'all' || g.id === selectedFieldGroupFilter
                    ).map((grp) => (
                      <tr key={grp.id} className="bg-indigo-50/40">
                        <td className="p-2.5 px-3">
                          <div className="font-semibold text-indigo-950">{grp.label}</div>
                          <div className="text-[11px] text-slate-500">{grp.description}</div>
                        </td>
                        {visibleRoles.map((r) => {
                          const grpAllowed =
                            r.role === 'super_admin' ||
                            roleFieldAccessMap[r.role]?.allowedGroups?.[grp.id] !== false;
                          return (
                            <td key={r.role} className="p-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={grpAllowed}
                                disabled={r.role === 'super_admin' || !canEditRbacMatrix}
                                onChange={() => toggleGroupAccessForRole(r.role, grp.id)}
                                className="w-4 h-4 text-indigo-600 rounded border-slate-300 cursor-pointer disabled:opacity-50"
                                title={`Allow ${r.label} access to ${grp.shortLabel} group`}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}

                    {filteredFieldDefs.map((field) => {
                      const isReq = Boolean(field.required || field.key === 'Name');
                      return (
                        <tr key={field.key} className="hover:bg-slate-50 transition-colors">
                          <td className="p-2.5 px-3">
                            <div className="font-medium text-slate-900">
                              {field.label}{' '}
                              <span className="font-mono text-[10px] text-slate-500">({field.key})</span>
                            </div>
                            <div className="text-[11px] text-slate-500">{field.description}</div>
                          </td>
                          {visibleRoles.map((r) => {
                            const roleEntry = roleFieldAccessMap[r.role];
                            const grpBlocked =
                              r.role !== 'super_admin' && roleEntry?.allowedGroups?.[field.group] === false;
                            const fieldAllowed =
                              r.role === 'super_admin' ||
                              isReq ||
                              (!grpBlocked && roleEntry?.deniedFields?.[field.key] !== true);
                            return (
                              <td key={r.role} className="p-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={fieldAllowed}
                                  disabled={r.role === 'super_admin' || !canEditRbacMatrix || isReq || grpBlocked}
                                  onChange={() => toggleFieldAccessForRole(r.role, field.key, field.required)}
                                  className="w-4 h-4 text-indigo-600 rounded border-slate-300 cursor-pointer disabled:opacity-45"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })() : matrixViewRole === 'all' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100/80 text-slate-700 font-bold border-b border-slate-200">
                  <th className="p-3.5 min-w-[260px]">Module & Functional Permission</th>
                  {ALL_SYSTEM_ROLES.map((r) => (
                    <th key={r.role} className="p-3 text-center min-w-[100px]">
                      <div className="flex flex-col items-center">
                        <span className="font-bold whitespace-nowrap">{r.label}</span>
                        <span className="text-[9px] font-normal text-slate-400 capitalize">{r.role.replace('_', ' ')}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-800">
                {visiblePermissionDefinitions.filter(
                  (p) =>
                    !permSearch.trim() ||
                    p.label.toLowerCase().includes(permSearch.toLowerCase()) ||
                    p.category.toLowerCase().includes(permSearch.toLowerCase()) ||
                    p.description.toLowerCase().includes(permSearch.toLowerCase())
                ).map((perm) => (
                  <tr key={perm.key} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3">
                      <div className="font-bold text-slate-900">{perm.label}</div>
                      <div className="text-[11px] text-slate-500 leading-snug">{perm.description}</div>
                      <span className="inline-block mt-0.5 text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                        {perm.category}
                      </span>
                    </td>

                    {ALL_SYSTEM_ROLES.map((r) => {
                      const hasPerm = formSettings.rolePermissions?.[r.role]?.[perm.key] ?? DEFAULT_ROLE_PERMISSIONS[r.role]?.[perm.key] ?? false;
                      return (
                        <td key={r.role} className="p-2.5 text-center">
                          <label className="inline-flex items-center justify-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={hasPerm}
                              onChange={() => handleTogglePermission(r.role, perm.key)}
                              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                            />
                          </label>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* Focused Single Role View */
          <div className="p-4 sm:p-5 space-y-4">
            {(() => {
              const currentRoleObj = ALL_SYSTEM_ROLES.find((r) => r.role === matrixViewRole)!;
              const filteredPerms = visiblePermissionDefinitions.filter(
                (p) =>
                  !permSearch.trim() ||
                  p.label.toLowerCase().includes(permSearch.toLowerCase()) ||
                  p.category.toLowerCase().includes(permSearch.toLowerCase()) ||
                  p.description.toLowerCase().includes(permSearch.toLowerCase())
              );
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center gap-2.5">
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-lg border font-mono ${currentRoleObj.badge}`}>
                        {currentRoleObj.label}
                      </span>
                      <span className="text-xs text-slate-600">{currentRoleObj.desc}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSetAllForRole(matrixViewRole, true)}
                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold border border-emerald-200 rounded-lg text-xs"
                      >
                        Grant All
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetAllForRole(matrixViewRole, false)}
                        className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold border border-rose-200 rounded-lg text-xs"
                      >
                        Revoke All
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filteredPerms.map((perm) => {
                      const hasPerm =
                        formSettings.rolePermissions?.[matrixViewRole]?.[perm.key] ??
                        DEFAULT_ROLE_PERMISSIONS[matrixViewRole]?.[perm.key] ??
                        false;
                      return (
                        <div
                          key={perm.key}
                          onClick={() => handleTogglePermission(matrixViewRole, perm.key)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-start gap-3 select-none ${
                            hasPerm
                              ? 'bg-indigo-50/50 border-indigo-200 text-indigo-950 shadow-2xs'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={hasPerm}
                            onChange={() => {}}
                            className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 pointer-events-none"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-xs leading-tight">{perm.label}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{perm.description}</div>
                            <span className="inline-block mt-1 text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                              {perm.category}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {/* Additional Setting: Location switching policy */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={formSettings.allowStaffSwitchLocation}
              onChange={(e) =>
                setFormSettings({
                  ...formSettings,
                  allowStaffSwitchLocation: e.target.checked,
                })
              }
              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
            />
            <div>
              <span className="font-semibold text-slate-900 text-xs block">
                Allow Branch Admin & Staff to Switch Location View in Navbar
              </span>
              <span className="text-[11px] text-slate-500 block">
                If unchecked, Branch Admin and Staff are strictly locked to their assigned branch location.
              </span>
            </div>
          </label>

          <button
            type="button"
            onClick={() => {
              onSave();
              triggerSuccess('Permissions Matrix Saved.');
            }}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Settings</span>
          </button>
        </div>
      </div>

      {/* SECTION 2: STAFF USERS & LOGIN DIRECTORY */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                Staff User Accounts ({staffUsers.length})
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Manage login credentials, 4-digit security PINs, and assigned showroom branches for employees.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Filter by Role */}
            <select
              aria-label="Filter staff accounts by role"
              value={selectedRoleFilter}
              onChange={(e) => setSelectedRoleFilter(e.target.value as any)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
            >
              <option value="all">All Roles ({staffUsers.length})</option>
              {ALL_SYSTEM_ROLES.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.label}
                </option>
              ))}
            </select>

            {/* Filter by Active Status */}
            <select
              aria-label="Filter staff accounts by active status"
              value={selectedStatusFilter}
              onChange={(e) => setSelectedStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
            >
              <option value="all">All Statuses ({staffUsers.length})</option>
              <option value="active">Active ({staffUsers.filter((u) => u.active).length})</option>
              <option value="disabled">Disabled ({staffUsers.filter((u) => !u.active).length})</option>
            </select>

            <button
              type="button"
              onClick={handleOpenAddUser}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Staff Member</span>
            </button>
          </div>
        </div>

        {/* STAFF LIST TABLE */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <th className="p-3">User & Contact</th>
                <th className="p-3">Role</th>
                <th className="p-3">Assigned Branch Location</th>
                <th className="p-3">Security PIN</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {staffUsers
                .filter((u) => {
                  if (isManagerRestricted) {
                    if (u.assignedLocationId !== managerLocationId) return false;
                    if (u.role === 'super_admin' || u.isDummyAdmin) return false;
                  }
                  if (selectedRoleFilter !== 'all' && u.role !== selectedRoleFilter) return false;
                  if (selectedStatusFilter === 'active' && !u.active) return false;
                  if (selectedStatusFilter === 'disabled' && u.active) return false;
                  return true;
                })
                .map((user) => {
                  const assignedLoc = locations.find((l) => l.id === user.assignedLocationId);
                  const isCurrent = user.id === currentUserId;
                  const isPinRevealed = revealedPins[user.id];
                  const effectiveRowRole: UserRole = isDummyAdminActive && isCurrent ? 'super_admin' : user.role;

                  return (
                    <tr key={user.id} className={isCurrent ? 'bg-indigo-50/40 font-semibold' : 'hover:bg-slate-50'}>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs uppercase ${
                              effectiveRowRole === 'super_admin'
                                ? 'bg-purple-100 text-purple-800'
                                : effectiveRowRole === 'branch_admin'
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {user.name.charAt(0)}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 flex items-center gap-1.5">
                              <span>{user.name}</span>
                              {isCurrent && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-indigo-600 text-white font-mono">
                                  ACTIVE
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">@{user.username}</div>
                            {user.email && <div className="text-[10px] text-slate-400">{user.email}</div>}
                          </div>
                        </div>
                      </td>

                      <td className="p-3">
                        {(() => {
                          const roleInfo = ALL_SYSTEM_ROLES.find((r) => r.role === effectiveRowRole);
                          return (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded uppercase font-mono border ${
                                roleInfo?.badge || 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {roleInfo?.label || effectiveRowRole.replace('_', ' ')}
                            </span>
                          );
                        })()}
                        {user.isDummyAdmin && isTrueSuperAdmin && (
                          <div className="mt-1">
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              DUMMY ADMIN (AUDIT)
                            </span>
                          </div>
                        )}
                        {user.isStaged && isTrueSuperAdmin && (
                          <div className="mt-1">
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-mono font-bold bg-amber-50 text-amber-800 border border-amber-300">
                              STAGED • PENDING SUPER ADMIN APPROVAL
                            </span>
                          </div>
                        )}
                        {/* Granular user restrictions & overrides badges */}
                        <div className="flex flex-wrap gap-1 mt-1">
                          {Array.isArray(user.allowedModules) && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-mono bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium">
                              {user.allowedModules.length} Modules Allowed
                            </span>
                          )}
                          {user.customPermissions && Object.keys(user.customPermissions).length > 0 && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-mono bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                              {Object.keys(user.customPermissions).length} Custom Perms
                            </span>
                          )}
                          {user.customFeatureOverrides && Object.keys(user.customFeatureOverrides).length > 0 && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-mono bg-purple-50 text-purple-700 border border-purple-200 font-medium">
                              {Object.keys(user.customFeatureOverrides).length} Sub-Features
                            </span>
                          )}
                          {Array.isArray(user.allowedSettingsTabs) && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-mono bg-amber-50 text-amber-700 border border-amber-200 font-medium">
                              {user.allowedSettingsTabs.length} Settings Allowed
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3">
                        {effectiveRowRole === 'super_admin' || user.assignedLocationId === 'all' ? (
                          <span className="text-slate-600 italic">All Branches (Global Access)</span>
                        ) : assignedLoc ? (
                          <div className="font-medium text-slate-800">
                            <div>{assignedLoc.name}</div>
                            <span className="text-[10px] text-slate-500 font-mono">Code: {assignedLoc.code}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400">Not Assigned</span>
                        )}
                      </td>

                      <td className="p-3">
                        <div className="flex items-center gap-1.5 font-mono">
                          <span className="px-1.5 py-0.5 bg-slate-100 rounded text-slate-700 border border-slate-200 text-[10px]">
                            {isPinRevealed ? 'Hashed (SHA-256)' : '••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() => togglePinReveal(user.id)}
                            title={isPinRevealed ? 'Hide PIN status' : 'Show PIN protection status'}
                            className="text-slate-400 hover:text-slate-600"
                          >
                            {isPinRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const ok = toggleStaffUserStatus(user.id);
                              if (ok) {
                                triggerSuccess(`User account "${user.name}" is now ${user.active ? 'disabled' : 'enabled'}.`);
                              }
                            }}
                            title={user.active ? 'Click to disable / deactivate this user' : 'Click to enable / activate this user'}
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:ring-offset-1 ${
                              user.active ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-300 hover:bg-slate-400'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                                user.active ? 'translate-x-4' : 'translate-x-0'
                              }`}
                            />
                          </button>
                          {user.active ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 text-xs font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Active</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-500 text-xs font-semibold">
                              <XCircle className="w-3.5 h-3.5 text-slate-400" />
                              <span>Disabled</span>
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => handleOpenPasswordManager(user)}
                              title="Super Admin: Manage Password & Security PIN"
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                              <span>Password</span>
                            </button>
                          )}
                          {!isCurrent && (isSuperAdmin || isDummyAdminActive || isManagerRestricted) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!user.active) {
                                  triggerSuccess(`Cannot switch to deactivated account "${user.name}". Please activate this user account first.`);
                                  return;
                                }
                                handleQuickSwitchOperator(user.id);
                              }}
                              disabled={!user.active}
                              title={user.active ? "Test role: switch active operator to this user" : "Account disabled: cannot switch operator"}
                              className={`px-2 py-1 rounded text-[11px] font-semibold border transition-colors ${
                                user.active
                                  ? 'bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 border-slate-200 cursor-pointer'
                                  : 'bg-slate-100 text-slate-400 border-slate-200 opacity-50 cursor-not-allowed'
                              }`}
                            >
                              {user.active ? 'Switch Operator' : 'Disabled'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEditUser(user)}
                            title="Edit User"
                            className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-slate-100"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {staffUsers.length > 1 && (
                            confirmDeleteUserId === user.id ? (
                              <div className="inline-flex items-center gap-1 animate-in fade-in">
                                <span className="text-[10px] text-rose-600 font-bold">Delete?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteStaffUser(user.id);
                                    setConfirmDeleteUserId(null);
                                    triggerSuccess(`Deleted user account: ${user.name}`);
                                  }}
                                  className="p-1 rounded bg-rose-600 hover:bg-rose-700 text-white"
                                  title="Confirm Delete"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserId(null)}
                                  className="p-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-700"
                                  title="Cancel"
                                >
                                  <XCircle className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(user.id)}
                                title="Delete User"
                                className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-slate-100"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / EDIT STAFF MODAL */}
      {showAddUserModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl max-w-xl w-full p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-indigo-600" />
                <h4 className="font-bold text-slate-900 text-sm">
                  {editingUser ? 'Edit Staff Account' : 'Add New Staff Account'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setShowAddUserModal(false)}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {/* Modal Sub-Tabs */}
            <div className="flex items-center gap-1 border-b border-slate-200 pb-2 text-xs shrink-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => setModalSubTab('profile')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  modalSubTab === 'profile'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                1. Profile & Branch
              </button>
              <button
                type="button"
                onClick={() => setModalSubTab('modules')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  modalSubTab === 'modules'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                2. Feature Modules ({userFormData.allowedModules ? userFormData.allowedModules.length : 'All Default'})
              </button>
              <button
                type="button"
                onClick={() => setModalSubTab('permissions')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  modalSubTab === 'permissions'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                3. Custom Permissions ({userFormData.customPermissions && Object.keys(userFormData.customPermissions).length > 0 ? `${Object.keys(userFormData.customPermissions).length} Overrides` : 'Role Default'})
              </button>
              <button
                type="button"
                onClick={() => setModalSubTab('settings')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  modalSubTab === 'settings'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                4. Settings Access ({userFormData.allowedSettingsTabs ? userFormData.allowedSettingsTabs.length : 'Role Default'})
              </button>
            </div>

            {modalError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 shrink-0 animate-fadeIn">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{modalError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setModalError(null)}
                  className="text-rose-500 hover:text-rose-700 font-bold"
                >
                  ✕
                </button>
              </div>
            )}

            <form onSubmit={handleSaveUserForm} className="space-y-3.5 text-xs overflow-y-auto flex-1 pr-1">
              {modalSubTab === 'profile' && (
                <div className="space-y-3">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={userFormData.name}
                      onChange={(e) => setUserFormData({ ...userFormData, name: e.target.value })}
                      placeholder="e.g. Meera Iyer"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Username / ID *</label>
                      <input
                        type="text"
                        required
                        value={userFormData.username}
                        onChange={(e) => setUserFormData({ ...userFormData, username: e.target.value.toLowerCase().replace(/\s+/g, '_') })}
                        placeholder="meera_cashier"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Security PIN (4-6 digits) {editingUser ? '(Optional override)' : '*'}
                      </label>
                      <input
                        type="password"
                        required={!editingUser}
                        maxLength={6}
                        value={userFormData.pin}
                        onChange={(e) => setUserFormData({ ...userFormData, pin: e.target.value.replace(/[^0-9]/g, '') })}
                        placeholder={editingUser ? 'Leave blank to keep existing PIN' : '4-digit PIN'}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tracking-widest text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Assigned Role *</label>
                      <select
                        value={userFormData.role}
                        onChange={(e) => setUserFormData({ ...userFormData, role: e.target.value as UserRole })}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      >
                        {ALL_SYSTEM_ROLES
                          .filter((r) => !isManagerRestricted || (r.role !== 'super_admin' && r.role !== 'branch_admin'))
                          .map((r) => (
                            <option key={r.role} value={r.role}>
                              {r.label}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">
                        Showroom / Branch * {['cashier', 'store_manager', 'branch_admin', 'cutting_master', 'tailor_master', 'staff'].includes(userFormData.role) && '(Mandatory)'}
                      </label>
                      {isManagerRestricted ? (
                        <div className="px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-slate-700 font-medium">
                          {locations.find((l) => l.id === managerLocationId)?.name || 'Assigned Branch'} (Branch Locked)
                        </div>
                      ) : (
                        <select
                          value={userFormData.assignedLocationId}
                          onChange={(e) => setUserFormData({ ...userFormData, assignedLocationId: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        >
                          {!['cashier', 'store_manager', 'branch_admin', 'cutting_master', 'tailor_master', 'staff'].includes(userFormData.role) && (
                            <option value="all">All Branches (Global Super Admin / HQ)</option>
                          )}
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.name} ({loc.code})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Phone Number *</label>
                      <input
                        type="text"
                        required
                        value={userFormData.phone}
                        onChange={(e) => setUserFormData({ ...userFormData, phone: e.target.value })}
                        placeholder="+1 (555) ..."
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-700 block mb-1">Shift Timing</label>
                      <input
                        type="text"
                        value={userFormData.shiftTiming || ''}
                        onChange={(e) => setUserFormData({ ...userFormData, shiftTiming: e.target.value })}
                        placeholder="Morning (09:00 - 18:00)"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Email (Optional)</label>
                    <input
                      type="email"
                      value={userFormData.email}
                      onChange={(e) => setUserFormData({ ...userFormData, email: e.target.value })}
                      placeholder="staff@mill.com"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="pt-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={userFormData.active}
                        onChange={(e) => setUserFormData({ ...userFormData, active: e.target.checked })}
                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <span className="font-semibold text-slate-800">Account is Active (Can log into POS & Dashboard)</span>
                    </label>
                  </div>

                  {/* Dummy Admin Setting Option - strictly only for real Super Admin */}
                  {isTrueSuperAdmin && (
                    <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-lg">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(userFormData.isDummyAdmin)}
                          onChange={(e) => setUserFormData({ ...userFormData, isDummyAdmin: e.target.checked })}
                          className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 mt-0.5"
                        />
                        <div>
                          <span className="font-bold text-amber-950 block text-xs">
                            Dummy Admin (Audit Masked Account)
                          </span>
                          <span className="text-[10px] text-amber-800 leading-snug block mt-0.5">
                            Masks sales volume to configured ratio while preserving real database records.
                          </span>
                        </div>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* Sub-Tab 2: Feature Modules Toggles */}
              {modalSubTab === 'modules' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-xs font-semibold text-slate-700">
                      Enable / Disable specific modules for this user:
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setUserFormData({
                            ...userFormData,
                            allowedModules: AVAILABLE_USER_MODULES.map((m) => m.tab),
                          })
                        }
                        className="text-[11px] text-indigo-600 font-bold hover:underline"
                      >
                        Grant All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setUserFormData({ ...userFormData, allowedModules: [] })}
                        className="text-[11px] text-rose-600 font-bold hover:underline"
                      >
                        Clear All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setUserFormData({ ...userFormData, allowedModules: undefined })}
                        className="text-[11px] text-slate-600 font-bold hover:underline"
                      >
                        Role Default
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-80 overflow-y-auto p-1">
                    {AVAILABLE_USER_MODULES.map((mod) => {
                      const isAllowed = userFormData.allowedModules
                        ? userFormData.allowedModules.includes(mod.tab)
                        : true;
                      const isExpanded = expandedUserModule === mod.tab;
                      const moduleFeatures = getModuleFeatures(mod.tab);

                      return (
                        <div
                          key={mod.tab}
                          className={`rounded-xl border transition-all overflow-hidden ${
                            isAllowed
                              ? 'bg-white border-indigo-200 shadow-2xs'
                              : 'bg-slate-50 border-slate-200 opacity-60'
                          }`}
                        >
                          <div className="p-3 flex items-center justify-between gap-3 bg-slate-50/70">
                            <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                              <input
                                type="checkbox"
                                checked={isAllowed}
                                onChange={(e) => {
                                  const currentList = userFormData.allowedModules || AVAILABLE_USER_MODULES.map((m) => m.tab);
                                  const updated = e.target.checked
                                    ? [...currentList, mod.tab]
                                    : currentList.filter((t) => t !== mod.tab);
                                  setUserFormData({ ...userFormData, allowedModules: updated });
                                }}
                                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                              />
                              <div>
                                <div className="font-bold text-xs text-slate-900">{mod.label}</div>
                                <div className="text-[10px] text-slate-500">{mod.desc}</div>
                              </div>
                            </label>

                            {moduleFeatures.length > 0 && isAllowed && (
                              <button
                                type="button"
                                onClick={() => setExpandedUserModule(isExpanded ? null : mod.tab)}
                                className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[10px] flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                              >
                                <span>{isExpanded ? 'Hide' : 'Configure Sub-Features'} ({moduleFeatures.length})</span>
                                {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                              </button>
                            )}
                          </div>

                          {/* Expandable sub-features for this module */}
                          {isExpanded && isAllowed && moduleFeatures.length > 0 && (
                            <div className="p-3 border-t border-slate-200 bg-white space-y-2">
                              <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                  Allowed in {mod.label} for this user:
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const updated = { ...(userFormData.customFeatureOverrides || {}) };
                                      moduleFeatures.forEach((f) => { updated[f.key] = true; });
                                      setUserFormData({ ...userFormData, customFeatureOverrides: updated });
                                    }}
                                    className="text-[10px] text-indigo-600 font-bold hover:underline"
                                  >
                                    Enable All
                                  </button>
                                  <span className="text-slate-300">|</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const updated = { ...(userFormData.customFeatureOverrides || {}) };
                                      moduleFeatures.forEach((f) => { updated[f.key] = false; });
                                      setUserFormData({ ...userFormData, customFeatureOverrides: updated });
                                    }}
                                    className="text-[10px] text-rose-600 font-bold hover:underline"
                                  >
                                    Disable All
                                  </button>
                                  <span className="text-slate-300">|</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const updated = { ...(userFormData.customFeatureOverrides || {}) };
                                      moduleFeatures.forEach((f) => { delete updated[f.key]; });
                                      setUserFormData({ ...userFormData, customFeatureOverrides: Object.keys(updated).length > 0 ? updated : undefined });
                                    }}
                                    className="text-[10px] text-slate-500 font-bold hover:underline"
                                  >
                                    Role Default
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                {moduleFeatures.map((feat) => {
                                  const roleDefault = formSettings.roleModuleFeatures?.[userFormData.role]?.[feat.key] ?? DEFAULT_ROLE_MODULE_FEATURES[userFormData.role]?.[feat.key] ?? false;
                                  const isCustom = userFormData.customFeatureOverrides?.[feat.key] !== undefined;
                                  const isFeatureEnabled = isCustom ? Boolean(userFormData.customFeatureOverrides![feat.key]) : roleDefault;

                                  return (
                                    <label
                                      key={feat.key}
                                      className={`p-2 rounded-lg border flex items-start gap-2 cursor-pointer transition-colors ${
                                        isFeatureEnabled
                                          ? 'bg-emerald-50/50 border-emerald-200 text-slate-900'
                                          : 'bg-slate-50 border-slate-200 text-slate-500'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isFeatureEnabled}
                                        onChange={(e) => {
                                          const updated = {
                                            ...(userFormData.customFeatureOverrides || {}),
                                            [feat.key]: e.target.checked,
                                          };
                                          setUserFormData({ ...userFormData, customFeatureOverrides: updated });
                                        }}
                                        className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 mt-0.5"
                                      />
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="font-bold text-[11px] truncate">{feat.label}</span>
                                          {isCustom ? (
                                            <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-100 text-indigo-800 font-mono">
                                              Custom
                                            </span>
                                          ) : (
                                            <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 text-slate-500 font-mono">
                                              Role Default
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-[10px] text-slate-500 leading-tight mt-0.5 line-clamp-1">
                                          {feat.description}
                                        </p>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Sub-Tab 3: Custom High-Level Permission Overrides */}
              {modalSubTab === 'permissions' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <div>
                      <span className="text-xs font-semibold text-slate-800 block">
                        Custom User Permissions ({visiblePermissionDefinitions.length} System Rules)
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        Check/uncheck permissions to override role defaults for this specific employee.
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const allGranted: any = {};
                          visiblePermissionDefinitions.forEach((p) => {
                            allGranted[p.key] = true;
                          });
                          setUserFormData({ ...userFormData, customPermissions: allGranted });
                        }}
                        className="text-[11px] text-emerald-600 font-bold hover:underline cursor-pointer"
                      >
                        Grant All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => {
                          const allRevoked: any = {};
                          visiblePermissionDefinitions.forEach((p) => {
                            allRevoked[p.key] = false;
                          });
                          setUserFormData({ ...userFormData, customPermissions: allRevoked });
                        }}
                        className="text-[11px] text-rose-600 font-bold hover:underline cursor-pointer"
                      >
                        Revoke All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setUserFormData({ ...userFormData, customPermissions: undefined })}
                        className="text-[11px] text-slate-600 font-bold hover:underline cursor-pointer"
                      >
                        Reset to Role Default
                      </button>
                    </div>
                  </div>

                  {/* Search filter for permissions */}
                  <div>
                    <input
                      type="text"
                      value={userPermSearch}
                      onChange={(e) => setUserPermSearch(e.target.value)}
                      placeholder="Filter permissions by keyword (e.g. discount, cost, delete, pricing, returns)..."
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-80 overflow-y-auto p-1">
                    {visiblePermissionDefinitions.filter(
                      (p) =>
                        !userPermSearch.trim() ||
                        p.label.toLowerCase().includes(userPermSearch.toLowerCase()) ||
                        p.category.toLowerCase().includes(userPermSearch.toLowerCase()) ||
                        p.description.toLowerCase().includes(userPermSearch.toLowerCase()) ||
                        p.key.toLowerCase().includes(userPermSearch.toLowerCase())
                    ).map((perm) => {
                      const roleDefault = formSettings.rolePermissions?.[userFormData.role]?.[perm.key] ?? DEFAULT_ROLE_PERMISSIONS[userFormData.role]?.[perm.key] ?? false;
                      const hasOverride = userFormData.customPermissions?.[perm.key] !== undefined;
                      const isGranted = hasOverride ? Boolean(userFormData.customPermissions![perm.key]) : roleDefault;

                      return (
                        <div
                          key={perm.key}
                          className={`p-2.5 rounded-lg border transition-colors flex items-start gap-2.5 ${
                            isGranted
                              ? 'bg-emerald-50/40 border-emerald-200 text-slate-900'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isGranted}
                            onChange={(e) => {
                              const updated = {
                                ...(userFormData.customPermissions || {}),
                                [perm.key]: e.target.checked,
                              };
                              setUserFormData({ ...userFormData, customPermissions: updated });
                            }}
                            className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 mt-0.5 cursor-pointer"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-xs truncate">{perm.label}</span>
                              {hasOverride ? (
                                <span className={`text-[9px] px-1 py-0.2 rounded font-mono font-bold ${
                                  userFormData.customPermissions![perm.key]
                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                    : 'bg-rose-100 text-rose-800 border border-rose-300'
                                }`}>
                                  {userFormData.customPermissions![perm.key] ? 'OVERRIDE: ALLOW' : 'OVERRIDE: DENY'}
                                </span>
                              ) : (
                                <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 text-slate-500 font-mono">
                                  Role: {roleDefault ? 'Granted' : 'Revoked'}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500 leading-snug mt-0.5 line-clamp-2">
                              {perm.description}
                            </p>
                            <div className="flex items-center justify-between gap-2 mt-1">
                              <span className="text-[9px] text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded font-medium">
                                {perm.category}
                              </span>
                              {hasOverride && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = { ...(userFormData.customPermissions || {}) };
                                    delete updated[perm.key];
                                    setUserFormData({
                                      ...userFormData,
                                      customPermissions: Object.keys(updated).length > 0 ? updated : undefined,
                                    });
                                  }}
                                  className="text-[9px] text-slate-400 hover:text-slate-600 underline cursor-pointer"
                                >
                                  Revert to Role Default
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Sub-Tab 4: Settings Tabs Access Toggles */}
              {modalSubTab === 'settings' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="text-xs font-semibold text-slate-700">
                      Settings tabs this user can open:
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setUserFormData({
                            ...userFormData,
                            allowedSettingsTabs: AVAILABLE_SETTINGS_TABS.map((s) => s.key),
                          })
                        }
                        className="text-[11px] text-indigo-600 font-bold hover:underline"
                      >
                        Grant All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setUserFormData({ ...userFormData, allowedSettingsTabs: [] })}
                        className="text-[11px] text-rose-600 font-bold hover:underline"
                      >
                        Clear All
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto p-1">
                    {AVAILABLE_SETTINGS_TABS.map((st) => {
                      const isAllowed = userFormData.allowedSettingsTabs
                        ? userFormData.allowedSettingsTabs.includes(st.key)
                        : false;

                      return (
                        <label
                          key={st.key}
                          className={`p-2.5 rounded-lg border flex items-start gap-2.5 cursor-pointer transition-colors ${
                            isAllowed
                              ? 'bg-purple-50/50 border-purple-200 text-slate-900'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isAllowed}
                            onChange={(e) => {
                              const currentList = userFormData.allowedSettingsTabs || [];
                              const updated = e.target.checked
                                ? [...currentList, st.key]
                                : currentList.filter((k) => k !== st.key);
                              setUserFormData({ ...userFormData, allowedSettingsTabs: updated });
                            }}
                            className="w-4 h-4 text-purple-600 rounded border-slate-300 focus:ring-purple-500 mt-0.5"
                          />
                          <div>
                            <div className="font-bold text-xs">{st.label}</div>
                            <div className="text-[10px] text-slate-500">{st.desc}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddUserModal(false)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingUser}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isSavingUser
                      ? 'Saving...'
                      : editingUser
                      ? 'Update Account'
                      : 'Save New Staff'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUPER ADMIN PASSWORD & PIN MANAGER MODAL */}
      {passwordModalUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-2xl border border-slate-200 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-100 text-amber-800 rounded-lg">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Super Admin: Manage Password & PIN</h3>
                  <p className="text-xs text-slate-500">
                    Target User: <strong className="text-slate-800">{passwordModalUser.name}</strong> (@{passwordModalUser.username})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalUser(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePasswordModal} className="space-y-4 text-xs">
              <div className="bg-amber-50/70 border border-amber-200 p-3 rounded-lg text-amber-900 text-[11px] leading-relaxed">
                As a Super Admin, you can directly override the login password and 4-digit POS lockscreen PIN for this account without knowing their existing credentials.
              </div>
              {passwordModalError && (
                <div className="bg-rose-50 border border-rose-200 p-3 rounded-lg text-rose-800 text-[11px] font-medium leading-relaxed">
                  {passwordModalError}
                </div>
              )}

              {/* Password Field */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">Account Password</label>
                  <button
                    type="button"
                    onClick={handleGeneratePassword}
                    className="text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1 text-[11px]"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Generate Strong</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPasswordText ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-amber-500 focus:outline-none pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasswordText(!showPasswordText)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    {showPasswordText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* 4-digit PIN Field */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">4-Digit Security PIN</label>
                  <button
                    type="button"
                    onClick={handleGeneratePin}
                    className="text-indigo-600 hover:text-indigo-800 font-semibold text-[11px]"
                  >
                    Random 4-Digit
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={4}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 1122"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono font-bold tracking-widest text-sm focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
                <span className="text-[10px] text-slate-400 block mt-1">
                  Used for fast cashier terminal unlocking and transaction authorisations.
                </span>
              </div>

              {/* Actions */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasswordModalUser(null)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Update Credentials</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
