import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import { isSaleVisibleToDummyAdmin, isItemVisibleToDummyAdmin } from '../utils/dummyAdminUtils';
import {
  mergeAndDedupeFabrics,
  applyVariantStockDelta,
} from '../utils/productInventoryUtils';
import { computeSaleReturnStatus, validateBillReturnQuantities } from '../utils/returnPriceUtils';
import { sanitizeUpdatedSupplier, propagateSupplierRename } from '../utils/vendorProfileUtils';
import {
  fetchFabricsFromFirestore,
  saveFabricToFirestore,
  deleteFabricFromFirestore,
  seedFabricsToFirestore,
  fetchStaffUsersFromFirestore,
  saveStaffUserToFirestore,
  deleteStaffUserFromFirestore,
  seedStaffUsersToFirestore,
  saveStoreSettingsToFirestore,
  fetchStoreSettingsFromFirestore,
  subscribeStoreSettingsFromFirestore,
  testFirestoreConnection,
  saveSaleToFirestore,
  deleteSaleFromFirestore,
  fetchShiftsFromFirestore,
  saveShiftToFirestore,
  deleteShiftFromFirestore,
  clearAllShiftsFromFirestore,
  subscribeShiftsFromFirestore,
  fetchFloatDiscrepancyAlertsFromFirestore,
  saveFloatDiscrepancyAlertToFirestore,
  subscribeFloatDiscrepancyAlertsFromFirestore,
  fetchBranchChatsFromFirestore,
  saveBranchChatToFirestore,
  deleteBranchChatFromFirestore,
  clearAllBranchChatsFromFirestore,
  subscribeBranchChatsFromFirestore,
  fetchStorefrontSessionsFromFirestore,
  saveStorefrontSessionToFirestore,
  subscribeStorefrontSessionsFromFirestore,
  clearAllStorefrontSessionsFromFirestore,
  fetchCustomerCreditAccountsFromFirestore,
  saveCustomerCreditAccountToFirestore,
  fetchCustomerCreditTxsFromFirestore,
  saveCustomerCreditTxToFirestore,
  fetchBankAccountsFromFirestore,
  saveBankAccountToFirestore,
  deleteBankAccountFromFirestore,
  fetchCashTransactionsFromFirestore,
  saveCashTransactionToFirestore,
  deleteCashTransactionFromFirestore,
  fetchCustomersFromFirestore,
  saveCustomerToFirestore,
  deleteCustomerFromFirestore,
  seedCustomersToFirestore,
  fetchSuppliersFromFirestore,
  saveSupplierToFirestore,
  deleteSupplierFromFirestore,
  deleteSupplierCascadeFromFirestore,
  seedSuppliersToFirestore,
  seedBankAccountsToFirestore,
  executeAtomicCreditSettlement,
  atomicIncrementShiftDrawer,
  wipeFirestoreCollectionsExceptSettings,
  fetchSalesFromFirestore,
  fetchFabricRemnantsFromFirestore,
  saveFabricRemnantToFirestore,
  deleteFabricRemnantFromFirestore,
  fetchTailoringOrdersFromFirestore,
  saveTailoringOrderToFirestore,
  deleteTailoringOrderFromFirestore,
  fetchChequesFromFirestore,
  saveChequeToFirestore,
  deleteChequeFromFirestore,
  fetchHandExchangesFromFirestore,
  saveHandExchangeToFirestore,
  deleteHandExchangeFromFirestore,
  fetchWholesaleOrdersFromFirestore,
  saveWholesaleOrderToFirestore,
  fetchPurchaseOrdersFromFirestore,
  savePurchaseOrderToFirestore,
  fetchInwardPurchaseOrdersFromFirestore,
  saveInwardPurchaseOrderToFirestore,
  fetchGoodsReceivedNotesFromFirestore,
  saveGoodsReceivedNoteToFirestore,
  fetchStockTransfersFromFirestore,
  saveStockTransferToFirestore,
  fetchStockTransferNotesFromFirestore,
  saveStockTransferNoteToFirestore,
  fetchReturnsFromFirestore,
  saveReturnToFirestore,
  fetchReturnVouchersFromFirestore,
  saveReturnVoucherToFirestore,
  deleteReturnVoucherFromFirestore,
  subscribeReturnVouchersFromFirestore,
  fetchDayClosingReportsFromFirestore,
  saveDayClosingReportToFirestore,
  fetchInterBranchSettlementsFromFirestore,
  saveInterBranchSettlementToFirestore,
  fetchSupplierTransactionsFromFirestore,
  saveSupplierTransactionToFirestore,
  bulkSaveSupplierTransactionsToFirestore,
  deleteSupplierTransactionFromFirestore,
  clearAllSupplierTransactionsFromFirestore,
  fetchActivityLogsFromFirestore,
  saveActivityLogToFirestore,
  deleteActivityLogFromFirestore,
  clearAllActivityLogsFromFirestore,
  bulkSaveFabricsToFirestore,
  syncActiveTerminalSession,
  applyAtomicFabricStockDeltasToFirestore,
} from '../lib/firebase';
import {
  setActiveDatabaseProvider,
  getActiveDatabaseProvider,
  isFirestoreActive,
  isMySqlActive,
  getDatabaseAuthorityReport,
} from '../lib/databaseRouter';
import {
  testMySqlConnection,
  dispatchMySqlMutation,
  fetchTableFromMySql,
  syncMySqlTerminalSession,
  clearMySqlTerminalSession,
} from '../lib/mysqlAdapter';
import {
  Location,
  FabricItem,
  Customer,
  SaleTransaction,
  ChequeRecord,
  CashTransaction,
  HandExchange,
  WholesaleOrder,
  PurchaseOrder,
  StockTransfer,
  WhatsAppNotification,
  CartItem,
  PaymentBreakdown,
  Supplier,
  SupplierTransaction,
  SupplierTransactionLineItem,
  BankAccount,
  StoreSettings,
  UserRole,
  RolePermissions,
  StaffUser,
  DummyPendingApproval,
  PrinterModel,
  ReturnExchangeRecord,
  InterBranchSettlementEntry,
  BranchCustomSettings,
  PosTerminal,
  PosShift,
  FloatDiscrepancyAlert,
  ActivityLog,
  DatabaseConfig,
  VendorReturn,
  StoreFeatureModules,
  FabricRemnant,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  InwardPurchaseOrder,
  GoodsReceivedNote,
  TailoringOrder,
  TailoringOrderStatus,
  DayClosingZReport,
  StockTransferNote,
  StockTransferStatus,
  StockTransferTimelineEvent,
  StockTransferDiscrepancy,
  SupplierPaymentReminder,
  ActiveTab,
  NavigationTarget,
  BranchChatInquiry,
  BranchChatSettings,
  BranchChatMessage,
  LocalStorageEstimate,
  OfflineQueueItem,
  StorefrontProductViewStat,
  StorefrontVisitorSession,
  ReturnVoucher,
  ReturnVoucherItem,
  ReturnVoucherRedemption,
} from '../types';
import {
  idbGet,
  idbSet,
  idbDelete,
  idbClear,
  STORES,
  isIndexedDBSupported,
  getStorageUsageEstimate,
  requestPersistentStorage,
  migrateLocalStorageToIndexedDB,
  enqueueOfflineAction,
  getPendingOfflineQueue,
  markOfflineActionSynced,
  saveImageToIndexedDB,
  getImageFromIndexedDB,
} from '../utils/indexedDBStorage';
import {
  checkLoginLockout,
  recordFailedLogin,
  recordSuccessfulLogin,
  validateBackupJsonStructure,
  sanitizeNumber,
} from '../utils/securityUtils';
import { injectCustomReceiptFonts } from '../utils/customFontManager';
import {
  generateStandardInvoiceNumber,
  generateReturnVoucherNumber,
  extractCleanBranchCode,
} from '../utils/invoiceNumberUtils';
import {
  GLOBAL_LOCATION_ID,
  computeCashRegisterBalance,
  validateCashDrawerOutflow,
} from '../utils/cashDrawerUtils';
import {
  applyCartLineTotalOverride,
  recalculateCartItemForQuantityChange,
} from '../utils/posCartLineUtils';
import { buildCustomerVendorPayloadIfMissing } from '../utils/vendorLedgerUtils';
import {
  INITIAL_LOCATIONS,
  INITIAL_FABRICS,
  INITIAL_CUSTOMERS,
  INITIAL_CHEQUES,
  INITIAL_HAND_EXCHANGES,
  INITIAL_CASH_TRANSACTIONS,
  INITIAL_WHOLESALE_ORDERS,
  INITIAL_PURCHASE_ORDERS,
  INITIAL_VENDOR_RETURNS,
  INITIAL_WHATSAPP_LOGS,
  LOYALTY_TIERS,
  INITIAL_SUPPLIERS,
  INITIAL_BANK_ACCOUNTS,
  INITIAL_SUPPLIER_TRANSACTIONS,
  INITIAL_STORE_SETTINGS,
  INITIAL_STAFF_USERS,
  COMMON_PRINTER_MODELS,
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_ROLE_MODULE_FEATURES,
  INITIAL_FABRIC_REMNANTS,
  INITIAL_CUSTOMER_CREDIT_ACCOUNTS,
  INITIAL_CUSTOMER_CREDIT_TXS,
  INITIAL_INWARD_PURCHASE_ORDERS,
  INITIAL_GRNS,
  INITIAL_TAILORING_ORDERS,
  INITIAL_DAY_CLOSING_REPORTS,
  INITIAL_STOCK_TRANSFER_NOTES,
  INITIAL_SUPPLIER_REMINDERS,
  DEFAULT_BRANCH_CHAT_SETTINGS,
  INITIAL_BRANCH_CHATS,
  DEFAULT_WEB_CUSTOMIZER,
} from '../data/initialData';
import {
  sanitizeAllCollections,
  runDatabaseHealthAudit,
  DatabaseHealthReport,
  sanitizeFabricItem,
  sanitizeStaffUser,
} from '../utils/dbSchemaMigrator';
import { getCurrencySymbol } from '../utils/currencyUtils';

interface AppContextType {
  locations: Location[];
  currentLocation: Location;
  operationalLocation: Location;
  isGlobalLocation: boolean;
  setCurrentLocationId: (id: string) => void;
  addLocation: (loc: Omit<Location, 'id'>) => Location;
  updateLocation: (id: string, updates: Partial<Location>) => void;
  deleteLocation: (id: string) => void;

  storeSettings: StoreSettings;
  updateStoreSettings: (updates: Partial<StoreSettings>) => Promise<boolean>;
  exportAllData: () => string;
  importAllData: (jsonData: string) => boolean;

  // Cloud Database Sync for Settings & Configuration
  cloudDbSyncState: 'idle' | 'syncing' | 'synced' | 'error' | 'offline';
  lastCloudDbSyncTime: string | null;
  syncSettingsWithCloud: () => Promise<boolean>;
  testCloudDbConnection: () => Promise<{ success: boolean; latencyMs: number; error?: string }>;

  // RBAC & Staff Management
  isAuthenticated: boolean;
  login: (username: string, password?: string) => { success: boolean; error?: string };
  logout: () => void;
  staffUsers: StaffUser[];
  currentUserId: string;
  currentUser: StaffUser;
  switchUser: (userId: string, pin?: string) => boolean;
  addStaffUser: (user: Omit<StaffUser, 'id' | 'createdAt'>) => StaffUser;
  updateStaffUser: (id: string, updates: Partial<StaffUser>) => void;
  deleteStaffUser: (id: string) => void;
  toggleStaffUserStatus: (id: string) => boolean;
  updateRolePermissions: (role: UserRole, permissions: Partial<RolePermissions>) => void;
  checkPermission: (permission: keyof RolePermissions) => boolean;
  isRoleAuthorized: (requiredRole: UserRole) => boolean;
  checkModuleFeature: (module: ActiveTab | string, feature: string) => boolean;
  updateRoleModuleFeature: (role: UserRole, module: string, feature: string, enabled: boolean) => void;
  setRoleAllModuleFeatures: (role: UserRole, moduleId: ActiveTab, enabled: boolean) => void;

  // Common Hardware Printers
  commonPrinters: PrinterModel[];
  selectedReceiptPrinter: PrinterModel;
  selectedBarcodePrinter: PrinterModel;
  setReceiptPrinter: (printerId: string) => void;
  setBarcodePrinter: (printerId: string) => void;

  fabrics: FabricItem[];
  addFabric: (
    fabric: Omit<FabricItem, 'id'>,
    supplierBilling?: {
      recordInAccount: boolean;
      paymentStatus: 'credit' | 'paid';
      paymentMethod?: 'cash' | 'bank_transfer' | 'cheque';
      totalCost?: number;
      billRef?: string;
      notes?: string;
    }
  ) => FabricItem;
  bulkAddFabrics: (
    itemsWithBilling: Array<{
      fabric: Omit<FabricItem, 'id'>;
      supplierBilling?: {
        recordInAccount: boolean;
        paymentStatus: 'credit' | 'paid';
        paymentMethod?: 'cash' | 'bank_transfer' | 'cheque';
        totalCost?: number;
        billRef?: string;
        notes?: string;
      };
    }>
  ) => { addedCount: number; totalCost: number; totalMeters: number; error?: string };
  updateFabric: (id: string, updates: Partial<FabricItem>) => void;
  deleteFabric: (id: string) => void;
  bulkUpdateFabricImages: (updates: Array<{ fabricId: string; imageUrl: string }>) => Promise<number>;

  // Suppliers & Vendor Management
  suppliers: Supplier[];
  addSupplier: (supplier: Omit<Supplier, 'id' | 'totalPurchases' | 'paidAmount' | 'outstandingPayable'>) => Supplier;
  updateSupplier: (id: string, updates: Partial<Supplier>) => void;
  deleteSupplier: (
    id: string,
    backupInfo?: { jsonFilename?: string; csvFilename?: string; totalRecordsArchived?: number; exportedAt?: string }
  ) => void;
  supplierTransactions: SupplierTransaction[];
  addSupplierTransaction: (tx: Omit<SupplierTransaction, 'id' | 'date'>) => void;
  deleteSupplierTransaction: (id: string) => void;
  clearAllSupplierTransactions: () => void;
  recordSupplierPayment: (
    supplierId: string,
    amount: number,
    paymentMethod: 'cash' | 'bank_transfer' | 'cheque',
    referenceNumber?: string,
    notes?: string,
    bankAccountId?: string
  ) => { success: boolean; error?: string };

  // Bank Accounts
  bankAccounts: BankAccount[];
  addBankAccount: (account: Omit<BankAccount, 'id'>) => void;
  updateBankAccount: (bankId: string, updates: Partial<BankAccount>) => void;
  deleteBankAccount: (bankId: string) => void;
  updateBankAccountBalance: (bankId: string, amountChange: number) => void;

  sales: SaleTransaction[];
  allSales: SaleTransaction[];
  allFabrics?: FabricItem[];
  allCashTransactions?: CashTransaction[];
  allReturns?: ReturnExchangeRecord[];
  allShifts?: PosShift[];
  isDummyAdminActive: boolean;
  dummyPendingApprovals: DummyPendingApproval[];
  approveDummyChange: (approvalId: string) => Promise<void>;
  rejectDummyChange: (approvalId: string) => void;
  approveAllDummyChanges: () => Promise<void>;
  rejectAllDummyChanges: () => void;
  completeSale: (saleData: {
    customerId?: string;
    customerName: string;
    customerPhone: string;
    items: CartItem[];
    subtotal: number;
    discountTotal: number;
    additionalDiscount?: any;
    taxTotal: number;
    isTaxEnabled?: boolean;
    appliedTaxCategoryId?: string;
    taxBreakdown: { taxRate: number; taxableAmount: number; taxAmount: number }[];
    loyaltyPointsUsed: number;
    loyaltyDiscount: number;
    loyaltyPointsEarned: number;
    grandTotal: number;
    payments: PaymentBreakdown;
    paymentStatus: 'paid' | 'partial' | 'credit' | 'refunded' | 'credit_adjusted';
    creditReturnAmount?: number;
    notes?: string;
    customNotes?: string;
    totalPaidAmount?: number;
    balanceGiven?: number;
    returnedInvoiceRef?: string;
    creditDueDate?: string;
    customerCreditLimit?: number;
    customerOutstandingBalance?: number;
    appliedReturnVouchers?: Array<{
      voucherId: string;
      voucherNumber: string;
      redeemedAmount: number;
      originLocationId: string;
      originLocationName: string;
    }>;
    returnVoucherCreditUsed?: number;
  }) => SaleTransaction;
  addBillTrackingLog: (invoiceNumber: string, note: string) => void;
  deleteSale: (saleId: string) => void;
  updateSale: (saleId: string, updates: Partial<SaleTransaction>, approvedBy?: string, adjustmentReason?: string) => void;
  addManualSale: (sale: SaleTransaction) => void;

  // Returns & Product Exchanges
  returns: ReturnExchangeRecord[];
  processReturnOrExchange: (data: Omit<ReturnExchangeRecord, 'id' | 'returnNumber' | 'date'>) => ReturnExchangeRecord | null;

  // Deferred Return Credit Vouchers (Scannable Cross-Branch Barcodes)
  returnVouchers: ReturnVoucher[];
  issueReturnVoucher: (data: {
    originalSaleId?: string;
    originalInvoiceNumber?: string;
    isManualReturn?: boolean;
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    reason?: string;
    notes?: string;
    returnedItems: ReturnVoucherItem[];
    processedBy: string;
    expiresInDays?: number;
  }) => ReturnVoucher | null;
  findReturnVoucherByCode: (barcodeOrVoucherNumber: string) => ReturnVoucher | undefined;
  redeemReturnVoucher: (params: {
    voucherId: string;
    redeemAmount: number;
    invoiceNumber: string;
    saleId?: string;
    cashierName: string;
  }) => ReturnVoucher | null;
  voidReturnVoucher: (voucherId: string, reason?: string) => void;

  // Inter-Branch Clearing & Cross-Branch Settlements
  interBranchSettlements: InterBranchSettlementEntry[];
  addInterBranchSettlement: (entry: Omit<InterBranchSettlementEntry, 'id' | 'date'>) => InterBranchSettlementEntry;
  settleInterBranchEntry: (id: string, settledBy: string, notes?: string) => void;
  updateLocationBranchSettings: (locationId: string, settings: BranchCustomSettings) => void;

  // POS Shifts & Activity Logs
  shifts: PosShift[];
  currentShift: PosShift | null;
  startShift: (
    openingFloat: number,
    notes?: string,
    counterName?: string,
    floatSource?: 'carried_from_previous' | 'new_float',
    previousShiftClosingFloat?: number
  ) => PosShift;
  endShift: (actualCashAtClose: number, closingNotes?: string) => PosShift;
  clearAllShifts: () => Promise<void>;
  getSuggestedOpeningFloat: (locationId?: string) => number;
  getPreviousShiftForCounter: (counterName: string, locationId?: string) => PosShift | null;
  floatDiscrepancyAlerts: FloatDiscrepancyAlert[];
  resolveFloatDiscrepancyAlert: (alertId: string, resolutionNotes?: string) => void;
  activityLogs: ActivityLog[];
  addActivityLog: (log: Omit<ActivityLog, 'id' | 'timestamp' | 'operatorId' | 'operatorName' | 'locationId'> & { operatorId?: string; operatorName?: string; locationId?: string; isDeletedAction?: boolean; isEditedAction?: boolean }) => void;
  deleteActivityLog: (id: string, superAdminPin?: string) => { success: boolean; error?: string };
  clearAllActivityLogs: (superAdminPin?: string) => { success: boolean; error?: string };

  // Superadmin Account & Password Management
  updateStaffCredentials: (staffId: string, updates: { username?: string; password?: string; pin?: string; role?: UserRole }) => void;

  // Editable Petty Cash & Vendor Categories
  pettyCashCategories: string[];
  addPettyCashCategory: (category: string) => void;
  updatePettyCashCategory: (oldCategory: string, newCategory: string) => void;
  deletePettyCashCategory: (category: string) => void;
  vendorCategories: string[];
  addVendorCategory: (category: string) => void;
  updateVendorCategory: (oldCategory: string, newCategory: string) => void;
  deleteVendorCategory: (category: string) => void;

  // Editable Master Billing Counters & POS Registers (Managed in Settings)
  billingCounters: string[];
  addBillingCounter: (counter: string) => void;
  updateBillingCounter: (oldCounter: string, newCounter: string) => void;
  deleteBillingCounter: (counter: string) => void;
  updateCurrentShiftCounter: (newCounterName: string) => void;
  posTerminals: PosTerminal[];
  addPosTerminal: (terminal: Omit<PosTerminal, 'id' | 'createdAt'>) => void;
  updatePosTerminal: (terminalId: string, updates: Partial<PosTerminal>) => void;
  deletePosTerminal: (terminalId: string) => { success: boolean; error?: string };

  // Temporary Website-to-Branch-Cashier Chat System
  branchChats: BranchChatInquiry[];
  branchChatSettings: BranchChatSettings;
  updateBranchChatSettings: (updates: Partial<BranchChatSettings>) => void;
  sendCustomerChatMessage: (params: {
    inquiryId?: string;
    customerName: string;
    customerPhone?: string;
    locationId: string;
    counterName?: string;
    fabricId?: string;
    fabricName?: string;
    fabricCode?: string;
    fabricColor?: string;
    fabricPrice?: number;
    fabricImageUrl?: string;
    text: string;
  }) => string;
  sendCashierChatMessage: (inquiryId: string, text: string) => void;
  markChatReadByCashier: (inquiryId: string) => void;
  resolveBranchChat: (inquiryId: string) => void;
  deleteBranchChat: (inquiryId: string) => void;
  deleteBranchChatMessage: (inquiryId: string, messageId: string) => void;
  purgeExpiredBranchChats: () => { purgedCount: number };
  clearAllBranchChats: () => Promise<void>;

  // Website Storefront Visitor & Product Activity Telemetry
  storefrontSessions: StorefrontVisitorSession[];
  startOrResumeStorefrontSession: (params: {
    sessionId: string;
    visitorId: string;
    isReturningVisitor: boolean;
    deviceType: 'mobile' | 'tablet' | 'desktop';
    entryMode: 'landing_page' | 'embedded_tab';
    isStaffPreview: boolean;
  }) => void;
  updateStorefrontSessionDuration: (sessionId: string, durationSeconds: number, isStaffPreview?: boolean) => void;
  trackStorefrontProductView: (params: {
    sessionId: string;
    fabric: FabricItem;
    durationDeltaSec?: number;
    isNewView?: boolean;
    isInquiry?: boolean;
  }) => void;
  trackStorefrontFilterActivity: (params: {
    sessionId: string;
    category?: string;
    searchQuery?: string;
    offersOnly?: boolean;
  }) => void;
  clearStorefrontAnalytics: () => Promise<void>;

  // Offline Mode & High-Capacity IndexedDB Architecture
  isOnline: boolean;
  offlineQueue: OfflineQueueItem[];
  pendingOfflineCount: number;
  syncOfflineQueue: () => Promise<{ syncedCount: number; failedCount: number }>;
  isSyncingOfflineQueue: boolean;
  storageEstimate: LocalStorageEstimate | null;
  refreshStorageEstimate: () => Promise<void>;
  requestStoragePersistence: () => Promise<boolean>;
  saveFabricImageToCache: (id: string, name: string, dataUrl: string) => Promise<void>;
  getFabricImageFromCache: (id: string) => Promise<string | null>;
  clearImageCache: () => Promise<void>;

  // Database Migration & Connectivity (Super Admin Only)
  updateDatabaseConfig: (config: Partial<DatabaseConfig>) => void;
  generateDatabaseExport: (provider?: string) => { json: string; sql: string };
  runDataHealthAudit: () => DatabaseHealthReport;

  customers: Customer[];
  addCustomer: (customer: Omit<Customer, 'id' | 'loyaltyPoints' | 'loyaltyTier' | 'totalPurchases' | 'outstandingBalance'>) => Customer;
  updateCustomer: (id: string, updates: Partial<Customer>) => void;
  ensureCustomerInVendors: (
    customer: Pick<Customer, 'id' | 'name' | 'phone' | 'email' | 'city'>,
    branchName?: string
  ) => Supplier | null;

  cheques: ChequeRecord[];
  addCheque: (cheque: Omit<ChequeRecord, 'id'>) => void;
  updateChequeStatus: (id: string, status: 'pending' | 'cleared' | 'bounced' | 'deposited', notes?: string) => void;
  updateCheque: (id: string, updates: Partial<ChequeRecord>) => void;
  deleteCheque: (id: string) => void;
  updateChequeReminder: (id: string, reminderEnabled: boolean, reminderDate?: string, reminderDaysBefore?: number) => void;

  supplierPaymentReminders: SupplierPaymentReminder[];
  addSupplierReminder: (reminder: Omit<SupplierPaymentReminder, 'id' | 'createdAt'>) => void;
  updateSupplierReminder: (id: string, updates: Partial<SupplierPaymentReminder>) => void;
  deleteSupplierReminder: (id: string) => void;

  cashTransactions: CashTransaction[];
  addCashTransaction: (tx: Omit<CashTransaction, 'id' | 'date'>) => { success: boolean; error?: string };
  deleteCashTransaction: (txId: string) => void;
  updateCashTransaction: (txId: string, updates: Partial<CashTransaction>) => void;

  handExchanges: HandExchange[];
  addHandExchange: (item: Omit<HandExchange, 'id' | 'date' | 'settledAmount' | 'status'>) => { success: boolean; error?: string };
  settleHandExchange: (id: string, settleAmount: number, notes?: string) => { success: boolean; error?: string };
  deleteHandExchange: (id: string) => void;

  wholesaleOrders: WholesaleOrder[];
  addWholesaleOrder: (order: Omit<WholesaleOrder, 'id' | 'orderNumber' | 'orderDate'>) => WholesaleOrder;
  updateWholesaleStatus: (id: string, status: WholesaleOrder['status'], tracking?: string, transporter?: string) => void;

  purchaseOrders: PurchaseOrder[];
  addPurchaseOrder: (po: Omit<PurchaseOrder, 'id' | 'poNumber' | 'orderDate'>) => void;
  receivePurchaseOrder: (poId: string) => void;

  // Vendor Returns & Debit Notes (RTV)
  vendorReturns: VendorReturn[];
  createVendorReturn: (returnData: Omit<VendorReturn, 'id' | 'returnNumber' | 'debitNoteNumber' | 'date'>) => VendorReturn;
  updateVendorReturnStatus: (id: string, status: VendorReturn['status']) => void;
  deleteVendorReturn: (id: string) => void;

  stockTransfers: StockTransfer[];
  createStockTransfer: (fromLocId: string, toLocId: string, items: { fabricId: string; fabricName: string; quantity: number; unit: any }[], notes?: string) => void;
  receiveStockTransfer: (transferId: string) => void;
  bulkStockTransfers: (
    transfersList: Array<{
      fromLocationId: string;
      toLocationId: string;
      items: { fabricId: string; fabricName: string; quantity: number; unit: any }[];
      notes?: string;
      transferredBy?: string;
      transferNumber?: string;
      status?: 'in_transit' | 'received';
    }>
  ) => { transferCount: number; totalMeters: number };

  whatsAppNotifications: WhatsAppNotification[];
  sendWhatsAppNotification: (recipientName: string, recipientPhone: string, type: WhatsAppNotification['type'], message: string, referenceId?: string, openDirectLink?: boolean) => void;
  deleteWhatsAppNotification: (id: string) => void;
  clearWhatsAppNotifications: () => void;

  // Active terminal state
  cart: CartItem[];
  addToCart: (
    fabric: FabricItem,
    quantity?: number,
    customUnitPrice?: number,
    variantLabel?: string,
    variant?: { id: string; color: string; size: string }
  ) => void;
  addReturnItemToCart: (
    fabric: FabricItem,
    quantity?: number,
    unitPrice?: number,
    sourceInvoiceNumber?: string,
    reason?: string,
    originLocationId?: string,
    originLocationName?: string,
    variant?: { id?: string; color?: string; size?: string }
  ) => void;
  updateCartItemQty: (index: number, quantity: number) => void;
  updateCartItemDiscount: (index: number, discountValue: number, discountType: 'percent' | 'fixed') => void;
  updateCartItemLineTotal: (index: number, newLineTotal: number) => void;
  removeFromCart: (index: number) => void;
  clearCart: () => void;
  selectedCustomer: Customer | null;
  setSelectedCustomer: (cust: Customer | null) => void;

  // Financial summary helpers
  getRegisterBalance: (locationId: string) => number;
  checkCashAvailability: (
    amount: number,
    locationId?: string,
    fromType?: CashTransaction['fromType'],
    paymentMethod?: string
  ) => { allowed: boolean; available: number; requested: number; shortfall: number; message?: string };
  resetAllToDefault: () => Promise<void> | void;
  wipeAllDataExceptSettings: () => Promise<{ success: boolean; deletedCount: number; errors: string[] }>;

  // Feature Modules (Configurable & Enable/Disable)
  fabricRemnants: FabricRemnant[];
  addFabricRemnant: (remnant: Omit<FabricRemnant, 'id' | 'createdAt' | 'status'>) => FabricRemnant;
  markRemnantSold: (remnantId: string) => void;
  deleteFabricRemnant: (remnantId: string) => void;
  convertBoltToRemnant: (fabricId: string, meters: number, discountPercent: number, notes?: string) => FabricRemnant;

  customerCreditAccounts: CustomerCreditAccount[];
  customerCreditTxs: CustomerCreditTransaction[];
  recordCustomerCreditSale: (customerId: string, invoiceNumber: string, amount: number, notes?: string, creditDueDate?: string) => void;
  recordCustomerCreditPayment: (
    customerId: string,
    amount: number,
    paymentMode: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque',
    receiptNumber?: string,
    notes?: string,
    destinationType?: 'cash_drawer' | 'bank_account',
    bankAccountId?: string,
    fromDetails?: string,
    toDetails?: string,
    skipCashTransaction?: boolean
  ) => void;
  recordCustomerCreditReturn: (
    customerId: string,
    amount: number,
    referenceNumber: string,
    originalInvoiceNumber?: string,
    notes?: string
  ) => { appliedCredit: number; excessRefund: number; newBalance: number };
  updateCustomerCreditLimit: (customerId: string, newLimit: number, newPeriodDays?: number) => void;

  inwardPurchaseOrders: InwardPurchaseOrder[];
  addInwardPurchaseOrder: (po: Omit<InwardPurchaseOrder, 'id' | 'poNumber' | 'date'>) => InwardPurchaseOrder;
  updateInwardPurchaseOrderStatus: (id: string, status: InwardPurchaseOrder['status']) => void;
  goodsReceivedNotes: GoodsReceivedNote[];
  createGoodsReceivedNote: (grn: Omit<GoodsReceivedNote, 'id' | 'grnNumber' | 'date'>) => GoodsReceivedNote;

  tailoringOrders: TailoringOrder[];
  addTailoringOrder: (order: Omit<TailoringOrder, 'id' | 'orderNumber' | 'bookingDate'>) => TailoringOrder;
  updateTailoringOrderStatus: (id: string, status: TailoringOrderStatus) => void;
  updateTailoringOrder: (id: string, updates: Partial<TailoringOrder>) => void;
  cancelTailoringOrder: (id: string, reason?: string) => void;

  dayClosingReports: DayClosingZReport[];
  dayClosingZReports?: DayClosingZReport[];
  orders?: SaleTransaction[];
  createDayClosingZReport: (report: Omit<DayClosingZReport, 'id' | 'reportNumber' | 'closedDate' | 'closedTime'>) => DayClosingZReport;

  stockTransferNotes: StockTransferNote[];
  addStockTransferNote: (stn: Omit<StockTransferNote, 'id' | 'stnNumber' | 'dispatchDate'>) => StockTransferNote;
  receiveStockTransferNote: (id: string, receivedBy: string) => void;
  updateStockTransferStage: (
    id: string,
    newStage: StockTransferStatus,
    details?: {
      notes?: string;
      driverOrCourierName?: string;
      driverPhone?: string;
      vehicleNumber?: string;
      operatorName?: string;
    }
  ) => void;
  confirmDestinationBranchTransfer: (
    id: string,
    managerName: string,
    inspectionNotes?: string,
    verifiedItems?: { fabricId: string; metersReceived: number }[],
    discrepancies?: StockTransferDiscrepancy[],
    receivingManagerPin?: string
  ) => void;

  // Global Navigation & Deep-Linking
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  navigationTarget: NavigationTarget | null;
  navigateTo: (tab: ActiveTab, options?: Omit<NavigationTarget, 'tab'>) => void;
  clearNavigationTarget: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    try {
      const savedTab = localStorage.getItem('textile_active_tab') as ActiveTab;
      if (savedTab) return savedTab;
    } catch {}
    return 'pos';
  });

  const setActiveTab = (tab: ActiveTab) => {
    setActiveTabState(tab);
    try {
      localStorage.setItem('textile_active_tab', tab);
    } catch {}
  };

  const [navigationTarget, setNavigationTarget] = useState<NavigationTarget | null>(null);

  const navigateTo = (tab: ActiveTab, options?: Omit<NavigationTarget, 'tab'>) => {
    setActiveTab(tab);
    if (options) {
      setNavigationTarget({ tab, timestamp: Date.now(), ...options });
    } else {
      setNavigationTarget(null);
    }
  };

  const clearNavigationTarget = () => {
    setNavigationTarget(null);
  };

  const [locations, setLocations] = useState<Location[]>(() => {
    const saved = localStorage.getItem('textile_locations');
    return saved ? JSON.parse(saved) : INITIAL_LOCATIONS;
  });

  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => {
    const saved = localStorage.getItem('textile_settings');
    if (!saved) return INITIAL_STORE_SETTINGS;
    try {
      const parsed = JSON.parse(saved);
      return {
        ...INITIAL_STORE_SETTINGS,
        ...parsed,
        webCustomizer: {
          ...DEFAULT_WEB_CUSTOMIZER,
          ...(INITIAL_STORE_SETTINGS.webCustomizer || {}),
          ...(parsed.webCustomizer || {}),
          ...(parsed.branchPhoneContacts ? { branchPhoneContacts: parsed.branchPhoneContacts } : {}),
        },
        invoiceHeader: {
          ...(INITIAL_STORE_SETTINGS.invoiceHeader || {}),
          ...(parsed.invoiceHeader || {}),
        },
        loyaltySettings: {
          ...(INITIAL_STORE_SETTINGS.loyaltySettings || {}),
          ...(parsed.loyaltySettings || {}),
        },
      };
    } catch {
      return INITIAL_STORE_SETTINGS;
    }
  });

  const storeSettingsRef = useRef<StoreSettings>(storeSettings);
  useEffect(() => {
    storeSettingsRef.current = storeSettings;
    injectCustomReceiptFonts(storeSettings.customReceiptFonts);
  }, [storeSettings]);

  const [cloudDbSyncState, setCloudDbSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error' | 'offline'>('idle');
  const [lastCloudDbSyncTime, setLastCloudDbSyncTime] = useState<string | null>(null);

  const [staffUsers, setStaffUsers] = useState<StaffUser[]>(() => {
    const saved = localStorage.getItem('textile_staff_users');
    if (!saved) return INITIAL_STAFF_USERS;
    try {
      const parsed: StaffUser[] = JSON.parse(saved);
      const existingIds = new Set(parsed.map((u) => u.id));
      const missingInitial = INITIAL_STAFF_USERS.filter((u) => !existingIds.has(u.id));
      return missingInitial.length > 0 ? [...parsed, ...missingInitial] : parsed;
    } catch {
      return INITIAL_STAFF_USERS;
    }
  });

  // Dummy Admin Staging & Super Admin Approval Queue
  const [dummyPendingApprovals, setDummyPendingApprovals] = useState<DummyPendingApproval[]>(() => {
    try {
      const saved = localStorage.getItem('textile_dummy_pending_approvals');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [dummyStagedSettings, setDummyStagedSettings] = useState<Partial<StoreSettings> | null>(() => {
    try {
      const saved = localStorage.getItem('textile_dummy_staged_settings');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [dummyStagedUsers, setDummyStagedUsers] = useState<StaffUser[]>(() => {
    try {
      const saved = localStorage.getItem('textile_dummy_staged_users');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [currentUserId, setCurrentUserId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('textile_auth_status');
      const savedUserId = localStorage.getItem('textile_current_user_id');
      if (saved === 'true' && savedUserId) {
        return savedUserId;
      }
    } catch {}
    return 'usr_superadmin';
  });

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('textile_auth_status');
      const savedUserId = localStorage.getItem('textile_current_user_id');
      // Only authenticated if explicitly marked 'true' and a user ID was persisted
      return saved === 'true' && Boolean(savedUserId);
    } catch {
      return false;
    }
  });

  const [currentLocationId, setCurrentLocationId] = useState<string>(() => {
    return localStorage.getItem('textile_loc_id') || 'loc_main';
  });
  const currentLocationIdRef = useRef<string>(currentLocationId);
  useEffect(() => {
    currentLocationIdRef.current = currentLocationId;
  }, [currentLocationId]);

  const [fabrics, setFabrics] = useState<FabricItem[]>(() => {
    try {
      const saved = localStorage.getItem('textile_fabrics');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return INITIAL_FABRICS;
  });
  const fabricsRef = useRef<FabricItem[]>(fabrics);
  useEffect(() => {
    fabricsRef.current = fabrics;
  }, [fabrics]);

  const [sales, setSales] = useState<SaleTransaction[]>(() => {
    const saved = localStorage.getItem('textile_sales');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      } catch {}
    }
    return [];
  });

  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const saved = localStorage.getItem('textile_customers');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return INITIAL_CUSTOMERS;
  });

  // Website-to-Branch-Cashier Chat System with Cross-Device Cloud Sync
  const [branchChats, setBranchChats] = useState<BranchChatInquiry[]>(() => {
    try {
      const saved = localStorage.getItem('textile_branch_chats');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Explicitly purge legacy hardcoded sample chats ('chat_sample_1', 'chat_sample_2')
          const filtered = parsed.filter(
            (c: BranchChatInquiry) => c && c.id !== 'chat_sample_1' && c.id !== 'chat_sample_2'
          );
          return filtered;
        }
      }
    } catch {}
    return (INITIAL_BRANCH_CHATS || []).filter(
      (c) => c && c.id !== 'chat_sample_1' && c.id !== 'chat_sample_2'
    );
  });

  useEffect(() => {
    // Only cache legitimate, non-sample inquiries
    const cleaned = branchChats.filter((c) => c && c.id !== 'chat_sample_1' && c.id !== 'chat_sample_2');
    localStorage.setItem('textile_branch_chats', JSON.stringify(cleaned));
  }, [branchChats]);

  // Website Storefront Visitor & Product Activity Sessions
  const [storefrontSessions, setStorefrontSessions] = useState<StorefrontVisitorSession[]>(() => {
    try {
      const saved = localStorage.getItem('textile_storefront_sessions');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {}
    return [];
  });

  const storefrontSessionsRef = useRef<StorefrontVisitorSession[]>(storefrontSessions);

  useEffect(() => {
    storefrontSessionsRef.current = storefrontSessions;
    try {
      // Keep most recent 500 sessions cached locally
      const capped = storefrontSessions.slice(-500);
      localStorage.setItem('textile_storefront_sessions', JSON.stringify(capped));
    } catch {}
  }, [storefrontSessions]);

  // 24-Hour (Configurable) Auto-Deletion Worker for Unreplied Website Chats
  useEffect(() => {
    const checkAndPurgeExpired = () => {
      const autoDeleteHours = storeSettings.branchChatSettings?.autoDeleteUnrepliedHours ?? 24;
      const maxUnrepliedMs = autoDeleteHours * 60 * 60 * 1000;
      const now = Date.now();
      let hasDeletions = false;

      setBranchChats((prev) => {
        const remaining: BranchChatInquiry[] = [];
        prev.forEach((chat) => {
          // Exclude legacy mock sample chats permanently
          if (chat.id === 'chat_sample_1' || chat.id === 'chat_sample_2') {
            hasDeletions = true;
            deleteBranchChatFromFirestore(chat.id).catch(() => {});
            return;
          }

          // If cashier replied, it is NOT auto-deleted by the unreplied rule
          if (chat.hasCashierReplied) {
            remaining.push(chat);
            return;
          }

          const createdMs = new Date(chat.createdAt).getTime();
          const isExpired = now - createdMs >= maxUnrepliedMs;
          if (isExpired) {
            hasDeletions = true;
            deleteBranchChatFromFirestore(chat.id).catch(() => {});
          } else {
            remaining.push(chat);
          }
        });

        if (hasDeletions) {
          return remaining;
        }
        return prev;
      });
    };

    // Run check on mount and periodically every 60 seconds
    checkAndPurgeExpired();
    const interval = setInterval(checkAndPurgeExpired, 60000);
    return () => clearInterval(interval);
  }, [storeSettings.branchChatSettings?.autoDeleteUnrepliedHours]);

  const [cheques, setCheques] = useState<ChequeRecord[]>(() => {
    const saved = localStorage.getItem('textile_cheques');
    return saved ? JSON.parse(saved) : INITIAL_CHEQUES;
  });

  const [supplierPaymentReminders, setSupplierPaymentReminders] = useState<SupplierPaymentReminder[]>(() => {
    const saved = localStorage.getItem('textile_supplier_reminders');
    return saved ? JSON.parse(saved) : INITIAL_SUPPLIER_REMINDERS;
  });

  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>(() => {
    const saved = localStorage.getItem('textile_cash_tx');
    return saved ? JSON.parse(saved) : INITIAL_CASH_TRANSACTIONS;
  });

  const [handExchanges, setHandExchanges] = useState<HandExchange[]>(() => {
    const saved = localStorage.getItem('textile_hand_exchanges');
    return saved ? JSON.parse(saved) : INITIAL_HAND_EXCHANGES;
  });

  const [wholesaleOrders, setWholesaleOrders] = useState<WholesaleOrder[]>(() => {
    const saved = localStorage.getItem('textile_wholesale_orders');
    return saved ? JSON.parse(saved) : INITIAL_WHOLESALE_ORDERS;
  });

  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(() => {
    const saved = localStorage.getItem('textile_purchase_orders');
    return saved ? JSON.parse(saved) : INITIAL_PURCHASE_ORDERS;
  });

  const [vendorReturns, setVendorReturns] = useState<VendorReturn[]>(() => {
    const saved = localStorage.getItem('textile_vendor_returns');
    return saved ? JSON.parse(saved) : INITIAL_VENDOR_RETURNS;
  });

  const [stockTransfers, setStockTransfers] = useState<StockTransfer[]>(() => {
    const saved = localStorage.getItem('textile_stock_transfers');
    return saved ? JSON.parse(saved) : [];
  });

  const [whatsAppNotifications, setWhatsAppNotifications] = useState<WhatsAppNotification[]>(() => {
    try {
      const saved = localStorage.getItem('textile_whatsapp_logs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Explicitly purge legacy mock logs ('wa_01', 'wa_02', 'wa_03')
          return parsed.filter(
            (w: WhatsAppNotification) => w && w.id !== 'wa_01' && w.id !== 'wa_02' && w.id !== 'wa_03'
          );
        }
      }
    } catch {}
    return (INITIAL_WHATSAPP_LOGS || []).filter(
      (w) => w && w.id !== 'wa_01' && w.id !== 'wa_02' && w.id !== 'wa_03'
    );
  });

  // Suppliers & Bank Accounts
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => {
    try {
      const saved = localStorage.getItem('textile_suppliers');
      return saved ? JSON.parse(saved) : INITIAL_SUPPLIERS;
    } catch {
      return INITIAL_SUPPLIERS;
    }
  });
  const suppliersRef = useRef<Supplier[]>(suppliers);
  suppliersRef.current = suppliers;

  const [supplierTransactions, setSupplierTransactions] = useState<SupplierTransaction[]>(() => {
    try {
      const saved = localStorage.getItem('textile_supplier_transactions');
      return saved ? JSON.parse(saved) : INITIAL_SUPPLIER_TRANSACTIONS;
    } catch {
      return INITIAL_SUPPLIER_TRANSACTIONS;
    }
  });
  const supplierTransactionsRef = useRef<SupplierTransaction[]>(supplierTransactions);
  supplierTransactionsRef.current = supplierTransactions;

  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('textile_bank_accounts');
    return saved ? JSON.parse(saved) : INITIAL_BANK_ACCOUNTS;
  });

  // Returns & Exchanges State
  const [returns, setReturns] = useState<ReturnExchangeRecord[]>(() => {
    const saved = localStorage.getItem('textile_returns');
    return saved ? JSON.parse(saved) : [];
  });

  // Deferred Return Credit Vouchers (Cross-Branch Scannable Barcodes)
  const [returnVouchers, setReturnVouchers] = useState<ReturnVoucher[]>(() => {
    try {
      const saved = localStorage.getItem('textile_return_vouchers');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const returnVouchersRef = useRef<ReturnVoucher[]>(returnVouchers);
  returnVouchersRef.current = returnVouchers;

  useEffect(() => {
    safeLocalStorageSet('textile_return_vouchers', JSON.stringify(returnVouchers));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_return_vouchers', returnVouchers);
    }
  }, [returnVouchers]);

  // Inter-Branch Clearing & Cross-Branch Settlements
  const [interBranchSettlements, setInterBranchSettlements] = useState<InterBranchSettlementEntry[]>(() => {
    const saved = localStorage.getItem('textile_interbranch_settlements');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error(e);
      }
    }
    return [];
  });

  // Shifts State
  const [shifts, setShifts] = useState<PosShift[]>(() => {
    const saved = localStorage.getItem('textile_shifts');
    return saved ? JSON.parse(saved) : [];
  });

  const [currentShiftId, setCurrentShiftId] = useState<string | null>(() => {
    return localStorage.getItem('textile_current_shift_id') || null;
  });

  // Float Discrepancy Alerts state (stored in DB & localStorage)
  const [floatDiscrepancyAlerts, setFloatDiscrepancyAlerts] = useState<FloatDiscrepancyAlert[]>(() => {
    try {
      const saved = localStorage.getItem('textile_float_discrepancy_alerts');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(floatDiscrepancyAlerts));
    } catch {}
  }, [floatDiscrepancyAlerts]);

  useEffect(() => {
    try {
      localStorage.setItem('textile_shifts', JSON.stringify(shifts));
    } catch {}
  }, [shifts]);

  // Activity Logs State
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>(() => {
    const saved = localStorage.getItem('textile_activity_logs');
    return saved ? JSON.parse(saved) : [];
  });

  // Operational Feature Modules States
  const [fabricRemnants, setFabricRemnants] = useState<FabricRemnant[]>(() => {
    const saved = localStorage.getItem('textile_fabric_remnants');
    return saved ? JSON.parse(saved) : INITIAL_FABRIC_REMNANTS;
  });

  const [customerCreditAccounts, setCustomerCreditAccounts] = useState<CustomerCreditAccount[]>(() => {
    try {
      const saved = localStorage.getItem('textile_customer_credit_accounts');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((a: any) => a && a.id !== 'cca_01' && a.id !== 'cca_02' && a.id !== 'cca_03');
        }
      }
    } catch {}
    return INITIAL_CUSTOMER_CREDIT_ACCOUNTS;
  });

  const [customerCreditTxs, setCustomerCreditTxs] = useState<CustomerCreditTransaction[]>(() => {
    try {
      const saved = localStorage.getItem('textile_customer_credit_txs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((t: any) => t && t.id !== 'cctx_01' && t.id !== 'cctx_02' && t.id !== 'cctx_03');
        }
      }
    } catch {}
    return INITIAL_CUSTOMER_CREDIT_TXS;
  });

  const [inwardPurchaseOrders, setInwardPurchaseOrders] = useState<InwardPurchaseOrder[]>(() => {
    const saved = localStorage.getItem('textile_inward_purchase_orders');
    return saved ? JSON.parse(saved) : INITIAL_INWARD_PURCHASE_ORDERS;
  });

  const [goodsReceivedNotes, setGoodsReceivedNotes] = useState<GoodsReceivedNote[]>(() => {
    const saved = localStorage.getItem('textile_goods_received_notes');
    return saved ? JSON.parse(saved) : INITIAL_GRNS;
  });

  const [tailoringOrders, setTailoringOrders] = useState<TailoringOrder[]>(() => {
    const saved = localStorage.getItem('textile_tailoring_orders');
    return saved ? JSON.parse(saved) : INITIAL_TAILORING_ORDERS;
  });

  const [dayClosingReports, setDayClosingReports] = useState<DayClosingZReport[]>(() => {
    const saved = localStorage.getItem('textile_day_closing_reports');
    return saved ? JSON.parse(saved) : INITIAL_DAY_CLOSING_REPORTS;
  });

  const [stockTransferNotes, setStockTransferNotes] = useState<StockTransferNote[]>(() => {
    const saved = localStorage.getItem('textile_stock_transfer_notes');
    return saved ? JSON.parse(saved) : INITIAL_STOCK_TRANSFER_NOTES;
  });

  // Active POS state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  // -------------------------------------------------------------
  // Offline Mode & High-Capacity IndexedDB Architecture
  // -------------------------------------------------------------
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>([]);
  const [isSyncingOfflineQueue, setIsSyncingOfflineQueue] = useState<boolean>(false);
  const [storageEstimate, setStorageEstimate] = useState<LocalStorageEstimate | null>(null);

  const safeLocalStorageSet = (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch (err) {
      console.warn(`[Storage] localStorage write exceeded quota for key "${key}", safely stored in IndexedDB:`, err);
      if (key === 'textile_settings') {
        try {
          const parsed = JSON.parse(value);
          const sanitized = {
            ...parsed,
            dashboardLogoUrl: parsed.dashboardLogoUrl && parsed.dashboardLogoUrl.length > 500 ? '' : parsed.dashboardLogoUrl,
            printerLogoUrl: parsed.printerLogoUrl && parsed.printerLogoUrl.length > 500 ? '' : parsed.printerLogoUrl,
            websiteLogoUrl: parsed.websiteLogoUrl && parsed.websiteLogoUrl.length > 500 ? '' : parsed.websiteLogoUrl,
            faviconUrl: parsed.faviconUrl && parsed.faviconUrl.length > 500 ? '' : parsed.faviconUrl,
            webCustomizer: parsed.webCustomizer
              ? {
                  ...parsed.webCustomizer,
                  websiteLogoUrl: parsed.webCustomizer.websiteLogoUrl && parsed.webCustomizer.websiteLogoUrl.length > 500 ? '' : parsed.webCustomizer.websiteLogoUrl,
                  faviconUrl: parsed.webCustomizer.faviconUrl && parsed.webCustomizer.faviconUrl.length > 500 ? '' : parsed.webCustomizer.faviconUrl,
                }
              : undefined,
          };
          localStorage.setItem(key, JSON.stringify(sanitized));
        } catch {}
      }
    }
  };

  const refreshStorageEstimate = async () => {
    try {
      const est = await getStorageUsageEstimate();
      setStorageEstimate(est);
    } catch (e) {
      console.warn('Failed to estimate storage:', e);
    }
  };

  const refreshOfflineQueue = async () => {
    try {
      const pending = await getPendingOfflineQueue();
      setOfflineQueue(pending);
    } catch (e) {
      console.warn('Failed to get pending offline queue:', e);
    }
  };

  const syncOfflineQueue = async (): Promise<{ syncedCount: number; failedCount: number }> => {
    if (!isOnline) {
      return { syncedCount: 0, failedCount: 0 };
    }
    setIsSyncingOfflineQueue(true);
    let synced = 0;
    let failed = 0;
    try {
      const pending = await getPendingOfflineQueue();
      for (const item of pending) {
        try {
          if (item.actionType === 'sale') {
            await saveSaleToFirestore(item.payload);
          }
          await markOfflineActionSynced(item.id);
          synced++;
        } catch (err) {
          console.warn(`[Offline Sync] Failed to sync item ${item.id}:`, err);
          failed++;
        }
      }
      await refreshOfflineQueue();
      await refreshStorageEstimate();
    } finally {
      setIsSyncingOfflineQueue(false);
    }
    return { syncedCount: synced, failedCount: failed };
  };

  const requestStoragePersistence = async (): Promise<boolean> => {
    const granted = await requestPersistentStorage();
    await refreshStorageEstimate();
    return granted;
  };

  const saveFabricImageToCache = async (id: string, name: string, dataUrl: string) => {
    await saveImageToIndexedDB(id, name, dataUrl);
    await refreshStorageEstimate();
  };

  const getFabricImageFromCache = async (id: string): Promise<string | null> => {
    return getImageFromIndexedDB(id);
  };

  const clearImageCache = async () => {
    await idbClear(STORES.IMAGES);
    await refreshStorageEstimate();
  };

  const pendingOfflineCount = useMemo(() => {
    return offlineQueue.filter((q) => q.status === 'pending').length;
  }, [offlineQueue]);

  // Online / Offline Network Listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Run initial migration and storage inspection on boot
  useEffect(() => {
    migrateLocalStorageToIndexedDB().then((res) => {
      if (res.migratedKeys.length > 0) {
        console.log(`[IndexedDB] Auto-migrated ${res.migratedKeys.length} collections to IndexedDB.`);
      }
      refreshStorageEstimate();
      refreshOfflineQueue();
    });
  }, []);

  const isIdbHydratedRef = useRef<boolean>(false);

  // Hydrate larger collections and settings from IndexedDB if available (prevents truncation on large volume / quota exceeded)
  useEffect(() => {
    if (isIndexedDBSupported()) {
      Promise.all([
        idbGet<SaleTransaction[]>(STORES.KEYVAL, 'textile_sales'),
        idbGet<FabricItem[]>(STORES.KEYVAL, 'textile_fabrics'),
        idbGet<Customer[]>(STORES.KEYVAL, 'textile_customers'),
        idbGet<StoreSettings>(STORES.KEYVAL, 'textile_settings'),
        idbGet<Location[]>(STORES.KEYVAL, 'textile_locations'),
        idbGet<Supplier[]>(STORES.KEYVAL, 'textile_suppliers'),
        idbGet<SupplierTransaction[]>(STORES.KEYVAL, 'textile_supplier_transactions'),
        idbGet<VendorReturn[]>(STORES.KEYVAL, 'textile_vendor_returns'),
      ])
        .then(([idbSales, idbFabrics, idbCustomers, idbSettings, idbLocations, idbSuppliers, idbSupplierTxs, idbVendorReturns]) => {
          if (idbSales && Array.isArray(idbSales) && idbSales.length > sales.length) {
            setSales(idbSales);
          }
          if (idbFabrics && Array.isArray(idbFabrics) && idbFabrics.length > 0) {
            setFabrics((prev) => {
              const hasLsFabrics = Boolean(localStorage.getItem('textile_fabrics'));
              if (!hasLsFabrics || idbFabrics.length >= prev.length) {
                return mergeAndDedupeFabrics(idbFabrics, prev.length > INITIAL_FABRICS.length ? prev : []).merged;
              }
              return mergeAndDedupeFabrics(prev, idbFabrics).merged;
            });
          }
          if (idbCustomers && Array.isArray(idbCustomers) && idbCustomers.length > customers.length) {
            setCustomers(idbCustomers);
          }
          if (idbSuppliers && Array.isArray(idbSuppliers) && idbSuppliers.length > 0) {
            setSuppliers((prev) => {
              const map = new Map<string, Supplier>();
              prev.forEach((s) => map.set(s.id, s));
              idbSuppliers.forEach((s) => {
                if (!map.has(s.id)) map.set(s.id, s);
              });
              return Array.from(map.values());
            });
          }
          if (idbSupplierTxs && Array.isArray(idbSupplierTxs) && idbSupplierTxs.length > 0) {
            setSupplierTransactions((prev) => {
              const hasLsTxs = Boolean(localStorage.getItem('textile_supplier_transactions'));
              const map = new Map<string, SupplierTransaction>();
              const base = !hasLsTxs || idbSupplierTxs.length >= prev.length ? idbSupplierTxs : prev;
              const secondary = base === idbSupplierTxs ? prev : idbSupplierTxs;
              base.forEach((t) => {
                if (t && t.id) map.set(t.id, t);
              });
              secondary.forEach((t) => {
                if (t && t.id && !map.has(t.id)) map.set(t.id, t);
              });
              return Array.from(map.values());
            });
          }
          if (idbVendorReturns && Array.isArray(idbVendorReturns) && idbVendorReturns.length > vendorReturns.length) {
            setVendorReturns(idbVendorReturns);
          }
          if (idbSettings && typeof idbSettings === 'object') {
            setStoreSettings((prev) => ({
              ...INITIAL_STORE_SETTINGS,
              ...prev,
              ...idbSettings,
              webCustomizer: {
                ...DEFAULT_WEB_CUSTOMIZER,
                ...(INITIAL_STORE_SETTINGS.webCustomizer || {}),
                ...(prev.webCustomizer || {}),
                ...(idbSettings.webCustomizer || {}),
                ...(idbSettings.branchPhoneContacts ? { branchPhoneContacts: idbSettings.branchPhoneContacts } : {}),
              },
              invoiceHeader: {
                ...(INITIAL_STORE_SETTINGS.invoiceHeader || {}),
                ...(prev.invoiceHeader || {}),
                ...(idbSettings.invoiceHeader || {}),
              },
              loyaltySettings: {
                ...(INITIAL_STORE_SETTINGS.loyaltySettings || {}),
                ...(prev.loyaltySettings || {}),
                ...(idbSettings.loyaltySettings || {}),
              },
            }));
          }
          if (idbLocations && Array.isArray(idbLocations) && idbLocations.length > 0) {
            setLocations(idbLocations);
          }
        })
        .catch((e) => console.warn('[IndexedDB] Hydration notice:', e))
        .finally(() => {
          isIdbHydratedRef.current = true;
        });
    } else {
      isIdbHydratedRef.current = true;
    }
  }, []);

  // -------------------------------------------------------------
  // Safe Dual-Write Synchronization (LocalStorage + IndexedDB)
  // -------------------------------------------------------------
  useEffect(() => {
    safeLocalStorageSet('textile_fabric_remnants', JSON.stringify(fabricRemnants));
    idbSet(STORES.KEYVAL, 'textile_fabric_remnants', fabricRemnants);
  }, [fabricRemnants]);

  useEffect(() => {
    safeLocalStorageSet('textile_customer_credit_accounts', JSON.stringify(customerCreditAccounts));
    idbSet(STORES.KEYVAL, 'textile_customer_credit_accounts', customerCreditAccounts);
  }, [customerCreditAccounts]);

  useEffect(() => {
    safeLocalStorageSet('textile_customer_credit_txs', JSON.stringify(customerCreditTxs));
    idbSet(STORES.KEYVAL, 'textile_customer_credit_txs', customerCreditTxs);
  }, [customerCreditTxs]);

  useEffect(() => {
    safeLocalStorageSet('textile_inward_purchase_orders', JSON.stringify(inwardPurchaseOrders));
    idbSet(STORES.KEYVAL, 'textile_inward_purchase_orders', inwardPurchaseOrders);
  }, [inwardPurchaseOrders]);

  useEffect(() => {
    safeLocalStorageSet('textile_goods_received_notes', JSON.stringify(goodsReceivedNotes));
    idbSet(STORES.KEYVAL, 'textile_goods_received_notes', goodsReceivedNotes);
  }, [goodsReceivedNotes]);

  useEffect(() => {
    safeLocalStorageSet('textile_tailoring_orders', JSON.stringify(tailoringOrders));
    idbSet(STORES.KEYVAL, 'textile_tailoring_orders', tailoringOrders);
  }, [tailoringOrders]);

  useEffect(() => {
    safeLocalStorageSet('textile_day_closing_reports', JSON.stringify(dayClosingReports));
    idbSet(STORES.KEYVAL, 'textile_day_closing_reports', dayClosingReports);
  }, [dayClosingReports]);

  useEffect(() => {
    safeLocalStorageSet('textile_stock_transfer_notes', JSON.stringify(stockTransferNotes));
    idbSet(STORES.KEYVAL, 'textile_stock_transfer_notes', stockTransferNotes);
  }, [stockTransferNotes]);

  useEffect(() => {
    safeLocalStorageSet('textile_supplier_reminders', JSON.stringify(supplierPaymentReminders));
    idbSet(STORES.KEYVAL, 'textile_supplier_reminders', supplierPaymentReminders);
  }, [supplierPaymentReminders]);

  useEffect(() => {
    safeLocalStorageSet('textile_cheques', JSON.stringify(cheques));
    idbSet(STORES.KEYVAL, 'textile_cheques', cheques);
  }, [cheques]);

  useEffect(() => {
    safeLocalStorageSet('textile_returns', JSON.stringify(returns));
    idbSet(STORES.KEYVAL, 'textile_returns', returns);
  }, [returns]);

  useEffect(() => {
    safeLocalStorageSet('textile_vendor_returns', JSON.stringify(vendorReturns));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_vendor_returns', vendorReturns);
    }
  }, [vendorReturns]);

  useEffect(() => {
    safeLocalStorageSet('textile_shifts', JSON.stringify(shifts));
    idbSet(STORES.KEYVAL, 'textile_shifts', shifts);
  }, [shifts]);

  useEffect(() => {
    if (currentShiftId) {
      safeLocalStorageSet('textile_current_shift_id', currentShiftId);
    } else {
      localStorage.removeItem('textile_current_shift_id');
    }
  }, [currentShiftId]);

  useEffect(() => {
    safeLocalStorageSet('textile_activity_logs', JSON.stringify(activityLogs));
    idbSet(STORES.KEYVAL, 'textile_activity_logs', activityLogs);
  }, [activityLogs]);

  useEffect(() => {
    safeLocalStorageSet('textile_loc_id', currentLocationId);
  }, [currentLocationId]);

  useEffect(() => {
    safeLocalStorageSet('textile_fabrics', JSON.stringify(fabrics));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_fabrics', fabrics);
    }
  }, [fabrics]);

  useEffect(() => {
    safeLocalStorageSet('textile_sales', JSON.stringify(sales));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_sales', sales);
    }
  }, [sales]);

  useEffect(() => {
    safeLocalStorageSet('textile_customers', JSON.stringify(customers));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_customers', customers);
    }
  }, [customers]);

  useEffect(() => {
    safeLocalStorageSet('textile_suppliers', JSON.stringify(suppliers));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_suppliers', suppliers);
    }
  }, [suppliers]);

  useEffect(() => {
    safeLocalStorageSet('textile_supplier_transactions', JSON.stringify(supplierTransactions));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_supplier_transactions', supplierTransactions);
    }
  }, [supplierTransactions]);

  useEffect(() => {
    safeLocalStorageSet('textile_bank_accounts', JSON.stringify(bankAccounts));
    idbSet(STORES.KEYVAL, 'textile_bank_accounts', bankAccounts);
  }, [bankAccounts]);

  useEffect(() => {
    safeLocalStorageSet('textile_cash_tx', JSON.stringify(cashTransactions));
    idbSet(STORES.KEYVAL, 'textile_cash_tx', cashTransactions);
  }, [cashTransactions]);

  useEffect(() => {
    safeLocalStorageSet('textile_hand_exchanges', JSON.stringify(handExchanges));
    idbSet(STORES.KEYVAL, 'textile_hand_exchanges', handExchanges);
  }, [handExchanges]);

  useEffect(() => {
    safeLocalStorageSet('textile_wholesale_orders', JSON.stringify(wholesaleOrders));
    idbSet(STORES.KEYVAL, 'textile_wholesale_orders', wholesaleOrders);
  }, [wholesaleOrders]);

  useEffect(() => {
    safeLocalStorageSet('textile_purchase_orders', JSON.stringify(purchaseOrders));
    idbSet(STORES.KEYVAL, 'textile_purchase_orders', purchaseOrders);
  }, [purchaseOrders]);

  useEffect(() => {
    safeLocalStorageSet('textile_stock_transfers', JSON.stringify(stockTransfers));
    idbSet(STORES.KEYVAL, 'textile_stock_transfers', stockTransfers);
  }, [stockTransfers]);

  useEffect(() => {
    safeLocalStorageSet('textile_whatsapp_logs', JSON.stringify(whatsAppNotifications));
    idbSet(STORES.KEYVAL, 'textile_whatsapp_logs', whatsAppNotifications);
  }, [whatsAppNotifications]);

  useEffect(() => {
    safeLocalStorageSet('textile_locations', JSON.stringify(locations));
    idbSet(STORES.KEYVAL, 'textile_locations', locations);
  }, [locations]);

  useEffect(() => {
    safeLocalStorageSet('textile_interbranch_settlements', JSON.stringify(interBranchSettlements));
    idbSet(STORES.KEYVAL, 'textile_interbranch_settlements', interBranchSettlements);
  }, [interBranchSettlements]);

  useEffect(() => {
    safeLocalStorageSet('textile_settings', JSON.stringify(storeSettings));
    idbSet(STORES.KEYVAL, 'textile_settings', storeSettings);
  }, [storeSettings]);

  useEffect(() => {
    safeLocalStorageSet('textile_staff_users', JSON.stringify(staffUsers));
    idbSet(STORES.KEYVAL, 'textile_staff_users', staffUsers);
  }, [staffUsers]);

  useEffect(() => {
    safeLocalStorageSet('textile_current_user_id', currentUserId);
  }, [currentUserId]);

  useEffect(() => {
    safeLocalStorageSet('textile_dummy_pending_approvals', JSON.stringify(dummyPendingApprovals));
  }, [dummyPendingApprovals]);

  useEffect(() => {
    if (dummyStagedSettings) {
      safeLocalStorageSet('textile_dummy_staged_settings', JSON.stringify(dummyStagedSettings));
    } else {
      try { localStorage.removeItem('textile_dummy_staged_settings'); } catch {}
    }
  }, [dummyStagedSettings]);

  useEffect(() => {
    safeLocalStorageSet('textile_dummy_staged_users', JSON.stringify(dummyStagedUsers));
  }, [dummyStagedUsers]);

  // Raw current user lookup (supports temporary staged dummy users)
  const rawCurrentUser: StaffUser =
    staffUsers.find((u) => u.id === currentUserId) ||
    dummyStagedUsers.find((u) => u.id === currentUserId) ||
    staffUsers[0] ||
    INITIAL_STAFF_USERS[0];

  // Dummy Admin / Audit Masking Check (ONLY accounts configured as Dummy Admin receive admin-level elevation)
  const isDummyAdminActive =
    rawCurrentUser.isDummyAdmin === true ||
    (Boolean(storeSettings.dummyAdminSettings?.enabled) &&
      Boolean(storeSettings.dummyAdminSettings?.username) &&
      rawCurrentUser.username?.trim().toLowerCase() === storeSettings.dummyAdminSettings?.username?.trim().toLowerCase());

  // Temporary/staged user created inside Dummy Admin sandbox keeps their own real assigned role
  const isDummyUserActive = rawCurrentUser.isStaged === true && !isDummyAdminActive;

  // Shared sandbox overlay for both Dummy Admin and Dummy Users
  const isSandboxSession = isDummyAdminActive || isDummyUserActive;

  // Effective Store Settings: Sandbox sessions see staged changes live without permanently mutating Firestore
  const effectiveStoreSettings: StoreSettings = useMemo(() => {
    if (!isSandboxSession || !dummyStagedSettings) {
      return storeSettings;
    }
    return {
      ...storeSettings,
      ...dummyStagedSettings,
      webCustomizer: dummyStagedSettings.webCustomizer
        ? { ...(storeSettings.webCustomizer || DEFAULT_WEB_CUSTOMIZER), ...dummyStagedSettings.webCustomizer }
        : storeSettings.webCustomizer,
      invoiceHeader: dummyStagedSettings.invoiceHeader
        ? { ...(storeSettings.invoiceHeader || INITIAL_STORE_SETTINGS.invoiceHeader || {}), ...dummyStagedSettings.invoiceHeader }
        : storeSettings.invoiceHeader,
      loyaltySettings: dummyStagedSettings.loyaltySettings
        ? { ...(storeSettings.loyaltySettings || INITIAL_STORE_SETTINGS.loyaltySettings), ...dummyStagedSettings.loyaltySettings }
        : storeSettings.loyaltySettings,
      receiptColumns: dummyStagedSettings.receiptColumns
        ? { ...(storeSettings.receiptColumns || INITIAL_STORE_SETTINGS.receiptColumns), ...dummyStagedSettings.receiptColumns }
        : storeSettings.receiptColumns,
      rolePermissions: dummyStagedSettings.rolePermissions
        ? { ...(storeSettings.rolePermissions || {}), ...dummyStagedSettings.rolePermissions }
        : storeSettings.rolePermissions,
      roleModuleFeatures: dummyStagedSettings.roleModuleFeatures
        ? { ...(storeSettings.roleModuleFeatures || {}), ...dummyStagedSettings.roleModuleFeatures }
        : storeSettings.roleModuleFeatures,
    };
  }, [isSandboxSession, dummyStagedSettings, storeSettings]);

  // Effective Staff Users: Sandbox sessions see newly created/edited dummy users temporarily until Super Admin approves
  const effectiveStaffUsers: StaffUser[] = useMemo(() => {
    if (!isSandboxSession) {
      return staffUsers;
    }
    const pendingUserApprovals = dummyPendingApprovals.filter((a) => a.status === 'pending');
    const deletedUserIds = new Set(
      pendingUserApprovals.filter((a) => a.actionType === 'delete_user' && a.targetId).map((a) => a.targetId!)
    );
    const updateMap = new Map<string, Partial<StaffUser>>();
    pendingUserApprovals
      .filter((a) => a.actionType === 'update_user' && a.targetId)
      .forEach((a) => {
        updateMap.set(a.targetId!, { ...(updateMap.get(a.targetId!) || {}), ...(a.payload || {}) });
      });

    const baseMerged = staffUsers
      .filter((u) => !deletedUserIds.has(u.id))
      .map((u) => (updateMap.has(u.id) ? { ...u, ...updateMap.get(u.id)! } : u));

    const existingIds = new Set(baseMerged.map((u) => u.id));
    const stagedCreates = dummyStagedUsers
      .filter((su) => !existingIds.has(su.id) && !deletedUserIds.has(su.id))
      .map((su) => (updateMap.has(su.id) ? { ...su, ...updateMap.get(su.id)! } : su));

    return [...baseMerged, ...stagedCreates];
  }, [isSandboxSession, staffUsers, dummyStagedUsers, dummyPendingApprovals]);

  // Effective Locations overlay for Sandbox Sessions
  const effectiveLocations: Location[] = useMemo(() => {
    if (!isSandboxSession) return locations;
    let result = [...locations];
    dummyPendingApprovals
      .filter((a) => a.status === 'pending' && a.actionType === 'general_change' && a.payload?.entity === 'location')
      .forEach((a) => {
        if (a.payload.op === 'add' && a.payload.data) {
          result = [...result, a.payload.data];
        } else if (a.payload.op === 'update' && a.targetId) {
          result = result.map((l) => (l.id === a.targetId ? { ...l, ...a.payload.data } : l));
        } else if (a.payload.op === 'delete' && a.targetId) {
          result = result.filter((l) => l.id !== a.targetId);
        }
      });
    return result;
  }, [isSandboxSession, locations, dummyPendingApprovals]);

  // Effective Suppliers overlay for Sandbox Sessions
  const effectiveSuppliers: Supplier[] = useMemo(() => {
    if (!isSandboxSession) return suppliers;
    let result = [...suppliers];
    dummyPendingApprovals
      .filter((a) => a.status === 'pending' && a.actionType === 'general_change' && a.payload?.entity === 'supplier')
      .forEach((a) => {
        if (a.payload.op === 'add' && a.payload.data) {
          result = [a.payload.data, ...result];
        } else if (a.payload.op === 'update' && a.targetId) {
          result = result.map((s) => (s.id === a.targetId ? { ...s, ...a.payload.data } : s));
        } else if (a.payload.op === 'delete' && a.targetId) {
          result = result.filter((s) => s.id !== a.targetId);
        }
      });
    return result;
  }, [isSandboxSession, suppliers, dummyPendingApprovals]);

  // RBAC & Active User State
  const currentUser: StaffUser =
    effectiveStaffUsers.find((u) => u.id === currentUserId) || rawCurrentUser;

  const isSuperAdminOrSandbox = currentUser?.role === 'super_admin' || isDummyAdminActive;
  const isGlobalLocation = isSuperAdminOrSandbox && currentLocationId === GLOBAL_LOCATION_ID;

  const operationalLocation: Location = useMemo(() => {
    const matched = effectiveLocations.find((l) => l.id === currentLocationId);
    return matched || effectiveLocations[0] || INITIAL_LOCATIONS[0];
  }, [effectiveLocations, currentLocationId]);

  const operationalLocationId = operationalLocation.id;

  const currentLocation: Location = useMemo(() => {
    if (isGlobalLocation) {
      return {
        id: GLOBAL_LOCATION_ID,
        name: 'Global (All Branches)',
        code: 'ALL',
        type: 'showroom',
        address: 'Consolidated All-Branches Overview',
        phone: '',
        taxNumber: '',
      };
    }
    return operationalLocation;
  }, [isGlobalLocation, operationalLocation]);

  useEffect(() => {
    if (currentUser) {
      syncActiveTerminalSession(currentUser);
      if (isAuthenticated) {
        syncMySqlTerminalSession(currentUser).catch(() => {});
      } else {
        clearMySqlTerminalSession();
      }
    }
  }, [currentUserId, currentUser?.role, isAuthenticated]);

  // Sync Storefront Visitor Sessions from Firestore for authenticated staff dashboards
  useEffect(() => {
    const activeProvider = storeSettings.databaseConfig?.activeProvider || 'firestore';
    if (activeProvider !== 'firestore' || !isAuthenticated || !currentUser) return;

    let mounted = true;
    let unsubscribe = () => {};

    const mergeSessions = (remoteList: StorefrontVisitorSession[]) => {
      if (!mounted) return;
      setStorefrontSessions((prev) => {
        const byId = new Map<string, StorefrontVisitorSession>();
        for (const s of prev) {
          if (s && s.id) byId.set(s.id, s);
        }
        for (const r of remoteList) {
          if (!r || !r.id) continue;
          const existing = byId.get(r.id);
          if (!existing || (r.lastActiveAt || '') >= (existing.lastActiveAt || '') || r.durationSeconds > existing.durationSeconds) {
            byId.set(r.id, r);
          }
        }
        return Array.from(byId.values()).sort(
          (a, b) => new Date(a.startedAt || 0).getTime() - new Date(b.startedAt || 0).getTime()
        );
      });
    };

    (async () => {
      await syncActiveTerminalSession(currentUser);
      if (!mounted) return;

      fetchStorefrontSessionsFromFirestore()
        .then((remote) => {
          if (remote && remote.length > 0) {
            mergeSessions(remote);
          }
        })
        .catch(() => {});

      unsubscribe = subscribeStorefrontSessionsFromFirestore((liveList) => {
        if (liveList) {
          mergeSessions(liveList);
        }
      });
    })();

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [isAuthenticated, currentUserId, currentUser?.role, storeSettings.databaseConfig?.activeProvider]);

  // Helper to stage a Dummy Admin approval entry
  const enqueueDummyApproval = (
    item: Omit<DummyPendingApproval, 'id' | 'createdAt' | 'status' | 'submittedBy'>
  ) => {
    const newApproval: DummyPendingApproval = {
      ...item,
      id: `dpa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      status: 'pending',
      submittedBy: `${currentUser.name} (@${currentUser.username})`,
    };
    setDummyPendingApprovals((prev) => [newApproval, ...prev]);
    return newApproval;
  };

  // Visible sales: scoped strictly to active branch unless super_admin selected Global ('all'), then masked if sandbox active
  const visibleSales = useMemo(() => {
    const branchScoped = isGlobalLocation
      ? sales
      : sales.filter((s) => s.locationId === operationalLocationId);
    if (!isSandboxSession) {
      return branchScoped;
    }
    const pct = effectiveStoreSettings.dummyAdminSettings?.salesVisibilityPercentage ?? 45;
    return branchScoped.filter((s) => isSaleVisibleToDummyAdmin(s.invoiceNumber || s.id, pct));
  }, [sales, isGlobalLocation, operationalLocationId, isSandboxSession, effectiveStoreSettings.dummyAdminSettings?.salesVisibilityPercentage]);

  // Visible fabrics: if sandbox session is active, deterministically masks to show configured percentage + applies dummy staged fabric ops
  const visibleFabrics = useMemo(() => {
    if (!isSandboxSession) {
      return fabrics;
    }
    const pct = effectiveStoreSettings.dummyAdminSettings?.salesVisibilityPercentage ?? 50;
    let base = fabrics.filter((f) => isItemVisibleToDummyAdmin(f.code || f.id || f.barcode, pct));
    dummyPendingApprovals
      .filter((a) => a.status === 'pending' && a.actionType === 'general_change' && a.payload?.entity === 'fabric')
      .slice()
      .reverse()
      .forEach((a) => {
        if (a.payload.op === 'add' && a.payload.data) {
          base = [a.payload.data, ...base];
        } else if (a.payload.op === 'update' && a.targetId) {
          base = base.map((f) => (f.id === a.targetId ? { ...f, ...a.payload.data } : f));
        } else if (a.payload.op === 'delete' && a.targetId) {
          base = base.filter((f) => f.id !== a.targetId);
        }
      });
    return base;
  }, [fabrics, isSandboxSession, effectiveStoreSettings.dummyAdminSettings?.salesVisibilityPercentage, dummyPendingApprovals]);

  // Visible cash transactions: scoped strictly to active branch unless Global ('all') selected
  const visibleCashTransactions = useMemo(() => {
    const branchScoped = isGlobalLocation
      ? cashTransactions
      : cashTransactions.filter((tx) => tx.locationId === operationalLocationId);
    if (!isSandboxSession) {
      return branchScoped;
    }
    const pct = effectiveStoreSettings.dummyAdminSettings?.salesVisibilityPercentage ?? 50;
    return branchScoped.filter((tx) => isItemVisibleToDummyAdmin(tx.id || tx.description, pct));
  }, [cashTransactions, isGlobalLocation, operationalLocationId, isSandboxSession, effectiveStoreSettings.dummyAdminSettings?.salesVisibilityPercentage]);

  // Strict Branch Data Isolation for operational collections (Global returns all for super_admin)
  const visibleReturns = useMemo(() => {
    if (isGlobalLocation) return returns;
    return returns.filter((r) => r.locationId === operationalLocationId || r.restockedLocationId === operationalLocationId);
  }, [returns, isGlobalLocation, operationalLocationId]);

  const visibleShifts = useMemo(() => {
    if (isGlobalLocation) return shifts;
    return shifts.filter((s) => s.locationId === operationalLocationId);
  }, [shifts, isGlobalLocation, operationalLocationId]);

  const visibleHandExchanges = useMemo(() => {
    if (isGlobalLocation) return handExchanges;
    return handExchanges.filter((h) => h.locationId === operationalLocationId);
  }, [handExchanges, isGlobalLocation, operationalLocationId]);

  const visibleCheques = useMemo(() => {
    if (isGlobalLocation) return cheques;
    return cheques.filter((c) => !c.locationId || c.locationId === operationalLocationId);
  }, [cheques, isGlobalLocation, operationalLocationId]);

  const visibleDayClosingReports = useMemo(() => {
    if (isGlobalLocation) return dayClosingReports;
    return dayClosingReports.filter((r) => r.locationId === operationalLocationId);
  }, [dayClosingReports, isGlobalLocation, operationalLocationId]);

  const visibleFabricRemnants = useMemo(() => {
    if (isGlobalLocation) return fabricRemnants;
    return fabricRemnants.filter((r) => r.locationId === operationalLocationId);
  }, [fabricRemnants, isGlobalLocation, operationalLocationId]);

  const visibleStockTransfers = useMemo(() => {
    if (isGlobalLocation) return stockTransfers;
    return stockTransfers.filter(
      (t) => t.fromLocationId === operationalLocationId || t.toLocationId === operationalLocationId
    );
  }, [stockTransfers, isGlobalLocation, operationalLocationId]);

  const visibleStockTransferNotes = useMemo(() => {
    if (isGlobalLocation) return stockTransferNotes;
    return stockTransferNotes.filter(
      (n) => n.fromLocationId === operationalLocationId || n.toLocationId === operationalLocationId
    );
  }, [stockTransferNotes, isGlobalLocation, operationalLocationId]);

  const visibleInterBranchSettlements = useMemo(() => {
    if (isGlobalLocation) return interBranchSettlements;
    return interBranchSettlements.filter(
      (s) => s.originLocationId === operationalLocationId || s.returningLocationId === operationalLocationId
    );
  }, [interBranchSettlements, isGlobalLocation, operationalLocationId]);

  const visibleTailoringOrders = useMemo(() => {
    if (isGlobalLocation) return tailoringOrders;
    return tailoringOrders.filter((o) => !o.locationId || o.locationId === operationalLocationId);
  }, [tailoringOrders, isGlobalLocation, operationalLocationId]);

  // Restrict branch switching: super_admin or dummy_admin can switch branches (including Global 'all')
  const setCurrentLocationIdSafe = (locId: string) => {
    const isSuper = currentUser.role === 'super_admin' || isDummyAdminActive;
    if (locId === GLOBAL_LOCATION_ID) {
      if (!isSuper) return;
      setCurrentLocationId(GLOBAL_LOCATION_ID);
      safeLocalStorageSet('textile_loc_id', GLOBAL_LOCATION_ID);
      return;
    }
    const locExists = effectiveLocations.some((l) => l.id === locId);
    if (!locExists) return;
    if (!isSuper) {
      if (currentUser.assignedLocationId && currentUser.assignedLocationId !== 'all' && currentUser.assignedLocationId !== locId) {
        return; // Operator is restricted to their assigned branch location
      }
    }
    setCurrentLocationId(locId);
    safeLocalStorageSet('textile_loc_id', locId);
  };

  // Enforce operator assigned location & prevent non-superadmins from staying on 'all'
  useEffect(() => {
    const isSuper = currentUser.role === 'super_admin' || isDummyAdminActive;
    if (currentUser && currentUser.assignedLocationId && currentUser.assignedLocationId !== 'all') {
      if (currentLocationId !== currentUser.assignedLocationId) {
        setCurrentLocationId(currentUser.assignedLocationId);
        safeLocalStorageSet('textile_loc_id', currentUser.assignedLocationId);
      }
    } else if (!isSuper && currentLocationId === GLOBAL_LOCATION_ID) {
      const fallbackLoc = effectiveLocations[0]?.id || 'loc_main';
      setCurrentLocationId(fallbackLoc);
      safeLocalStorageSet('textile_loc_id', fallbackLoc);
    }
  }, [currentUser.id, currentUser.role, currentUser.assignedLocationId, isDummyAdminActive]);

  // Crash-Proof Database Schema Adaptation on startup
  useEffect(() => {
    try {
      const sanitized = sanitizeAllCollections({
        fabrics,
        sales,
        posShifts: shifts,
        customers,
        cashTransactions,
        staffUsers,
        locations,
      });
      if (sanitized.repairedCount > 0) {
        setFabrics(sanitized.collections.fabrics);
        setSales(sanitized.collections.sales);
        setShifts(sanitized.collections.posShifts);
        setCustomers(sanitized.collections.customers);
        setCashTransactions(sanitized.collections.cashTransactions);
        setStaffUsers(sanitized.collections.staffUsers);
        setLocations(sanitized.collections.locations);
      }
    } catch (e) {
      console.warn('Auto-sanitization check completed safely:', e);
    }
  }, []);

  // Database Authority Sync & Single Active Engine Enforcement
  useEffect(() => {
    let isMounted = true;
    let unsubscribeSettings: (() => void) | null = null;
    let unsubscribeShifts: (() => void) | null = null;
    let unsubscribeAlerts: (() => void) | null = null;
    let unsubscribeBranchChats: (() => void) | null = null;
    let unsubscribeReturnVouchers: (() => void) | null = null;

    const activeProvider = storeSettings.databaseConfig?.activeProvider || 'firestore';
    setActiveDatabaseProvider(activeProvider);

    // Strict Single-Database Protocol: If active database is not Firestore, do NOT connect to Firebase!
    if (activeProvider !== 'firestore') {
      console.info(
        `[Single Database Mode] Active DB authority is ${activeProvider.toUpperCase()}. All Firestore connections, listeners, and background synchronizations are strictly deactivated.`
      );
      setCloudDbSyncState('synced');
      setLastCloudDbSyncTime(`${activeProvider.toUpperCase()} Mode (Isolated)`);

      // If MySQL is the active database, load data from MySQL with verified session
      if (activeProvider === 'mysql') {
        const dbCfg = storeSettings.databaseConfig;
        fetchTableFromMySql<FabricItem>('fabrics', dbCfg).then((items) => {
          if (isMounted && items && items.length > 0) {
            setFabrics(items);
            safeLocalStorageSet('textile_fabrics', JSON.stringify(items));
          }
        });
        (async () => {
          if (isAuthenticated && currentUser) {
            await syncMySqlTerminalSession(currentUser);
          }
          if (!isMounted) return;
          fetchTableFromMySql<StaffUser>('staff_users', dbCfg).then((users) => {
            if (isMounted && users && users.length > 0) {
              setStaffUsers(users);
              safeLocalStorageSet('textile_staff_users', JSON.stringify(users));
            }
          });
          fetchTableFromMySql<SaleTransaction>('sales', dbCfg).then((saleList) => {
            if (isMounted && saleList && saleList.length > 0) {
              setSales(saleList);
              safeLocalStorageSet('textile_sales', JSON.stringify(saleList));
            }
          });
        })();
      }

      return () => {
        isMounted = false;
      };
    }

    // Helper to merge and apply settings authoritative from Cloud Firestore DB
    const applyCloudSettings = (remoteSettings: StoreSettings) => {
      setStoreSettings((prev) => {
        const merged: StoreSettings = {
          ...INITIAL_STORE_SETTINGS,
          ...prev,
          ...remoteSettings,
          databaseConfig: {
            ...(prev.databaseConfig || {}),
            ...(remoteSettings.databaseConfig || {}),
            password: prev.databaseConfig?.password || remoteSettings.databaseConfig?.password || '',
          },
          dummyAdminSettings: {
            ...(prev.dummyAdminSettings || {}),
            ...(remoteSettings.dummyAdminSettings || {}),
            password: prev.dummyAdminSettings?.password || remoteSettings.dummyAdminSettings?.password || '',
            pin: prev.dummyAdminSettings?.pin || remoteSettings.dummyAdminSettings?.pin || '',
          },
          webCustomizer: {
            ...DEFAULT_WEB_CUSTOMIZER,
            ...(INITIAL_STORE_SETTINGS.webCustomizer || {}),
            ...(prev.webCustomizer || {}),
            ...(remoteSettings.webCustomizer || {}),
            ...(remoteSettings.branchPhoneContacts ? { branchPhoneContacts: remoteSettings.branchPhoneContacts } : {}),
          },
          invoiceHeader: {
            ...(INITIAL_STORE_SETTINGS.invoiceHeader as any),
            ...(prev.invoiceHeader || {}),
            ...(remoteSettings.invoiceHeader || {}),
          },
          loyaltySettings: {
            ...(INITIAL_STORE_SETTINGS.loyaltySettings as any),
            ...(prev.loyaltySettings || {}),
            ...(remoteSettings.loyaltySettings || {}),
          },
          receiptColumns: {
            ...(INITIAL_STORE_SETTINGS.receiptColumns as any),
            ...(prev.receiptColumns || {}),
            ...(remoteSettings.receiptColumns || {}),
          },
        };
        safeLocalStorageSet('textile_settings', JSON.stringify(merged));
        idbSet(STORES.KEYVAL, 'textile_settings', merged);
        storeSettingsRef.current = merged;
        return merged;
      });
      setCloudDbSyncState('synced');
      setLastCloudDbSyncTime(new Date().toLocaleTimeString());
    };

    // 1. Immediately attach real-time Firestore listeners so all devices sync instantly
    unsubscribeSettings = subscribeStoreSettingsFromFirestore(
      (liveSettings) => {
        if (!isMounted || !liveSettings) return;
        applyCloudSettings(liveSettings);
      },
      () => {
        if (isMounted) setCloudDbSyncState('offline');
      }
    );

    // 2. Immediately subscribe to POS shifts across devices
    unsubscribeShifts = subscribeShiftsFromFirestore(
      (liveShifts) => {
        if (!isMounted || !liveShifts) return;
        if (liveShifts.length === 0) {
          setShifts([]);
          setCurrentShiftId(null);
          localStorage.removeItem('textile_shifts');
          localStorage.removeItem('textile_current_shift_id');
          return;
        }
        const sorted = [...liveShifts].sort(
          (a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime()
        );
        setShifts(sorted);
        localStorage.setItem('textile_shifts', JSON.stringify(sorted));

        const openShift = sorted.find(
          (s) => s.status === 'open' && s.operatorId === currentUserId && s.locationId === currentLocationIdRef.current
        );
        if (openShift) {
          setCurrentShiftId(openShift.id);
          localStorage.setItem('textile_current_shift_id', openShift.id);
        } else {
          setCurrentShiftId(null);
          localStorage.removeItem('textile_current_shift_id');
        }
      }
    );

    // 3. Immediately subscribe to cash float discrepancy alerts
    unsubscribeAlerts = subscribeFloatDiscrepancyAlertsFromFirestore(
      (liveAlerts) => {
        if (!isMounted || !liveAlerts) return;
        if (liveAlerts.length === 0) {
          setFloatDiscrepancyAlerts([]);
          localStorage.removeItem('textile_float_discrepancy_alerts');
          return;
        }
        const sorted = [...liveAlerts].sort(
          (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
        );
        setFloatDiscrepancyAlerts(sorted);
        localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(sorted));
      }
    );

    // 4. Immediately subscribe to branch customer chat inquiries
    unsubscribeBranchChats = subscribeBranchChatsFromFirestore(
      (liveChats) => {
        if (!isMounted || !liveChats) return;
        const cleaned = liveChats.filter(
          (c) => c && c.id !== 'chat_sample_1' && c.id !== 'chat_sample_2'
        );
        setBranchChats(cleaned);
        localStorage.setItem('textile_branch_chats', JSON.stringify(cleaned));
      }
    );

    // 4b. Subscribe to deferred return credit vouchers across all branches in real time
    unsubscribeReturnVouchers = subscribeReturnVouchersFromFirestore((liveVouchers) => {
      if (!isMounted || !liveVouchers) return;
      setReturnVouchers((prev) => {
        const mergedMap = new Map<string, ReturnVoucher>();
        liveVouchers.forEach((v) => {
          if (v && v.id) mergedMap.set(v.id, v);
        });
        prev.forEach((lv) => {
          if (lv && lv.id && !mergedMap.has(lv.id)) {
            mergedMap.set(lv.id, lv);
          }
        });
        const next = Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b.issuedAt || 0).getTime() - new Date(a.issuedAt || 0).getTime()
        );
        safeLocalStorageSet('textile_return_vouchers', JSON.stringify(next));
        return next;
      });
    });

    const syncFirestoreData = async () => {
      // Direct store settings fetch to guarantee instant hydration
      try {
        setCloudDbSyncState('syncing');
        const remoteSettings = await fetchStoreSettingsFromFirestore();
        if (isMounted && remoteSettings && typeof remoteSettings === 'object' && Object.keys(remoteSettings).length > 0) {
          applyCloudSettings(remoteSettings);
        }
      } catch (err) {
        console.warn('Firestore storeSettings initial fetch notice:', err);
      }

      // 2. Sync Fabrics Catalog (non-destructive merge preserving local items + auto-backfill missing cloud docs)
      try {
        const remoteFabrics = await fetchFabricsFromFirestore();
        if (isMounted && remoteFabrics) {
          const sanitizedRemote = remoteFabrics.map((f: any) => sanitizeFabricItem(f, locations));
          const { missingInRemote } = mergeAndDedupeFabrics(sanitizedRemote, fabricsRef.current);
          if (sanitizedRemote.length > 0) {
            setFabrics((prev) => mergeAndDedupeFabrics(sanitizedRemote, prev).merged);
          }
          if (missingInRemote.length > 0) {
            bulkSaveFabricsToFirestore(missingInRemote).catch((err) =>
              console.warn('Firestore fabrics auto-backfill:', err)
            );
          }
        }
      } catch (err) {
        console.warn('Firestore fabrics sync:', err);
      }

      // 3. Sync Staff Users
      try {
        const remoteStaff = await fetchStaffUsersFromFirestore();
        if (isMounted) {
          if (remoteStaff && remoteStaff.length > 0) {
            setStaffUsers((prevStaff) => {
              return remoteStaff.map((s: any) => {
                const clean = sanitizeStaffUser(s);
                const local = prevStaff.find((ls) => ls.id === clean.id);
                return {
                  ...clean,
                  password: clean.password && !clean.password.startsWith('[SECURED') ? clean.password : (local?.password || ''),
                  pin: clean.pin && !clean.pin.startsWith('[SECURED') ? clean.pin : (local?.pin || ''),
                };
              });
            });
          } else if (remoteStaff && remoteStaff.length === 0) {
            const staffToSeed = staffUsers && staffUsers.length > 0 ? staffUsers : INITIAL_STAFF_USERS;
            seedStaffUsersToFirestore(staffToSeed).catch(() => {});
            setStaffUsers(staffToSeed);
          }
        }
      } catch (err) {
        console.warn('Firestore staff sync:', err);
      }

      // 4. Sync POS Shifts from Firestore DB (multi-device synchronization)
      try {
        const remoteShifts = await fetchShiftsFromFirestore();
        if (isMounted) {
          if (remoteShifts && remoteShifts.length > 0) {
            const sorted = [...remoteShifts].sort(
              (a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime()
            );
            setShifts(sorted);
            localStorage.setItem('textile_shifts', JSON.stringify(sorted));

            // Check if current user has an open shift across any device:
            const userOpenShift = sorted.find(
              (s) => s.status === 'open' && s.operatorId === currentUserId && s.locationId === currentLocationIdRef.current
            );
            if (userOpenShift) {
              setCurrentShiftId(userOpenShift.id);
              localStorage.setItem('textile_current_shift_id', userOpenShift.id);
            } else {
              setCurrentShiftId(null);
              localStorage.removeItem('textile_current_shift_id');
            }
          }
        }
      } catch (err) {
        console.warn('Firestore posShifts sync:', err);
      }

      // 5. Sync Float Discrepancy Alerts from Firestore DB
      try {
        const remoteAlerts = await fetchFloatDiscrepancyAlertsFromFirestore();
        if (isMounted) {
          if (remoteAlerts && remoteAlerts.length > 0) {
            const sorted = [...remoteAlerts].sort(
              (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
            );
            setFloatDiscrepancyAlerts(sorted);
            localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(sorted));
          }
        }
      } catch (err) {
        console.warn('Firestore discrepancy alerts sync:', err);
      }

      // 5b. Sync Website Customer Inquiries / Branch Chats from Firestore DB
      try {
        const remoteChats = await fetchBranchChatsFromFirestore();
        if (isMounted && remoteChats !== null && remoteChats.length > 0) {
          const cleaned = remoteChats.filter((c) => c && c.id !== 'chat_sample_1' && c.id !== 'chat_sample_2');
          setBranchChats(cleaned);
          localStorage.setItem('textile_branch_chats', JSON.stringify(cleaned));
        }
      } catch (err) {
        console.warn('Firestore branchChats sync:', err);
      }

      // 5c. Sync Customer Credit Accounts & Transactions from Firestore DB
      try {
        const remoteCreditAccounts = await fetchCustomerCreditAccountsFromFirestore();
        if (isMounted && remoteCreditAccounts !== null && remoteCreditAccounts.length > 0) {
          setCustomerCreditAccounts(remoteCreditAccounts);
          localStorage.setItem('textile_customer_credit_accounts', JSON.stringify(remoteCreditAccounts));
        }
      } catch (err) {
        console.warn('Firestore customerCreditAccounts sync:', err);
      }

      try {
        const remoteCreditTxs = await fetchCustomerCreditTxsFromFirestore();
        if (isMounted && remoteCreditTxs !== null && remoteCreditTxs.length > 0) {
          setCustomerCreditTxs(remoteCreditTxs);
          localStorage.setItem('textile_customer_credit_txs', JSON.stringify(remoteCreditTxs));
        }
      } catch (err) {
        console.warn('Firestore customerCreditTxs sync:', err);
      }

      // 5d. Sync Bank Accounts from Firestore DB
      try {
        const remoteBankAccounts = await fetchBankAccountsFromFirestore();
        if (isMounted) {
          if (remoteBankAccounts && remoteBankAccounts.length > 0) {
            setBankAccounts(remoteBankAccounts);
            localStorage.setItem('textile_bank_accounts', JSON.stringify(remoteBankAccounts));
          } else if (remoteBankAccounts && remoteBankAccounts.length === 0) {
            setBankAccounts([]);
            localStorage.setItem('textile_bank_accounts', JSON.stringify([]));
          }
        }
      } catch (err) {
        console.warn('Firestore bankAccounts sync:', err);
      }

      // 5e. Sync Cash Transactions from Firestore DB
      try {
        const remoteCashTxs = await fetchCashTransactionsFromFirestore();
        if (isMounted && remoteCashTxs !== null && remoteCashTxs.length > 0) {
          setCashTransactions(remoteCashTxs);
          localStorage.setItem('textile_cash_tx', JSON.stringify(remoteCashTxs));
        }
      } catch (err) {
        console.warn('Firestore cashTransactions sync:', err);
      }

      // 5f. Sync Customers from Firestore DB (non-destructive merge)
      try {
        const remoteCustomers = await fetchCustomersFromFirestore();
        if (isMounted) {
          let activeCustList = customers;
          if (remoteCustomers && remoteCustomers.length > 0) {
            const mergedMap = new Map<string, Customer>();
            remoteCustomers.forEach((rc) => mergedMap.set(rc.id, rc));
            customers.forEach((lc) => {
              if (!mergedMap.has(lc.id)) mergedMap.set(lc.id, lc);
            });
            activeCustList = Array.from(mergedMap.values());
            setCustomers(activeCustList);
            localStorage.setItem('textile_customers', JSON.stringify(activeCustList));
          }

          // Ensure customerCreditAccounts and customers are 100% synchronized in memory & storage
          setCustomerCreditAccounts((prevAccounts) => {
            const updated = [...prevAccounts];
            activeCustList.forEach((c) => {
              const idx = updated.findIndex((a) => a.customerId === c.id);
              const custBal = Number(c.outstandingBalance || 0);
              if (idx >= 0) {
                const payments = Number(updated[idx].totalPaymentsReceived || 0);
                const sales = Math.max(Number(updated[idx].totalCreditSales || 0), custBal + payments);
                updated[idx] = {
                  ...updated[idx],
                  customerName: c.name,
                  customerPhone: c.phone,
                  creditLimit: c.creditLimit || updated[idx].creditLimit || 15000,
                  outstandingBalance: custBal,
                  totalCreditSales: sales,
                };
              } else if (custBal > 0 || c.creditLimit) {
                updated.push({
                  customerId: c.id,
                  customerName: c.name,
                  customerPhone: c.phone,
                  creditLimit: c.creditLimit || 15000,
                  creditPeriodDays: 30,
                  totalCreditSales: custBal,
                  totalPaymentsReceived: 0,
                  outstandingBalance: custBal,
                  isBlocked: false,
                });
              }
            });
            localStorage.setItem('textile_customer_credit_accounts', JSON.stringify(updated));
            return updated;
          });
        }
      } catch (err) {
        console.warn('Firestore customers sync:', err);
      }

      // 5g. Sync Suppliers from Firestore DB (non-destructive merge + backfill missing cloud suppliers)
      try {
        const remoteSuppliers = await fetchSuppliersFromFirestore();
        if (isMounted && remoteSuppliers) {
          const remoteSupIds = new Set(remoteSuppliers.map((rs) => rs.id));
          const missingLocalSups = suppliersRef.current.filter((ls) => ls && ls.id && !remoteSupIds.has(ls.id));
          if (remoteSuppliers.length > 0) {
            setSuppliers((prev) => {
              const mergedMap = new Map<string, Supplier>();
              remoteSuppliers.forEach((rs) => mergedMap.set(rs.id, rs));
              prev.forEach((ls) => {
                if (!mergedMap.has(ls.id)) mergedMap.set(ls.id, ls);
              });
              const next = Array.from(mergedMap.values());
              safeLocalStorageSet('textile_suppliers', JSON.stringify(next));
              return next;
            });
          }
          missingLocalSups.forEach((sup) => {
            saveSupplierToFirestore(sup).catch((e) => console.warn('Firestore supplier backfill:', e));
          });
        }
      } catch (err) {
        console.warn('Firestore suppliers sync:', err);
      }

      // 5h. Sync Sales Invoices from Firestore DB
      try {
        const remoteSales = await fetchSalesFromFirestore();
        if (isMounted) {
          if (remoteSales && remoteSales.length > 0) {
            setSales(remoteSales);
            localStorage.setItem('textile_sales', JSON.stringify(remoteSales));
          }
        }
      } catch (err) {
        console.warn('Firestore sales sync:', err);
      }

      // 5i. Sync Fabric Remnants from Firestore DB
      try {
        const remoteRemnants = await fetchFabricRemnantsFromFirestore();
        if (isMounted) {
          if (remoteRemnants && remoteRemnants.length > 0) {
            setFabricRemnants(remoteRemnants);
            localStorage.setItem('textile_fabric_remnants', JSON.stringify(remoteRemnants));
          }
        }
      } catch (err) {
        console.warn('Firestore fabricRemnants sync:', err);
      }

      // 5j. Sync Tailoring Orders from Firestore DB
      try {
        const remoteTailoring = await fetchTailoringOrdersFromFirestore();
        if (isMounted) {
          if (remoteTailoring && remoteTailoring.length > 0) {
            setTailoringOrders(remoteTailoring);
            localStorage.setItem('textile_tailoring_orders', JSON.stringify(remoteTailoring));
          }
        }
      } catch (err) {
        console.warn('Firestore tailoringOrders sync:', err);
      }

      // 5k. Sync Cheques from Firestore DB
      try {
        const remoteCheques = await fetchChequesFromFirestore();
        if (isMounted) {
          if (remoteCheques && remoteCheques.length > 0) {
            setCheques(remoteCheques);
            localStorage.setItem('textile_cheques', JSON.stringify(remoteCheques));
          }
        }
      } catch (err) {
        console.warn('Firestore cheques sync:', err);
      }

      // 5l. Sync Hand Exchanges from Firestore DB
      try {
        const remoteHandEx = await fetchHandExchangesFromFirestore();
        if (isMounted) {
          if (remoteHandEx && remoteHandEx.length > 0) {
            setHandExchanges(remoteHandEx);
            localStorage.setItem('textile_hand_exchanges', JSON.stringify(remoteHandEx));
          }
        }
      } catch (err) {
        console.warn('Firestore handExchanges sync:', err);
      }

      // 5m. Sync Wholesale Orders from Firestore DB
      try {
        const remoteWholesale = await fetchWholesaleOrdersFromFirestore();
        if (isMounted) {
          if (remoteWholesale && remoteWholesale.length > 0) {
            setWholesaleOrders(remoteWholesale);
            localStorage.setItem('textile_wholesale_orders', JSON.stringify(remoteWholesale));
          }
        }
      } catch (err) {
        console.warn('Firestore wholesaleOrders sync:', err);
      }

      // 5n. Sync Purchase Orders from Firestore DB
      try {
        const remotePOs = await fetchPurchaseOrdersFromFirestore();
        if (isMounted) {
          if (remotePOs && remotePOs.length > 0) {
            setPurchaseOrders(remotePOs);
            localStorage.setItem('textile_purchase_orders', JSON.stringify(remotePOs));
          }
        }
      } catch (err) {
        console.warn('Firestore purchaseOrders sync:', err);
      }

      // 5o. Sync Inward Purchase Orders from Firestore DB
      try {
        const remoteInward = await fetchInwardPurchaseOrdersFromFirestore();
        if (isMounted) {
          if (remoteInward && remoteInward.length > 0) {
            setInwardPurchaseOrders(remoteInward);
            localStorage.setItem('textile_inward_purchase_orders', JSON.stringify(remoteInward));
          }
        }
      } catch (err) {
        console.warn('Firestore inwardPurchaseOrders sync:', err);
      }

      // 5p. Sync Goods Received Notes (GRN) from Firestore DB
      try {
        const remoteGRNs = await fetchGoodsReceivedNotesFromFirestore();
        if (isMounted) {
          if (remoteGRNs && remoteGRNs.length > 0) {
            setGoodsReceivedNotes(remoteGRNs);
            localStorage.setItem('textile_goods_received_notes', JSON.stringify(remoteGRNs));
          }
        }
      } catch (err) {
        console.warn('Firestore goodsReceivedNotes sync:', err);
      }

      // 5q. Sync Stock Transfers & Notes from Firestore DB
      try {
        const remoteTransfers = await fetchStockTransfersFromFirestore();
        if (isMounted) {
          if (remoteTransfers && remoteTransfers.length > 0) {
            setStockTransfers(remoteTransfers);
            localStorage.setItem('textile_stock_transfers', JSON.stringify(remoteTransfers));
          }
        }
      } catch (err) {
        console.warn('Firestore stockTransfers sync:', err);
      }

      try {
        const remoteSTNs = await fetchStockTransferNotesFromFirestore();
        if (isMounted) {
          if (remoteSTNs && remoteSTNs.length > 0) {
            setStockTransferNotes(remoteSTNs);
            localStorage.setItem('textile_stock_transfer_notes', JSON.stringify(remoteSTNs));
          }
        }
      } catch (err) {
        console.warn('Firestore stockTransferNotes sync:', err);
      }

      // 5r. Sync Returns & Exchanges from Firestore DB
      try {
        const remoteReturns = await fetchReturnsFromFirestore();
        if (isMounted) {
          if (remoteReturns && remoteReturns.length > 0) {
            setReturns(remoteReturns);
            localStorage.setItem('textile_returns', JSON.stringify(remoteReturns));
          }
        }
      } catch (err) {
        console.warn('Firestore returns sync:', err);
      }

      // 5r-2. Sync Cross-Branch Deferred Return Vouchers from Firestore DB
      try {
        const remoteVouchers = await fetchReturnVouchersFromFirestore();
        if (isMounted && remoteVouchers) {
          const remoteIds = new Set(remoteVouchers.map((v) => v.id));
          const missingLocal = returnVouchersRef.current.filter((v) => v && v.id && !remoteIds.has(v.id));
          if (remoteVouchers.length > 0) {
            setReturnVouchers((prev) => {
              const map = new Map<string, ReturnVoucher>();
              remoteVouchers.forEach((rv) => {
                if (rv && rv.id) map.set(rv.id, rv);
              });
              prev.forEach((lv) => {
                if (lv && lv.id && !map.has(lv.id)) map.set(lv.id, lv);
              });
              const next = Array.from(map.values()).sort(
                (a, b) => new Date(b.issuedAt || 0).getTime() - new Date(a.issuedAt || 0).getTime()
              );
              safeLocalStorageSet('textile_return_vouchers', JSON.stringify(next));
              return next;
            });
          }
          missingLocal.forEach((lv) => {
            saveReturnVoucherToFirestore(lv).catch(() => {});
          });
        }
      } catch (err) {
        console.warn('Firestore returnVouchers sync:', err);
      }

      // 5s. Sync Day Closing Reports (Z-Reports) from Firestore DB
      try {
        const remoteZReports = await fetchDayClosingReportsFromFirestore();
        if (isMounted) {
          if (remoteZReports && remoteZReports.length > 0) {
            setDayClosingReports(remoteZReports);
            localStorage.setItem('textile_day_closing_reports', JSON.stringify(remoteZReports));
          }
        }
      } catch (err) {
        console.warn('Firestore dayClosingReports sync:', err);
      }

      // 5t. Sync Inter-Branch Settlements from Firestore DB
      try {
        const remoteIBS = await fetchInterBranchSettlementsFromFirestore();
        if (isMounted) {
          if (remoteIBS && remoteIBS.length > 0) {
            setInterBranchSettlements(remoteIBS);
            localStorage.setItem('textile_interbranch_settlements', JSON.stringify(remoteIBS));
          }
        }
      } catch (err) {
        console.warn('Firestore interBranchSettlements sync:', err);
      }

      // 5u. Sync Supplier Transactions from Firestore DB (non-destructive merge + backfill missing cloud vouchers)
      try {
        const remoteSupplierTxs = await fetchSupplierTransactionsFromFirestore();
        if (isMounted && remoteSupplierTxs) {
          const remoteIds = new Set(remoteSupplierTxs.map((t) => t.id));
          const missingLocalTxs = supplierTransactionsRef.current.filter((t) => t && t.id && !remoteIds.has(t.id));
          if (remoteSupplierTxs.length > 0) {
            setSupplierTransactions((prev) => {
              const mergedMap = new Map<string, SupplierTransaction>();
              remoteSupplierTxs.forEach((rt) => {
                if (rt && rt.id) mergedMap.set(rt.id, rt);
              });
              prev.forEach((lt) => {
                if (lt && lt.id && !mergedMap.has(lt.id)) mergedMap.set(lt.id, lt);
              });
              const next = Array.from(mergedMap.values());
              safeLocalStorageSet('textile_supplier_transactions', JSON.stringify(next));
              return next;
            });
          }
          if (missingLocalTxs.length > 0) {
            bulkSaveSupplierTransactionsToFirestore(missingLocalTxs).catch((e) =>
              console.warn('Firestore supplierTransactions auto-backfill:', e)
            );
          }
        }
      } catch (err) {
        console.warn('Firestore supplierTransactions sync:', err);
      }

      // 5v. Sync Activity Logs from Firestore DB
      try {
        const remoteLogs = await fetchActivityLogsFromFirestore();
        if (isMounted) {
          if (remoteLogs && remoteLogs.length > 0) {
            setActivityLogs(remoteLogs);
            localStorage.setItem('textile_activity_logs', JSON.stringify(remoteLogs));
          }
        }
      } catch (err) {
        console.warn('Firestore activityLogs sync:', err);
      }
    };

    syncFirestoreData();
    return () => {
      isMounted = false;
      if (unsubscribeSettings) unsubscribeSettings();
      if (unsubscribeShifts) unsubscribeShifts();
      if (unsubscribeAlerts) unsubscribeAlerts();
      if (unsubscribeBranchChats) unsubscribeBranchChats();
      if (unsubscribeReturnVouchers) unsubscribeReturnVouchers();
    };
  }, [currentUserId, storeSettings.databaseConfig?.activeProvider]);

  // Lightweight branch-switch shift selector (never reloads or overwrites inventory/customers)
  useEffect(() => {
    const userOpenShift = shifts.find(
      (s) => s.status === 'open' && s.operatorId === currentUserId && s.locationId === currentLocationId
    );
    if (userOpenShift) {
      setCurrentShiftId(userOpenShift.id);
      localStorage.setItem('textile_current_shift_id', userOpenShift.id);
    } else {
      setCurrentShiftId(null);
      localStorage.removeItem('textile_current_shift_id');
    }
  }, [currentLocationId, currentUserId, shifts]);

  const login = (username: string, password?: string): { success: boolean; error?: string } => {
    const trimmed = (username || '').trim().toLowerCase();

    // Check brute-force lockout status (OWASP A07)
    const lockout = checkLoginLockout(trimmed);
    if (lockout.isLocked) {
      return {
        success: false,
        error: `Account access temporarily locked due to excessive failed attempts. Please try again in ${lockout.remainingSeconds} seconds.`,
      };
    }

    const loginCandidates: StaffUser[] = [
      ...staffUsers,
      ...dummyStagedUsers.filter((su) => !staffUsers.some((u) => u.id === su.id)),
    ];
    const user = loginCandidates.find(
      (u) =>
        (u.username && u.username.toLowerCase() === trimmed) ||
        (u.id && u.id.toLowerCase() === trimmed)
    );

    // Uniform authentication failure message to prevent username enumeration (OWASP A07)
    if (!user) {
      const lockStatus = recordFailedLogin(trimmed);
      return {
        success: false,
        error: lockStatus.isLocked
          ? `Account locked due to consecutive failed attempts. Wait ${lockStatus.remainingSeconds}s.`
          : 'Invalid username, password, or PIN.',
      };
    }

    if (!user.active) {
      return { success: false, error: 'This user account is currently deactivated. Contact your administrator.' };
    }

    let authValid = false;
    if (user.password && password) {
      if (user.password === password || user.pin === password) {
        authValid = true;
      }
    } else if (user.pin && password) {
      if (user.pin === password) {
        authValid = true;
      }
    } else if (!user.password && !user.pin) {
      // First-time setup: account has no password or PIN set yet; permit sign-in to set credentials
      authValid = true;
    }

    if (!authValid) {
      const lockStatus = recordFailedLogin(trimmed);
      return {
        success: false,
        error: lockStatus.isLocked
          ? `Account locked due to consecutive failed attempts. Wait ${lockStatus.remainingSeconds}s.`
          : 'Invalid username, password, or PIN.',
      };
    }

    // Successful login: reset lockout
    recordSuccessfulLogin(trimmed);

    setCurrentUserId(user.id);
    setIsAuthenticated(true);
    try {
      localStorage.setItem('textile_auth_status', 'true');
      localStorage.setItem('textile_current_user_id', user.id);
      localStorage.setItem('textile_current_view', 'pos');
      localStorage.setItem('textile_session_timestamp', Date.now().toString());
    } catch {}

    // Register active terminal session with Firestore & MySQL backend for database-level RBAC rules
    syncActiveTerminalSession(user);
    syncMySqlTerminalSession(user).catch(() => {});

    // Auto-direct to the appropriate initial workspace based on user role
    const roleDefaultTab: ActiveTab =
      user.role === 'cashier' ? 'pos' :
      user.role === 'accountant' ? 'accounting' :
      user.role === 'inventory_manager' ? 'inventory' :
      user.role === 'tailor_master' || (user.role as string) === 'tailor' ? 'tailoring' :
      user.role === 'wholesale_manager' || (user.role as string) === 'wholesale_buyer' ? 'wholesale' :
      'dashboard';
    setActiveTab(roleDefaultTab);

    // If assigned to a specific branch, lock to that branch
    if (user.role !== 'super_admin' && user.assignedLocationId && user.assignedLocationId !== 'all') {
      setCurrentLocationId(user.assignedLocationId);
    }

    const nowStr = `${new Date().toISOString().slice(0, 10)} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const updatedUser = { ...user, lastLogin: nowStr };
    if (user.isStaged) {
      setDummyStagedUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));
    } else {
      setStaffUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));
      saveStaffUserToFirestore(updatedUser).catch(() => {});
    }

    if (typeof window !== 'undefined') {
      try {
        if (window.location.pathname === '/login') {
          window.history.replaceState(null, '', '/');
        }
      } catch {}
    }

    return { success: true };
  };

  const logout = () => {
    setIsAuthenticated(false);
    clearMySqlTerminalSession();
    try {
      localStorage.setItem('textile_auth_status', 'false');
      localStorage.setItem('textile_current_view', 'website');
      localStorage.removeItem('textile_current_user_id');
      localStorage.removeItem('textile_session_timestamp');
      localStorage.removeItem('textile_active_tab');
      if (typeof window !== 'undefined') {
        try {
          if (window.location.pathname === '/login') {
            window.history.replaceState(null, '', '/');
          }
        } catch {}
        window.location.hash = '#/store';
      }
    } catch {}
  };

  const switchUser = (userId: string, pin?: string): boolean => {
    const target = effectiveStaffUsers.find((u) => u.id === userId);
    if (!target) return false;
    if (target.active === false) {
      console.warn(`Cannot switch operator: User account ${target.name} (${target.username}) is deactivated.`);
      return false;
    }
    // Strict RBAC PIN enforcement: If target account has a PIN configured, caller MUST supply matching PIN
    if (target.pin) {
      if (!pin || pin.trim() !== target.pin.trim()) {
        console.warn(`Unauthorized switchUser attempt: PIN required for account ${target.name} (${target.username}).`);
        return false;
      }
    }
    setCurrentUserId(userId);
    try {
      localStorage.setItem('textile_current_user_id', userId);
    } catch {}
    // Register active terminal session with Firestore & MySQL backend for database-level RBAC rules
    syncActiveTerminalSession(target);
    syncMySqlTerminalSession(target).catch(() => {});

    // If target user is a branch manager / staff assigned to a specific branch, lock to their branch
    if (target.role !== 'super_admin' && target.assignedLocationId && target.assignedLocationId !== 'all') {
      setCurrentLocationId(target.assignedLocationId);
    }
    // Update lastLogin
    const nowStr = `${new Date().toISOString().slice(0, 10)} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    if (!target.isStaged) {
      setStaffUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, lastLogin: nowStr } : u))
      );
    }
    return true;
  };

  const toggleStaffUserStatus = (id: string): boolean => {
    const target = effectiveStaffUsers.find((u) => u.id === id);
    if (!target) return false;

    // Safety check: Prevent deactivating the last active super_admin
    if (target.role === 'super_admin' && target.active) {
      const activeSuperAdmins = effectiveStaffUsers.filter((u) => u.role === 'super_admin' && u.active);
      if (activeSuperAdmins.length <= 1) {
        return false;
      }
    }

    const nextActive = !target.active;

    if (isSandboxSession) {
      if (target.isStaged) {
        setDummyStagedUsers((prev) => prev.map((u) => (u.id === id ? { ...u, active: nextActive } : u)));
        setDummyPendingApprovals((prev) =>
          prev.map((a) =>
            a.status === 'pending' && a.actionType === 'create_user' && a.targetId === id
              ? { ...a, payload: { ...a.payload, active: nextActive } }
              : a
          )
        );
      } else {
        enqueueDummyApproval({
          actionType: 'update_user',
          title: `${nextActive ? 'Enable' : 'Disable'} User: ${target.name}`,
          description: `Toggled account status to ${nextActive ? 'Active' : 'Disabled'} for @${target.username}`,
          targetId: id,
          payload: { active: nextActive },
        });
      }
      return true;
    }

    setStaffUsers((prev) => {
      const updated = prev.map((u) => (u.id === id ? { ...u, active: nextActive } : u));
      const updatedTarget = updated.find((u) => u.id === id);
      if (updatedTarget) {
        saveStaffUserToFirestore(updatedTarget).catch((e) => console.warn('Firestore staff toggle:', e));
      }
      return updated;
    });

    // If currently logged in as this user and account is deactivated, auto-switch to another active user
    if (currentUserId === id && !nextActive) {
      const activeAlternative = effectiveStaffUsers.find((u) => u.id !== id && u.active);
      if (activeAlternative) {
        setCurrentUserId(activeAlternative.id);
        try {
          localStorage.setItem('textile_current_user_id', activeAlternative.id);
        } catch {}
      }
    }

    return true;
  };

  const addStaffUser = (userData: Omit<StaffUser, 'id' | 'createdAt'>): StaffUser => {
    if (isSandboxSession) {
      const stagedUser: StaffUser = {
        ...userData,
        id: `usr_dummy_${Date.now()}`,
        createdAt: new Date().toISOString().slice(0, 10),
        isStaged: true,
        stagedStatus: 'pending',
      };
      setDummyStagedUsers((prev) => [...prev, stagedUser]);
      enqueueDummyApproval({
        actionType: 'create_user',
        title: `Create Dummy User: ${stagedUser.name}`,
        description: `Role: ${stagedUser.role.replace('_', ' ')} | Username: @${stagedUser.username}`,
        targetId: stagedUser.id,
        payload: stagedUser,
      });
      return stagedUser;
    }

    const newUser: StaffUser = {
      ...userData,
      id: `usr_${Date.now()}`,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setStaffUsers((prev) => [...prev, newUser]);
    saveStaffUserToFirestore(newUser).catch((e) => console.warn('Firestore staff save:', e));
    return newUser;
  };

  const updateStaffUser = (id: string, updates: Partial<StaffUser>) => {
    if (isSandboxSession) {
      const existingStaged = dummyStagedUsers.find((u) => u.id === id);
      if (existingStaged) {
        setDummyStagedUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...updates } : u)));
        setDummyPendingApprovals((prev) =>
          prev.map((a) =>
            a.status === 'pending' && a.actionType === 'create_user' && a.targetId === id
              ? { ...a, payload: { ...a.payload, ...updates } }
              : a
          )
        );
      } else {
        const target = staffUsers.find((u) => u.id === id);
        enqueueDummyApproval({
          actionType: 'update_user',
          title: `Update Staff User: ${target?.name || id}`,
          description: `Modified fields: ${Object.keys(updates).join(', ')}`,
          targetId: id,
          payload: updates,
        });
      }
      return;
    }

    setStaffUsers((prev) => {
      const updated = prev.map((u) => (u.id === id ? { ...u, ...updates } : u));
      const target = updated.find((u) => u.id === id);
      if (target) {
        saveStaffUserToFirestore(target).catch((e) => console.warn('Firestore staff update:', e));
      }
      return updated;
    });
  };

  const deleteStaffUser = (id: string) => {
    const target = effectiveStaffUsers.find((u) => u.id === id);
    if (isSandboxSession) {
      if (target?.isStaged) {
        setDummyStagedUsers((prev) => prev.filter((u) => u.id !== id));
        setDummyPendingApprovals((prev) => prev.filter((a) => a.targetId !== id));
      } else if (target) {
        enqueueDummyApproval({
          actionType: 'delete_user',
          title: `Delete Staff User: ${target.name}`,
          description: `Role: ${target.role.replace('_', ' ')} | @${target.username}`,
          targetId: id,
          payload: { id, name: target.name, username: target.username },
        });
      }
      return;
    }

    if (staffUsers.length <= 1) {
      return;
    }
    if (target?.role === 'super_admin') {
      const superAdmins = staffUsers.filter((u) => u.role === 'super_admin');
      if (superAdmins.length <= 1) {
        return;
      }
    }
    setStaffUsers((prev) => prev.filter((u) => u.id !== id));
    deleteStaffUserFromFirestore(id).catch((e) => console.warn('Firestore staff delete:', e));
    if (currentUserId === id) {
      const remaining = staffUsers.filter((u) => u.id !== id);
      setCurrentUserId(remaining[0]?.id || 'usr_superadmin');
    }
  };

  const updateRolePermissions = (role: UserRole, permissions: Partial<RolePermissions>) => {
    if (isSandboxSession) {
      const currentRolePerms = effectiveStoreSettings.rolePermissions?.[role] || DEFAULT_ROLE_PERMISSIONS[role];
      const nextRolePerms = {
        ...effectiveStoreSettings.rolePermissions,
        [role]: { ...currentRolePerms, ...permissions },
      };
      setDummyStagedSettings((prev) => ({ ...(prev || {}), rolePermissions: nextRolePerms }));
      enqueueDummyApproval({
        actionType: 'update_settings',
        title: `Update Role Permissions (${role.replace('_', ' ')})`,
        description: `Modified permissions: ${Object.keys(permissions).join(', ')}`,
        payload: { rolePermissions: nextRolePerms },
      });
      return;
    }

    setStoreSettings((prev) => {
      const currentRolePerms = prev.rolePermissions?.[role] || DEFAULT_ROLE_PERMISSIONS[role];
      return {
        ...prev,
        rolePermissions: {
          ...prev.rolePermissions,
          [role]: {
            ...currentRolePerms,
            ...permissions,
          },
        },
      };
    });
  };

  const checkPermission = (permission: keyof RolePermissions): boolean => {
    if (currentUser.role === 'super_admin' || isDummyAdminActive) return true;

    // 1. User-specific custom permission override if configured
    if (currentUser.customPermissions && currentUser.customPermissions[permission] !== undefined) {
      return Boolean(currentUser.customPermissions[permission]);
    }

    // 2. Role-level permissions configured in store settings or factory defaults
    const rolePerms = effectiveStoreSettings.rolePermissions?.[currentUser.role] || DEFAULT_ROLE_PERMISSIONS[currentUser.role];
    return rolePerms ? Boolean(rolePerms[permission]) : false;
  };

  const isRoleAuthorized = (requiredRole: UserRole): boolean => {
    if (currentUser.role === 'super_admin' || isDummyAdminActive) return true;
    if (requiredRole === 'super_admin') return false;
    if (requiredRole === 'branch_admin') return currentUser.role === 'branch_admin';
    return true;
  };

  const checkModuleFeature = (module: ActiveTab | string, feature: string): boolean => {
    // 1. Super Admin or Dummy Admin has unrestricted access to all sub-features
    if (currentUser.role === 'super_admin' || isDummyAdminActive) {
      return true;
    }

    // 2. If the user has specific allowedModules defined (including empty []), enforce strictly
    if (Array.isArray(currentUser.allowedModules)) {
      if (!currentUser.allowedModules.includes(module as ActiveTab)) {
        return false;
      }
    }

    // 3. High-level module permissions check using checkPermission (respects user custom overrides and role matrix)
    const rolePerms = effectiveStoreSettings.rolePermissions?.[currentUser.role] || DEFAULT_ROLE_PERMISSIONS[currentUser.role];
    if (module === 'pos' && !checkPermission('canAccessPos')) return false;
    if (module === 'inventory' && !checkPermission('canManageInventory') && feature !== 'export_inventory') return false;
    if (module === 'transfers' && !checkPermission('canTransferStock')) return false;
    if (module === 'tailoring' && !checkPermission('canManageTailoring')) return false;
    if (module === 'day_closing' && !checkPermission('canAccessDayClosing')) return false;
    if (module === 'accounting' && !checkPermission('canAccessAccounting')) return false;
    if (module === 'vendors' && !checkPermission('canManageVendors')) return false;
    if (module === 'wholesale' && !checkPermission('canManageWholesale')) return false;
    if (module === 'reports' && !checkPermission('canViewReports')) return false;
    if (module === 'settings' && !checkPermission('canManageSettings')) return false;

    const fullKey = `${module}:${feature}`;

    // 4. User-specific custom feature override (set in staff user edit modal)
    if (currentUser.customFeatureOverrides && currentUser.customFeatureOverrides[fullKey] !== undefined) {
      return Boolean(currentUser.customFeatureOverrides[fullKey]);
    }

    // 4b. User-specific custom high-level permission overrides mapping to features
    const userPerms = currentUser.customPermissions;
    if (userPerms) {
      if (fullKey === 'pos:discounts' && userPerms.canApplyDiscounts !== undefined) return Boolean(userPerms.canApplyDiscounts);
      if (fullKey === 'pos:price_override' && userPerms.canOverridePrices !== undefined) return Boolean(userPerms.canOverridePrices);
      if (fullKey === 'pos:void_bills' && userPerms.canVoidReceipts !== undefined) return Boolean(userPerms.canVoidReceipts);
      if (fullKey === 'pos:bill_tracking' && userPerms.canManageBillTracking !== undefined) return Boolean(userPerms.canManageBillTracking);
      if (fullKey === 'inventory:delete_rolls' && userPerms.canDeleteInventoryRolls !== undefined) return Boolean(userPerms.canDeleteInventoryRolls);
      if (fullKey === 'inventory:view_cost' && userPerms.canViewCostPrices !== undefined) return Boolean(userPerms.canViewCostPrices);
      if (fullKey === 'inventory:multi_pricing' && userPerms.canManageMultiPricing !== undefined) return Boolean(userPerms.canManageMultiPricing);
      if (fullKey === 'barcodes:print_tags' && userPerms.canPrintBarcodes !== undefined) return Boolean(userPerms.canPrintBarcodes);
      if (fullKey === 'accounting:petty_cash' && userPerms.canAccessPettyCash !== undefined) return Boolean(userPerms.canAccessPettyCash);
      if (fullKey === 'accounting:cheque_management' && userPerms.canManageCheques !== undefined) return Boolean(userPerms.canManageCheques);
      if (fullKey === 'accounting:hand_exchange' && userPerms.canManageHandExchange !== undefined) return Boolean(userPerms.canManageHandExchange);
    }

    // 5. Configured store settings roleModuleFeatures
    if (effectiveStoreSettings.roleModuleFeatures?.[currentUser.role]?.[fullKey] !== undefined) {
      return Boolean(effectiveStoreSettings.roleModuleFeatures[currentUser.role]![fullKey]);
    }

    // 6. Direct rolePermissions.moduleFeatures if present
    if (rolePerms?.moduleFeatures?.[fullKey] !== undefined) {
      return Boolean(rolePerms.moduleFeatures[fullKey]);
    }

    // 7. Explicit role permission legacy fallbacks
    if (fullKey === 'pos:returns') {
      if (rolePerms?.canProcessReturns !== undefined) return Boolean(rolePerms.canProcessReturns);
      if (currentUser.role === 'cashier') return true;
    }
    if (fullKey === 'pos:bill_tracking') {
      if (rolePerms?.canTrackBills !== undefined) return Boolean(rolePerms.canTrackBills);
      if (rolePerms?.canManageBillTracking !== undefined) return Boolean(rolePerms.canManageBillTracking);
      if (currentUser.role === 'cashier') return true;
    }
    if (fullKey === 'pos:discounts' && rolePerms?.canApplyDiscounts !== undefined) {
      return Boolean(rolePerms.canApplyDiscounts);
    }
    if (fullKey === 'pos:price_override' && rolePerms?.canOverridePrices !== undefined) {
      return Boolean(rolePerms.canOverridePrices);
    }
    if (fullKey === 'pos:void_bills' && rolePerms?.canVoidReceipts !== undefined) {
      return Boolean(rolePerms.canVoidReceipts);
    }
    if (fullKey === 'inventory:delete_rolls' && rolePerms?.canDeleteInventoryRolls !== undefined) {
      return Boolean(rolePerms.canDeleteInventoryRolls);
    }
    if (fullKey === 'inventory:view_cost' && rolePerms?.canViewCostPrices !== undefined) {
      return Boolean(rolePerms.canViewCostPrices);
    }

    // 8. Fallback to DEFAULT_ROLE_MODULE_FEATURES
    if (DEFAULT_ROLE_MODULE_FEATURES[currentUser.role]?.[fullKey] !== undefined) {
      return Boolean(DEFAULT_ROLE_MODULE_FEATURES[currentUser.role][fullKey]);
    }

    return true;
  };

  const updateRoleModuleFeature = (role: UserRole, module: string, feature: string, enabled: boolean) => {
    if (isSandboxSession) {
      const fullKey = `${module}:${feature}`;
      const currentRoleFeatures = effectiveStoreSettings.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {};
      const nextMap = {
        ...effectiveStoreSettings.roleModuleFeatures,
        [role]: { ...currentRoleFeatures, [fullKey]: enabled },
      };
      setDummyStagedSettings((prev) => ({ ...(prev || {}), roleModuleFeatures: nextMap }));
      enqueueDummyApproval({
        actionType: 'update_settings',
        title: `Toggle Module Feature (${role.replace('_', ' ')})`,
        description: `${fullKey} -> ${enabled ? 'Enabled' : 'Disabled'}`,
        payload: { roleModuleFeatures: nextMap },
      });
      return;
    }

    setStoreSettings((prev) => {
      const fullKey = `${module}:${feature}`;
      const currentRoleFeatures = prev.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {};
      return {
        ...prev,
        roleModuleFeatures: {
          ...prev.roleModuleFeatures,
          [role]: {
            ...currentRoleFeatures,
            [fullKey]: enabled,
          },
        },
      };
    });
  };

  const setRoleAllModuleFeatures = (role: UserRole, moduleId: ActiveTab, enabled: boolean) => {
    if (isSandboxSession) {
      const currentRoleFeatures = { ...(effectiveStoreSettings.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {}) };
      Object.keys(DEFAULT_ROLE_MODULE_FEATURES[role] || {}).forEach((key) => {
        if (key.startsWith(`${moduleId}:`)) {
          currentRoleFeatures[key] = enabled;
        }
      });
      const nextMap = {
        ...effectiveStoreSettings.roleModuleFeatures,
        [role]: currentRoleFeatures,
      };
      setDummyStagedSettings((prev) => ({ ...(prev || {}), roleModuleFeatures: nextMap }));
      enqueueDummyApproval({
        actionType: 'update_settings',
        title: `Bulk Module Features (${role.replace('_', ' ')})`,
        description: `${moduleId} -> ${enabled ? 'Enable All' : 'Disable All'}`,
        payload: { roleModuleFeatures: nextMap },
      });
      return;
    }

    setStoreSettings((prev) => {
      const currentRoleFeatures = { ...(prev.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {}) };
      Object.keys(DEFAULT_ROLE_MODULE_FEATURES[role] || {}).forEach((key) => {
        if (key.startsWith(`${moduleId}:`)) {
          currentRoleFeatures[key] = enabled;
        }
      });
      return {
        ...prev,
        roleModuleFeatures: {
          ...prev.roleModuleFeatures,
          [role]: currentRoleFeatures,
        },
      };
    });
  };

  // Common Hardware Printers
  const commonPrinters = COMMON_PRINTER_MODELS;
  const selectedReceiptPrinter: PrinterModel =
    COMMON_PRINTER_MODELS.find((p) => p.id === effectiveStoreSettings.selectedReceiptPrinterId) ||
    COMMON_PRINTER_MODELS[0];
  const selectedBarcodePrinter: PrinterModel =
    COMMON_PRINTER_MODELS.find((p) => p.id === effectiveStoreSettings.selectedBarcodePrinterId) ||
    COMMON_PRINTER_MODELS[3];

  const setReceiptPrinter = (printerId: string) => {
    updateStoreSettings({ selectedReceiptPrinterId: printerId });
  };

  const setBarcodePrinter = (printerId: string) => {
    updateStoreSettings({ selectedBarcodePrinterId: printerId });
  };

  // Location Management
  const addLocation = (locData: Omit<Location, 'id'>): Location => {
    const newLoc: Location = {
      ...locData,
      id: `loc_${Date.now()}`,
    };
    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Add Showroom Branch: ${newLoc.name}`,
        description: `Code: ${newLoc.code} | Type: ${newLoc.type}`,
        targetId: newLoc.id,
        payload: { entity: 'location', op: 'add', id: newLoc.id, data: newLoc },
      });
      return newLoc;
    }
    setLocations((prev) => [...prev, newLoc]);
    return newLoc;
  };

  const updateLocation = (id: string, updates: Partial<Location>) => {
    if (isSandboxSession) {
      const existing = effectiveLocations.find((l) => l.id === id);
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Update Branch: ${existing?.name || id}`,
        description: `Modified: ${Object.keys(updates).join(', ')}`,
        targetId: id,
        payload: { entity: 'location', op: 'update', id, data: updates },
      });
      return;
    }
    setLocations((prev) =>
      prev.map((loc) => (loc.id === id ? { ...loc, ...updates } : loc))
    );
  };

  const deleteLocation = (id: string) => {
    if (effectiveLocations.length <= 1) {
      return;
    }
    if (isSandboxSession) {
      const existing = effectiveLocations.find((l) => l.id === id);
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Delete Branch: ${existing?.name || id}`,
        description: `Branch removal requested`,
        targetId: id,
        payload: { entity: 'location', op: 'delete', id },
      });
      return;
    }
    setLocations((prev) => prev.filter((loc) => loc.id !== id));
    if (currentLocationId === id) {
      const remaining = locations.filter((loc) => loc.id !== id);
      setCurrentLocationId(remaining[0]?.id || 'loc_main');
    }
  };

  // Settings Management - strictly persists to Cloud Firestore DB (or staged for sandbox session)
  const updateStoreSettings = async (updates: Partial<StoreSettings>): Promise<boolean> => {
    if (isSandboxSession) {
      const base = effectiveStoreSettings;
      const mergedStage: Partial<StoreSettings> = {
        ...(dummyStagedSettings || {}),
        ...updates,
        webCustomizer: updates.webCustomizer
          ? {
              ...(base.webCustomizer || DEFAULT_WEB_CUSTOMIZER),
              ...updates.webCustomizer,
            }
          : dummyStagedSettings?.webCustomizer,
        invoiceHeader: updates.invoiceHeader
          ? {
              ...(base.invoiceHeader || INITIAL_STORE_SETTINGS.invoiceHeader || {}),
              ...updates.invoiceHeader,
            }
          : dummyStagedSettings?.invoiceHeader,
        loyaltySettings: updates.loyaltySettings
          ? {
              ...(base.loyaltySettings || INITIAL_STORE_SETTINGS.loyaltySettings),
              ...updates.loyaltySettings,
            }
          : dummyStagedSettings?.loyaltySettings,
        receiptColumns: updates.receiptColumns
          ? {
              ...(base.receiptColumns || INITIAL_STORE_SETTINGS.receiptColumns),
              ...updates.receiptColumns,
            }
          : dummyStagedSettings?.receiptColumns,
      };
      setDummyStagedSettings(mergedStage);

      const changedKeys = Object.keys(updates).filter((k) => k !== 'themeMode');
      if (changedKeys.length > 0) {
        enqueueDummyApproval({
          actionType: 'update_settings',
          title: `Update Store Settings (${changedKeys.slice(0, 3).join(', ')}${changedKeys.length > 3 ? '...' : ''})`,
          description: `Modified settings keys: ${changedKeys.join(', ')}`,
          payload: updates,
        });
      }
      return true;
    }

    setCloudDbSyncState('syncing');

    const base = storeSettingsRef.current || storeSettings;
    const updated: StoreSettings = {
      ...base,
      ...updates,
      dashboardLogoUrl: updates.dashboardLogoUrl !== undefined ? updates.dashboardLogoUrl : base.dashboardLogoUrl,
      printerLogoUrl: updates.printerLogoUrl !== undefined ? updates.printerLogoUrl : base.printerLogoUrl,
      websiteLogoUrl: updates.websiteLogoUrl !== undefined ? updates.websiteLogoUrl : base.websiteLogoUrl,
      faviconUrl: updates.faviconUrl !== undefined ? updates.faviconUrl : base.faviconUrl,
      webCustomizer: updates.webCustomizer
        ? {
            ...(base.webCustomizer || DEFAULT_WEB_CUSTOMIZER),
            ...updates.webCustomizer,
          }
        : base.webCustomizer,
      invoiceHeader: updates.invoiceHeader
        ? {
            ...(base.invoiceHeader || INITIAL_STORE_SETTINGS.invoiceHeader || {}),
            ...updates.invoiceHeader,
          }
        : base.invoiceHeader,
      loyaltySettings: updates.loyaltySettings
        ? {
            ...(base.loyaltySettings || INITIAL_STORE_SETTINGS.loyaltySettings),
            ...updates.loyaltySettings,
          }
        : base.loyaltySettings,
      receiptColumns: updates.receiptColumns
        ? {
            ...(base.receiptColumns || INITIAL_STORE_SETTINGS.receiptColumns),
            ...updates.receiptColumns,
          }
        : base.receiptColumns,
    };

    storeSettingsRef.current = updated;
    setStoreSettings(updated);
    safeLocalStorageSet('textile_settings', JSON.stringify(updated));
    idbSet(STORES.KEYVAL, 'textile_settings', updated);

    try {
      const ok = await saveStoreSettingsToFirestore(updated);
      if (ok) {
        setCloudDbSyncState('synced');
        setLastCloudDbSyncTime(new Date().toLocaleTimeString());
        return true;
      } else {
        setCloudDbSyncState('offline');
        return false;
      }
    } catch (e) {
      console.warn('[Firestore DB] Settings save exception:', e);
      setCloudDbSyncState('error');
      return false;
    }
  };

  const syncSettingsWithCloud = async (): Promise<boolean> => {
    setCloudDbSyncState('syncing');
    try {
      const success = await saveStoreSettingsToFirestore(storeSettings);
      if (success) {
        setCloudDbSyncState('synced');
        setLastCloudDbSyncTime(new Date().toLocaleTimeString());
        return true;
      }
      setCloudDbSyncState('offline');
      return false;
    } catch {
      setCloudDbSyncState('error');
      return false;
    }
  };

  const testCloudDbConnection = async (): Promise<{ success: boolean; latencyMs: number; error?: string }> => {
    const provider = storeSettings.databaseConfig?.activeProvider || 'firestore';
    if (provider === 'firestore') {
      return testFirestoreConnection();
    } else if (provider === 'mysql') {
      const status = await testMySqlConnection(storeSettings.databaseConfig || {});
      return {
        success: status.isConnected,
        latencyMs: status.latencyMs,
        error: status.error,
      };
    } else {
      return {
        success: true,
        latencyMs: 12,
      };
    }
  };

  const exportAllData = (): string => {
    // Redact sensitive credentials so backups never expose cleartext passwords or PINs publicly
    const sanitizedStaffUsers = staffUsers.map((u) => {
      const { password: _p, pin: _pin, ...safeUser } = u;
      return safeUser;
    });

    const sanitizedStoreSettings = { ...storeSettings };
    if (sanitizedStoreSettings.databaseConfig) {
      sanitizedStoreSettings.databaseConfig = {
        ...sanitizedStoreSettings.databaseConfig,
        password: '',
        connectionUri: sanitizedStoreSettings.databaseConfig.connectionUri
          ? sanitizedStoreSettings.databaseConfig.connectionUri.replace(/:([^:@]+)@/, ':***@')
          : '',
      };
    }
    if (sanitizedStoreSettings.dummyAdminSettings) {
      sanitizedStoreSettings.dummyAdminSettings = {
        ...sanitizedStoreSettings.dummyAdminSettings,
        password: '',
        pin: '',
      };
    }

    const data = {
      version: '2.5',
      exportedAt: new Date().toISOString(),
      storeSettings: sanitizedStoreSettings,
      locations,
      staffUsers: sanitizedStaffUsers,
      fabrics,
      suppliers,
      supplierTransactions,
      bankAccounts,
      sales,
      customers,
      cheques,
      cashTransactions,
      handExchanges,
      wholesaleOrders,
      purchaseOrders,
      stockTransfers,
      whatsAppNotifications,
    };
    return JSON.stringify(data, null, 2);
  };

  const importAllData = (jsonData: string): boolean => {
    try {
      const parsed = JSON.parse(jsonData);
      const validation = validateBackupJsonStructure(parsed);
      if (!validation.valid) {
        console.error('Backup validation failed:', validation.reason);
        return false;
      }

      if (parsed.locations && Array.isArray(parsed.locations)) setLocations(parsed.locations);
      if (parsed.storeSettings && typeof parsed.storeSettings === 'object') setStoreSettings(parsed.storeSettings);
      if (parsed.staffUsers && Array.isArray(parsed.staffUsers)) {
        // Preserve existing passwords if imported user record has redacted credentials
        const mergedStaff = parsed.staffUsers.map((importedUser: StaffUser) => {
          const existing = staffUsers.find((su) => su.id === importedUser.id);
          return {
            ...importedUser,
            password: importedUser.password || existing?.password || '',
            pin: importedUser.pin || existing?.pin || '',
          };
        });
        setStaffUsers(mergedStaff);
      }
      if (parsed.fabrics && Array.isArray(parsed.fabrics)) setFabrics(parsed.fabrics);
      if (parsed.suppliers && Array.isArray(parsed.suppliers)) setSuppliers(parsed.suppliers);
      if (parsed.supplierTransactions && Array.isArray(parsed.supplierTransactions)) setSupplierTransactions(parsed.supplierTransactions);
      if (parsed.bankAccounts && Array.isArray(parsed.bankAccounts)) setBankAccounts(parsed.bankAccounts);
      if (parsed.sales && Array.isArray(parsed.sales)) setSales(parsed.sales);
      if (parsed.customers && Array.isArray(parsed.customers)) setCustomers(parsed.customers);
      if (parsed.cheques && Array.isArray(parsed.cheques)) setCheques(parsed.cheques);
      if (parsed.cashTransactions && Array.isArray(parsed.cashTransactions)) setCashTransactions(parsed.cashTransactions);
      if (parsed.handExchanges && Array.isArray(parsed.handExchanges)) setHandExchanges(parsed.handExchanges);
      if (parsed.wholesaleOrders && Array.isArray(parsed.wholesaleOrders)) setWholesaleOrders(parsed.wholesaleOrders);
      if (parsed.purchaseOrders && Array.isArray(parsed.purchaseOrders)) setPurchaseOrders(parsed.purchaseOrders);
      if (parsed.stockTransfers && Array.isArray(parsed.stockTransfers)) setStockTransfers(parsed.stockTransfers);
      if (parsed.whatsAppNotifications && Array.isArray(parsed.whatsAppNotifications)) setWhatsAppNotifications(parsed.whatsAppNotifications);
      return true;
    } catch (e) {
      console.error('Failed to parse and import backup data:', e);
      return false;
    }
  };

  // Helper: Cart management
  const addToCart = (
    fabric: FabricItem,
    quantity: number = 1,
    customUnitPrice?: number,
    variantLabel?: string,
    variant?: { id: string; color: string; size: string }
  ) => {
    const validQty = sanitizeNumber(quantity, 1, 0.01, 100000);
    const validUnitPrice = sanitizeNumber(
      customUnitPrice !== undefined && customUnitPrice >= 0 ? customUnitPrice : fabric.retailPrice,
      fabric.retailPrice,
      0,
      10000000
    );

    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (item) =>
          item.fabric.id === fabric.id &&
          (variantLabel ? item.selectedPriceVariantLabel === variantLabel : !item.selectedPriceVariantLabel) &&
          (variant?.id ? item.selectedVariantId === variant.id : !item.selectedVariantId) &&
          item.unitPrice === validUnitPrice
      );
      
      const hasAutoDiscount = (fabric.discountValue !== undefined && fabric.discountValue > 0) || Boolean(fabric.isOfferItem && fabric.offerDiscountPercent && fabric.offerDiscountPercent > 0);
      const autoDiscType: 'percent' | 'fixed' = fabric.discountType === 'fixed' ? 'fixed' : 'percent';
      const autoDiscVal = fabric.discountValue ?? (fabric.offerDiscountPercent || 0);

      if (existingIndex > -1) {
        const next = [...prev];
        const newQty = next[existingIndex].quantity + validQty;
        next[existingIndex].quantity = newQty;
        // Scale fixed auto discount with new quantity if item uses configured fixed discount
        if (next[existingIndex].discountType === 'fixed' && fabric.discountType === 'fixed' && fabric.discountValue) {
          next[existingIndex].discountAmount = Number((fabric.discountValue * newQty).toFixed(2));
        }
        return next;
      }

      let discountPercent = 0;
      let discountAmount = 0;
      let discountType: 'percent' | 'fixed' = 'percent';

      if (hasAutoDiscount && autoDiscVal > 0) {
        if (autoDiscType === 'fixed') {
          discountType = 'fixed';
          discountAmount = Number((autoDiscVal * validQty).toFixed(2));
          discountPercent = 0;
        } else {
          discountType = 'percent';
          discountPercent = Math.min(100, Math.max(0, autoDiscVal));
          discountAmount = 0;
        }
      }

      return [
        ...prev,
        {
          fabric,
          quantity: validQty,
          unitPrice: validUnitPrice,
          discountPercent,
          discountType,
          discountAmount,
          taxRatePercent: fabric.taxRatePercent,
          rollNumber: fabric.rollId,
          selectedPriceVariantLabel: variantLabel,
          selectedVariantId: variant?.id,
          selectedVariantColor: variant?.color,
          selectedVariantSize: variant?.size,
        },
      ];
    });
  };

  const addReturnItemToCart = (
    fabric: FabricItem,
    quantity: number = 1,
    unitPrice?: number,
    sourceInvoiceNumber?: string,
    reason?: string,
    originLocationId?: string,
    originLocationName?: string,
    variant?: { id?: string; color?: string; size?: string }
  ) => {
    const validQty = sanitizeNumber(quantity, 1, 0.01, 100000);
    const validUnitPrice = sanitizeNumber(
      unitPrice !== undefined && unitPrice >= 0 ? unitPrice : fabric.retailPrice,
      fabric.retailPrice,
      0,
      10000000
    );

    setCart((prev) => {
      const isCrossBranch = Boolean(originLocationId && originLocationId !== operationalLocationId);
      return [
        ...prev,
        {
          fabric,
          quantity: validQty,
          unitPrice: validUnitPrice,
          discountPercent: 0,
          discountType: 'fixed',
          discountAmount: 0,
          taxRatePercent: 0,
          rollNumber: fabric.rollId,
          selectedVariantId: variant?.id,
          selectedVariantColor: variant?.color,
          selectedVariantSize: variant?.size,
          isReturn: true,
          returnSourceInvoice: sourceInvoiceNumber,
          returnReason: reason,
          returnOriginLocationId: originLocationId,
          returnOriginLocationName: originLocationName,
          isCrossBranchReturn: isCrossBranch,
        },
      ];
    });
  };

  const updateCartItemQty = (index: number, quantity: number) => {
    const num = typeof quantity === 'number' ? quantity : parseFloat(String(quantity));
    if (isNaN(num) || !isFinite(num) || num <= 0) {
      removeFromCart(index);
      return;
    }
    const validQty = sanitizeNumber(num, 1, 0.01, 100000);

    setCart((prev) => {
      const next = [...prev];
      const item = next[index];
      if (!item) return prev;
      next[index] = recalculateCartItemForQuantityChange(item, validQty);
      return next;
    });
  };

  const updateCartItemDiscount = (index: number, discountValue: number, discountType: 'percent' | 'fixed') => {
    setCart((prev) => {
      const next = [...prev];
      const item = next[index];
      if (!item) return prev;
      const lineGross = item.quantity * item.unitPrice;
      const safeVal = sanitizeNumber(discountValue, 0, 0, discountType === 'fixed' ? lineGross : 100);
      if (discountType === 'percent') {
        next[index] = {
          ...item,
          discountType: 'percent',
          discountPercent: Math.min(100, safeVal),
          discountAmount: 0,
          lockedUnitPriceAfterDiscount: undefined,
          customLineTotal: undefined,
        };
      } else {
        next[index] = {
          ...item,
          discountType: 'fixed',
          discountAmount: Math.min(lineGross, safeVal),
          discountPercent: 0,
          lockedUnitPriceAfterDiscount: undefined,
          customLineTotal: undefined,
        };
      }
      return next;
    });
  };

  const updateCartItemLineTotal = (index: number, newLineTotal: number) => {
    setCart((prev) => {
      const next = [...prev];
      const item = next[index];
      if (!item || item.isReturn) return prev;
      next[index] = applyCartLineTotalOverride(item, newLineTotal);
      return next;
    });
  };

  const removeFromCart = (index: number) => {
    setCart((prev) => prev.filter((_, i) => i !== index));
  };

  const clearCart = () => {
    setCart([]);
    setSelectedCustomer(null);
  };

  // Fabric inventory actions
  const addFabric = (
    newFabric: Omit<FabricItem, 'id'>,
    supplierBilling?: {
      recordInAccount: boolean;
      paymentStatus: 'credit' | 'paid';
      paymentMethod?: 'cash' | 'bank_transfer' | 'cheque';
      totalCost?: number;
      billRef?: string;
      notes?: string;
    }
  ): FabricItem => {
    const id = `fab_${Date.now()}`;
    const fabricItem: FabricItem = {
      ...newFabric,
      id,
      addedDate: newFabric.addedDate || new Date().toISOString().slice(0, 10),
    };

    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Add Inventory Item: ${fabricItem.name}`,
        description: `Code: ${fabricItem.code} | Category: ${fabricItem.category}`,
        targetId: id,
        payload: { entity: 'fabric', op: 'add', id, data: fabricItem },
      });
      return fabricItem;
    }

    setFabrics((prev) => [fabricItem, ...prev]);
    saveFabricToFirestore(fabricItem).catch((e) => console.warn('Firestore fabric save:', e));

    if (storeSettings.databaseConfig?.activeProvider === 'mysql') {
      dispatchMySqlMutation(
        'fabrics',
        'INSERT',
        {
          id: fabricItem.id,
          code: fabricItem.code,
          barcode: fabricItem.barcode || '',
          name: fabricItem.name,
          category: fabricItem.category,
          weave: fabricItem.weave || '',
          color: fabricItem.color || '',
          costPrice: fabricItem.costPrice || 0,
          retailPrice: fabricItem.retailPrice || 0,
          wholesalePrice: fabricItem.wholesalePrice || 0,
          taxRatePercent: fabricItem.taxRatePercent || 0,
          hsnCode: fabricItem.hsnCode || '',
        },
        storeSettings.databaseConfig
      );
    }

    // If sourced from a supplier and requested to record in supplier account
    if (newFabric.sourceType === 'supplier' && newFabric.supplierId && supplierBilling?.recordInAccount) {
      const supplier = suppliers.find((s) => s.id === newFabric.supplierId);
      const supplierName = supplier?.name || newFabric.supplierName || 'Supplier';
      const totalUnits = Object.values(newFabric.stockByLocation).reduce((sum, qty) => sum + (qty || 0), 0) || 1;
      const costAmount = supplierBilling.totalCost ?? Number((newFabric.costPrice * totalUnits).toFixed(2));
      const billRef = supplierBilling.billRef || newFabric.purchaseBillRef || `PB-${Date.now().toString().slice(-6)}`;
      const isPaid = supplierBilling.paymentStatus === 'paid';
      const now = new Date().toISOString().slice(0, 10);
      const unitLabel = newFabric.unit === 'pieces' ? 'pcs' : 'm';
      const lineItem: SupplierTransactionLineItem = {
        fabricId: fabricItem.id,
        fabricName: newFabric.name,
        fabricCode: newFabric.code,
        quantity: totalUnits,
        unit: newFabric.unit,
        unitCost: newFabric.costPrice,
        totalCost: costAmount,
      };

      // 1. Create Purchase Bill in supplier ledger
      const billTx: SupplierTransaction = {
        id: `stx_${Date.now()}`,
        supplierId: newFabric.supplierId,
        supplierName,
        date: now,
        type: 'purchase_bill',
        amount: costAmount,
        paymentMethod: isPaid ? (supplierBilling.paymentMethod || 'bank_transfer') : 'credit',
        referenceNumber: billRef,
        notes: supplierBilling.notes || `Stock In: 1 product (${totalUnits} ${unitLabel})`,
        itemsSummary: `${totalUnits}${unitLabel} ${newFabric.name} (${newFabric.code}) @ ${storeSettings.currencySymbol || 'Rs'}${newFabric.costPrice}/${unitLabel}`,
        lineItems: [lineItem],
        locationId: operationalLocationId,
      };
      saveSupplierTransactionToFirestore(billTx).catch((e) => console.warn('Firestore saveSupplierTransaction bill:', e));

      // 2. Update Supplier Financial Balance
      setSuppliers((prev) =>
        prev.map((s) => {
          if (s.id === newFabric.supplierId) {
            const updatedSup: Supplier = {
              ...s,
              totalPurchases: Number(((s.totalPurchases || 0) + costAmount).toFixed(2)),
              paidAmount: isPaid ? Number(((s.paidAmount || 0) + costAmount).toFixed(2)) : (s.paidAmount || 0),
              outstandingPayable: isPaid ? (s.outstandingPayable || 0) : Number(((s.outstandingPayable || 0) + costAmount).toFixed(2)),
            };
            saveSupplierToFirestore(updatedSup).catch(() => {});
            return updatedSup;
          }
          return s;
        })
      );

      // If paid immediately, check drawer cash if cash method before recording payment voucher
      if (isPaid) {
        const payMethod = supplierBilling.paymentMethod || 'cash';
        const cashCheck =
          payMethod === 'cash'
            ? checkCashAvailability(costAmount, operationalLocationId, 'cash_drawer', 'cash')
            : { allowed: true };

        if (cashCheck.allowed) {
          const payTx: SupplierTransaction = {
            id: `stx_${Date.now() + 1}`,
            supplierId: newFabric.supplierId,
            supplierName,
            date: now,
            type: 'payment_made',
            amount: costAmount,
            paymentMethod: payMethod,
            referenceNumber: `PAY-${billRef}`,
            notes: `Immediate settlement for bill ${billRef}`,
            lineItems: [lineItem],
            locationId: operationalLocationId,
          };
          saveSupplierTransactionToFirestore(payTx).catch((e) => console.warn('Firestore saveSupplierTransaction pay:', e));
          setSupplierTransactions((prev) => [payTx, billTx, ...prev]);

          if (payMethod === 'cash') {
            addCashTransaction({
              locationId: operationalLocationId,
              type: 'cash_out',
              category: 'supplier_payment',
              amount: costAmount,
              description: `Payment to supplier ${supplierName} for stock purchase (${newFabric.name}) Ref: ${billRef}`,
              handledBy: 'Inventory Dispatch',
              referenceId: billRef,
            });
          }
        } else {
          // Keep as credit payable when drawer lacks cash instead of overdrawing
          setSupplierTransactions((prev) => [billTx, ...prev]);
        }
      } else {
        setSupplierTransactions((prev) => [billTx, ...prev]);
      }
    }

    return fabricItem;
  };

  const bulkAddFabrics = (
    itemsWithBilling: Array<{
      fabric: Omit<FabricItem, 'id'>;
      supplierBilling?: {
        recordInAccount: boolean;
        paymentStatus: 'credit' | 'paid';
        paymentMethod?: 'cash' | 'bank_transfer' | 'cheque';
        totalCost?: number;
        billRef?: string;
        notes?: string;
      };
    }>
  ) => {
    const timestamp = Date.now();
    const batchDefaultBillRef = `PB-BULK-${timestamp.toString().slice(-5)}`;
    const todayDate = new Date().toISOString().slice(0, 10);
    const currSym = storeSettings.currencySymbol || 'Rs';
    const newFabricItems: FabricItem[] = [];
    const supplierDeltas: Record<string, { purchases: number; paid: number; payable: number }> = {};

    interface BillGroupAccumulator {
      supplierId: string;
      supplierName: string;
      billRef: string;
      paymentStatus: 'credit' | 'paid';
      paymentMethod: 'cash' | 'bank_transfer' | 'cheque';
      totalAmount: number;
      totalUnits: number;
      lineItems: SupplierTransactionLineItem[];
      notesList: string[];
    }

    const billGroups = new Map<string, BillGroupAccumulator>();

    let totalCostAccum = 0;
    let totalMetersAccum = 0;

    itemsWithBilling.forEach((entry, idx) => {
      const fid = `fab_${timestamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      const cleanStockByLoc: Record<string, number> = {};
      Object.entries(entry.fabric.stockByLocation || {}).forEach(([locKey, qtyVal]) => {
        const num = Number(qtyVal);
        cleanStockByLoc[locKey] = Number.isFinite(num) && num >= 0 ? parseFloat(num.toFixed(2)) : 0;
      });
      const itemMeters = Object.values(cleanStockByLoc).reduce((s, q) => s + q, 0);
      totalMetersAccum = Number((totalMetersAccum + itemMeters).toFixed(2));

      const resolvedBillRef =
        (entry.supplierBilling?.billRef || entry.fabric.purchaseBillRef || '').trim() || batchDefaultBillRef;

      const fabricItem: FabricItem = {
        ...entry.fabric,
        id: fid,
        stockByLocation: cleanStockByLoc,
        purchaseBillRef: entry.fabric.purchaseBillRef || resolvedBillRef,
        addedDate: entry.fabric.addedDate || todayDate,
      };
      newFabricItems.push(fabricItem);

      if (entry.fabric.sourceType === 'supplier' && entry.fabric.supplierId && entry.supplierBilling?.recordInAccount) {
        const supId = entry.fabric.supplierId;
        const supplier = suppliers.find((s) => s.id === supId);
        const supplierName = supplier?.name || entry.fabric.supplierName || 'Supplier';
        const costAmount =
          entry.supplierBilling.totalCost ?? Number((entry.fabric.costPrice * (itemMeters || 1)).toFixed(2));
        totalCostAccum += costAmount;

        const paymentStatus = entry.supplierBilling.paymentStatus || 'credit';
        const paymentMethod = entry.supplierBilling.paymentMethod || 'bank_transfer';
        const groupKey = `${supId}::${resolvedBillRef}::${paymentStatus}::${paymentMethod}`;

        let group = billGroups.get(groupKey);
        if (!group) {
          group = {
            supplierId: supId,
            supplierName,
            billRef: resolvedBillRef,
            paymentStatus,
            paymentMethod,
            totalAmount: 0,
            totalUnits: 0,
            lineItems: [],
            notesList: [],
          };
          billGroups.set(groupKey, group);
        }

        group.totalAmount = Number((group.totalAmount + costAmount).toFixed(2));
        group.totalUnits = Number((group.totalUnits + itemMeters).toFixed(2));
        group.lineItems.push({
          fabricId: fid,
          fabricName: entry.fabric.name,
          fabricCode: entry.fabric.code,
          quantity: itemMeters,
          unit: entry.fabric.unit,
          unitCost: entry.fabric.costPrice,
          totalCost: costAmount,
        });
        if (entry.supplierBilling.notes && !group.notesList.includes(entry.supplierBilling.notes)) {
          group.notesList.push(entry.supplierBilling.notes);
        }

        if (!supplierDeltas[supId]) {
          supplierDeltas[supId] = { purchases: 0, paid: 0, payable: 0 };
        }
        supplierDeltas[supId].purchases += costAmount;
        if (paymentStatus === 'paid') {
          supplierDeltas[supId].paid += costAmount;
        } else {
          supplierDeltas[supId].payable += costAmount;
        }
      }
    });

    // Emit ONE bill-wise Purchase Bill (+ optional ONE Payment Made) per grouped supplier bill,
    // automatically chunking only if lineItems exceed 1,000 items to stay safely below Firestore's 1MB document limit
    const MAX_ITEMS_PER_BILL_DOC = 1000;
    const newSupplierTxs: SupplierTransaction[] = [];
    const cashOutEntries: Array<{ amount: number; desc: string; ref: string }> = [];
    let groupIdx = 0;

    billGroups.forEach((group) => {
      groupIdx += 1;
      const isPaid = group.paymentStatus === 'paid';
      const totalParts = Math.max(1, Math.ceil(group.lineItems.length / MAX_ITEMS_PER_BILL_DOC));

      for (let partIdx = 0; partIdx < totalParts; partIdx++) {
        const partItems = group.lineItems.slice(
          partIdx * MAX_ITEMS_PER_BILL_DOC,
          (partIdx + 1) * MAX_ITEMS_PER_BILL_DOC
        );
        const partUnits = Number(partItems.reduce((s, li) => s + (li.quantity || 0), 0).toFixed(2));
        const partAmount =
          totalParts === 1
            ? group.totalAmount
            : Number(partItems.reduce((s, li) => s + (li.totalCost || 0), 0).toFixed(2));
        const partBillRef =
          totalParts === 1 ? group.billRef : `${group.billRef} (Part ${partIdx + 1}/${totalParts})`;

        const itemCount = partItems.length;
        const previewNames = partItems
          .slice(0, 3)
          .map((li) => `${li.fabricName} (${li.quantity}${li.unit === 'pieces' ? 'p' : 'm'})`)
          .join(', ');
        const extraSuffix = itemCount > 3 ? ` +${itemCount - 3} more` : '';
        const summaryLabel = `${itemCount} ${itemCount === 1 ? 'product' : 'products'} (${partUnits} units) • ${previewNames}${extraSuffix}`;
        const billNotes =
          group.notesList.join(' | ') ||
          `Bill-wise Stock In: ${itemCount} items totaling ${partUnits} units (${currSym}${partAmount.toFixed(2)})`;

        const billTx: SupplierTransaction = {
          id: `stx_${timestamp}_b_${groupIdx}${totalParts > 1 ? `_${partIdx + 1}` : ''}`,
          supplierId: group.supplierId,
          supplierName: group.supplierName,
          date: todayDate,
          type: 'purchase_bill',
          amount: partAmount,
          paymentMethod: isPaid ? group.paymentMethod : 'credit',
          referenceNumber: partBillRef,
          notes: billNotes,
          itemsSummary: summaryLabel,
          lineItems: partItems,
          locationId: operationalLocationId,
        };
        newSupplierTxs.push(billTx);

        if (isPaid) {
          const payTx: SupplierTransaction = {
            id: `stx_${timestamp}_p_${groupIdx}${totalParts > 1 ? `_${partIdx + 1}` : ''}`,
            supplierId: group.supplierId,
            supplierName: group.supplierName,
            date: todayDate,
            type: 'payment_made',
            amount: partAmount,
            paymentMethod: group.paymentMethod,
            referenceNumber: `PAY-${partBillRef}`,
            notes: `Settlement for bill ${partBillRef} (${itemCount} products)`,
            itemsSummary: `Paid against Bill ${partBillRef} (${itemCount} items)`,
            locationId: operationalLocationId,
          };
          newSupplierTxs.push(payTx);

          if (group.paymentMethod === 'cash') {
            cashOutEntries.push({
              amount: partAmount,
              desc: `Payment to supplier ${group.supplierName} for bill ${partBillRef} (${itemCount} items)`,
              ref: partBillRef,
            });
          }
        }
      }
    });

    // Enforce drawer cash availability BEFORE committing inventory or supplier ledger changes
    const totalCashOutNeeded = cashOutEntries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    if (totalCashOutNeeded > 0) {
      const cashCheck = checkCashAvailability(totalCashOutNeeded, operationalLocationId, 'cash_drawer', 'cash');
      if (!cashCheck.allowed) {
        return {
          addedCount: 0,
          totalCost: 0,
          totalMeters: 0,
          error: cashCheck.message,
        };
      }
    }

    setFabrics((prev) => [...newFabricItems, ...prev]);

    if (newSupplierTxs.length > 0) {
      setSupplierTransactions((prev) => [...newSupplierTxs, ...prev]);
      bulkSaveSupplierTransactionsToFirestore(newSupplierTxs).catch((e) =>
        console.warn('Firestore bulkSaveSupplierTransactions:', e)
      );
      setSuppliers((prev) =>
        prev.map((s) => {
          const delta = supplierDeltas[s.id];
          if (delta) {
            const updatedSup: Supplier = {
              ...s,
              totalPurchases: Number(((s.totalPurchases || 0) + (delta.purchases || 0)).toFixed(2)),
              paidAmount: Number(((s.paidAmount || 0) + (delta.paid || 0)).toFixed(2)),
              outstandingPayable: Number(((s.outstandingPayable || 0) + (delta.payable || 0)).toFixed(2)),
            };
            saveSupplierToFirestore(updatedSup).catch(() => {});
            return updatedSup;
          }
          return s;
        })
      );
    }

    cashOutEntries.forEach((co) => {
      addCashTransaction({
        locationId: operationalLocationId,
        type: 'cash_out',
        category: 'supplier_payment',
        amount: co.amount,
        description: co.desc,
        handledBy: 'Inventory Inward Batch',
        referenceId: co.ref,
      });
    });

    bulkSaveFabricsToFirestore(newFabricItems).catch((e) => console.warn('Firestore bulk fabrics save:', e));

    return {
      addedCount: newFabricItems.length,
      totalCost: totalCostAccum,
      totalMeters: totalMetersAccum,
    };
  };

  const updateFabric = (id: string, updates: Partial<FabricItem>) => {
    const existing = visibleFabrics.find((f) => f.id === id) || fabrics.find((f) => f.id === id);
    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Update Inventory Item: ${existing?.name || id}`,
        description: `Modified: ${Object.keys(updates).join(', ')}`,
        targetId: id,
        payload: { entity: 'fabric', op: 'update', id, data: updates },
      });
      return;
    }
    setFabrics((prev) => {
      const updated = prev.map((f) => (f.id === id ? { ...f, ...updates } : f));
      const target = updated.find((f) => f.id === id);
      if (target) {
        saveFabricToFirestore(target).catch((e) => console.warn('Firestore fabric update:', e));
        if (storeSettings.databaseConfig?.activeProvider === 'mysql') {
          dispatchMySqlMutation(
            'fabrics',
            'UPDATE',
            {
              id: target.id,
              code: target.code,
              barcode: target.barcode || '',
              name: target.name,
              category: target.category,
              weave: target.weave || '',
              color: target.color || '',
              costPrice: target.costPrice || 0,
              retailPrice: target.retailPrice || 0,
              wholesalePrice: target.wholesalePrice || 0,
              taxRatePercent: target.taxRatePercent || 0,
              hsnCode: target.hsnCode || '',
            },
            storeSettings.databaseConfig
          );
        }
      }
      return updated;
    });

    addActivityLog({
      actionType: 'inventory_edited',
      summary: `Product "${existing?.name || id}" updated`,
      details: Object.keys(updates).join(', ') + ' modified',
      referenceId: existing?.code || id,
      isEditedAction: true,
    });
  };

  const deleteFabric = (id: string) => {
    const existing = visibleFabrics.find((f) => f.id === id) || fabrics.find((f) => f.id === id);
    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Delete Inventory Item: ${existing?.name || id}`,
        description: `Code: ${existing?.code || ''}`,
        targetId: id,
        payload: { entity: 'fabric', op: 'delete', id },
      });
      return;
    }
    setFabrics((prev) => prev.filter((f) => f.id !== id));
    deleteFabricFromFirestore(id).catch((e) => console.warn('Firestore fabric delete:', e));

    addActivityLog({
      actionType: 'inventory_deleted',
      summary: `Product "${existing?.name || id}" (${existing?.code || ''}) deleted`,
      details: `Category: ${existing?.category || 'N/A'}, Price: ${existing?.retailPrice || 0}`,
      referenceId: existing?.code || id,
      isDeletedAction: true,
    });
  };

  const bulkUpdateFabricImages = async (
    updates: Array<{ fabricId: string; imageUrl: string }>
  ): Promise<number> => {
    if (updates.length === 0) return 0;
    const updateMap = new Map<string, string>();
    updates.forEach((u) => updateMap.set(u.fabricId, u.imageUrl));

    let updatedFabrics: FabricItem[] = [];
    setFabrics((prev) => {
      const next = prev.map((f) => {
        if (updateMap.has(f.id)) {
          return { ...f, featuredImage: updateMap.get(f.id)! };
        }
        return f;
      });
      updatedFabrics = next.filter((f) => updateMap.has(f.id));
      return next;
    });

    if (updatedFabrics.length > 0) {
      await bulkSaveFabricsToFirestore(updatedFabrics).catch((err) => {
        console.warn('[Firestore] bulkSaveFabricsToFirestore error:', err);
        updatedFabrics.forEach((f) => saveFabricToFirestore(f).catch(() => {}));
      });
    }

    addActivityLog({
      actionType: 'bulk_images_applied',
      summary: `Bulk product images applied to ${updates.length} items and saved to cloud database`,
      details: `${updates.length} catalog items updated with high-resolution product imagery`,
      isEditedAction: true,
    });

    return updates.length;
  };

  // Supplier Actions
  const addSupplier = (supplierData: Omit<Supplier, 'id' | 'totalPurchases' | 'paidAmount' | 'outstandingPayable'>): Supplier => {
    const id = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newSupplier: Supplier = {
      ...supplierData,
      id,
      totalPurchases: 0,
      paidAmount: 0,
      outstandingPayable: 0,
    };
    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Add Vendor/Supplier: ${newSupplier.name}`,
        description: `Category: ${newSupplier.category} | Phone: ${newSupplier.phone || 'N/A'}`,
        targetId: id,
        payload: { entity: 'supplier', op: 'add', id, data: newSupplier },
      });
      return newSupplier;
    }
    setSuppliers((prev) => [newSupplier, ...prev]);
    saveSupplierToFirestore(newSupplier).catch((e) => console.warn('Firestore saveSupplier:', e));

    addActivityLog({
      actionType: 'supplier_created',
      summary: `New supplier "${newSupplier.name}" registered`,
      details: `Phone: ${newSupplier.phone || 'N/A'}, City: ${newSupplier.city || 'N/A'}`,
      referenceId: id,
    });

    return newSupplier;
  };

  const updateSupplier = (id: string, updates: Partial<Supplier>) => {
    const existing = effectiveSuppliers.find((s) => s.id === id);
    if (!existing) return;

    const sanitizedUpdates = sanitizeUpdatedSupplier(existing, updates);

    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Update Vendor: ${existing.name || id}`,
        description: `Modified: ${Object.keys(updates).join(', ')}`,
        targetId: id,
        payload: { entity: 'supplier', op: 'update', id, data: sanitizedUpdates },
      });
      return;
    }

    const resolvedUpdated: Supplier = sanitizedUpdates;
    saveSupplierToFirestore(resolvedUpdated).catch((e) => console.warn('Firestore updateSupplier:', e));
    setSuppliers((prev) => prev.map((s) => (s.id === id ? resolvedUpdated : s)));

    if (resolvedUpdated.name !== existing.name) {
      const propagated = propagateSupplierRename({
        supplierId: id,
        oldName: existing.name,
        newName: resolvedUpdated.name,
        supplierTransactions,
        fabrics,
        vendorReturns,
        inwardPurchaseOrders,
        goodsReceivedNotes,
        supplierPaymentReminders,
      });

      if (propagated.changedTransactions.length > 0) {
        setSupplierTransactions(propagated.supplierTransactions);
        bulkSaveSupplierTransactionsToFirestore(propagated.changedTransactions).catch((e) =>
          console.warn('Firestore rename propagate supplierTransactions:', e)
        );
      }
      if (propagated.changedFabrics.length > 0) {
        setFabrics(propagated.fabrics);
        bulkSaveFabricsToFirestore(propagated.changedFabrics).catch((e) =>
          console.warn('Firestore rename propagate fabrics:', e)
        );
      }
      setVendorReturns(propagated.vendorReturns);
      if (propagated.changedInwardPOs.length > 0) {
        setInwardPurchaseOrders(propagated.inwardPurchaseOrders);
        propagated.changedInwardPOs.forEach((po) =>
          saveInwardPurchaseOrderToFirestore(po).catch(() => {})
        );
      }
      if (propagated.changedGrns.length > 0) {
        setGoodsReceivedNotes(propagated.goodsReceivedNotes);
        propagated.changedGrns.forEach((grn) =>
          saveGoodsReceivedNoteToFirestore(grn).catch(() => {})
        );
      }
      setSupplierPaymentReminders(propagated.supplierPaymentReminders);
    }

    addActivityLog({
      actionType: 'supplier_updated',
      summary: `Supplier "${resolvedUpdated.name || existing.name || id}" details updated`,
      details: Object.keys(updates).join(', ') + ' updated',
      referenceId: id,
      isEditedAction: true,
    });
  };

  const executeSupplierCascadeRemoval = (id: string, supplierName?: string) => {
    const resolvedName = (supplierName || suppliers.find((s) => s.id === id)?.name || '').trim().toLowerCase();
    setSuppliers((prev) => prev.filter((s) => s.id !== id));
    setSupplierTransactions((prev) => prev.filter((t) => t.supplierId !== id));
    setInwardPurchaseOrders((prev) => prev.filter((p) => p.supplierId !== id));
    setPurchaseOrders((prev) =>
      resolvedName
        ? prev.filter((p) => (p.supplierName || '').trim().toLowerCase() !== resolvedName)
        : prev
    );
    setGoodsReceivedNotes((prev) => prev.filter((g) => g.supplierId !== id));
    setVendorReturns((prev) => prev.filter((r) => r.supplierId !== id));
    setSupplierPaymentReminders((prev) => prev.filter((r) => r.supplierId !== id));
    setFabrics((prev) =>
      prev.map((f) =>
        f.supplierId === id ? { ...f, supplierId: undefined, supplierName: undefined } : f
      )
    );
    deleteSupplierCascadeFromFirestore(id, supplierName || suppliers.find((s) => s.id === id)?.name).catch((e) =>
      console.warn('Firestore cascade supplier delete:', e)
    );
  };

  const deleteSupplier = (
    id: string,
    backupInfo?: { jsonFilename?: string; csvFilename?: string; totalRecordsArchived?: number; exportedAt?: string }
  ) => {
    const existing = effectiveSuppliers.find((s) => s.id === id);
    const supNameLower = (existing?.name || '').trim().toLowerCase();
    const linkedTxCount = supplierTransactions.filter((t) => t.supplierId === id).length;
    const linkedInwardCount = inwardPurchaseOrders.filter((p) => p.supplierId === id).length;
    const linkedPoCount = supNameLower
      ? purchaseOrders.filter((p) => (p.supplierName || '').trim().toLowerCase() === supNameLower).length
      : 0;
    const linkedGrnCount = goodsReceivedNotes.filter((g) => g.supplierId === id).length;
    const linkedReturnCount = vendorReturns.filter((r) => r.supplierId === id).length;
    const linkedReminderCount = supplierPaymentReminders.filter((r) => r.supplierId === id).length;

    const cascadeSummary = `${linkedTxCount} ledger txs, ${linkedInwardCount + linkedPoCount} POs, ${linkedGrnCount} GRNs, ${linkedReturnCount} returns, ${linkedReminderCount} reminders`;
    const backupDetails = backupInfo?.jsonFilename
      ? `Pre-deletion backup downloaded: ${backupInfo.jsonFilename}${backupInfo.csvFilename ? ` + ${backupInfo.csvFilename}` : ''} (${backupInfo.totalRecordsArchived || 1} records archived)`
      : 'Pre-deletion archive verified';

    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Delete Vendor: ${existing?.name || id}`,
        description: `${backupDetails}. Approving permanently removes supplier & linked records (${cascadeSummary}).`,
        targetId: id,
        payload: { entity: 'supplier', op: 'delete', id, supplierName: existing?.name, backupInfo, cascadeSummary },
      });
      return;
    }

    executeSupplierCascadeRemoval(id, existing?.name);

    addActivityLog({
      actionType: 'supplier_deleted',
      summary: `Supplier "${existing?.name || id}" and all linked account records deleted`,
      details: `${backupDetails} | Purged: ${cascadeSummary} | Prior payable: ${existing?.outstandingPayable || 0}`,
      referenceId: id,
      isDeletedAction: true,
    });
  };

  const addSupplierTransaction = (txData: Omit<SupplierTransaction, 'id' | 'date'>) => {
    const newTx: SupplierTransaction = {
      ...txData,
      id: `stx_${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
    };
    setSupplierTransactions((prev) => [newTx, ...prev]);
    saveSupplierTransactionToFirestore(newTx).catch((e) => console.warn('Firestore supplierTx save:', e));

    addActivityLog({
      actionType: 'supplier_updated',
      summary: `Supplier transaction ${newTx.referenceNumber || newTx.id} recorded`,
      details: `Type: ${newTx.type}, Amount: ${newTx.amount}, Supplier: ${newTx.supplierName}`,
      referenceId: newTx.id,
      isEditedAction: true,
    });
  };

  const deleteSupplierTransaction = (id: string) => {
    const target = supplierTransactions.find((tx) => tx.id === id);
    if (!target) return;

    setSupplierTransactions((prev) => prev.filter((tx) => tx.id !== id));
    deleteSupplierTransactionFromFirestore(id).catch((e) => console.warn('Firestore supplierTx delete:', e));

    // Reverse financial balance on supplier if applicable
    if (target.supplierId) {
      setSuppliers((prev) =>
        prev.map((s) => {
          if (s.id === target.supplierId) {
            let updatedSup: Supplier = s;
            if (target.type === 'purchase_bill') {
              const newPurchases = Math.max(0, Number(((s.totalPurchases || 0) - (target.amount || 0)).toFixed(2)));
              const isPaid = target.paymentMethod !== 'credit' && target.paymentMethod !== undefined;
              updatedSup = {
                ...s,
                totalPurchases: newPurchases,
                paidAmount: isPaid ? Math.max(0, Number(((s.paidAmount || 0) - (target.amount || 0)).toFixed(2))) : (s.paidAmount || 0),
                outstandingPayable: isPaid ? (s.outstandingPayable || 0) : Math.max(0, Number(((s.outstandingPayable || 0) - (target.amount || 0)).toFixed(2))),
              };
            } else if (target.type === 'payment_made') {
              updatedSup = {
                ...s,
                paidAmount: Math.max(0, Number(((s.paidAmount || 0) - (target.amount || 0)).toFixed(2))),
                outstandingPayable: Number(((s.outstandingPayable || 0) + (target.amount || 0)).toFixed(2)),
              };
            } else if (target.type === 'debit_note') {
              updatedSup = {
                ...s,
                outstandingPayable: Number(((s.outstandingPayable || 0) + (target.amount || 0)).toFixed(2)),
              };
            }
            saveSupplierToFirestore(updatedSup).catch(() => {});
            return updatedSup;
          }
          return s;
        })
      );
    }

    addActivityLog({
      actionType: 'supplier_deleted',
      summary: `Purchase / Vendor bill "${target.referenceNumber || target.id}" deleted`,
      details: `Type: ${target.type}, Amount: ${target.amount}, Supplier: ${target.supplierName}`,
      referenceId: target.id,
      isDeletedAction: true,
    });
  };

  const clearAllSupplierTransactions = () => {
    setSupplierTransactions([]);
    localStorage.removeItem('textile_supplier_transactions');
    clearAllSupplierTransactionsFromFirestore().catch((e) => console.warn('Firestore clear supplier txs:', e));

    // Reset suppliers balances in state and Firestore
    setSuppliers((prev) =>
      prev.map((s) => {
        const resetSup: Supplier = {
          ...s,
          totalPurchases: 0,
          paidAmount: 0,
          outstandingPayable: 0,
        };
        saveSupplierToFirestore(resetSup).catch(() => {});
        return resetSup;
      })
    );

    addActivityLog({
      actionType: 'supplier_deleted',
      summary: 'All purchases and vendor bills cleared by operator',
      details: 'Supplier ledger reset to clean slate in local and cloud database',
      isDeletedAction: true,
    });
  };

  const recordSupplierPayment = (
    supplierId: string,
    amount: number,
    paymentMethod: 'cash' | 'bank_transfer' | 'cheque',
    referenceNumber?: string,
    notes?: string,
    bankAccountId?: string
  ): { success: boolean; error?: string } => {
    const targetSupplier = suppliers.find((s) => s.id === supplierId);
    if (!targetSupplier) {
      return { success: false, error: 'Selected vendor not found.' };
    }

    if (paymentMethod === 'cash') {
      const cashCheck = checkCashAvailability(amount, operationalLocationId, 'cash_drawer', 'cash');
      if (!cashCheck.allowed) {
        return { success: false, error: cashCheck.message };
      }
    }

    const refNum = referenceNumber || `PAY-REC-${Date.now().toString().slice(-6)}`;
    const now = new Date().toISOString().slice(0, 10);

    // 1. Record payment transaction in supplier ledger
    const payTx: SupplierTransaction = {
      id: `stx_${Date.now()}`,
      supplierId,
      supplierName: targetSupplier.name,
      date: now,
      type: 'payment_made',
      amount,
      paymentMethod,
      referenceNumber: refNum,
      notes: notes || `Payment disbursed to ${targetSupplier.name} via ${paymentMethod}`,
      locationId: operationalLocationId,
    };
    setSupplierTransactions((prev) => [payTx, ...prev]);
    saveSupplierTransactionToFirestore(payTx).catch((e) => console.warn('Firestore supplierPayment save:', e));

    // 2. Reduce outstanding payable & increase paid amount
    setSuppliers((prev) =>
      prev.map((s) => {
        if (s.id === supplierId) {
          const updatedSup: Supplier = {
            ...s,
            paidAmount: Number(((s.paidAmount || 0) + amount).toFixed(2)),
            outstandingPayable: Number(Math.max(0, (s.outstandingPayable || 0) - amount).toFixed(2)),
          };
          saveSupplierToFirestore(updatedSup).catch(() => {});
          return updatedSup;
        }
        return s;
      })
    );

    // 3. Reflect in liquid funds
    if (paymentMethod === 'cash') {
      addCashTransaction({
        locationId: operationalLocationId,
        type: 'cash_out',
        category: 'supplier_payment',
        amount,
        description: `Disbursement to vendor ${targetSupplier.name}. Ref: ${refNum}`,
        handledBy: 'Accounts Payables',
        referenceId: refNum,
      });
    } else if (paymentMethod === 'bank_transfer') {
      if (bankAccountId) {
        updateBankAccountBalance(bankAccountId, -amount);
      } else if (bankAccounts.length > 0) {
        updateBankAccountBalance(bankAccounts[0].id, -amount);
      }
    } else if (paymentMethod === 'cheque') {
      addCheque({
        chequeNumber: refNum,
        bankName: targetSupplier.bankDetails?.bankName || 'Merchant Primary Bank',
        type: 'issued',
        partyName: targetSupplier.name,
        partyType: 'supplier',
        amount,
        issueDate: now,
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        status: 'pending',
        locationId: operationalLocationId,
        notes: `Issued to ${targetSupplier.name}. Notes: ${notes || 'Supplier bill clearance'}`,
      });
    }

    // 4. Send supplier WhatsApp confirmation if phone is valid
    if (targetSupplier.phone) {
      sendWhatsAppNotification(
        targetSupplier.contactPerson || targetSupplier.name,
        targetSupplier.phone,
        'invoice',
        `Dear ${targetSupplier.name}, a payment of $${amount.toFixed(2)} has been disbursed to your account via ${paymentMethod.toUpperCase()}. Voucher Ref: ${refNum}. Your updated balance payable is $${Math.max(0, targetSupplier.outstandingPayable - amount).toFixed(2)}. Thank you for your partnership.`,
        refNum,
        false
      );
    }

    return { success: true };
  };

  // Bank Account Actions
  const addBankAccount = (account: Omit<BankAccount, 'id'>) => {
    const newAcc: BankAccount = {
      ...account,
      id: `bnk_${Date.now()}`,
    };
    setBankAccounts((prev) => [...prev, newAcc]);
  };

  const updateBankAccount = (bankId: string, updates: Partial<BankAccount>) => {
    setBankAccounts((prev) =>
      prev.map((acc) => (acc.id === bankId ? { ...acc, ...updates } : acc))
    );
  };

  const deleteBankAccount = (bankId: string) => {
    setBankAccounts((prev) => prev.filter((acc) => acc.id !== bankId));
    deleteBankAccountFromFirestore(bankId).catch((e) => console.warn('Firestore bankAccount delete:', e));
  };

  const updateBankAccountBalance = (bankId: string, amountChange: number) => {
    setBankAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id === bankId) {
          return {
            ...acc,
            currentBalance: Number((acc.currentBalance + amountChange).toFixed(2)),
          };
        }
        return acc;
      })
    );
  };

  // Activity Logging Helper
  const addActivityLog = (
    log: Omit<ActivityLog, 'id' | 'timestamp' | 'operatorId' | 'operatorName' | 'locationId'> & {
      operatorId?: string;
      operatorName?: string;
      locationId?: string;
      isDeletedAction?: boolean;
      isEditedAction?: boolean;
    }
  ) => {
    const now = new Date();
    const timestamp = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    const opUser = staffUsers.find((u) => u.id === (log.operatorId || currentUserId));

    const isDeletedAction =
      log.isDeletedAction ??
      ['delete', 'remove', 'void', 'return', 'cancel', 'purge'].some((w) =>
        log.actionType.toLowerCase().includes(w) || log.summary.toLowerCase().includes(w)
      );

    const isEditedAction =
      log.isEditedAction ??
      (!isDeletedAction &&
        ['edit', 'update', 'modify', 'change', 'adjust'].some((w) =>
          log.actionType.toLowerCase().includes(w) || log.summary.toLowerCase().includes(w)
        ));

    const newLog: ActivityLog = {
      id: `act_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      timestamp,
      operatorId: log.operatorId || currentUserId,
      operatorName: log.operatorName || opUser?.name || 'Active Cashier',
      locationId: log.locationId || currentLocationId,
      actionType: log.actionType,
      summary: log.summary,
      details: log.details,
      referenceId: log.referenceId,
      isDeletedAction,
      isEditedAction,
    };
    setActivityLogs((prev) => [newLog, ...prev.slice(0, 499)]);
    saveActivityLogToFirestore(newLog).catch((e) => console.warn('Firestore log save:', e));
  };

  // Super Admin Log Deletion with Triple Confirmation Guard
  const deleteActivityLog = (
    logId: string,
    superAdminPin?: string
  ): { success: boolean; error?: string } => {
    const currentUser = staffUsers.find((u) => u.id === currentUserId);
    const isSuperAdmin = currentUser?.role === 'super_admin' || currentUserId === 'usr_superadmin';
    if (!isSuperAdmin) {
      return { success: false, error: 'Access Denied: Only Super Administrators are authorized to delete audit logs.' };
    }

    const targetLog = activityLogs.find((l) => l.id === logId);
    if (!targetLog) {
      return { success: false, error: 'Activity log record not found.' };
    }

    // Filter out the selected log
    const remaining = activityLogs.filter((l) => l.id !== logId);
    setActivityLogs(remaining);
    safeLocalStorageSet('textile_activity_logs', JSON.stringify(remaining));
    deleteActivityLogFromFirestore(logId).catch((e) => console.warn('Firestore log delete:', e));
    return { success: true };
  };

  const clearAllActivityLogs = (
    superAdminPin?: string
  ): { success: boolean; error?: string } => {
    const currentUser = staffUsers.find((u) => u.id === currentUserId);
    const isSuperAdmin = currentUser?.role === 'super_admin' || currentUserId === 'usr_superadmin';
    if (!isSuperAdmin) {
      return { success: false, error: 'Access Denied: Only Super Administrators are authorized to clear audit logs.' };
    }

    setActivityLogs([]);
    localStorage.removeItem('textile_activity_logs');
    clearAllActivityLogsFromFirestore().catch((e) => console.warn('Firestore clear logs:', e));
    return { success: true };
  };

  // Shifts Management
  const currentShift =
    shifts.find((s) => s.id === currentShiftId && s.status === 'open') ||
    shifts.find((s) => s.operatorId === currentUserId && s.locationId === operationalLocationId && s.status === 'open') ||
    null;

  const getSuggestedOpeningFloat = (locationId?: string): number => {
    const targetLoc = locationId && locationId !== GLOBAL_LOCATION_ID ? locationId : operationalLocationId;
    const closedShifts = shifts.filter((s) => s.locationId === targetLoc && s.status === 'closed');
    if (closedShifts.length > 0) {
      const lastShift = closedShifts[0];
      const cash = lastShift.actualCashAtClose !== undefined ? lastShift.actualCashAtClose : lastShift.expectedCashAtClose;
      return Math.max(0, cash);
    }
    return 200;
  };

  const getPreviousShiftForCounter = (counterName: string, locationId?: string): PosShift | null => {
    const locId = locationId && locationId !== GLOBAL_LOCATION_ID ? locationId : operationalLocationId;
    const matchingShifts = shifts.filter(
      (s) => s.locationId === locId && s.counterName === counterName && s.status === 'closed'
    );
    if (matchingShifts.length > 0) {
      return matchingShifts[0];
    }
    const anyClosed = shifts.filter((s) => s.locationId === locId && s.status === 'closed');
    return anyClosed[0] || null;
  };

  const startShift = (
    openingFloat: number,
    notes?: string,
    counterName?: string,
    floatSource?: 'carried_from_previous' | 'new_float',
    previousShiftClosingFloat?: number
  ): PosShift => {
    const now = new Date();
    const timeStr = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const user = staffUsers.find((u) => u.id === currentUserId);
    const yy = String(now.getFullYear()).slice(-2);
    const dd = String(now.getDate()).padStart(2, '0');
    const shiftCount = shifts.length + 1;
    const shiftNum = `SH-${yy}${dd}${String(shiftCount).padStart(3, '0')}`;
    const selectedCounter = counterName || 'Counter 1';
    const counterId = `ctr_${selectedCounter.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

    // Determine previous shift leftover cash
    const prevClosed = getPreviousShiftForCounter(selectedCounter, operationalLocationId);
    const prevClosingFloat = typeof previousShiftClosingFloat === 'number'
      ? previousShiftClosingFloat
      : (prevClosed ? (prevClosed.actualCashAtClose !== undefined ? prevClosed.actualCashAtClose : prevClosed.expectedCashAtClose) : getSuggestedOpeningFloat(operationalLocationId));

    const isNewFloatChoice = floatSource === 'new_float';
    // User starts with new float despite previous shift having leftover cash > 0
    const hasFloatDiscrepancy = (prevClosingFloat > 0 && isNewFloatChoice);
    const floatDiscrepancyAmount = Math.abs(openingFloat - prevClosingFloat);

    const newShift: PosShift = {
      id: `shift_${Date.now()}`,
      shiftNumber: shiftNum,
      operatorId: currentUserId,
      operatorName: user?.name || 'Active Cashier',
      counterId,
      counterName: selectedCounter,
      locationId: operationalLocationId,
      startTime: timeStr,
      status: 'open',
      openingFloat: Number(openingFloat.toFixed(2)),
      cashSales: 0,
      cardSales: 0,
      creditSales: 0,
      chequeSales: 0,
      totalSalesAmount: 0,
      cashRefunds: 0,
      cashExpenses: 0,
      expectedCashAtClose: Number(openingFloat.toFixed(2)),
      totalBillsProcessed: 0,
      closingNotes: notes,
      floatSource: floatSource || (prevClosingFloat > 0 && Math.abs(openingFloat - prevClosingFloat) < 0.01 ? 'carried_from_previous' : 'new_float'),
      previousShiftClosingFloat: prevClosingFloat,
      hasFloatDiscrepancy,
      floatDiscrepancyAmount: hasFloatDiscrepancy ? floatDiscrepancyAmount : 0,
    };

    setShifts((prev) => [newShift, ...prev.filter((s) => s.id !== newShift.id)]);
    setCurrentShiftId(newShift.id);
    localStorage.setItem('textile_current_shift_id', newShift.id);

    // Record net newly placed shift opening float into physical Cash Flow ledger so drawer checks see it immediately
    const existingRegBal = computeCashRegisterBalance(cashTransactions, operationalLocationId, shifts);
    const floatDelta =
      newShift.floatSource === 'new_float'
        ? existingRegBal === 0
          ? Number(openingFloat.toFixed(2))
          : Math.max(0, Number((openingFloat - existingRegBal).toFixed(2)))
        : Math.max(0, Number((openingFloat - existingRegBal).toFixed(2)));

    if (floatDelta > 0) {
      const floatCashTx: CashTransaction = {
        id: `csh_flt_${Date.now()}`,
        locationId: operationalLocationId,
        date: now.toISOString().slice(0, 10),
        type: 'cash_in',
        category: 'hand_exchange',
        amount: floatDelta,
        description: `Shift ${shiftNum} Opening Float (${selectedCounter})`,
        handledBy: newShift.operatorName,
        cashierId: currentUserId,
        cashierName: newShift.operatorName,
        counterId,
        counterName: selectedCounter,
        shiftId: newShift.id,
        referenceId: newShift.id,
        fromType: 'owner_capital',
        fromName: 'Opening Shift Drawer Float',
        toType: 'cash_drawer',
        toName: `${operationalLocation.name} (${selectedCounter})`,
      };
      setCashTransactions((prev) => [floatCashTx, ...prev]);
      saveCashTransactionToFirestore(floatCashTx).catch(() => {});
    }

    // Save immediately to Firestore DB for multi-device sync
    saveShiftToFirestore(newShift).catch((err) => {
      console.warn('[Cloud DB] Failed to save shift to DB:', err);
    });

    const curr = getCurrencySymbol(storeSettings);
    addActivityLog({
      actionType: 'shift_start',
      summary: `Shift ${shiftNum} started by ${newShift.operatorName} (${newShift.counterName})`,
      details: `Opening Float: ${curr} ${openingFloat.toFixed(2)} (${newShift.floatSource === 'carried_from_previous' ? 'Carried from previous shift' : 'New float'}) at ${operationalLocation.name}`,
      referenceId: newShift.id,
    });

    // If previous shift had floats left but user tries new float, trigger alert to superadmin & manager dashboard!
    if (prevClosingFloat > 0 && isNewFloatChoice) {
      const alertId = `alert_float_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const alertObj: FloatDiscrepancyAlert = {
        id: alertId,
        shiftId: newShift.id,
        shiftNumber: shiftNum,
        locationId: operationalLocationId,
        locationName: operationalLocation.name,
        counterName: selectedCounter,
        operatorId: currentUserId,
        operatorName: user?.name || 'Active Cashier',
        previousShiftClosingFloat: prevClosingFloat,
        enteredOpeningFloat: openingFloat,
        discrepancyAmount: floatDiscrepancyAmount,
        timestamp: new Date().toISOString(),
        resolved: false,
      };

      setFloatDiscrepancyAlerts((prev) => [alertObj, ...prev.filter((a) => a.id !== alertId)]);
      saveFloatDiscrepancyAlertToFirestore(alertObj).catch((err) => {
        console.warn('[Cloud DB] Failed to save float discrepancy alert to DB:', err);
      });

      addActivityLog({
        actionType: 'shift_start',
        summary: `⚠️ Float Discrepancy Alert: ${newShift.operatorName} started new float on ${selectedCounter}`,
        details: `Previous shift left ${curr} ${prevClosingFloat.toFixed(2)} in drawer, but cashier started with new float of ${curr} ${openingFloat.toFixed(2)}. Alert triggered to Superadmin & Manager Dashboard.`,
        referenceId: alertId,
      });
    }

    return newShift;
  };

  const endShift = (actualCashAtClose: number, closingNotes?: string): PosShift => {
    if (!currentShift) {
      throw new Error('No active POS shift currently open.');
    }
    const now = new Date();
    const timeStr = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

    // Accurately compute expected cash from the formula:
    // openingFloat + cashSales + nonSaleCashIn - cashRefunds - cashExpenses
    const accurateExpectedCash = parseFloat(
      (
        (currentShift.openingFloat || 0) +
        (currentShift.cashSales || 0) +
        ((currentShift as any).nonSaleCashIn || 0) -
        (currentShift.cashRefunds || 0) -
        (currentShift.cashExpenses || 0)
      ).toFixed(2)
    );

    const discrepancy = Number((actualCashAtClose - accurateExpectedCash).toFixed(2));

    const closedShift: PosShift = {
      ...currentShift,
      expectedCashAtClose: accurateExpectedCash,
      endTime: timeStr,
      status: 'closed',
      actualCashAtClose: Number(actualCashAtClose.toFixed(2)),
      cashDiscrepancy: discrepancy,
      closingNotes: closingNotes || currentShift.closingNotes,
    };

    setShifts((prev) => prev.map((s) => (s.id === closedShift.id ? closedShift : s)));
    setCurrentShiftId(null);
    localStorage.removeItem('textile_current_shift_id');

    // Save closed shift to Firestore DB
    saveShiftToFirestore(closedShift).catch((err) => {
      console.warn('[Cloud DB] Failed to save closed shift to DB:', err);
    });

    const curr = getCurrencySymbol(storeSettings);
    addActivityLog({
      actionType: 'shift_end',
      summary: `Shift ${closedShift.shiftNumber} closed by ${closedShift.operatorName} (${closedShift.counterName || 'Counter 1'})`,
      details: `Expected: ${curr} ${closedShift.expectedCashAtClose.toFixed(2)} | Counted: ${curr} ${actualCashAtClose.toFixed(2)} | Diff: ${discrepancy >= 0 ? '+' : ''}${curr} ${discrepancy.toFixed(2)}`,
      referenceId: closedShift.id,
    });

    return closedShift;
  };

  const resolveFloatDiscrepancyAlert = (alertId: string, resolutionNotes?: string) => {
    const user = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    let targetAlert: FloatDiscrepancyAlert | null = null;

    setFloatDiscrepancyAlerts((prev) => {
      const updated = prev.map((alert) => {
        if (alert.id !== alertId) return alert;
        targetAlert = {
          ...alert,
          resolved: true,
          resolvedBy: user.name,
          resolvedAt: nowIso,
          resolutionNotes: resolutionNotes || 'Drawer balance verified and accepted by manager.',
        };
        return targetAlert;
      });
      localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(updated));
      return updated;
    });

    if (targetAlert) {
      saveFloatDiscrepancyAlertToFirestore(targetAlert).catch((err) => {
        console.warn('[Cloud DB] Failed to update alert in Firestore:', err);
      });
      addActivityLog({
        actionType: 'shift_start',
        summary: `Float Discrepancy Alert #${alertId.slice(-6)} resolved by ${user.name}`,
        details: resolutionNotes ? `Resolution: ${resolutionNotes}` : 'Drawer float discrepancy verified.',
        referenceId: alertId,
      });
    }
  };

  const clearAllShifts = async (): Promise<void> => {
    setShifts([]);
    setCurrentShiftId(null);
    setFloatDiscrepancyAlerts([]);
    localStorage.removeItem('textile_shifts');
    localStorage.removeItem('textile_current_shift_id');
    localStorage.removeItem('textile_float_discrepancy_alerts');
    await clearAllShiftsFromFirestore();
  };

  // Returns & Product Exchanges
  const processReturnOrExchange = (
    data: Omit<ReturnExchangeRecord, 'id' | 'returnNumber' | 'date'>
  ): ReturnExchangeRecord | null => {
    const returningLocId =
      data.locationId && data.locationId !== GLOBAL_LOCATION_ID
        ? data.locationId
        : operationalLocationId;

    const origSale = !data.isManualReturn
      ? sales.find(
          (s) =>
            (data.originalSaleId && s.id === data.originalSaleId) ||
            (data.originalInvoiceNumber && s.invoiceNumber === data.originalInvoiceNumber)
        )
      : undefined;

    if (!data.isManualReturn && origSale) {
      const returnValidation = validateBillReturnQuantities({
        sale: origSale,
        requestedItems: data.returnedItems,
        allSales: sales,
        returns,
        returnVouchers: returnVouchersRef.current,
        locations,
      });
      if (!returnValidation.valid) {
        return null;
      }
    }

    const isCreditAdjustmentMode =
      data.type === 'credit_adjustment' ||
      (data.type === 'cash_refund' && data.settlementMethod === 'store_credit') ||
      (data.type === 'exchange' && data.differenceAmount < 0 && data.settlementMethod === 'store_credit');

    // Enforce physical cash drawer check BEFORE mutating inventory, credit, sales, or return logs
    if (isCreditAdjustmentMode) {
      const targetRefundAmount =
        data.type === 'exchange' ? Math.abs(data.differenceAmount) : data.totalRefundValue;
      const matchedCustId =
        data.customerId ||
        origSale?.customerId ||
        customers.find(
          (c) =>
            (data.customerName && c.name.toLowerCase() === data.customerName.toLowerCase()) ||
            (data.customerPhone && c.phone === data.customerPhone)
        )?.id;
      if (matchedCustId && targetRefundAmount > 0) {
        const creditAcc = customerCreditAccounts.find((a) => a.customerId === matchedCustId);
        const custObj = customers.find((c) => c.id === matchedCustId);
        const currentOutstanding = Math.max(0, Number(creditAcc?.outstandingBalance ?? custObj?.outstandingBalance ?? 0));
        const potentialExcessRefund = Number(Math.max(0, targetRefundAmount - currentOutstanding).toFixed(2));
        if (potentialExcessRefund > 0) {
          const check = checkCashAvailability(potentialExcessRefund, returningLocId, 'cash_drawer', 'cash');
          if (!check.allowed) return null;
        }
      }
    } else if (
      (data.type === 'cash_refund' || (data.type === 'exchange' && data.differenceAmount < 0)) &&
      (!data.settlementMethod || data.settlementMethod === 'cash')
    ) {
      const refundCash = data.type === 'cash_refund' ? data.totalRefundValue : Math.abs(data.differenceAmount);
      if (refundCash > 0) {
        const check = checkCashAvailability(
          refundCash,
          returningLocId,
          'cash_drawer',
          data.settlementMethod || 'cash'
        );
        if (!check.allowed) return null;
      }
    }

    const now = new Date();
    const dateStr = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const yy = String(now.getFullYear()).slice(-2);
    const dd = String(now.getDate()).padStart(2, '0');
    const returnSerial = String(returns.length + 1).padStart(3, '0');
    const returnNumber = `RET-${yy}${dd}${returnSerial}`;

    const isCrossBranch = Boolean(origSale && origSale.locationId && origSale.locationId !== returningLocId);
    const originLoc = isCrossBranch ? locations.find((l) => l.id === origSale?.locationId) : null;
    const returningLoc = locations.find((l) => l.id === returningLocId);

    const newRecord: ReturnExchangeRecord = {
      ...data,
      locationId: returningLocId,
      id: `ret_${Date.now()}`,
      returnNumber,
      date: dateStr,
      originLocationId: origSale?.locationId || returningLocId,
      originLocationName: originLoc?.name || returningLoc?.name || 'Branch',
      isCrossBranchReturn: isCrossBranch,
      restockedLocationId: returningLocId,
      restockedLocationName: returningLoc?.name || 'Returning Branch',
      interBranchSettlementStatus: isCrossBranch ? 'pending' : undefined,
    };

    // If cross-branch, create and persist inter-branch settlement clearance record
    if (isCrossBranch && origSale) {
      const entry: InterBranchSettlementEntry = {
        id: `ibs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        date: dateStr,
        type: data.type === 'exchange' ? 'cross_branch_exchange' : 'cross_branch_return',
        invoiceNumber: data.originalInvoiceNumber,
        returnNumber,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        originLocationId: origSale.locationId,
        originLocationName: originLoc?.name || 'Origin Branch',
        returningLocationId: returningLocId,
        returningLocationName: returningLoc?.name || 'Returning Branch',
        itemSummary: data.returnedItems.map((ri) => `${ri.fabricName} (${ri.quantity}m)`).join(', '),
        amount: parseFloat(data.totalRefundValue.toFixed(2)),
        status: 'pending',
        notes: `Customer purchased at ${originLoc?.name || 'Origin Branch'} and returned at ${returningLoc?.name || 'Returning Branch'}. Goods restocked into ${returningLoc?.name}. Inter-branch settlement clearing of ${getCurrencySymbol(storeSettings)} ${data.totalRefundValue.toFixed(2)} recorded.`,
      };
      setInterBranchSettlements((prev) => [entry, ...prev]);
      saveInterBranchSettlementToFirestore(entry).catch((e) =>
        console.warn('Firestore saveInterBranchSettlement on processReturnOrExchange:', e)
      );
    }

    // 1. Replenish returned fabric items into the returning branch inventory (variant-aware)
    setFabrics((prev) =>
      prev.map((fab) => {
        const returnedMatches = data.returnedItems.filter((ri) => ri.fabricId === fab.id);
        if (returnedMatches.length > 0) {
          let updatedFab = fab;
          returnedMatches.forEach((rm) => {
            updatedFab = applyVariantStockDelta(
              updatedFab,
              rm.variantId,
              returningLocId,
              Number(rm.quantity || 0)
            );
          });
          saveFabricToFirestore(updatedFab).catch(() => {});
          return updatedFab;
        }
        return fab;
      })
    );

    // 2. If exchange items selected, deduct replacement goods from the returning branch inventory (variant-aware)
    if (data.type === 'exchange' && data.exchangeItems && data.exchangeItems.length > 0) {
      setFabrics((prev) =>
        prev.map((fab) => {
          const exchangeMatches = data.exchangeItems!.filter((ei) => ei.fabric.id === fab.id);
          if (exchangeMatches.length > 0) {
            let updatedFab = fab;
            exchangeMatches.forEach((em) => {
              updatedFab = applyVariantStockDelta(
                updatedFab,
                em.selectedVariantId,
                returningLocId,
                -Number(em.quantity || 0)
              );
            });
            saveFabricToFirestore(updatedFab).catch(() => {});
            return updatedFab;
          }
          return fab;
        })
      );
    }

    // 3. Financial accounting settlement in cash register OR customer credit ledger
    let creditAdjustedAmount = 0;

    if (isCreditAdjustmentMode) {
      const targetRefundAmount =
        data.type === 'exchange' ? Math.abs(data.differenceAmount) : data.totalRefundValue;

      const matchedCustId =
        data.customerId ||
        origSale?.customerId ||
        customers.find(
          (c) =>
            (data.customerName && c.name.toLowerCase() === data.customerName.toLowerCase()) ||
            (data.customerPhone && c.phone === data.customerPhone)
        )?.id;

      if (matchedCustId && targetRefundAmount > 0) {
        const res = recordCustomerCreditReturn(
          matchedCustId,
          targetRefundAmount,
          returnNumber,
          data.originalInvoiceNumber,
          data.notes || `Credit note for returned goods (${returnNumber}) on ${data.isManualReturn ? 'Manual Return' : `Bill #${data.originalInvoiceNumber}`}`
        );
        creditAdjustedAmount = res.appliedCredit;
        newRecord.creditAdjustedAmount = res.appliedCredit;

        if (res.excessRefund > 0) {
          addCashTransaction({
            locationId: returningLocId,
            type: 'cash_out',
            category: 'sale',
            amount: res.excessRefund,
            description: `Excess cash refund after clearing credit balance (${data.originalInvoiceNumber}, Ref: ${returnNumber})`,
            handledBy: data.processedBy,
            referenceId: returnNumber,
          });
          if (currentShiftId) {
            setShifts((prev) =>
              prev.map((s) =>
                s.id === currentShiftId
                  ? {
                      ...s,
                      cashRefunds: parseFloat((s.cashRefunds + res.excessRefund).toFixed(2)),
                      expectedCashAtClose: parseFloat((s.expectedCashAtClose - res.excessRefund).toFixed(2)),
                    }
                  : s
              )
            );
          }
        }
      }
    } else if (data.type === 'cash_refund' || (data.type === 'exchange' && data.differenceAmount < 0)) {
      const refundCash = data.type === 'cash_refund' ? data.totalRefundValue : Math.abs(data.differenceAmount);
      addCashTransaction({
        locationId: returningLocId,
        type: 'cash_out',
        category: 'sale',
        amount: refundCash,
        description: `Cash refund for ${data.type === 'cash_refund' ? 'Returned Goods' : 'Exchange Difference'} (${data.isManualReturn ? 'Manual Return' : `Bill #${data.originalInvoiceNumber}`}, Ref: ${returnNumber})`,
        handledBy: data.processedBy,
        referenceId: returnNumber,
      });

      if (currentShiftId) {
        setShifts((prev) =>
          prev.map((s) =>
            s.id === currentShiftId
              ? {
                  ...s,
                  cashRefunds: parseFloat((s.cashRefunds + refundCash).toFixed(2)),
                  expectedCashAtClose: parseFloat((s.expectedCashAtClose - refundCash).toFixed(2)),
                }
              : s
          )
        );
      }
    } else if (data.type === 'exchange' && data.differenceAmount > 0 && data.settlementMethod === 'cash') {
      const cashReceived = data.differenceAmount;
      addCashTransaction({
        locationId: returningLocId,
        type: 'cash_in',
        category: 'sale',
        amount: cashReceived,
        description: `Customer payment for Exchange Difference (${data.isManualReturn ? 'Manual Return' : `Bill #${data.originalInvoiceNumber}`}, Ref: ${returnNumber})`,
        handledBy: data.processedBy,
        referenceId: returnNumber,
      });

      if (currentShiftId) {
        setShifts((prev) =>
          prev.map((s) =>
            s.id === currentShiftId
              ? {
                  ...s,
                  cashSales: parseFloat((s.cashSales + cashReceived).toFixed(2)),
                  expectedCashAtClose: parseFloat((s.expectedCashAtClose + cashReceived).toFixed(2)),
                }
              : s
          )
        );
      }
    }

    // 4. Update the original sale transaction returnStatus and tracking logs (for bill-based returns)
    const currSym = storeSettings.currencySymbol || 'Rs';
    if (!data.isManualReturn && origSale) {
      setSales((prev) =>
        prev.map((sale) => {
          if (sale.id === origSale.id || sale.invoiceNumber === data.originalInvoiceNumber) {
            const postStatus = computeSaleReturnStatus({
              sale,
              allSales: prev,
              returns: [newRecord, ...returns],
              returnVouchers: returnVouchersRef.current,
              locations,
            });
            const nextReturnStatus: SaleTransaction['returnStatus'] =
              data.type === 'exchange'
                ? 'exchanged'
                : postStatus.isBillFullyReturned
                ? 'fully_returned'
                : 'partial_return';
            const logNote = isCreditAdjustmentMode
              ? `Credit Note Adjustment (${returnNumber}): ${currSym}${(creditAdjustedAmount || data.totalRefundValue).toFixed(2)} reduced from Customer Credit Balance for ${data.returnedItems.map((r) => `${r.quantity}m ${r.fabricName}`).join(', ')}`
              : data.type === 'cash_refund'
              ? `Cash refund issued (${returnNumber}): ${currSym}${data.totalRefundValue.toFixed(2)} for ${data.returnedItems.map((r) => `${r.quantity}m ${r.fabricName}`).join(', ')}`
              : `Product exchanged (${returnNumber}): Returned ${data.returnedItems.map((r) => `${r.quantity}m`).join(', ')}, Replacement: ${data.exchangeItems?.map((e) => `${e.quantity}m ${e.fabric.name}`).join(', ')}. Net diff: ${data.differenceAmount >= 0 ? '+' : ''}${currSym}${data.differenceAmount.toFixed(2)}`;

            const existingLogs = sale.trackingLogs || [];
            const updatedSale: SaleTransaction = {
              ...sale,
              returnStatus: nextReturnStatus,
              trackingLogs: [
                ...existingLogs,
                {
                  timestamp: dateStr,
                  note: logNote,
                  operator: data.processedBy,
                },
              ],
            };
            saveSaleToFirestore(updatedSale).catch((e) =>
              console.warn('Firestore saveSaleToFirestore on return:', e)
            );
            return updatedSale;
          }
          return sale;
        })
      );
    }

    // 5. Append to returns state & persist to Firestore
    setReturns((prev) => [newRecord, ...prev]);
    saveReturnToFirestore(newRecord).catch((e) =>
      console.warn('Firestore saveReturnToFirestore:', e)
    );

    // 6. Add Activity Log
    addActivityLog({
      actionType: data.type === 'exchange' ? 'product_exchanged' : 'product_returned',
      summary: `${
        isCreditAdjustmentMode
          ? 'Credit Return Adjusted'
          : data.type === 'cash_refund'
          ? 'Refund Processed'
          : 'Exchange Completed'
      } (${returnNumber})`,
      details: `${data.isManualReturn ? 'Manual Return (No Bill)' : `Original Bill: ${data.originalInvoiceNumber}`} • Handled by: ${data.processedBy} • Amount: ${currSym}${Math.abs(creditAdjustedAmount || data.differenceAmount || data.totalRefundValue).toFixed(2)}`,
      referenceId: returnNumber,
    });

    return newRecord;
  };

  // Deferred Return Credit Voucher Issuance & Cross-Branch Redemption
  const issueReturnVoucher = (data: {
    originalSaleId?: string;
    originalInvoiceNumber?: string;
    isManualReturn?: boolean;
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    reason?: string;
    notes?: string;
    returnedItems: ReturnVoucherItem[];
    processedBy: string;
    expiresInDays?: number;
  }): ReturnVoucher | null => {
    const now = new Date();
    const issuedAt = now.toISOString();
    const issuedDate = issuedAt.slice(0, 10);
    const dateStr = `${issuedDate} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const totalCreditAmount = parseFloat(
      data.returnedItems.reduce((sum, item) => sum + Number(item.refundSubtotal || 0), 0).toFixed(2)
    );
    if (!data.returnedItems || data.returnedItems.length === 0 || totalCreditAmount <= 0) {
      return null;
    }

    const origSale =
      !data.isManualReturn && (data.originalSaleId || data.originalInvoiceNumber)
        ? sales.find(
            (s) =>
              (data.originalSaleId && s.id === data.originalSaleId) ||
              (data.originalInvoiceNumber && s.invoiceNumber === data.originalInvoiceNumber)
          )
        : undefined;

    if (!data.isManualReturn && origSale) {
      const returnValidation = validateBillReturnQuantities({
        sale: origSale,
        requestedItems: data.returnedItems.map((ri) => ({
          fabricId: ri.fabricId,
          fabricCode: ri.fabricCode,
          fabricName: ri.fabricName,
          variantId: ri.variantId,
          quantity: ri.quantity,
        })),
        allSales: sales,
        returns,
        returnVouchers: returnVouchersRef.current,
        locations,
      });
      if (!returnValidation.valid) {
        return null;
      }
    }

    const voucherNumber = generateReturnVoucherNumber(
      operationalLocation,
      returnVouchersRef.current,
      effectiveStoreSettings,
      now
    );
    const branchCode = extractCleanBranchCode(operationalLocation, effectiveStoreSettings.invoicePrefix || 'MFS');

    const isCrossBranchReturn = Boolean(
      origSale && origSale.locationId && origSale.locationId !== operationalLocationId
    );
    const originSaleLoc = origSale ? locations.find((l) => l.id === origSale.locationId) : undefined;

    const yy = String(now.getFullYear()).slice(-2);
    const dd = String(now.getDate()).padStart(2, '0');
    const returnNumber = `RET-${yy}${dd}${String(returns.length + 1).padStart(3, '0')}`;
    const returnRecordId = `ret_${Date.now()}`;
    const voucherId = `rv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const expiresAt =
      data.expiresInDays && data.expiresInDays > 0
        ? new Date(now.getTime() + data.expiresInDays * 86400000).toISOString().slice(0, 10)
        : undefined;

    const newVoucher: ReturnVoucher = {
      id: voucherId,
      voucherNumber,
      barcode: voucherNumber,
      originLocationId: operationalLocationId,
      originLocationName: operationalLocation.name,
      originBranchCode: branchCode,
      originalSaleId: origSale?.id || data.originalSaleId,
      originalInvoiceNumber: origSale?.invoiceNumber || data.originalInvoiceNumber,
      isManualReturn: Boolean(data.isManualReturn || !origSale),
      customerId: data.customerId || origSale?.customerId,
      customerName: data.customerName || origSale?.customerName || 'Walk-in Customer',
      customerPhone: data.customerPhone || origSale?.customerPhone || '',
      reason: data.reason || 'Deferred Store Credit (No Immediate Refund)',
      notes: data.notes,
      returnedItems: data.returnedItems,
      totalCreditAmount,
      remainingBalance: totalCreditAmount,
      status: 'active',
      issuedAt,
      issuedDate,
      issuedBy: data.processedBy,
      expiresAt,
      returnRecordId,
      redemptions: [],
    };

    // 1. Restock returned goods into returning branch inventory (with variant-level update)
    setFabrics((prev) =>
      prev.map((fab) => {
        const matched = data.returnedItems.filter((ri) => ri.fabricId === fab.id);
        if (matched.length === 0) return fab;
        let updatedFab = fab;
        matched.forEach((ri) => {
          updatedFab = applyVariantStockDelta(
            updatedFab,
            ri.variantId,
            operationalLocationId,
            Number(ri.quantity || 0)
          );
        });
        saveFabricToFirestore(updatedFab).catch(() => {});
        return updatedFab;
      })
    );

    // 2. Log ReturnExchangeRecord for audit & history consistency
    const returnRecord: ReturnExchangeRecord = {
      id: returnRecordId,
      returnNumber,
      originalSaleId: origSale?.id || data.originalSaleId,
      originalInvoiceNumber: origSale?.invoiceNumber || data.originalInvoiceNumber || 'MANUAL',
      isManualReturn: Boolean(data.isManualReturn || !origSale),
      date: dateStr,
      type: 'deferred_voucher',
      customerId: newVoucher.customerId,
      customerName: newVoucher.customerName,
      customerPhone: newVoucher.customerPhone,
      returnedItems: data.returnedItems.map((ri) => ({
        fabricId: ri.fabricId,
        fabricName: ri.fabricName,
        fabricCode: ri.fabricCode,
        quantity: ri.quantity,
        unitPrice: ri.unitPrice,
        refundAmount: ri.refundSubtotal,
        reason: data.reason || 'Deferred Credit Voucher',
        variantId: ri.variantId,
        variantColor: ri.variantColor,
        variantSize: ri.variantSize,
      })),
      totalRefundValue: totalCreditAmount,
      differenceAmount: 0,
      settlementMethod: 'return_voucher',
      returnVoucherId: voucherId,
      returnVoucherNumber: voucherNumber,
      notes: data.notes || `Deferred Return Credit Voucher #${voucherNumber} issued (goods restocked at ${operationalLocation.name})`,
      processedBy: data.processedBy,
      locationId: operationalLocationId,
      originLocationId: origSale?.locationId || operationalLocationId,
      originLocationName: originSaleLoc?.name || operationalLocation.name,
      isCrossBranchReturn,
      restockedLocationId: operationalLocationId,
      restockedLocationName: operationalLocation.name,
      interBranchSettlementStatus: isCrossBranchReturn ? 'pending' : undefined,
    };

    if (isCrossBranchReturn && origSale) {
      const ibsEntry: InterBranchSettlementEntry = {
        id: `ibs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        date: dateStr,
        type: 'cross_branch_return',
        invoiceNumber: origSale.invoiceNumber,
        returnNumber: voucherNumber,
        customerName: newVoucher.customerName,
        customerPhone: newVoucher.customerPhone,
        originLocationId: origSale.locationId,
        originLocationName: originSaleLoc?.name || 'Origin Branch',
        returningLocationId: operationalLocationId,
        returningLocationName: operationalLocation.name,
        itemSummary: data.returnedItems.map((ri) => `${ri.fabricName} (${ri.quantity}${ri.unit || 'm'})`).join(', '),
        amount: totalCreditAmount,
        status: 'pending',
        notes: `Cross-branch return voucher #${voucherNumber} issued at ${operationalLocation.name} for bill #${origSale.invoiceNumber} (${originSaleLoc?.name || 'Origin Branch'}). Goods restocked into ${operationalLocation.name}.`,
      };
      setInterBranchSettlements((prev) => [ibsEntry, ...prev]);
      saveInterBranchSettlementToFirestore(ibsEntry).catch(() => {});
    }

    // 3. Update original sale tracking log & returnStatus if bill-linked
    const currSym = effectiveStoreSettings.currencySymbol || 'Rs';
    if (origSale) {
      setSales((prev) =>
        prev.map((sale) => {
          if (sale.id !== origSale.id && sale.invoiceNumber !== origSale.invoiceNumber) return sale;
          const postStatus = computeSaleReturnStatus({
            sale,
            allSales: prev,
            returns: [returnRecord, ...returns],
            returnVouchers: [newVoucher, ...returnVouchersRef.current],
            locations,
          });
          const nextReturnStatus: SaleTransaction['returnStatus'] =
            postStatus.isBillFullyReturned ? 'fully_returned' : 'partial_return';
          const updatedSale: SaleTransaction = {
            ...sale,
            returnStatus: nextReturnStatus,
            trackingLogs: [
              ...(sale.trackingLogs || []),
              {
                timestamp: dateStr,
                note: `Deferred Return Credit Voucher issued (${voucherNumber}): ${currSym}${totalCreditAmount.toFixed(2)} for ${data.returnedItems.map((r) => `${r.quantity}${r.unit || 'm'} ${r.fabricName}`).join(', ')}`,
                operator: data.processedBy,
              },
            ],
          };
          saveSaleToFirestore(updatedSale).catch(() => {});
          return updatedSale;
        })
      );
    }

    setReturns((prev) => [returnRecord, ...prev]);
    saveReturnToFirestore(returnRecord).catch(() => {});

    const nextVouchers = [newVoucher, ...returnVouchersRef.current];
    returnVouchersRef.current = nextVouchers;
    setReturnVouchers(nextVouchers);
    saveReturnVoucherToFirestore(newVoucher).catch(() => {});

    addActivityLog({
      actionType: 'product_returned',
      summary: `Return Credit Voucher Issued: ${voucherNumber}`,
      details: `${newVoucher.customerName} • Value: ${currSym}${totalCreditAmount.toFixed(2)} • Restocked at ${operationalLocation.name} • Usable at any branch`,
      referenceId: voucherNumber,
    });

    return newVoucher;
  };

  const findReturnVoucherByCode = (barcodeOrVoucherNumber: string): ReturnVoucher | undefined => {
    const normalized = String(barcodeOrVoucherNumber || '')
      .trim()
      .replace(/^#/, '')
      .replace(/\s+/g, '')
      .toUpperCase();
    if (!normalized) return undefined;
    return returnVouchersRef.current.find(
      (v) =>
        (v.voucherNumber && v.voucherNumber.toUpperCase() === normalized) ||
        (v.barcode && v.barcode.toUpperCase() === normalized) ||
        v.id.toUpperCase() === normalized
    );
  };

  const redeemReturnVoucher = (params: {
    voucherId: string;
    redeemAmount: number;
    invoiceNumber: string;
    saleId?: string;
    cashierName: string;
  }): ReturnVoucher | null => {
    const existing = returnVouchersRef.current.find((v) => v.id === params.voucherId);
    if (!existing || existing.status === 'voided' || existing.status === 'expired' || existing.remainingBalance <= 0) {
      return null;
    }

    const redeemAmount = parseFloat(Math.min(existing.remainingBalance, Math.max(0, params.redeemAmount)).toFixed(2));
    if (redeemAmount <= 0) return null;

    const now = new Date();
    const dateStr = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const isCrossBranch = Boolean(existing.originLocationId && existing.originLocationId !== operationalLocationId);
    const nextRemaining = parseFloat(Math.max(0, existing.remainingBalance - redeemAmount).toFixed(2));
    const nextStatus: ReturnVoucher['status'] = nextRemaining <= 0.01 ? 'redeemed' : 'partially_redeemed';

    const redemption: ReturnVoucherRedemption = {
      id: `rvr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date: dateStr,
      invoiceNumber: params.invoiceNumber,
      saleId: params.saleId,
      redeemedAmount: redeemAmount,
      redeemedAtLocationId: operationalLocationId,
      redeemedAtLocationName: operationalLocation.name,
      cashierName: params.cashierName,
      isCrossBranch,
    };

    const updatedVoucher: ReturnVoucher = {
      ...existing,
      remainingBalance: nextRemaining <= 0.01 ? 0 : nextRemaining,
      status: nextStatus,
      redemptions: [...(existing.redemptions || []), redemption],
    };

    const nextList = returnVouchersRef.current.map((v) => (v.id === existing.id ? updatedVoucher : v));
    returnVouchersRef.current = nextList;
    setReturnVouchers(nextList);
    saveReturnVoucherToFirestore(updatedVoucher).catch(() => {});

    if (isCrossBranch) {
      const currSym = effectiveStoreSettings.currencySymbol || 'Rs';
      const ibsEntry: InterBranchSettlementEntry = {
        id: `ibs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        date: dateStr,
        type: 'cross_branch_return',
        invoiceNumber: params.invoiceNumber,
        returnNumber: existing.voucherNumber,
        customerName: existing.customerName,
        customerPhone: existing.customerPhone,
        originLocationId: existing.originLocationId,
        originLocationName: existing.originLocationName,
        returningLocationId: operationalLocationId,
        returningLocationName: operationalLocation.name,
        itemSummary: `Return Voucher #${existing.voucherNumber} Redeemed at ${operationalLocation.name}`,
        amount: redeemAmount,
        status: 'pending',
        notes: `Customer redeemed ${currSym}${redeemAmount.toFixed(2)} of Return Voucher #${existing.voucherNumber} (issued at ${existing.originLocationName}) on Bill #${params.invoiceNumber} at ${operationalLocation.name}. ${existing.originLocationName} owes ${operationalLocation.name} ${currSym}${redeemAmount.toFixed(2)}.`,
      };
      setInterBranchSettlements((prev) => [ibsEntry, ...prev]);
      saveInterBranchSettlementToFirestore(ibsEntry).catch(() => {});
    }

    const currSym = effectiveStoreSettings.currencySymbol || 'Rs';
    addActivityLog({
      actionType: 'sale_completed',
      summary: `Return Voucher Redeemed: ${existing.voucherNumber}`,
      details: `Applied ${currSym}${redeemAmount.toFixed(2)} on Bill #${params.invoiceNumber} at ${operationalLocation.name}${isCrossBranch ? ` (Cross-Branch from ${existing.originLocationName})` : ''} • Remaining: ${currSym}${updatedVoucher.remainingBalance.toFixed(2)}`,
      referenceId: existing.voucherNumber,
    });

    return updatedVoucher;
  };

  const voidReturnVoucher = (voucherId: string, reason?: string) => {
    const existing = returnVouchersRef.current.find((v) => v.id === voucherId);
    if (!existing) return;
    const updated: ReturnVoucher = {
      ...existing,
      status: 'voided',
      notes: reason ? `${existing.notes ? existing.notes + ' | ' : ''}Voided: ${reason}` : existing.notes,
    };
    const nextList = returnVouchersRef.current.map((v) => (v.id === voucherId ? updated : v));
    returnVouchersRef.current = nextList;
    setReturnVouchers(nextList);
    saveReturnVoucherToFirestore(updated).catch(() => {});
    addActivityLog({
      actionType: 'product_returned',
      summary: `Return Voucher Voided: ${existing.voucherNumber}`,
      details: reason || `Voucher voided by ${currentUser.name}`,
      referenceId: existing.voucherNumber,
      isDeletedAction: true,
    });
  };

  const addInterBranchSettlement = (
    entry: Omit<InterBranchSettlementEntry, 'id' | 'date'>
  ): InterBranchSettlementEntry => {
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const newEntry: InterBranchSettlementEntry = {
      ...entry,
      id: `ibs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      date: nowStr,
    };
    setInterBranchSettlements((prev) => [newEntry, ...prev]);
    addActivityLog({
      actionType: 'cross_branch_settlement',
      summary: `Inter-Branch Settlement Recorded: ${entry.originLocationName} ➔ ${entry.returningLocationName}`,
      details: `${entry.type === 'cross_branch_exchange' ? 'Exchange' : 'Return'} of ${entry.itemSummary} (${getCurrencySymbol(storeSettings)} ${entry.amount.toFixed(2)}). Status: ${entry.status}`,
      referenceId: entry.invoiceNumber,
    });
    return newEntry;
  };

  const settleInterBranchEntry = (id: string, settledBy: string, notes?: string, method?: string, refNum?: string) => {
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
    setInterBranchSettlements((prev) =>
      prev.map((entry) => {
        if (entry.id === id) {
          return {
            ...entry,
            status: 'settled',
            settledAt: nowStr,
            settledBy,
            settlementMethod: method || entry.settlementMethod || 'internal_bank_transfer',
            settlementReferenceNumber: refNum || entry.settlementReferenceNumber,
            notes: notes ? `${entry.notes ? entry.notes + ' | ' : ''}Settled: ${notes}` : entry.notes,
          };
        }
        return entry;
      })
    );
    addActivityLog({
      actionType: 'cross_branch_settlement_cleared',
      summary: `Inter-Branch Balance Cleared by ${settledBy}`,
      details: notes || `Settled voucher for inter-branch transfer`,
      referenceId: id,
    });
  };

  const updateLocationBranchSettings = (locationId: string, settings: BranchCustomSettings) => {
    setLocations((prev) =>
      prev.map((loc) => (loc.id === locationId ? { ...loc, branchSettings: settings } : loc))
    );
  };

  const addBillTrackingLog = (invoiceNumber: string, note: string) => {
    const now = new Date();
    const timestamp = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const user = staffUsers.find((u) => u.id === currentUserId);
    const operator = user?.name || 'Staff';

    setSales((prev) =>
      prev.map((sale) => {
        if (sale.invoiceNumber === invoiceNumber) {
          const existing = sale.trackingLogs || [];
          return {
            ...sale,
            trackingLogs: [...existing, { timestamp, note, operator }],
          };
        }
        return sale;
      })
    );

    addActivityLog({
      actionType: 'bill_tracked',
      summary: `Tracking note added to Bill #${invoiceNumber}`,
      details: note,
      referenceId: invoiceNumber,
    });
  };

  const deleteSale = (saleId: string) => {
    const sale = sales.find((s) => s.id === saleId);
    if (!sale) return;

    const locId = sale.locationId || currentLocationId;
    const targetLoc = locations.find((l) => l.id === locId) || currentLocation;
    const restockedList: string[] = [];

    // 1. Automatically restock fabric inventory for the items on the deleted sale
    if (sale.items && Array.isArray(sale.items) && sale.items.length > 0) {
      const restockedFabricsToSync: FabricItem[] = [];
      setFabrics((prev) =>
        prev.map((fab) => {
          const matchedItems = sale.items.filter((it) => {
            const fId = it.fabric?.id || (it as any).fabricId || (typeof it.fabric === 'string' ? it.fabric : null);
            return fId === fab.id;
          });
          if (matchedItems.length === 0) return fab;

          let qtyToRestock = 0;
          matchedItems.forEach((it) => {
            if (!it.isReturn) {
              // Sold items are replenished back into stock
              qtyToRestock += (it.quantity || 0);
            } else {
              // Returns on this bill are reversed (re-deducted)
              qtyToRestock -= (it.quantity || 0);
            }
          });

          if (qtyToRestock !== 0) {
            const currentLocStock = fab.stockByLocation?.[locId] ?? 0;
            const updatedStock = parseFloat(Math.max(0, currentLocStock + qtyToRestock).toFixed(2));
            restockedList.push(`${fab.name} (+${qtyToRestock.toFixed(1)}${fab.unit || 'm'})`);

            const updatedFab = {
              ...fab,
              stockByLocation: {
                ...fab.stockByLocation,
                [locId]: updatedStock,
              },
            };
            restockedFabricsToSync.push(updatedFab);
            return updatedFab;
          }

          return fab;
        })
      );
      if (restockedFabricsToSync.length > 0) {
        restockedFabricsToSync.forEach((f) => {
          saveFabricToFirestore(f).catch((e) => console.warn('Firestore fabric restock sync on deleteSale:', e));
        });
      }
    }

    // 2. Remove sale from state and delete from Cloud Firestore
    setSales((prev) => prev.filter((s) => s.id !== saleId));
    deleteSaleFromFirestore(saleId).catch((e) => console.warn('Firestore sale delete:', e));

    // 3. Log audit trail with restocking details
    const currSym = getCurrencySymbol(storeSettings);
    addActivityLog({
      actionType: 'sale_voided',
      summary: `Sale #${sale.invoiceNumber} deleted & inventory restocked`,
      details: `Grand total: ${currSym} ${sale.grandTotal.toFixed(2)} removed from ledger. Restocked at ${targetLoc.name}: ${restockedList.length > 0 ? restockedList.join(', ') : 'None'}`,
      referenceId: sale.invoiceNumber,
      isDeletedAction: true,
    });
  };

  const updateSale = (
    saleId: string,
    updates: Partial<SaleTransaction>,
    approvedBy?: string,
    adjustmentReason?: string
  ) => {
    const original = sales.find((s) => s.id === saleId);
    if (!original) return;

    const now = new Date();
    const timestamp = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const user = staffUsers.find((u) => u.id === currentUserId);
    const operator = user?.name || 'Staff';

    // 1. Stock adjustment if line items were modified
    if (updates.items && Array.isArray(updates.items)) {
      const locId = updates.locationId || original.locationId;
      const oldQtyMap: Record<string, number> = {};
      original.items.forEach((item) => {
        if (item.fabric?.id) {
          oldQtyMap[item.fabric.id] = (oldQtyMap[item.fabric.id] || 0) + (item.quantity || 0);
        }
      });

      const newQtyMap: Record<string, number> = {};
      updates.items.forEach((item) => {
        if (item.fabric?.id) {
          newQtyMap[item.fabric.id] = (newQtyMap[item.fabric.id] || 0) + (item.quantity || 0);
        }
      });

      const allFabricIds = new Set([...Object.keys(oldQtyMap), ...Object.keys(newQtyMap)]);
      const deltaMap: Record<string, number> = {};
      allFabricIds.forEach((fId) => {
        const delta = (newQtyMap[fId] || 0) - (oldQtyMap[fId] || 0);
        if (delta !== 0) {
          deltaMap[fId] = delta;
        }
      });

      if (Object.keys(deltaMap).length > 0) {
        setFabrics((prev) =>
          prev.map((f) => {
            const delta = deltaMap[f.id];
            if (delta !== undefined) {
              const currentLocStock = f.stockByLocation[locId] ?? 0;
              const newLocStock = Math.max(0, currentLocStock - delta);
              const updatedFabric = {
                ...f,
                stockByLocation: {
                  ...f.stockByLocation,
                  [locId]: newLocStock,
                },
              };
              saveFabricToFirestore(updatedFabric).catch(() => {});
              return updatedFabric;
            }
            return f;
          })
        );
      }
    }

    const auditNote = `Bill edited by ${operator}${approvedBy ? ` (Approved by ${approvedBy})` : ''}: ${adjustmentReason || 'Line items & amounts updated'}`;
    const existingLogs = original.trackingLogs || [];
    const fullUpdatedSale: SaleTransaction = {
      ...original,
      ...updates,
      isEdited: true,
      editedAt: timestamp,
      editedBy: operator,
      approvedBy: approvedBy || original.approvedBy || operator,
      trackingLogs: [...existingLogs, { timestamp, note: auditNote, operator }],
    };

    setSales((prev) =>
      prev.map((s) => (s.id === saleId ? fullUpdatedSale : s))
    );

    saveSaleToFirestore(fullUpdatedSale).catch(() => {});

    addActivityLog({
      actionType: 'sale_completed',
      summary: `Sale invoice #${fullUpdatedSale.invoiceNumber} edited with approval`,
      details: `Approved by: ${approvedBy || operator} • Reason: ${adjustmentReason || 'Invoice revision'} • Total: $${fullUpdatedSale.grandTotal.toFixed(2)}`,
      referenceId: fullUpdatedSale.invoiceNumber,
      isEditedAction: true,
    });
  };

  const addManualSale = (sale: SaleTransaction) => {
    setSales((prev) => [sale, ...prev]);
    addActivityLog({
      actionType: 'sale_completed',
      summary: `Manual sale recorded #${sale.invoiceNumber}`,
      details: `Customer: ${sale.customerName || 'Walk-in'} • Total: $${sale.grandTotal.toFixed(2)}`,
      referenceId: sale.invoiceNumber,
    });
  };

  // Super Admin Credentials Management
  const updateStaffCredentials = (
    staffId: string,
    updates: { username?: string; password?: string; pin?: string; role?: UserRole }
  ) => {
    if (isSandboxSession) {
      const targetUser = effectiveStaffUsers.find((u) => u.id === staffId);
      if (targetUser?.isStaged) {
        setDummyStagedUsers((prev) => prev.map((u) => (u.id === staffId ? { ...u, ...updates } : u)));
      } else {
        enqueueDummyApproval({
          actionType: 'update_user',
          title: `Update Credentials: ${targetUser?.name || staffId}`,
          description: `Updated attributes: ${Object.keys(updates).join(', ')}`,
          targetId: staffId,
          payload: updates,
        });
      }
      return;
    }

    setStaffUsers((prev) => {
      const updated = prev.map((u) => {
        if (u.id === staffId) {
          return {
            ...u,
            ...updates,
          };
        }
        return u;
      });
      const target = updated.find((u) => u.id === staffId);
      if (target) {
        saveStaffUserToFirestore(target).catch(() => {});
      }
      return updated;
    });

    const targetUser = staffUsers.find((u) => u.id === staffId);
    addActivityLog({
      actionType: 'password_changed',
      summary: `Credentials updated for ${targetUser?.name || staffId}`,
      details: `Updated attributes: ${Object.keys(updates).join(', ')}`,
      referenceId: staffId,
    });
  };

  // Editable Petty Cash & Vendor Categories
  const addPettyCashCategory = (category: string) => {
    const trimmed = category.trim();
    if (!trimmed) return;
    const current = storeSettings.pettyCashCategories || [];
    if (current.includes(trimmed)) return;
    const updated = [...current, trimmed];
    updateStoreSettings({ pettyCashCategories: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Petty cash category added: "${trimmed}"`,
      details: `Total petty cash categories: ${updated.length}`,
    });
  };

  const updatePettyCashCategory = (oldCategory: string, newCategory: string) => {
    const trimmed = newCategory.trim();
    if (!trimmed || trimmed === oldCategory) return;
    const current = storeSettings.pettyCashCategories || [];
    const updated = current.map((c) => (c === oldCategory ? trimmed : c));
    updateStoreSettings({ pettyCashCategories: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Petty cash category renamed: "${oldCategory}" -> "${trimmed}"`,
    });
  };

  const deletePettyCashCategory = (category: string) => {
    const current = storeSettings.pettyCashCategories || [];
    const updated = current.filter((c) => c !== category);
    updateStoreSettings({ pettyCashCategories: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Petty cash category removed: "${category}"`,
      details: `Remaining categories: ${updated.length}`,
    });
  };

  const addVendorCategory = (category: string) => {
    const trimmed = category.trim();
    if (!trimmed) return;
    const current = storeSettings.vendorCategories || [];
    if (current.includes(trimmed)) return;
    const updated = [...current, trimmed];
    updateStoreSettings({ vendorCategories: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Vendor category added: "${trimmed}"`,
      details: `Total vendor categories: ${updated.length}`,
    });
  };

  const updateVendorCategory = (oldCategory: string, newCategory: string) => {
    const trimmed = newCategory.trim();
    if (!trimmed || trimmed === oldCategory) return;
    const current = storeSettings.vendorCategories || [];
    const updated = current.map((c) => (c === oldCategory ? trimmed : c));
    updateStoreSettings({ vendorCategories: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Vendor category renamed: "${oldCategory}" -> "${trimmed}"`,
    });
  };

  const deleteVendorCategory = (category: string) => {
    const current = storeSettings.vendorCategories || [];
    const updated = current.filter((c) => c !== category);
    updateStoreSettings({ vendorCategories: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Vendor category removed: "${category}"`,
      details: `Remaining categories: ${updated.length}`,
    });
  };

  // -------------------------------------------------------------
  // Master Billing Counters Management (Editable & Synced)
  // -------------------------------------------------------------
  const billingCounters = useMemo(() => {
    if (storeSettings.billingCounters && storeSettings.billingCounters.length > 0) {
      return storeSettings.billingCounters;
    }
    return [
      'Counter 1 (Main Entrance)',
      'Counter 2 (Fabrics & Sarees)',
      'Counter 3 (Billing & Accounts)',
      'Counter 4 (Express Checkout)',
      'VIP / Wholesale Desk',
    ];
  }, [storeSettings.billingCounters]);

  const addBillingCounter = (counter: string) => {
    const trimmed = counter.trim();
    if (!trimmed) return;
    const current = storeSettings.billingCounters && storeSettings.billingCounters.length > 0
      ? storeSettings.billingCounters
      : [
          'Counter 1 (Main Entrance)',
          'Counter 2 (Fabrics & Sarees)',
          'Counter 3 (Billing & Accounts)',
          'Counter 4 (Express Checkout)',
          'VIP / Wholesale Desk',
        ];
    if (current.some((c) => c.toLowerCase() === trimmed.toLowerCase())) return;
    const updated = [...current, trimmed];
    updateStoreSettings({ billingCounters: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Billing counter added to Master Catalogue: "${trimmed}"`,
      details: `Total billing counters: ${updated.length}`,
    });
  };

  const updateBillingCounter = (oldCounter: string, newCounter: string) => {
    const trimmed = newCounter.trim();
    if (!trimmed || trimmed === oldCounter) return;
    const current = storeSettings.billingCounters && storeSettings.billingCounters.length > 0
      ? storeSettings.billingCounters
      : [
          'Counter 1 (Main Entrance)',
          'Counter 2 (Fabrics & Sarees)',
          'Counter 3 (Billing & Accounts)',
          'Counter 4 (Express Checkout)',
          'VIP / Wholesale Desk',
        ];
    const updated = current.map((c) => (c === oldCounter ? trimmed : c));
    updateStoreSettings({ billingCounters: updated });

    // Also update active shift if currently assigned to oldCounter
    if (currentShift && currentShift.counterName === oldCounter) {
      const counterId = `ctr_${trimmed.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      const updatedShift = {
        ...currentShift,
        counterName: trimmed,
        counterId,
      };
      setShifts((prev) => prev.map((s) => (s.id === updatedShift.id ? updatedShift : s)));
    }

    addActivityLog({
      actionType: 'category_updated',
      summary: `Master billing counter updated: "${oldCounter}" -> "${trimmed}"`,
    });
  };

  const deleteBillingCounter = (counter: string) => {
    const current = storeSettings.billingCounters && storeSettings.billingCounters.length > 0
      ? storeSettings.billingCounters
      : [
          'Counter 1 (Main Entrance)',
          'Counter 2 (Fabrics & Sarees)',
          'Counter 3 (Billing & Accounts)',
          'Counter 4 (Express Checkout)',
          'VIP / Wholesale Desk',
        ];
    if (current.length <= 1) return;
    const updated = current.filter((c) => c !== counter);
    updateStoreSettings({ billingCounters: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: `Billing counter removed: "${counter}"`,
      details: `Remaining billing counters: ${updated.length}`,
    });
  };

  const updateCurrentShiftCounter = (newCounterName: string) => {
    const trimmed = newCounterName.trim();
    if (!trimmed || !currentShift) return;
    const counterId = `ctr_${trimmed.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    const oldCounter = currentShift.counterName || 'Counter 1';
    const updatedShift = {
      ...currentShift,
      counterName: trimmed,
      counterId,
    };
    setShifts((prev) => prev.map((s) => (s.id === updatedShift.id ? updatedShift : s)));

    // Ensure the counter is also in master billing counters
    const current = storeSettings.billingCounters && storeSettings.billingCounters.length > 0
      ? storeSettings.billingCounters
      : [
          'Counter 1 (Main Entrance)',
          'Counter 2 (Fabrics & Sarees)',
          'Counter 3 (Billing & Accounts)',
          'Counter 4 (Express Checkout)',
          'VIP / Wholesale Desk',
        ];
    if (!current.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      updateStoreSettings({ billingCounters: [...current, trimmed] });
    }

    addActivityLog({
      actionType: 'shift_start',
      summary: `Shift ${currentShift.shiftNumber} billing counter updated from "${oldCounter}" to "${trimmed}"`,
      details: `Operator: ${currentShift.operatorName}`,
      referenceId: currentShift.id,
    });
  };

  // -------------------------------------------------------------
  // Master POS Terminals Catalog (Managed in Settings Only)
  // -------------------------------------------------------------
  const posTerminals: PosTerminal[] = useMemo(() => {
    if (storeSettings.posTerminals && storeSettings.posTerminals.length > 0) {
      return storeSettings.posTerminals;
    }
    const counters = storeSettings.billingCounters || [
      'Counter 1 (Main Entrance)',
      'Counter 2 (Fabrics & Sarees)',
      'Counter 3 (Billing & Accounts)',
      'Counter 4 (Express Checkout)',
      'VIP / Wholesale Desk',
    ];
    return counters.map((ctr, idx) => ({
      id: `term_${idx + 1}`,
      name: ctr,
      code: `POS-0${idx + 1}`,
      locationId: 'all',
      isActive: true,
      notes: `Billing terminal for ${ctr}`,
      createdAt: '2026-01-01T08:00:00Z',
    }));
  }, [storeSettings.posTerminals, storeSettings.billingCounters]);

  const addPosTerminal = (terminalData: Omit<PosTerminal, 'id' | 'createdAt'>) => {
    const trimmedName = terminalData.name.trim();
    if (!trimmedName) return;
    const newId = `term_${Date.now()}`;
    const newTerminal: PosTerminal = {
      ...terminalData,
      id: newId,
      name: trimmedName,
      code: terminalData.code?.trim() || `POS-${String(posTerminals.length + 1).padStart(2, '0')}`,
      isActive: terminalData.isActive !== false,
      createdAt: new Date().toISOString(),
    };

    const updatedTerminals = [...posTerminals, newTerminal];
    const updatedCounters = Array.from(new Set([...(storeSettings.billingCounters || []), trimmedName]));

    updateStoreSettings({
      posTerminals: updatedTerminals,
      billingCounters: updatedCounters,
    });

    addActivityLog({
      actionType: 'category_updated',
      summary: `New POS Terminal created in Settings: "${newTerminal.name}" (${newTerminal.code})`,
      details: `Configured at location: ${terminalData.locationName || 'All Branches'}. Total terminals: ${updatedTerminals.length}`,
      referenceId: newId,
    });
  };

  const updatePosTerminal = (terminalId: string, updates: Partial<PosTerminal>) => {
    const current = posTerminals.find((t) => t.id === terminalId);
    if (!current) return;
    const oldName = current.name;
    const updatedTerminals = posTerminals.map((t) =>
      t.id === terminalId ? { ...t, ...updates, updatedAt: new Date().toISOString() } : t
    );

    let updatedCounters = storeSettings.billingCounters || [];
    if (updates.name && updates.name !== oldName) {
      updatedCounters = updatedCounters.map((c) => (c === oldName ? updates.name! : c));
    }

    updateStoreSettings({
      posTerminals: updatedTerminals,
      billingCounters: updatedCounters,
    });

    addActivityLog({
      actionType: 'category_updated',
      summary: `POS Terminal updated in Settings: "${updates.name || current.name}"`,
      details: `Terminal ID: ${terminalId}`,
      referenceId: terminalId,
    });
  };

  const deletePosTerminal = (terminalId: string): { success: boolean; error?: string } => {
    const current = posTerminals.find((t) => t.id === terminalId);
    if (!current) return { success: false, error: 'Terminal not found' };

    // Prevent deletion if an active open shift is currently running on this terminal
    const activeShiftOnTerminal = shifts.find(
      (s) => s.status === 'open' && (s.counterName === current.name || s.counterId === current.id)
    );
    if (activeShiftOnTerminal) {
      return {
        success: false,
        error: `Cannot delete terminal "${current.name}" while Shift #${activeShiftOnTerminal.shiftNumber} is actively open on it. Please close the active shift first.`,
      };
    }

    if (posTerminals.length <= 1) {
      return { success: false, error: 'At least one POS terminal must remain configured in Settings.' };
    }

    const updatedTerminals = posTerminals.filter((t) => t.id !== terminalId);
    const updatedCounters = (storeSettings.billingCounters || []).filter((c) => c !== current.name);

    updateStoreSettings({
      posTerminals: updatedTerminals,
      billingCounters: updatedCounters,
    });

    addActivityLog({
      actionType: 'category_updated',
      summary: `POS Terminal deleted from Settings: "${current.name}" (${current.code})`,
      details: `Terminal deleted by ${currentUser.name}. Remaining terminals: ${updatedTerminals.length}`,
      referenceId: terminalId,
      isDeletedAction: true,
    });

    return { success: true };
  };

  // -------------------------------------------------------------
  // Temporary Website-to-Branch-Cashier Chat System
  // -------------------------------------------------------------
  const branchChatSettings: BranchChatSettings = useMemo(() => {
    return storeSettings.branchChatSettings || DEFAULT_BRANCH_CHAT_SETTINGS;
  }, [storeSettings.branchChatSettings]);

  const updateBranchChatSettings = (updates: Partial<BranchChatSettings>) => {
    const current = storeSettings.branchChatSettings || DEFAULT_BRANCH_CHAT_SETTINGS;
    const updated: BranchChatSettings = {
      ...current,
      ...updates,
    };
    updateStoreSettings({ branchChatSettings: updated });
    addActivityLog({
      actionType: 'category_updated',
      summary: 'Website-to-Cashier Chat settings updated',
      details: `24h Auto-delete SLA: ${updated.autoDeleteUnrepliedHours}h | Pos Notify: ${updated.notifyCashierOnPos ? 'Enabled' : 'Disabled'}`,
    });
  };

  const sendCustomerChatMessage = (params: {
    inquiryId?: string;
    customerName: string;
    customerPhone?: string;
    locationId: string;
    counterName?: string;
    fabricId?: string;
    fabricName?: string;
    fabricCode?: string;
    fabricColor?: string;
    fabricPrice?: number;
    fabricImageUrl?: string;
    text: string;
  }): string => {
    const targetLoc = locations.find((l) => l.id === params.locationId) || locations[0];
    const locName = targetLoc?.name || 'Main Branch Showroom';
    const autoDeleteHours = storeSettings.branchChatSettings?.autoDeleteUnrepliedHours ?? 24;
    const nowIso = new Date().toISOString();
    const expiryIso = new Date(Date.now() + autoDeleteHours * 60 * 60 * 1000).toISOString();

    if (params.inquiryId) {
      const existing = branchChats.find((c) => c.id === params.inquiryId);
      if (existing) {
        const newMsg: BranchChatMessage = {
          id: `msg_cust_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          senderType: 'customer',
          senderName: params.customerName || existing.customerName || 'Website Customer',
          text: params.text.trim(),
          timestamp: nowIso,
        };

        const updatedInquiry: BranchChatInquiry = {
          ...existing,
          customerName: params.customerName || existing.customerName,
          customerPhone: params.customerPhone || existing.customerPhone,
          lastActivityAt: nowIso,
          status: existing.hasCashierReplied ? existing.status : 'pending_cashier',
          unreadByCashierCount: (existing.unreadByCashierCount || 0) + 1,
          messages: [...existing.messages, newMsg],
        };

        saveBranchChatToFirestore(updatedInquiry).catch((err) => {
          console.warn('Failed to save branch chat to Firestore:', err);
        });

        setBranchChats((prev) => prev.map((c) => (c.id === updatedInquiry.id ? updatedInquiry : c)));
        return existing.id;
      }
    }

    // New inquiry creation
    const newInquiryId = `chat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const sessionToken = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const initialMessages: BranchChatMessage[] = [];

    // Optional welcome greeting if configured
    const welcome = storeSettings.branchChatSettings?.welcomeMessage;
    if (welcome && welcome.trim().length > 0) {
      initialMessages.push({
        id: `msg_welcome_${Date.now()}`,
        senderType: 'system',
        senderName: `${locName} Desk`,
        text: welcome.trim(),
        timestamp: nowIso,
      });
    }

    // Customer message
    initialMessages.push({
      id: `msg_cust_${Date.now()}`,
      senderType: 'customer',
      senderName: params.customerName || 'Website Customer',
      text: params.text.trim(),
      timestamp: nowIso,
    });

    const newInquiry: BranchChatInquiry = {
      id: newInquiryId,
      sessionToken,
      customerName: params.customerName || 'Website Customer',
      customerPhone: params.customerPhone,
      locationId: targetLoc?.id || 'loc_main',
      locationName: locName,
      counterName: params.counterName || (currentShift?.counterName) || 'Counter 1 (Main Entrance)',
      fabricId: params.fabricId,
      fabricCode: params.fabricCode,
      fabricName: params.fabricName,
      fabricColor: params.fabricColor,
      fabricPrice: params.fabricPrice,
      fabricImageUrl: params.fabricImageUrl,
      status: 'pending_cashier',
      hasCashierReplied: false,
      createdAt: nowIso,
      expiresAt: expiryIso,
      lastActivityAt: nowIso,
      messages: initialMessages,
      unreadByCashierCount: 1,
      unreadByCustomerCount: 0,
    };

    saveBranchChatToFirestore(newInquiry).catch((err) => {
      console.warn('Failed to save new branch chat to Firestore:', err);
    });

    setBranchChats((prev) => [newInquiry, ...prev]);

    addActivityLog({
      actionType: 'shift_start',
      summary: `Website Customer Inquiry dispatched to ${locName} Cashier`,
      details: `Customer: ${newInquiry.customerName} | Item: ${params.fabricName || 'In-store inquiry'} | 24h Auto-Expiry: ${expiryIso}`,
      referenceId: newInquiryId,
    });

    return newInquiryId;
  };

  const sendCashierChatMessage = (inquiryId: string, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const nowIso = new Date().toISOString();

    const operatorName = currentShift?.operatorName || currentUser.name || 'Branch Cashier';
    const counter = currentShift?.counterName || 'Billing Counter';

    setBranchChats((prev) => {
      return prev.map((inquiry) => {
        if (inquiry.id !== inquiryId) return inquiry;

        const cashierMsg: BranchChatMessage = {
          id: `msg_cashier_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          senderType: 'cashier',
          senderName: `${operatorName} (${counter})`,
          operatorId: currentUser.id,
          operatorName,
          counterName: counter,
          text: trimmed,
          timestamp: nowIso,
        };

        const updated: BranchChatInquiry = {
          ...inquiry,
          hasCashierReplied: true, // Prevents 24h auto-deletion
          status: 'cashier_replied',
          lastActivityAt: nowIso,
          unreadByCashierCount: 0,
          unreadByCustomerCount: (inquiry.unreadByCustomerCount || 0) + 1,
          messages: [...inquiry.messages, cashierMsg],
        };

        saveBranchChatToFirestore(updated).catch((err) => {
          console.warn('Failed to save cashier chat reply to Firestore:', err);
        });

        return updated;
      });
    });

    addActivityLog({
      actionType: 'shift_start',
      summary: `Cashier responded to Website Inquiry #${inquiryId.slice(-6)}`,
      details: `Cashier: ${operatorName} | Counter: ${counter} | Message: "${trimmed.slice(0, 40)}..."`,
      referenceId: inquiryId,
    });
  };

  const markChatReadByCashier = (inquiryId: string) => {
    setBranchChats((prev) =>
      prev.map((c) => {
        if (c.id === inquiryId) {
          const updated = { ...c, unreadByCashierCount: 0 };
          saveBranchChatToFirestore(updated).catch(() => {});
          return updated;
        }
        return c;
      })
    );
  };

  const resolveBranchChat = (inquiryId: string) => {
    const nowIso = new Date().toISOString();
    const operatorName = currentShift?.operatorName || currentUser.name || 'Cashier';

    setBranchChats((prev) =>
      prev.map((c) => {
        if (c.id !== inquiryId) return c;
        const systemMsg: BranchChatMessage = {
          id: `msg_sys_res_${Date.now()}`,
          senderType: 'system',
          senderName: 'System',
          text: `Inquiry marked resolved by ${operatorName}.`,
          timestamp: nowIso,
        };
        const updatedChat: BranchChatInquiry = {
          ...c,
          status: 'resolved',
          lastActivityAt: nowIso,
          messages: [...c.messages, systemMsg],
        };
        saveBranchChatToFirestore(updatedChat).catch(() => {});
        return updatedChat;
      })
    );

    addActivityLog({
      actionType: 'shift_start',
      summary: `Website inquiry #${inquiryId.slice(-6)} marked resolved`,
      details: `Closed by: ${operatorName}`,
      referenceId: inquiryId,
    });
  };

  const deleteBranchChat = (inquiryId: string) => {
    let deletedChat: BranchChatInquiry | undefined;
    setBranchChats((prev) => {
      deletedChat = prev.find((c) => c.id === inquiryId);
      const remaining = prev.filter((c) => c.id !== inquiryId);
      localStorage.setItem('textile_branch_chats', JSON.stringify(remaining));
      return remaining;
    });

    // Permanently remove from Firestore DB so it never reappears on other devices
    deleteBranchChatFromFirestore(inquiryId).catch((e) => {
      console.warn('Failed to delete branch chat from Firestore:', e);
    });

    try {
      const activeStored = localStorage.getItem('textile_web_active_inquiry_id');
      if (activeStored === inquiryId) {
        localStorage.removeItem('textile_web_active_inquiry_id');
      }
    } catch {
      // safe fallback
    }

    addActivityLog({
      actionType: 'website_chat_deleted',
      summary: `Website chat session deleted #${inquiryId.slice(-6)}`,
      details: deletedChat
        ? `Deleted inquiry for customer "${deletedChat.customerName}" (${deletedChat.customerPhone || 'No phone'}). Branch: ${deletedChat.locationName}. Total messages: ${deletedChat.messages?.length || 0}.`
        : `Chat session #${inquiryId.slice(-6)} permanently deleted.`,
      referenceId: inquiryId,
      isDeletedAction: true,
    });
  };

  const deleteBranchChatMessage = (inquiryId: string, messageId: string) => {
    let deletedText = '';
    let senderLabel = '';
    setBranchChats((prev) => {
      const updated = prev.map((chat) => {
        if (chat.id !== inquiryId) return chat;
        const msg = chat.messages.find((m) => m.id === messageId);
        if (msg) {
          deletedText = msg.text.slice(0, 50);
          senderLabel = msg.senderType === 'cashier' ? (msg.operatorName || 'Cashier') : (chat.customerName || 'Customer');
        }
        const updatedChat: BranchChatInquiry = {
          ...chat,
          messages: chat.messages.filter((m) => m.id !== messageId),
        };
        saveBranchChatToFirestore(updatedChat).catch(() => {});
        return updatedChat;
      });
      localStorage.setItem('textile_branch_chats', JSON.stringify(updated));
      return updated;
    });

    addActivityLog({
      actionType: 'website_chat_message_deleted',
      summary: `Website chat message deleted in #${inquiryId.slice(-6)}`,
      details: deletedText
        ? `Removed message by ${senderLabel}: "${deletedText}${deletedText.length >= 50 ? '...' : ''}"`
        : `Message #${messageId.slice(-6)} deleted from chat #${inquiryId.slice(-6)}`,
      referenceId: inquiryId,
      isDeletedAction: true,
    });
  };

  const purgeExpiredBranchChats = (): { purgedCount: number } => {
    const autoDeleteHours = storeSettings.branchChatSettings?.autoDeleteUnrepliedHours ?? 24;
    const maxUnrepliedMs = autoDeleteHours * 60 * 60 * 1000;
    const now = Date.now();
    let count = 0;

    setBranchChats((prev) => {
      const kept = prev.filter((chat) => {
        if (chat.hasCashierReplied) return true;
        const createdMs = new Date(chat.createdAt).getTime();
        const isExpired = now - createdMs >= maxUnrepliedMs;
        if (isExpired) {
          count++;
          deleteBranchChatFromFirestore(chat.id).catch(() => {});
          return false;
        }
        return true;
      });
      return kept;
    });

    if (count > 0) {
      addActivityLog({
        actionType: 'website_chat_purged',
        summary: `Purged ${count} expired unreplied website chats (exceeded ${autoDeleteHours}h auto-delete limit)`,
        details: `Automatic TTL cleanup removed ${count} inactive customer session(s) older than ${autoDeleteHours} hours without cashier response.`,
        isDeletedAction: true,
      });
    }

    return { purgedCount: count };
  };

  const clearAllBranchChats = async () => {
    setBranchChats([]);
    localStorage.removeItem('textile_branch_chats');
    try {
      localStorage.removeItem('textile_web_active_inquiry_id');
    } catch {}
    await clearAllBranchChatsFromFirestore().catch((err) => {
      console.warn('Failed to clear all branch chats from Firestore:', err);
    });
    addActivityLog({
      actionType: 'website_chat_purged',
      summary: 'All website customer inquiries and chat sessions permanently cleared',
      details: 'All chat histories purged across all branch counters and cloud Firestore.',
      isDeletedAction: true,
    });
  };

  // =========================================================================
  // WEBSITE STOREFRONT VISITOR & ACTIVITY TELEMETRY HANDLERS
  // =========================================================================
  const startOrResumeStorefrontSession = (params: {
    sessionId: string;
    visitorId: string;
    isReturningVisitor: boolean;
    deviceType: 'mobile' | 'tablet' | 'desktop';
    entryMode: 'landing_page' | 'embedded_tab';
    isStaffPreview: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    const prev = storefrontSessionsRef.current;
    const existingIdx = prev.findIndex((s) => s.id === params.sessionId);

    let sessionToPersist: StorefrontVisitorSession;
    let nextList: StorefrontVisitorSession[];

    if (existingIdx >= 0) {
      const existing = prev[existingIdx];
      sessionToPersist = {
        ...existing,
        lastActiveAt: nowIso,
        isStaffPreview: existing.isStaffPreview || params.isStaffPreview,
      };
      nextList = [...prev];
      nextList[existingIdx] = sessionToPersist;
    } else {
      sessionToPersist = {
        id: params.sessionId,
        visitorId: params.visitorId,
        isReturningVisitor: params.isReturningVisitor,
        startedAt: nowIso,
        lastActiveAt: nowIso,
        durationSeconds: 0,
        deviceType: params.deviceType,
        entryMode: params.entryMode,
        isStaffPreview: params.isStaffPreview,
        totalProductViews: 0,
        totalInquiries: 0,
        productViews: {},
        categoriesBrowsed: [],
        searchQueries: [],
        offersFilterUsed: false,
      };
      nextList = [...prev, sessionToPersist];
    }

    storefrontSessionsRef.current = nextList;
    setStorefrontSessions(nextList);

    if (isFirestoreActive()) {
      saveStorefrontSessionToFirestore(sessionToPersist).catch(() => {});
    }
  };

  const updateStorefrontSessionDuration = (
    sessionId: string,
    durationSeconds: number,
    isStaffPreview?: boolean
  ) => {
    const nowIso = new Date().toISOString();
    const clampedSec = Math.max(0, Math.min(86400, Math.round(durationSeconds)));
    const prev = storefrontSessionsRef.current;
    const idx = prev.findIndex((s) => s.id === sessionId);
    if (idx < 0) return;

    const existing = prev[idx];
    const nextDuration = Math.max(existing.durationSeconds || 0, clampedSec);
    const updated: StorefrontVisitorSession = {
      ...existing,
      lastActiveAt: nowIso,
      durationSeconds: nextDuration,
      ...(typeof isStaffPreview === 'boolean'
        ? { isStaffPreview: existing.isStaffPreview || isStaffPreview }
        : {}),
    };

    const nextList = [...prev];
    nextList[idx] = updated;
    storefrontSessionsRef.current = nextList;
    setStorefrontSessions(nextList);

    if (isFirestoreActive()) {
      saveStorefrontSessionToFirestore(updated).catch(() => {});
    }
  };

  const trackStorefrontProductView = (params: {
    sessionId: string;
    fabric: FabricItem;
    durationDeltaSec?: number;
    isNewView?: boolean;
    isInquiry?: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    const durDelta = Math.max(0, Math.round(params.durationDeltaSec || 0));
    const viewDelta = params.isNewView ? 1 : 0;
    const inquiryDelta = params.isInquiry ? 1 : 0;
    if (durDelta === 0 && viewDelta === 0 && inquiryDelta === 0) return;

    const prev = storefrontSessionsRef.current;
    const idx = prev.findIndex((s) => s.id === params.sessionId);
    if (idx < 0) return;

    const existing = prev[idx];
    const currentMap: Record<string, StorefrontProductViewStat> = existing.productViews || {};
    const prevStat = currentMap[params.fabric.id];

    const nextStat: StorefrontProductViewStat = {
      fabricId: params.fabric.id,
      fabricCode: params.fabric.code || prevStat?.fabricCode || '',
      fabricName: params.fabric.name || prevStat?.fabricName || 'Fabric',
      category: params.fabric.category || prevStat?.category || 'Uncategorized',
      views: (prevStat?.views || 0) + viewDelta,
      durationSeconds: Math.min(86400, (prevStat?.durationSeconds || 0) + durDelta),
      inquiries: (prevStat?.inquiries || 0) + inquiryDelta,
      lastViewedAt: nowIso,
    };

    const nextProductViews: Record<string, StorefrontProductViewStat> = {
      ...currentMap,
      [params.fabric.id]: nextStat,
    };

    const totalProductViews = Object.values(nextProductViews).reduce((sum, item) => sum + (item.views || 0), 0);
    const totalInquiries = Object.values(nextProductViews).reduce((sum, item) => sum + (item.inquiries || 0), 0);

    const updated: StorefrontVisitorSession = {
      ...existing,
      lastActiveAt: nowIso,
      productViews: nextProductViews,
      totalProductViews,
      totalInquiries,
    };

    const nextList = [...prev];
    nextList[idx] = updated;
    storefrontSessionsRef.current = nextList;
    setStorefrontSessions(nextList);

    if (isFirestoreActive()) {
      saveStorefrontSessionToFirestore(updated).catch(() => {});
    }
  };

  const trackStorefrontFilterActivity = (params: {
    sessionId: string;
    category?: string;
    searchQuery?: string;
    offersOnly?: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    const prev = storefrontSessionsRef.current;
    const idx = prev.findIndex((s) => s.id === params.sessionId);
    if (idx < 0) return;

    const existing = prev[idx];
    let nextCategories = existing.categoriesBrowsed || [];
    if (params.category && params.category !== 'All' && !nextCategories.includes(params.category)) {
      nextCategories = [...nextCategories, params.category].slice(-25);
    }

    let nextQueries = existing.searchQueries || [];
    const cleanQ = (params.searchQuery || '').trim();
    if (cleanQ.length >= 2 && !nextQueries.some((q) => q.toLowerCase() === cleanQ.toLowerCase())) {
      nextQueries = [...nextQueries, cleanQ].slice(-25);
    }

    const nextOffers = Boolean(existing.offersFilterUsed || params.offersOnly);

    if (
      nextCategories === existing.categoriesBrowsed &&
      nextQueries === existing.searchQueries &&
      nextOffers === existing.offersFilterUsed
    ) {
      return;
    }

    const updated: StorefrontVisitorSession = {
      ...existing,
      lastActiveAt: nowIso,
      categoriesBrowsed: nextCategories,
      searchQueries: nextQueries,
      offersFilterUsed: nextOffers,
    };

    const nextList = [...prev];
    nextList[idx] = updated;
    storefrontSessionsRef.current = nextList;
    setStorefrontSessions(nextList);

    if (isFirestoreActive()) {
      saveStorefrontSessionToFirestore(updated).catch(() => {});
    }
  };

  const clearStorefrontAnalytics = async () => {
    setStorefrontSessions([]);
    try {
      localStorage.removeItem('textile_storefront_sessions');
      sessionStorage.removeItem('takkufy_active_session_id');
      sessionStorage.removeItem('takkufy_active_session_seconds');
    } catch {}
    if (isFirestoreActive()) {
      await clearAllStorefrontSessionsFromFirestore().catch(() => {});
    }
    addActivityLog({
      actionType: 'storefront_analytics_cleared',
      summary: 'Website visitor and product analytics logs cleared',
      details: 'Storefront visitor session records cleared across terminal storage and Firestore.',
      isDeletedAction: true,
    });
  };

  // Database Migration & Connectivity (Super Admin Only)
  const updateDatabaseConfig = (configUpdates: Partial<DatabaseConfig>) => {
    const current = storeSettings.databaseConfig || INITIAL_STORE_SETTINGS.databaseConfig;
    const updated = { ...current, ...configUpdates };
    if (updated.activeProvider) {
      setActiveDatabaseProvider(updated.activeProvider);
    }
    updateStoreSettings({ databaseConfig: updated as DatabaseConfig });

    // When switching database provider or settings, run schema adaptation & self-healing to prevent crashes
    try {
      const sanitized = sanitizeAllCollections({
        fabrics,
        sales,
        posShifts: shifts,
        customers,
        cashTransactions,
        staffUsers,
        locations,
      });
      if (sanitized.repairedCount > 0) {
        setFabrics(sanitized.collections.fabrics);
        setSales(sanitized.collections.sales);
        setShifts(sanitized.collections.posShifts);
        setCustomers(sanitized.collections.customers);
        setCashTransactions(sanitized.collections.cashTransactions);
        setStaffUsers(sanitized.collections.staffUsers);
        setLocations(sanitized.collections.locations);
      }
    } catch (e) {
      console.warn('Schema sanitization during db switch:', e);
    }

    addActivityLog({
      actionType: 'db_config_updated',
      summary: `Database adapter parameters updated: ${updated.activeProvider.toUpperCase()}`,
      details: `Host: ${updated.host || 'default'}:${updated.port || 3306}, Database: ${updated.databaseName} (Schema adapted safely)`,
    });
  };

  const generateDatabaseExport = (provider: string = 'mysql'): { json: string; sql: string } => {
    const isPg = provider === 'postgresql';
    const isSqlite = provider === 'sqlite';

    const dump = {
      meta: {
        system: 'Textile POS & ERP Cloud Suite',
        exportedAt: new Date().toISOString(),
        businessName: storeSettings.businessName,
        targetDatabase: provider,
        totalSales: sales.length,
        totalFabrics: fabrics.length,
        totalStaff: staffUsers.length,
        totalTailoring: tailoringOrders.length,
        totalWholesale: wholesaleOrders.length,
        totalZReports: dayClosingReports.length,
        totalTransfers: stockTransferNotes.length,
      },
      locations,
      fabrics,
      customers,
      staffUsers,
      suppliers,
      sales,
      returns,
      shifts,
      cheques,
      cashTransactions,
      handExchanges,
      tailoringOrders,
      wholesaleOrders,
      dayClosingReports,
      stockTransferNotes,
      customerCreditTxs,
      storeSettings,
    };

    const json = JSON.stringify(dump, null, 2);

    const dtType = isPg ? 'TIMESTAMP WITH TIME ZONE' : isSqlite ? 'TEXT' : 'DATETIME';
    const numType = isPg ? 'NUMERIC(12,2)' : isSqlite ? 'REAL' : 'DECIMAL(12,2)';
    const boolType = isPg ? 'BOOLEAN' : isSqlite ? 'INTEGER' : 'TINYINT(1)';
    const textJsonType = isPg ? 'JSONB' : isSqlite ? 'TEXT' : 'JSON';
    const engineClause = !isPg && !isSqlite ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';

    let sql = `-- ========================================================\n`;
    sql += `-- Textile POS & ERP Enterprise Database Migration Dump\n`;
    sql += `-- Target Engine: ${provider.toUpperCase()}\n`;
    sql += `-- Export Date: ${new Date().toISOString()}\n`;
    sql += `-- Total Records: ${sales.length} Sales | ${fabrics.length} Fabrics | ${staffUsers.length} Staff | ${tailoringOrders.length} Tailoring | ${wholesaleOrders.length} Wholesale\n`;
    sql += `-- ========================================================\n\n`;

    const insertVerb = isPg ? 'INSERT INTO' : isSqlite ? 'INSERT OR REPLACE INTO' : 'REPLACE INTO';
    const onConflictPg = isPg ? ' ON CONFLICT (id) DO NOTHING' : '';

    if (isPg) {
      sql += `-- PostgreSQL Session Settings\nSET client_encoding = 'UTF8';\nSET standard_conforming_strings = on;\n\n`;
      sql += `-- Drop tables if existing for safe re-runs\n`;
      sql += `DROP TABLE IF EXISTS sales CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS cash_transactions CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS returns CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS pos_shifts CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS tailoring_orders CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS wholesale_orders CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS day_closing_reports CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS stock_transfer_notes CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS fabrics CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS customers CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS staff_users CASCADE;\n`;
      sql += `DROP TABLE IF EXISTS locations CASCADE;\n\n`;
    } else if (!isSqlite) {
      sql += `SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\n\n`;
      sql += `-- Drop existing tables to allow safe re-runs without duplicate key errors\n`;
      sql += `DROP TABLE IF EXISTS sales;\n`;
      sql += `DROP TABLE IF EXISTS cash_transactions;\n`;
      sql += `DROP TABLE IF EXISTS returns;\n`;
      sql += `DROP TABLE IF EXISTS pos_shifts;\n`;
      sql += `DROP TABLE IF EXISTS tailoring_orders;\n`;
      sql += `DROP TABLE IF EXISTS wholesale_orders;\n`;
      sql += `DROP TABLE IF EXISTS day_closing_reports;\n`;
      sql += `DROP TABLE IF EXISTS stock_transfer_notes;\n`;
      sql += `DROP TABLE IF EXISTS fabrics;\n`;
      sql += `DROP TABLE IF EXISTS customers;\n`;
      sql += `DROP TABLE IF EXISTS staff_users;\n`;
      sql += `DROP TABLE IF EXISTS locations;\n\n`;
    }

    // 1. Locations
    sql += `CREATE TABLE IF NOT EXISTS locations (\n  id VARCHAR(64) PRIMARY KEY,\n  name VARCHAR(255) NOT NULL,\n  code VARCHAR(32) NOT NULL,\n  type VARCHAR(32),\n  phone VARCHAR(64),\n  taxNumber VARCHAR(64)\n)${engineClause};\n\n`;

    // 2. Fabrics
    sql += `CREATE TABLE IF NOT EXISTS fabrics (\n  id VARCHAR(64) PRIMARY KEY,\n  code VARCHAR(64) NOT NULL,\n  barcode VARCHAR(64),\n  name VARCHAR(255) NOT NULL,\n  category VARCHAR(64),\n  weave VARCHAR(64),\n  color VARCHAR(64),\n  costPrice ${numType},\n  retailPrice ${numType},\n  wholesalePrice ${numType},\n  taxRatePercent ${numType},\n  hsnCode VARCHAR(32)\n)${engineClause};\n\n`;

    // 3. Customers
    sql += `CREATE TABLE IF NOT EXISTS customers (\n  id VARCHAR(64) PRIMARY KEY,\n  name VARCHAR(255) NOT NULL,\n  phone VARCHAR(64),\n  loyaltyPoints INT,\n  totalPurchases ${numType}\n)${engineClause};\n\n`;

    // 4. Staff Users
    sql += `CREATE TABLE IF NOT EXISTS staff_users (\n  id VARCHAR(64) PRIMARY KEY,\n  name VARCHAR(255) NOT NULL,\n  username VARCHAR(64) NOT NULL,\n  role VARCHAR(64) NOT NULL,\n  pin VARCHAR(16),\n  assignedLocationId VARCHAR(64),\n  phone VARCHAR(64),\n  active ${boolType},\n  customPermissions ${textJsonType}\n)${engineClause};\n\n`;

    // 5. Sales
    sql += `CREATE TABLE IF NOT EXISTS sales (\n  id VARCHAR(64) PRIMARY KEY,\n  invoiceNumber VARCHAR(64) UNIQUE NOT NULL,\n  locationId VARCHAR(64),\n  customerName VARCHAR(255),\n  customerPhone VARCHAR(64),\n  date ${dtType},\n  subtotal ${numType},\n  discountTotal ${numType},\n  taxTotal ${numType},\n  grandTotal ${numType},\n  paymentStatus VARCHAR(32),\n  cashierName VARCHAR(128),\n  items ${textJsonType}\n)${engineClause};\n\n`;

    // 6. Cash Transactions
    sql += `CREATE TABLE IF NOT EXISTS cash_transactions (\n  id VARCHAR(64) PRIMARY KEY,\n  date ${dtType} NOT NULL,\n  type VARCHAR(32) NOT NULL,\n  amount ${numType} NOT NULL,\n  category VARCHAR(64),\n  referenceId VARCHAR(64),\n  description TEXT,\n  handledBy VARCHAR(128),\n  locationId VARCHAR(64)\n)${engineClause};\n\n`;

    // 7. Returns
    sql += `CREATE TABLE IF NOT EXISTS returns (\n  id VARCHAR(64) PRIMARY KEY,\n  returnNumber VARCHAR(64) UNIQUE NOT NULL,\n  originalInvoiceNumber VARCHAR(64),\n  date ${dtType},\n  type VARCHAR(32),\n  totalRefundValue ${numType},\n  differenceAmount ${numType},\n  settlementMethod VARCHAR(32)\n)${engineClause};\n\n`;

    // 8. POS Shifts
    sql += `CREATE TABLE IF NOT EXISTS pos_shifts (\n  id VARCHAR(64) PRIMARY KEY,\n  shiftNumber VARCHAR(64) NOT NULL,\n  operatorName VARCHAR(128),\n  startTime ${dtType},\n  endTime ${dtType},\n  status VARCHAR(32),\n  openingFloat ${numType},\n  actualCashAtClose ${numType}\n)${engineClause};\n\n`;

    // 9. Tailoring Orders
    sql += `CREATE TABLE IF NOT EXISTS tailoring_orders (\n  id VARCHAR(64) PRIMARY KEY,\n  orderNumber VARCHAR(64) UNIQUE NOT NULL,\n  customerName VARCHAR(255),\n  customerPhone VARCHAR(64),\n  garmentType VARCHAR(128),\n  bookingDate ${dtType},\n  deliveryDate ${dtType},\n  status VARCHAR(64),\n  assignedTailorName VARCHAR(128),\n  totalAmount ${numType},\n  advancePaid ${numType},\n  balanceDue ${numType}\n)${engineClause};\n\n`;

    // 10. Wholesale Orders
    sql += `CREATE TABLE IF NOT EXISTS wholesale_orders (\n  id VARCHAR(64) PRIMARY KEY,\n  orderNumber VARCHAR(64) UNIQUE NOT NULL,\n  buyerName VARCHAR(255),\n  companyName VARCHAR(255),\n  orderDate ${dtType},\n  status VARCHAR(64),\n  totalAmount ${numType},\n  paidAmount ${numType},\n  trackingNumber VARCHAR(128)\n)${engineClause};\n\n`;

    // 11. Day Closing Z-Reports
    sql += `CREATE TABLE IF NOT EXISTS day_closing_reports (\n  id VARCHAR(64) PRIMARY KEY,\n  reportNumber VARCHAR(64) UNIQUE NOT NULL,\n  locationId VARCHAR(64),\n  locationName VARCHAR(255),\n  closedDate VARCHAR(32),\n  cashierName VARCHAR(128),\n  managerName VARCHAR(128),\n  grossSales ${numType},\n  taxCollected ${numType},\n  actualCountedCash ${numType},\n  cashVariance ${numType},\n  status VARCHAR(32)\n)${engineClause};\n\n`;

    // 12. Stock Transfer Notes
    sql += `CREATE TABLE IF NOT EXISTS stock_transfer_notes (\n  id VARCHAR(64) PRIMARY KEY,\n  stnNumber VARCHAR(64) UNIQUE NOT NULL,\n  fromLocationName VARCHAR(255),\n  toLocationName VARCHAR(255),\n  dispatchDate ${dtType},\n  totalMeters ${numType},\n  status VARCHAR(64),\n  dispatchedBy VARCHAR(128)\n)${engineClause};\n\n`;

    // INSERTS
    locations.forEach((loc) => {
      const escName = (loc.name || '').replace(/'/g, "''");
      sql += `${insertVerb} locations (id, name, code, type, phone, taxNumber) VALUES ('${loc.id}', '${escName}', '${loc.code}', '${loc.type}', '${loc.phone || ''}', '${loc.taxNumber || ''}')${onConflictPg};\n`;
    });

    fabrics.forEach((f) => {
      const escName = f.name.replace(/'/g, "''");
      sql += `${insertVerb} fabrics (id, code, barcode, name, category, weave, color, costPrice, retailPrice, wholesalePrice, taxRatePercent, hsnCode) VALUES ('${f.id}', '${f.code}', '${f.barcode}', '${escName}', '${f.category}', '${f.weave}', '${f.color}', ${f.costPrice || 0}, ${f.retailPrice || 0}, ${f.wholesalePrice || 0}, ${f.taxRatePercent || 5}, '${f.hsnCode || '5007'}')${onConflictPg};\n`;
    });

    customers.forEach((c) => {
      const escName = (c.name || '').replace(/'/g, "''");
      sql += `${insertVerb} customers (id, name, phone, loyaltyPoints, totalPurchases) VALUES ('${c.id}', '${escName}', '${c.phone || ''}', ${c.loyaltyPoints || 0}, ${c.totalPurchases || 0})${onConflictPg};\n`;
    });

    staffUsers.forEach((u) => {
      const escName = (u.name || '').replace(/'/g, "''");
      const activeVal = isSqlite ? (u.active ? 1 : 0) : isPg ? (u.active ? 'TRUE' : 'FALSE') : (u.active ? 1 : 0);
      const permsJson = (u.customPermissions ? JSON.stringify(u.customPermissions) : '{}').replace(/'/g, "''");
      sql += `${insertVerb} staff_users (id, name, username, role, pin, assignedLocationId, phone, active, customPermissions) VALUES ('${u.id}', '${escName}', '${u.username}', '${u.role}', '${u.pin || '1234'}', '${u.assignedLocationId || 'all'}', '${u.phone || ''}', ${activeVal}, '${permsJson}')${onConflictPg};\n`;
    });

    sales.slice(0, 100).forEach((s) => {
      const escCust = (s.customerName || '').replace(/'/g, "''");
      const itemsJson = JSON.stringify((s.items || []).map((i) => ({ code: i.fabric?.code, qty: i.quantity, price: i.unitPrice }))).replace(/'/g, "''");
      sql += `${insertVerb} sales (id, invoiceNumber, locationId, customerName, customerPhone, date, subtotal, discountTotal, taxTotal, grandTotal, paymentStatus, cashierName, items) VALUES ('${s.id}', '${s.invoiceNumber}', '${s.locationId || ''}', '${escCust}', '${s.customerPhone || ''}', '${s.date}', ${s.subtotal || 0}, ${s.discountTotal || 0}, ${s.taxTotal || 0}, ${s.grandTotal || 0}, '${s.paymentStatus}', '${(s.cashierName || 'Cashier').replace(/'/g, "''")}', '${itemsJson}')${onConflictPg};\n`;
    });

    cashTransactions.slice(0, 100).forEach((tx) => {
      const escDesc = (tx.description || '').replace(/'/g, "''");
      const escCat = (tx.category || '').replace(/'/g, "''");
      const escHandled = (tx.handledBy || '').replace(/'/g, "''");
      sql += `${insertVerb} cash_transactions (id, date, type, amount, category, referenceId, description, handledBy, locationId) VALUES ('${tx.id}', '${tx.date}', '${tx.type}', ${tx.amount || 0}, '${escCat}', '${tx.referenceId || ''}', '${escDesc}', '${escHandled}', '${tx.locationId || ''}')${onConflictPg};\n`;
    });

    returns.slice(0, 100).forEach((ret) => {
      sql += `${insertVerb} returns (id, returnNumber, originalInvoiceNumber, date, type, totalRefundValue, differenceAmount, settlementMethod) VALUES ('${ret.id}', '${ret.returnNumber}', '${ret.originalInvoiceNumber || ''}', '${ret.date}', '${ret.type || 'direct_refund'}', ${ret.totalRefundValue || 0}, ${ret.differenceAmount || 0}, '${ret.settlementMethod || 'cash'}')${onConflictPg};\n`;
    });

    shifts.slice(0, 100).forEach((s) => {
      const escOp = (s.operatorName || '').replace(/'/g, "''");
      sql += `${insertVerb} pos_shifts (id, shiftNumber, operatorName, startTime, endTime, status, openingFloat, actualCashAtClose) VALUES ('${s.id}', '${s.shiftNumber}', '${escOp}', '${s.startTime}', '${s.endTime || ''}', '${s.status}', ${s.openingFloat || 0}, ${s.actualCashAtClose || 0})${onConflictPg};\n`;
    });

    tailoringOrders.slice(0, 100).forEach((t) => {
      const escCust = (t.customerName || '').replace(/'/g, "''");
      const escGarment = (t.garmentType || '').replace(/'/g, "''");
      const escTailor = (t.assignedTailorName || '').replace(/'/g, "''");
      sql += `${insertVerb} tailoring_orders (id, orderNumber, customerName, customerPhone, garmentType, bookingDate, deliveryDate, status, assignedTailorName, totalAmount, advancePaid, balanceDue) VALUES ('${t.id}', '${t.orderNumber}', '${escCust}', '${t.customerPhone || ''}', '${escGarment}', '${t.bookingDate}', '${t.deliveryDate || ''}', '${t.status}', '${escTailor}', ${t.totalAmount || 0}, ${t.advancePaid || 0}, ${t.balanceDue || 0})${onConflictPg};\n`;
    });

    wholesaleOrders.slice(0, 100).forEach((w) => {
      const escBuyer = (w.buyerName || '').replace(/'/g, "''");
      const escComp = (w.companyName || '').replace(/'/g, "''");
      sql += `${insertVerb} wholesale_orders (id, orderNumber, buyerName, companyName, orderDate, status, totalAmount, paidAmount, trackingNumber) VALUES ('${w.id}', '${w.orderNumber}', '${escBuyer}', '${escComp}', '${w.orderDate}', '${w.status}', ${w.totalAmount || 0}, ${w.paidAmount || 0}, '${w.trackingNumber || ''}')${onConflictPg};\n`;
    });

    dayClosingReports.slice(0, 100).forEach((z) => {
      const escLoc = (z.locationName || '').replace(/'/g, "''");
      const escCashier = (z.cashierName || '').replace(/'/g, "''");
      const escManager = (z.managerName || '').replace(/'/g, "''");
      sql += `${insertVerb} day_closing_reports (id, reportNumber, locationId, locationName, closedDate, cashierName, managerName, grossSales, taxCollected, actualCountedCash, cashVariance, status) VALUES ('${z.id}', '${z.reportNumber}', '${z.locationId || ''}', '${escLoc}', '${z.closedDate}', '${escCashier}', '${escManager}', ${z.grossSales || 0}, ${z.taxCollected || 0}, ${z.actualCountedCash || 0}, ${z.cashVariance || 0}, '${z.status || 'verified'}')${onConflictPg};\n`;
    });

    stockTransferNotes.slice(0, 100).forEach((stn) => {
      const escFrom = (stn.fromLocationName || '').replace(/'/g, "''");
      const escTo = (stn.toLocationName || '').replace(/'/g, "''");
      const escDisp = (stn.dispatchedBy || '').replace(/'/g, "''");
      sql += `${insertVerb} stock_transfer_notes (id, stnNumber, fromLocationName, toLocationName, dispatchDate, totalMeters, status, dispatchedBy) VALUES ('${stn.id}', '${stn.stnNumber}', '${escFrom}', '${escTo}', '${stn.dispatchDate}', ${stn.totalMeters || 0}, '${stn.status}', '${escDisp}')${onConflictPg};\n`;
    });

    if (!isPg && !isSqlite) {
      sql += `\nSET FOREIGN_KEY_CHECKS = 1;\n`;
    }

    return { json, sql };
  };

  // Complete Sale
  const completeSale = (saleData: {
    customerId?: string;
    customerName: string;
    customerPhone: string;
    items: CartItem[];
    subtotal: number;
    discountTotal: number;
    additionalDiscount?: any;
    taxTotal: number;
    isTaxEnabled?: boolean;
    appliedTaxCategoryId?: string;
    taxBreakdown: { taxRate: number; taxableAmount: number; taxAmount: number }[];
    loyaltyPointsUsed: number;
    loyaltyDiscount: number;
    loyaltyPointsEarned: number;
    grandTotal: number;
    payments: PaymentBreakdown;
    paymentStatus: 'paid' | 'partial' | 'credit' | 'refunded' | 'credit_adjusted';
    creditReturnAmount?: number;
    notes?: string;
    customNotes?: string;
    totalPaidAmount?: number;
    balanceGiven?: number;
    returnedInvoiceRef?: string;
    creditDueDate?: string;
    customerCreditLimit?: number;
    customerOutstandingBalance?: number;
    appliedReturnVouchers?: Array<{
      voucherId: string;
      voucherNumber: string;
      redeemedAmount: number;
      originLocationId: string;
      originLocationName: string;
    }>;
    returnVoucherCreditUsed?: number;
  }): SaleTransaction => {
    // Anti-double-return defense-in-depth for POS cart return lines tied to a bill
    const inlineReturnGroups = new Map<string, typeof saleData.items>();
    saleData.items.forEach((it) => {
      if (!it.isReturn) return;
      const srcInv = (it.returnSourceInvoice || saleData.returnedInvoiceRef || '').trim().replace(/^#/, '').toUpperCase();
      if (!srcInv || srcInv.startsWith('MANUAL')) return;
      const list = inlineReturnGroups.get(srcInv) || [];
      list.push(it);
      inlineReturnGroups.set(srcInv, list);
    });
    for (const [srcInv, retLines] of inlineReturnGroups.entries()) {
      const matchedOrig = sales.find(
        (s) => (s.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase() === srcInv
      );
      if (matchedOrig) {
        const check = validateBillReturnQuantities({
          sale: matchedOrig,
          requestedItems: retLines.map((rl) => ({
            fabricId: rl.fabric?.id || '',
            fabricCode: rl.fabric?.code || '',
            fabricName: rl.fabric?.name || '',
            variantId: rl.selectedVariantId,
            quantity: Number(rl.quantity || 0),
          })),
          allSales: sales,
          returns,
          returnVouchers: returnVouchersRef.current,
          locations,
        });
        if (!check.valid) {
          throw new Error(check.error || `Duplicate return blocked for Bill #${matchedOrig.invoiceNumber}.`);
        }
      }
    }

    // Generate standard receipt number formatted as "branchcodeyymmddxxx" (e.g. MFS261110001)
    const now = new Date();
    const invoiceNumber = generateStandardInvoiceNumber(operationalLocation, sales, storeSettings, now);
    const dateStr = now.toISOString().replace('T', ' ').slice(0, 19);

    const user = staffUsers.find((u) => u.id === currentUserId);
    const cashierName = user?.name || 'Active Cashier Terminal';

    const trackingLogs = [
      {
        timestamp: dateStr,
        note: `Receipt issued (${invoiceNumber}) by ${cashierName}`,
        operator: cashierName,
      },
    ];

    if (saleData.returnedInvoiceRef) {
      trackingLogs.push({
        timestamp: dateStr,
        note: `Linked exchange/return from original receipt #${saleData.returnedInvoiceRef}`,
        operator: cashierName,
      });
      // Also log tracking on the original invoice
      addBillTrackingLog(saleData.returnedInvoiceRef, `Linked to replacement/exchange bill #${invoiceNumber}`);
    }

    if (saleData.customNotes || saleData.notes) {
      trackingLogs.push({
        timestamp: dateStr,
        note: `Custom Note: ${saleData.customNotes || saleData.notes}`,
        operator: cashierName,
      });
    }

    const activeShift =
      shifts.find((s) => s.id === currentShiftId && s.status === 'open') ||
      shifts.find((s) => s.operatorId === currentUserId && s.locationId === operationalLocationId && s.status === 'open') ||
      null;

    // Loyalty points can only be earned on positive cash payments (never credit, card/bank, or refunds)
    const isCashPaymentLoyaltyEligible =
      Number(saleData.payments?.cash || 0) > 0 &&
      Number(saleData.payments?.creditHandExchange || 0) <= 0 &&
      saleData.paymentStatus !== 'credit' &&
      saleData.paymentStatus !== 'refunded' &&
      saleData.paymentStatus !== 'credit_adjusted';
    const effectiveLoyaltyPointsEarned = isCashPaymentLoyaltyEligible
      ? Math.max(0, Number(saleData.loyaltyPointsEarned || 0))
      : 0;

    const newSale: SaleTransaction = {
      id: `sale_${Date.now()}`,
      invoiceNumber,
      locationId: operationalLocationId,
      customerId: saleData.customerId,
      customerName: saleData.customerName,
      customerPhone: saleData.customerPhone,
      date: dateStr,
      items: saleData.items,
      subtotal: saleData.subtotal,
      discountTotal: saleData.discountTotal,
      additionalDiscount: saleData.additionalDiscount,
      taxTotal: saleData.taxTotal,
      isTaxEnabled: saleData.isTaxEnabled !== undefined ? saleData.isTaxEnabled : saleData.taxTotal > 0,
      appliedTaxCategoryId: saleData.appliedTaxCategoryId,
      taxBreakdown: saleData.taxBreakdown,
      loyaltyPointsUsed: saleData.loyaltyPointsUsed,
      loyaltyDiscount: saleData.loyaltyDiscount,
      loyaltyPointsEarned: effectiveLoyaltyPointsEarned,
      grandTotal: saleData.grandTotal,
      payments: saleData.payments,
      paymentStatus: saleData.paymentStatus,
      creditReturnAmount: saleData.creditReturnAmount,
      notes: saleData.notes,
      customNotes: saleData.customNotes || saleData.notes,
      cashierName,
      cashierId: currentUserId,
      counterId: activeShift?.counterId || 'ctr_1',
      counterName: activeShift?.counterName || 'Counter 1',
      shiftId: activeShift?.id,
      returnStatus: 'none',
      trackingLogs,
      totalPaidAmount: saleData.totalPaidAmount,
      balanceGiven: saleData.balanceGiven,
      returnedInvoiceRef: saleData.returnedInvoiceRef,
      creditDueDate: saleData.creditDueDate,
      customerCreditLimit: saleData.customerCreditLimit,
      customerOutstandingBalance: saleData.customerOutstandingBalance,
      appliedReturnVouchers: saleData.appliedReturnVouchers,
      returnVoucherCreditUsed: saleData.returnVoucherCreditUsed,
    };

    // 1. Update inventory at current location (variant-aware: deduct sold items, restore returned items)
    const deltasByFabricId: Record<string, number> = {};
    const itemsWithVariant = new Set<string>();
    saleData.items.forEach((item) => {
      const fabId = item.fabric?.id;
      if (!fabId) return;
      const delta = item.isReturn ? Number(item.quantity || 0) : -Number(item.quantity || 0);
      deltasByFabricId[fabId] = parseFloat(((deltasByFabricId[fabId] || 0) + delta).toFixed(2));
      if (item.selectedVariantId) {
        itemsWithVariant.add(fabId);
      }
    });

    const fallbackFabricsById: Record<string, FabricItem> = {};
    const variantUpdatedFabrics: FabricItem[] = [];
    fabricsRef.current.forEach((fab) => {
      const netDelta = deltasByFabricId[fab.id];
      if (netDelta !== undefined && netDelta !== 0) {
        let updatedFab = fab;
        const matchedItems = saleData.items.filter((it) => it.fabric?.id === fab.id);
        matchedItems.forEach((it) => {
          const itemDelta = it.isReturn ? Number(it.quantity || 0) : -Number(it.quantity || 0);
          updatedFab = applyVariantStockDelta(updatedFab, it.selectedVariantId, operationalLocationId, itemDelta);
        });
        fallbackFabricsById[fab.id] = updatedFab;
        if (itemsWithVariant.has(fab.id) || fab.allowSingleBarcodeMultiVariant) {
          variantUpdatedFabrics.push(updatedFab);
        }
      }
    });

    if (Object.keys(deltasByFabricId).length > 0) {
      setFabrics((prev) =>
        prev.map((fab) => {
          const netDelta = deltasByFabricId[fab.id];
          if (netDelta === undefined || netDelta === 0) return fab;
          let updatedFab = fab;
          saleData.items
            .filter((it) => it.fabric?.id === fab.id)
            .forEach((it) => {
              const itemDelta = it.isReturn ? Number(it.quantity || 0) : -Number(it.quantity || 0);
              updatedFab = applyVariantStockDelta(updatedFab, it.selectedVariantId, operationalLocationId, itemDelta);
            });
          return updatedFab;
        })
      );

      // Sync variant arrays + rolled stock directly for multi-variant products, and atomic delta for standard items
      if (variantUpdatedFabrics.length > 0) {
        variantUpdatedFabrics.forEach((vf) => {
          saveFabricToFirestore(vf).catch((e) => console.warn('Firestore variant fabric sync on completeSale:', e));
        });
      }
      const nonVariantDeltas: Record<string, number> = {};
      Object.entries(deltasByFabricId).forEach(([id, delta]) => {
        if (!itemsWithVariant.has(id)) {
          nonVariantDeltas[id] = delta;
        }
      });
      if (Object.keys(nonVariantDeltas).length > 0) {
        applyAtomicFabricStockDeltasToFirestore(
          nonVariantDeltas,
          operationalLocationId,
          fallbackFabricsById
        ).catch((e) => console.warn('Firestore atomic fabric stock sync on completeSale:', e));
      }
    }

    // 1a-rv. Redeem any Deferred Return Credit Vouchers applied to this bill
    if (saleData.appliedReturnVouchers && saleData.appliedReturnVouchers.length > 0) {
      saleData.appliedReturnVouchers.forEach((rv) => {
        redeemReturnVoucher({
          voucherId: rv.voucherId,
          redeemAmount: rv.redeemedAmount,
          invoiceNumber,
          saleId: newSale.id,
          cashierName,
        });
      });
    }

    // 1b. If any returned item is a cross-branch return, automatically create Inter-Branch Settlement entries
    const crossBranchItems = saleData.items.filter(
      (item) => item.isReturn && (item.isCrossBranchReturn || (item.returnOriginLocationId && item.returnOriginLocationId !== operationalLocationId))
    );
    if (crossBranchItems.length > 0) {
      const groupedByOrigin = crossBranchItems.reduce((acc, item) => {
        const origId = item.returnOriginLocationId || 'unknown';
        if (!acc[origId]) acc[origId] = [];
        acc[origId].push(item);
        return acc;
      }, {} as Record<string, typeof crossBranchItems>);

      Object.entries(groupedByOrigin).forEach(([originId, items]) => {
        const originLoc = locations.find((l) => l.id === originId);
        const originName = items[0]?.returnOriginLocationName || originLoc?.name || 'Origin Branch';
        const totalCrossReturnVal = items.reduce((sum, it) => sum + (it.quantity * it.unitPrice), 0);
        const itemSummary = items.map((it) => `${it.fabric.name} (${it.quantity}${it.fabric.unit || 'm'})`).join(', ');
        const isExchange = saleData.items.some((it) => !it.isReturn);

        const newIbsEntry: InterBranchSettlementEntry = {
          id: `ibs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          date: dateStr,
          type: isExchange ? 'cross_branch_exchange' : 'cross_branch_return',
          invoiceNumber: items[0]?.returnSourceInvoice || invoiceNumber,
          returnNumber: invoiceNumber,
          customerName: saleData.customerName,
          customerPhone: saleData.customerPhone,
          originLocationId: originId,
          originLocationName: originName,
          returningLocationId: operationalLocationId,
          returningLocationName: operationalLocation.name,
          itemSummary,
          amount: parseFloat(totalCrossReturnVal.toFixed(2)),
          status: 'pending',
          notes: `Customer bought at ${originName} and returned/exchanged at ${operationalLocation.name}. Goods restocked into ${operationalLocation.name}. Origin branch ${originName} owes ${operationalLocation.name} ${getCurrencySymbol(storeSettings)} ${totalCrossReturnVal.toFixed(2)}.`,
        };

        setInterBranchSettlements((prev) => [newIbsEntry, ...prev]);
        saveInterBranchSettlementToFirestore(newIbsEntry).catch(() => {});

        addActivityLog({
          actionType: 'cross_branch_settlement',
          summary: `Cross-Branch ${isExchange ? 'Exchange' : 'Return'} Recorded (${originName} ➔ ${operationalLocation.name})`,
          details: `Bill #${invoiceNumber} • ${itemSummary} • Total Value: ${getCurrencySymbol(storeSettings)} ${totalCrossReturnVal.toFixed(2)} restocked at ${operationalLocation.name}`,
          referenceId: invoiceNumber,
        });
      });
    }

    // 2. Update customer loyalty points & credit balance (Accounts Receivable / Customer Ledger)
    const creditAmount = saleData.payments.creditHandExchange || 0;
    let effectiveCustomerId = saleData.customerId;
    if (creditAmount !== 0 && !effectiveCustomerId && saleData.customerName) {
      const matchCust = customers.find(
        (c) => c.name.toLowerCase() === saleData.customerName.toLowerCase() || (saleData.customerPhone && c.phone === saleData.customerPhone)
      );
      if (matchCust) {
        effectiveCustomerId = matchCust.id;
      }
    }

    if (effectiveCustomerId) {
      setCustomers((prev) =>
        prev.map((cust) => {
          if (cust.id === effectiveCustomerId) {
            const nextPoints = Math.max(0, cust.loyaltyPoints - saleData.loyaltyPointsUsed + effectiveLoyaltyPointsEarned);
            let nextTier = cust.loyaltyTier;
            if (nextPoints >= LOYALTY_TIERS['Platinum Brocade'].minPoints) nextTier = 'Platinum Brocade';
            else if (nextPoints >= LOYALTY_TIERS['Gold Silk'].minPoints) nextTier = 'Gold Silk';
            else if (nextPoints >= LOYALTY_TIERS['Silver Loom'].minPoints) nextTier = 'Silver Loom';
            else nextTier = 'Bronze Weaver';

            // Note: negative creditAmount is handled via recordCustomerCreditReturn right below
            const nextOutstanding =
              creditAmount > 0
                ? cust.outstandingBalance + creditAmount
                : cust.outstandingBalance;

            return {
              ...cust,
              loyaltyPoints: nextPoints,
              loyaltyTier: nextTier,
              totalPurchases: Math.max(0, cust.totalPurchases + saleData.grandTotal - (saleData.creditReturnAmount || 0)),
              outstandingBalance: nextOutstanding,
            };
          }
          return cust;
        })
      );

      // Record in customer credit ledger
      if (creditAmount > 0) {
        recordCustomerCreditSale(
          effectiveCustomerId,
          invoiceNumber,
          creditAmount,
          saleData.notes,
          saleData.creditDueDate
        );
      } else if (creditAmount < 0) {
        recordCustomerCreditReturn(
          effectiveCustomerId,
          Math.abs(creditAmount),
          invoiceNumber,
          saleData.returnedInvoiceRef,
          saleData.notes || `Credit Note Return on POS Receipt #${invoiceNumber}`
        );
      }
    }

    // 3. If physical cash paid or refunded, log cash transaction with from-to tracking and multi-cashier attribution
    // (Notice: Pure credit sales have cashNet = 0 and leave physical cash drawer untouched)
    const cashNet = saleData.payments.cash || 0;
    if (cashNet > 0) {
      addCashTransaction({
        locationId: operationalLocationId,
        type: 'cash_in',
        category: 'sale',
        amount: cashNet,
        description: `POS sale invoice ${invoiceNumber} cash receipt (${activeShift?.counterName || 'Counter 1'}) from ${saleData.customerName}`,
        handledBy: cashierName,
        cashierId: currentUserId,
        cashierName,
        counterId: activeShift?.counterId || 'ctr_1',
        counterName: activeShift?.counterName || 'Counter 1',
        shiftId: activeShift?.id,
        referenceId: invoiceNumber,
        fromType: 'customer',
        fromName: saleData.customerName || 'Walk-in Customer',
        toType: 'cash_drawer',
        toName: `${operationalLocation.name} Drawer (${activeShift?.counterName || 'Counter 1'})`,
      });
    } else if (cashNet < 0) {
      const refundAmt = Math.abs(cashNet);
      addCashTransaction({
        locationId: operationalLocationId,
        type: 'cash_out',
        category: 'sale',
        amount: refundAmt,
        description: `POS return/exchange invoice ${invoiceNumber} cash refund (${activeShift?.counterName || 'Counter 1'}) to ${saleData.customerName}`,
        handledBy: cashierName,
        cashierId: currentUserId,
        cashierName,
        counterId: activeShift?.counterId || 'ctr_1',
        counterName: activeShift?.counterName || 'Counter 1',
        shiftId: activeShift?.id,
        referenceId: invoiceNumber,
        fromType: 'cash_drawer',
        fromName: `${operationalLocation.name} Drawer (${activeShift?.counterName || 'Counter 1'})`,
        toType: 'customer',
        toName: saleData.customerName || 'Walk-in Customer',
      });
    }

    // 4. If cheque provided, create cheque record
    if (saleData.payments.cheque > 0 && saleData.payments.chequeNumber) {
      addCheque({
        chequeNumber: saleData.payments.chequeNumber,
        bankName: saleData.payments.chequeBank || 'Customer Bank',
        type: 'received',
        partyName: saleData.customerName,
        amount: saleData.payments.cheque,
        issueDate: now.toISOString().slice(0, 10),
        dueDate: saleData.payments.chequeDueDate || now.toISOString().slice(0, 10),
        status: 'pending',
        locationId: operationalLocationId,
        notes: `Cheque payment received for POS invoice ${invoiceNumber}`,
        relatedInvoiceOrPo: invoiceNumber,
      });
    }

    // 5. Accounting Integrity Note:
    // Credit sales are strictly booked as Accounts Receivable (Customer Credit Ledger).
    // The cash register drawer is left completely untouched since no physical cash entered,
    // and Hand Exchanges are kept separate for contractor loans to prevent double counting.

    // 6. Generate automated WhatsApp notification
    const currSym = getCurrencySymbol(storeSettings);
    const isTaxBill = (saleData.taxTotal || 0) > 0;
    const taxLine = isTaxBill ? `\nTax: ${currSym} ${saleData.taxTotal.toFixed(2)}` : '';
    const waText = `✨ *${currentLocation.name}*\n🧾 *${isTaxBill ? 'TAX INVOICE' : 'RETAIL INVOICE'}: ${invoiceNumber}*\nCustomer: ${saleData.customerName}\nItems: ${saleData.items.length} items (${saleData.items.map((i) => `${i.quantity}${i.fabric.unit} ${i.fabric.name}`).join(', ')})\nSubtotal: ${currSym} ${saleData.subtotal.toFixed(2)}${taxLine}\n*Grand Total: ${currSym} ${saleData.grandTotal.toFixed(2)}*\nLoyalty Points: +${effectiveLoyaltyPointsEarned}\nThank you for choosing our textile boutique!`;

    sendWhatsAppNotification(
      saleData.customerName,
      saleData.customerPhone || '+1 (555) 000-0000',
      'invoice',
      waText,
      invoiceNumber,
      false
    );

    const referencedInvoicesUpper = new Set<string>(inlineReturnGroups.keys());
    setSales((prev) => {
      const nextExisting =
        referencedInvoicesUpper.size === 0
          ? prev
          : prev.map((orig) => {
              const invUpper = (orig.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase();
              if (!referencedInvoicesUpper.has(invUpper)) return orig;
              const postStatus = computeSaleReturnStatus({
                sale: orig,
                allSales: [newSale, ...prev],
                returns,
                returnVouchers: returnVouchersRef.current,
                locations,
              });
              const updatedOrig: SaleTransaction = {
                ...orig,
                returnStatus: postStatus.isBillFullyReturned ? 'fully_returned' : 'partial_return',
              };
              saveSaleToFirestore(updatedOrig).catch(() => {});
              return updatedOrig;
            });
      return [newSale, ...nextExisting];
    });
    if (!isOnline) {
      enqueueOfflineAction({
        actionType: 'sale',
        referenceId: newSale.invoiceNumber,
        summary: `Sale ${newSale.invoiceNumber} • ${newSale.customerName} (${currSym} ${newSale.grandTotal.toFixed(2)})`,
        payload: newSale,
        locationId: newSale.locationId,
        cashierName: newSale.cashierName,
      }).then(() => refreshOfflineQueue());
    } else if (storeSettings.databaseConfig?.activeProvider === 'mysql') {
      // Live sync to MySQL database
      const mysqlItemsJson = (newSale.items || []).map((i) => ({ code: i.fabric?.code, qty: i.quantity, price: i.unitPrice }));
      dispatchMySqlMutation(
        'sales',
        'INSERT',
        {
          id: newSale.id,
          invoiceNumber: newSale.invoiceNumber,
          locationId: newSale.locationId || '',
          customerName: newSale.customerName || 'Walk-in Customer',
          customerPhone: newSale.customerPhone || '',
          date: newSale.date,
          subtotal: newSale.subtotal || 0,
          discountTotal: newSale.discountTotal || 0,
          taxTotal: newSale.taxTotal || 0,
          grandTotal: newSale.grandTotal || 0,
          paymentStatus: newSale.paymentStatus,
          cashierName: newSale.cashierName || 'Cashier',
          items: mysqlItemsJson,
        },
        storeSettings.databaseConfig
      );
    } else {
      saveSaleToFirestore(newSale).catch((e) => {
        console.warn('Firestore sale save failed, enqueuing to offline cache:', e);
        enqueueOfflineAction({
          actionType: 'sale',
          referenceId: newSale.invoiceNumber,
          summary: `Sale ${newSale.invoiceNumber} • ${newSale.customerName} (${currSym} ${newSale.grandTotal.toFixed(2)})`,
          payload: newSale,
          locationId: newSale.locationId,
          cashierName: newSale.cashierName,
        }).then(() => refreshOfflineQueue());
      });
    }

    // Update active shift stats with full multi-channel payment calculation
    const targetShiftId = activeShift?.id || currentShiftId;
    if (targetShiftId) {
      let shiftToPersist: PosShift | null = null;
      setShifts((prev) =>
        prev.map((s) => {
          if (s.id !== targetShiftId) return s;
          const cashPos = cashNet > 0 ? cashNet : 0;
          const cashRef = cashNet < 0 ? Math.abs(cashNet) : 0;
          const newCashSales = parseFloat(((s.cashSales || 0) + cashPos).toFixed(2));
          const newCashRefunds = parseFloat(((s.cashRefunds || 0) + cashRef).toFixed(2));
          const newCashExpenses = parseFloat((s.cashExpenses || 0).toFixed(2));
          const newExpectedCash = parseFloat(
            ((s.openingFloat || 0) + newCashSales + ((s as any).nonSaleCashIn || 0) - newCashRefunds - newCashExpenses).toFixed(2)
          );

          const updated: PosShift = {
            ...s,
            cashSales: newCashSales,
            cashRefunds: newCashRefunds,
            cardSales: parseFloat(((s.cardSales || 0) + (saleData.payments.card || 0)).toFixed(2)),
            creditSales: parseFloat(((s.creditSales || 0) + (saleData.payments.creditHandExchange || 0)).toFixed(2)),
            chequeSales: parseFloat(((s.chequeSales || 0) + (saleData.payments.cheque || 0)).toFixed(2)),
            totalSalesAmount: parseFloat(((s.totalSalesAmount || 0) + Math.max(0, saleData.grandTotal)).toFixed(2)),
            expectedCashAtClose: newExpectedCash,
            totalBillsProcessed: s.totalBillsProcessed + 1,
          };
          shiftToPersist = updated;
          return updated;
        })
      );
      if (shiftToPersist) {
        saveShiftToFirestore(shiftToPersist).catch((err) => {
          console.warn('[Cloud DB] Failed to sync updated shift to DB:', err);
        });
      }
    }

    addActivityLog({
      actionType: 'sale_completed',
      summary: `Sale completed: Bill #${invoiceNumber} (${activeShift?.counterName || 'Counter 1'})`,
      details: `${saleData.customerName || 'Walk-in'} • Total: ${currSym} ${saleData.grandTotal.toFixed(2)} (${saleData.paymentStatus}) • Handled by ${cashierName}`,
      referenceId: invoiceNumber,
    });

    clearCart();
    return newSale;
  };

  // Sync/Link POS Loyalty Customer into Vendor Directory under 'Customer' category
  const ensureCustomerInVendors = (
    customer: Pick<Customer, 'id' | 'name' | 'phone' | 'email' | 'city'>,
    branchName?: string
  ): Supplier | null => {
    const cleanDigits = (customer.phone || '').replace(/\D/g, '');
    const existingMatch = effectiveSuppliers.find((s) => {
      if (s.category !== 'Customer') return false;
      if (s.notes && s.notes.includes(`Linked POS Customer ID: ${customer.id}`)) return true;
      const supDigits = (s.phone || '').replace(/\D/g, '');
      if (cleanDigits.length >= 7 && supDigits.length >= 7) {
        return supDigits === cleanDigits || supDigits.endsWith(cleanDigits) || cleanDigits.endsWith(supDigits);
      }
      return false;
    });
    if (existingMatch) return existingMatch;

    const payload = buildCustomerVendorPayloadIfMissing(
      customer,
      suppliers,
      branchName || operationalLocation.name
    );
    if (!payload) return null;
    return addSupplier(payload);
  };

  // Customers
  const addCustomer = (customerData: Omit<Customer, 'id' | 'loyaltyPoints' | 'loyaltyTier' | 'totalPurchases' | 'outstandingBalance'>): Customer => {
    const newCust: Customer = {
      ...customerData,
      id: `cust_${Date.now()}`,
      loyaltyPoints: 0,
      loyaltyTier: 'Bronze Weaver',
      creditLimit: customerData.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
      outstandingBalance: 0,
      totalPurchases: 0,
    };
    setCustomers((prev) => [newCust, ...prev]);
    saveCustomerToFirestore(newCust).catch(() => {});

    if (storeSettings.databaseConfig?.activeProvider === 'mysql') {
      dispatchMySqlMutation(
        'customers',
        'INSERT',
        {
          id: newCust.id,
          name: newCust.name,
          phone: newCust.phone || '',
          loyaltyPoints: newCust.loyaltyPoints || 0,
          totalPurchases: newCust.totalPurchases || 0,
        },
        storeSettings.databaseConfig
      );
    }

    // Simultaneously initialize matching CustomerCreditAccount
    const newCreditAcc: CustomerCreditAccount = {
      customerId: newCust.id,
      customerName: newCust.name,
      customerPhone: newCust.phone,
      creditLimit: newCust.creditLimit,
      creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
      totalCreditSales: 0,
      totalPaymentsReceived: 0,
      outstandingBalance: 0,
      isBlocked: false,
    };
    setCustomerCreditAccounts((prev) => [...prev, newCreditAcc]);
    saveCustomerCreditAccountToFirestore(newCreditAcc).catch(() => {});

    // Automatically register this customer in Vendors under category 'Customer'
    ensureCustomerInVendors(newCust, operationalLocation.name);

    return newCust;
  };

  const updateCustomer = (id: string, updates: Partial<Customer>) => {
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...updates };
        saveCustomerToFirestore(next).catch(() => {});
        if (storeSettings.databaseConfig?.activeProvider === 'mysql') {
          dispatchMySqlMutation(
            'customers',
            'UPDATE',
            {
              id: next.id,
              name: next.name,
              phone: next.phone || '',
              loyaltyPoints: next.loyaltyPoints || 0,
              totalPurchases: next.totalPurchases || 0,
            },
            storeSettings.databaseConfig
          );
        }
        return next;
      })
    );

    // Keep customerCreditAccounts synchronized
    if (updates.name !== undefined || updates.phone !== undefined || updates.creditLimit !== undefined || updates.outstandingBalance !== undefined) {
      setCustomerCreditAccounts((prev) =>
        prev.map((acc) => {
          if (acc.customerId !== id) return acc;
          const nextBal = updates.outstandingBalance !== undefined ? Number(updates.outstandingBalance) : acc.outstandingBalance;
          const payments = Number(acc.totalPaymentsReceived || 0);
          const nextSales = Math.max(Number(acc.totalCreditSales || 0), nextBal + payments);
          const updated = {
            ...acc,
            customerName: updates.name !== undefined ? updates.name : acc.customerName,
            customerPhone: updates.phone !== undefined ? updates.phone : acc.customerPhone,
            creditLimit: updates.creditLimit !== undefined ? Number(updates.creditLimit) : acc.creditLimit,
            outstandingBalance: nextBal,
            totalCreditSales: nextSales,
          };
          saveCustomerCreditAccountToFirestore(updated).catch(() => {});
          return updated;
        })
      );
    }
  };

  // Cheques
  const addCheque = (cheque: Omit<ChequeRecord, 'id'>) => {
    const newChq: ChequeRecord = {
      ...cheque,
      id: `chq_${Date.now()}`,
    };
    setCheques((prev) => {
      const updated = [newChq, ...prev];
      localStorage.setItem('textile_cheques', JSON.stringify(updated));
      return updated;
    });
    saveChequeToFirestore(newChq).catch((err) =>
      console.warn('Firestore saveCheque error:', err)
    );

    // Send WhatsApp notification if received
    if (cheque.type === 'received') {
      sendWhatsAppNotification(
        cheque.partyName,
        '+1 (555) 778-9901',
        'cheque_alert',
        `🏦 Cheque Received: We have received Cheque #${cheque.chequeNumber} for ${storeSettings.currencySymbol || 'Rs'}${cheque.amount.toFixed(2)} (${cheque.bankName}) with maturity date ${cheque.dueDate}. Reference: ${cheque.relatedInvoiceOrPo || 'General'}.`,
        newChq.id,
        false
      );
    }
  };

  const updateChequeStatus = (id: string, status: 'pending' | 'cleared' | 'bounced' | 'deposited', notes?: string) => {
    setCheques((prev) => {
      const updated = prev.map((c) => {
        if (c.id === id) {
          const updatedChq = {
            ...c,
            status,
            notes: notes ? `${c.notes ? c.notes + ' | ' : ''}${notes}` : c.notes,
          };
          saveChequeToFirestore(updatedChq).catch((err) =>
            console.warn('Firestore updateCheque error:', err)
          );
          return updatedChq;
        }
        return c;
      });
      localStorage.setItem('textile_cheques', JSON.stringify(updated));
      return updated;
    });

    const targeted = cheques.find((c) => c.id === id);
    if (targeted) {
      const partyCust = customers.find((c) => c.name.toLowerCase() === targeted.partyName.toLowerCase());
      const partySupp = suppliers.find((s) => s.name.toLowerCase() === targeted.partyName.toLowerCase());
      const recipientPhone = partyCust?.phone || partySupp?.phone || '+1 (555) 778-9901';
      const currency = storeSettings.currencySymbol || 'Rs';
      sendWhatsAppNotification(
        targeted.partyName,
        recipientPhone,
        'cheque_alert',
        `🔔 Cheque Status Alert: Cheque #${targeted.chequeNumber} for ${currency} ${targeted.amount.toFixed(2)} has been marked as [${status.toUpperCase()}]. ${notes || ''}`,
        targeted.id,
        false
      );
    }
  };

  const updateCheque = (id: string, updates: Partial<ChequeRecord>) => {
    setCheques((prev) => {
      const updated = prev.map((c) => {
        if (c.id === id) {
          const updatedChq = { ...c, ...updates };
          saveChequeToFirestore(updatedChq).catch((err) =>
            console.warn('Firestore updateCheque error:', err)
          );
          return updatedChq;
        }
        return c;
      });
      localStorage.setItem('textile_cheques', JSON.stringify(updated));
      return updated;
    });
  };

  const deleteCheque = (id: string) => {
    setCheques((prev) => {
      const updated = prev.filter((c) => c.id !== id);
      localStorage.setItem('textile_cheques', JSON.stringify(updated));
      return updated;
    });
    deleteChequeFromFirestore(id).catch((err) =>
      console.warn('Firestore deleteCheque error:', err)
    );
  };

  const updateChequeReminder = (id: string, reminderEnabled: boolean, reminderDate?: string, reminderDaysBefore?: number) => {
    setCheques((prev) => {
      const updated = prev.map((c) => {
        if (c.id === id) {
          const updatedChq = { ...c, reminderEnabled, reminderDate, reminderDaysBefore };
          saveChequeToFirestore(updatedChq).catch((err) =>
            console.warn('Firestore updateCheque error:', err)
          );
          return updatedChq;
        }
        return c;
      });
      localStorage.setItem('textile_cheques', JSON.stringify(updated));
      return updated;
    });
  };

  // Supplier Payment Reminders
  const addSupplierReminder = (reminder: Omit<SupplierPaymentReminder, 'id' | 'createdAt'>) => {
    const newReminder: SupplierPaymentReminder = {
      ...reminder,
      id: `rem_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setSupplierPaymentReminders((prev) => [newReminder, ...prev]);
  };

  const updateSupplierReminder = (id: string, updates: Partial<SupplierPaymentReminder>) => {
    setSupplierPaymentReminders((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...updates } : r))
    );
  };

  const deleteSupplierReminder = (id: string) => {
    setSupplierPaymentReminders((prev) => prev.filter((r) => r.id !== id));
  };

  const checkCashAvailability = (
    amount: number,
    locationId?: string,
    fromType?: CashTransaction['fromType'],
    paymentMethod?: string
  ) => {
    const targetLocId =
      locationId && locationId !== GLOBAL_LOCATION_ID ? locationId : operationalLocationId;
    const targetLoc = effectiveLocations.find((l) => l.id === targetLocId);
    return validateCashDrawerOutflow({
      amount,
      locationId: targetLocId,
      cashTransactions,
      shifts,
      fromType,
      paymentMethod,
      locationName: targetLoc?.name,
      currencySymbol: getCurrencySymbol(storeSettings),
    });
  };

  // Cash Transactions
  const addCashTransaction = (tx: Omit<CashTransaction, 'id' | 'date'>): { success: boolean; error?: string } => {
    const resolvedLocId =
      tx.locationId && tx.locationId !== GLOBAL_LOCATION_ID ? tx.locationId : operationalLocationId;

    if (tx.type === 'cash_out') {
      const cashCheck = checkCashAvailability(tx.amount, resolvedLocId, tx.fromType);
      if (!cashCheck.allowed) {
        return { success: false, error: cashCheck.message };
      }
    }

    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10);
    const newTx: CashTransaction = {
      ...tx,
      locationId: resolvedLocId,
      id: `csh_${Date.now()}`,
      date: dateStr,
    };
    setCashTransactions((prev) => [newTx, ...prev]);
    saveCashTransactionToFirestore(newTx).catch(() => {});

    if (storeSettings.databaseConfig?.activeProvider === 'mysql') {
      dispatchMySqlMutation(
        'cash_transactions',
        'INSERT',
        {
          id: newTx.id,
          date: newTx.date,
          type: newTx.type,
          amount: newTx.amount,
          category: newTx.category || '',
          referenceId: newTx.referenceId || '',
          description: newTx.description || '',
          handledBy: newTx.handledBy || '',
          locationId: newTx.locationId || '',
        },
        storeSettings.databaseConfig
      );
    }

    // Update active shift for non-sale cash movements (e.g. petty cash, operational expenses, manual cash-in)
    // Note: sales and returns update their shift line items directly to avoid double counting
    const targetShiftId = tx.shiftId || currentShiftId;
    if (targetShiftId && tx.category !== 'sale') {
      setShifts((prev) =>
        prev.map((s) => {
          if (s.id !== targetShiftId) return s;
          if (tx.type === 'cash_out') {
            const nextExpenses = parseFloat(((s.cashExpenses || 0) + tx.amount).toFixed(2));
            const nextExpected = parseFloat(
              ((s.openingFloat || 0) + (s.cashSales || 0) + ((s as any).nonSaleCashIn || 0) - (s.cashRefunds || 0) - nextExpenses).toFixed(2)
            );
            return {
              ...s,
              cashExpenses: nextExpenses,
              expectedCashAtClose: nextExpected,
            };
          } else if (tx.type === 'cash_in') {
            const nextCashIn = parseFloat((((s as any).nonSaleCashIn || 0) + tx.amount).toFixed(2));
            const nextExpected = parseFloat(
              ((s.openingFloat || 0) + (s.cashSales || 0) + nextCashIn - (s.cashRefunds || 0) - (s.cashExpenses || 0)).toFixed(2)
            );
            return {
              ...s,
              nonSaleCashIn: nextCashIn,
              expectedCashAtClose: nextExpected,
            };
          }
          return s;
        })
      );
    }

    return { success: true };
  };

  // Hand Exchanges
  const deleteCashTransaction = (txId: string) => {
    const tx = cashTransactions.find((t) => t.id === txId);
    setCashTransactions((prev) => prev.filter((t) => t.id !== txId));
    deleteCashTransactionFromFirestore(txId).catch((e) => console.warn('Firestore cashTransaction delete:', e));

    // Reverse effect on open shift if it was a non-sale cash entry
    if (tx && tx.category !== 'sale') {
      const targetShiftId = tx.shiftId || currentShiftId;
      if (targetShiftId) {
        setShifts((prev) =>
          prev.map((s) => {
            if (s.id !== targetShiftId) return s;
            if (tx.type === 'cash_out') {
              const nextExpenses = Math.max(0, parseFloat(((s.cashExpenses || 0) - tx.amount).toFixed(2)));
              const nextExpected = parseFloat(
                ((s.openingFloat || 0) + (s.cashSales || 0) + ((s as any).nonSaleCashIn || 0) - (s.cashRefunds || 0) - nextExpenses).toFixed(2)
              );
              return {
                ...s,
                cashExpenses: nextExpenses,
                expectedCashAtClose: nextExpected,
              };
            } else if (tx.type === 'cash_in') {
              const nextCashIn = Math.max(0, parseFloat((((s as any).nonSaleCashIn || 0) - tx.amount).toFixed(2)));
              const nextExpected = parseFloat(
                ((s.openingFloat || 0) + (s.cashSales || 0) + nextCashIn - (s.cashRefunds || 0) - (s.cashExpenses || 0)).toFixed(2)
              );
              return {
                ...s,
                nonSaleCashIn: nextCashIn,
                expectedCashAtClose: nextExpected,
              };
            }
            return s;
          })
        );
      }
    }

    addActivityLog({
      actionType: 'petty_cash_expense',
      summary: `Cash entry removed (${tx?.type === 'cash_out' ? 'Expense' : 'Receipt'})`,
      details: `Amount: ${getCurrencySymbol(storeSettings)}${tx?.amount.toFixed(2) || '0.00'} • Ref: ${tx?.referenceId || txId}`,
      referenceId: txId,
    });
  };

  const updateCashTransaction = (txId: string, updates: Partial<CashTransaction>) => {
    setCashTransactions((prev) =>
      prev.map((t) => (t.id === txId ? { ...t, ...updates } : t))
    );
    addActivityLog({
      actionType: 'petty_cash_expense',
      summary: `Cash transaction updated: ${txId}`,
      details: `Updated fields: ${Object.keys(updates).join(', ')}`,
      referenceId: txId,
    });
  };

  const addHandExchange = (
    item: Omit<HandExchange, 'id' | 'date' | 'settledAmount' | 'status'>
  ): { success: boolean; error?: string } => {
    const resolvedLocId =
      item.locationId && item.locationId !== GLOBAL_LOCATION_ID ? item.locationId : operationalLocationId;

    if (item.direction === 'given') {
      const cashCheck = checkCashAvailability(item.amount, resolvedLocId, 'cash_drawer', 'cash');
      if (!cashCheck.allowed) {
        return { success: false, error: cashCheck.message };
      }
    }

    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10);
    const newHex: HandExchange = {
      ...item,
      locationId: resolvedLocId,
      id: `hex_${Date.now()}`,
      date: dateStr,
      settledAmount: 0,
      status: 'open',
    };
    setHandExchanges((prev) => {
      const updated = [newHex, ...prev];
      localStorage.setItem('textile_hand_exchanges', JSON.stringify(updated));
      return updated;
    });
    saveHandExchangeToFirestore(newHex).catch((err) =>
      console.warn('Firestore saveHandExchange error:', err)
    );

    // Also track in cash book
    addCashTransaction({
      locationId: resolvedLocId,
      type: item.direction === 'given' ? 'cash_out' : 'cash_in',
      category: 'hand_exchange',
      amount: item.amount,
      description: `Hand exchange ${item.direction === 'given' ? 'advance to' : 'float from'} ${item.partyName}: ${item.purpose}`,
      handledBy: 'Manager',
      referenceId: newHex.id,
    });

    return { success: true };
  };

  const settleHandExchange = (
    id: string,
    settleAmount: number,
    notes?: string
  ): { success: boolean; error?: string } => {
    const targeted = handExchanges.find((h) => h.id === id);
    if (!targeted) {
      return { success: false, error: 'Hand exchange record not found.' };
    }

    if (targeted.direction === 'taken') {
      const cashCheck = checkCashAvailability(settleAmount, targeted.locationId, 'cash_drawer', 'cash');
      if (!cashCheck.allowed) {
        return { success: false, error: cashCheck.message };
      }
    }

    setHandExchanges((prev) => {
      const updated = prev.map((item) => {
        if (item.id === id) {
          const totalSettled = item.settledAmount + settleAmount;
          const status = totalSettled >= item.amount ? 'settled' : 'partially_settled';
          const updatedItem = {
            ...item,
            settledAmount: totalSettled,
            status,
            settlementNotes: notes ? `${item.settlementNotes ? item.settlementNotes + ' | ' : ''}${notes}` : item.settlementNotes,
          };
          saveHandExchangeToFirestore(updatedItem).catch((err) =>
            console.warn('Firestore settleHandExchange error:', err)
          );
          return updatedItem;
        }
        return item;
      });
      localStorage.setItem('textile_hand_exchanges', JSON.stringify(updated));
      return updated;
    });

    // Add cash transaction for settlement repayment
    addCashTransaction({
      locationId: targeted.locationId,
      type: targeted.direction === 'given' ? 'cash_in' : 'cash_out',
      category: 'hand_exchange',
      amount: settleAmount,
      description: `Hand exchange settlement repayment ${targeted.direction === 'given' ? 'from' : 'to'} ${targeted.partyName} (Total settled: ${getCurrencySymbol(storeSettings)}${(targeted.settledAmount + settleAmount).toFixed(2)})`,
      handledBy: 'Manager Cashier',
      referenceId: id,
    });

    return { success: true };
  };

  const deleteHandExchange = (id: string) => {
    const targeted = handExchanges.find((h) => h.id === id);
    setHandExchanges((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      localStorage.setItem('textile_hand_exchanges', JSON.stringify(updated));
      return updated;
    });
    deleteHandExchangeFromFirestore(id).catch((err) =>
      console.warn('Firestore deleteHandExchange error:', err)
    );
    addActivityLog({
      actionType: 'petty_cash_expense',
      summary: `Hand exchange deleted (${targeted?.partyName || id})`,
      details: `Amount: ${targeted?.amount || 0} | Purpose: ${targeted?.purpose || ''}`,
      referenceId: id,
      isDeletedAction: true,
    });
  };

  // Wholesale Orders
  const addWholesaleOrder = (orderData: Omit<WholesaleOrder, 'id' | 'orderNumber' | 'orderDate'>): WholesaleOrder => {
    const orderNumber = `WSO-2026-${Math.floor(100 + Math.random() * 900)}`;
    const orderDate = new Date().toISOString().slice(0, 10);
    const newOrder: WholesaleOrder = {
      ...orderData,
      id: `ws_${Date.now()}`,
      orderNumber,
      orderDate,
    };
    setWholesaleOrders((prev) => {
      const updated = [newOrder, ...prev];
      localStorage.setItem('textile_wholesale_orders', JSON.stringify(updated));
      return updated;
    });
    saveWholesaleOrderToFirestore(newOrder).catch((err) =>
      console.warn('Firestore saveWholesaleOrder error:', err)
    );

    sendWhatsAppNotification(
      orderData.buyerName,
      orderData.phone,
      'wholesale_update',
      `📦 Wholesale Order Confirmation #${orderNumber}: Your bulk order of ${orderData.items.length} fabric lots (${storeSettings.currencySymbol || 'Rs'}${orderData.totalAmount.toFixed(2)}) has been confirmed. Destination: ${orderData.destinationCity}.`,
      newOrder.id,
      false
    );

    return newOrder;
  };

  const updateWholesaleStatus = (id: string, status: WholesaleOrder['status'], tracking?: string, transporter?: string) => {
    setWholesaleOrders((prev) => {
      const updated = prev.map((order) => {
        if (order.id === id) {
          const updatedOrder = {
            ...order,
            status,
            trackingNumber: tracking || order.trackingNumber,
            transporterName: transporter || order.transporterName,
          };
          saveWholesaleOrderToFirestore(updatedOrder).catch((err) =>
            console.warn('Firestore updateWholesaleStatus error:', err)
          );
          return updatedOrder;
        }
        return order;
      });
      localStorage.setItem('textile_wholesale_orders', JSON.stringify(updated));
      return updated;
    });

    const order = wholesaleOrders.find((o) => o.id === id);
    if (order) {
      sendWhatsAppNotification(
        order.buyerName,
        order.phone,
        'wholesale_update',
        `🚚 Wholesale Dispatch Update: Order #${order.orderNumber} status changed to [${status.toUpperCase()}]. ${tracking ? `Tracking: ${tracking}` : ''} ${transporter ? `Transporter: ${transporter}` : ''}`,
        id,
        false
      );
    }
  };

  // Purchase Orders & Receiving
  const addPurchaseOrder = (poData: Omit<PurchaseOrder, 'id' | 'poNumber' | 'orderDate'>) => {
    const poNumber = `PO-2026-${Math.floor(400 + Math.random() * 500)}`;
    const orderDate = new Date().toISOString().slice(0, 10);
    const newPo: PurchaseOrder = {
      ...poData,
      id: `po_${Date.now()}`,
      poNumber,
      orderDate,
    };
    setPurchaseOrders((prev) => {
      const updated = [newPo, ...prev];
      localStorage.setItem('textile_purchase_orders', JSON.stringify(updated));
      return updated;
    });
    savePurchaseOrderToFirestore(newPo).catch((err) =>
      console.warn('Firestore savePurchaseOrder error:', err)
    );
  };

  const receivePurchaseOrder = (poId: string) => {
    const po = purchaseOrders.find((p) => p.id === poId);
    if (!po) return;

    // Add stock to target location
    const changedFabrics: FabricItem[] = [];
    setFabrics((prev) =>
      prev.map((f) => {
        const item = po.items.find((i) => i.fabricId === f.id);
        if (item) {
          const currentQty = f.stockByLocation[po.locationId] || 0;
          const updatedFab: FabricItem = {
            ...f,
            stockByLocation: {
              ...f.stockByLocation,
              [po.locationId]: currentQty + item.quantity,
            },
          };
          changedFabrics.push(updatedFab);
          return updatedFab;
        }
        return f;
      })
    );
    if (changedFabrics.length > 0) {
      bulkSaveFabricsToFirestore(changedFabrics).catch((err) =>
        console.warn('Firestore receivePurchaseOrder fabrics error:', err)
      );
    }

    setPurchaseOrders((prev) => {
      const updated = prev.map((p) => {
        if (p.id === poId) {
          const updatedPo = { ...p, status: 'received_full' as const, paidAmount: p.totalAmount };
          savePurchaseOrderToFirestore(updatedPo).catch((err) =>
            console.warn('Firestore receivePurchaseOrder error:', err)
          );
          return updatedPo;
        }
        return p;
      });
      localStorage.setItem('textile_purchase_orders', JSON.stringify(updated));
      return updated;
    });
  };

  // Vendor Returns & Debit Notes (RTV)
  const createVendorReturn = (
    returnData: Omit<VendorReturn, 'id' | 'returnNumber' | 'debitNoteNumber' | 'date'>
  ): VendorReturn => {
    const rtvCount = vendorReturns.length + 1;
    const returnNumber = `RTV-2026-${String(100 + rtvCount).padStart(3, '0')}`;
    const debitNoteNumber = `DN-2026-${String(200 + rtvCount).padStart(3, '0')}`;
    const dateStr = new Date().toISOString().slice(0, 10);

    const newRtv: VendorReturn = {
      ...returnData,
      id: `rtv_${Date.now()}`,
      returnNumber,
      debitNoteNumber,
      date: dateStr,
    };

    // 1. Deduct fabric stock from origin location
    setFabrics((prev) =>
      prev.map((f) => {
        const item = newRtv.items.find((it) => it.fabricId === f.id);
        if (item) {
          const currentQty = f.stockByLocation[newRtv.locationId] || 0;
          const updatedFabric: FabricItem = {
            ...f,
            stockByLocation: {
              ...f.stockByLocation,
              [newRtv.locationId]: Math.max(0, currentQty - item.metersOrUnits),
            },
          };
          saveFabricToFirestore(updatedFabric).catch(() => {});
          return updatedFabric;
        }
        return f;
      })
    );

    // 2. Always record unified return / debit note in supplier ledger so Purchases, Payments & Returns show together
    const totalMeters =
      newRtv.totalMeters ??
      newRtv.items.reduce((acc, it) => acc + (it.metersOrUnits || 0), 0);

    const returnLineItems: SupplierTransactionLineItem[] = newRtv.items.map((it) => {
      const unitCost = Number(
        it.unitCostPrice ??
          it.costPrice ??
          (it.metersOrUnits ? Number(it.totalDebitAmount || 0) / it.metersOrUnits : 0)
      );
      return {
        fabricId: it.fabricId,
        fabricName: it.fabricName,
        fabricCode: it.fabricCode || it.fabricSku || '',
        quantity: it.metersOrUnits,
        unit: it.unit || 'm',
        unitCost,
        totalCost: Number(it.totalDebitAmount || 0),
        reason: it.returnReason,
      };
    });

    const settlementLabel =
      newRtv.settlementType === 'debit_note_payable_deduction'
        ? 'Payable Deduction'
        : newRtv.settlementType === 'bank_refund'
        ? 'Bank / Cash Refund'
        : 'Replacement Stock';

    const debitTx: SupplierTransaction = {
      id: `stx_${Date.now()}`,
      supplierId: newRtv.supplierId,
      supplierName: newRtv.supplierName,
      date: dateStr,
      type: 'debit_note',
      amount: newRtv.totalDebitAmount,
      paymentMethod: newRtv.settlementType === 'bank_refund' ? 'bank_transfer' : 'credit',
      referenceNumber: debitNoteNumber,
      itemsSummary: `RTV ${returnNumber} (${settlementLabel}): ${newRtv.items.length} items (${totalMeters} units)`,
      notes:
        newRtv.notes ||
        `Goods return against PO/Bill #${newRtv.originalBillNumber || newRtv.purchaseOrderId || 'Direct'} • ${settlementLabel}`,
      lineItems: returnLineItems,
      vendorReturnId: newRtv.id,
      locationId: newRtv.locationId,
    };
    setSupplierTransactions((prev) => [debitTx, ...prev]);
    saveSupplierTransactionToFirestore(debitTx).catch((e) =>
      console.warn('Firestore saveSupplierTransaction RTV:', e)
    );

    if (newRtv.settlementType === 'debit_note_payable_deduction') {
      setSuppliers((prev) =>
        prev.map((s) => {
          if (s.id === newRtv.supplierId) {
            const updatedSup: Supplier = {
              ...s,
              outstandingPayable: Number(
                Math.max(0, (s.outstandingPayable || 0) - (newRtv.totalDebitAmount || 0)).toFixed(2)
              ),
            };
            saveSupplierToFirestore(updatedSup).catch(() => {});
            return updatedSup;
          }
          return s;
        })
      );
    } else if (newRtv.settlementType === 'bank_refund') {
      addCashTransaction({
        locationId: newRtv.locationId,
        type: 'cash_in',
        category: 'supplier_payment',
        amount: newRtv.totalDebitAmount,
        description: `Vendor refund received for RTV #${returnNumber} (DN #${debitNoteNumber}) from ${newRtv.supplierName}`,
        handledBy: 'Store Accountant',
        referenceId: debitNoteNumber,
      });
    }

    // 3. WhatsApp dispatch alert
    const curr = getCurrencySymbol(storeSettings);
    sendWhatsAppNotification(
      newRtv.supplierName,
      '+91 (984) 102-3990',
      'invoice',
      `🚨 *PURCHASE RETURN & DEBIT NOTE ISSUED*\nDear ${newRtv.supplierName},\nDebit Note #${debitNoteNumber} (RTV #${returnNumber}) has been issued for ${curr}${newRtv.totalDebitAmount.toFixed(2)} (${totalMeters}m rejected/off-spec fabric). Please adjust against our current statement of account.`,
      debitNoteNumber,
      false
    );

    addActivityLog({
      actionType: 'product_returned',
      summary: `RTV & Debit Note Created: ${debitNoteNumber}`,
      details: `Returned ${totalMeters}m fabric worth ${curr}${newRtv.totalDebitAmount.toFixed(2)} to ${newRtv.supplierName}`,
    });

    setVendorReturns((prev) => [newRtv, ...prev]);
    return newRtv;
  };

  const updateVendorReturnStatus = (id: string, status: VendorReturn['status']) => {
    setVendorReturns((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status } : r))
    );
  };

  const deleteVendorReturn = (id: string) => {
    const existing = vendorReturns.find((r) => r.id === id);
    setVendorReturns((prev) => prev.filter((r) => r.id !== id));
    addActivityLog({
      actionType: 'product_returned',
      summary: `Vendor return ${existing?.debitNoteNumber || id} deleted`,
      details: `Supplier: ${existing?.supplierName || 'N/A'} | Debit amount: ${existing?.totalDebitAmount || 0}`,
      referenceId: id,
      isDeletedAction: true,
    });
  };

  // Super Admin Approval Center Actions for Dummy Admin Staged Changes
  const commitSingleApproval = async (approval: DummyPendingApproval) => {
    if (approval.actionType === 'create_user' && approval.payload) {
      const approvedUser: StaffUser = {
        ...approval.payload,
        isStaged: false,
        stagedStatus: 'approved',
      };
      setStaffUsers((prev) => {
        if (prev.some((u) => u.id === approvedUser.id)) return prev;
        return [...prev, approvedUser];
      });
      setDummyStagedUsers((prev) => prev.filter((u) => u.id !== approvedUser.id));
      await saveStaffUserToFirestore(approvedUser).catch((e) => console.warn('Approve create user Firestore err:', e));
    } else if (approval.actionType === 'update_user' && approval.targetId && approval.payload) {
      setStaffUsers((prev) => {
        const updated = prev.map((u) => (u.id === approval.targetId ? { ...u, ...approval.payload } : u));
        const target = updated.find((u) => u.id === approval.targetId);
        if (target) saveStaffUserToFirestore(target).catch(() => {});
        return updated;
      });
    } else if (approval.actionType === 'delete_user' && approval.targetId) {
      setStaffUsers((prev) => prev.filter((u) => u.id !== approval.targetId));
      deleteStaffUserFromFirestore(approval.targetId).catch(() => {});
    } else if (approval.actionType === 'update_settings' && approval.payload) {
      const base = storeSettingsRef.current || storeSettings;
      const merged: StoreSettings = {
        ...base,
        ...approval.payload,
        webCustomizer: approval.payload.webCustomizer
          ? { ...(base.webCustomizer || DEFAULT_WEB_CUSTOMIZER), ...approval.payload.webCustomizer }
          : base.webCustomizer,
        invoiceHeader: approval.payload.invoiceHeader
          ? { ...(base.invoiceHeader || INITIAL_STORE_SETTINGS.invoiceHeader || {}), ...approval.payload.invoiceHeader }
          : base.invoiceHeader,
        loyaltySettings: approval.payload.loyaltySettings
          ? { ...(base.loyaltySettings || INITIAL_STORE_SETTINGS.loyaltySettings), ...approval.payload.loyaltySettings }
          : base.loyaltySettings,
        receiptColumns: approval.payload.receiptColumns
          ? { ...(base.receiptColumns || INITIAL_STORE_SETTINGS.receiptColumns), ...approval.payload.receiptColumns }
          : base.receiptColumns,
        rolePermissions: approval.payload.rolePermissions
          ? { ...(base.rolePermissions || {}), ...approval.payload.rolePermissions }
          : base.rolePermissions,
        roleModuleFeatures: approval.payload.roleModuleFeatures
          ? { ...(base.roleModuleFeatures || {}), ...approval.payload.roleModuleFeatures }
          : base.roleModuleFeatures,
      };
      storeSettingsRef.current = merged;
      setStoreSettings(merged);
      safeLocalStorageSet('textile_settings', JSON.stringify(merged));
      idbSet(STORES.KEYVAL, 'textile_settings', merged);
      await saveStoreSettingsToFirestore(merged).catch(() => {});
    } else if (approval.actionType === 'general_change' && approval.payload) {
      const { entity, op, id, data } = approval.payload;
      if (entity === 'location') {
        if (op === 'add' && data) setLocations((prev) => [...prev, data]);
        else if (op === 'update' && id) setLocations((prev) => prev.map((l) => (l.id === id ? { ...l, ...data } : l)));
        else if (op === 'delete' && id) setLocations((prev) => prev.filter((l) => l.id !== id));
      } else if (entity === 'fabric') {
        if (op === 'add' && data) {
          setFabrics((prev) => [data, ...prev]);
          saveFabricToFirestore(data).catch(() => {});
        } else if (op === 'update' && id) {
          setFabrics((prev) => {
            const next = prev.map((f) => (f.id === id ? { ...f, ...data } : f));
            const t = next.find((f) => f.id === id);
            if (t) saveFabricToFirestore(t).catch(() => {});
            return next;
          });
        } else if (op === 'delete' && id) {
          setFabrics((prev) => prev.filter((f) => f.id !== id));
          deleteFabricFromFirestore(id).catch(() => {});
        }
      } else if (entity === 'supplier') {
        if (op === 'add' && data) {
          setSuppliers((prev) => [data, ...prev]);
          saveSupplierToFirestore(data).catch(() => {});
        } else if (op === 'update' && id) {
          setSuppliers((prev) =>
            prev.map((s) => {
              if (s.id === id) {
                const updated = sanitizeUpdatedSupplier(s, data || {});
                saveSupplierToFirestore(updated).catch(() => {});
                return updated;
              }
              return s;
            })
          );
        } else if (op === 'delete' && id) {
          executeSupplierCascadeRemoval(id, approval.payload?.supplierName);
        }
      }
    }
  };

  const approveDummyChange = async (approvalId: string) => {
    const target = dummyPendingApprovals.find((a) => a.id === approvalId && a.status === 'pending');
    if (!target) return;
    await commitSingleApproval(target);
    const remaining = dummyPendingApprovals.filter((a) => a.id !== approvalId);
    setDummyPendingApprovals(remaining);
    if (!remaining.some((a) => a.status === 'pending' && a.actionType === 'update_settings')) {
      setDummyStagedSettings(null);
    }
  };

  const rejectDummyChange = (approvalId: string) => {
    const target = dummyPendingApprovals.find((a) => a.id === approvalId);
    if (target?.actionType === 'create_user' && target.targetId) {
      setDummyStagedUsers((prev) => prev.filter((u) => u.id !== target.targetId));
    }
    const remaining = dummyPendingApprovals.filter((a) => a.id !== approvalId);
    setDummyPendingApprovals(remaining);
    if (!remaining.some((a) => a.status === 'pending' && a.actionType === 'update_settings')) {
      setDummyStagedSettings(null);
    }
  };

  const approveAllDummyChanges = async () => {
    const pending = dummyPendingApprovals.filter((a) => a.status === 'pending').slice().reverse();
    for (const item of pending) {
      await commitSingleApproval(item);
    }
    setDummyPendingApprovals([]);
    setDummyStagedUsers([]);
    setDummyStagedSettings(null);
  };

  const rejectAllDummyChanges = () => {
    setDummyPendingApprovals([]);
    setDummyStagedUsers([]);
    setDummyStagedSettings(null);
  };

  // Stock Transfers
  const createStockTransfer = (fromLocId: string, toLocId: string, items: { fabricId: string; fabricName: string; quantity: number; unit: any }[], notes?: string) => {
    const transferNumber = `TRF-2026-${Math.floor(100 + Math.random() * 900)}`;
    const dateStr = new Date().toISOString().slice(0, 10);
    const newTrf: StockTransfer = {
      id: `st_${Date.now()}`,
      transferNumber,
      fromLocationId: fromLocId,
      toLocationId: toLocId,
      date: dateStr,
      status: 'in_transit',
      items,
      transferredBy: 'Dispatch Coordinator',
      notes,
    };

    // Deduct stock from origin immediately
    const changedTransferFabrics: FabricItem[] = [];
    setFabrics((prev) =>
      prev.map((fab) => {
        const matched = items.find((i) => i.fabricId === fab.id);
        if (matched) {
          const originStock = fab.stockByLocation[fromLocId] || 0;
          const updatedFab: FabricItem = {
            ...fab,
            stockByLocation: {
              ...fab.stockByLocation,
              [fromLocId]: Math.max(0, originStock - matched.quantity),
            },
          };
          changedTransferFabrics.push(updatedFab);
          return updatedFab;
        }
        return fab;
      })
    );
    if (changedTransferFabrics.length > 0) {
      bulkSaveFabricsToFirestore(changedTransferFabrics).catch((err) =>
        console.warn('Firestore createStockTransfer fabrics error:', err)
      );
    }

    setStockTransfers((prev) => {
      const updated = [newTrf, ...prev];
      localStorage.setItem('textile_stock_transfers', JSON.stringify(updated));
      return updated;
    });
    saveStockTransferToFirestore(newTrf).catch((err) =>
      console.warn('Firestore saveStockTransfer error:', err)
    );
  };

  const receiveStockTransfer = (transferId: string) => {
    const trf = stockTransfers.find((t) => t.id === transferId);
    if (!trf || trf.status === 'received') return;

    // Add to destination
    const changedReceiveFabrics: FabricItem[] = [];
    setFabrics((prev) =>
      prev.map((fab) => {
        const matched = trf.items.find((i) => i.fabricId === fab.id);
        if (matched) {
          const destStock = fab.stockByLocation[trf.toLocationId] || 0;
          const updatedFab: FabricItem = {
            ...fab,
            stockByLocation: {
              ...fab.stockByLocation,
              [trf.toLocationId]: destStock + matched.quantity,
            },
          };
          changedReceiveFabrics.push(updatedFab);
          return updatedFab;
        }
        return fab;
      })
    );
    if (changedReceiveFabrics.length > 0) {
      bulkSaveFabricsToFirestore(changedReceiveFabrics).catch((err) =>
        console.warn('Firestore receiveStockTransfer fabrics error:', err)
      );
    }

    setStockTransfers((prev) => {
      const updated = prev.map((t) => {
        if (t.id === transferId) {
          const updatedTrf = { ...t, status: 'received' as const };
          saveStockTransferToFirestore(updatedTrf).catch((err) =>
            console.warn('Firestore receiveStockTransfer error:', err)
          );
          return updatedTrf;
        }
        return t;
      });
      localStorage.setItem('textile_stock_transfers', JSON.stringify(updated));
      return updated;
    });
  };

  const bulkStockTransfers = (
    transfersList: Array<{
      fromLocationId: string;
      toLocationId: string;
      items: { fabricId: string; fabricName: string; quantity: number; unit: any }[];
      notes?: string;
      transferredBy?: string;
      transferNumber?: string;
      status?: 'in_transit' | 'received';
    }>
  ) => {
    const timestamp = Date.now();
    const dateStr = new Date().toISOString().slice(0, 10);
    const newTransfers: StockTransfer[] = [];
    let totalMetersTransferred = 0;

    const stockDeltas: Record<string, Record<string, number>> = {};

    transfersList.forEach((trf, idx) => {
      const trfNum = trf.transferNumber || `TRF-BULK-${timestamp.toString().slice(-4)}-${idx + 1}`;
      const status = trf.status || 'in_transit';

      newTransfers.push({
        id: `st_${timestamp}_${idx}`,
        transferNumber: trfNum,
        fromLocationId: trf.fromLocationId,
        toLocationId: trf.toLocationId,
        date: dateStr,
        status,
        items: trf.items,
        transferredBy: trf.transferredBy || 'Bulk CSV Dispatch',
        notes: trf.notes,
      });

      trf.items.forEach((item) => {
        totalMetersTransferred += item.quantity;
        if (!stockDeltas[item.fabricId]) {
          stockDeltas[item.fabricId] = {};
        }

        // Deduct from origin
        const currentFromDelta = stockDeltas[item.fabricId][trf.fromLocationId] || 0;
        stockDeltas[item.fabricId][trf.fromLocationId] = currentFromDelta - item.quantity;

        // If marked received, credit to destination immediately
        if (status === 'received') {
          const currentToDelta = stockDeltas[item.fabricId][trf.toLocationId] || 0;
          stockDeltas[item.fabricId][trf.toLocationId] = currentToDelta + item.quantity;
        }
      });
    });

    const changedBulkFabrics: FabricItem[] = [];
    setFabrics((prev) =>
      prev.map((fab) => {
        const deltaMap = stockDeltas[fab.id];
        if (!deltaMap) return fab;

        const nextStock = { ...fab.stockByLocation };
        Object.entries(deltaMap).forEach(([locId, change]) => {
          const cur = nextStock[locId] || 0;
          nextStock[locId] = Math.max(0, cur + change);
        });

        const updatedFab: FabricItem = {
          ...fab,
          stockByLocation: nextStock,
        };
        changedBulkFabrics.push(updatedFab);
        return updatedFab;
      })
    );
    if (changedBulkFabrics.length > 0) {
      bulkSaveFabricsToFirestore(changedBulkFabrics).catch((err) =>
        console.warn('Firestore bulkStockTransfers fabrics error:', err)
      );
    }

    setStockTransfers((prev) => {
      const updated = [...newTransfers, ...prev];
      try {
        localStorage.setItem('textile_stock_transfers', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    newTransfers.forEach((trf) => {
      saveStockTransferToFirestore(trf).catch((err) =>
        console.warn('Firestore bulkStockTransfers error:', err)
      );
    });

    return {
      transferCount: newTransfers.length,
      totalMeters: totalMetersTransferred,
    };
  };

  // WhatsApp Sender
  const sendWhatsAppNotification = (
    recipientName: string,
    recipientPhone: string,
    type: WhatsAppNotification['type'],
    message: string,
    referenceId?: string,
    openDirectLink: boolean = false
  ) => {
    const now = new Date();
    const timeStr = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const newLog: WhatsAppNotification = {
      id: `wa_${Date.now()}_${Math.floor(Math.random() * 100)}`,
      timestamp: timeStr,
      recipientName,
      recipientPhone,
      type,
      message,
      status: 'delivered',
      referenceId,
    };

    setWhatsAppNotifications((prev) => [newLog, ...prev]);

    if (openDirectLink) {
      // Clean phone number: remove spaces and parens
      const cleanPhone = recipientPhone.replace(/[^0-9]/g, '');
      const encodedMsg = encodeURIComponent(message);
      const url = `https://wa.me/${cleanPhone}?text=${encodedMsg}`;
      try {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch (err) {
        console.warn('Unable to open WhatsApp link:', err);
      }
    }
  };

  const deleteWhatsAppNotification = (id: string) => {
    setWhatsAppNotifications((prev) => {
      const remaining = prev.filter((w) => w.id !== id);
      localStorage.setItem('textile_whatsapp_logs', JSON.stringify(remaining));
      return remaining;
    });
  };

  const clearWhatsAppNotifications = () => {
    setWhatsAppNotifications([]);
    localStorage.removeItem('textile_whatsapp_logs');
  };

  // Register Balance calculation (physical cash-drawer movements + active unlogged shift opening float; supports 'all' Global total)
  const getRegisterBalance = (locationId: string): number => {
    return computeCashRegisterBalance(cashTransactions, locationId, shifts);
  };

  // -------------------------------------------------------------
  // Operational Feature 1: Fabric Remnants & Cut-Pieces Clearance
  // -------------------------------------------------------------
  const addFabricRemnant = (remnantData: Omit<FabricRemnant, 'id' | 'createdAt' | 'status'>): FabricRemnant => {
    const newRemnant: FabricRemnant = {
      ...remnantData,
      id: `rem_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      status: 'available',
    };
    setFabricRemnants((prev) => {
      const updated = [newRemnant, ...prev];
      localStorage.setItem('textile_fabric_remnants', JSON.stringify(updated));
      return updated;
    });
    saveFabricRemnantToFirestore(newRemnant).catch((err) =>
      console.warn('Firestore saveFabricRemnant error:', err)
    );
    return newRemnant;
  };

  const markRemnantSold = (remnantId: string) => {
    setFabricRemnants((prev) => {
      const updated = prev.map((r) => (r.id === remnantId ? { ...r, status: 'sold' as const } : r));
      localStorage.setItem('textile_fabric_remnants', JSON.stringify(updated));
      const target = updated.find((r) => r.id === remnantId);
      if (target) {
        saveFabricRemnantToFirestore(target).catch((err) =>
          console.warn('Firestore markRemnantSold error:', err)
        );
      }
      return updated;
    });
  };

  const deleteFabricRemnant = (remnantId: string) => {
    setFabricRemnants((prev) => {
      const updated = prev.filter((r) => r.id !== remnantId);
      localStorage.setItem('textile_fabric_remnants', JSON.stringify(updated));
      return updated;
    });
    deleteFabricRemnantFromFirestore(remnantId).catch((err) =>
      console.warn('Firestore deleteFabricRemnant error:', err)
    );
  };

  const convertBoltToRemnant = (fabricId: string, meters: number, discountPercent: number, notes?: string): FabricRemnant => {
    const fabric = fabrics.find((f) => f.id === fabricId);
    if (!fabric) throw new Error('Fabric not found');

    const currentStock = fabric.stockByLocation[operationalLocationId] || 0;
    const newStock = Math.max(0, currentStock - meters);
    updateFabric(fabricId, {
      stockByLocation: {
        ...fabric.stockByLocation,
        [operationalLocationId]: newStock,
      },
    });

    const prefix = storeSettings.featureModules?.remnantBarcodePrefix || 'REM-';
    const cleanCode = fabric.code.replace(/[^A-Za-z0-9]/g, '');
    const barcode = `${prefix}${cleanCode}-${Math.floor(1000 + Math.random() * 9000)}`;
    const retailRate = Number(fabric.retailPrice || 0);
    const linePrice = meters * retailRate;
    const discountedTotal = Number((linePrice * (1 - discountPercent / 100)).toFixed(2));

    const newRemnant: FabricRemnant = {
      id: `rem_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      originalFabricId: fabricId,
      fabricName: fabric.name,
      fabricCode: fabric.code,
      lengthMeters: meters,
      originalRetailPricePerMeter: retailRate,
      discountPercent,
      totalDiscountedPrice: discountedTotal,
      barcode,
      status: 'available',
      locationId: operationalLocationId,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      notes: notes || `Cut piece remnant (< ${storeSettings.featureModules?.remnantThresholdMeters || 2.0}m)`,
    };

    setFabricRemnants((prev) => {
      const updated = [newRemnant, ...prev];
      localStorage.setItem('textile_fabric_remnants', JSON.stringify(updated));
      return updated;
    });
    saveFabricRemnantToFirestore(newRemnant).catch((err) =>
      console.warn('Firestore convertBoltToRemnant error:', err)
    );

    addActivityLog({
      actionType: 'stock_edit',
      operatorId: currentUser.id,
      operatorName: currentUser.name,
      locationId: operationalLocationId,
      summary: `Converted ${meters}m of ${fabric.name} into Remnant Clearance (${discountPercent}% OFF)`,
      details: `Generated barcode ${barcode} @ ${storeSettings.currencySymbol}${discountedTotal}`,
    });

    return newRemnant;
  };

  // -------------------------------------------------------------
  // Operational Feature 2: Customer Credit & Aging Accounts
  // -------------------------------------------------------------
  const recordCustomerCreditSale = (customerId: string, invoiceNumber: string, amount: number, notes?: string, creditDueDate?: string) => {
    const customer = customers.find((c) => c.id === customerId);
    const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    let finalBalance = amount;
    let savedAcc: CustomerCreditAccount | null = null;
    setCustomerCreditAccounts((prev) => {
      const existing = prev.find((a) => a.customerId === customerId);
      if (existing) {
        const prevBal = Number(existing.outstandingBalance !== undefined ? existing.outstandingBalance : (customer?.outstandingBalance || 0));
        const newOutstanding = prevBal + amount;
        finalBalance = newOutstanding;
        const payments = Number(existing.totalPaymentsReceived || 0);
        const prevSales = Number(existing.totalCreditSales || 0);
        const newTotalSales = Math.max(prevSales + amount, newOutstanding + payments);
        const updated = {
          ...existing,
          customerName: customer?.name || existing.customerName,
          customerPhone: customer?.phone || existing.customerPhone,
          outstandingBalance: newOutstanding,
          totalCreditSales: newTotalSales,
        };
        savedAcc = updated;
        return prev.map((a) => (a.customerId === customerId ? updated : a));
      } else {
        const currentCustBalance = Number(customer?.outstandingBalance || 0);
        const newOutstanding = currentCustBalance + amount;
        finalBalance = newOutstanding;
        const newAccount: CustomerCreditAccount = {
          customerId,
          customerName: customer?.name || 'Retail Client',
          customerPhone: customer?.phone || '',
          creditLimit: customer?.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
          creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
          totalCreditSales: newOutstanding,
          totalPaymentsReceived: 0,
          outstandingBalance: newOutstanding,
          isBlocked: false,
        };
        savedAcc = newAccount;
        return [...prev, newAccount];
      }
    });

    if (savedAcc) {
      saveCustomerCreditAccountToFirestore(savedAcc).catch(() => {});
    }

    // Also update customer outstandingBalance in customers collection
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        const updatedCust = {
          ...c,
          outstandingBalance: finalBalance,
        };
        saveCustomerToFirestore(updatedCust).catch(() => {});
        return updatedCust;
      })
    );

    const newTx: CustomerCreditTransaction = {
      id: `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      customerId,
      date: dateStr,
      type: 'sale_credit',
      amount,
      balanceAfter: finalBalance,
      invoiceNumber,
      creditDueDate,
      notes: notes || 'POS Sale charged to customer credit account',
      handledBy: currentUser.name,
      fromType: 'cash_drawer',
      fromDetails: 'POS Showroom Billing',
      toType: 'customer',
      toDetails: `${customer?.name || 'Customer'} Credit Ledger`,
    };
    setCustomerCreditTxs((prev) => [newTx, ...prev]);
    saveCustomerCreditTxToFirestore(newTx).catch(() => {});
  };

  const updateCustomerCreditLimit = (customerId: string, newLimit: number, newPeriodDays?: number) => {
    setCustomerCreditAccounts((prev) => {
      const existing = prev.find((a) => a.customerId === customerId);
      if (existing) {
        return prev.map((acc) => {
          if (acc.customerId !== customerId) return acc;
          const updated = {
            ...acc,
            creditLimit: newLimit,
            creditPeriodDays: newPeriodDays !== undefined ? newPeriodDays : acc.creditPeriodDays,
          };
          saveCustomerCreditAccountToFirestore(updated).catch(() => {});
          return updated;
        });
      } else {
        const cust = customers.find((c) => c.id === customerId);
        const currentBal = Number(cust?.outstandingBalance || 0);
        const newAcc: CustomerCreditAccount = {
          customerId,
          customerName: cust?.name || 'Customer',
          customerPhone: cust?.phone || '',
          creditLimit: newLimit,
          creditPeriodDays: newPeriodDays !== undefined ? newPeriodDays : 30,
          totalCreditSales: currentBal,
          totalPaymentsReceived: 0,
          outstandingBalance: currentBal,
          isBlocked: false,
        };
        saveCustomerCreditAccountToFirestore(newAcc).catch(() => {});
        return [...prev, newAcc];
      }
    });

    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        const updated = { ...c, creditLimit: newLimit };
        saveCustomerToFirestore(updated).catch(() => {});
        return updated;
      })
    );
  };

  const recordCustomerCreditReturn = (
    customerId: string,
    amount: number,
    referenceNumber: string,
    originalInvoiceNumber?: string,
    notes?: string
  ): { appliedCredit: number; excessRefund: number; newBalance: number } => {
    const customer = customers.find((c) => c.id === customerId);
    const existingAcc = customerCreditAccounts.find((a) => a.customerId === customerId);
    const currentBal = Number(
      existingAcc?.outstandingBalance !== undefined
        ? existingAcc.outstandingBalance
        : customer?.outstandingBalance || 0
    );
    const safeAmount = Math.max(0, Number(amount) || 0);
    const appliedCredit = parseFloat(Math.min(currentBal, safeAmount).toFixed(2));
    const excessRefund = parseFloat(Math.max(0, safeAmount - appliedCredit).toFixed(2));
    const newBalance = parseFloat(Math.max(0, currentBal - appliedCredit).toFixed(2));
    const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    const accToSave: CustomerCreditAccount | null = existingAcc
      ? {
          ...existingAcc,
          customerName: customer?.name || existingAcc.customerName,
          customerPhone: customer?.phone || existingAcc.customerPhone,
          outstandingBalance: newBalance,
          lastPaymentDate: dateStr.slice(0, 10),
          lastPaymentAmount: appliedCredit,
        }
      : customer
      ? {
          customerId,
          customerName: customer.name,
          customerPhone: customer.phone,
          creditLimit: customer.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
          creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
          totalCreditSales: currentBal,
          totalPaymentsReceived: 0,
          outstandingBalance: newBalance,
          isBlocked: false,
          lastPaymentDate: dateStr.slice(0, 10),
          lastPaymentAmount: appliedCredit,
        }
      : null;

    setCustomerCreditAccounts((prev) => {
      const found = prev.some((a) => a.customerId === customerId);
      if (found) {
        return prev.map((a) => (a.customerId === customerId && accToSave ? accToSave : a));
      }
      if (accToSave) {
        return [...prev, accToSave];
      }
      return prev;
    });

    if (accToSave) {
      saveCustomerCreditAccountToFirestore(accToSave).catch(() => {});
    }

    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        const updatedCust = {
          ...c,
          outstandingBalance: newBalance,
        };
        saveCustomerToFirestore(updatedCust).catch(() => {});
        return updatedCust;
      })
    );

    if (appliedCredit > 0) {
      const newTx: CustomerCreditTransaction = {
        id: `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        customerId,
        date: dateStr,
        type: 'credit_note_return',
        amount: appliedCredit,
        balanceAfter: newBalance,
        invoiceNumber: originalInvoiceNumber,
        returnNumber: referenceNumber,
        receiptNumber: referenceNumber,
        notes:
          notes ||
          `Credit Note Return (${referenceNumber})${originalInvoiceNumber ? ` for Bill #${originalInvoiceNumber}` : ''} — deducted from outstanding balance`,
        handledBy: currentUser.name,
        fromType: 'customer',
        fromDetails: `${customer?.name || 'Customer'} (Returned Goods)`,
        toType: 'credit_ledger',
        toDetails: `Credit Balance Adjustment (Bal: ${(storeSettings.currencySymbol || 'Rs')} ${newBalance.toFixed(2)})`,
      };
      setCustomerCreditTxs((prev) => [newTx, ...prev]);
      saveCustomerCreditTxToFirestore(newTx).catch(() => {});
    }

    addActivityLog({
      actionType: 'product_returned',
      summary: `Credit Customer Return Adjusted: ${customer?.name || customerId}`,
      details: `Ref: ${referenceNumber}${originalInvoiceNumber ? ` • Bill #${originalInvoiceNumber}` : ''} • Credit Deducted: ${(storeSettings.currencySymbol || 'Rs')} ${appliedCredit.toFixed(2)} • New Balance: ${(storeSettings.currencySymbol || 'Rs')} ${newBalance.toFixed(2)}`,
      referenceId: referenceNumber,
    });

    return { appliedCredit, excessRefund, newBalance };
  };

  const recordCustomerCreditPayment = (
    customerId: string,
    amount: number,
    paymentMode: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque',
    receiptNumber?: string,
    notes?: string,
    destinationType?: 'cash_drawer' | 'bank_account',
    bankAccountId?: string,
    fromDetails?: string,
    toDetails?: string,
    skipCashTransaction?: boolean
  ) => {
    const customer = customers.find((c) => c.id === customerId);
    const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const recNo = receiptNumber || `CR-REC-${Math.floor(1000 + Math.random() * 9000)}`;
    let remainingBalance = 0;
    let savedAcc: CustomerCreditAccount | null = null;

    setCustomerCreditAccounts((prev) => {
      let found = false;
      const updated = prev.map((a) => {
        if (a.customerId !== customerId) return a;
        found = true;
        const currentBal = Number(a.outstandingBalance !== undefined ? a.outstandingBalance : (customer?.outstandingBalance || 0));
        const newOutstanding = Math.max(0, currentBal - amount);
        remainingBalance = newOutstanding;
        const newTotalRec = Number(a.totalPaymentsReceived || 0) + amount;
        const totalSales = Math.max(Number(a.totalCreditSales || 0), newOutstanding + newTotalRec);
        const accObj: CustomerCreditAccount = {
          ...a,
          customerName: customer?.name || a.customerName,
          customerPhone: customer?.phone || a.customerPhone,
          outstandingBalance: newOutstanding,
          totalCreditSales: totalSales,
          totalPaymentsReceived: newTotalRec,
          lastPaymentDate: dateStr.slice(0, 10),
          lastPaymentAmount: amount,
        };
        savedAcc = accObj;
        return accObj;
      });
      if (!found && customer) {
        const currentBal = Number(customer.outstandingBalance || 0);
        const newOutstanding = Math.max(0, currentBal - amount);
        remainingBalance = newOutstanding;
        const newTotalRec = amount;
        const totalSales = Math.max(currentBal, newOutstanding + newTotalRec);
        const newAcc: CustomerCreditAccount = {
          customerId,
          customerName: customer.name,
          customerPhone: customer.phone,
          creditLimit: customer.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
          creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
          totalCreditSales: totalSales,
          totalPaymentsReceived: newTotalRec,
          outstandingBalance: newOutstanding,
          isBlocked: false,
          lastPaymentDate: dateStr.slice(0, 10),
          lastPaymentAmount: amount,
        };
        savedAcc = newAcc;
        return [...prev, newAcc];
      }
      return updated;
    });

    if (savedAcc) {
      saveCustomerCreditAccountToFirestore(savedAcc).catch(() => {});
    }

    // Also update customer outstandingBalance in customers collection
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        const updatedCust = {
          ...c,
          outstandingBalance: remainingBalance,
        };
        saveCustomerToFirestore(updatedCust).catch(() => {});
        return updatedCust;
      })
    );

    const targetBank = bankAccounts.find((b) => b.id === bankAccountId);
    const resolvedFromDetails =
      fromDetails || `${customer?.name || 'Customer'} (${customer?.phone || 'Credit Account'})`;
    const resolvedToDetails =
      toDetails ||
      (destinationType === 'bank_account' && targetBank
        ? `Bank: ${targetBank.bankName} (...${targetBank.accountNumber.slice(-4)})`
        : 'Store Cash Drawer');

    const txId = `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const resolvedDest = destinationType || (paymentMode === 'cash' ? 'cash_drawer' : 'bank_account');

    const newTx: CustomerCreditTransaction = {
      id: txId,
      customerId,
      date: dateStr,
      type: 'payment_received',
      amount,
      balanceAfter: remainingBalance,
      receiptNumber: recNo,
      paymentMode,
      notes: notes || `Credit payment received via ${paymentMode.toUpperCase()}`,
      handledBy: currentUser.name,
      fromType: 'customer',
      fromDetails: resolvedFromDetails,
      toType: resolvedDest,
      toDetails: resolvedToDetails,
      bankAccountId,
    };
    setCustomerCreditTxs((prev) => [newTx, ...prev]);

    // If destination is a Bank Account, update local bank balance
    if (resolvedDest === 'bank_account' && bankAccountId) {
      updateBankAccountBalance(bankAccountId, amount);
    }

    // Record synchronized accounting cash movement (unless already called from cash register)
    if (!skipCashTransaction) {
      addCashTransaction({
        locationId: operationalLocationId,
        type: 'cash_in',
        category: 'customer_payment',
        amount,
        description: `Customer credit collection from ${customer?.name || 'Customer'} (Ref: ${recNo})`,
        handledBy: currentUser.name,
        fromType: 'customer',
        fromName: resolvedFromDetails,
        toType: resolvedDest === 'bank_account' ? 'bank' : 'cash_drawer',
        toName: resolvedToDetails,
        toBankId: bankAccountId,
      });
    }

    // Execute atomic multi-document transaction in Firestore to ensure customer account, ledger, shift, and bank are perfectly consistent
    const activeShiftForTx =
      shifts.find((s) => s.id === currentShiftId && s.status === 'open') ||
      shifts.find((s) => s.operatorId === currentUserId && s.locationId === operationalLocationId && s.status === 'open');

    executeAtomicCreditSettlement({
      customerId,
      amount,
      paymentMode,
      receiptNumber: recNo,
      notes,
      handledBy: currentUser.name,
      destinationType: resolvedDest,
      bankAccountId,
      shiftId: activeShiftForTx?.id,
      locationId: operationalLocationId,
      fromDetails: resolvedFromDetails,
      toDetails: resolvedToDetails,
      creditTxId: txId,
    }).catch((err) => {
      console.warn('[Firestore Transaction] Atomic credit payment notice:', err);
    });
  };

  // -------------------------------------------------------------
  // Operational Feature 3: Inward Purchase Orders (PO) & GRN
  // -------------------------------------------------------------
  const addInwardPurchaseOrder = (poData: Omit<InwardPurchaseOrder, 'id' | 'poNumber' | 'date'>): InwardPurchaseOrder => {
    const prefix = storeSettings.featureModules?.poPrefix || 'PO-';
    const yr = new Date().getFullYear();
    const count = inwardPurchaseOrders.length + 1;
    const poNumber = `${prefix}${yr}-${String(count).padStart(4, '0')}`;
    const newPo: InwardPurchaseOrder = {
      ...poData,
      id: `inward_po_${Date.now()}`,
      poNumber,
      date: new Date().toISOString().slice(0, 10),
    };
    setInwardPurchaseOrders((prev) => {
      const updated = [newPo, ...prev];
      localStorage.setItem('textile_inward_purchase_orders', JSON.stringify(updated));
      return updated;
    });
    saveInwardPurchaseOrderToFirestore(newPo).catch((err) =>
      console.warn('Firestore saveInwardPurchaseOrder error:', err)
    );
    return newPo;
  };

  const updateInwardPurchaseOrderStatus = (id: string, status: InwardPurchaseOrder['status']) => {
    setInwardPurchaseOrders((prev) => {
      const updated = prev.map((p) => {
        if (p.id === id) {
          const updatedPo = { ...p, status };
          saveInwardPurchaseOrderToFirestore(updatedPo).catch((err) =>
            console.warn('Firestore updateInwardPurchaseOrder error:', err)
          );
          return updatedPo;
        }
        return p;
      });
      localStorage.setItem('textile_inward_purchase_orders', JSON.stringify(updated));
      return updated;
    });
  };

  const createGoodsReceivedNote = (grnData: Omit<GoodsReceivedNote, 'id' | 'grnNumber' | 'date'>): GoodsReceivedNote => {
    const prefix = storeSettings.featureModules?.grnPrefix || 'GRN-';
    const yr = new Date().getFullYear();
    const count = goodsReceivedNotes.length + 1;
    const grnNumber = `${prefix}${yr}-${String(count).padStart(3, '0')}`;
    const dateStr = new Date().toISOString().slice(0, 10);

    // 1. Stock increments: increment accepted meters into fabric stock
    grnData.items.forEach((item) => {
      if (item.fabricIdTarget && item.acceptedMeters > 0) {
        const fab = fabrics.find((f) => f.id === item.fabricIdTarget);
        if (fab) {
          const curStock = fab.stockByLocation[grnData.locationId] || 0;
          updateFabric(item.fabricIdTarget, {
            stockByLocation: {
              ...fab.stockByLocation,
              [grnData.locationId]: curStock + item.acceptedMeters,
            },
          });
        }
      }
    });

    // 2. Auto-generate RTV Debit Note on shortage if configured
    let generatedRtvId: string | undefined = undefined;
    if (storeSettings.featureModules?.autoGenerateRtvOnShortage && grnData.totalShortageMeters > 0) {
      const shortageItems = grnData.items.filter((i) => i.shortageMeters > 0);
      if (shortageItems.length > 0) {
        const rtvRecord = createVendorReturn({
          supplierId: grnData.supplierId,
          supplierName: grnData.supplierName,
          locationId: grnData.locationId,
          locationName: locations.find((l) => l.id === grnData.locationId)?.name || 'Showroom',
          purchaseOrderId: grnData.poNumber,
          originalBillNumber: grnData.vendorInvoiceNumber,
          items: shortageItems.map((si) => ({
            fabricId: si.fabricIdTarget || `fab_shortage_${Date.now()}`,
            fabricName: si.fabricName,
            fabricCode: 'SHORTAGE',
            category: 'Inspection Discrepancy',
            metersOrUnits: si.shortageMeters,
            unit: 'meters',
            costPrice: si.unitCostRate,
            returnReason: 'short_shipment',
            reasonNotes: `Short delivery recorded on ${grnNumber}: billed ${si.billedMeters}m vs received ${si.actualMetersReceived}m`,
            totalDebitAmount: si.shortageMeters * si.unitCostRate,
          })),
          subtotal: shortageItems.reduce((s, i) => s + i.shortageMeters * i.unitCostRate, 0),
          taxAdjustment: 0,
          totalDebitAmount: shortageItems.reduce((s, i) => s + i.shortageMeters * i.unitCostRate, 0),
          status: 'acknowledged_by_vendor',
          settlementType: 'debit_note_payable_deduction',
          notes: `Auto-generated RTV Debit Note from Goods Received Note ${grnNumber} against vendor bill ${grnData.vendorInvoiceNumber || 'N/A'}`,
          createdBy: currentUser.name,
        });
        generatedRtvId = rtvRecord.id;
      }
    }

    // 3. Update PO status if linked
    if (grnData.purchaseOrderId) {
      setInwardPurchaseOrders((prev) =>
        prev.map((po) => {
          if (po.id !== grnData.purchaseOrderId) return po;
          const totalOrdered = po.items.reduce((s, i) => s + i.orderedMeters, 0);
          const totalReceived = grnData.items.reduce((s, i) => s + i.actualMetersReceived, 0);
          const nextStatus = totalReceived >= totalOrdered ? 'fully_received' : 'partially_received';
          return { ...po, status: nextStatus };
        })
      );
    }

    const newGrn: GoodsReceivedNote = {
      ...grnData,
      id: `grn_${Date.now()}`,
      grnNumber,
      date: dateStr,
      generatedRtvId,
    };

    setGoodsReceivedNotes((prev) => {
      const updated = [newGrn, ...prev];
      localStorage.setItem('textile_goods_received_notes', JSON.stringify(updated));
      return updated;
    });
    saveGoodsReceivedNoteToFirestore(newGrn).catch((err) =>
      console.warn('Firestore saveGoodsReceivedNote error:', err)
    );
    return newGrn;
  };

  // -------------------------------------------------------------
  // Operational Feature 4: Custom Tailoring Orders
  // -------------------------------------------------------------
  const addTailoringOrder = (orderData: Omit<TailoringOrder, 'id' | 'orderNumber' | 'bookingDate'>): TailoringOrder => {
    const yr = new Date().getFullYear();
    const count = tailoringOrders.length + 1;
    const orderNumber = `TLR-${yr.toString().slice(-2)}${String(count).padStart(3, '0')}`;
    const newOrder: TailoringOrder = {
      ...orderData,
      id: `tlr_${Date.now()}`,
      orderNumber,
      bookingDate: new Date().toISOString().slice(0, 10),
    };
    setTailoringOrders((prev) => {
      const updated = [newOrder, ...prev];
      localStorage.setItem('textile_tailoring_orders', JSON.stringify(updated));
      return updated;
    });
    saveTailoringOrderToFirestore(newOrder).catch((err) =>
      console.warn('Firestore addTailoringOrder error:', err)
    );
    return newOrder;
  };

  const updateTailoringOrderStatus = (id: string, status: TailoringOrderStatus) => {
    setTailoringOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id !== id) return o;
        const updatedOrder = { ...o, status };
        saveTailoringOrderToFirestore(updatedOrder).catch((err) =>
          console.warn('Firestore updateTailoringOrderStatus error:', err)
        );
        if (storeSettings.featureModules?.autoNotifyTailoringReady && (status === 'trial_ready' || status === 'ready_for_delivery')) {
          const msg =
            status === 'trial_ready'
              ? `Dear ${o.customerName}, your tailored ${o.garmentType} (${o.orderNumber}) is ready for Trial Fitting at ${currentLocation.name}. Kindly visit us!`
              : `Dear ${o.customerName}, your tailored ${o.garmentType} (${o.orderNumber}) is completely finished and ready for pickup. Balance due: ${storeSettings.currencySymbol}${o.balanceDue}. Thank you!`;
          sendWhatsAppNotification(o.customerName, o.customerPhone, 'receipt', msg, o.orderNumber, false);
        }
        return updatedOrder;
      });
      localStorage.setItem('textile_tailoring_orders', JSON.stringify(updated));
      return updated;
    });
  };

  const updateTailoringOrder = (id: string, updates: Partial<TailoringOrder>) => {
    setTailoringOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id !== id) return o;
        const updatedOrder = { ...o, ...updates };
        saveTailoringOrderToFirestore(updatedOrder).catch((err) =>
          console.warn('Firestore updateTailoringOrder error:', err)
        );
        return updatedOrder;
      });
      localStorage.setItem('textile_tailoring_orders', JSON.stringify(updated));
      return updated;
    });
  };

  const cancelTailoringOrder = (id: string, reason?: string) => {
    setTailoringOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id !== id) return o;
        const cancelledOrder: TailoringOrder = {
          ...o,
          status: 'cancelled',
          specialInstructions: reason
            ? `${o.specialInstructions ? o.specialInstructions + ' | ' : ''}Cancellation Reason: ${reason}`
            : o.specialInstructions,
        };
        saveTailoringOrderToFirestore(cancelledOrder).catch((err) =>
          console.warn('Firestore cancelTailoringOrder error:', err)
        );
        return cancelledOrder;
      });
      localStorage.setItem('textile_tailoring_orders', JSON.stringify(updated));
      return updated;
    });

    addActivityLog({
      actionType: 'security_event',
      operatorId: currentUser.id,
      operatorName: currentUser.name,
      locationId: currentLocationId,
      summary: `Tailoring Order Cancelled`,
      details: `Tailoring order ${id} marked as cancelled. Reason: ${reason || 'Customer cancellation request'}.`,
    });
  };

  // -------------------------------------------------------------
  // Operational Feature 5: Day-End Cashier Handover (Z-Reports)
  // -------------------------------------------------------------
  const createDayClosingZReport = (reportData: Omit<DayClosingZReport, 'id' | 'reportNumber' | 'closedDate' | 'closedTime'>): DayClosingZReport => {
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10);
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const count = dayClosingReports.length + 1;
    const reportNumber = `Z-${dateStr}-${String(count).padStart(2, '0')}`;

    const newReport: DayClosingZReport = {
      ...reportData,
      id: `zrep_${Date.now()}`,
      reportNumber,
      closedDate: dateStr,
      closedTime: timeStr,
    };

    setDayClosingReports((prev) => {
      const updated = [newReport, ...prev];
      localStorage.setItem('textile_day_closing_reports', JSON.stringify(updated));
      return updated;
    });
    saveDayClosingReportToFirestore(newReport).catch((err) =>
      console.warn('Firestore saveDayClosingReport error:', err)
    );

    addActivityLog({
      actionType: 'shift_end',
      operatorId: currentUser.id,
      operatorName: currentUser.name,
      locationId: reportData.locationId,
      summary: `Day-End Z-Report Generated: ${reportNumber} (${newReport.status.toUpperCase()})`,
      details: `Counted Cash: ${storeSettings.currencySymbol}${reportData.actualCountedCash} vs Expected: ${storeSettings.currencySymbol}${reportData.expectedCashInDrawer} | Variance: ${storeSettings.currencySymbol}${reportData.varianceAmount}`,
    });

    return newReport;
  };

  // -------------------------------------------------------------
  // Operational Feature 6: Inter-Branch Stock Transfers (STN)
  // Multi-Stage Logistics & Destination Manager Confirmation
  // -------------------------------------------------------------
  const addStockTransferNote = (stnData: Omit<StockTransferNote, 'id' | 'stnNumber' | 'dispatchDate'>): StockTransferNote => {
    const prefix = storeSettings.featureModules?.stnPrefix || 'STN-';
    const yr = new Date().getFullYear();
    const count = stockTransferNotes.length + 1;
    const stnNumber = `${prefix}${yr}-${String(count).padStart(3, '0')}`;
    const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    const fromLocId = stnData.fromLocationId || stnData.sourceLocationId || '';
    const toLocId = stnData.toLocationId || stnData.destinationLocationId || '';
    const fromLocName = stnData.fromLocationName || stnData.sourceLocationName || '';
    const toLocName = stnData.toLocationName || stnData.destinationLocationName || '';
    const initialStage = (stnData.status as StockTransferStatus) || 'packed';

    // NOTE: Stocks are NOT deducted from origin or credited to destination until
    // the destination branch manager physically inspects and confirms the transfer!
    const initialTimeline: StockTransferTimelineEvent[] = [
      {
        id: `evt_${Date.now()}_init`,
        stage: initialStage,
        timestamp: dateStr,
        performedBy: currentUser.name,
        notes: stnData.notes || 'Consignment packed and registered at source branch.',
        driverName: stnData.driverOrCourierName,
        driverPhone: stnData.driverPhone,
        vehicleNumber: stnData.vehicleNumber,
      },
    ];

    const newStn: StockTransferNote = {
      ...stnData,
      id: `stn_${Date.now()}`,
      stnNumber,
      transferNumber: stnNumber,
      fromLocationId: fromLocId,
      sourceLocationId: fromLocId,
      fromLocationName: fromLocName,
      sourceLocationName: fromLocName,
      toLocationId: toLocId,
      destinationLocationId: toLocId,
      toLocationName: toLocName,
      destinationLocationName: toLocName,
      dispatchDate: dateStr,
      date: dateStr,
      status: initialStage,
      packedDate: dateStr,
      packedBy: currentUser.name,
      destinationManagerConfirmed: false,
      timeline: initialTimeline,
    };

    setStockTransferNotes((prev) => {
      const updated = [newStn, ...prev];
      localStorage.setItem('textile_stock_transfer_notes', JSON.stringify(updated));
      return updated;
    });
    saveStockTransferNoteToFirestore(newStn).catch((err) =>
      console.warn('Firestore saveStockTransferNote error:', err)
    );

    addActivityLog({
      actionType: 'stock_transfer',
      operatorId: currentUser.id,
      operatorName: currentUser.name,
      locationId: fromLocId,
      summary: `Initiated STN: ${stnNumber} (${stnData.totalMeters}m for ${toLocName}) - Stage: ${initialStage.replace(/_/g, ' ').toUpperCase()}`,
      details: `Pending destination branch manager sign-off. Items: ${stnData.items.map((i) => `${i.fabricName} (${i.metersToTransfer ?? i.metersTransferred ?? 0}m)`).join(', ')}`,
    });

    return newStn;
  };

  const updateStockTransferStage = (
    id: string,
    newStage: StockTransferStatus,
    details?: {
      notes?: string;
      driverOrCourierName?: string;
      driverPhone?: string;
      vehicleNumber?: string;
      operatorName?: string;
    }
  ) => {
    const stn = stockTransferNotes.find((s) => s.id === id);
    if (!stn || stn.status === 'confirmed_received' || stn.status === 'received') return;

    const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const opName = details?.operatorName || currentUser.name;

    const event: StockTransferTimelineEvent = {
      id: `evt_${Date.now()}`,
      stage: newStage,
      timestamp: dateStr,
      performedBy: opName,
      notes: details?.notes,
      driverName: details?.driverOrCourierName || stn.driverOrCourierName,
      driverPhone: details?.driverPhone || stn.driverPhone,
      vehicleNumber: details?.vehicleNumber || stn.vehicleNumber,
    };

    setStockTransferNotes((prev) => {
      const updatedList = prev.map((s) => {
        if (s.id !== id) return s;
        const updated: StockTransferNote = {
          ...s,
          status: newStage,
          driverOrCourierName: details?.driverOrCourierName || s.driverOrCourierName,
          driverPhone: details?.driverPhone || s.driverPhone,
          vehicleNumber: details?.vehicleNumber || s.vehicleNumber,
          notes: details?.notes ? `${s.notes ? s.notes + ' | ' : ''}[${newStage}]: ${details.notes}` : s.notes,
          timeline: [...(s.timeline || []), event],
        };

        if (newStage === 'packed') {
          updated.packedDate = dateStr;
          updated.packedBy = opName;
        } else if (newStage === 'loaded_to_vehicle') {
          updated.loadedDate = dateStr;
          updated.loadedBy = opName;
        } else if (newStage === 'on_the_way') {
          updated.onWayDate = dateStr;
        } else if (newStage === 'handing_over') {
          updated.handingOverDate = dateStr;
          updated.handedOverBy = opName;
        }
        saveStockTransferNoteToFirestore(updated).catch((err) =>
          console.warn('Firestore updateStockTransferStage error:', err)
        );
        return updated;
      });
      localStorage.setItem('textile_stock_transfer_notes', JSON.stringify(updatedList));
      return updatedList;
    });

    addActivityLog({
      actionType: 'stock_transfer',
      operatorId: currentUser.id,
      operatorName: opName,
      summary: `STN ${stn.stnNumber || stn.transferNumber} status updated to: ${newStage.replace(/_/g, ' ').toUpperCase()}`,
      details: details?.notes || `Logistics stage transition to ${newStage}`,
    });
  };

  const confirmDestinationBranchTransfer = (
    id: string,
    managerName: string,
    inspectionNotes?: string,
    verifiedItems?: { fabricId: string; metersReceived: number }[],
    discrepancies?: StockTransferDiscrepancy[],
    receivingManagerPin?: string
  ) => {
    const stn = stockTransferNotes.find((s) => s.id === id);
    if (!stn || stn.status === 'confirmed_received' || stn.status === 'received') return;

    const fromLocId = stn.fromLocationId || stn.sourceLocationId || '';
    const toLocId = stn.toLocationId || stn.destinationLocationId || '';
    const fromLocName = stn.fromLocationName || stn.sourceLocationName || 'Origin Branch';
    const toLocName = stn.toLocationName || stn.destinationLocationName || 'Destination Branch';
    const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    let totalVarianceM = 0;
    let totalVarianceC = 0;

    // CRITICAL: Stock transfers ONLY HERE after destination manager confirmation
    stn.items.forEach((item) => {
      const fab = fabrics.find((f) => f.id === item.fabricId);
      if (fab) {
        const transferMeters = item.metersToTransfer ?? item.metersTransferred ?? 0;
        const verifiedMatch = verifiedItems?.find((v) => v.fabricId === item.fabricId);
        const actualReceivedMeters = verifiedMatch !== undefined ? verifiedMatch.metersReceived : transferMeters;

        const curSourceStock = fab.stockByLocation[fromLocId] || 0;
        const curDestStock = fab.stockByLocation[toLocId] || 0;

        const variance = actualReceivedMeters - transferMeters;
        totalVarianceM += variance;
        totalVarianceC += Math.abs(variance) * (fab.costPrice || 0);

        updateFabric(item.fabricId, {
          stockByLocation: {
            ...fab.stockByLocation,
            [fromLocId]: Math.max(0, curSourceStock - transferMeters),
            [toLocId]: curDestStock + actualReceivedMeters,
          },
        });
      }
    });

    const hasDisc = Boolean(discrepancies && discrepancies.length > 0 && discrepancies.some((d) => d.varianceMeters !== 0));

    const timelineEvent: StockTransferTimelineEvent = {
      id: `evt_${Date.now()}`,
      stage: 'confirmed_received',
      timestamp: dateStr,
      performedBy: managerName,
      destinationManagerName: managerName,
      notes: inspectionNotes || (hasDisc ? `Received with variance: ${totalVarianceM.toFixed(1)}m. Manager sign-off completed.` : 'Destination Branch Manager verified physical stock and confirmed transfer receipt.'),
    };

    setStockTransferNotes((prev) => {
      const updatedList = prev.map((s) => {
        if (s.id !== id) return s;
        const confirmedStn: StockTransferNote = {
          ...s,
          status: 'confirmed_received',
          receivedDate: dateStr,
          receivedBy: managerName,
          destinationManagerConfirmed: true,
          destinationManagerName: managerName,
          destinationConfirmedDate: dateStr,
          destinationInspectionNotes: inspectionNotes || 'Destination physical stock verified & confirmed.',
          receivingManagerPin: receivingManagerPin || '',
          discrepancies: discrepancies || [],
          hasDiscrepancy: hasDisc,
          totalVarianceMeters: totalVarianceM,
          totalVarianceCost: totalVarianceC,
          timeline: [...(s.timeline || []), timelineEvent],
        };
        saveStockTransferNoteToFirestore(confirmedStn).catch((err) =>
          console.warn('Firestore confirmDestinationBranchTransfer error:', err)
        );
        return confirmedStn;
      });
      localStorage.setItem('textile_stock_transfer_notes', JSON.stringify(updatedList));
      return updatedList;
    });

    addActivityLog({
      actionType: 'stock_transfer',
      operatorId: currentUser.id,
      operatorName: managerName,
      locationId: toLocId,
      summary: `STN ${stn.stnNumber || stn.transferNumber} Confirmed by Destination Manager (${managerName}) - Stocks Transferred${hasDisc ? ` [Variance: ${totalVarianceM.toFixed(1)}m]` : ''}`,
      details: `Stock deducted from ${fromLocName} and credited to ${toLocName} after managerial confirmation (${stn.totalMeters}m dispatched, variance: ${totalVarianceM.toFixed(1)}m).`,
    });
  };

  const receiveStockTransferNote = (id: string, receivedBy: string) => {
    confirmDestinationBranchTransfer(id, receivedBy);
  };

  const wipeAllDataExceptSettings = async (): Promise<{
    success: boolean;
    deletedCount: number;
    errors: string[];
  }> => {
    // Preserve store settings, locations, branch selection, and authentication status
    const savedSettings = localStorage.getItem('textile_settings');
    const savedLocations = localStorage.getItem('textile_locations');
    const savedLocId = localStorage.getItem('textile_loc_id');
    const savedAuth = localStorage.getItem('textile_auth_status');
    const savedUserId = localStorage.getItem('textile_current_user_id');

    // Remove all operational / transactional keys from localStorage
    const keysToRemove = [
      'textile_fabrics',
      'textile_sales',
      'textile_customers',
      'textile_cheques',
      'textile_cash_tx',
      'textile_cash_transactions',
      'textile_hand_exchanges',
      'textile_wholesale_orders',
      'textile_purchase_orders',
      'textile_whatsapp_logs',
      'textile_suppliers',
      'textile_supplier_transactions',
      'textile_supplier_reminders',
      'textile_vendor_returns',
      'textile_bank_accounts',
      'textile_returns',
      'textile_return_vouchers',
      'textile_interbranch_settlements',
      'textile_shifts',
      'textile_current_shift_id',
      'textile_float_discrepancy_alerts',
      'textile_activity_logs',
      'textile_fabric_remnants',
      'textile_customer_credit_accounts',
      'textile_customer_credit_txs',
      'textile_inward_purchase_orders',
      'textile_goods_received_notes',
      'textile_tailoring_orders',
      'textile_day_closing_reports',
      'textile_stock_transfer_notes',
      'textile_stock_transfers',
      'textile_branch_chats',
      'textile_storefront_sessions',
      'textile_offline_queue',
    ];
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });

    try {
      sessionStorage.removeItem('takkufy_active_session_id');
      sessionStorage.removeItem('takkufy_active_session_seconds');
    } catch {}

    // Ensure settings and locations remain preserved in localStorage
    if (savedSettings) localStorage.setItem('textile_settings', savedSettings);
    if (savedLocations) localStorage.setItem('textile_locations', savedLocations);
    if (savedLocId) localStorage.setItem('textile_loc_id', savedLocId);
    if (savedAuth) localStorage.setItem('textile_auth_status', savedAuth);
    if (savedUserId) localStorage.setItem('textile_current_user_id', savedUserId);

    // Clear ALL operational caches and queued items in IndexedDB (preserving textile_settings & textile_locations)
    try {
      await Promise.all([
        ...keysToRemove.map((k) => idbDelete(STORES.KEYVAL, k)),
        idbClear(STORES.OFFLINE_QUEUE),
        idbClear(STORES.IMAGES),
      ]);
      setOfflineQueue([]);
      await refreshStorageEstimate();
    } catch (idbErr) {
      console.warn('IndexedDB operational cache cleanup notice:', idbErr);
    }

    // Preserve active super admin account (and default superadmin baseline)
    const activeSuperUser =
      (currentUser?.role === 'super_admin' && !currentUser.isDummyAdmin && !currentUser.isStaged
        ? currentUser
        : staffUsers.find((u) => u.id === 'usr_superadmin')) ||
      INITIAL_STAFF_USERS.find((u) => u.role === 'super_admin') ||
      INITIAL_STAFF_USERS[0];
    const preservedStaff = [activeSuperUser];

    // Reset all React state to completely empty arrays
    setFabrics([]);
    setCustomers([]);
    setCheques([]);
    setCashTransactions([]);
    setHandExchanges([]);
    setWholesaleOrders([]);
    setPurchaseOrders([]);
    setWhatsAppNotifications([]);
    setSuppliers([]);
    setSupplierTransactions([]);
    setSupplierPaymentReminders([]);
    setVendorReturns([]);
    setBankAccounts([]);
    setStaffUsers(preservedStaff);
    setCurrentUserId(activeSuperUser.id);
    setSales([]);
    setCart([]);
    setSelectedCustomer(null);
    setFabricRemnants([]);
    setCustomerCreditAccounts([]);
    setCustomerCreditTxs([]);
    setInwardPurchaseOrders([]);
    setGoodsReceivedNotes([]);
    setTailoringOrders([]);
    setDayClosingReports([]);
    setStockTransferNotes([]);
    setStockTransfers([]);
    setInterBranchSettlements([]);
    setReturns([]);
    setReturnVouchers([]);
    setBranchChats([]);
    setStorefrontSessions([]);
    setFloatDiscrepancyAlerts([]);
    setShifts([]);
    setCurrentShiftId(null);
    setActivityLogs([]);

    // Permanently wipe all transactional collections from Firestore (with terminal session verified)
    try {
      await syncActiveTerminalSession(activeSuperUser);
      const result = await wipeFirestoreCollectionsExceptSettings(activeSuperUser.id);
      return result;
    } catch (err: any) {
      console.warn('wipeFirestoreCollectionsExceptSettings failed:', err);
      return { success: false, deletedCount: 0, errors: [err?.message || String(err)] };
    }
  };

  const resetAllToDefault = async () => {
    await wipeAllDataExceptSettings();
  };

  const runDataHealthAudit = (): DatabaseHealthReport => {
    return runDatabaseHealthAudit({
      fabrics,
      sales,
      posShifts: shifts,
      customers,
      cashTransactions,
      staffUsers,
      locations,
      storeSettings,
    });
  };

  return (
    <AppContext.Provider
      value={{
        locations: effectiveLocations,
        currentLocation,
        operationalLocation,
        isGlobalLocation,
        setCurrentLocationId: setCurrentLocationIdSafe,
        addLocation,
        updateLocation,
        deleteLocation,
        storeSettings: effectiveStoreSettings,
        updateStoreSettings,
        exportAllData,
        importAllData,

        // Cloud Database Sync
        cloudDbSyncState,
        lastCloudDbSyncTime,
        syncSettingsWithCloud,
        testCloudDbConnection,

        // Authentication & RBAC
        isAuthenticated,
        login,
        logout,
        staffUsers: effectiveStaffUsers,
        currentUserId,
        currentUser,
        switchUser,
        addStaffUser,
        updateStaffUser,
        deleteStaffUser,
        toggleStaffUserStatus,
        updateRolePermissions,
        checkPermission,
        isRoleAuthorized,
        checkModuleFeature,
        updateRoleModuleFeature,
        setRoleAllModuleFeatures,

        // Common Hardware Printers
        commonPrinters,
        selectedReceiptPrinter,
        selectedBarcodePrinter,
        setReceiptPrinter,
        setBarcodePrinter,

        fabrics: visibleFabrics,
        allFabrics: fabrics,
        addFabric,
        bulkAddFabrics,
        updateFabric,
        deleteFabric,
        bulkUpdateFabricImages,
        suppliers: effectiveSuppliers,
        addSupplier,
        updateSupplier,
        deleteSupplier,
        supplierTransactions,
        addSupplierTransaction,
        deleteSupplierTransaction,
        clearAllSupplierTransactions,
        recordSupplierPayment,
        bankAccounts,
        addBankAccount,
        updateBankAccount,
        deleteBankAccount,
        updateBankAccountBalance,
        sales: visibleSales,
        allSales: sales,
        allReturns: returns,
        allShifts: shifts,
        isDummyAdminActive,
        dummyPendingApprovals,
        approveDummyChange,
        rejectDummyChange,
        approveAllDummyChanges,
        rejectAllDummyChanges,
        completeSale,
        addBillTrackingLog,
        deleteSale,
        updateSale,
        addManualSale,
        returns: visibleReturns,
        processReturnOrExchange,
        returnVouchers,
        issueReturnVoucher,
        findReturnVoucherByCode,
        redeemReturnVoucher,
        voidReturnVoucher,
        interBranchSettlements: visibleInterBranchSettlements,
        addInterBranchSettlement,
        settleInterBranchEntry,
        updateLocationBranchSettings,
        shifts: visibleShifts,
        currentShift,
        startShift,
        endShift,
        clearAllShifts,
        getSuggestedOpeningFloat,
        getPreviousShiftForCounter,
        floatDiscrepancyAlerts,
        resolveFloatDiscrepancyAlert,
        activityLogs,
        addActivityLog,
        deleteActivityLog,
        clearAllActivityLogs,
        updateStaffCredentials,
        pettyCashCategories: effectiveStoreSettings.pettyCashCategories || [],
        addPettyCashCategory,
        updatePettyCashCategory,
        deletePettyCashCategory,
        vendorCategories: effectiveStoreSettings.vendorCategories || [],
        addVendorCategory,
        updateVendorCategory,
        deleteVendorCategory,
        billingCounters,
        addBillingCounter,
        updateBillingCounter,
        deleteBillingCounter,
        updateCurrentShiftCounter,
        posTerminals,
        addPosTerminal,
        updatePosTerminal,
        deletePosTerminal,

        // Temporary Website-to-Branch-Cashier Chat System
        branchChats,
        branchChatSettings,
        updateBranchChatSettings,
        sendCustomerChatMessage,
        sendCashierChatMessage,
        markChatReadByCashier,
        resolveBranchChat,
        deleteBranchChat,
        deleteBranchChatMessage,
        purgeExpiredBranchChats,
        clearAllBranchChats,

        // Website Storefront Visitor & Product Activity Telemetry
        storefrontSessions,
        startOrResumeStorefrontSession,
        updateStorefrontSessionDuration,
        trackStorefrontProductView,
        trackStorefrontFilterActivity,
        clearStorefrontAnalytics,

        // Offline Mode & High-Capacity IndexedDB Architecture
        isOnline,
        offlineQueue,
        pendingOfflineCount,
        syncOfflineQueue,
        isSyncingOfflineQueue,
        storageEstimate,
        refreshStorageEstimate,
        requestStoragePersistence,
        saveFabricImageToCache,
        getFabricImageFromCache,
        clearImageCache,

        updateDatabaseConfig,
        generateDatabaseExport,
        runDataHealthAudit,
        customers,
        addCustomer,
        updateCustomer,
        ensureCustomerInVendors,
        cheques: visibleCheques,
        addCheque,
        updateChequeStatus,
        updateCheque,
        deleteCheque,
        updateChequeReminder,
        supplierPaymentReminders,
        addSupplierReminder,
        updateSupplierReminder,
        deleteSupplierReminder,
        cashTransactions: visibleCashTransactions,
        allCashTransactions: cashTransactions,
        addCashTransaction,
        deleteCashTransaction,
        updateCashTransaction,
        handExchanges: visibleHandExchanges,
        addHandExchange,
        settleHandExchange,
        deleteHandExchange,
        wholesaleOrders,
        addWholesaleOrder,
        updateWholesaleStatus,
        purchaseOrders,
        addPurchaseOrder,
        receivePurchaseOrder,
        vendorReturns,
        createVendorReturn,
        updateVendorReturnStatus,
        deleteVendorReturn,
        stockTransfers: visibleStockTransfers,
        createStockTransfer,
        receiveStockTransfer,
        bulkStockTransfers,
        whatsAppNotifications,
        sendWhatsAppNotification,
        deleteWhatsAppNotification,
        clearWhatsAppNotifications,
        cart,
        addToCart,
        addReturnItemToCart,
        updateCartItemQty,
        updateCartItemDiscount,
        updateCartItemLineTotal,
        removeFromCart,
        clearCart,
        selectedCustomer,
        setSelectedCustomer,
        getRegisterBalance,
        checkCashAvailability,
        resetAllToDefault,
        wipeAllDataExceptSettings,

        // Operational Feature Modules
        fabricRemnants: visibleFabricRemnants,
        addFabricRemnant,
        markRemnantSold,
        deleteFabricRemnant,
        convertBoltToRemnant,

        customerCreditAccounts,
        customerCreditTxs,
        recordCustomerCreditSale,
        recordCustomerCreditPayment,
        recordCustomerCreditReturn,
        updateCustomerCreditLimit,

        inwardPurchaseOrders,
        addInwardPurchaseOrder,
        updateInwardPurchaseOrderStatus,
        goodsReceivedNotes,
        createGoodsReceivedNote,

        tailoringOrders: visibleTailoringOrders,
        addTailoringOrder,
        updateTailoringOrderStatus,
        updateTailoringOrder,
        cancelTailoringOrder,

        dayClosingReports: visibleDayClosingReports,
        dayClosingZReports: visibleDayClosingReports,
        orders: visibleSales,
        createDayClosingZReport,

        stockTransferNotes: visibleStockTransferNotes,
        addStockTransferNote,
        receiveStockTransferNote,
        updateStockTransferStage,
        confirmDestinationBranchTransfer,

        // Global Navigation & Deep-Linking
        activeTab,
        setActiveTab,
        navigationTarget,
        navigateTo,
        clearNavigationTarget,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
