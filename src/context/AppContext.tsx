import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { isSaleVisibleToDummyAdmin, isItemVisibleToDummyAdmin } from '../utils/dummyAdminUtils';
import {
  mergeAndDedupeFabrics,
  applyVariantStockDelta,
} from '../utils/productInventoryUtils';
import {
  computeSaleReturnStatus,
  validateBillReturnQuantities,
  validateManualReturnEligibility,
  detectBelowCostCartLines,
  detectBelowCostProductPricing,
  BelowCostViolation,
  scanInventoryForFraudulentReturns,
  FraudScanReport,
  detectManualStockAdjustment,
} from '../utils/returnPriceUtils';
import { resolveAutoSyncIntervalMinutes } from '../utils/autoSyncUtils';
import { sanitizeUpdatedSupplier, propagateSupplierRename } from '../utils/vendorProfileUtils';
import {
  TOMBSTONES_STORAGE_KEY,
  TombstoneState,
  TombstoneEntity,
  PendingCloudDeleteEntry,
  createEmptyTombstoneState,
  normalizeTombstoneState,
  mergeTombstoneStates,
  loadTombstoneStateFromStorage,
  saveTombstoneStateToLocalStorage,
  getDeletedIdSet,
  markDeletedIds,
  unmarkDeletedIds,
  clearPendingCloudDeletes,
  filterOutDeletedItems,
  extractDeletedEntityIdsFromLogs,
  reconcileCollectionWithRemote,
} from '../utils/deletionTombstones';
import {
  ChequeAccountingMutationPlan,
  computeChequeRegistrationPlan,
  computeChequeStatusTransitionPlan,
  computeThirdPartyEndorsementPlan,
} from '../utils/chequeAccountingUtils';
import {
  buildSystemAlertFromSecurityLog,
  buildSystemAlertFromFloatAlert,
  buildSystemAlertFromOperationalAlert,
  computeDashboardOperationalAlerts,
  computeOperationalAlertSyncDiff,
  extractResolvedAndClearedSetsFromSystemAlerts,
  getSecuritySystemAlertId,
  getFloatSystemAlertId,
  getOperationalSystemAlertId,
  SECURITY_ANOMALY_ACTION_TYPES,
  DashboardOperationalAlert,
} from '../utils/dashboardAlertsUtils';
import {
  fetchFabricsFromFirestore,
  saveFabricToFirestore,
  saveFabricPricingToFirestore,
  deleteFabricFromFirestore,
  seedFabricsToFirestore,
  fetchStaffUsersFromFirestore,
  saveStaffUserToFirestore,
  saveStaffLastLoginToFirestore,
  deleteStaffUserFromFirestore,
  seedStaffUsersToFirestore,
  sanitizeStaffForCloud,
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
  deleteFloatDiscrepancyAlertFromFirestore,
  subscribeFloatDiscrepancyAlertsFromFirestore,
  fetchSystemAlertsFromFirestore,
  saveSystemAlertToFirestore,
  bulkSaveSystemAlertsToFirestore,
  isSystemAlertsPermissionBlocked,
  deleteSystemAlertFromFirestore,
  clearResolvedSystemAlertsFromFirestore,
  subscribeSystemAlertsFromFirestore,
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
  updateCustomerCreditLimitToFirestore,
  fetchCustomerCreditTxsFromFirestore,
  saveCustomerCreditTxToFirestore,
  fetchBankAccountsFromFirestore,
  saveBankAccountToFirestore,
  deleteBankAccountFromFirestore,
  fetchCashTransactionsFromFirestore,
  saveCashTransactionToFirestore,
  deleteCashTransactionFromFirestore,
  clearAllCashTransactionsFromFirestore,
  fetchCustomersFromFirestore,
  saveCustomerToFirestore,
  deleteCustomerFromFirestore,
  seedCustomersToFirestore,
  fetchSuppliersFromFirestore,
  saveSupplierToFirestore,
  saveSupplierToServerDetailed,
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
  deleteWholesaleOrderFromFirestore,
  fetchPurchaseOrdersFromFirestore,
  savePurchaseOrderToFirestore,
  deletePurchaseOrderFromFirestore,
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
  initializeFirebaseFromServer,
  resetFirebaseClientState,
  exportAllDataFromFirestore,
  pushAllLocalDataToFirestore,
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
  queryErpScopeFromServer,
  queryAllErpPagesFromServer,
  syncMySqlTerminalSession,
  clearMySqlTerminalSession,
  refreshErpSession,
  executeDirectMySqlMigration,
  wipeMySqlOperationalTables,
  exportMySqlSystemBackup,
  restoreMySqlSystemBackup,
  loginWithMySqlServer,
  requestMySqlOverrideToken,
  sanitizeDatabaseConfigForStorage,
  fetchSystemCapabilities,
  getLastCapabilitiesError,
  setInMemorySessionToken,
  SystemCapabilities,
} from '../lib/mysqlAdapter';
import {
  mergePreservedStoreSettings,
  sanitizeBackupForExport,
  stripPrototypePollutionDeep,
  summarizeBackupSnapshot,
} from '../utils/systemBackupUtils';
import {
  loadChequeSettings,
  saveChequeSettings,
} from '../utils/chequeManagerUtils';

function sanitizeStoreSettingsForClientStorage(settings: StoreSettings): StoreSettings {
  if (!settings) return settings;
  const copy: StoreSettings = { ...settings };
  if (copy.databaseConfig) {
    copy.databaseConfig = sanitizeDatabaseConfigForStorage(copy.databaseConfig);
  }
  if (copy.whatsAppSettings && typeof copy.whatsAppSettings === 'object') {
    const waCopy = { ...copy.whatsAppSettings } as Record<string, any>;
    delete waCopy.metaAccessToken;
    delete waCopy.twilioAuthToken;
    delete waCopy.customWebhookSecret;
    copy.whatsAppSettings = waCopy as StoreSettings['whatsAppSettings'];
  }
  return copy;
}
import {
  Location,
  FabricItem,
  Customer,
  SaleTransaction,
  ChequeRecord,
  ChequeStatus,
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
  SystemAlertRecord,
  SystemAlertStatus,
  ChartOfAccount,
  FiscalPeriod,
  JournalEntry,
  JournalLine,
  WarehouseLocation,
  StockBalance,
  StockMovement,
  InventoryCostSnapshot,
  RfqRecord,
  SupplierQuotation,
  SupplierInvoice,
  PaymentAllocation,
  AuditEvent,
  SyncIdempotencyRecord,
  PricingRule,
  ReplenishmentSuggestion,
  StorefrontOrder,
  IncomeStatementReport,
  BalanceSheetReport,
  TrialBalanceRow,
  SubledgerReconciliationReport,
  StockMovementType,
  WhatsAppAutomationSettings,
  WhatsAppCampaign,
  WhatsAppCampaignAudience,
  WhatsAppCrmRule,
  WhatsAppOfflineOutboxItem,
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
  getAllOfflineQueue,
  saveOfflineQueueState,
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
  buildDefaultChartOfAccounts,
  buildDefaultFiscalPeriod,
  computeTrialBalance,
  computeIncomeStatementFromGl,
  computeBalanceSheetFromGl,
  buildPeriodClosingJournalInput,
  postBalancedJournalEntry,
  reconcileArApSubledgersWithGl,
  CreatePostedJournalInput,
} from '../erp/accountingEngine';
import { buildDefaultWarehouseHierarchy } from '../erp/warehouseEngine';
import {
  explainSkuStockBalance,
  getBranchStockSummary,
  deriveLegacyStockByLocation,
} from '../erp/stockLedgerEngine';
import {
  normalizeLegacyPurchaseOrders,
  buildPoFromQuotation,
} from '../erp/purchasingEngine';
import {
  buildNonDestructiveErpBackfill,
  generateCompleteErpSqlDump,
  verifyErpMigrationIntegrity,
} from '../erp/migrationBackfillEngine';
import {
  createOfflineQueueEnvelope,
  processTransactionalOfflineQueue,
  OfflineSyncHandlers,
} from '../erp/offlineSyncEngine';
import {
  evaluatePromotionalPricing,
  generateReplenishmentSuggestions,
  buildStorefrontOrder,
} from '../erp/pricingAndReplenishmentEngine';
import {
  buildImmutableAuditEvent,
} from '../erp/auditEngine';
import {
  ErpIntegrityReport,
  runErpIntegrityCheck,
} from '../erp/integrityChecker';
import {
  ErpLedgerContextSnapshot,
  ErpMutationDelta,
  orchestrateSaleErpEffects,
  orchestrateReturnErpEffects,
  orchestrateGrnErpEffects,
  orchestrateTransferDispatchErpEffects,
  orchestrateTransferReceiptErpEffects,
  orchestrateTailoringConsumptionErpEffects,
  orchestrateManualStockAdjustmentErpEffects,
  orchestrateCashExpenseErpEffects,
  orchestrateCustomerPaymentErpEffects,
  orchestrateChequeStatusErpEffects,
  orchestrateSupplierInvoiceErpEffects,
  orchestrateSupplierPaymentErpEffects,
} from '../erp/erpOrchestrator';
import {
  fetchErpCollection,
  bulkSaveErpRecords,
  saveErpRecord,
  deleteErpRecord,
  commitOperationalOps,
  callAuthoritativeErpEndpoint,
  postServerAuditEvent,
} from '../lib/erpPersistence';
import {
  WHATSAPP_CAMPAIGNS_STORAGE_KEY,
  WHATSAPP_CRM_RULES_STORAGE_KEY,
  WHATSAPP_OUTBOX_STORAGE_KEY,
  buildCampaignAudience,
  enqueueOfflineWhatsAppItem,
  evaluateCrmRuleCandidates,
  flushWhatsAppOutboxQueue,
  formatReadableTimestamp,
  formatWhatsAppTemplateFromSettings,
  generateWaLink,
  hasAuthoritativeWhatsAppBackend,
  isQuietHoursNow,
  isTransientWhatsAppNetworkError,
  launchWhatsAppCampaignOnServer,
  loadWhatsAppOutbox,
  normalizePhoneNumber,
  normalizeWhatsAppCampaign,
  normalizeWhatsAppCrmRule,
  normalizeWhatsAppNotification,
  runWhatsAppCrmOnServer,
  saveWhatsAppConfigOnServer,
  saveWhatsAppOutbox,
  sendWhatsAppTestOnServer,
  sendWhatsAppViaServer,
  toDbWhatsAppCampaign,
  toDbWhatsAppCrmRule,
  toDbWhatsAppNotification,
} from '../services/whatsappService';
import {
  authenticateStaffMember,
  migrateAndStripLegacyStaffCredentials,
  persistStaffCredentialUpdate,
  purgeCachedCloudCredentials,
  stripStaffCredentialsForClientState,
  verifyManagerOverrideService,
} from '../services/authSessionService';
import {
  executePosSale,
  executePosSaleVoid,
  executePosReturnOrExchange,
  executeCustomerCreditPayment,
} from '../services/posSalesService';
import {
  runAuthoritativeChequeBulkStatusTx,
  runAuthoritativeChequeDeleteTx,
  runAuthoritativeChequeEndorseTx,
  runAuthoritativeChequeRegisterTx,
  runAuthoritativeChequeReturnToHandTx,
  runAuthoritativeManualJournalTx,
} from '../services/erpTransactionExecutor';
import {
  convertLegacyTransferToStn,
  executeManualStockAdjustment,
  executeTransferStageDispatch,
  executeTransferReceipt,
} from '../services/inventoryTransferService';
import {
  executeGrnReceipt,
  executeSupplierInvoicePost,
  executeSupplierPaymentPost,
} from '../services/purchasingLifecycleService';
import {
  executeCashExpensePost,
  executeChequeStatusPost,
  executeFiscalPeriodClose,
} from '../services/accountingSubledgerService';
import { executeTailoringOrderWithConsumption } from '../services/tailoringService';
import {
  buildPosSaleArtifacts,
  validatePosCartReturns,
} from '../services/salesDomainService';
import {
  buildConfirmedTransferReceiptDraft,
  buildTransferStageDispatchDraft,
  projectFabricStockFromBalances,
} from '../services/inventoryDomainService';
import {
  buildDraftGrnRecord,
  buildShortageRtvFromGrn,
  computePoAfterGrnReceipt,
} from '../services/purchasingDomainService';
import {
  buildCustomerCreditPaymentArtifacts,
  buildSupplierPaymentArtifacts,
} from '../services/treasuryDomainService';
import { buildAuthoritativeOfflineSyncHandlers } from '../services/syncDomainService';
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
import { stripOperationalAlertsFromSettings } from '../utils/wipeSecurityUtils';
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
  DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
  INITIAL_WHATSAPP_CRM_RULES,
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
  exportFullSystemBackup: () => Promise<{
    json: string;
    source: 'mysql' | 'firestore' | 'local';
    recordCount: number;
    warning?: string;
  }>;
  restoreFullSystemBackup: (
    jsonData: string,
    options?: { mode?: 'merge' | 'replace' }
  ) => Promise<{
    success: boolean;
    localApplied: boolean;
    remoteSynced: boolean;
    backend: 'mysql' | 'firestore' | 'local';
    restoredCount: number;
    errors: string[];
    message: string;
  }>;

  // Cloud Database Sync for Settings & Configuration
  cloudDbSyncState: 'idle' | 'syncing' | 'synced' | 'error' | 'offline';
  lastCloudDbSyncTime: string | null;
  syncSettingsWithCloud: () => Promise<boolean>;
  testCloudDbConnection: () => Promise<{ success: boolean; latencyMs: number; error?: string }>;
  lastAutoSyncTime: string | null;
  lastAutoSyncStatus: string | null;
  isAutoSyncing: boolean;
  triggerAutoSyncNow: (isManual?: boolean) => Promise<{ success: boolean; message: string }>;
  serverCapabilities: SystemCapabilities | null;
  capabilitiesChecked: boolean;
  capabilitiesError: string | null;
  refreshServerCapabilities: () => Promise<SystemCapabilities | null>;

  // RBAC & Staff Management
  isAuthenticated: boolean;
  login: (username: string, password?: string) => { success: boolean; error?: string };
  adoptAuthenticatedSession: (payload: {
    user: StaffUser;
    token?: string;
    rememberMe?: boolean;
    expiresAt?: number;
  }) => void;
  logout: () => void;
  staffUsers: StaffUser[];
  currentUserId: string;
  currentUser: StaffUser;
  switchUser: (userId: string, pin?: string) => Promise<boolean>;
  addStaffUser: (user: Omit<StaffUser, 'id' | 'createdAt'>) => StaffUser;
  addStaffUserAsync: (user: Omit<StaffUser, 'id' | 'createdAt'>) => Promise<{ success: boolean; user?: StaffUser; error?: string }>;
  updateStaffUser: (id: string, updates: Partial<StaffUser>) => void;
  updateStaffUserAsync: (id: string, updates: Partial<StaffUser>) => Promise<{ success: boolean; error?: string }>;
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
  updateFabric: (id: string, updates: Partial<FabricItem>, options?: { skipStockAlert?: boolean }) => void;
  deleteFabric: (id: string) => void;
  bulkUpdateFabricImages: (updates: Array<{ fabricId: string; imageUrl: string }>) => Promise<number>;

  // Suppliers & Vendor Management
  suppliers: Supplier[];
  addSupplier: (supplier: Omit<Supplier, 'id' | 'totalPurchases' | 'paidAmount' | 'outstandingPayable'>) => Supplier;
  addSupplierAuthoritative: (
    supplier: Omit<Supplier, 'id' | 'totalPurchases' | 'paidAmount' | 'outstandingPayable'>
  ) => Promise<{ success: boolean; supplier?: Supplier; error?: string }>;
  updateSupplier: (id: string, updates: Partial<Supplier>) => void;
  updateSupplierAuthoritative: (
    id: string,
    updates: Partial<Supplier>
  ) => Promise<{ success: boolean; supplier?: Supplier; error?: string }>;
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
    bankAccountId?: string,
    chequeOptions?: {
      chequeDueDate?: string;
      bankName?: string;
      thirdPartyChequeId?: string;
      deductImmediately?: boolean;
    }
  ) => Promise<{ success: boolean; error?: string }>;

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
  allReturnVouchers?: ReturnVoucher[];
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
    saleChannel?: 'RETAIL' | 'WHOLESALE';
  }) => Promise<SaleTransaction>;
  addBillTrackingLog: (invoiceNumber: string, note: string) => void;
  deleteSale: (saleId: string, reason?: string) => Promise<{ success: boolean; error?: string }>;
  updateSale: (saleId: string, updates: Partial<SaleTransaction>, approvedBy?: string, adjustmentReason?: string) => void;
  addManualSale: (sale: SaleTransaction) => void;

  // Returns & Product Exchanges
  returns: ReturnExchangeRecord[];
  processReturnOrExchange: (data: Omit<ReturnExchangeRecord, 'id' | 'returnNumber' | 'date'>) => Promise<ReturnExchangeRecord | null>;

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
  deleteFloatDiscrepancyAlert: (alertId: string) => void;
  resolveAllFloatDiscrepancyAlerts: (alertIds?: string[]) => void;
  clearAllFloatDiscrepancyAlerts: (alertIds?: string[]) => void;
  activityLogs: ActivityLog[];
  addActivityLog: (log: Omit<ActivityLog, 'id' | 'timestamp' | 'operatorId' | 'operatorName' | 'locationId'> & { operatorId?: string; operatorName?: string; locationId?: string; isDeletedAction?: boolean; isEditedAction?: boolean; severity?: 'info' | 'warning' | 'critical'; alertCategory?: ActivityLog['alertCategory']; metadata?: Record<string, any> }) => ActivityLog;
  deleteActivityLog: (id: string, superAdminPin?: string) => { success: boolean; error?: string };
  clearAllActivityLogs: (superAdminPin?: string) => { success: boolean; error?: string };
  acknowledgeSecurityAlert: (logId: string) => void;
  acknowledgeAllSecurityAlerts: (logIds?: string[]) => void;
  resolveSecurityAlert: (logId: string, notes?: string) => void;
  deleteSecurityAlert: (logId: string) => void;
  clearAllSecurityAlerts: (logIds?: string[]) => void;
  resolveOperationalAlert: (alertId: string, summaryTitle?: string, alertMeta?: DashboardOperationalAlert) => void;
  deleteOperationalAlert: (alertId: string, summaryTitle?: string, alertMeta?: DashboardOperationalAlert) => void;
  resolveAllOperationalAlerts: (alertIds: string[], alertMetas?: DashboardOperationalAlert[]) => void;
  clearAllOperationalAlerts: (alertIds: string[], alertMetas?: DashboardOperationalAlert[]) => void;
  restoreOperationalAlerts: () => void;
  runInventoryFraudScan: () => FraudScanReport;
  systemAlerts: SystemAlertRecord[];
  resolveSystemAlert: (alertId: string, notes?: string) => void;
  reopenSystemAlert: (alertId: string) => void;
  deleteSystemAlert: (alertId: string) => void;
  bulkUpdateSystemAlertsStatus: (alertIds: string[], status: SystemAlertStatus, notes?: string) => void;
  purgeResolvedAndClearedAlerts: () => Promise<number>;
  syncAlertsToDatabaseNow: (
    forceRetry?: boolean
  ) => Promise<{ upsertedCount: number; totalCount: number; cloudSavedCount?: number; permissionDenied?: boolean }>;

  // Superadmin Account & Password Management
  updateStaffCredentials: (staffId: string, updates: { username?: string; password?: string; pin?: string; role?: UserRole }) => Promise<{ success: boolean; error?: string }>;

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
  addCheque: (
    cheque: Omit<ChequeRecord, 'id'>,
    options?: {
      deductImmediately?: boolean;
      isPosDirect?: boolean;
      skipAccountingRegistration?: boolean;
    }
  ) => ChequeRecord;
  updateChequeStatus: (
    id: string,
    status: ChequeStatus,
    notes?: string,
    bankAccountIdOverride?: string
  ) => Promise<{ success: boolean; error?: string }>;
  endorseChequeToSupplier: (
    chequeId: string,
    supplierId: string,
    options?: {
      endorsedDate?: string;
      notes?: string;
      deductSupplierImmediately?: boolean;
    }
  ) => { success: boolean; error?: string; cheque?: ChequeRecord };
  returnEndorsedChequeToHand: (
    chequeId: string,
    notes?: string
  ) => Promise<{ success: boolean; error?: string; cheque?: ChequeRecord }>;
  bulkUpdateChequeStatus: (
    chequeIds: string[],
    newStatus: 'deposited' | 'presented' | 'on_hold' | 'pending',
    notes?: string
  ) => Promise<{ success: boolean; error?: string; updatedCount: number; skipped: Array<{ id: string; reason: string }> }>;
  updateCheque: (id: string, updates: Partial<ChequeRecord>) => void;
  deleteCheque: (id: string) => void;
  updateChequeReminder: (id: string, reminderEnabled: boolean, reminderDate?: string, reminderDaysBefore?: number, reminderNotes?: string) => void;

  supplierPaymentReminders: SupplierPaymentReminder[];
  addSupplierReminder: (reminder: Omit<SupplierPaymentReminder, 'id' | 'createdAt'>) => void;
  updateSupplierReminder: (id: string, updates: Partial<SupplierPaymentReminder>) => void;
  deleteSupplierReminder: (id: string) => void;

  cashTransactions: CashTransaction[];
  addCashTransaction: (tx: Omit<CashTransaction, 'id' | 'date'>) => Promise<{ success: boolean; error?: string }>;
  deleteCashTransaction: (txId: string) => void;
  clearAllCashTransactions: () => Promise<void>;
  updateCashTransaction: (txId: string, updates: Partial<CashTransaction>) => void;

  handExchanges: HandExchange[];
  addHandExchange: (item: Omit<HandExchange, 'id' | 'date' | 'settledAmount' | 'status'>) => { success: boolean; error?: string };
  settleHandExchange: (id: string, settleAmount: number, notes?: string) => { success: boolean; error?: string };
  deleteHandExchange: (id: string) => void;

  wholesaleOrders: WholesaleOrder[];
  addWholesaleOrder: (order: Omit<WholesaleOrder, 'id' | 'orderNumber' | 'orderDate'>) => WholesaleOrder;
  updateWholesaleOrder: (id: string, updates: Partial<WholesaleOrder>) => void;
  updateWholesaleStatus: (id: string, status: WholesaleOrder['status'], tracking?: string, transporter?: string) => void;
  deleteWholesaleOrder: (id: string) => Promise<{ success: boolean; error?: string }>;

  purchaseOrders: PurchaseOrder[];
  addPurchaseOrder: (po: Omit<PurchaseOrder, 'id' | 'poNumber' | 'orderDate'>) => void;
  updatePurchaseOrder: (id: string, updates: Partial<PurchaseOrder>) => void;
  receivePurchaseOrder: (poId: string) => void;
  deletePurchaseOrder: (id: string) => Promise<{ success: boolean; error?: string }>;

  // Vendor Returns & Debit Notes (RTV)
  vendorReturns: VendorReturn[];
  createVendorReturn: (returnData: Omit<VendorReturn, 'id' | 'returnNumber' | 'debitNoteNumber' | 'date'>) => VendorReturn;
  updateVendorReturnStatus: (id: string, status: VendorReturn['status']) => void;
  deleteVendorReturn: (id: string) => void;

  stockTransfers: StockTransfer[];
  createStockTransfer: (fromLocId: string, toLocId: string, items: { fabricId: string; fabricName: string; quantity: number; unit: any }[], notes?: string) => Promise<{ success: boolean; error?: string }>;
  receiveStockTransfer: (transferId: string) => Promise<{ success: boolean; error?: string }>;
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
  whatsAppCampaigns: WhatsAppCampaign[];
  whatsAppCrmRules: WhatsAppCrmRule[];
  whatsAppOutbox: WhatsAppOfflineOutboxItem[];
  isFlushingWhatsAppOutbox: boolean;
  sendWhatsAppNotification: (
    recipientName: string,
    recipientPhone: string,
    type: WhatsAppNotification['type'],
    message: string,
    referenceId?: string,
    openDirectLink?: boolean
  ) => void;
  sendWhatsAppMessageWithApi: (params: {
    recipientName: string;
    recipientPhone: string;
    type: WhatsAppNotification['type'];
    message: string;
    customerId?: string;
    supplierId?: string;
    referenceId?: string;
    templateKey?: string;
    bypassQuietHours?: boolean;
    openWaLink?: boolean;
  }) => Promise<{ success: boolean; queuedOffline?: boolean; waLinkUrl?: string; error?: string }>;
  launchWhatsAppCampaign: (params: {
    name: string;
    audienceSegment: WhatsAppCampaignAudience;
    targetCity?: string;
    minPurchases?: number;
    customCustomerIds?: string[];
    messageTemplate: string;
    ignoreQuietHours?: boolean;
  }) => Promise<{ success: boolean; campaign?: WhatsAppCampaign; error?: string }>;
  saveWhatsAppCrmRule: (rule: WhatsAppCrmRule) => Promise<boolean>;
  deleteWhatsAppCrmRule: (ruleId: string) => Promise<boolean>;
  runWhatsAppCrmAutomation: (ignoreQuietHours?: boolean) => Promise<{
    success: boolean;
    dispatchedCount: number;
    queuedCount: number;
    skippedCooldownCount: number;
    error?: string;
  }>;
  flushWhatsAppOutbox: () => Promise<{ flushedCount: number; failedCount: number }>;
  saveWhatsAppApiConfig: (params: {
    whatsAppSettings: WhatsAppAutomationSettings;
    secrets?: {
      metaAccessToken?: string;
      twilioAuthToken?: string;
      customWebhookSecret?: string;
    };
    clearSecrets?: {
      metaAccessToken?: boolean;
      twilioAuthToken?: boolean;
      customWebhookSecret?: boolean;
    };
  }) => Promise<{ success: boolean; error?: string }>;
  sendWhatsAppTestMessage: (params: {
    phoneNumber: string;
    messageText: string;
    whatsAppSettings?: Partial<WhatsAppAutomationSettings>;
    secrets?: {
      metaAccessToken?: string;
      twilioAuthToken?: string;
      customWebhookSecret?: string;
    };
  }) => Promise<{ success: boolean; waLinkUrl?: string; error?: string }>;
  deleteWhatsAppNotification: (id: string) => void;
  clearWhatsAppNotifications: () => void;

  // Active terminal state
  cart: CartItem[];
  addToCart: (
    fabric: FabricItem,
    quantity?: number,
    customUnitPrice?: number,
    variantLabel?: string,
    variant?: { id: string; color: string; size: string },
    priceType?: 'retail' | 'wholesale'
  ) => void;
  repriceCartForMode: (mode: 'retail' | 'wholesale') => number;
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
  ) => Promise<{ success: boolean; error?: string }>;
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
  createGoodsReceivedNote: (grn: Omit<GoodsReceivedNote, 'id' | 'grnNumber' | 'date'>) => Promise<GoodsReceivedNote>;

  tailoringOrders: TailoringOrder[];
  addTailoringOrder: (order: Omit<TailoringOrder, 'id' | 'orderNumber' | 'bookingDate'>) => Promise<TailoringOrder>;
  updateTailoringOrderStatus: (id: string, status: TailoringOrderStatus) => void;
  updateTailoringOrder: (id: string, updates: Partial<TailoringOrder>) => void;
  cancelTailoringOrder: (id: string, reason?: string) => void;

  dayClosingReports: DayClosingZReport[];
  dayClosingZReports?: DayClosingZReport[];
  orders?: SaleTransaction[];
  createDayClosingZReport: (report: Omit<DayClosingZReport, 'id' | 'reportNumber' | 'closedDate' | 'closedTime'>) => DayClosingZReport;

  stockTransferNotes: StockTransferNote[];
  addStockTransferNote: (stn: Omit<StockTransferNote, 'id' | 'stnNumber' | 'dispatchDate'>) => StockTransferNote;
  receiveStockTransferNote: (id: string, receivedBy: string) => Promise<{ success: boolean; error?: string }>;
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
  ) => Promise<{ success: boolean; error?: string }>;
  confirmDestinationBranchTransfer: (
    id: string,
    managerName: string,
    inspectionNotes?: string,
    verifiedItems?: { fabricId: string; metersReceived: number }[],
    discrepancies?: StockTransferDiscrepancy[],
    receivingManagerPin?: string
  ) => Promise<{ success: boolean; error?: string }>;

  // Global Navigation & Deep-Linking
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  navigationTarget: NavigationTarget | null;
  navigateTo: (tab: ActiveTab, options?: Omit<NavigationTarget, 'tab'>) => void;
  clearNavigationTarget: () => void;

  // ERP Core Ledger, Stock Ledger, Purchasing, Auth & P2 Extensions
  chartOfAccounts: ChartOfAccount[];
  fiscalPeriods: FiscalPeriod[];
  journalEntries: JournalEntry[];
  journalLines: JournalLine[];
  warehouseLocations: WarehouseLocation[];
  stockBalances: StockBalance[];
  stockMovements: StockMovement[];
  inventoryCostSnapshots: InventoryCostSnapshot[];
  rfqs: RfqRecord[];
  supplierQuotations: SupplierQuotation[];
  supplierInvoices: SupplierInvoice[];
  paymentAllocations: PaymentAllocation[];
  auditEvents: AuditEvent[];
  syncIdempotencyKeys: SyncIdempotencyRecord[];
  pricingRules: PricingRule[];
  storefrontOrders: StorefrontOrder[];
  unifiedPurchaseOrders: InwardPurchaseOrder[];
  loginWithServerVerification: (username: string, password?: string, rememberMe?: boolean) => Promise<{ success: boolean; error?: string }>;
  verifyManagerOverride: (params: {
    usernameOrPin: string;
    action: string;
    branchId?: string;
  }) => Promise<{ authorized: boolean; overrideToken?: string; approverName?: string; error?: string }>;
  postBalancedJournal: (input: CreatePostedJournalInput) => Promise<{ success: boolean; entry?: JournalEntry; error?: string }>;
  closeFiscalPeriod: (periodId: string) => Promise<{ success: boolean; error?: string }>;
  reconcileArApWithGl: () => SubledgerReconciliationReport;
  verifyErpMigration: () => ReturnType<typeof verifyErpMigrationIntegrity>;
  runFullIntegrityCheck: () => Promise<ErpIntegrityReport>;
  getTrialBalanceReport: (branchId?: string) => TrialBalanceRow[];
  getGlIncomeStatement: (fromDate?: string, toDate?: string, branchId?: string) => IncomeStatementReport;
  getGlBalanceSheet: (asOfDate?: string, branchId?: string) => BalanceSheetReport;
  explainSkuStock: (fabricId: string, branchId?: string) => ReturnType<typeof explainSkuStockBalance>;
  getBranchSkuStockSummary: (fabricId: string, branchId?: string) => ReturnType<typeof getBranchStockSummary>;
  adjustStockWithLedger: (params: {
    fabricId: string;
    variantId?: string;
    branchId?: string;
    warehouseLocationId?: string;
    deltaQty: number;
    unitCost?: number;
    movementType: StockMovementType;
    reason: string;
    allowNegativeOverride?: boolean;
    overrideToken?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  addRfq: (rfq: Omit<RfqRecord, 'id' | 'rfqNumber'>) => RfqRecord;
  addSupplierQuotation: (quote: Omit<SupplierQuotation, 'id' | 'quotationNumber'>) => SupplierQuotation;
  convertQuotationToPo: (quotationId: string) => InwardPurchaseOrder | null;
  postSupplierInvoice: (params: {
    invoiceInput: Omit<SupplierInvoice, 'id' | 'invoiceNumber' | 'threeWayMatchStatus' | 'matchVarianceAmount' | 'createdAt' | 'createdBy' | 'journalEntryId'>;
    approveOverride?: boolean;
    overrideToken?: string;
  }) => Promise<{ invoice?: SupplierInvoice; success: boolean; error?: string }>;
  addPricingRule: (rule: Omit<PricingRule, 'id'>) => PricingRule;
  togglePricingRule: (id: string) => void;
  createStorefrontOrder: (params: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    deliveryAddress?: string;
    branchId: string;
    paymentMethod: StorefrontOrder['paymentMethod'];
    items: Array<{ fabric: FabricItem; variantId?: string; quantity: number; unitPrice?: number }>;
  }) => StorefrontOrder;
  updateStorefrontOrderStatus: (id: string, status: StorefrontOrder['status']) => void;
  getReplenishmentSuggestions: (branchId?: string) => ReplenishmentSuggestion[];
  evaluateCartLinePricing: (
    fabric: FabricItem,
    quantity: number,
    baseUnitPrice: number,
    branchId?: string
  ) => ReturnType<typeof evaluatePromotionalPricing>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    try {
      const savedTab = localStorage.getItem('textile_active_tab');
      if (savedTab && savedTab !== '[object Object]' && /^[a-z0-9_]+$/i.test(savedTab)) {
        return savedTab as ActiveTab;
      }
    } catch {}
    return 'pos';
  });

  const setActiveTab = (tab: ActiveTab) => {
    const resolvedTab: ActiveTab =
      typeof tab === 'string' && tab.trim() && String(tab) !== '[object Object]'
        ? (tab as ActiveTab)
        : tab && typeof tab === 'object' && typeof (tab as any).tab === 'string'
        ? ((tab as any).tab as ActiveTab)
        : 'dashboard';
    setActiveTabState(resolvedTab);
    try {
      localStorage.setItem('textile_active_tab', resolvedTab);
    } catch {}
  };

  const [navigationTarget, setNavigationTarget] = useState<NavigationTarget | null>(null);

  const navigateTo = (tab: ActiveTab | NavigationTarget, options?: Omit<NavigationTarget, 'tab'>) => {
    if (tab && typeof tab === 'object' && 'tab' in tab) {
      const targetTab = (tab.tab || 'dashboard') as ActiveTab;
      setActiveTab(targetTab);
      setNavigationTarget({ timestamp: Date.now(), ...tab, tab: targetTab });
      return;
    }
    const targetTab = (typeof tab === 'string' ? tab : 'dashboard') as ActiveTab;
    setActiveTab(targetTab);
    if (options) {
      setNavigationTarget({ tab: targetTab, timestamp: Date.now(), ...options });
    } else {
      setNavigationTarget(null);
    }
  };

  const clearNavigationTarget = () => {
    setNavigationTarget(null);
  };

  const [serverCapabilities, setServerCapabilities] = useState<SystemCapabilities | null>(null);
  const [capabilitiesChecked, setCapabilitiesChecked] = useState<boolean>(false);
  const [capabilitiesError, setCapabilitiesError] = useState<string | null>(null);
  const isServerBackendReady =
    capabilitiesChecked &&
    Boolean(serverCapabilities) &&
    !serverCapabilities?.setupRequired &&
    !serverCapabilities?.conflict &&
    Boolean(serverCapabilities?.effectiveAuthoritativeBackend);

  const [locations, setLocations] = useState<Location[]>(() => {
    const saved = localStorage.getItem('textile_locations');
    return saved ? JSON.parse(saved) : INITIAL_LOCATIONS;
  });

  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => {
    const saved = localStorage.getItem('textile_settings');
    if (!saved) return INITIAL_STORE_SETTINGS;
    try {
      const parsed = JSON.parse(saved);
      return sanitizeStoreSettingsForClientStorage({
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
        whatsAppSettings: {
          ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
          ...(parsed.whatsAppSettings || {}),
          templates: {
            ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates,
            ...(parsed.whatsAppSettings?.templates || {}),
          },
        },
      });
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
  const [lastAutoSyncTime, setLastAutoSyncTime] = useState<string | null>(null);
  const [lastAutoSyncStatus, setLastAutoSyncStatus] = useState<string | null>(null);
  const [isAutoSyncing, setIsAutoSyncing] = useState<boolean>(false);

  const reportRemoteSyncFailure = (operation: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err || 'Remote persistence failed');
    console.error(`[ERP Remote Sync Error] ${operation}:`, msg);
    setCloudDbSyncState('error');
  };

  const ensureRemoteWrite = (
    operation: string,
    promise: Promise<boolean | string | null | undefined | void>,
    onFailure?: () => void
  ) => {
    promise
      .then((res) => {
        if (res === false) {
          reportRemoteSyncFailure(operation, 'Authoritative server or database rejected write.');
          onFailure?.();
        }
      })
      .catch((err) => {
        reportRemoteSyncFailure(operation, err);
        onFailure?.();
      });
  };

  const [staffUsers, setStaffUsers] = useState<StaffUser[]>(() => {
    const saved = localStorage.getItem('textile_staff_users');
    if (!saved) return stripStaffCredentialsForClientState(INITIAL_STAFF_USERS);
    try {
      const parsed: StaffUser[] = JSON.parse(saved);
      const existingIds = new Set(parsed.map((u) => u.id));
      const missingInitial = INITIAL_STAFF_USERS.filter((u) => !existingIds.has(u.id));
      const combined = missingInitial.length > 0 ? [...parsed, ...missingInitial] : parsed;
      // Synchronously cache any legacy plaintext seeds before stripping from client state
      void migrateAndStripLegacyStaffCredentials(combined);
      return stripStaffCredentialsForClientState(combined);
    } catch {
      return stripStaffCredentialsForClientState(INITIAL_STAFF_USERS);
    }
  });

  useEffect(() => {
    void migrateAndStripLegacyStaffCredentials(INITIAL_STAFF_USERS);
  }, []);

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
      if (saved !== 'true' || !savedUserId) return false;
      const now = Date.now();
      const rememberMe = localStorage.getItem('textile_session_remember_me') === 'true';
      const expiresAtRaw = Number(localStorage.getItem('textile_session_expires_at') || 0);
      const lastActivityRaw = Number(
        localStorage.getItem('textile_session_last_activity') ||
          localStorage.getItem('textile_session_timestamp') ||
          0
      );
      const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
      const expiredByAbsolute = expiresAtRaw > 0 && now > expiresAtRaw;
      const expiredByIdle = !rememberMe && lastActivityRaw > 0 && now - lastActivityRaw > FIVE_HOURS_MS;
      if (expiredByAbsolute || expiredByIdle) {
        localStorage.setItem('textile_auth_status', 'false');
        localStorage.removeItem('textile_current_user_id');
        localStorage.removeItem('textile_session_timestamp');
        localStorage.removeItem('textile_session_last_activity');
        localStorage.removeItem('textile_session_expires_at');
        localStorage.removeItem('textile_session_remember_me');
        try {
          sessionStorage.setItem(
            'textile_session_expired_notice',
            expiredByIdle
              ? 'Your session expired after 5 hours of inactivity. Please sign in again.'
              : 'Your 30-day session has expired. Please sign in again.'
          );
        } catch {}
        return false;
      }
      return true;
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

  const tombstoneStateRef = useRef<TombstoneState>(loadTombstoneStateFromStorage());
  const persistTombstones = (next: TombstoneState) => {
    tombstoneStateRef.current = next;
    saveTombstoneStateToLocalStorage(next);
    if (isIndexedDBSupported()) {
      idbSet(STORES.KEYVAL, TOMBSTONES_STORAGE_KEY, next);
    }
  };
  const markEntitiesDeleted = (
    entity: TombstoneEntity,
    entries: Array<{ id: string; supplierName?: string }>,
    queueCloudDelete = true
  ) => {
    const next = markDeletedIds(tombstoneStateRef.current, entity, entries, queueCloudDelete);
    persistTombstones(next);
    return next;
  };

  const [fabrics, setFabrics] = useState<FabricItem[]>(() => {
    try {
      const saved = localStorage.getItem('textile_fabrics');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return filterOutDeletedItems(parsed, 'fabrics', tombstoneStateRef.current);
        }
      }
    } catch {}
    return filterOutDeletedItems(INITIAL_FABRICS, 'fabrics', tombstoneStateRef.current);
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
  const customersRef = useRef<Customer[]>(customers);
  customersRef.current = customers;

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
  const chequesRef = useRef<ChequeRecord[]>(cheques);
  chequesRef.current = cheques;

  const [supplierPaymentReminders, setSupplierPaymentReminders] = useState<SupplierPaymentReminder[]>(() => {
    const saved = localStorage.getItem('textile_supplier_reminders');
    return saved ? JSON.parse(saved) : INITIAL_SUPPLIER_REMINDERS;
  });

  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>(() => {
    const saved = localStorage.getItem('textile_cash_tx');
    return saved ? JSON.parse(saved) : INITIAL_CASH_TRANSACTIONS;
  });
  const cashTransactionsRef = useRef<CashTransaction[]>(cashTransactions);
  const inFlightCashTxKeysRef = useRef<Set<string>>(new Set());
  const inFlightChequeIdsRef = useRef<Set<string>>(new Set());
  const inFlightCustPayKeysRef = useRef<Set<string>>(new Set());
  const inFlightSuppPayKeysRef = useRef<Set<string>>(new Set());
  cashTransactionsRef.current = cashTransactions;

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
          return parsed
            .filter((w: any) => w && w.id !== 'wa_01' && w.id !== 'wa_02' && w.id !== 'wa_03')
            .map(normalizeWhatsAppNotification);
        }
      }
    } catch {}
    return (INITIAL_WHATSAPP_LOGS || []).filter(
      (w) => w && w.id !== 'wa_01' && w.id !== 'wa_02' && w.id !== 'wa_03'
    );
  });

  const [whatsAppCampaigns, setWhatsAppCampaigns] = useState<WhatsAppCampaign[]>(() => {
    try {
      const saved = localStorage.getItem(WHATSAPP_CAMPAIGNS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.map(normalizeWhatsAppCampaign);
      }
    } catch {}
    return [];
  });

  const [whatsAppCrmRules, setWhatsAppCrmRules] = useState<WhatsAppCrmRule[]>(() => {
    try {
      const saved = localStorage.getItem(WHATSAPP_CRM_RULES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(normalizeWhatsAppCrmRule);
      }
    } catch {}
    return INITIAL_WHATSAPP_CRM_RULES;
  });

  const [whatsAppOutbox, setWhatsAppOutbox] = useState<WhatsAppOfflineOutboxItem[]>(() => loadWhatsAppOutbox());
  const whatsAppOutboxRef = useRef<WhatsAppOfflineOutboxItem[]>(whatsAppOutbox);
  whatsAppOutboxRef.current = whatsAppOutbox;
  const [isFlushingWhatsAppOutbox, setIsFlushingWhatsAppOutbox] = useState<boolean>(false);

  // Suppliers & Bank Accounts
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => {
    try {
      const saved = localStorage.getItem('textile_suppliers');
      const base = saved ? JSON.parse(saved) : INITIAL_SUPPLIERS;
      return Array.isArray(base)
        ? filterOutDeletedItems(base, 'suppliers', tombstoneStateRef.current)
        : INITIAL_SUPPLIERS;
    } catch {
      return filterOutDeletedItems(INITIAL_SUPPLIERS, 'suppliers', tombstoneStateRef.current);
    }
  });
  const suppliersRef = useRef<Supplier[]>(suppliers);
  suppliersRef.current = suppliers;

  const [supplierTransactions, setSupplierTransactions] = useState<SupplierTransaction[]>(() => {
    try {
      const saved = localStorage.getItem('textile_supplier_transactions');
      const base = saved ? JSON.parse(saved) : INITIAL_SUPPLIER_TRANSACTIONS;
      return Array.isArray(base)
        ? filterOutDeletedItems(base, 'supplierTransactions', tombstoneStateRef.current)
        : INITIAL_SUPPLIER_TRANSACTIONS;
    } catch {
      return filterOutDeletedItems(INITIAL_SUPPLIER_TRANSACTIONS, 'supplierTransactions', tombstoneStateRef.current);
    }
  });
  const supplierTransactionsRef = useRef<SupplierTransaction[]>(supplierTransactions);
  supplierTransactionsRef.current = supplierTransactions;

  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => {
    const saved = localStorage.getItem('textile_bank_accounts');
    return saved ? JSON.parse(saved) : INITIAL_BANK_ACCOUNTS;
  });
  const bankAccountsRef = useRef<BankAccount[]>(bankAccounts);
  bankAccountsRef.current = bankAccounts;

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
  const shiftsRef = useRef<PosShift[]>(shifts);
  shiftsRef.current = shifts;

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

  // Unified Persistent System Alerts Database (Security, Float Discrepancies & Operational Alerts)
  const [systemAlerts, setSystemAlerts] = useState<SystemAlertRecord[]>(() => {
    try {
      const saved = localStorage.getItem('textile_system_alerts');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const systemAlertsRef = useRef<SystemAlertRecord[]>(systemAlerts);
  systemAlertsRef.current = systemAlerts;

  useEffect(() => {
    safeLocalStorageSet('textile_system_alerts', JSON.stringify(systemAlerts));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_system_alerts', systemAlerts);
    }
  }, [systemAlerts]);

  // Local Alert Resolution/Clearing Ledger (persisted in both LocalStorage & IndexedDB so all roles retain cleared/resolved state reliably)
  const [localAlertLedger, setLocalAlertLedger] = useState<{
    acknowledgedSecurity: string[];
    resolvedSecurity: string[];
    clearedSecurity: string[];
    resolvedOperational: string[];
    clearedOperational: string[];
    resolvedFloat: string[];
    clearedFloat: string[];
  }>(() => {
    try {
      const saved = localStorage.getItem('textile_local_alert_ledger');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          acknowledgedSecurity: Array.isArray(parsed.acknowledgedSecurity) ? parsed.acknowledgedSecurity : [],
          resolvedSecurity: Array.isArray(parsed.resolvedSecurity) ? parsed.resolvedSecurity : [],
          clearedSecurity: Array.isArray(parsed.clearedSecurity) ? parsed.clearedSecurity : [],
          resolvedOperational: Array.isArray(parsed.resolvedOperational) ? parsed.resolvedOperational : [],
          clearedOperational: Array.isArray(parsed.clearedOperational) ? parsed.clearedOperational : [],
          resolvedFloat: Array.isArray(parsed.resolvedFloat) ? parsed.resolvedFloat : [],
          clearedFloat: Array.isArray(parsed.clearedFloat) ? parsed.clearedFloat : [],
        };
      }
    } catch {}
    return {
      acknowledgedSecurity: [],
      resolvedSecurity: [],
      clearedSecurity: [],
      resolvedOperational: [],
      clearedOperational: [],
      resolvedFloat: [],
      clearedFloat: [],
    };
  });

  useEffect(() => {
    safeLocalStorageSet('textile_local_alert_ledger', JSON.stringify(localAlertLedger));
    if (isIdbHydratedRef.current) {
      idbSet(STORES.KEYVAL, 'textile_local_alert_ledger', localAlertLedger);
    }
  }, [localAlertLedger]);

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
  const customerCreditAccountsRef = useRef<CustomerCreditAccount[]>(customerCreditAccounts);
  customerCreditAccountsRef.current = customerCreditAccounts;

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

  // -------------------------------------------------------------
  // ERP Core States: GL, Warehouse Hierarchy, Stock Ledger, Purchasing, Audit, P2
  // -------------------------------------------------------------
  const safeParseErpArray = <T,>(key: string, fallback: () => T[]): T[] => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return fallback();
  };

  const [chartOfAccounts, setChartOfAccounts] = useState<ChartOfAccount[]>(() =>
    safeParseErpArray('textile_erp_coa', buildDefaultChartOfAccounts)
  );
  const chartOfAccountsRef = useRef<ChartOfAccount[]>(chartOfAccounts);
  chartOfAccountsRef.current = chartOfAccounts;

  const [fiscalPeriods, setFiscalPeriods] = useState<FiscalPeriod[]>(() =>
    safeParseErpArray('textile_erp_fiscal_periods', () => [buildDefaultFiscalPeriod()])
  );
  const fiscalPeriodsRef = useRef<FiscalPeriod[]>(fiscalPeriods);
  fiscalPeriodsRef.current = fiscalPeriods;

  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>(() =>
    safeParseErpArray('textile_erp_journal_entries', () => [])
  );
  const journalEntriesRef = useRef<JournalEntry[]>(journalEntries);
  journalEntriesRef.current = journalEntries;

  const [journalLines, setJournalLines] = useState<JournalLine[]>(() =>
    safeParseErpArray('textile_erp_journal_lines', () => [])
  );
  const journalLinesRef = useRef<JournalLine[]>(journalLines);
  journalLinesRef.current = journalLines;

  const [warehouseLocations, setWarehouseLocations] = useState<WarehouseLocation[]>(() =>
    safeParseErpArray('textile_erp_warehouses', () =>
      buildDefaultWarehouseHierarchy(storeSettings.businessName || 'RAZT Enterprise', locations)
    )
  );
  const warehouseLocationsRef = useRef<WarehouseLocation[]>(warehouseLocations);
  warehouseLocationsRef.current = warehouseLocations;

  const [stockBalances, setStockBalances] = useState<StockBalance[]>(() =>
    safeParseErpArray('textile_erp_stock_balances', () => [])
  );
  const stockBalancesRef = useRef<StockBalance[]>(stockBalances);
  stockBalancesRef.current = stockBalances;

  const [stockMovements, setStockMovements] = useState<StockMovement[]>(() =>
    safeParseErpArray('textile_erp_stock_movements', () => [])
  );
  const stockMovementsRef = useRef<StockMovement[]>(stockMovements);
  stockMovementsRef.current = stockMovements;

  const [inventoryCostSnapshots, setInventoryCostSnapshots] = useState<InventoryCostSnapshot[]>(() =>
    safeParseErpArray('textile_erp_cost_snapshots', () => [])
  );
  const inventoryCostSnapshotsRef = useRef<InventoryCostSnapshot[]>(inventoryCostSnapshots);
  inventoryCostSnapshotsRef.current = inventoryCostSnapshots;

  const [rfqs, setRfqs] = useState<RfqRecord[]>(() =>
    safeParseErpArray('textile_erp_rfqs', () => [])
  );
  const [supplierQuotations, setSupplierQuotations] = useState<SupplierQuotation[]>(() =>
    safeParseErpArray('textile_erp_supplier_quotations', () => [])
  );
  const [supplierInvoices, setSupplierInvoices] = useState<SupplierInvoice[]>(() =>
    safeParseErpArray('textile_erp_supplier_invoices', () => [])
  );
  const supplierInvoicesRef = useRef<SupplierInvoice[]>(supplierInvoices);
  supplierInvoicesRef.current = supplierInvoices;

  const [paymentAllocations, setPaymentAllocations] = useState<PaymentAllocation[]>(() =>
    safeParseErpArray('textile_erp_payment_allocations', () => [])
  );
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>(() =>
    safeParseErpArray('textile_erp_audit_events', () => [])
  );
  const auditEventsRef = useRef<AuditEvent[]>(auditEvents);
  auditEventsRef.current = auditEvents;

  const [syncIdempotencyKeys, setSyncIdempotencyKeys] = useState<SyncIdempotencyRecord[]>(() =>
    safeParseErpArray('textile_erp_sync_idempotency', () => [])
  );
  const syncIdempotencyKeysRef = useRef<SyncIdempotencyRecord[]>(syncIdempotencyKeys);
  syncIdempotencyKeysRef.current = syncIdempotencyKeys;

  const [pricingRules, setPricingRules] = useState<PricingRule[]>(() =>
    safeParseErpArray('textile_erp_pricing_rules', () => [])
  );
  const [storefrontOrders, setStorefrontOrders] = useState<StorefrontOrder[]>(() =>
    safeParseErpArray('textile_erp_storefront_orders', () => [])
  );

  // Persist ERP state slices safely to localStorage & IndexedDB
  useEffect(() => { safeLocalStorageSet('textile_erp_coa', JSON.stringify(chartOfAccounts)); }, [chartOfAccounts]);
  useEffect(() => { safeLocalStorageSet('textile_erp_fiscal_periods', JSON.stringify(fiscalPeriods)); }, [fiscalPeriods]);
  useEffect(() => { safeLocalStorageSet('textile_erp_journal_entries', JSON.stringify(journalEntries)); }, [journalEntries]);
  useEffect(() => { safeLocalStorageSet('textile_erp_journal_lines', JSON.stringify(journalLines)); }, [journalLines]);
  useEffect(() => { safeLocalStorageSet('textile_erp_warehouses', JSON.stringify(warehouseLocations)); }, [warehouseLocations]);
  useEffect(() => { safeLocalStorageSet('textile_erp_stock_balances', JSON.stringify(stockBalances)); }, [stockBalances]);
  useEffect(() => { safeLocalStorageSet('textile_erp_stock_movements', JSON.stringify(stockMovements)); }, [stockMovements]);
  useEffect(() => { safeLocalStorageSet('textile_erp_cost_snapshots', JSON.stringify(inventoryCostSnapshots)); }, [inventoryCostSnapshots]);
  useEffect(() => { safeLocalStorageSet('textile_erp_rfqs', JSON.stringify(rfqs)); }, [rfqs]);
  useEffect(() => { safeLocalStorageSet('textile_erp_supplier_quotations', JSON.stringify(supplierQuotations)); }, [supplierQuotations]);
  useEffect(() => { safeLocalStorageSet('textile_erp_supplier_invoices', JSON.stringify(supplierInvoices)); }, [supplierInvoices]);
  useEffect(() => { safeLocalStorageSet('textile_erp_payment_allocations', JSON.stringify(paymentAllocations)); }, [paymentAllocations]);
  useEffect(() => { safeLocalStorageSet('textile_erp_audit_events', JSON.stringify(auditEvents)); }, [auditEvents]);
  useEffect(() => { safeLocalStorageSet('textile_erp_sync_idempotency', JSON.stringify(syncIdempotencyKeys)); }, [syncIdempotencyKeys]);
  useEffect(() => { safeLocalStorageSet('textile_erp_pricing_rules', JSON.stringify(pricingRules)); }, [pricingRules]);
  useEffect(() => { safeLocalStorageSet('textile_erp_storefront_orders', JSON.stringify(storefrontOrders)); }, [storefrontOrders]);

  // Idempotent non-destructive backfill for existing historical transactions/inventory on boot
  const hasRunErpBackfillRef = useRef(false);
  useEffect(() => {
    if (hasRunErpBackfillRef.current) return;
    hasRunErpBackfillRef.current = true;
    const backfill = buildNonDestructiveErpBackfill({
      storeSettings,
      locations,
      fabrics,
      bankAccounts,
      cashTransactions,
      creditAccounts: customerCreditAccounts,
      suppliers,
      existingCoa: chartOfAccountsRef.current,
      existingPeriods: fiscalPeriodsRef.current,
      existingWarehouses: warehouseLocationsRef.current,
      existingBalances: stockBalancesRef.current,
      existingMovements: stockMovementsRef.current,
      existingJournalEntries: journalEntriesRef.current,
      existingJournalLines: journalLinesRef.current,
    });
    if (backfill.chartOfAccounts.length > chartOfAccountsRef.current.length) setChartOfAccounts(backfill.chartOfAccounts);
    if (backfill.fiscalPeriods.length > fiscalPeriodsRef.current.length) setFiscalPeriods(backfill.fiscalPeriods);
    if (backfill.warehouseLocations.length > warehouseLocationsRef.current.length) setWarehouseLocations(backfill.warehouseLocations);
    if (backfill.stockBalances.length > stockBalancesRef.current.length) setStockBalances(backfill.stockBalances);
    if (backfill.stockMovements.length > stockMovementsRef.current.length) setStockMovements(backfill.stockMovements);
    if (backfill.journalEntries.length > journalEntriesRef.current.length) setJournalEntries(backfill.journalEntries);
    if (backfill.journalLines.length > journalLinesRef.current.length) setJournalLines(backfill.journalLines);
  }, [locations.length, fabrics.length, sales.length]);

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
      const fullQueue = await getAllOfflineQueue();
      const erpSnap = getErpSnapshot();
      const applyServerDeltaToLocal = (delta?: ErpMutationDelta) => {
        if (!delta) return;
        commitErpDelta(delta, { skipRemoteSync: true });
        if (delta.newBalances && delta.newBalances.length > 0) {
          const touchedFabIds = new Set(delta.newBalances.map((b) => b.fabricId));
          setFabrics((prev) =>
            projectFabricStockFromBalances(prev, touchedFabIds, stockBalancesRef.current, delta.newBalances).nextFabrics
          );
        }
      };

      const handlers = buildAuthoritativeOfflineSyncHandlers({
        erpSnap,
        allowNegativeStock: Boolean(storeSettingsRef.current?.featureModules?.negativeStockAllowed),
        operationalLocationId,
        actorName: currentUser?.name || 'System',
        applyServerDeltaToLocal,
      });

      const result = await processTransactionalOfflineQueue({
        queue: fullQueue,
        existingIdempotencyRecords: syncIdempotencyKeysRef.current,
        handlers,
      });

      await saveOfflineQueueState(result.updatedQueue);
      if (result.newIdempotencyRecords.length > 0) {
        setSyncIdempotencyKeys((prev) => {
          const merged = [...result.newIdempotencyRecords, ...prev].slice(0, 2000);
          syncIdempotencyKeysRef.current = merged;
          return merged;
        });
        if (!isMySqlActive() && !isFirestoreActive()) {
          ensureRemoteWrite('syncIdempotencyKeys.bulkSave', bulkSaveErpRecords('syncIdempotencyKeys', result.newIdempotencyRecords, 'idempotencyKey'));
        }
      }

      synced = result.appliedCount + result.duplicateCount;
      failed = result.failedCount + result.conflictCount;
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
  const isOnlineRef = useRef<boolean>(isOnline);
  isOnlineRef.current = isOnline;
  const flushWhatsAppOutboxRef = useRef<() => Promise<any>>(async () => ({ flushedCount: 0, failedCount: 0 }));

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      isOnlineRef.current = true;
      syncOfflineQueue();
      if (storeSettingsRef.current?.whatsAppSettings?.autoRetryOfflineOnReconnect !== false) {
        void flushWhatsAppOutboxRef.current();
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      isOnlineRef.current = false;
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const purgeCachedClientDatabaseData = useCallback(() => {
    resetFirebaseClientState();
    try {
      const keysToClear: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith('textile_')) {
          keysToClear.push(k);
        }
      }
      keysToClear.forEach((k) => localStorage.removeItem(k));
    } catch {}
    if (isIndexedDBSupported()) {
      void idbClear(STORES.KEYVAL);
    }
    setFabrics([]);
    setSales([]);
    setCustomers([]);
    setSuppliers([]);
    setSupplierTransactions([]);
    setVendorReturns([]);
    setShifts([]);
    setCurrentShiftId(null);
    setCashTransactions([]);
    setCheques([]);
    setHandExchanges([]);
    setWholesaleOrders([]);
    setPurchaseOrders([]);
    setStockTransfers([]);
    setBankAccounts([]);
    setReturns([]);
    setReturnVouchers([]);
    setInterBranchSettlements([]);
    setFloatDiscrepancyAlerts([]);
    setSystemAlerts([]);
    setBranchChats([]);
    setStorefrontSessions([]);
    setActivityLogs([]);
    setWhatsAppNotifications([]);
    setWhatsAppCampaigns([]);
    setWhatsAppCrmRules(INITIAL_WHATSAPP_CRM_RULES);
    setWhatsAppOutbox([]);
    saveWhatsAppOutbox([]);
    setFabricRemnants([]);
    setCustomerCreditAccounts([]);
    setCustomerCreditTxs([]);
    setInwardPurchaseOrders([]);
    setGoodsReceivedNotes([]);
    setTailoringOrders([]);
    setDayClosingReports([]);
    setStockTransferNotes([]);
    setSupplierPaymentReminders([]);
    setIsAuthenticated(false);
    setLocations(INITIAL_LOCATIONS);
    setStaffUsers(stripStaffCredentialsForClientState(INITIAL_STAFF_USERS));
    setStoreSettings(INITIAL_STORE_SETTINGS);
  }, []);

  const refreshServerCapabilities = useCallback(async (): Promise<SystemCapabilities | null> => {
    const caps = await fetchSystemCapabilities(true);
    if (!caps) {
      setCapabilitiesError(
        getLastCapabilitiesError() || 'Unable to verify server database configuration.'
      );
      setCapabilitiesChecked(true);
      return null;
    }
    setCapabilitiesError(null);
    setServerCapabilities(caps);
    if (caps.setupRequired) {
      purgeCachedClientDatabaseData();
    } else if (caps.effectiveAuthoritativeBackend) {
      setActiveDatabaseProvider(caps.effectiveAuthoritativeBackend);
      if (caps.effectiveAuthoritativeBackend === 'firestore') {
        await initializeFirebaseFromServer(true);
      } else {
        resetFirebaseClientState();
      }
      setStoreSettings((prev) => {
        if (prev?.databaseConfig?.activeProvider === caps.effectiveAuthoritativeBackend) {
          return prev;
        }
        return sanitizeStoreSettingsForClientStorage({
          ...prev,
          databaseConfig: {
            ...(prev.databaseConfig || INITIAL_STORE_SETTINGS.databaseConfig),
            activeProvider: caps.effectiveAuthoritativeBackend!,
          },
        });
      });
    }
    setCapabilitiesChecked(true);
    return caps;
  }, [purgeCachedClientDatabaseData]);

  useEffect(() => {
    void refreshServerCapabilities();
  }, [refreshServerCapabilities]);

  // Run initial migration and storage inspection only once an authoritative backend is active
  useEffect(() => {
    if (!isServerBackendReady) return;
    migrateLocalStorageToIndexedDB().then((res) => {
      if (res.migratedKeys.length > 0) {
        console.log(`[IndexedDB] Auto-migrated ${res.migratedKeys.length} collections to IndexedDB.`);
      }
      refreshStorageEstimate();
      refreshOfflineQueue();
    });
  }, [isServerBackendReady]);

  const isIdbHydratedRef = useRef<boolean>(false);

  // Hydrate larger collections and settings from IndexedDB only once an authoritative backend is active
  useEffect(() => {
    if (!isServerBackendReady) return;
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
        idbGet<SystemAlertRecord[]>(STORES.KEYVAL, 'textile_system_alerts'),
        idbGet<any>(STORES.KEYVAL, 'textile_local_alert_ledger'),
        idbGet<any>(STORES.KEYVAL, TOMBSTONES_STORAGE_KEY),
      ])
        .then(([idbSales, idbFabrics, idbCustomers, idbSettings, idbLocations, idbSuppliers, idbSupplierTxs, idbVendorReturns, idbSystemAlerts, idbAlertLedger, idbTombstones]) => {
          if (idbTombstones && typeof idbTombstones === 'object') {
            const mergedTombstones = mergeTombstoneStates(
              tombstoneStateRef.current,
              normalizeTombstoneState(idbTombstones)
            );
            tombstoneStateRef.current = mergedTombstones;
            saveTombstoneStateToLocalStorage(mergedTombstones);
          }
          const deletedFabricSet = getDeletedIdSet(tombstoneStateRef.current, 'fabrics');
          const deletedSupplierSet = getDeletedIdSet(tombstoneStateRef.current, 'suppliers');
          const deletedSupplierTxSet = getDeletedIdSet(tombstoneStateRef.current, 'supplierTransactions');

          if (idbSales && Array.isArray(idbSales) && idbSales.length > sales.length) {
            setSales(idbSales);
          }
          if (idbFabrics && Array.isArray(idbFabrics) && idbFabrics.length > 0) {
            setFabrics((prev) => {
              const hasLsFabrics = Boolean(localStorage.getItem('textile_fabrics'));
              if (!hasLsFabrics || idbFabrics.length >= prev.length) {
                return mergeAndDedupeFabrics(
                  idbFabrics,
                  prev.length > INITIAL_FABRICS.length ? prev : [],
                  deletedFabricSet
                ).merged;
              }
              return mergeAndDedupeFabrics(prev, idbFabrics, deletedFabricSet).merged;
            });
          } else if (deletedFabricSet.size > 0) {
            setFabrics((prev) => prev.filter((f) => f && f.id && !deletedFabricSet.has(f.id)));
          }
          if (idbCustomers && Array.isArray(idbCustomers) && idbCustomers.length > customers.length) {
            setCustomers(idbCustomers);
          }
          if (idbSuppliers && Array.isArray(idbSuppliers) && idbSuppliers.length > 0) {
            setSuppliers((prev) => {
              const map = new Map<string, Supplier>();
              prev.forEach((s) => {
                if (s && s.id && !deletedSupplierSet.has(s.id)) map.set(s.id, s);
              });
              idbSuppliers.forEach((s) => {
                if (s && s.id && !deletedSupplierSet.has(s.id) && !map.has(s.id)) {
                  map.set(s.id, s);
                }
              });
              return Array.from(map.values());
            });
          } else if (deletedSupplierSet.size > 0) {
            setSuppliers((prev) => prev.filter((s) => s && s.id && !deletedSupplierSet.has(s.id)));
          }
          if (idbSupplierTxs && Array.isArray(idbSupplierTxs) && idbSupplierTxs.length > 0) {
            setSupplierTransactions((prev) => {
              const hasLsTxs = Boolean(localStorage.getItem('textile_supplier_transactions'));
              const map = new Map<string, SupplierTransaction>();
              const base = !hasLsTxs || idbSupplierTxs.length >= prev.length ? idbSupplierTxs : prev;
              const secondary = base === idbSupplierTxs ? prev : idbSupplierTxs;
              base.forEach((t) => {
                if (t && t.id && !deletedSupplierTxSet.has(t.id)) map.set(t.id, t);
              });
              secondary.forEach((t) => {
                if (t && t.id && !deletedSupplierTxSet.has(t.id) && !map.has(t.id)) map.set(t.id, t);
              });
              return Array.from(map.values());
            });
          } else if (deletedSupplierTxSet.size > 0) {
            setSupplierTransactions((prev) => prev.filter((t) => t && t.id && !deletedSupplierTxSet.has(t.id)));
          }
          if (idbVendorReturns && Array.isArray(idbVendorReturns) && idbVendorReturns.length > vendorReturns.length) {
            setVendorReturns(idbVendorReturns);
          }
          if (idbSystemAlerts && Array.isArray(idbSystemAlerts) && idbSystemAlerts.length > 0) {
            setSystemAlerts((prev) => {
              const map = new Map<string, SystemAlertRecord>();
              idbSystemAlerts.forEach((a) => {
                if (a && a.id) map.set(a.id, a);
              });
              prev.forEach((a) => {
                if (!a || !a.id) return;
                const existing = map.get(a.id);
                if (!existing || new Date(a.updatedAt || 0).getTime() >= new Date(existing.updatedAt || 0).getTime()) {
                  map.set(a.id, a);
                }
              });
              return Array.from(map.values()).sort(
                (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
              );
            });
          }
          if (idbAlertLedger && typeof idbAlertLedger === 'object') {
            setLocalAlertLedger((prev) => ({
              acknowledgedSecurity: Array.from(new Set([...prev.acknowledgedSecurity, ...(Array.isArray(idbAlertLedger.acknowledgedSecurity) ? idbAlertLedger.acknowledgedSecurity : [])])).slice(0, 2000),
              resolvedSecurity: Array.from(new Set([...prev.resolvedSecurity, ...(Array.isArray(idbAlertLedger.resolvedSecurity) ? idbAlertLedger.resolvedSecurity : [])])).slice(0, 2000),
              clearedSecurity: Array.from(new Set([...prev.clearedSecurity, ...(Array.isArray(idbAlertLedger.clearedSecurity) ? idbAlertLedger.clearedSecurity : [])])).slice(0, 2000),
              resolvedOperational: Array.from(new Set([...prev.resolvedOperational, ...(Array.isArray(idbAlertLedger.resolvedOperational) ? idbAlertLedger.resolvedOperational : [])])).slice(0, 2000),
              clearedOperational: Array.from(new Set([...prev.clearedOperational, ...(Array.isArray(idbAlertLedger.clearedOperational) ? idbAlertLedger.clearedOperational : [])])).slice(0, 2000),
              resolvedFloat: Array.from(new Set([...prev.resolvedFloat, ...(Array.isArray(idbAlertLedger.resolvedFloat) ? idbAlertLedger.resolvedFloat : [])])).slice(0, 2000),
              clearedFloat: Array.from(new Set([...prev.clearedFloat, ...(Array.isArray(idbAlertLedger.clearedFloat) ? idbAlertLedger.clearedFloat : [])])).slice(0, 2000),
            }));
          }
          if (idbSettings && typeof idbSettings === 'object') {
            setStoreSettings((prev) =>
              sanitizeStoreSettingsForClientStorage({
                ...INITIAL_STORE_SETTINGS,
                ...prev,
                ...idbSettings,
                acknowledgedSecurityAlertIds: Array.from(new Set([...(prev.acknowledgedSecurityAlertIds || []), ...(idbSettings.acknowledgedSecurityAlertIds || [])])).slice(0, 2000),
                resolvedSecurityAlertIds: Array.from(new Set([...(prev.resolvedSecurityAlertIds || []), ...(idbSettings.resolvedSecurityAlertIds || [])])).slice(0, 2000),
                clearedSecurityAlertIds: Array.from(new Set([...(prev.clearedSecurityAlertIds || []), ...(idbSettings.clearedSecurityAlertIds || [])])).slice(0, 2000),
                resolvedOperationalAlertIds: Array.from(new Set([...(prev.resolvedOperationalAlertIds || []), ...(idbSettings.resolvedOperationalAlertIds || [])])).slice(0, 2000),
                clearedOperationalAlertIds: Array.from(new Set([...(prev.clearedOperationalAlertIds || []), ...(idbSettings.clearedOperationalAlertIds || [])])).slice(0, 2000),
                resolvedFloatAlertIds: Array.from(new Set([...(prev.resolvedFloatAlertIds || []), ...(idbSettings.resolvedFloatAlertIds || [])])).slice(0, 2000),
                clearedFloatAlertIds: Array.from(new Set([...(prev.clearedFloatAlertIds || []), ...(idbSettings.clearedFloatAlertIds || [])])).slice(0, 2000),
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
                whatsAppSettings: {
                  ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
                  ...(prev.whatsAppSettings || {}),
                  ...(idbSettings.whatsAppSettings || {}),
                  templates: {
                    ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates,
                    ...(prev.whatsAppSettings?.templates || {}),
                    ...(idbSettings.whatsAppSettings?.templates || {}),
                  },
                },
              })
            );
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
  }, [isServerBackendReady]);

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
    safeLocalStorageSet(WHATSAPP_CAMPAIGNS_STORAGE_KEY, JSON.stringify(whatsAppCampaigns));
    idbSet(STORES.KEYVAL, WHATSAPP_CAMPAIGNS_STORAGE_KEY, whatsAppCampaigns);
  }, [whatsAppCampaigns]);

  useEffect(() => {
    safeLocalStorageSet(WHATSAPP_CRM_RULES_STORAGE_KEY, JSON.stringify(whatsAppCrmRules));
    idbSet(STORES.KEYVAL, WHATSAPP_CRM_RULES_STORAGE_KEY, whatsAppCrmRules);
  }, [whatsAppCrmRules]);

  useEffect(() => {
    saveWhatsAppOutbox(whatsAppOutbox);
  }, [whatsAppOutbox]);

  useEffect(() => {
    safeLocalStorageSet('textile_locations', JSON.stringify(locations));
    idbSet(STORES.KEYVAL, 'textile_locations', locations);
  }, [locations]);

  useEffect(() => {
    safeLocalStorageSet('textile_interbranch_settlements', JSON.stringify(interBranchSettlements));
    idbSet(STORES.KEYVAL, 'textile_interbranch_settlements', interBranchSettlements);
  }, [interBranchSettlements]);

  useEffect(() => {
    if (!isServerBackendReady) return;
    const safeSettings = sanitizeStoreSettingsForClientStorage(storeSettings);
    safeLocalStorageSet('textile_settings', JSON.stringify(safeSettings));
    idbSet(STORES.KEYVAL, 'textile_settings', safeSettings);
  }, [storeSettings, isServerBackendReady]);

  useEffect(() => {
    if (!isServerBackendReady) return;
    const cleanStaff = stripStaffCredentialsForClientState(staffUsers);
    safeLocalStorageSet('textile_staff_users', JSON.stringify(cleanStaff));
    idbSet(STORES.KEYVAL, 'textile_staff_users', cleanStaff);
  }, [staffUsers, isServerBackendReady]);

  useEffect(() => {
    if (!isServerBackendReady) return;
    safeLocalStorageSet('textile_current_user_id', currentUserId);
  }, [currentUserId, isServerBackendReady]);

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
    const dbSets = extractResolvedAndClearedSetsFromSystemAlerts(systemAlerts);
    const mergedAckSec = Array.from(
      new Set([
        ...(storeSettings.acknowledgedSecurityAlertIds || []),
        ...(storeSettings.resolvedSecurityAlertIds || []),
        ...(storeSettings.clearedSecurityAlertIds || []),
        ...localAlertLedger.acknowledgedSecurity,
        ...localAlertLedger.resolvedSecurity,
        ...localAlertLedger.clearedSecurity,
        ...dbSets.acknowledgedSecurityIds,
      ])
    ).slice(0, 2000);
    const mergedResSec = Array.from(
      new Set([
        ...(storeSettings.resolvedSecurityAlertIds || []),
        ...localAlertLedger.resolvedSecurity,
        ...dbSets.resolvedSecurityIds,
      ])
    ).slice(0, 2000);
    const mergedClearedSec = Array.from(
      new Set([
        ...(storeSettings.clearedSecurityAlertIds || []),
        ...localAlertLedger.clearedSecurity,
        ...dbSets.clearedSecurityIds,
      ])
    ).slice(0, 2000);
    const mergedResOp = Array.from(
      new Set([
        ...(storeSettings.resolvedOperationalAlertIds || []),
        ...localAlertLedger.resolvedOperational,
        ...dbSets.resolvedOperationalIds,
      ])
    ).slice(0, 2000);
    const mergedClearedOp = Array.from(
      new Set([
        ...(storeSettings.clearedOperationalAlertIds || []),
        ...localAlertLedger.clearedOperational,
        ...dbSets.clearedOperationalIds,
      ])
    ).slice(0, 2000);
    const mergedResFloat = Array.from(
      new Set([
        ...(storeSettings.resolvedFloatAlertIds || []),
        ...localAlertLedger.resolvedFloat,
        ...dbSets.resolvedFloatIds,
      ])
    ).slice(0, 2000);
    const mergedClearedFloat = Array.from(
      new Set([
        ...(storeSettings.clearedFloatAlertIds || []),
        ...localAlertLedger.clearedFloat,
        ...dbSets.clearedFloatIds,
      ])
    ).slice(0, 2000);

    const baseWithAlerts: StoreSettings = {
      ...storeSettings,
      acknowledgedSecurityAlertIds: mergedAckSec,
      resolvedSecurityAlertIds: mergedResSec,
      clearedSecurityAlertIds: mergedClearedSec,
      resolvedOperationalAlertIds: mergedResOp,
      clearedOperationalAlertIds: mergedClearedOp,
      resolvedFloatAlertIds: mergedResFloat,
      clearedFloatAlertIds: mergedClearedFloat,
    };

    if (!isSandboxSession || !dummyStagedSettings) {
      return baseWithAlerts;
    }
    return {
      ...baseWithAlerts,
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
  }, [isSandboxSession, dummyStagedSettings, storeSettings, localAlertLedger, systemAlerts]);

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
        syncMySqlTerminalSession(currentUser).catch((err) => {
          console.warn('[Auth] Terminal session sync notice:', err?.message || err);
        });
      } else {
        clearMySqlTerminalSession();
      }
    }
  }, [currentUserId, currentUser?.role, isAuthenticated]);

  // Sync Storefront Visitor Sessions from Firestore for authenticated staff dashboards (never on MySQL!)
  useEffect(() => {
    const activeProvider = serverCapabilities?.effectiveAuthoritativeBackend;
    if (activeProvider !== 'firestore' || !isFirestoreActive() || !isAuthenticated || !currentUser) return;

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
  }, [isAuthenticated, currentUserId, currentUser?.role, serverCapabilities?.effectiveAuthoritativeBackend]);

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
    if (!isServerBackendReady || !serverCapabilities?.effectiveAuthoritativeBackend) {
      return;
    }

    let isMounted = true;
    let unsubscribeSettings: (() => void) | null = null;
    let unsubscribeShifts: (() => void) | null = null;
    let unsubscribeAlerts: (() => void) | null = null;
    let unsubscribeBranchChats: (() => void) | null = null;
    let unsubscribeReturnVouchers: (() => void) | null = null;
    let unsubscribeSystemAlerts: (() => void) | null = null;

    const activeProvider = serverCapabilities.effectiveAuthoritativeBackend;
    setActiveDatabaseProvider(activeProvider);

    // Strict Single-Database Protocol: If active database is not Firestore, do NOT connect to Firebase!
    if (activeProvider !== 'firestore') {
      resetFirebaseClientState();
      console.info(
        `[Single Database Mode] Active DB authority is ${activeProvider.toUpperCase()}. All Firestore connections, listeners, and background synchronizations are strictly deactivated.`
      );
      setCloudDbSyncState('synced');
      setLastCloudDbSyncTime(`${activeProvider.toUpperCase()} Mode (Isolated)`);

      // If MySQL is the active database, load public storefront projection when signed out
      // and authoritative ERP tables when signed in with a verified session
      if (activeProvider === 'mysql') {
        if (!isAuthenticated || !currentUser) {
          fetch('/api/public/settings', { method: 'GET', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((payload) => {
              if (!isMounted || !payload?.success) return;
              if (payload.settings && typeof payload.settings === 'object' && Object.keys(payload.settings).length > 0) {
                setStoreSettings((prev) => ({
                  ...prev,
                  ...payload.settings,
                  webCustomizer: payload.settings.webCustomizer
                    ? {
                        ...DEFAULT_WEB_CUSTOMIZER,
                        ...(prev.webCustomizer || {}),
                        ...payload.settings.webCustomizer,
                      }
                    : prev.webCustomizer,
                  databaseConfig: prev.databaseConfig,
                }));
              }
              if (Array.isArray(payload.locations) && payload.locations.length > 0) {
                setLocations(payload.locations as Location[]);
              }
            })
            .catch(() => {});

          fetch('/api/public/catalog', { method: 'GET', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((payload) => {
              if (!isMounted || !payload?.success || !Array.isArray(payload.data)) return;
              if (payload.data.length > 0) {
                const normalizedPublic = (payload.data as FabricItem[]).map((f) => ({
                  ...f,
                  stockByLocation: f?.stockByLocation && typeof f.stockByLocation === 'object' ? f.stockByLocation : {},
                }));
                setFabrics(normalizedPublic);
              }
            })
            .catch(() => {});
        } else {
          const dbCfg = storeSettings.databaseConfig;
          fetchTableFromMySql<Location>('locations', dbCfg).then((locs) => {
            if (isMounted && locs && locs.length > 0) {
              const normalizedLocs = locs.map((loc) => {
                let parsedBranchSettings = loc.branchSettings;
                if (typeof parsedBranchSettings === 'string') {
                  try {
                    parsedBranchSettings = JSON.parse(parsedBranchSettings);
                  } catch {
                    parsedBranchSettings = undefined;
                  }
                }
                return parsedBranchSettings !== undefined
                  ? { ...loc, branchSettings: parsedBranchSettings }
                  : loc;
              });
              setLocations(normalizedLocs);
              safeLocalStorageSet('textile_locations', JSON.stringify(normalizedLocs));
              idbSet(STORES.KEYVAL, 'textile_locations', normalizedLocs).catch(() => {});
            }
          });
          (async () => {
            await syncMySqlTerminalSession(currentUser);
            if (!isMounted) return;
            queryAllErpPagesFromServer<FabricItem>('/api/erp/query/fabrics', {
              pageSize: 200,
              maxPages: 25,
              extractRows: (d) => d?.rows || d?.fabrics || [],
            }).then((res) => {
              const items = res.success ? res.rows : null;
              if (isMounted && items && items.length > 0) {
                const normalizedItems = items.map((f) => ({
                  ...f,
                  stockByLocation: f?.stockByLocation && typeof f.stockByLocation === 'object' ? f.stockByLocation : {},
                }));
                setFabrics(normalizedItems);
                safeLocalStorageSet('textile_fabrics', JSON.stringify(normalizedItems));
              }
            });
          queryErpScopeFromServer<{ rows: StaffUser[] }>('/api/erp/query/staff', { limit: 200 }).then(async (res) => {
            const users = res.success ? res.data?.rows : null;
            if (isMounted && users && users.length > 0) {
              const stripped = await migrateAndStripLegacyStaffCredentials(users);
              if (!isMounted) return;
              setStaffUsers(stripped);
              safeLocalStorageSet('textile_staff_users', JSON.stringify(stripped));
            }
          });
          queryAllErpPagesFromServer<SaleTransaction>('/api/erp/query/sales', {
            pageSize: 200,
            maxPages: 25,
          }).then((res) => {
            const saleList = res.success ? res.rows : null;
            if (isMounted && saleList && saleList.length > 0) {
              const normalizedSales = saleList.map((s: any) => {
                let items = s.items;
                if (typeof items === 'string') {
                  try { items = JSON.parse(items); } catch { items = []; }
                }
                let payments = s.payments;
                if (typeof payments === 'string') {
                  try { payments = JSON.parse(payments); } catch { payments = {}; }
                }
                let taxBreakdown = s.taxBreakdown;
                if (typeof taxBreakdown === 'string') {
                  try { taxBreakdown = JSON.parse(taxBreakdown); } catch { taxBreakdown = []; }
                }
                return {
                  ...s,
                  subtotal: Number(s.subtotal || 0),
                  discountTotal: Number(s.discountTotal || 0),
                  taxTotal: Number(s.taxTotal || 0),
                  grandTotal: Number(s.grandTotal || 0),
                  paidAmount: s.paidAmount !== undefined ? Number(s.paidAmount || 0) : undefined,
                  balanceDue: s.balanceDue !== undefined ? Number(s.balanceDue || 0) : undefined,
                  items: Array.isArray(items) ? items : [],
                  payments: payments && typeof payments === 'object' ? payments : {},
                  taxBreakdown: Array.isArray(taxBreakdown) ? taxBreakdown : [],
                } as SaleTransaction;
              });
              setSales(normalizedSales);
              safeLocalStorageSet('textile_sales', JSON.stringify(normalizedSales));
            }
          });
          queryAllErpPagesFromServer<SupplierInvoice>('/api/erp/query/suppliers', {
            pageSize: 200,
            maxPages: 15,
            extractRows: (d) => d?.supplierInvoices || d?.rows || [],
          }).then((res) => {
            if (!isMounted || !res.success || !res.firstPage) return;
            const supplierMap = new Map<string, Supplier>();
            const supplierTxMap = new Map<string, SupplierTransaction>();
            const ipoMap = new Map<string, InwardPurchaseOrder>();
            const grnMap = new Map<string, GoodsReceivedNote>();
            res.pages.forEach((pg: any) => {
              if (Array.isArray(pg?.suppliers)) {
                pg.suppliers.forEach((s: Supplier) => {
                  if (s?.id && !supplierMap.has(s.id)) supplierMap.set(s.id, s);
                });
              }
              if (Array.isArray(pg?.supplierTransactions)) {
                pg.supplierTransactions.forEach((tx: SupplierTransaction) => {
                  if (tx?.id && !supplierTxMap.has(tx.id)) supplierTxMap.set(tx.id, tx);
                });
              }
              if (Array.isArray(pg?.inwardPurchaseOrders)) {
                pg.inwardPurchaseOrders.forEach((po: InwardPurchaseOrder) => {
                  if (po?.id && !ipoMap.has(po.id)) ipoMap.set(po.id, po);
                });
              }
              if (Array.isArray(pg?.goodsReceivedNotes)) {
                pg.goodsReceivedNotes.forEach((grn: GoodsReceivedNote) => {
                  if (grn?.id && !grnMap.has(grn.id)) grnMap.set(grn.id, grn);
                });
              }
            });

            const supplierNameMap = new Map<string, string>();
            const mergedSuppliers = Array.from(supplierMap.values());
            if (mergedSuppliers.length > 0) {
              const normalizedSuppliers = mergedSuppliers.map((s) => {
                if (s?.id && s?.name) supplierNameMap.set(s.id, s.name);
                return {
                  ...s,
                  totalPurchases: Number(s.totalPurchases || 0),
                  paidAmount: Number(s.paidAmount || 0),
                  outstandingPayable: Number(s.outstandingPayable || 0),
                  paymentTermsDays: Number(s.paymentTermsDays || 0),
                };
              });
              setSuppliers(normalizedSuppliers);
              safeLocalStorageSet('textile_suppliers', JSON.stringify(normalizedSuppliers));
            }
            const mergedTxs = Array.from(supplierTxMap.values());
            if (mergedTxs.length > 0) {
              const normalizedTxs = mergedTxs.map((tx) => ({
                ...tx,
                supplierName: tx.supplierName || supplierNameMap.get(tx.supplierId) || '',
                amount: Number(tx.amount || 0),
              }));
              setSupplierTransactions(normalizedTxs);
              // Reconstruct VendorReturn entries from authoritative debit_note transactions if local/remote list empty
              const synthesizedReturns: VendorReturn[] = normalizedTxs
                .filter((tx) => tx.type === 'debit_note')
                .map((tx) => {
                  const lines = Array.isArray(tx.lineItems) ? tx.lineItems : [];
                  const totalAmt = Number(tx.amount || 0);
                  return {
                    id: tx.vendorReturnId || `rtv_${tx.id}`,
                    returnNumber: tx.referenceNumber || tx.id,
                    debitNoteNumber: tx.referenceNumber || tx.id,
                    supplierId: tx.supplierId,
                    supplierName: tx.supplierName || 'Supplier',
                    locationId: tx.locationId || 'all',
                    locationName: tx.locationId || 'All Locations',
                    originalBillNumber: '',
                    date: tx.date,
                    settlementType:
                      tx.paymentMethod === 'bank_transfer'
                        ? 'bank_refund'
                        : 'debit_note_payable_deduction',
                    totalMeters: lines.reduce((sum, l) => sum + Number(l.quantity || 0), 0),
                    subtotal: totalAmt,
                    taxAdjustment: 0,
                    totalDebitAmount: totalAmt,
                    status: 'settled' as const,
                    notes: tx.notes || tx.itemsSummary || '',
                    createdBy: (tx as any).handledBy || 'System',
                    items: lines.map((l) => ({
                      fabricId: l.fabricId || '',
                      fabricName: l.fabricName || 'Item',
                      fabricCode: l.fabricCode || '',
                      metersOrUnits: Number(l.quantity || 0),
                      unit: l.unit || 'm',
                      unitCostPrice: Number(l.unitCost || 0),
                      totalDebitAmount: Number(l.totalCost || 0),
                      returnReason: ((l as any).reason as VendorReturn['items'][number]['returnReason']) || 'manufacturing_defect',
                    })),
                  };
                });
              if (synthesizedReturns.length > 0) {
                setVendorReturns((prev) => {
                  const existingIds = new Set(prev.map((r) => r.id));
                  const additions = synthesizedReturns.filter((r) => !existingIds.has(r.id));
                  return additions.length > 0 ? [...prev, ...additions] : prev;
                });
              }
            }
            if (res.rows.length > 0) {
              const normalizedInvoices = res.rows.map((inv) => {
                let parsedLines = inv.lines;
                if (typeof parsedLines === 'string') {
                  try {
                    parsedLines = JSON.parse(parsedLines);
                  } catch {
                    parsedLines = [];
                  }
                }
                return {
                  ...inv,
                  subtotal: Number(inv.subtotal || 0),
                  taxTotal: Number(inv.taxTotal || 0),
                  grandTotal: Number(inv.grandTotal || 0),
                  paidAmount: Number(inv.paidAmount || 0),
                  balanceDue: Number(inv.balanceDue || 0),
                  lines: Array.isArray(parsedLines) ? parsedLines : [],
                };
              });
              setSupplierInvoices(normalizedInvoices);
            }
            const mergedIpos = Array.from(ipoMap.values());
            if (mergedIpos.length > 0) {
              setInwardPurchaseOrders(mergedIpos);
            }
            const mergedGrns = Array.from(grnMap.values());
            if (mergedGrns.length > 0) {
              setGoodsReceivedNotes(mergedGrns);
            }
          });
          queryAllErpPagesFromServer<Customer>('/api/erp/query/customers', {
            pageSize: 200,
            maxPages: 15,
          }).then((res) => {
            if (!isMounted || !res.success) return;
            if (res.rows.length > 0) {
              setCustomers(res.rows);
              safeLocalStorageSet('textile_customers', JSON.stringify(res.rows));
            }
            const creditAccMap = new Map<string, CustomerCreditAccount>();
            const creditTxMap = new Map<string, CustomerCreditTransaction>();
            res.pages.forEach((pg: any) => {
              if (Array.isArray(pg?.creditAccounts)) {
                pg.creditAccounts.forEach((acc: CustomerCreditAccount) => {
                  if (acc?.customerId && !creditAccMap.has(acc.customerId)) {
                    creditAccMap.set(acc.customerId, acc);
                  }
                });
              }
              if (Array.isArray(pg?.customerCreditTxs)) {
                pg.customerCreditTxs.forEach((tx: CustomerCreditTransaction) => {
                  if (tx?.id && !creditTxMap.has(tx.id)) {
                    creditTxMap.set(tx.id, tx);
                  }
                });
              }
            });
            const mergedCreditAccounts = Array.from(creditAccMap.values());
            if (mergedCreditAccounts.length > 0) {
              setCustomerCreditAccounts(mergedCreditAccounts);
            }
            const mergedCreditTxs = Array.from(creditTxMap.values());
            if (mergedCreditTxs.length > 0) {
              setCustomerCreditTxs(mergedCreditTxs);
              safeLocalStorageSet('textile_customer_credit_txs', JSON.stringify(mergedCreditTxs));
            }
          });
          queryAllErpPagesFromServer<CashTransaction>('/api/erp/query/cash-treasury', {
            pageSize: 200,
            maxPages: 25,
            extractRows: (d) => d?.cashTransactions || d?.rows || [],
          }).then((res) => {
            if (!isMounted || !res.success) return;
            if (res.rows.length > 0) {
              const normalizedCash = res.rows.map((ct) => ({
                ...ct,
                amount: Number(ct.amount || 0),
              }));
              setCashTransactions(normalizedCash);
            }
            const bankAccounts = res.firstPage?.bankAccounts;
            if (Array.isArray(bankAccounts) && bankAccounts.length > 0) {
              const normalizedBanks: BankAccount[] = bankAccounts.map((b: any) => ({
                ...b,
                accountName:
                  b.accountName ||
                  `${b.bankName || 'Bank'} (${String(b.accountNumberMasked || b.accountNumber || '****').slice(-4)})`,
                accountNumber: b.accountNumber || b.accountNumberMasked || '****',
                currentBalance: Number(b.currentBalance ?? b.balance ?? 0),
                balance: Number(b.balance ?? b.currentBalance ?? 0),
              }));
              setBankAccounts(normalizedBanks);
            }
          });
          queryErpScopeFromServer<{ settings?: Partial<StoreSettings> | null }>('/api/erp/query/settings', {}).then((res) => {
            if (!isMounted || !res.success || !res.data?.settings) return;
            const remote = res.data.settings;
            setStoreSettings((prev) => {
              const merged = sanitizeStoreSettingsForClientStorage({
                ...prev,
                ...remote,
                databaseConfig: prev.databaseConfig,
                featureModules: remote.featureModules
                  ? { ...(prev.featureModules || {}), ...remote.featureModules }
                  : prev.featureModules,
                dashboardSettings: remote.dashboardSettings
                  ? { ...(prev.dashboardSettings || {}), ...remote.dashboardSettings }
                  : prev.dashboardSettings,
                chequeManagerSettings: remote.chequeManagerSettings
                  ? { ...(prev.chequeManagerSettings || {}), ...remote.chequeManagerSettings }
                  : prev.chequeManagerSettings,
                loyaltySettings: remote.loyaltySettings
                  ? { ...(prev.loyaltySettings || INITIAL_STORE_SETTINGS.loyaltySettings), ...remote.loyaltySettings }
                  : prev.loyaltySettings,
                receiptColumns: remote.receiptColumns
                  ? { ...(prev.receiptColumns || INITIAL_STORE_SETTINGS.receiptColumns), ...remote.receiptColumns }
                  : prev.receiptColumns,
                invoiceHeader: remote.invoiceHeader
                  ? { ...(prev.invoiceHeader || INITIAL_STORE_SETTINGS.invoiceHeader || {}), ...remote.invoiceHeader }
                  : prev.invoiceHeader,
                webCustomizer: remote.webCustomizer
                  ? { ...(prev.webCustomizer || DEFAULT_WEB_CUSTOMIZER), ...remote.webCustomizer }
                  : prev.webCustomizer,
                whatsAppSettings: {
                  ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
                  ...(prev.whatsAppSettings || {}),
                  ...(remote.whatsAppSettings || {}),
                  templates: {
                    ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates,
                    ...(prev.whatsAppSettings?.templates || {}),
                    ...(remote.whatsAppSettings?.templates || {}),
                  },
                },
              });
              storeSettingsRef.current = merged;
              safeLocalStorageSet('textile_settings', JSON.stringify(merged));
              idbSet(STORES.KEYVAL, 'textile_settings', merged).catch(() => {});
              return merged;
            });
          });
          queryErpScopeFromServer<{
            returns?: ReturnExchangeRecord[];
            cheques?: ChequeRecord[];
            wholesaleOrders?: WholesaleOrder[];
            tailoringOrders?: TailoringOrder[];
            stockTransfers?: StockTransfer[];
            stockTransferNotes?: StockTransferNote[];
            floatDiscrepancyAlerts?: FloatDiscrepancyAlert[];
            activityLogs?: ActivityLog[];
            handExchanges?: HandExchange[];
            shifts?: PosShift[];
            storefrontSessions?: StorefrontVisitorSession[];
            systemAlerts?: SystemAlertRecord[];
            branchChats?: BranchChatInquiry[];
            dayClosingReports?: DayClosingZReport[];
            interBranchSettlements?: InterBranchSettlementEntry[];
            fabricRemnants?: FabricRemnant[];
            purchaseOrders?: PurchaseOrder[];
            vendorReturns?: VendorReturn[];
            supplierPaymentReminders?: SupplierPaymentReminder[];
            rfqs?: RfqRecord[];
            supplierQuotations?: SupplierQuotation[];
            pricingRules?: PricingRule[];
            storefrontOrders?: StorefrontOrder[];
            whatsAppNotifications?: any[];
            whatsAppCampaigns?: any[];
            whatsAppCrmRules?: any[];
          }>('/api/erp/query/operations', { limit: 200 }).then((res) => {
            if (!isMounted || !res.success || !res.data) return;
            if (Array.isArray(res.data.returns) && res.data.returns.length > 0) {
              setReturns(res.data.returns);
            }
            if (Array.isArray(res.data.cheques) && res.data.cheques.length > 0) {
              const normalizedCheques: ChequeRecord[] = res.data.cheques.map((c: any) => ({
                ...c,
                amount: Number(c.amount || 0),
                partyAccountDeltaApplied: Number(c.partyAccountDeltaApplied || 0),
                endorsedSupplierDeltaApplied: Number(c.endorsedSupplierDeltaApplied || 0),
                bankBalanceApplied: Number(c.bankBalanceApplied || 0),
                isThirdPartyEndorsed: Boolean(c.isThirdPartyEndorsed),
                isOwnCheque: c.isOwnCheque === undefined || c.isOwnCheque === null ? true : Boolean(c.isOwnCheque),
                isArchived: Boolean(c.isArchived),
                reminderEnabled: Boolean(c.reminderEnabled),
                reminderConfig:
                  c.reminderConfig && typeof c.reminderConfig === 'object'
                    ? c.reminderConfig
                    : typeof c.reminderConfigJson === 'string' && c.reminderConfigJson.trim().startsWith('{')
                    ? (() => { try { return JSON.parse(c.reminderConfigJson); } catch { return null; } })()
                    : c.reminderConfigJson && typeof c.reminderConfigJson === 'object'
                    ? c.reminderConfigJson
                    : null,
                attachments: Array.isArray(c.attachments)
                  ? c.attachments
                  : typeof c.attachmentsJson === 'string' && c.attachmentsJson.trim().startsWith('[')
                  ? (() => { try { return JSON.parse(c.attachmentsJson); } catch { return []; } })()
                  : Array.isArray(c.attachmentsJson)
                  ? c.attachmentsJson
                  : [],
                ...(c.reminderDaysBefore !== undefined && c.reminderDaysBefore !== null
                  ? { reminderDaysBefore: Number(c.reminderDaysBefore) }
                  : {}),
                statusHistory: Array.isArray(c.statusHistory) ? c.statusHistory : [],
              }));
              setCheques(normalizedCheques);
              chequesRef.current = normalizedCheques;
            }
            if (Array.isArray(res.data.wholesaleOrders) && res.data.wholesaleOrders.length > 0) {
              setWholesaleOrders(res.data.wholesaleOrders);
            }
            if (Array.isArray(res.data.tailoringOrders) && res.data.tailoringOrders.length > 0) {
              setTailoringOrders(res.data.tailoringOrders);
            }
            if (Array.isArray(res.data.stockTransfers) && res.data.stockTransfers.length > 0) {
              setStockTransfers(res.data.stockTransfers);
            }
            if (Array.isArray(res.data.stockTransferNotes) && res.data.stockTransferNotes.length > 0) {
              setStockTransferNotes(res.data.stockTransferNotes);
            }
            if (Array.isArray(res.data.floatDiscrepancyAlerts) && res.data.floatDiscrepancyAlerts.length > 0) {
              setFloatDiscrepancyAlerts(res.data.floatDiscrepancyAlerts);
            }
            if (Array.isArray(res.data.activityLogs) && res.data.activityLogs.length > 0) {
              setActivityLogs(res.data.activityLogs);
            }
            if (Array.isArray(res.data.handExchanges) && res.data.handExchanges.length > 0) {
              const normalizedHandEx: HandExchange[] = res.data.handExchanges.map((h: any) => ({
                ...h,
                amount: Number(h.amount || 0),
                settledAmount: Number(h.settledAmount || 0),
              }));
              setHandExchanges(normalizedHandEx);
            }
            if (Array.isArray(res.data.shifts) && res.data.shifts.length > 0) {
              setShifts(res.data.shifts);
            }
            if (Array.isArray(res.data.storefrontSessions) && res.data.storefrontSessions.length > 0) {
              setStorefrontSessions(res.data.storefrontSessions);
            }
            if (Array.isArray(res.data.systemAlerts) && res.data.systemAlerts.length > 0) {
              setSystemAlerts(res.data.systemAlerts);
            }
            if (Array.isArray(res.data.branchChats) && res.data.branchChats.length > 0) {
              setBranchChats(res.data.branchChats);
            }
            if (Array.isArray(res.data.dayClosingReports) && res.data.dayClosingReports.length > 0) {
              setDayClosingReports(res.data.dayClosingReports);
            }
            if (Array.isArray(res.data.interBranchSettlements) && res.data.interBranchSettlements.length > 0) {
              setInterBranchSettlements(res.data.interBranchSettlements);
            }
            if (Array.isArray(res.data.fabricRemnants) && res.data.fabricRemnants.length > 0) {
              setFabricRemnants(res.data.fabricRemnants);
            }
            if (Array.isArray(res.data.purchaseOrders) && res.data.purchaseOrders.length > 0) {
              setPurchaseOrders(res.data.purchaseOrders);
            }
            if (Array.isArray(res.data.vendorReturns) && res.data.vendorReturns.length > 0) {
              setVendorReturns(res.data.vendorReturns);
            }
            if (Array.isArray(res.data.supplierPaymentReminders) && res.data.supplierPaymentReminders.length > 0) {
              setSupplierPaymentReminders(res.data.supplierPaymentReminders);
            }
            if (Array.isArray(res.data.rfqs) && res.data.rfqs.length > 0) {
              setRfqs(res.data.rfqs);
            }
            if (Array.isArray(res.data.supplierQuotations) && res.data.supplierQuotations.length > 0) {
              setSupplierQuotations(res.data.supplierQuotations);
            }
            if (Array.isArray(res.data.pricingRules) && res.data.pricingRules.length > 0) {
              setPricingRules(res.data.pricingRules);
            }
            if (Array.isArray(res.data.storefrontOrders) && res.data.storefrontOrders.length > 0) {
              setStorefrontOrders(res.data.storefrontOrders);
            }
            if (Array.isArray(res.data.whatsAppNotifications)) {
              setWhatsAppNotifications(res.data.whatsAppNotifications.map(normalizeWhatsAppNotification));
            }
            if (Array.isArray(res.data.whatsAppCampaigns)) {
              setWhatsAppCampaigns(res.data.whatsAppCampaigns.map(normalizeWhatsAppCampaign));
            }
            if (Array.isArray(res.data.whatsAppCrmRules) && res.data.whatsAppCrmRules.length > 0) {
              setWhatsAppCrmRules(res.data.whatsAppCrmRules.map(normalizeWhatsAppCrmRule));
            }
          });
          fetchErpCollection<ChartOfAccount>('chartOfAccounts').then((rows) => { if (isMounted && rows && rows.length > 0) setChartOfAccounts(rows); });
          fetchErpCollection<FiscalPeriod>('fiscalPeriods').then((rows) => { if (isMounted && rows && rows.length > 0) setFiscalPeriods(rows); });
          fetchErpCollection<JournalEntry>('journalEntries').then((rows) => { if (isMounted && rows && rows.length > 0) setJournalEntries(rows); });
          fetchErpCollection<JournalLine>('journalLines').then((rows) => { if (isMounted && rows && rows.length > 0) setJournalLines(rows); });
          fetchErpCollection<StockBalance>('stockBalances').then((rows) => { if (isMounted && rows && rows.length > 0) setStockBalances(rows); });
          fetchErpCollection<StockMovement>('stockMovements').then((rows) => { if (isMounted && rows && rows.length > 0) setStockMovements(rows); });
          })();
        }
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
          acknowledgedSecurityAlertIds: Array.from(new Set([...(prev.acknowledgedSecurityAlertIds || []), ...(remoteSettings.acknowledgedSecurityAlertIds || [])])).slice(0, 2000),
          resolvedSecurityAlertIds: Array.from(new Set([...(prev.resolvedSecurityAlertIds || []), ...(remoteSettings.resolvedSecurityAlertIds || [])])).slice(0, 2000),
          clearedSecurityAlertIds: Array.from(new Set([...(prev.clearedSecurityAlertIds || []), ...(remoteSettings.clearedSecurityAlertIds || [])])).slice(0, 2000),
          resolvedOperationalAlertIds: Array.from(new Set([...(prev.resolvedOperationalAlertIds || []), ...(remoteSettings.resolvedOperationalAlertIds || [])])).slice(0, 2000),
          clearedOperationalAlertIds: Array.from(new Set([...(prev.clearedOperationalAlertIds || []), ...(remoteSettings.clearedOperationalAlertIds || [])])).slice(0, 2000),
          resolvedFloatAlertIds: Array.from(new Set([...(prev.resolvedFloatAlertIds || []), ...(remoteSettings.resolvedFloatAlertIds || [])])).slice(0, 2000),
          clearedFloatAlertIds: Array.from(new Set([...(prev.clearedFloatAlertIds || []), ...(remoteSettings.clearedFloatAlertIds || [])])).slice(0, 2000),
          databaseConfig: sanitizeDatabaseConfigForStorage({
            ...(prev.databaseConfig || {}),
            ...(remoteSettings.databaseConfig || {}),
            password: '',
          }),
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
          whatsAppSettings: {
            ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
            ...(prev.whatsAppSettings || {}),
            ...(remoteSettings.whatsAppSettings || {}),
            templates: {
              ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates,
              ...(prev.whatsAppSettings?.templates || {}),
              ...(remoteSettings.whatsAppSettings?.templates || {}),
            },
          },
        };
        const safeMerged = sanitizeStoreSettingsForClientStorage(merged);
        safeLocalStorageSet('textile_settings', JSON.stringify(safeMerged));
        idbSet(STORES.KEYVAL, 'textile_settings', safeMerged);
        storeSettingsRef.current = safeMerged;
        return safeMerged;
      });
      setCloudDbSyncState('synced');
      setLastCloudDbSyncTime(new Date().toLocaleTimeString());
    };

    let hasReceivedLiveSettings = false;

    // 1. Immediately attach real-time Firestore listeners so all devices sync instantly
    unsubscribeSettings = subscribeStoreSettingsFromFirestore(
      (liveSettings) => {
        if (!isMounted || !liveSettings) return;
        hasReceivedLiveSettings = true;
        applyCloudSettings(liveSettings);
      },
      () => {
        if (isMounted && !hasReceivedLiveSettings) setCloudDbSyncState('offline');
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
        setFloatDiscrepancyAlerts((prev) => {
          const prevMap = new Map<string, FloatDiscrepancyAlert>(prev.map((a) => [a.id, a]));
          const merged: FloatDiscrepancyAlert[] = liveAlerts.map((ra) => {
            const la = prevMap.get(ra.id);
            if (!la) return ra;
            const resolved = Boolean(ra.resolved || la.resolved);
            const dismissed = Boolean(ra.dismissed || la.dismissed);
            return {
              ...ra,
              ...(resolved ? { resolved: true, resolvedBy: ra.resolvedBy || la.resolvedBy, resolvedAt: ra.resolvedAt || la.resolvedAt, resolutionNotes: ra.resolutionNotes || la.resolutionNotes } : {}),
              ...(dismissed ? { dismissed: true, resolved: true, dismissedBy: ra.dismissedBy || la.dismissedBy, dismissedAt: ra.dismissedAt || la.dismissedAt } : {}),
            };
          });
          prev.forEach((la) => {
            if (!merged.some((m) => m.id === la.id)) {
              merged.push(la);
            }
          });
          const sorted = merged.sort(
            (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
          );
          localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(sorted));
          return sorted;
        });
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

    // 4c. Real-time subscription for unified /systemAlerts database
    unsubscribeSystemAlerts = subscribeSystemAlertsFromFirestore((liveSysAlerts) => {
      if (!isMounted || !liveSysAlerts) return;
      setSystemAlerts((prev) => {
        const mergedMap = new Map<string, SystemAlertRecord>();
        liveSysAlerts.forEach((ra) => {
          if (ra && ra.id) mergedMap.set(ra.id, ra);
        });
        prev.forEach((la) => {
          if (!la || !la.id) return;
          const existing = mergedMap.get(la.id);
          if (!existing || new Date(la.updatedAt || 0).getTime() > new Date(existing.updatedAt || 0).getTime()) {
            mergedMap.set(la.id, la);
          }
        });
        const next = Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        safeLocalStorageSet('textile_system_alerts', JSON.stringify(next));
        return next;
      });
    });

    const syncFirestoreData = async () => {
      // Direct store settings fetch to guarantee instant hydration if snapshot hasn't delivered yet
      if (!hasReceivedLiveSettings) {
        try {
          setCloudDbSyncState('syncing');
          const remoteSettings = await fetchStoreSettingsFromFirestore();
          if (isMounted && remoteSettings && typeof remoteSettings === 'object' && Object.keys(remoteSettings).length > 0) {
            hasReceivedLiveSettings = true;
            applyCloudSettings(remoteSettings);
          }
        } catch (err) {
          console.warn('Firestore storeSettings initial fetch notice:', err);
        }
      }

      // 1b. Flush any pending local deletions in Cloud Firestore BEFORE fetching/backfilling
      // so locally deleted products/vendors/transactions cannot be fetched back or re-uploaded
      try {
        const pendingFabrics: PendingCloudDeleteEntry[] = Object.values(
          tombstoneStateRef.current.pendingCloudDeletes.fabrics || {}
        );
        if (pendingFabrics.length > 0) {
          const clearedFabricIds: string[] = [];
          await Promise.all(
            pendingFabrics.map(async (entry) => {
              const ok = await deleteFabricFromFirestore(entry.id).catch(() => false);
              if (ok) clearedFabricIds.push(entry.id);
            })
          );
          if (clearedFabricIds.length > 0) {
            persistTombstones(clearPendingCloudDeletes(tombstoneStateRef.current, 'fabrics', clearedFabricIds));
          }
        }

        const pendingSuppliers: PendingCloudDeleteEntry[] = Object.values(
          tombstoneStateRef.current.pendingCloudDeletes.suppliers || {}
        );
        if (pendingSuppliers.length > 0) {
          const clearedSupIds: string[] = [];
          await Promise.all(
            pendingSuppliers.map(async (entry) => {
              const ok = await deleteSupplierCascadeFromFirestore(entry.id, entry.supplierName).catch(() => false);
              if (ok) clearedSupIds.push(entry.id);
            })
          );
          if (clearedSupIds.length > 0) {
            persistTombstones(clearPendingCloudDeletes(tombstoneStateRef.current, 'suppliers', clearedSupIds));
          }
        }

        const pendingSupTxs: PendingCloudDeleteEntry[] = Object.values(
          tombstoneStateRef.current.pendingCloudDeletes.supplierTransactions || {}
        );
        if (pendingSupTxs.length > 0) {
          const clearedTxIds: string[] = [];
          await Promise.all(
            pendingSupTxs.map(async (entry) => {
              const ok = await deleteSupplierTransactionFromFirestore(entry.id).catch(() => false);
              if (ok) clearedTxIds.push(entry.id);
            })
          );
          if (clearedTxIds.length > 0) {
            persistTombstones(clearPendingCloudDeletes(tombstoneStateRef.current, 'supplierTransactions', clearedTxIds));
          }
        }
      } catch (err) {
        console.warn('Firestore pending deletes flush notice:', err);
      }

      // 1c. Fetch Activity Logs early to honor cross-device deletions (suppliers/products deleted on other terminals)
      let remoteDeletedFabricIdsFromLogs = new Set<string>();
      let remoteDeletedSupplierIdsFromLogs = new Set<string>();
      try {
        const remoteLogs = await fetchActivityLogsFromFirestore();
        if (isMounted && remoteLogs && remoteLogs.length > 0) {
          setActivityLogs(remoteLogs);
          localStorage.setItem('textile_activity_logs', JSON.stringify(remoteLogs));
          const extracted = extractDeletedEntityIdsFromLogs(remoteLogs);
          remoteDeletedFabricIdsFromLogs = extracted.deletedFabricIds;
          remoteDeletedSupplierIdsFromLogs = extracted.deletedSupplierIds;
        }
      } catch (err) {
        console.warn('Firestore early activityLogs sync:', err);
      }

      // 2. Sync Fabrics Catalog (tombstone-aware merge + auto-backfill truly unsynced local items)
      try {
        const remoteFabrics = await fetchFabricsFromFirestore();
        if (isMounted && remoteFabrics) {
          const sanitizedRemote = remoteFabrics.map((f: any) => sanitizeFabricItem(f, locations));
          const reconciled = reconcileCollectionWithRemote({
            entity: 'fabrics',
            remoteItems: sanitizedRemote,
            localItems: fabricsRef.current,
            tombstoneState: tombstoneStateRef.current,
            extraRemoteDeletedIds: remoteDeletedFabricIdsFromLogs,
          });
          persistTombstones(reconciled.nextTombstoneState);
          const excludedFabricIds = getDeletedIdSet(reconciled.nextTombstoneState, 'fabrics');

          setFabrics((prev) => mergeAndDedupeFabrics(sanitizedRemote, prev, excludedFabricIds).merged);

          if (reconciled.itemsToUploadToRemote.length > 0) {
            bulkSaveFabricsToFirestore(reconciled.itemsToUploadToRemote).catch((err) =>
              console.warn('Firestore fabrics auto-backfill:', err)
            );
          }
        }
      } catch (err) {
        console.warn('Firestore fabrics sync:', err);
      }

      // 3. Sync Staff Users (strictly credential-free in staffUsers; salted hashes reside in staffCredentialsPrivate)
      try {
        const remoteStaff = await fetchStaffUsersFromFirestore();
        if (isMounted) {
          if (remoteStaff && remoteStaff.length > 0) {
            const cleanRemote = await migrateAndStripLegacyStaffCredentials(
              remoteStaff.map((s: any) => sanitizeStaffUser(s))
            );
            if (isMounted) {
              setStaffUsers(cleanRemote);
            }
            const activeStaffUser =
              cleanRemote.find((s) => s.id === currentUser.id) ||
              staffUsers.find((s) => s.id === currentUser.id) ||
              currentUser;
            if (activeStaffUser) {
              await syncActiveTerminalSession(activeStaffUser);
            }
          } else if (remoteStaff && remoteStaff.length === 0) {
            const staffToSeed = stripStaffCredentialsForClientState(
              staffUsers && staffUsers.length > 0 ? staffUsers : INITIAL_STAFF_USERS
            );
            await seedStaffUsersToFirestore(staffToSeed).catch((e) => {
              reportRemoteSyncFailure('seedStaffUsers', e);
            });
            setStaffUsers(staffToSeed);
            if (currentUser) {
              await syncActiveTerminalSession(currentUser);
            }
          }
        }
      } catch (err) {
        console.warn('Firestore staff sync:', err);
      }

      // 4. Sync POS Shifts from Firestore DB (multi-device synchronization)
      try {
        const remoteShifts = await fetchShiftsFromFirestore();
        if (isMounted && remoteShifts !== null) {
          if (remoteShifts.length > 0) {
            const sorted = [...remoteShifts].sort(
              (a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime()
            );
            setShifts(sorted);
            shiftsRef.current = sorted;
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
          } else {
            // Reconcile empty remote shift collection so stale cached open shifts cannot keep inflating Cash Flow
            setShifts([]);
            shiftsRef.current = [];
            setCurrentShiftId(null);
            localStorage.removeItem('textile_shifts');
            localStorage.removeItem('textile_current_shift_id');
            idbDelete(STORES.KEYVAL, 'textile_shifts').catch(() => {});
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
        if (isMounted && remoteCashTxs !== null) {
          if (remoteCashTxs.length > 0) {
            setCashTransactions(remoteCashTxs);
            cashTransactionsRef.current = remoteCashTxs;
            localStorage.setItem('textile_cash_tx', JSON.stringify(remoteCashTxs));
          } else {
            // Clear stale cached cash register entries when remote ledger is empty
            setCashTransactions([]);
            cashTransactionsRef.current = [];
            localStorage.setItem('textile_cash_tx', JSON.stringify([]));
            idbDelete(STORES.KEYVAL, 'textile_cash_tx').catch(() => {});
          }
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

      // 5g. Sync Suppliers from Firestore DB (tombstone-aware merge + backfill only truly unsynced local suppliers)
      try {
        const remoteSuppliers = await fetchSuppliersFromFirestore();
        if (isMounted && remoteSuppliers) {
          const reconciled = reconcileCollectionWithRemote({
            entity: 'suppliers',
            remoteItems: remoteSuppliers,
            localItems: suppliersRef.current,
            tombstoneState: tombstoneStateRef.current,
            extraRemoteDeletedIds: remoteDeletedSupplierIdsFromLogs,
          });
          persistTombstones(reconciled.nextTombstoneState);
          const deletedSupplierSet = getDeletedIdSet(reconciled.nextTombstoneState, 'suppliers');

          setSuppliers((prev) => {
            const mergedMap = new Map<string, Supplier>();
            remoteSuppliers.forEach((rs) => {
              if (rs && rs.id && !deletedSupplierSet.has(rs.id)) mergedMap.set(rs.id, rs);
            });
            prev.forEach((ls) => {
              if (ls && ls.id && !deletedSupplierSet.has(ls.id) && !mergedMap.has(ls.id)) {
                mergedMap.set(ls.id, ls);
              }
            });
            const next = Array.from(mergedMap.values());
            safeLocalStorageSet('textile_suppliers', JSON.stringify(next));
            return next;
          });

          reconciled.itemsToUploadToRemote.forEach((sup) => {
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
            ensureRemoteWrite('returnVoucher.backfill', saveReturnVoucherToFirestore(lv));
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

      // 5u. Sync Supplier Transactions from Firestore DB (tombstone-aware merge + backfill only unsynced vouchers)
      try {
        const remoteSupplierTxs = await fetchSupplierTransactionsFromFirestore();
        if (isMounted && remoteSupplierTxs) {
          const reconciled = reconcileCollectionWithRemote({
            entity: 'supplierTransactions',
            remoteItems: remoteSupplierTxs,
            localItems: supplierTransactionsRef.current,
            tombstoneState: tombstoneStateRef.current,
          });
          persistTombstones(reconciled.nextTombstoneState);
          const deletedTxSet = getDeletedIdSet(reconciled.nextTombstoneState, 'supplierTransactions');
          const deletedSupSet = getDeletedIdSet(reconciled.nextTombstoneState, 'suppliers');

          setSupplierTransactions((prev) => {
            const mergedMap = new Map<string, SupplierTransaction>();
            remoteSupplierTxs.forEach((rt) => {
              if (rt && rt.id && !deletedTxSet.has(rt.id) && !(rt.supplierId && deletedSupSet.has(rt.supplierId))) {
                mergedMap.set(rt.id, rt);
              }
            });
            prev.forEach((lt) => {
              if (
                lt &&
                lt.id &&
                !deletedTxSet.has(lt.id) &&
                !(lt.supplierId && deletedSupSet.has(lt.supplierId)) &&
                !mergedMap.has(lt.id)
              ) {
                mergedMap.set(lt.id, lt);
              }
            });
            const next = Array.from(mergedMap.values());
            safeLocalStorageSet('textile_supplier_transactions', JSON.stringify(next));
            return next;
          });

          const uploadableTxs = reconciled.itemsToUploadToRemote.filter(
            (t) => !(t.supplierId && deletedSupSet.has(t.supplierId))
          );
          if (uploadableTxs.length > 0) {
            bulkSaveSupplierTransactionsToFirestore(uploadableTxs).catch((e) =>
              console.warn('Firestore supplierTransactions auto-backfill:', e)
            );
          }
        }
      } catch (err) {
        console.warn('Firestore supplierTransactions sync:', err);
      }

      // 5v. Activity Logs already fetched in step 1c (re-sync only if needed when empty)
      try {
        if (isMounted && activityLogs.length === 0) {
          const remoteLogs = await fetchActivityLogsFromFirestore();
          if (isMounted && remoteLogs && remoteLogs.length > 0) {
            setActivityLogs(remoteLogs);
            localStorage.setItem('textile_activity_logs', JSON.stringify(remoteLogs));
          }
        }
      } catch (err) {
        console.warn('Firestore activityLogs sync:', err);
      }

      // 5w. Sync Unified System Alerts from Firestore DB (+ backfill un-synced local alerts)
      try {
        const remoteSysAlerts = await fetchSystemAlertsFromFirestore();
        if (isMounted && remoteSysAlerts) {
          const remoteIds = new Set(remoteSysAlerts.map((a) => a.id));
          const missingLocal = systemAlertsRef.current.filter((la) => la && la.id && !remoteIds.has(la.id));
          if (remoteSysAlerts.length > 0) {
            setSystemAlerts((prev) => {
              const mergedMap = new Map<string, SystemAlertRecord>();
              remoteSysAlerts.forEach((ra) => {
                if (ra && ra.id) mergedMap.set(ra.id, ra);
              });
              prev.forEach((la) => {
                if (!la || !la.id) return;
                const existing = mergedMap.get(la.id);
                if (!existing || new Date(la.updatedAt || 0).getTime() > new Date(existing.updatedAt || 0).getTime()) {
                  mergedMap.set(la.id, la);
                }
              });
              const next = Array.from(mergedMap.values()).sort(
                (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
              );
              safeLocalStorageSet('textile_system_alerts', JSON.stringify(next));
              return next;
            });
          }
          if (missingLocal.length > 0) {
            bulkSaveSystemAlertsToFirestore(missingLocal).catch((e) =>
              console.warn('Firestore systemAlerts auto-backfill:', e)
            );
          }
        }
      } catch (err) {
        console.warn('Firestore systemAlerts sync:', err);
      }

      // 5m. Sync ERP Core Collections from Cloud Firestore
      try {
        const [
          remoteCoa,
          remotePeriods,
          remoteJe,
          remoteJl,
          remoteWh,
          remoteBalances,
          remoteMovements,
          remoteRfqs,
          remoteQuotes,
          remoteInvoices,
          remoteRules,
          remoteWebOrders,
        ] = await Promise.all([
          fetchErpCollection<ChartOfAccount>('chartOfAccounts'),
          fetchErpCollection<FiscalPeriod>('fiscalPeriods'),
          fetchErpCollection<JournalEntry>('journalEntries'),
          fetchErpCollection<JournalLine>('journalLines'),
          fetchErpCollection<WarehouseLocation>('warehouseLocations'),
          fetchErpCollection<StockBalance>('stockBalances'),
          fetchErpCollection<StockMovement>('stockMovements'),
          fetchErpCollection<RfqRecord>('rfqs'),
          fetchErpCollection<SupplierQuotation>('supplierQuotations'),
          fetchErpCollection<SupplierInvoice>('supplierInvoices'),
          fetchErpCollection<PricingRule>('pricingRules'),
          fetchErpCollection<StorefrontOrder>('storefrontOrders'),
        ]);
        if (!isMounted) return;
        const mergeById = <T extends { id: string }>(local: T[], remote: T[] | null): T[] => {
          if (!remote || remote.length === 0) return local;
          const map = new Map<string, T>();
          remote.forEach((r) => { if (r?.id) map.set(r.id, r); });
          local.forEach((l) => { if (l?.id && !map.has(l.id)) map.set(l.id, l); });
          return Array.from(map.values());
        };
        if (remoteCoa?.length) setChartOfAccounts((prev) => mergeById(prev, remoteCoa));
        if (remotePeriods?.length) setFiscalPeriods((prev) => mergeById(prev, remotePeriods));
        if (remoteJe?.length) setJournalEntries((prev) => mergeById(prev, remoteJe));
        if (remoteJl?.length) setJournalLines((prev) => mergeById(prev, remoteJl));
        if (remoteWh?.length) setWarehouseLocations((prev) => mergeById(prev, remoteWh));
        if (remoteBalances?.length) setStockBalances((prev) => mergeById(prev, remoteBalances));
        if (remoteMovements?.length) setStockMovements((prev) => mergeById(prev, remoteMovements));
        if (remoteRfqs?.length) setRfqs((prev) => mergeById(prev, remoteRfqs));
        if (remoteQuotes?.length) setSupplierQuotations((prev) => mergeById(prev, remoteQuotes));
        if (remoteInvoices?.length) setSupplierInvoices((prev) => mergeById(prev, remoteInvoices));
        if (remoteRules?.length) setPricingRules((prev) => mergeById(prev, remoteRules));
        if (remoteWebOrders?.length) setStorefrontOrders((prev) => mergeById(prev, remoteWebOrders));
      } catch (err) {
        console.warn('Firestore ERP collections sync:', err);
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
      if (unsubscribeSystemAlerts) unsubscribeSystemAlerts();
    };
  }, [
    isServerBackendReady,
    serverCapabilities?.effectiveAuthoritativeBackend,
    currentUserId,
    storeSettings.databaseConfig?.activeProvider,
  ]);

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

    if (isMySqlActive() || isFirestoreActive()) {
      return {
        success: false,
        error: 'Use server-verified login (loginWithServerVerification) when cloud database is active.',
      };
    }

    // Legacy synchronous login checks non-secret local accounts only; passworded accounts must use loginWithServerVerification
    const hasConfiguredSecret = Boolean(user.passwordHash || user.pinHash || user.password || user.pin);
    if (hasConfiguredSecret) {
      return {
        success: false,
        error: 'Use server-verified login (loginWithServerVerification) for salted hash verification.',
      };
    }

    if (password) {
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
    ensureRemoteWrite('syncTerminalSession', syncMySqlTerminalSession(user));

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
      ensureRemoteWrite('saveStaffLastLogin', saveStaffLastLoginToFirestore(user.id, nowStr));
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

  const applyAuthenticatedStaffSession = (
    user: StaffUser,
    opts?: { rememberMe?: boolean; expiresAt?: number }
  ) => {
    const cleanUser = sanitizeStaffForCloud(user);
    const rememberMe = opts?.rememberMe === true;
    const now = Date.now();
    const defaultTtl = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 5 * 60 * 60 * 1000;
    const expiresAt =
      typeof opts?.expiresAt === 'number' && opts.expiresAt > now ? opts.expiresAt : now + defaultTtl;
    setCurrentUserId(cleanUser.id);
    setIsAuthenticated(true);
    try {
      localStorage.setItem('textile_auth_status', 'true');
      localStorage.setItem('textile_current_user_id', cleanUser.id);
      localStorage.setItem('textile_current_view', 'pos');
      localStorage.setItem('textile_session_timestamp', now.toString());
      localStorage.setItem('textile_session_last_activity', now.toString());
      localStorage.setItem('textile_session_remember_me', rememberMe ? 'true' : 'false');
      localStorage.setItem('textile_session_expires_at', expiresAt.toString());
      sessionStorage.removeItem('textile_session_expired_notice');
    } catch {}

    const roleDefaultTab: ActiveTab =
      cleanUser.role === 'cashier' ? 'pos' :
      cleanUser.role === 'accountant' ? 'accounting' :
      cleanUser.role === 'inventory_manager' ? 'inventory' :
      cleanUser.role === 'tailor_master' || (cleanUser.role as string) === 'tailor' ? 'tailoring' :
      cleanUser.role === 'wholesale_manager' || (cleanUser.role as string) === 'wholesale_buyer' ? 'wholesale' :
      'dashboard';
    setActiveTab(roleDefaultTab);

    if (cleanUser.role !== 'super_admin' && cleanUser.assignedLocationId && cleanUser.assignedLocationId !== 'all') {
      setCurrentLocationId(cleanUser.assignedLocationId);
    }

    const nowStr = `${new Date().toISOString().slice(0, 10)} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const updatedUser = sanitizeStaffForCloud({ ...cleanUser, lastLogin: nowStr });
    if (cleanUser.isStaged) {
      setDummyStagedUsers((prev) => prev.map((u) => (u.id === cleanUser.id ? updatedUser : u)));
    } else {
      setStaffUsers((prev) => prev.map((u) => (u.id === cleanUser.id ? updatedUser : u)));
      ensureRemoteWrite('saveStaffLastLogin', saveStaffLastLoginToFirestore(cleanUser.id, nowStr));
    }

    if (typeof window !== 'undefined') {
      try {
        if (window.location.pathname === '/login') {
          window.history.replaceState(null, '', '/');
        }
      } catch {}
    }
  };

  const adoptAuthenticatedSession = (payload: {
    user: StaffUser;
    token?: string;
    rememberMe?: boolean;
    expiresAt?: number;
  }) => {
    const cleanUser = sanitizeStaffForCloud(payload.user);
    if (payload.token) {
      setInMemorySessionToken(payload.token);
    }
    setStaffUsers((prev) =>
      prev.some((u) => u.id === cleanUser.id)
        ? prev.map((u) => (u.id === cleanUser.id ? { ...u, ...cleanUser } : u))
        : [...prev, cleanUser]
    );
    applyAuthenticatedStaffSession(cleanUser, {
      rememberMe: payload.rememberMe === true,
      expiresAt: payload.expiresAt,
    });
  };

  /**
   * Server/hash-verified async login: verifies against MySQL or Firestore backend /api/auth/login
   * without exposing hashes or credential salts to the client.
   */
  const loginWithServerVerification = async (
    username: string,
    password?: string,
    rememberMe?: boolean
  ): Promise<{ success: boolean; error?: string }> => {
    const candidates: StaffUser[] = [
      ...staffUsers,
      ...dummyStagedUsers.filter((su) => !staffUsers.some((u) => u.id === su.id)),
    ];
    const authRes = await authenticateStaffMember({
      username,
      password,
      rememberMe: rememberMe === true,
      candidates,
      dbConfig: storeSettings.databaseConfig,
    });
    if (!authRes.success || !authRes.user) {
      return { success: false, error: authRes.error || 'Invalid username, password, or PIN.' };
    }
    purgeCachedCloudCredentials();
    applyAuthenticatedStaffSession(authRes.user, {
      rememberMe: authRes.rememberMe === true,
      expiresAt: authRes.expiresAt,
    });
    return { success: true };
  };

  const logout = (expiredNotice?: string) => {
    setIsAuthenticated(false);
    clearMySqlTerminalSession();
    try {
      localStorage.setItem('textile_auth_status', 'false');
      localStorage.setItem('textile_current_view', 'website');
      localStorage.removeItem('textile_current_user_id');
      localStorage.removeItem('textile_session_timestamp');
      localStorage.removeItem('textile_session_last_activity');
      localStorage.removeItem('textile_session_remember_me');
      localStorage.removeItem('textile_session_expires_at');
      localStorage.removeItem('textile_active_tab');
      if (expiredNotice) {
        sessionStorage.setItem('textile_session_expired_notice', expiredNotice);
      }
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

  // Enforce 5-hour idle expiry (when Remember Me is unchecked) and 30-day max lifetime (when checked)
  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
    const ACTIVITY_THROTTLE_MS = 30 * 1000;
    const CHECK_INTERVAL_MS = 60 * 1000;
    const REFRESH_INTERVAL_MS = 15 * 60 * 1000;

    let lastActivityWrite = Date.now();
    let lastActivitySeen = (() => {
      try {
        const stored = Number(
          localStorage.getItem('textile_session_last_activity') ||
            localStorage.getItem('textile_session_timestamp') ||
            0
        );
        return stored > 0 ? stored : Date.now();
      } catch {
        return Date.now();
      }
    })();
    let lastServerRefresh = Date.now();
    let hasActivitySinceRefresh = false;

    const recordActivity = () => {
      const now = Date.now();
      lastActivitySeen = now;
      hasActivitySinceRefresh = true;
      if (now - lastActivityWrite >= ACTIVITY_THROTTLE_MS) {
        lastActivityWrite = now;
        try {
          localStorage.setItem('textile_session_last_activity', now.toString());
        } catch {}
      }
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove'];
    events.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));

    const timer = window.setInterval(() => {
      const now = Date.now();
      let rememberMe = false;
      let expiresAt = 0;
      let storedLastActivity = lastActivitySeen;
      try {
        rememberMe = localStorage.getItem('textile_session_remember_me') === 'true';
        expiresAt = Number(localStorage.getItem('textile_session_expires_at') || 0);
        const rawStored = Number(localStorage.getItem('textile_session_last_activity') || 0);
        if (rawStored > storedLastActivity) storedLastActivity = rawStored;
      } catch {}

      if (expiresAt > 0 && now > expiresAt) {
        logout(
          rememberMe
            ? 'Your 30-day session has expired. Please sign in again.'
            : 'Your session expired after 5 hours of inactivity. Please sign in again.'
        );
        return;
      }

      if (!rememberMe && now - storedLastActivity > FIVE_HOURS_MS) {
        logout('Your session expired after 5 hours of inactivity. Please sign in again.');
        return;
      }

      if (!rememberMe && hasActivitySinceRefresh && now - lastServerRefresh >= REFRESH_INTERVAL_MS) {
        lastServerRefresh = now;
        hasActivitySinceRefresh = false;
        void refreshErpSession(storeSettings.databaseConfig).then((res) => {
          if (res.success && typeof res.expiresAt === 'number') {
            try {
              localStorage.setItem('textile_session_expires_at', res.expiresAt.toString());
            } catch {}
          } else if (res.statusCode === 401 || res.statusCode === 403) {
            logout('Your session expired or was revoked. Please sign in again.');
          }
        });
      }
    }, CHECK_INTERVAL_MS);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, recordActivity));
      window.clearInterval(timer);
    };
  }, [isAuthenticated, storeSettings.databaseConfig]);

  const switchUser = async (userId: string, pin?: string): Promise<boolean> => {
    const target = effectiveStaffUsers.find((u) => u.id === userId);
    if (!target) return false;
    if (target.active === false) {
      console.warn(`Cannot switch operator: User account ${target.name} (${target.username}) is deactivated.`);
      return false;
    }

    const suppliedPin = (pin || '').trim();
    const authRes = await authenticateStaffMember({
      username: target.username,
      password: suppliedPin,
      candidates: effectiveStaffUsers,
      dbConfig: storeSettings.databaseConfig,
    });
    if (!authRes.success || !authRes.user) {
      console.warn(`Unauthorized switchUser attempt for ${target.name}:`, authRes.error || 'Invalid credential.');
      return false;
    }

    purgeCachedCloudCredentials();
    const cleanTarget = sanitizeStaffForCloud(authRes.user);
    await syncActiveTerminalSession(cleanTarget);
    setCurrentUserId(cleanTarget.id);
    try {
      localStorage.setItem('textile_current_user_id', cleanTarget.id);
    } catch {}

    if (cleanTarget.role !== 'super_admin' && cleanTarget.assignedLocationId && cleanTarget.assignedLocationId !== 'all') {
      setCurrentLocationId(cleanTarget.assignedLocationId);
    }
    const nowStr = `${new Date().toISOString().slice(0, 10)} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    if (!cleanTarget.isStaged) {
      setStaffUsers((prev) =>
        prev.map((u) => (u.id === cleanTarget.id ? sanitizeStaffForCloud({ ...u, lastLogin: nowStr }) : u))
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
      const updated = prev.map((u) => (u.id === id ? sanitizeStaffForCloud({ ...u, active: nextActive }) : u));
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
    const rawUser: StaffUser = {
      ...userData,
      id: isSandboxSession ? `usr_dummy_${Date.now()}` : `usr_${Date.now()}`,
      createdAt: new Date().toISOString().slice(0, 10),
      ...(isSandboxSession ? { isStaged: true, stagedStatus: 'pending' as const } : {}),
    };
    const sanitized = sanitizeStaffForCloud(rawUser);

    if (isSandboxSession) {
      void persistStaffCredentialUpdate({
        user: sanitized,
        updates: { username: rawUser.username, password: userData.password, pin: userData.pin, role: rawUser.role },
      });
      setDummyStagedUsers((prev) => [...prev, sanitized]);
      enqueueDummyApproval({
        actionType: 'create_user',
        title: `Create Dummy User: ${sanitized.name}`,
        description: `Role: ${sanitized.role.replace('_', ' ')} | Username: @${sanitized.username}`,
        targetId: sanitized.id,
        payload: sanitized,
      });
      return sanitized;
    }

    setStaffUsers((prev) => [...prev, sanitized]);
    void persistStaffCredentialUpdate({
      user: sanitized,
      updates: { username: rawUser.username, password: userData.password, pin: userData.pin, role: rawUser.role },
    });
    return sanitized;
  };

  const updateStaffUser = (id: string, updates: Partial<StaffUser>) => {
    const { password: pwd, pin: nextPin, ...publicUpdates } = updates;
    const cleanPublic = sanitizeStaffForCloud({ ...publicUpdates } as StaffUser);

    if (isSandboxSession) {
      const existingStaged = dummyStagedUsers.find((u) => u.id === id);
      if (existingStaged) {
        setDummyStagedUsers((prev) => prev.map((u) => (u.id === id ? sanitizeStaffForCloud({ ...u, ...cleanPublic }) : u)));
        if (pwd || nextPin) {
          void persistStaffCredentialUpdate({
            user: existingStaged,
            updates: { username: publicUpdates.username, password: pwd, pin: nextPin, role: publicUpdates.role },
          });
        }
        setDummyPendingApprovals((prev) =>
          prev.map((a) =>
            a.status === 'pending' && a.actionType === 'create_user' && a.targetId === id
              ? { ...a, payload: sanitizeStaffForCloud({ ...a.payload, ...cleanPublic }) }
              : a
          )
        );
      } else {
        const target = staffUsers.find((u) => u.id === id);
        enqueueDummyApproval({
          actionType: 'update_user',
          title: `Update Staff User: ${target?.name || id}`,
          description: `Modified fields: ${Object.keys(publicUpdates).join(', ')}`,
          targetId: id,
          payload: cleanPublic,
        });
      }
      return;
    }

    let updatedUserObj: StaffUser | undefined;
    setStaffUsers((prev) => {
      const updated = prev.map((u) => {
        if (u.id !== id) return u;
        const merged = sanitizeStaffForCloud({ ...u, ...publicUpdates });
        updatedUserObj = merged;
        return merged;
      });
      return updated;
    });
    const baseUser = updatedUserObj || staffUsers.find((u) => u.id === id);
    if (baseUser) {
      void persistStaffCredentialUpdate({
        user: { ...baseUser, ...publicUpdates },
        updates: { username: publicUpdates.username, password: pwd, pin: nextPin, role: publicUpdates.role },
      })
        .then((res) => {
          if (!res.success) {
            reportRemoteSyncFailure('staff.updateStaffUser', res.error || 'Failed to persist staff update on server.');
          }
        })
        .catch((err) => reportRemoteSyncFailure('staff.updateStaffUser', err));
    }
  };

  const addStaffUserAsync = async (
    userData: Omit<StaffUser, 'id' | 'createdAt'>
  ): Promise<{ success: boolean; user?: StaffUser; error?: string }> => {
    const rawUser: StaffUser = {
      ...userData,
      id: isSandboxSession ? `usr_dummy_${Date.now()}` : `usr_${Date.now()}`,
      createdAt: new Date().toISOString().slice(0, 10),
      ...(isSandboxSession ? { isStaged: true, stagedStatus: 'pending' as const } : {}),
    };
    const sanitized = sanitizeStaffForCloud(rawUser);

    try {
      const res = await persistStaffCredentialUpdate({
        user: sanitized,
        updates: { username: rawUser.username, password: userData.password, pin: userData.pin, role: rawUser.role },
      });
      if (!res.success) {
        return { success: false, error: res.error || 'Failed to create staff account on the authoritative server.' };
      }
      if (isSandboxSession) {
        setDummyStagedUsers((prev) => [...prev, sanitized]);
        enqueueDummyApproval({
          actionType: 'create_user',
          title: `Create Dummy User: ${sanitized.name}`,
          description: `Role: ${sanitized.role.replace('_', ' ')} | Username: @${sanitized.username}`,
          targetId: sanitized.id,
          payload: sanitized,
        });
      } else {
        setStaffUsers((prev) => [...prev, sanitized]);
      }
      return { success: true, user: sanitized };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to create staff account on the server.' };
    }
  };

  const updateStaffUserAsync = async (
    id: string,
    updates: Partial<StaffUser>
  ): Promise<{ success: boolean; error?: string }> => {
    const { password: pwd, pin: nextPin, ...publicUpdates } = updates;
    const cleanPublic = sanitizeStaffForCloud({ ...publicUpdates } as StaffUser);

    if (isSandboxSession) {
      const existingStaged = dummyStagedUsers.find((u) => u.id === id);
      if (existingStaged) {
        if (pwd || nextPin) {
          const res = await persistStaffCredentialUpdate({
            user: { ...existingStaged, ...publicUpdates },
            updates: { username: publicUpdates.username, password: pwd, pin: nextPin, role: publicUpdates.role },
          });
          if (!res.success) {
            return { success: false, error: res.error || 'Failed to update staff credentials on server.' };
          }
        }
        setDummyStagedUsers((prev) =>
          prev.map((u) => (u.id === id ? sanitizeStaffForCloud({ ...u, ...cleanPublic }) : u))
        );
        setDummyPendingApprovals((prev) =>
          prev.map((a) =>
            a.status === 'pending' && a.actionType === 'create_user' && a.targetId === id
              ? { ...a, payload: sanitizeStaffForCloud({ ...a.payload, ...cleanPublic }) }
              : a
          )
        );
        return { success: true };
      }
      const target = staffUsers.find((u) => u.id === id);
      enqueueDummyApproval({
        actionType: 'update_user',
        title: `Update Staff User: ${target?.name || id}`,
        description: `Modified fields: ${Object.keys(publicUpdates).join(', ')}`,
        targetId: id,
        payload: cleanPublic,
      });
      return { success: true };
    }

    const baseUser = staffUsers.find((u) => u.id === id);
    if (!baseUser) {
      return { success: false, error: 'Staff account not found.' };
    }

    try {
      const res = await persistStaffCredentialUpdate({
        user: { ...baseUser, ...publicUpdates },
        updates: { username: publicUpdates.username, password: pwd, pin: nextPin, role: publicUpdates.role },
      });
      if (!res.success) {
        return { success: false, error: res.error || 'Could not save staff changes on the authoritative server.' };
      }
      setStaffUsers((prev) =>
        prev.map((u) => (u.id === id ? sanitizeStaffForCloud({ ...u, ...publicUpdates }) : u))
      );
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not save staff changes on the server.' };
    }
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

    const base = storeSettingsRef.current || storeSettings;
    const currentRolePerms = base.rolePermissions?.[role] || DEFAULT_ROLE_PERMISSIONS[role];
    const updated: StoreSettings = sanitizeStoreSettingsForClientStorage({
      ...base,
      rolePermissions: {
        ...base.rolePermissions,
        [role]: {
          ...currentRolePerms,
          ...permissions,
        },
      },
    });
    storeSettingsRef.current = updated;
    setStoreSettings(updated);
    safeLocalStorageSet('textile_settings', JSON.stringify(updated));
    idbSet(STORES.KEYVAL, 'textile_settings', updated).catch(() => {});
    if (isMySqlActive() || isFirestoreActive()) {
      ensureRemoteWrite('updateRolePermissions.saveSettings', saveStoreSettingsToFirestore(updated));
    }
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

    // 2. If the user has specific allowedModules defined (including empty []), enforce strictly for main nav tabs
    //    (Skip 'dashboard' because dashboard is always the home screen; also allow 'settings' when user has explicit allowedSettingsTabs)
    if (Array.isArray(currentUser.allowedModules)) {
      const hasSettingsTabAccess =
        module === 'settings' &&
        Array.isArray(currentUser.allowedSettingsTabs) &&
        currentUser.allowedSettingsTabs.length > 0;
      if (module !== 'dashboard' && !hasSettingsTabAccess && !currentUser.allowedModules.includes(module as ActiveTab)) {
        return false;
      }
    }

    // 3. High-level module permissions check using checkPermission (respects user custom overrides and role matrix)
    const rolePerms = effectiveStoreSettings.rolePermissions?.[currentUser.role] || DEFAULT_ROLE_PERMISSIONS[currentUser.role];
    if (module === 'pos' && !checkPermission('canAccessPos')) return false;
    if (module === 'inventory' && !checkPermission('canManageInventory') && feature !== 'export_inventory' && feature !== 'view_catalog' && feature !== 'unit_converter') return false;
    if (module === 'transfers' && !checkPermission('canTransferStock')) return false;
    if (module === 'tailoring' && !checkPermission('canManageTailoring')) return false;
    if (module === 'day_closing' && !checkPermission('canAccessDayClosing')) return false;
    if (module === 'accounting' && !checkPermission('canAccessAccounting')) return false;
    if (module === 'vendors' && !checkPermission('canManageVendors')) return false;
    if (module === 'wholesale' && !checkPermission('canManageWholesale')) return false;
    if (module === 'reports' && !checkPermission('canViewReports')) return false;
    if (module === 'settings') {
      const hasAnySettingsOverride =
        feature === 'activity_logs_view'
          ? checkPermission('canViewAuditLogs')
          : (Array.isArray(currentUser.allowedSettingsTabs) && currentUser.allowedSettingsTabs.length > 0) ||
            Boolean(currentUser.customFeatureOverrides?.[`settings:${feature}`]) ||
            Boolean(effectiveStoreSettings.roleModuleFeatures?.[currentUser.role]?.[`settings:${feature}`]);
      if (!checkPermission('canManageSettings') && !hasAnySettingsOverride) return false;
    }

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

    const base = storeSettingsRef.current || storeSettings;
    const fullKey = `${module}:${feature}`;
    const currentRoleFeatures = base.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {};
    const updated: StoreSettings = sanitizeStoreSettingsForClientStorage({
      ...base,
      roleModuleFeatures: {
        ...base.roleModuleFeatures,
        [role]: {
          ...currentRoleFeatures,
          [fullKey]: enabled,
        },
      },
    });
    storeSettingsRef.current = updated;
    setStoreSettings(updated);
    safeLocalStorageSet('textile_settings', JSON.stringify(updated));
    idbSet(STORES.KEYVAL, 'textile_settings', updated).catch(() => {});
    if (isMySqlActive() || isFirestoreActive()) {
      ensureRemoteWrite('updateRoleModuleFeature.saveSettings', saveStoreSettingsToFirestore(updated));
    }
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

    const base = storeSettingsRef.current || storeSettings;
    const currentRoleFeatures = { ...(base.roleModuleFeatures?.[role] || DEFAULT_ROLE_MODULE_FEATURES[role] || {}) };
    Object.keys(DEFAULT_ROLE_MODULE_FEATURES[role] || {}).forEach((key) => {
      if (key.startsWith(`${moduleId}:`)) {
        currentRoleFeatures[key] = enabled;
      }
    });
    const updated: StoreSettings = sanitizeStoreSettingsForClientStorage({
      ...base,
      roleModuleFeatures: {
        ...base.roleModuleFeatures,
        [role]: currentRoleFeatures,
      },
    });
    storeSettingsRef.current = updated;
    setStoreSettings(updated);
    safeLocalStorageSet('textile_settings', JSON.stringify(updated));
    idbSet(STORES.KEYVAL, 'textile_settings', updated).catch(() => {});
    if (isMySqlActive() || isFirestoreActive()) {
      ensureRemoteWrite('setRoleAllModuleFeatures.saveSettings', saveStoreSettingsToFirestore(updated));
    }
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
    if (isMySqlActive() || isFirestoreActive()) {
      ensureRemoteWrite(
        'addLocation.save',
        commitOperationalOps([
          {
            op: 'set',
            collection: 'locations',
            docId: newLoc.id,
            data: newLoc as Record<string, any>,
          },
        ]).then((r) => r.success)
      );
    }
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
    const existingLoc = locations.find((loc) => loc.id === id);
    const mergedLoc: Location | null = existingLoc ? { ...existingLoc, ...updates } : null;
    setLocations((prev) =>
      prev.map((loc) => (loc.id === id ? { ...loc, ...updates } : loc))
    );
    if (mergedLoc && (isMySqlActive() || isFirestoreActive())) {
      ensureRemoteWrite(
        'updateLocation.save',
        commitOperationalOps([
          {
            op: 'set',
            collection: 'locations',
            docId: id,
            data: mergedLoc as Record<string, any>,
          },
        ]).then((r) => r.success)
      );
    }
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
    if (isMySqlActive() || isFirestoreActive()) {
      ensureRemoteWrite(
        'deleteLocation.delete',
        commitOperationalOps([
          {
            op: 'delete',
            collection: 'locations',
            docId: id,
          },
        ]).then((r) => r.success)
      );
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
      // Always preserve alert clearing & resolution ledgers so saving unrelated Settings never revives cleared Dashboard alerts
      acknowledgedSecurityAlertIds: Array.from(new Set([...(base.acknowledgedSecurityAlertIds || []), ...(updates.acknowledgedSecurityAlertIds || [])])).slice(0, 2000),
      resolvedSecurityAlertIds: Array.from(new Set([...(base.resolvedSecurityAlertIds || []), ...(updates.resolvedSecurityAlertIds || [])])).slice(0, 2000),
      clearedSecurityAlertIds: Array.from(new Set([...(base.clearedSecurityAlertIds || []), ...(updates.clearedSecurityAlertIds || [])])).slice(0, 2000),
      resolvedOperationalAlertIds: Array.from(new Set([...(base.resolvedOperationalAlertIds || []), ...(updates.resolvedOperationalAlertIds || [])])).slice(0, 2000),
      clearedOperationalAlertIds: Array.from(new Set([...(base.clearedOperationalAlertIds || []), ...(updates.clearedOperationalAlertIds || [])])).slice(0, 2000),
      resolvedFloatAlertIds: Array.from(new Set([...(base.resolvedFloatAlertIds || []), ...(updates.resolvedFloatAlertIds || [])])).slice(0, 2000),
      clearedFloatAlertIds: Array.from(new Set([...(base.clearedFloatAlertIds || []), ...(updates.clearedFloatAlertIds || [])])).slice(0, 2000),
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
      dashboardSettings: updates.dashboardSettings
        ? {
            ...(base.dashboardSettings || {}),
            ...updates.dashboardSettings,
          }
        : base.dashboardSettings,
      chequeManagerSettings: updates.chequeManagerSettings
        ? {
            ...(base.chequeManagerSettings || {}),
            ...updates.chequeManagerSettings,
          }
        : base.chequeManagerSettings,
      featureModules: updates.featureModules
        ? {
            ...(base.featureModules || {}),
            ...updates.featureModules,
          }
        : base.featureModules,
      navbarKpiSettings: updates.navbarKpiSettings
        ? {
            ...(base.navbarKpiSettings || {}),
            ...updates.navbarKpiSettings,
          }
        : base.navbarKpiSettings,
      bulkImageSettings: updates.bulkImageSettings
        ? {
            ...(base.bulkImageSettings || {}),
            ...updates.bulkImageSettings,
          }
        : base.bulkImageSettings,
      branchChatSettings: updates.branchChatSettings
        ? {
            ...(base.branchChatSettings || {}),
            ...updates.branchChatSettings,
          }
        : base.branchChatSettings,
      whatsAppSettings: updates.whatsAppSettings
        ? {
            ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
            ...(base.whatsAppSettings || {}),
            ...updates.whatsAppSettings,
            templates: {
              ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates,
              ...(base.whatsAppSettings?.templates || {}),
              ...(updates.whatsAppSettings.templates || {}),
            },
          }
        : base.whatsAppSettings,
    };

    const sanitizedUpdated = sanitizeStoreSettingsForClientStorage(updated);
    storeSettingsRef.current = sanitizedUpdated;
    setStoreSettings(sanitizedUpdated);
    safeLocalStorageSet('textile_settings', JSON.stringify(sanitizedUpdated));
    idbSet(STORES.KEYVAL, 'textile_settings', sanitizedUpdated);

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

  const buildLocalBackupSnapshotObject = (): Record<string, any> => {
    const chequeManagerSettings = loadChequeSettings();
    const raw = {
      version: '2.7',
      exportedAt: new Date().toISOString(),
      sourceBackend: isMySqlActive() ? 'mysql' : isFirestoreActive() ? 'firestore' : 'local',
      storeSettings,
      chequeManagerSettings,
      locations,
      staffUsers,
      fabrics,
      suppliers,
      supplierTransactions,
      supplierPaymentReminders,
      vendorReturns,
      bankAccounts,
      sales,
      returns,
      returnVouchers,
      customers,
      customerCreditAccounts,
      customerCreditTxs,
      cheques,
      cashTransactions,
      handExchanges,
      wholesaleOrders,
      purchaseOrders,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      tailoringOrders,
      dayClosingReports,
      stockTransferNotes,
      stockTransfers,
      interBranchSettlements,
      fabricRemnants,
      shifts,
      activityLogs,
      whatsAppNotifications,
      whatsAppCampaigns,
      whatsAppCrmRules,
      branchChats,
      storefrontSessions,
      floatDiscrepancyAlerts,
      systemAlerts,
      chartOfAccounts,
      fiscalPeriods,
      journalEntries,
      journalLines,
      warehouseLocations,
      stockBalances,
      stockMovements,
      inventoryCostSnapshots,
      rfqs,
      supplierQuotations,
      supplierInvoices,
      paymentAllocations,
      auditEvents,
      pricingRules,
      storefrontOrders,
    };
    return sanitizeBackupForExport(raw);
  };

  const exportAllData = (): string => {
    return JSON.stringify(buildLocalBackupSnapshotObject(), null, 2);
  };

  const exportFullSystemBackup = async (): Promise<{
    json: string;
    source: 'mysql' | 'firestore' | 'local';
    recordCount: number;
    warning?: string;
  }> => {
    const chequeManagerSettings = loadChequeSettings();

    if (isMySqlActive()) {
      const serverRes = await exportMySqlSystemBackup(storeSettingsRef.current?.databaseConfig);
      if (serverRes.success && serverRes.snapshot) {
        const sanitized = sanitizeBackupForExport({
          ...serverRes.snapshot,
          sourceBackend: 'mysql',
          chequeManagerSettings,
        });
        const warn =
          serverRes.errors.length > 0
            ? `Backup exported with ${serverRes.errors.length} table notice(s): ${serverRes.errors.slice(0, 2).join('; ')}`
            : undefined;
        return {
          json: JSON.stringify(sanitized, null, 2),
          source: 'mysql',
          recordCount: serverRes.totalRecords,
          warning: warn,
        };
      }
      const fallback = buildLocalBackupSnapshotObject();
      const summary = summarizeBackupSnapshot(fallback);
      return {
        json: JSON.stringify(fallback, null, 2),
        source: 'local',
        recordCount: summary.totalRecords,
        warning: `Exported cached workspace data (${serverRes.errors[0] || 'MySQL server export unavailable'}).`,
      };
    }

    if (isFirestoreActive()) {
      const serverRes = await exportAllDataFromFirestore();
      if (serverRes.success && serverRes.snapshot) {
        const sanitized = sanitizeBackupForExport({
          ...serverRes.snapshot,
          sourceBackend: 'firestore',
          chequeManagerSettings,
        });
        const warn =
          serverRes.errors.length > 0
            ? `Backup exported with ${serverRes.errors.length} collection notice(s): ${serverRes.errors.slice(0, 2).join('; ')}`
            : undefined;
        return {
          json: JSON.stringify(sanitized, null, 2),
          source: 'firestore',
          recordCount: serverRes.totalRecords,
          warning: warn,
        };
      }
      const fallback = buildLocalBackupSnapshotObject();
      const summary = summarizeBackupSnapshot(fallback);
      return {
        json: JSON.stringify(fallback, null, 2),
        source: 'local',
        recordCount: summary.totalRecords,
        warning: `Exported cached workspace data (${serverRes.errors[0] || 'Firestore server export unavailable'}).`,
      };
    }

    const localSnap = buildLocalBackupSnapshotObject();
    const summary = summarizeBackupSnapshot(localSnap);
    return {
      json: JSON.stringify(localSnap, null, 2),
      source: 'local',
      recordCount: summary.totalRecords,
    };
  };

  const applyParsedBackupLocally = (parsed: Record<string, any>): void => {
    if (parsed.locations && Array.isArray(parsed.locations)) {
      setLocations(parsed.locations);
      safeLocalStorageSet('textile_locations', JSON.stringify(parsed.locations));
    }
    if (parsed.storeSettings && typeof parsed.storeSettings === 'object') {
      const preserved = mergePreservedStoreSettings(
        parsed.storeSettings as StoreSettings,
        storeSettingsRef.current || storeSettings
      );
      storeSettingsRef.current = preserved;
      setStoreSettings(preserved);
      const safeForStorage = sanitizeStoreSettingsForClientStorage(preserved);
      safeLocalStorageSet('textile_settings', JSON.stringify(safeForStorage));
      idbSet(STORES.KEYVAL, 'textile_settings', safeForStorage).catch(() => {});
    }
    if (parsed.chequeManagerSettings && typeof parsed.chequeManagerSettings === 'object') {
      try {
        saveChequeSettings({
          ...loadChequeSettings(),
          ...parsed.chequeManagerSettings,
        });
      } catch {}
    }
    if (parsed.staffUsers && Array.isArray(parsed.staffUsers)) {
      // Preserve existing passwords/PINs if imported user record has redacted credentials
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
    if (parsed.fabrics && Array.isArray(parsed.fabrics)) {
      setFabrics(parsed.fabrics.map((f: FabricItem) => ({
        ...f,
        stockByLocation: f?.stockByLocation && typeof f.stockByLocation === 'object' ? f.stockByLocation : {},
      })));
    }
    if (parsed.suppliers && Array.isArray(parsed.suppliers)) setSuppliers(parsed.suppliers);
    if (parsed.supplierTransactions && Array.isArray(parsed.supplierTransactions)) setSupplierTransactions(parsed.supplierTransactions);
    if (parsed.supplierPaymentReminders && Array.isArray(parsed.supplierPaymentReminders)) setSupplierPaymentReminders(parsed.supplierPaymentReminders);
    if (parsed.vendorReturns && Array.isArray(parsed.vendorReturns)) setVendorReturns(parsed.vendorReturns);
    if (parsed.bankAccounts && Array.isArray(parsed.bankAccounts)) setBankAccounts(parsed.bankAccounts);
    if (parsed.sales && Array.isArray(parsed.sales)) setSales(parsed.sales);
    if (parsed.returns && Array.isArray(parsed.returns)) setReturns(parsed.returns);
    if (parsed.returnVouchers && Array.isArray(parsed.returnVouchers)) setReturnVouchers(parsed.returnVouchers);
    if (parsed.customers && Array.isArray(parsed.customers)) setCustomers(parsed.customers);
    if (parsed.customerCreditAccounts && Array.isArray(parsed.customerCreditAccounts)) setCustomerCreditAccounts(parsed.customerCreditAccounts);
    if (parsed.customerCreditTxs && Array.isArray(parsed.customerCreditTxs)) setCustomerCreditTxs(parsed.customerCreditTxs);
    if (parsed.cheques && Array.isArray(parsed.cheques)) setCheques(parsed.cheques);
    if (parsed.cashTransactions && Array.isArray(parsed.cashTransactions)) setCashTransactions(parsed.cashTransactions);
    if (parsed.handExchanges && Array.isArray(parsed.handExchanges)) setHandExchanges(parsed.handExchanges);
    if (parsed.wholesaleOrders && Array.isArray(parsed.wholesaleOrders)) setWholesaleOrders(parsed.wholesaleOrders);
    if (parsed.purchaseOrders && Array.isArray(parsed.purchaseOrders)) setPurchaseOrders(parsed.purchaseOrders);
    if (parsed.inwardPurchaseOrders && Array.isArray(parsed.inwardPurchaseOrders)) setInwardPurchaseOrders(parsed.inwardPurchaseOrders);
    if (parsed.goodsReceivedNotes && Array.isArray(parsed.goodsReceivedNotes)) setGoodsReceivedNotes(parsed.goodsReceivedNotes);
    if (parsed.tailoringOrders && Array.isArray(parsed.tailoringOrders)) setTailoringOrders(parsed.tailoringOrders);
    if (parsed.dayClosingReports && Array.isArray(parsed.dayClosingReports)) setDayClosingReports(parsed.dayClosingReports);
    if (parsed.stockTransferNotes && Array.isArray(parsed.stockTransferNotes)) setStockTransferNotes(parsed.stockTransferNotes);
    if (parsed.stockTransfers && Array.isArray(parsed.stockTransfers)) setStockTransfers(parsed.stockTransfers);
    if (parsed.interBranchSettlements && Array.isArray(parsed.interBranchSettlements)) setInterBranchSettlements(parsed.interBranchSettlements);
    if (parsed.fabricRemnants && Array.isArray(parsed.fabricRemnants)) setFabricRemnants(parsed.fabricRemnants);
    if (parsed.shifts && Array.isArray(parsed.shifts)) setShifts(parsed.shifts);
    if (parsed.activityLogs && Array.isArray(parsed.activityLogs)) setActivityLogs(parsed.activityLogs);
    if (parsed.whatsAppNotifications && Array.isArray(parsed.whatsAppNotifications)) {
      setWhatsAppNotifications(parsed.whatsAppNotifications.map(normalizeWhatsAppNotification));
    }
    if (parsed.whatsAppCampaigns && Array.isArray(parsed.whatsAppCampaigns)) {
      setWhatsAppCampaigns(parsed.whatsAppCampaigns.map(normalizeWhatsAppCampaign));
    }
    if (parsed.whatsAppCrmRules && Array.isArray(parsed.whatsAppCrmRules)) {
      setWhatsAppCrmRules(parsed.whatsAppCrmRules.map(normalizeWhatsAppCrmRule));
    }
    if (parsed.branchChats && Array.isArray(parsed.branchChats)) setBranchChats(parsed.branchChats);
    if (parsed.storefrontSessions && Array.isArray(parsed.storefrontSessions)) setStorefrontSessions(parsed.storefrontSessions);
    if (parsed.floatDiscrepancyAlerts && Array.isArray(parsed.floatDiscrepancyAlerts)) setFloatDiscrepancyAlerts(parsed.floatDiscrepancyAlerts);
    if (parsed.systemAlerts && Array.isArray(parsed.systemAlerts)) setSystemAlerts(parsed.systemAlerts);
    if (parsed.chartOfAccounts && Array.isArray(parsed.chartOfAccounts)) setChartOfAccounts(parsed.chartOfAccounts);
    if (parsed.fiscalPeriods && Array.isArray(parsed.fiscalPeriods)) setFiscalPeriods(parsed.fiscalPeriods);
    if (parsed.journalEntries && Array.isArray(parsed.journalEntries)) setJournalEntries(parsed.journalEntries);
    if (parsed.journalLines && Array.isArray(parsed.journalLines)) setJournalLines(parsed.journalLines);
    if (parsed.warehouseLocations && Array.isArray(parsed.warehouseLocations)) setWarehouseLocations(parsed.warehouseLocations);
    if (parsed.stockBalances && Array.isArray(parsed.stockBalances)) setStockBalances(parsed.stockBalances);
    if (parsed.stockMovements && Array.isArray(parsed.stockMovements)) setStockMovements(parsed.stockMovements);
    if (parsed.inventoryCostSnapshots && Array.isArray(parsed.inventoryCostSnapshots)) setInventoryCostSnapshots(parsed.inventoryCostSnapshots);
    if (parsed.rfqs && Array.isArray(parsed.rfqs)) setRfqs(parsed.rfqs);
    if (parsed.supplierQuotations && Array.isArray(parsed.supplierQuotations)) setSupplierQuotations(parsed.supplierQuotations);
    if (parsed.supplierInvoices && Array.isArray(parsed.supplierInvoices)) setSupplierInvoices(parsed.supplierInvoices);
    if (parsed.paymentAllocations && Array.isArray(parsed.paymentAllocations)) setPaymentAllocations(parsed.paymentAllocations);
    if (parsed.auditEvents && Array.isArray(parsed.auditEvents)) setAuditEvents(parsed.auditEvents);
    if (parsed.pricingRules && Array.isArray(parsed.pricingRules)) setPricingRules(parsed.pricingRules);
    if (parsed.storefrontOrders && Array.isArray(parsed.storefrontOrders)) setStorefrontOrders(parsed.storefrontOrders);
  };

  const importAllData = (jsonData: string): boolean => {
    try {
      const parsedRaw = JSON.parse(jsonData);
      const validation = validateBackupJsonStructure(parsedRaw);
      if (!validation.valid) {
        console.error('Backup validation failed:', validation.reason);
        return false;
      }
      const parsed = stripPrototypePollutionDeep(parsedRaw);
      applyParsedBackupLocally(parsed);
      return true;
    } catch (e) {
      console.error('Failed to parse and import backup data:', e);
      return false;
    }
  };

  const restoreFullSystemBackup = async (
    jsonData: string,
    options?: { mode?: 'merge' | 'replace' }
  ): Promise<{
    success: boolean;
    localApplied: boolean;
    remoteSynced: boolean;
    backend: 'mysql' | 'firestore' | 'local';
    restoredCount: number;
    errors: string[];
    message: string;
  }> => {
    const mode: 'merge' | 'replace' = options?.mode === 'replace' ? 'replace' : 'merge';
    let parsedRaw: any;
    try {
      parsedRaw = JSON.parse(jsonData);
    } catch (err: any) {
      return {
        success: false,
        localApplied: false,
        remoteSynced: false,
        backend: isMySqlActive() ? 'mysql' : isFirestoreActive() ? 'firestore' : 'local',
        restoredCount: 0,
        errors: [err?.message || 'Invalid JSON file.'],
        message: 'Restore failed: Backup file is not valid JSON.',
      };
    }

    const validation = validateBackupJsonStructure(parsedRaw);
    if (!validation.valid) {
      return {
        success: false,
        localApplied: false,
        remoteSynced: false,
        backend: isMySqlActive() ? 'mysql' : isFirestoreActive() ? 'firestore' : 'local',
        restoredCount: 0,
        errors: [validation.reason || 'Invalid backup schema.'],
        message: `Restore failed: ${validation.reason || 'Invalid backup schema.'}`,
      };
    }

    const parsed = stripPrototypePollutionDeep(parsedRaw) as Record<string, any>;
    const summary = summarizeBackupSnapshot(parsed);

    if (isMySqlActive()) {
      const serverRes = await restoreMySqlSystemBackup(
        parsed,
        mode,
        storeSettingsRef.current?.databaseConfig
      );
      if (!serverRes.success) {
        return {
          success: false,
          localApplied: false,
          remoteSynced: false,
          backend: 'mysql',
          restoredCount: 0,
          errors: serverRes.errors,
          message: `MySQL restore failed: ${serverRes.errors[0] || 'Server rejected restore.'}`,
        };
      }
      applyParsedBackupLocally(parsed);
      await refreshStorageEstimate().catch(() => {});
      return {
        success: true,
        localApplied: true,
        remoteSynced: true,
        backend: 'mysql',
        restoredCount: serverRes.restoredCount,
        errors: serverRes.errors,
        message: `Restored ${serverRes.restoredCount.toLocaleString()} record(s) to MySQL (${mode} mode) and refreshed the workspace.`,
      };
    }

    if (isFirestoreActive()) {
      const preservedSettings = parsed.storeSettings
        ? mergePreservedStoreSettings(parsed.storeSettings, storeSettingsRef.current || storeSettings)
        : undefined;
      const fsRes = await pushAllLocalDataToFirestore({
        ...parsed,
        ...(preservedSettings ? { storeSettings: preservedSettings } : {}),
        posShifts: parsed.shifts || parsed.posShifts,
      });
      if (!fsRes.success && fsRes.pushedCount === 0) {
        return {
          success: false,
          localApplied: false,
          remoteSynced: false,
          backend: 'firestore',
          restoredCount: 0,
          errors: fsRes.errors,
          message: `Firestore restore failed: ${fsRes.errors[0] || 'Server rejected restore.'}`,
        };
      }
      applyParsedBackupLocally(parsed);
      await refreshStorageEstimate().catch(() => {});
      return {
        success: fsRes.errors.length === 0,
        localApplied: true,
        remoteSynced: true,
        backend: 'firestore',
        restoredCount: fsRes.pushedCount,
        errors: fsRes.errors,
        message:
          fsRes.errors.length === 0
            ? `Restored ${fsRes.pushedCount.toLocaleString()} record(s) to Cloud Firestore and refreshed the workspace.`
            : `Restored ${fsRes.pushedCount.toLocaleString()} record(s) to Cloud Firestore with notice: ${fsRes.errors[0]}`,
      };
    }

    applyParsedBackupLocally(parsed);
    await refreshStorageEstimate().catch(() => {});
    return {
      success: true,
      localApplied: true,
      remoteSynced: false,
      backend: 'local',
      restoredCount: summary.totalRecords,
      errors: [],
      message: `Restored ${summary.totalRecords.toLocaleString()} record(s) to local storage.`,
    };
  };

  // Helper: Cart management
  const addToCart = (
    fabric: FabricItem,
    quantity: number = 1,
    customUnitPrice?: number,
    variantLabel?: string,
    variant?: { id: string; color: string; size: string },
    priceType?: 'retail' | 'wholesale'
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
          item.unitPrice === validUnitPrice &&
          (item.priceType || 'retail') === (priceType || 'retail')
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

      // Skip auto retail offer discount when billing at wholesale tier price
      if (hasAutoDiscount && autoDiscVal > 0 && priceType !== 'wholesale') {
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
          ...(priceType ? { priceType, pricingTierApplied: priceType } : {}),
        },
      ];
    });
  };

  const repriceCartForMode = (mode: 'retail' | 'wholesale'): number => {
    let changedCount = 0;
    setCart((prev) =>
      prev.map((item) => {
        if (item.isReturn || item.isReturnVoucherRedemption) return item;
        const fab = item.fabric;
        const matchedVariant = item.selectedVariantId && Array.isArray(fab.variants)
          ? fab.variants.find((v) => v.id === item.selectedVariantId)
          : undefined;
        const baseRetail = Number(matchedVariant?.retailPrice ?? fab.retailPrice ?? 0);
        const baseWholesale = Number(matchedVariant?.wholesalePrice ?? fab.wholesalePrice ?? 0);
        const useWholesale = mode === 'wholesale' && baseWholesale > 0 && baseWholesale < baseRetail;
        const targetPrice = useWholesale ? baseWholesale : baseRetail;
        if (item.unitPrice !== targetPrice || item.priceType !== mode) {
          changedCount += 1;
        }
        return {
          ...item,
          unitPrice: targetPrice,
          lockedUnitPriceAfterDiscount: undefined,
          customLineTotal: undefined,
          priceType: mode,
          pricingTierApplied: useWholesale ? 'wholesale' : 'retail',
          ...(useWholesale ? { discountPercent: 0, discountAmount: 0 } : {}),
        };
      })
    );
    return changedCount;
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

    persistTombstones(unmarkDeletedIds(tombstoneStateRef.current, 'fabrics', [id]));
    setFabrics((prev) => [fabricItem, ...prev]);
    ensureRemoteWrite(
      'addFabric.saveFabric',
      saveFabricToFirestore(fabricItem),
      () => setFabrics((prev) => prev.filter((f) => f.id !== id))
    );

    // Check below-cost retail/wholesale pricing alert on creation
    const belowCostViolations = detectBelowCostProductPricing(fabricItem);
    if (belowCostViolations.length > 0) {
      logBelowCostViolations(belowCostViolations, 'Product Added Below Cost in Inventory');
    }

    // Authoritative persistence is handled exclusively by /api/erp/fabrics/save above for both Firestore and MySQL.

    // If sourced from a supplier and requested to record in supplier account
    if (newFabric.sourceType === 'supplier' && newFabric.supplierId && supplierBilling?.recordInAccount) {
      const supplier = suppliers.find((s) => s.id === newFabric.supplierId);
      const supplierName = supplier?.name || newFabric.supplierName || 'Supplier';
      const totalUnits = Object.values(newFabric.stockByLocation || {}).reduce((sum, qty) => sum + (qty || 0), 0) || 1;
      const costAmount = supplierBilling.totalCost ?? Number((newFabric.costPrice * totalUnits).toFixed(2));
      const billRef = supplierBilling.billRef || newFabric.purchaseBillRef || `PB-${Date.now().toString().slice(-6)}`;
      const isPaid = supplierBilling.paymentStatus === 'paid';
      const now = new Date().toISOString().slice(0, 10);
      const unitLabel = newFabric.unit === 'pieces' ? 'pcs' : 'm';
      const lineItem: SupplierTransactionLineItem = {
        fabricId: fabricItem.id,
        fabricName: newFabric.name,
        fabricCode: newFabric.code,
        barcode: newFabric.barcode || '',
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
            ensureRemoteWrite('addFabric.saveSupplier', saveSupplierToFirestore(updatedSup));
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
          barcode: entry.fabric.barcode || '',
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

    persistTombstones(
      unmarkDeletedIds(
        tombstoneStateRef.current,
        'fabrics',
        newFabricItems.map((f) => f.id)
      )
    );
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
            ensureRemoteWrite('bulkAddFabrics.saveSupplier', saveSupplierToFirestore(updatedSup));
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

    const addedIds = new Set(newFabricItems.map((f) => f.id));
    ensureRemoteWrite(
      'bulkAddFabrics.saveFabrics',
      bulkSaveFabricsToFirestore(newFabricItems),
      () => setFabrics((prev) => prev.filter((f) => !addedIds.has(f.id)))
    );

    return {
      addedCount: newFabricItems.length,
      totalCost: totalCostAccum,
      totalMeters: totalMetersAccum,
    };
  };

  const updateFabric = (id: string, updates: Partial<FabricItem>, options?: { skipStockAlert?: boolean }) => {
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
        const pricingKeys = new Set([
          'retailPrice', 'offerPrice', 'wholesalePrice', 'minWholesaleQty',
          'costPrice', 'taxRatePercent', 'discountType', 'discountValue',
          'supplierId', 'supplier', 'sameBarcodeMultiPrice',
          'barcodePriceVariants', 'colorSizeVariants',
        ]);
        const pricingPatch: Record<string, any> = {};
        let hasPricingPatch = false;
        let hasProfilePatch = false;
        for (const [k, v] of Object.entries(updates)) {
          if (k === 'stockByLocation') continue;
          if (pricingKeys.has(k)) {
            pricingPatch[k] = v;
            hasPricingPatch = true;
          } else {
            hasProfilePatch = true;
          }
        }
        const rollback = existing
          ? () => setFabrics((curr) => curr.map((f) => (f.id === id ? existing : f)))
          : undefined;
        if (hasProfilePatch || !hasPricingPatch) {
          ensureRemoteWrite(
            'updateFabric.profileSave',
            saveFabricToFirestore(target, { profileOnly: true }),
            rollback
          );
        }
        if (hasPricingPatch) {
          ensureRemoteWrite(
            'updateFabric.pricingSave',
            saveFabricPricingToFirestore(
              target.id,
              pricingPatch,
              `Product update: ${Object.keys(pricingPatch).join(', ')}`,
              target.locationId || ''
            ).then((r) => r.ok),
            rollback
          );
        }
        // Authoritative updates route exclusively through /api/erp/fabrics/save & /api/erp/fabrics/pricing above.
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

    if (existing && !options?.skipStockAlert) {
      const stockAdj = detectManualStockAdjustment(existing, updates, locations);
      if (stockAdj) {
        logSecurityAnomaly({
          actionType: 'manual_stock_adjusted',
          severity: 'warning',
          summary: stockAdj.summary,
          details: stockAdj.details,
          referenceId: existing.barcode || existing.code || existing.id,
          metadata: {
            fabricId: existing.id,
            fabricCode: existing.code,
            barcode: existing.barcode,
            direction: stockAdj.direction,
            netDelta: stockAdj.netDelta,
            totalPreviousQty: stockAdj.totalPreviousQty,
            totalNewQty: stockAdj.totalNewQty,
            branchChanges: stockAdj.branchChanges,
          },
        });
      }
    }

    const mergedCandidate: Partial<FabricItem> = { ...(existing || {}), ...updates, id };
    const priceTouched =
      updates.retailPrice !== undefined ||
      updates.wholesalePrice !== undefined ||
      updates.costPrice !== undefined ||
      updates.variants !== undefined;
    if (priceTouched) {
      const belowCost = detectBelowCostProductPricing(mergedCandidate);
      if (belowCost.length > 0) {
        logBelowCostViolations(belowCost, 'Inventory Price Updated Below Cost');
      }
    }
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
    markEntitiesDeleted('fabrics', [{ id }], true);
    setFabrics((prev) => prev.filter((f) => f.id !== id));
    deleteFabricFromFirestore(id, existing?.locationId || '')
      .then((ok) => {
        if (ok) {
          persistTombstones(clearPendingCloudDeletes(tombstoneStateRef.current, 'fabrics', [id]));
        } else {
          reportRemoteSyncFailure('deleteFabric', 'Authoritative server rejected fabric deletion.');
          if (existing) setFabrics((prev) => (prev.some((f) => f.id === id) ? prev : [existing, ...prev]));
        }
      })
      .catch((e) => {
        reportRemoteSyncFailure('deleteFabric', e);
        if (existing) setFabrics((prev) => (prev.some((f) => f.id === id) ? prev : [existing, ...prev]));
      });

    addActivityLog({
      actionType: 'inventory_deleted',
      summary: `Product "${existing?.name || id}" (${existing?.code || ''}) deleted`,
      details: `Category: ${existing?.category || 'N/A'}, Price: ${existing?.retailPrice || 0}`,
      referenceId: existing?.code || id,
      metadata: { entityId: id },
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
      const ok = await bulkSaveFabricsToFirestore(updatedFabrics, { profileOnly: true }).catch(() => false);
      if (!ok) {
        reportRemoteSyncFailure('bulkUpdateFabricImages.bulkSave', 'Server rejected bulk image update.');
      }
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
    persistTombstones(unmarkDeletedIds(tombstoneStateRef.current, 'suppliers', [id]));
    setSuppliers((prev) => [newSupplier, ...prev]);
    ensureRemoteWrite(
      'addSupplier.saveSupplier',
      saveSupplierToFirestore(newSupplier),
      () => setSuppliers((prev) => prev.filter((s) => s.id !== id))
    );

    addActivityLog({
      actionType: 'supplier_created',
      summary: `New supplier "${newSupplier.name}" registered`,
      details: `Phone: ${newSupplier.phone || 'N/A'}, City: ${newSupplier.city || 'N/A'}`,
      referenceId: id,
      metadata: { entityId: id },
    });

    return newSupplier;
  };

  const addSupplierAuthoritative = async (
    supplierData: Omit<Supplier, 'id' | 'totalPurchases' | 'paidAmount' | 'outstandingPayable'>
  ): Promise<{ success: boolean; supplier?: Supplier; error?: string }> => {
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
      return { success: true, supplier: newSupplier };
    }
    const res = await saveSupplierToServerDetailed(newSupplier);
    if (!res.ok) {
      reportRemoteSyncFailure('addSupplierAuthoritative.saveSupplier', res.error || 'Server rejected supplier save.');
      return { success: false, error: res.error || 'Failed to save supplier to database.' };
    }
    const committed: Supplier = { ...newSupplier, ...(res.supplier || {}) };
    persistTombstones(unmarkDeletedIds(tombstoneStateRef.current, 'suppliers', [id]));
    setSuppliers((prev) => [committed, ...prev.filter((s) => s.id !== id)]);
    setCloudDbSyncState('synced');
    setLastCloudDbSyncTime(new Date().toLocaleTimeString());

    addActivityLog({
      actionType: 'supplier_created',
      summary: `New supplier "${committed.name}" registered`,
      details: `Category: ${committed.category || 'N/A'}, Phone: ${committed.phone || 'N/A'}, City: ${committed.city || 'N/A'}`,
      referenceId: id,
      metadata: { entityId: id },
    });

    return { success: true, supplier: committed };
  };

  const applyCommittedSupplierUpdate = (
    id: string,
    existing: Supplier,
    resolvedUpdated: Supplier,
    updates: Partial<Supplier>
  ) => {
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
        propagated.changedFabrics.forEach((fab) =>
          ensureRemoteWrite(
            'updateSupplier.propagateFabricSupplier',
            saveFabricPricingToFirestore(
              fab.id,
              { supplier: resolvedUpdated.name },
              'Supplier name updated',
              (fab as { locationId?: string }).locationId || ''
            ).then((r) => r.ok)
          )
        );
      }
      setVendorReturns(propagated.vendorReturns);
      if (propagated.changedInwardPOs.length > 0) {
        setInwardPurchaseOrders(propagated.inwardPurchaseOrders);
        propagated.changedInwardPOs.forEach((po) =>
          ensureRemoteWrite('updateSupplier.propagateInwardPO', saveInwardPurchaseOrderToFirestore(po))
        );
      }
      if (propagated.changedGrns.length > 0) {
        setGoodsReceivedNotes(propagated.goodsReceivedNotes);
        propagated.changedGrns.forEach((grn) =>
          ensureRemoteWrite('updateSupplier.propagateGrn', saveGoodsReceivedNoteToFirestore(grn))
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

  const updateSupplierAuthoritative = async (
    id: string,
    updates: Partial<Supplier>
  ): Promise<{ success: boolean; supplier?: Supplier; error?: string }> => {
    const existing = effectiveSuppliers.find((s) => s.id === id);
    if (!existing) return { success: false, error: 'Supplier not found.' };

    const sanitizedUpdates = sanitizeUpdatedSupplier(existing, updates);
    if (isSandboxSession) {
      enqueueDummyApproval({
        actionType: 'general_change',
        title: `Update Vendor: ${existing.name || id}`,
        description: `Modified: ${Object.keys(updates).join(', ')}`,
        targetId: id,
        payload: { entity: 'supplier', op: 'update', id, data: sanitizedUpdates },
      });
      return { success: true, supplier: sanitizedUpdates };
    }

    const res = await saveSupplierToServerDetailed(sanitizedUpdates);
    if (!res.ok) {
      reportRemoteSyncFailure('updateSupplierAuthoritative.saveSupplier', res.error || 'Server rejected supplier update.');
      return { success: false, error: res.error || 'Failed to update supplier in database.' };
    }

    const committed: Supplier = { ...sanitizedUpdates, ...(res.supplier || {}) };
    setSuppliers((prev) => prev.map((s) => (s.id === id ? committed : s)));
    setCloudDbSyncState('synced');
    setLastCloudDbSyncTime(new Date().toLocaleTimeString());
    applyCommittedSupplierUpdate(id, existing, committed, updates);
    return { success: true, supplier: committed };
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
    setSuppliers((prev) => prev.map((s) => (s.id === id ? resolvedUpdated : s)));
    ensureRemoteWrite(
      'updateSupplier.saveSupplier',
      saveSupplierToFirestore(resolvedUpdated),
      () => setSuppliers((prev) => prev.map((s) => (s.id === id ? existing : s)))
    );

    applyCommittedSupplierUpdate(id, existing, resolvedUpdated, updates);
  };

  const executeSupplierCascadeRemoval = (id: string, supplierName?: string) => {
    const resolvedSupplierName = supplierName || suppliers.find((s) => s.id === id)?.name;
    const resolvedName = (resolvedSupplierName || '').trim().toLowerCase();
    const linkedTxIds = supplierTransactionsRef.current.filter((t) => t.supplierId === id).map((t) => t.id);

    markEntitiesDeleted('suppliers', [{ id, supplierName: resolvedSupplierName }], true);
    if (linkedTxIds.length > 0) {
      markEntitiesDeleted(
        'supplierTransactions',
        linkedTxIds.map((txId) => ({ id: txId })),
        true
      );
    }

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
    deleteSupplierCascadeFromFirestore(id, resolvedSupplierName)
      .then((ok) => {
        if (ok) {
          let nextState = clearPendingCloudDeletes(tombstoneStateRef.current, 'suppliers', [id]);
          if (linkedTxIds.length > 0) {
            nextState = clearPendingCloudDeletes(nextState, 'supplierTransactions', linkedTxIds);
          }
          persistTombstones(nextState);
        }
      })
      .catch((e) => console.warn('Firestore cascade supplier delete:', e));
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
      metadata: { entityId: id },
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

    markEntitiesDeleted('supplierTransactions', [{ id }], true);
    setSupplierTransactions((prev) => prev.filter((tx) => tx.id !== id));
    deleteSupplierTransactionFromFirestore(id)
      .then((ok) => {
        if (ok) {
          persistTombstones(clearPendingCloudDeletes(tombstoneStateRef.current, 'supplierTransactions', [id]));
        }
      })
      .catch((e) => console.warn('Firestore supplierTx delete:', e));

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
            ensureRemoteWrite('deleteSupplierTx.saveSupplier', saveSupplierToFirestore(updatedSup));
            return updatedSup;
          }
          return s;
        })
      );
    }

    // Reverse linked cash register entries for cash supplier payments
    const matchedCashIds = cashTransactionsRef.current
      .filter(
        (c) =>
          c.category === 'supplier_payment' &&
          (c.referenceId === target.id ||
            (target.referenceNumber && c.referenceId === target.referenceNumber))
      )
      .map((c) => c.id);
    if (matchedCashIds.length > 0) {
      setCashTransactions((prev) => {
        const next = prev.filter((c) => !matchedCashIds.includes(c.id));
        cashTransactionsRef.current = next;
        safeLocalStorageSet('textile_cash_tx', JSON.stringify(next));
        return next;
      });
      matchedCashIds.forEach((cid) => {
        ensureRemoteWrite('deleteSupplierTx.deleteCashTx', deleteCashTransactionFromFirestore(cid));
      });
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
    const prevTxs = supplierTransactions;
    const prevSuppliers = suppliers;
    const prevCash = cashTransactionsRef.current;
    const idempotencyKey = `sup_clear_${
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    }`;
    setSupplierTransactions([]);
    localStorage.removeItem('textile_supplier_transactions');
    clearAllSupplierTransactionsFromFirestore(operationalLocationId, idempotencyKey)
      .then((ok) => {
        if (!ok) {
          setSupplierTransactions(prevTxs);
          setSuppliers(prevSuppliers);
          setCashTransactions(prevCash);
          cashTransactionsRef.current = prevCash;
        }
      })
      .catch((e) => console.warn('ERP clear supplier txs:', e));

    // Optimistic local state alignment (server atomically clears linked supplier_payment cash entries & resets AP)
    const linkedSupplierCashIds = cashTransactionsRef.current
      .filter((c) => c.category === 'supplier_payment')
      .map((c) => c.id);
    if (linkedSupplierCashIds.length > 0) {
      setCashTransactions((prev) => {
        const next = prev.filter((c) => c.category !== 'supplier_payment');
        cashTransactionsRef.current = next;
        safeLocalStorageSet('textile_cash_tx', JSON.stringify(next));
        return next;
      });
    }

    setSuppliers((prev) =>
      prev.map((s) => ({
        ...s,
        totalPurchases: 0,
        paidAmount: 0,
        outstandingPayable: 0,
      }))
    );

    addActivityLog({
      actionType: 'supplier_deleted',
      summary: 'All purchases and vendor bills cleared by operator',
      details: 'Supplier ledger reset via server-authoritative transaction',
      isDeletedAction: true,
    });
  };

  const recordSupplierPayment = async (
    supplierId: string,
    amount: number,
    paymentMethod: 'cash' | 'bank_transfer' | 'cheque',
    referenceNumber?: string,
    notes?: string,
    bankAccountId?: string,
    chequeOptions?: {
      chequeDueDate?: string;
      bankName?: string;
      thirdPartyChequeId?: string;
      deductImmediately?: boolean;
    }
  ): Promise<{ success: boolean; error?: string }> => {
    const targetSupplier = suppliersRef.current.find((s) => s.id === supplierId);
    if (!targetSupplier) {
      return { success: false, error: 'Selected vendor not found.' };
    }

    const supPayKey = `${supplierId}|${paymentMethod}|${Number(amount || 0).toFixed(2)}|${bankAccountId || ''}|${chequeOptions?.thirdPartyChequeId || ''}|${(notes || '').trim().toLowerCase()}`;
    if (inFlightSuppPayKeysRef.current.has(supPayKey)) {
      return { success: false, error: 'This supplier payment is already being processed. Please wait.' };
    }
    inFlightSuppPayKeysRef.current.add(supPayKey);
    try {
      // Third-party customer cheque distribution (endorse customer cheque directly to supplier)
      if (paymentMethod === 'cheque' && chequeOptions?.thirdPartyChequeId) {
        const res = endorseChequeToSupplier(chequeOptions.thirdPartyChequeId, supplierId, {
          notes: notes || `Distributed to ${targetSupplier.name} against payable`,
          deductSupplierImmediately: chequeOptions.deductImmediately ?? true,
        });
        if (!res.success) {
          return { success: false, error: res.error || 'Unable to distribute selected customer cheque.' };
        }
        if (targetSupplier.phone && res.cheque) {
          const curr = storeSettings.currencySymbol || 'Rs';
          sendWhatsAppNotification(
            targetSupplier.contactPerson || targetSupplier.name,
            targetSupplier.phone,
            'invoice',
            `Dear ${targetSupplier.name}, a 3rd-party cheque #${res.cheque.chequeNumber} (${res.cheque.bankName}) for ${curr} ${Number(res.cheque.amount || 0).toFixed(2)} (Due: ${res.cheque.dueDate}) has been endorsed to your account. Thank you for your partnership.`,
            res.cheque.chequeNumber,
            false
          );
        }
        return { success: true };
      }

      if (paymentMethod === 'cash') {
        const cashCheck = checkCashAvailability(amount, operationalLocationId, 'cash_drawer', 'cash');
        if (!cashCheck.allowed) {
          return { success: false, error: cashCheck.message };
        }
      }

      const {
        payTx,
        targetBank,
        cashTxRecord,
        chequeRecord,
        shouldDeductNow,
        refNum,
      } = buildSupplierPaymentArtifacts({
        supplier: targetSupplier,
        amount,
        paymentMethod,
        referenceNumber,
        notes,
        bankAccountId,
        chequeOptions,
        bankAccounts: bankAccountsRef.current,
        operationalLocationId,
        actorName: currentUser?.name || 'Accounts Payables',
      });

      const txRes = await executeSupplierPaymentPost({
        isOnline,
        snapshot: getErpSnapshot(),
        txRecord: payTx,
        supplier: targetSupplier,
        locationId: operationalLocationId,
        paymentMethod,
        referenceNumber: refNum,
        existingInvoices: supplierInvoicesRef.current,
        bankAccount: targetBank,
        cashTx: cashTxRecord,
        chequeRecord,
      });

      if (!txRes.success) {
        return { success: false, error: txRes.error || 'Supplier payment failed.' };
      }

      const skipRemoteSync = txRes.mode !== 'local';
      if (txRes.delta) {
        commitErpDelta(txRes.delta, { skipRemoteSync });
      }

      setSupplierTransactions((prev) => {
        const next = [payTx, ...prev];
        supplierTransactionsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        ensureRemoteWrite('recordSupplierPayment.saveSupplierTx', saveSupplierTransactionToFirestore(payTx));
      }

      if (shouldDeductNow) {
        setSuppliers((prev) => {
          const next = prev.map((s) => {
            if (s.id !== supplierId) return s;
            const updatedSup: Supplier = {
              ...s,
              paidAmount: Number((Number(s.paidAmount || 0) + Number(amount || 0)).toFixed(2)),
              outstandingPayable: Number(Math.max(0, Number(s.outstandingPayable || 0) - Number(amount || 0)).toFixed(2)),
            };
            if (!skipRemoteSync) ensureRemoteWrite('supplierPayment.saveSupplier', saveSupplierToFirestore(updatedSup));
            return updatedSup;
          });
          suppliersRef.current = next;
          return next;
        });
      }

      if (cashTxRecord) {
        setCashTransactions((prev) => {
          const next = [cashTxRecord, ...prev];
          cashTransactionsRef.current = next;
          return next;
        });
        if (!skipRemoteSync) {
          ensureRemoteWrite('supplierPayment.saveCashTx', saveCashTransactionToFirestore(cashTxRecord));
        }
      }

      if (targetBank) {
        const nextTargetBal = Number((Number(targetBank.currentBalance ?? (targetBank as any).balance ?? 0) - Number(amount || 0)).toFixed(2));
        setBankAccounts((prev) => {
          const next = prev.map((b) =>
            b.id === targetBank.id
              ? { ...b, currentBalance: Number((Number(b.currentBalance ?? (b as any).balance ?? 0) - Number(amount || 0)).toFixed(2)) }
              : b
          );
          bankAccountsRef.current = next;
          return next;
        });
        if (!skipRemoteSync) {
          ensureRemoteWrite(
            'supplierPayment.saveBankAccount',
            saveBankAccountToFirestore({
              ...targetBank,
              currentBalance: nextTargetBal,
            })
          );
        }
      }

      if (chequeRecord) {
        setCheques((prev) => {
          const next = [chequeRecord, ...prev];
          chequesRef.current = next;
          safeLocalStorageSet('textile_cheques', JSON.stringify(next));
          return next;
        });
        if (!skipRemoteSync) {
          ensureRemoteWrite('supplierPayment.saveCheque', saveChequeToFirestore(chequeRecord));
        }
      }

      if (txRes.data?.newAllocations && txRes.data.newAllocations.length > 0) {
        setSupplierInvoices(txRes.data.updatedInvoices);
        supplierInvoicesRef.current = txRes.data.updatedInvoices;
        setPaymentAllocations((prev) => [...txRes.data!.newAllocations, ...prev]);
        if (!skipRemoteSync) {
          ensureRemoteWrite('supplierPayment.saveInvoices', bulkSaveErpRecords('supplierInvoices', txRes.data.updatedInvoices));
          ensureRemoteWrite('supplierPayment.saveAllocations', bulkSaveErpRecords('paymentAllocations', txRes.data.newAllocations));
        }
      }

      if (targetSupplier.phone) {
        const curr = storeSettings.currencySymbol || 'Rs';
        const prevPayable = Number(targetSupplier.outstandingPayable || 0);
        const nextBal = shouldDeductNow
          ? Math.max(0, prevPayable - Number(amount || 0))
          : prevPayable;
        const remText = formatWhatsAppTemplateFromSettings(
          storeSettings,
          'supplier_remittance',
          {
            supplierName: targetSupplier.name,
            storeName: storeSettings.businessName || storeSettings.storeName || currentLocation.name,
            currency: curr,
            amount: Number(amount || 0).toFixed(2),
            reference: refNum,
          }
        );
        sendWhatsAppNotification(
          targetSupplier.contactPerson || targetSupplier.name,
          targetSupplier.phone,
          'invoice',
          `${remText} Method: ${paymentMethod.toUpperCase()}. Updated balance payable: ${curr}${nextBal.toFixed(2)}.`,
          refNum,
          false
        );
      }

      if (txRes.mode === 'offline_queued') {
        await refreshOfflineQueue();
      }

      return { success: true };
    } finally {
      inFlightSuppPayKeysRef.current.delete(supPayKey);
    }
  };

  // Bank Account Actions
  const addBankAccount = (account: Omit<BankAccount, 'id'>) => {
    const initialBal = Number(account.currentBalance ?? (account as any).balance ?? 0);
    const resolvedLocId =
      (account as any).locationId && (account as any).locationId !== GLOBAL_LOCATION_ID
        ? String((account as any).locationId)
        : operationalLocationId;
    const maskedSuffix = String(account.accountNumber || '0000').slice(-4);
    const newAcc: BankAccount = {
      ...account,
      id: `bnk_${Date.now()}`,
      currentBalance: initialBal,
      ...({
        balance: initialBal,
        locationId: resolvedLocId,
        accountName: (account as any).accountName || `${account.bankName || 'Bank'} (${maskedSuffix})`,
      } as any),
    };
    setBankAccounts((prev) => {
      const next = [...prev, newAcc];
      bankAccountsRef.current = next;
      return next;
    });
    ensureRemoteWrite('addBankAccount', saveBankAccountToFirestore(newAcc));
  };

  const updateBankAccount = (bankId: string, updates: Partial<BankAccount>) => {
    const existing = bankAccountsRef.current.find((acc) => acc.id === bankId);
    if (!existing) return;
    const nextBal =
      updates.currentBalance !== undefined
        ? Number(updates.currentBalance)
        : (updates as any).balance !== undefined
        ? Number((updates as any).balance)
        : Number(existing.currentBalance ?? (existing as any).balance ?? 0);
    const updated: BankAccount = {
      ...existing,
      ...updates,
      currentBalance: nextBal,
      ...({ balance: nextBal } as any),
    };
    setBankAccounts((prev) => {
      const next = prev.map((acc) => (acc.id === bankId ? updated : acc));
      bankAccountsRef.current = next;
      return next;
    });
    ensureRemoteWrite('updateBankAccount', saveBankAccountToFirestore(updated));
  };

  const deleteBankAccount = (bankId: string) => {
    setBankAccounts((prev) => {
      const next = prev.filter((acc) => acc.id !== bankId);
      bankAccountsRef.current = next;
      return next;
    });
    ensureRemoteWrite('deleteBankAccount', deleteBankAccountFromFirestore(bankId));
  };

  const updateBankAccountBalance = (bankId: string, amountChange: number) => {
    if (!bankId || !Number.isFinite(amountChange) || amountChange === 0) return;
    const existing = bankAccountsRef.current.find((acc) => acc.id === bankId);
    if (!existing) return;
    const curBal = Number(existing.currentBalance ?? (existing as any).balance ?? 0);
    const nextBal = Number((curBal + amountChange).toFixed(2));
    const updated: BankAccount = {
      ...existing,
      currentBalance: nextBal,
      ...({ balance: nextBal } as any),
    };
    setBankAccounts((prev) => {
      const next = prev.map((acc) => (acc.id === bankId ? updated : acc));
      bankAccountsRef.current = next;
      return next;
    });
    ensureRemoteWrite('updateBankAccountBalance', saveBankAccountToFirestore(updated));
  };

  // Activity Logging Helper
  const addActivityLog = (
    log: Omit<ActivityLog, 'id' | 'timestamp' | 'operatorId' | 'operatorName' | 'locationId'> & {
      operatorId?: string;
      operatorName?: string;
      locationId?: string;
      isDeletedAction?: boolean;
      isEditedAction?: boolean;
      severity?: 'info' | 'warning' | 'critical';
      alertCategory?: ActivityLog['alertCategory'];
      metadata?: Record<string, any>;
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

    const safeSummary = String(log.summary || '').slice(0, 190);
    const newLog: ActivityLog = {
      id: `act_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      timestamp,
      operatorId: log.operatorId || currentUserId,
      operatorName: log.operatorName || opUser?.name || 'Active Cashier',
      locationId: log.locationId || currentLocationId,
      actionType: String(log.actionType || 'system').slice(0, 95),
      summary: safeSummary,
      ...(log.details !== undefined ? { details: log.details } : {}),
      ...(log.referenceId !== undefined ? { referenceId: log.referenceId } : {}),
      isDeletedAction,
      isEditedAction,
      ...(log.severity !== undefined ? { severity: log.severity } : {}),
      ...(log.alertCategory !== undefined ? { alertCategory: log.alertCategory } : {}),
      ...(log.metadata !== undefined ? { metadata: log.metadata } : {}),
    };
    setActivityLogs((prev) => [newLog, ...prev.slice(0, 499)]);
    saveActivityLogToFirestore(newLog).catch((e) => console.warn('Firestore log save:', e));
    return newLog;
  };

  const upsertSystemAlertRecords = (records: SystemAlertRecord[], pushToCloud = true) => {
    if (!records || records.length === 0) return;
    setSystemAlerts((prev) => {
      const map = new Map<string, SystemAlertRecord>();
      prev.forEach((a) => {
        if (a && a.id) map.set(a.id, a);
      });
      records.forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
      return Array.from(map.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
    });
    if (pushToCloud) {
      if (records.length === 1) {
        saveSystemAlertToFirestore(records[0]).catch(() => {});
      } else {
        bulkSaveSystemAlertsToFirestore(records).catch(() => {});
      }
    }
  };

  const logSecurityAnomaly = (params: {
    actionType:
      | 'false_return_attempt'
      | 'fraud_scan_detected'
      | 'below_cost_sale'
      | 'below_cost_pricing'
      | 'manual_stock_adjusted';
    severity?: 'warning' | 'critical';
    summary: string;
    details: string;
    referenceId?: string;
    metadata?: Record<string, any>;
    operatorName?: string;
  }) => {
    const isDeleteFlag =
      params.actionType === 'false_return_attempt' ||
      params.actionType === 'fraud_scan_detected' ||
      (params.actionType === 'manual_stock_adjusted' && params.metadata?.direction === 'decrease');
    const createdLog = addActivityLog({
      actionType: params.actionType,
      alertCategory: params.actionType,
      severity: params.severity || 'critical',
      summary: params.summary.slice(0, 185),
      details: params.details,
      referenceId: params.referenceId,
      operatorName: params.operatorName,
      locationId: operationalLocationId,
      metadata: params.metadata,
      isDeletedAction: isDeleteFlag,
      isEditedAction: !isDeleteFlag || params.actionType === 'manual_stock_adjusted',
    });
    const sysAlert = buildSystemAlertFromSecurityLog(
      createdLog,
      undefined,
      operationalLocation?.name || createdLog.locationId
    );
    upsertSystemAlertRecords([sysAlert], true);
  };

  const logBelowCostViolations = (violations: BelowCostViolation[], contextLabel: string) => {
    const currSym = storeSettingsRef.current?.currencySymbol || 'Rs';
    violations.forEach((v) => {
      const actionType = v.priceType === 'pos_sale' ? 'below_cost_sale' : 'below_cost_pricing';
      const variantTxt = v.variantLabel ? ` [${v.variantLabel}]` : '';
      logSecurityAnomaly({
        actionType,
        severity: 'critical',
        summary: `Below-cost ${v.priceType === 'pos_sale' ? 'sale' : 'price'}: ${v.fabricName}${variantTxt} (${currSym}${v.attemptedPrice} < Cost ${currSym}${v.costPrice})`,
        details: `${contextLabel} • Product: ${v.fabricName} (${v.fabricCode || v.barcode || v.fabricId}) • Qty: ${v.quantity} • Attempted Rate: ${currSym}${v.attemptedPrice.toFixed(2)} vs Cost: ${currSym}${v.costPrice.toFixed(2)} (Loss/unit: ${currSym}${v.lossPerUnit.toFixed(2)})`,
        referenceId: v.barcode || v.fabricCode || v.fabricId,
        metadata: {
          fabricId: v.fabricId,
          fabricCode: v.fabricCode,
          barcode: v.barcode,
          costPrice: v.costPrice,
          attemptedPrice: v.attemptedPrice,
          lossPerUnit: v.lossPerUnit,
          priceType: v.priceType,
        },
      });
    });
  };

  const syncSecurityAlertsDbStatus = (
    logIds: string[],
    status: SystemAlertStatus,
    notes?: string
  ) => {
    if (!logIds || logIds.length === 0) return;
    const actor = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    const updates: SystemAlertRecord[] = [];

    logIds.forEach((logId) => {
      const sysId = getSecuritySystemAlertId(logId);
      const existing = systemAlertsRef.current.find((a) => a.id === sysId);
      let base: SystemAlertRecord | null = existing || null;
      if (!base) {
        const log = activityLogs.find((l) => l.id === logId);
        if (log) {
          const locName = locations.find((loc) => loc.id === log.locationId)?.name || log.locationId;
          base = buildSystemAlertFromSecurityLog(log, undefined, locName);
        }
      }
      if (!base) return;
      updates.push({
        ...base,
        status,
        updatedAt: nowIso,
        ...(status === 'resolved'
          ? {
              resolvedAt: nowIso,
              resolvedBy: actor.name,
              resolutionNotes: notes || base.resolutionNotes || `Resolved by ${actor.name}`,
            }
          : {}),
        ...(status === 'cleared'
          ? {
              clearedAt: nowIso,
              clearedBy: actor.name,
            }
          : {}),
      });
    });

    if (updates.length > 0) {
      upsertSystemAlertRecords(updates, true);
    }
  };

  const syncOperationalAlertsDbStatus = (
    rawAlertIds: string[],
    status: SystemAlertStatus,
    summaryTitle?: string,
    notes?: string,
    alertMetasMap?: Map<string, DashboardOperationalAlert>
  ) => {
    if (!rawAlertIds || rawAlertIds.length === 0) return;
    const actor = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    const updates: SystemAlertRecord[] = [];

    rawAlertIds.forEach((rawId) => {
      const sysId = getOperationalSystemAlertId(rawId);
      const existing = systemAlertsRef.current.find((a) => a.id === sysId);
      const meta = alertMetasMap?.get(rawId);

      if (existing) {
        const enrichedFields = meta
          ? (() => {
              const built = buildSystemAlertFromOperationalAlert(
                meta,
                existing.locationId || operationalLocationId || 'all',
                existing.locationName || operationalLocation?.name || 'All Branches',
                existing,
                nowIso
              );
              return {
                severity: built.severity,
                title: built.title,
                summary: built.summary,
                details: built.details,
                metricPrimary: built.metricPrimary,
                metricSecondary: built.metricSecondary,
                daysDelta: built.daysDelta,
                urgencyScore: built.urgencyScore,
                signature: built.signature,
              };
            })()
          : {};
        updates.push({
          ...existing,
          ...enrichedFields,
          status,
          updatedAt: nowIso,
          ...(status === 'resolved'
            ? {
                resolvedAt: nowIso,
                resolvedBy: actor.name,
                resolutionNotes: notes || existing.resolutionNotes || `Resolved by ${actor.name}`,
              }
            : {}),
          ...(status === 'cleared'
            ? {
                clearedAt: nowIso,
                clearedBy: actor.name,
              }
            : {}),
        });
      } else if (meta) {
        const built = buildSystemAlertFromOperationalAlert(
          meta,
          operationalLocationId || 'all',
          operationalLocation?.name || 'All Branches',
          undefined,
          nowIso
        );
        updates.push({
          ...built,
          status,
          updatedAt: nowIso,
          ...(status === 'resolved'
            ? {
                resolvedAt: nowIso,
                resolvedBy: actor.name,
                resolutionNotes: notes || `Resolved by ${actor.name}`,
              }
            : {
                clearedAt: nowIso,
                clearedBy: actor.name,
              }),
        });
      } else {
        const cat = rawId.startsWith('op_stock_') || rawId.startsWith('alert_fmls_')
          ? 'fast_moving_low_stock'
          : rawId.startsWith('alert_exp_')
          ? 'product_expiry'
          : rawId.startsWith('op_vendor_') || rawId.startsWith('alert_sup_')
          ? 'vendor_payment_due'
          : rawId.startsWith('op_cust_') || rawId.startsWith('alert_cust_')
          ? 'customer_overdue'
          : rawId.startsWith('op_chq_in_')
          ? 'cheque_received'
          : rawId.startsWith('alert_chq_')
          ? 'cheque_received'
          : 'cheque_issued';
        updates.push({
          id: sysId,
          sourceType: 'operational',
          category: cat as any,
          severity: 'warning',
          status,
          title: (summaryTitle || rawId).slice(0, 195),
          summary: (summaryTitle || `Operational alert ${rawId}`).slice(0, 490),
          locationId: operationalLocationId || 'all',
          locationName: operationalLocation?.name || 'All Branches',
          operatorId: actor.id,
          operatorName: actor.name,
          referenceId: rawId,
          sourceRecordId: rawId,
          createdAt: nowIso,
          updatedAt: nowIso,
          timestamp: nowIso,
          ...(status === 'resolved'
            ? {
                resolvedAt: nowIso,
                resolvedBy: actor.name,
                resolutionNotes: notes || `Resolved by ${actor.name}`,
              }
            : {
                clearedAt: nowIso,
                clearedBy: actor.name,
              }),
        });
      }
    });

    if (updates.length > 0) {
      upsertSystemAlertRecords(updates, true);
    }
  };

  const acknowledgeSecurityAlert = (logId: string) => {
    setLocalAlertLedger((prev) => ({
      ...prev,
      acknowledgedSecurity: Array.from(new Set([logId, ...prev.acknowledgedSecurity])).slice(0, 2000),
      resolvedSecurity: Array.from(new Set([logId, ...prev.resolvedSecurity])).slice(0, 2000),
    }));
    syncSecurityAlertsDbStatus([logId], 'resolved', 'Acknowledged on Dashboard');
    setStoreSettings((prev) => {
      const nextAck = Array.from(new Set([logId, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000);
      const nextRes = Array.from(new Set([logId, ...(prev.resolvedSecurityAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, acknowledgedSecurityAlertIds: nextAck, resolvedSecurityAlertIds: nextRes };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
  };

  const acknowledgeAllSecurityAlerts = (logIds?: string[]) => {
    const idsToAck =
      logIds && logIds.length > 0
        ? logIds
        : activityLogs
            .filter(
              (l) =>
                l.actionType === 'false_return_attempt' ||
                l.actionType === 'fraud_scan_detected' ||
                l.actionType === 'below_cost_sale' ||
                l.actionType === 'below_cost_pricing' ||
                l.actionType === 'manual_stock_adjusted'
            )
            .map((l) => l.id);
    if (idsToAck.length === 0) return;
    setLocalAlertLedger((prev) => ({
      ...prev,
      acknowledgedSecurity: Array.from(new Set([...idsToAck, ...prev.acknowledgedSecurity])).slice(0, 2000),
      resolvedSecurity: Array.from(new Set([...idsToAck, ...prev.resolvedSecurity])).slice(0, 2000),
    }));
    syncSecurityAlertsDbStatus(idsToAck, 'resolved', 'Batch resolved on Dashboard');
    setStoreSettings((prev) => {
      const nextSet = Array.from(new Set([...idsToAck, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000);
      const nextResSet = Array.from(new Set([...idsToAck, ...(prev.resolvedSecurityAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, acknowledgedSecurityAlertIds: nextSet, resolvedSecurityAlertIds: nextResSet };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
    addActivityLog({
      actionType: 'alert_resolved',
      summary: `Resolved ${idsToAck.length} security alert(s) on Dashboard`,
      details: `All active security/pricing integrity alerts marked resolved.`,
      referenceId: idsToAck[0],
      isEditedAction: true,
    });
  };

  const resolveSecurityAlert = (logId: string, notes?: string) => {
    const target = activityLogs.find((l) => l.id === logId);
    setLocalAlertLedger((prev) => ({
      ...prev,
      acknowledgedSecurity: Array.from(new Set([logId, ...prev.acknowledgedSecurity])).slice(0, 2000),
      resolvedSecurity: Array.from(new Set([logId, ...prev.resolvedSecurity])).slice(0, 2000),
    }));
    syncSecurityAlertsDbStatus([logId], 'resolved', notes);
    setStoreSettings((prev) => {
      const nextAck = Array.from(new Set([logId, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000);
      const nextRes = Array.from(new Set([logId, ...(prev.resolvedSecurityAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, acknowledgedSecurityAlertIds: nextAck, resolvedSecurityAlertIds: nextRes };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
    addActivityLog({
      actionType: 'alert_resolved',
      summary: `Security alert resolved: ${(target?.summary || logId).slice(0, 120)}`,
      details: notes ? `Resolution: ${notes}` : `Alert #${logId.slice(-6)} verified & marked resolved.`,
      referenceId: logId,
      isEditedAction: true,
    });
  };

  const deleteSecurityAlert = (logId: string) => {
    const target = activityLogs.find((l) => l.id === logId);
    // Clearing on Dashboard must NEVER delete from systemAlerts DB so it remains permanently available in Analysis.
    setLocalAlertLedger((prev) => ({
      ...prev,
      acknowledgedSecurity: Array.from(new Set([logId, ...prev.acknowledgedSecurity])).slice(0, 2000),
      clearedSecurity: Array.from(new Set([logId, ...prev.clearedSecurity])).slice(0, 2000),
    }));
    setStoreSettings((prev) => {
      const nextAck = Array.from(new Set([logId, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000);
      const nextClr = Array.from(new Set([logId, ...(prev.clearedSecurityAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, acknowledgedSecurityAlertIds: nextAck, clearedSecurityAlertIds: nextClr };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });

    syncSecurityAlertsDbStatus([logId], 'cleared');
    addActivityLog({
      actionType: 'alert_cleared',
      summary: `Security alert cleared from Dashboard: ${(target?.summary || logId).slice(0, 110)}`,
      details: `Cleared from active Dashboard alert queue (retained in Analysis Alerts DB).`,
      referenceId: logId,
      isDeletedAction: true,
    });
  };

  const clearAllSecurityAlerts = (logIds?: string[]) => {
    const targetIds =
      logIds && logIds.length > 0
        ? logIds
        : activityLogs
            .filter(
              (l) =>
                l.actionType === 'false_return_attempt' ||
                l.actionType === 'fraud_scan_detected' ||
                l.actionType === 'below_cost_sale' ||
                l.actionType === 'below_cost_pricing' ||
                l.actionType === 'manual_stock_adjusted'
            )
            .map((l) => l.id);
    if (targetIds.length === 0) return;

    // Clearing on Dashboard marks alerts as 'cleared' in systemAlerts DB rather than deleting them,
    // so they never reappear on Dashboard while staying queryable in Analysis.
    setLocalAlertLedger((prev) => ({
      ...prev,
      acknowledgedSecurity: Array.from(new Set([...targetIds, ...prev.acknowledgedSecurity])).slice(0, 2000),
      clearedSecurity: Array.from(new Set([...targetIds, ...prev.clearedSecurity])).slice(0, 2000),
    }));
    setStoreSettings((prev) => {
      const nextAck = Array.from(new Set([...targetIds, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000);
      const nextClr = Array.from(new Set([...targetIds, ...(prev.clearedSecurityAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, acknowledgedSecurityAlertIds: nextAck, clearedSecurityAlertIds: nextClr };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });

    syncSecurityAlertsDbStatus(targetIds, 'cleared');
    addActivityLog({
      actionType: 'alert_cleared',
      summary: `Cleared ${targetIds.length} security alert(s) from Dashboard`,
      details: `Bulk cleared active security anomaly alerts (retained in Analysis Alerts DB).`,
      referenceId: targetIds[0],
      isDeletedAction: true,
    });
  };

  const resolveOperationalAlert = (alertId: string, summaryTitle?: string, alertMeta?: DashboardOperationalAlert) => {
    const metasMap = alertMeta ? new Map([[alertMeta.id, alertMeta]]) : undefined;
    setLocalAlertLedger((prev) => ({
      ...prev,
      resolvedOperational: Array.from(new Set([alertId, ...prev.resolvedOperational])).slice(0, 2000),
    }));
    syncOperationalAlertsDbStatus([alertId], 'resolved', summaryTitle, undefined, metasMap);
    setStoreSettings((prev) => {
      const nextIds = Array.from(new Set([alertId, ...(prev.resolvedOperationalAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, resolvedOperationalAlertIds: nextIds };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
    addActivityLog({
      actionType: 'alert_resolved',
      summary: `Operational alert resolved: ${summaryTitle || alertMeta?.title || alertId}`.slice(0, 180),
      details: `Marked operational Dashboard alert (${alertId}) as resolved.`,
      referenceId: alertId,
      isEditedAction: true,
    });
  };

  const deleteOperationalAlert = (alertId: string, summaryTitle?: string, alertMeta?: DashboardOperationalAlert) => {
    const metasMap = alertMeta ? new Map([[alertMeta.id, alertMeta]]) : undefined;
    setLocalAlertLedger((prev) => ({
      ...prev,
      clearedOperational: Array.from(new Set([alertId, ...prev.clearedOperational])).slice(0, 2000),
    }));
    syncOperationalAlertsDbStatus([alertId], 'cleared', summaryTitle, undefined, metasMap);
    setStoreSettings((prev) => {
      const nextIds = Array.from(new Set([alertId, ...(prev.clearedOperationalAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, clearedOperationalAlertIds: nextIds };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
    addActivityLog({
      actionType: 'alert_cleared',
      summary: `Operational alert cleared: ${summaryTitle || alertMeta?.title || alertId}`.slice(0, 180),
      details: `Cleared operational alert (${alertId}) from Dashboard (retained in Analysis Alerts DB).`,
      referenceId: alertId,
      isDeletedAction: true,
    });
  };

  const resolveAllOperationalAlerts = (alertIds: string[], alertMetas?: DashboardOperationalAlert[]) => {
    if (!alertIds || alertIds.length === 0) return;
    const metasMap = alertMetas ? new Map(alertMetas.map((m) => [m.id, m])) : undefined;
    setLocalAlertLedger((prev) => ({
      ...prev,
      resolvedOperational: Array.from(new Set([...alertIds, ...prev.resolvedOperational])).slice(0, 2000),
    }));
    syncOperationalAlertsDbStatus(alertIds, 'resolved', undefined, undefined, metasMap);
    setStoreSettings((prev) => {
      const nextIds = Array.from(new Set([...alertIds, ...(prev.resolvedOperationalAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, resolvedOperationalAlertIds: nextIds };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
    addActivityLog({
      actionType: 'alert_resolved',
      summary: `Resolved ${alertIds.length} operational Dashboard alert(s)`,
      details: `Batch marked ${alertIds.length} active operational alerts as resolved.`,
      referenceId: alertIds[0],
      isEditedAction: true,
    });
  };

  const clearAllOperationalAlerts = (alertIds: string[], alertMetas?: DashboardOperationalAlert[]) => {
    if (!alertIds || alertIds.length === 0) return;
    const metasMap = alertMetas ? new Map(alertMetas.map((m) => [m.id, m])) : undefined;
    setLocalAlertLedger((prev) => ({
      ...prev,
      clearedOperational: Array.from(new Set([...alertIds, ...prev.clearedOperational])).slice(0, 2000),
    }));
    syncOperationalAlertsDbStatus(alertIds, 'cleared', undefined, undefined, metasMap);
    setStoreSettings((prev) => {
      const nextIds = Array.from(new Set([...alertIds, ...(prev.clearedOperationalAlertIds || [])])).slice(0, 2000);
      const updated = { ...prev, clearedOperationalAlertIds: nextIds };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
    addActivityLog({
      actionType: 'alert_cleared',
      summary: `Cleared ${alertIds.length} operational Dashboard alert(s)`,
      details: `Batch cleared operational alerts from Dashboard (retained in Analysis Alerts DB).`,
      referenceId: alertIds[0],
      isDeletedAction: true,
    });
  };

  const restoreOperationalAlerts = () => {
    const nowIso = new Date().toISOString();
    const reopenedOps: SystemAlertRecord[] = systemAlertsRef.current
      .filter((a) => a.sourceType === 'operational' && a.status !== 'active')
      .map((a) => ({
        ...a,
        status: 'active' as const,
        updatedAt: nowIso,
      }));
    if (reopenedOps.length > 0) {
      upsertSystemAlertRecords(reopenedOps, true);
    }
    setLocalAlertLedger((prev) => ({
      ...prev,
      resolvedOperational: [],
      clearedOperational: [],
    }));
    setStoreSettings((prev) => {
      const updated = { ...prev, resolvedOperationalAlertIds: [], clearedOperationalAlertIds: [] };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });
  };

  // Standalone Unified Alert DB Actions (used in Analysis Tab & Settings)
  const syncAlertsToDatabaseNow = async (
    forceRetry = false
  ): Promise<{ upsertedCount: number; totalCount: number; cloudSavedCount?: number; permissionDenied?: boolean }> => {
    const nowIso = new Date().toISOString();
    const existingById = new Map<string, SystemAlertRecord>();
    systemAlertsRef.current.forEach((a) => {
      if (a && a.id) existingById.set(a.id, a);
    });

    const toUpsert: SystemAlertRecord[] = [];
    const ackSecSet = new Set(effectiveStoreSettings.acknowledgedSecurityAlertIds || []);
    const resSecSet = new Set(effectiveStoreSettings.resolvedSecurityAlertIds || []);
    const clrSecSet = new Set(effectiveStoreSettings.clearedSecurityAlertIds || []);

    // 1. Backfill / sync security anomaly logs
    activityLogs.forEach((log) => {
      if (!SECURITY_ANOMALY_ACTION_TYPES.has(log.actionType)) return;
      const sysId = getSecuritySystemAlertId(log.id);
      if (existingById.has(sysId)) return;
      const locName = locations.find((l) => l.id === log.locationId)?.name || log.locationId || 'All';
      const built = buildSystemAlertFromSecurityLog(log, undefined, locName);
      if (clrSecSet.has(log.id)) {
        built.status = 'cleared';
        built.clearedAt = built.clearedAt || nowIso;
      } else if (resSecSet.has(log.id) || ackSecSet.has(log.id)) {
        built.status = 'resolved';
        built.resolvedAt = built.resolvedAt || nowIso;
      }
      toUpsert.push(built);
    });

    // 2. Backfill / sync float discrepancy alerts
    floatDiscrepancyAlerts.forEach((fa) => {
      const sysId = getFloatSystemAlertId(fa.id);
      const existing = existingById.get(sysId);
      const built = buildSystemAlertFromFloatAlert(fa);
      if (existing && (existing.status === 'cleared' || existing.status === 'resolved') && built.status === 'active') {
        return;
      }
      if (!existing || existing.status !== built.status || existing.signature !== built.signature) {
        toUpsert.push(existing ? { ...existing, ...built, createdAt: existing.createdAt } : built);
      }
    });

    // 3. Diff current operational alerts (unfiltered by resolved/cleared so active queue mirrors DB)
    const alertCfg = storeSettingsRef.current?.alertSettings;
    const rawOpSummary = computeDashboardOperationalAlerts({
      fabrics,
      sales,
      locations,
      operationalLocationId: 'all',
      isGlobalLocation: true,
      suppliers,
      supplierPaymentReminders,
      customers,
      customerCreditAccounts,
      cheques,
      currencySymbol: getCurrencySymbol(storeSettingsRef.current),
      resolvedIds: [],
      clearedIds: [],
      options: {
        lowStockFallbackThreshold: storeSettingsRef.current?.defaultLowStockThreshold,
        expiryLookaheadDays: alertCfg?.expiryLookaheadDays,
        vendorDueLookaheadDays: alertCfg?.vendorDueLookaheadDays,
        chequeMaturityLookaheadDays: alertCfg?.chequeMaturityLookaheadDays,
        customerLongDueDays: alertCfg?.customerLongDueDays,
      },
    });

    const resOpSet = new Set(effectiveStoreSettings.resolvedOperationalAlertIds || []);
    const clrOpSet = new Set(effectiveStoreSettings.clearedOperationalAlertIds || []);

    const opToUpsert = computeOperationalAlertSyncDiff({
      operationalAlerts: rawOpSummary.allAlerts,
      existingSystemAlerts: systemAlertsRef.current,
      locationId: 'all',
      locationName: 'All Branches',
      nowIso,
    });
    opToUpsert.forEach((rec) => {
      const rawId = rec.sourceRecordId || rec.referenceId || '';
      if (rec.status === 'active' && clrOpSet.has(rawId)) {
        rec.status = 'cleared';
        rec.clearedAt = nowIso;
      } else if (rec.status === 'active' && resOpSet.has(rawId)) {
        rec.status = 'resolved';
        rec.resolvedAt = nowIso;
      }
      toUpsert.push(rec);
    });

    // Optional: Auto-resolve cleared stock / expiry alerts if replenishment or shelf-life condition cleared
    if (alertCfg?.autoResolveClearedStockAlerts) {
      const activeStockIds = new Set(
        rawOpSummary.allAlerts
          .filter((a) => a.category === 'fast_moving_low_stock')
          .map((a) => getOperationalSystemAlertId(a.id))
      );
      const activeExpiryIds = new Set(
        rawOpSummary.allAlerts
          .filter((a) => a.category === 'product_expiry')
          .map((a) => getOperationalSystemAlertId(a.id))
      );
      systemAlertsRef.current.forEach((rec) => {
        if (
          rec.sourceType === 'operational' &&
          rec.category === 'fast_moving_low_stock' &&
          rec.status === 'active' &&
          !activeStockIds.has(rec.id)
        ) {
          toUpsert.push({
            ...rec,
            status: 'resolved',
            resolvedAt: nowIso,
            resolvedBy: 'Auto-Sync Replenishment Check',
            resolutionNotes: 'Auto-resolved: stock replenished above reorder threshold.',
            updatedAt: nowIso,
          });
        } else if (
          rec.sourceType === 'operational' &&
          rec.category === 'product_expiry' &&
          rec.status === 'active' &&
          !activeExpiryIds.has(rec.id)
        ) {
          toUpsert.push({
            ...rec,
            status: 'resolved',
            resolvedAt: nowIso,
            resolvedBy: 'Auto-Sync Shelf-Life Check',
            resolutionNotes: 'Auto-resolved: expired batch cleared or expiry date updated.',
            updatedAt: nowIso,
          });
        }
      });
    }

    if (toUpsert.length > 0) {
      upsertSystemAlertRecords(toUpsert, false);
    }
    const pushList = toUpsert.length > 0 ? toUpsert : forceRetry ? systemAlertsRef.current : [];
    let cloudSavedCount = 0;
    if (pushList.length > 0) {
      cloudSavedCount = await bulkSaveSystemAlertsToFirestore(pushList, forceRetry);
    }

    return {
      upsertedCount: toUpsert.length,
      totalCount: new Set([...systemAlertsRef.current.map((a) => a.id), ...toUpsert.map((a) => a.id)]).size,
      cloudSavedCount,
      permissionDenied: isSystemAlertsPermissionBlocked(),
    };
  };

  const resolveSystemAlert = (alertId: string, notes?: string) => {
    const target = systemAlertsRef.current.find((a) => a.id === alertId);
    if (!target) return;
    const actor = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    const updatedRec: SystemAlertRecord = {
      ...target,
      status: 'resolved',
      resolvedAt: nowIso,
      resolvedBy: actor.name,
      resolutionNotes: notes?.trim() || target.resolutionNotes || `Verified & resolved by ${actor.name}`,
      updatedAt: nowIso,
    };
    upsertSystemAlertRecords([updatedRec], true);

    if (target.sourceType === 'security') {
      const rawLogId = target.sourceRecordId || (target.id.startsWith('sec_') ? target.id.slice(4) : (target.referenceId || target.id));
      setLocalAlertLedger((prev) => ({
        ...prev,
        acknowledgedSecurity: Array.from(new Set([rawLogId, ...prev.acknowledgedSecurity])).slice(0, 2000),
        resolvedSecurity: Array.from(new Set([rawLogId, ...prev.resolvedSecurity])).slice(0, 2000),
      }));
      setStoreSettings((prev) => {
        const updated = {
          ...prev,
          acknowledgedSecurityAlertIds: Array.from(new Set([rawLogId, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000),
          resolvedSecurityAlertIds: Array.from(new Set([rawLogId, ...(prev.resolvedSecurityAlertIds || [])])).slice(0, 2000),
        };
        saveStoreSettingsToFirestore(updated).catch(() => {});
        return updated;
      });
    } else if (target.sourceType === 'float_discrepancy') {
      const floatId = target.sourceRecordId || (target.id.startsWith('float_') ? target.id.slice(6) : target.referenceId);
      if (floatId) {
        setLocalAlertLedger((prev) => ({
          ...prev,
          resolvedFloat: Array.from(new Set([floatId, ...prev.resolvedFloat])).slice(0, 2000),
        }));
        setStoreSettings((prev) => {
          const updated = {
            ...prev,
            resolvedFloatAlertIds: Array.from(new Set([floatId, ...(prev.resolvedFloatAlertIds || [])])).slice(0, 2000),
          };
          saveStoreSettingsToFirestore(updated).catch(() => {});
          return updated;
        });
        setFloatDiscrepancyAlerts((prev) =>
          prev.map((f) =>
            f.id === floatId
              ? { ...f, resolved: true, resolvedBy: actor.name, resolvedAt: nowIso, resolutionNotes: updatedRec.resolutionNotes }
              : f
          )
        );
        const floatRec = floatDiscrepancyAlerts.find((f) => f.id === floatId);
        if (floatRec) {
          saveFloatDiscrepancyAlertToFirestore({
            ...floatRec,
            resolved: true,
            resolvedBy: actor.name,
            resolvedAt: nowIso,
            resolutionNotes: updatedRec.resolutionNotes,
          }).catch(() => {});
        }
      }
    } else if (target.sourceType === 'operational') {
      const rawOpId = target.sourceRecordId || target.referenceId || target.id;
      setLocalAlertLedger((prev) => ({
        ...prev,
        resolvedOperational: Array.from(new Set([rawOpId, ...prev.resolvedOperational])).slice(0, 2000),
      }));
      setStoreSettings((prev) => {
        const updated = {
          ...prev,
          resolvedOperationalAlertIds: Array.from(new Set([rawOpId, ...(prev.resolvedOperationalAlertIds || [])])).slice(0, 2000),
        };
        saveStoreSettingsToFirestore(updated).catch(() => {});
        return updated;
      });
    }

    addActivityLog({
      actionType: 'alert_resolved',
      summary: `DB Alert resolved: ${target.title.slice(0, 120)}`,
      details: updatedRec.resolutionNotes,
      referenceId: target.id,
      isEditedAction: true,
    });
  };

  const reopenSystemAlert = (alertId: string) => {
    const target = systemAlertsRef.current.find((a) => a.id === alertId);
    if (!target) return;
    const actor = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    const updatedRec: SystemAlertRecord = {
      ...target,
      status: 'active',
      updatedAt: nowIso,
    };
    delete updatedRec.resolvedAt;
    delete updatedRec.resolvedBy;
    delete updatedRec.clearedAt;
    delete updatedRec.clearedBy;
    upsertSystemAlertRecords([updatedRec], true);

    if (target.sourceType === 'security') {
      const rawLogId = target.sourceRecordId || (target.id.startsWith('sec_') ? target.id.slice(4) : (target.referenceId || target.id));
      setLocalAlertLedger((prev) => ({
        ...prev,
        acknowledgedSecurity: prev.acknowledgedSecurity.filter((id) => id !== rawLogId),
        resolvedSecurity: prev.resolvedSecurity.filter((id) => id !== rawLogId),
        clearedSecurity: prev.clearedSecurity.filter((id) => id !== rawLogId),
      }));
      setStoreSettings((prev) => {
        const updated = {
          ...prev,
          acknowledgedSecurityAlertIds: (prev.acknowledgedSecurityAlertIds || []).filter((id) => id !== rawLogId),
          resolvedSecurityAlertIds: (prev.resolvedSecurityAlertIds || []).filter((id) => id !== rawLogId),
          clearedSecurityAlertIds: (prev.clearedSecurityAlertIds || []).filter((id) => id !== rawLogId),
        };
        saveStoreSettingsToFirestore(updated).catch(() => {});
        return updated;
      });
    } else if (target.sourceType === 'float_discrepancy') {
      const floatId = target.sourceRecordId || (target.id.startsWith('float_') ? target.id.slice(6) : target.referenceId);
      if (floatId) {
        setLocalAlertLedger((prev) => ({
          ...prev,
          resolvedFloat: prev.resolvedFloat.filter((id) => id !== floatId),
          clearedFloat: prev.clearedFloat.filter((id) => id !== floatId),
        }));
        setStoreSettings((prev) => {
          const updated = {
            ...prev,
            resolvedFloatAlertIds: (prev.resolvedFloatAlertIds || []).filter((id) => id !== floatId),
            clearedFloatAlertIds: (prev.clearedFloatAlertIds || []).filter((id) => id !== floatId),
          };
          saveStoreSettingsToFirestore(updated).catch(() => {});
          return updated;
        });
        setFloatDiscrepancyAlerts((prev) =>
          prev.map((f) => (f.id === floatId ? { ...f, resolved: false, dismissed: false } : f))
        );
        const floatRec = floatDiscrepancyAlerts.find((f) => f.id === floatId);
        if (floatRec) {
          saveFloatDiscrepancyAlertToFirestore({ ...floatRec, resolved: false, dismissed: false }).catch(() => {});
        }
      }
    } else if (target.sourceType === 'operational') {
      const rawOpId = target.sourceRecordId || target.referenceId || target.id;
      setLocalAlertLedger((prev) => ({
        ...prev,
        resolvedOperational: prev.resolvedOperational.filter((id) => id !== rawOpId),
        clearedOperational: prev.clearedOperational.filter((id) => id !== rawOpId),
      }));
      setStoreSettings((prev) => {
        const updated = {
          ...prev,
          resolvedOperationalAlertIds: (prev.resolvedOperationalAlertIds || []).filter((id) => id !== rawOpId),
          clearedOperationalAlertIds: (prev.clearedOperationalAlertIds || []).filter((id) => id !== rawOpId),
        };
        saveStoreSettingsToFirestore(updated).catch(() => {});
        return updated;
      });
    }

    addActivityLog({
      actionType: 'alert_reopened',
      summary: `Alert reopened by ${actor.name}: ${target.title.slice(0, 120)}`,
      referenceId: target.id,
      isEditedAction: true,
    });
  };

  const deleteSystemAlert = (alertId: string) => {
    const target = systemAlertsRef.current.find((a) => a.id === alertId);
    if (!target) return;
    const actor = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const isSuper = actor.role === 'super_admin' || currentUserId === 'usr_superadmin';
    const nowIso = new Date().toISOString();

    // If the alert is still active, clearing it transitions it to 'cleared' in DB & suppresses it on Dashboard,
    // preserving it inside Analysis. Only already-cleared/resolved records are permanently removed by Super Admin.
    if (target.status !== 'active' && isSuper) {
      setSystemAlerts((prev) => prev.filter((a) => a.id !== alertId));
      deleteSystemAlertFromFirestore(alertId).catch(() => {});
      addActivityLog({
        actionType: 'alert_cleared',
        summary: `Permanently removed archived DB Alert: ${target.title.slice(0, 120)}`,
        referenceId: alertId,
        isDeletedAction: true,
      });
      return;
    }

    const updatedRec: SystemAlertRecord = {
      ...target,
      status: 'cleared',
      clearedAt: nowIso,
      clearedBy: actor.name,
      updatedAt: nowIso,
    };
    upsertSystemAlertRecords([updatedRec], true);

    if (target.sourceType === 'security') {
      const rawLogId = target.sourceRecordId || (target.id.startsWith('sec_') ? target.id.slice(4) : (target.referenceId || target.id));
      setLocalAlertLedger((prev) => ({
        ...prev,
        acknowledgedSecurity: Array.from(new Set([rawLogId, ...prev.acknowledgedSecurity])).slice(0, 2000),
        clearedSecurity: Array.from(new Set([rawLogId, ...prev.clearedSecurity])).slice(0, 2000),
      }));
      setStoreSettings((prev) => {
        const updated = {
          ...prev,
          acknowledgedSecurityAlertIds: Array.from(new Set([rawLogId, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000),
          clearedSecurityAlertIds: Array.from(new Set([rawLogId, ...(prev.clearedSecurityAlertIds || [])])).slice(0, 2000),
        };
        saveStoreSettingsToFirestore(updated).catch(() => {});
        return updated;
      });
    } else if (target.sourceType === 'float_discrepancy') {
      const floatId = target.sourceRecordId || (target.id.startsWith('float_') ? target.id.slice(6) : target.referenceId);
      if (floatId) {
        setLocalAlertLedger((prev) => ({
          ...prev,
          clearedFloat: Array.from(new Set([floatId, ...prev.clearedFloat])).slice(0, 2000),
        }));
        setStoreSettings((prev) => {
          const updated = {
            ...prev,
            clearedFloatAlertIds: Array.from(new Set([floatId, ...(prev.clearedFloatAlertIds || [])])).slice(0, 2000),
          };
          saveStoreSettingsToFirestore(updated).catch(() => {});
          return updated;
        });
        setFloatDiscrepancyAlerts((prev) =>
          prev.map((f) => (f.id === floatId ? { ...f, resolved: true, dismissed: true, dismissedBy: actor.name, dismissedAt: nowIso } : f))
        );
        const floatRec = floatDiscrepancyAlerts.find((f) => f.id === floatId);
        if (floatRec) {
          saveFloatDiscrepancyAlertToFirestore({
            ...floatRec,
            resolved: true,
            dismissed: true,
            dismissedBy: actor.name,
            dismissedAt: nowIso,
          }).catch(() => {});
        }
      }
    } else if (target.sourceType === 'operational') {
      const rawOpId = target.sourceRecordId || target.referenceId || target.id;
      setLocalAlertLedger((prev) => ({
        ...prev,
        clearedOperational: Array.from(new Set([rawOpId, ...prev.clearedOperational])).slice(0, 2000),
      }));
      setStoreSettings((prev) => {
        const updated = {
          ...prev,
          clearedOperationalAlertIds: Array.from(new Set([rawOpId, ...(prev.clearedOperationalAlertIds || [])])).slice(0, 2000),
        };
        saveStoreSettingsToFirestore(updated).catch(() => {});
        return updated;
      });
    }

    addActivityLog({
      actionType: 'alert_cleared',
      summary: `Cleared DB Alert: ${target.title.slice(0, 120)}`,
      referenceId: alertId,
      isDeletedAction: true,
    });
  };

  const bulkUpdateSystemAlertsStatus = (
    alertIds: string[],
    status: SystemAlertStatus,
    notes?: string
  ) => {
    if (!alertIds || alertIds.length === 0) return;
    const actor = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    const idSet = new Set(alertIds);
    const updatedList: SystemAlertRecord[] = [];
    const secIds: string[] = [];
    const floatIds: string[] = [];
    const opIds: string[] = [];

    systemAlertsRef.current.forEach((a) => {
      if (!idSet.has(a.id)) return;
      const nextRec: SystemAlertRecord = {
        ...a,
        status,
        updatedAt: nowIso,
        ...(status === 'resolved'
          ? {
              resolvedAt: nowIso,
              resolvedBy: actor.name,
              resolutionNotes: notes || a.resolutionNotes || `Batch resolved by ${actor.name}`,
            }
          : status === 'cleared'
          ? { clearedAt: nowIso, clearedBy: actor.name }
          : {}),
      };
      updatedList.push(nextRec);
      if (a.sourceType === 'security') {
        secIds.push(a.sourceRecordId || (a.id.startsWith('sec_') ? a.id.slice(4) : (a.referenceId || a.id)));
      } else if (a.sourceType === 'float_discrepancy') {
        const fid = a.sourceRecordId || (a.id.startsWith('float_') ? a.id.slice(6) : a.referenceId);
        if (fid) floatIds.push(fid);
      } else if (a.sourceType === 'operational') {
        opIds.push(a.sourceRecordId || a.referenceId || a.id);
      }
    });

    if (updatedList.length > 0) {
      upsertSystemAlertRecords(updatedList, true);
      if (status === 'resolved' || status === 'cleared') {
        setLocalAlertLedger((prev) => ({
          ...prev,
          acknowledgedSecurity: Array.from(new Set([...secIds, ...prev.acknowledgedSecurity])).slice(0, 2000),
          resolvedSecurity: status === 'resolved' ? Array.from(new Set([...secIds, ...prev.resolvedSecurity])).slice(0, 2000) : prev.resolvedSecurity,
          clearedSecurity: status === 'cleared' ? Array.from(new Set([...secIds, ...prev.clearedSecurity])).slice(0, 2000) : prev.clearedSecurity,
          resolvedOperational: status === 'resolved' ? Array.from(new Set([...opIds, ...prev.resolvedOperational])).slice(0, 2000) : prev.resolvedOperational,
          clearedOperational: status === 'cleared' ? Array.from(new Set([...opIds, ...prev.clearedOperational])).slice(0, 2000) : prev.clearedOperational,
          resolvedFloat: status === 'resolved' ? Array.from(new Set([...floatIds, ...prev.resolvedFloat])).slice(0, 2000) : prev.resolvedFloat,
          clearedFloat: status === 'cleared' ? Array.from(new Set([...floatIds, ...prev.clearedFloat])).slice(0, 2000) : prev.clearedFloat,
        }));
        setStoreSettings((prev) => {
          const updated = {
            ...prev,
            acknowledgedSecurityAlertIds: Array.from(new Set([...secIds, ...(prev.acknowledgedSecurityAlertIds || [])])).slice(0, 2000),
            resolvedSecurityAlertIds: status === 'resolved' ? Array.from(new Set([...secIds, ...(prev.resolvedSecurityAlertIds || [])])).slice(0, 2000) : prev.resolvedSecurityAlertIds,
            clearedSecurityAlertIds: status === 'cleared' ? Array.from(new Set([...secIds, ...(prev.clearedSecurityAlertIds || [])])).slice(0, 2000) : prev.clearedSecurityAlertIds,
            resolvedOperationalAlertIds: status === 'resolved' ? Array.from(new Set([...opIds, ...(prev.resolvedOperationalAlertIds || [])])).slice(0, 2000) : prev.resolvedOperationalAlertIds,
            clearedOperationalAlertIds: status === 'cleared' ? Array.from(new Set([...opIds, ...(prev.clearedOperationalAlertIds || [])])).slice(0, 2000) : prev.clearedOperationalAlertIds,
            resolvedFloatAlertIds: status === 'resolved' ? Array.from(new Set([...floatIds, ...(prev.resolvedFloatAlertIds || [])])).slice(0, 2000) : prev.resolvedFloatAlertIds,
            clearedFloatAlertIds: status === 'cleared' ? Array.from(new Set([...floatIds, ...(prev.clearedFloatAlertIds || [])])).slice(0, 2000) : prev.clearedFloatAlertIds,
          };
          saveStoreSettingsToFirestore(updated).catch(() => {});
          return updated;
        });
        if (floatIds.length > 0) {
          const fidSet = new Set(floatIds);
          setFloatDiscrepancyAlerts((prev) =>
            prev.map((f) =>
              fidSet.has(f.id)
                ? {
                    ...f,
                    resolved: true,
                    ...(status === 'cleared' ? { dismissed: true, dismissedBy: actor.name, dismissedAt: nowIso } : { resolvedBy: actor.name, resolvedAt: nowIso }),
                  }
                : f
            )
          );
        }
      }
      addActivityLog({
        actionType: status === 'resolved' ? 'alert_resolved' : status === 'cleared' ? 'alert_cleared' : 'alert_reopened',
        summary: `Batch ${status} ${updatedList.length} DB alert(s) by ${actor.name}`,
        referenceId: updatedList[0].id,
        isEditedAction: status !== 'cleared',
        isDeletedAction: status === 'cleared',
      });
    }
  };

  const purgeResolvedAndClearedAlerts = async (): Promise<number> => {
    const targets = systemAlertsRef.current.filter((a) => a.status === 'resolved' || a.status === 'cleared');
    if (targets.length === 0) return 0;
    const targetIds = targets.map((a) => a.id);
    const idSet = new Set(targetIds);
    setSystemAlerts((prev) => prev.filter((a) => !idSet.has(a.id)));
    await clearResolvedSystemAlertsFromFirestore(targetIds);
    return targets.length;
  };

  // Debounced auto-backfill & operational alert DB sync
  const lastOperationalSyncKeyRef = useRef<string>('');
  const syncAlertsToDatabaseNowRef = useRef(syncAlertsToDatabaseNow);
  syncAlertsToDatabaseNowRef.current = syncAlertsToDatabaseNow;

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    const persistOpAlerts = storeSettings.alertSettings?.persistOperationalAlertsToDb !== false;
    const syncFingerprint = `${persistOpAlerts}|${activityLogs.length}|${floatDiscrepancyAlerts.length}|${fabrics.length}|${sales.length}|${suppliers.length}|${supplierPaymentReminders.length}|${customerCreditAccounts.length}|${cheques.length}|${JSON.stringify(storeSettings.alertSettings || {})}`;
    if (!persistOpAlerts && activityLogs.length === 0 && floatDiscrepancyAlerts.length === 0) return;

    const timer = window.setTimeout(() => {
      if (lastOperationalSyncKeyRef.current === syncFingerprint) return;
      lastOperationalSyncKeyRef.current = syncFingerprint;
      if (persistOpAlerts) {
        syncAlertsToDatabaseNowRef.current().catch(() => {});
      }
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    activityLogs.length,
    floatDiscrepancyAlerts.length,
    fabrics,
    sales.length,
    suppliers.length,
    supplierPaymentReminders,
    customers.length,
    customerCreditAccounts,
    cheques,
    storeSettings.alertSettings,
    storeSettings.defaultLowStockThreshold,
  ]);

  const runInventoryFraudScan = (): FraudScanReport => {
    const report = scanInventoryForFraudulentReturns({
      fabrics: visibleFabrics,
      sales,
      returns,
      returnVouchers,
      vendorReturns,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      purchaseOrders,
      supplierTransactions,
      locations,
    });

    if (report.findings.length > 0) {
      report.findings.forEach((finding) => {
        const alreadyLoggedSameSignature = activityLogs.some(
          (l) =>
            l.actionType === 'fraud_scan_detected' &&
            l.metadata?.fabricId === finding.fabricId &&
            l.metadata?.fraudSignature === finding.fraudSignature
        );
        if (!alreadyLoggedSameSignature) {
          logSecurityAnomaly({
            actionType: 'fraud_scan_detected',
            severity: finding.severity,
            summary: finding.summary,
            details: finding.details,
            referenceId: finding.barcode || finding.fabricCode || finding.fabricId,
            metadata: {
              fabricId: finding.fabricId,
              fabricCode: finding.fabricCode,
              barcode: finding.barcode,
              fraudSignature: finding.fraudSignature,
              reasons: finding.reasons,
              excessQty: finding.excessQty,
            },
          });
        }
      });
    }

    return report;
  };

  // Append-Only Audit Log Enforcement: ERP compliance prohibits deletion or clearing of audit history
  const deleteActivityLog = (
    logId: string,
    _superAdminPin?: string
  ): { success: boolean; error?: string } => {
    const actor = staffUsers.find((u) => u.id === currentUserId) || rawCurrentUser;
    const tamperAudit = buildImmutableAuditEvent({
      actorId: actor?.id || currentUserId,
      actorName: actor?.name || 'User',
      actorRole: actor?.role || 'staff',
      branchId: operationalLocationId,
      action: 'AUDIT_LOG_DELETE_BLOCKED',
      targetEntity: 'activityLogs',
      targetId: logId,
      reason: 'Attempted to delete append-only audit log record',
    });
    setAuditEvents((prev) => [tamperAudit, ...prev]);
    if (isFirestoreActive() || isMySqlActive()) {
      ensureRemoteWrite(
        'auditLogDeleteTamper',
        postServerAuditEvent(tamperAudit).then((r) => r.success)
      );
    }
    return {
      success: false,
      error: 'Audit logs are strictly append-only and cannot be deleted (ERP compliance control).',
    };
  };

  const clearAllActivityLogs = (
    _superAdminPin?: string
  ): { success: boolean; error?: string } => {
    const actor = staffUsers.find((u) => u.id === currentUserId) || rawCurrentUser;
    const tamperAudit = buildImmutableAuditEvent({
      actorId: actor?.id || currentUserId,
      actorName: actor?.name || 'User',
      actorRole: actor?.role || 'staff',
      branchId: operationalLocationId,
      action: 'AUDIT_LOG_CLEAR_BLOCKED',
      targetEntity: 'activityLogs',
      targetId: 'ALL',
      reason: 'Attempted to clear append-only audit log ledger',
    });
    setAuditEvents((prev) => [tamperAudit, ...prev]);
    if (isFirestoreActive() || isMySqlActive()) {
      ensureRemoteWrite(
        'auditLogClearTamper',
        postServerAuditEvent(tamperAudit).then((r) => r.success)
      );
    }
    return {
      success: false,
      error: 'Audit logs are strictly append-only and cannot be cleared (ERP compliance control).',
    };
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
      ensureRemoteWrite('startShift.saveFloatCashTx', saveCashTransactionToFirestore(floatCashTx));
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
      upsertSystemAlertRecords([buildSystemAlertFromFloatAlert(alertObj)], true);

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

    setLocalAlertLedger((prev) => ({
      ...prev,
      resolvedFloat: Array.from(new Set([alertId, ...prev.resolvedFloat])).slice(0, 2000),
    }));
    setStoreSettings((prev) => {
      const updated = {
        ...prev,
        resolvedFloatAlertIds: Array.from(new Set([alertId, ...(prev.resolvedFloatAlertIds || [])])).slice(0, 2000),
      };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });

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
      upsertSystemAlertRecords([buildSystemAlertFromFloatAlert(targetAlert)], true);
      addActivityLog({
        actionType: 'alert_resolved',
        summary: `Float Discrepancy Alert #${alertId.slice(-6)} resolved by ${user.name}`,
        details: resolutionNotes ? `Resolution: ${resolutionNotes}` : 'Drawer float discrepancy verified.',
        referenceId: alertId,
        isEditedAction: true,
      });
    }
  };

  const deleteFloatDiscrepancyAlert = (alertId: string) => {
    const user = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const existing = floatDiscrepancyAlerts.find((a) => a.id === alertId);
    const nowIso = new Date().toISOString();

    // Clearing on Dashboard marks the alert dismissed/cleared rather than deleting it from DB,
    // so it stays hidden on Dashboard forever while remaining queryable in Analysis.
    setLocalAlertLedger((prev) => ({
      ...prev,
      clearedFloat: Array.from(new Set([alertId, ...prev.clearedFloat])).slice(0, 2000),
    }));
    setStoreSettings((prev) => {
      const updated = {
        ...prev,
        clearedFloatAlertIds: Array.from(new Set([alertId, ...(prev.clearedFloatAlertIds || [])])).slice(0, 2000),
      };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });

    const dismissedObj: FloatDiscrepancyAlert | null = existing
      ? {
          ...existing,
          resolved: true,
          dismissed: true,
          dismissedBy: user.name,
          dismissedAt: nowIso,
        }
      : null;

    if (dismissedObj) {
      setFloatDiscrepancyAlerts((prev) => {
        const updated = prev.map((a) => (a.id === alertId ? dismissedObj : a));
        localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(updated));
        return updated;
      });
      saveFloatDiscrepancyAlertToFirestore(dismissedObj).catch((err) => {
        console.warn('[Cloud DB] Failed to mark float alert dismissed in Firestore:', err);
      });
      upsertSystemAlertRecords([buildSystemAlertFromFloatAlert(dismissedObj)], true);
    }

    addActivityLog({
      actionType: 'alert_cleared',
      summary: `Float Discrepancy Alert #${alertId.slice(-6)} cleared by ${user.name}`,
      details: existing
        ? `${existing.counterName || 'Terminal'} (${existing.locationName}) float variance alert cleared from Dashboard (retained in Analysis Alerts DB).`
        : `Float alert #${alertId.slice(-6)} cleared from Dashboard.`,
      referenceId: alertId,
      isDeletedAction: true,
    });
  };

  const resolveAllFloatDiscrepancyAlerts = (alertIds?: string[]) => {
    const user = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    const targetSet = alertIds && alertIds.length > 0 ? new Set(alertIds) : null;
    const resolvedTargets: FloatDiscrepancyAlert[] = [];

    setFloatDiscrepancyAlerts((prev) => {
      const updated = prev.map((alert) => {
        if (alert.resolved || alert.dismissed) return alert;
        if (targetSet && !targetSet.has(alert.id)) return alert;
        const resolvedAlert: FloatDiscrepancyAlert = {
          ...alert,
          resolved: true,
          resolvedBy: user.name,
          resolvedAt: nowIso,
          resolutionNotes: `Batch verified & resolved by ${user.name}`,
        };
        resolvedTargets.push(resolvedAlert);
        return resolvedAlert;
      });
      localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(updated));
      return updated;
    });

    if (resolvedTargets.length > 0) {
      const resolvedIds = resolvedTargets.map((a) => a.id);
      setLocalAlertLedger((prev) => ({
        ...prev,
        resolvedFloat: Array.from(new Set([...resolvedIds, ...prev.resolvedFloat])).slice(0, 2000),
      }));
      setStoreSettings((prev) => {
        const updated = {
          ...prev,
          resolvedFloatAlertIds: Array.from(new Set([...resolvedIds, ...(prev.resolvedFloatAlertIds || [])])).slice(0, 2000),
        };
        saveStoreSettingsToFirestore(updated).catch(() => {});
        return updated;
      });
      resolvedTargets.forEach((a) => {
        saveFloatDiscrepancyAlertToFirestore(a).catch(() => {});
      });
      upsertSystemAlertRecords(resolvedTargets.map((a) => buildSystemAlertFromFloatAlert(a)), true);
      addActivityLog({
        actionType: 'alert_resolved',
        summary: `Resolved ${resolvedTargets.length} Cash Drawer Float Alert(s) by ${user.name}`,
        details: `Batch resolved active terminal float discrepancy alerts.`,
        referenceId: resolvedTargets[0].id,
        isEditedAction: true,
      });
    }
  };

  const clearAllFloatDiscrepancyAlerts = (alertIds?: string[]) => {
    const user = staffUsers.find((u) => u.id === currentUserId) || currentUser;
    const nowIso = new Date().toISOString();
    const targetSet = alertIds && alertIds.length > 0 ? new Set(alertIds) : null;
    const clearedTargets = floatDiscrepancyAlerts.filter((a) =>
      targetSet ? targetSet.has(a.id) : !a.resolved && !a.dismissed
    );
    if (clearedTargets.length === 0) return;

    const clearedIds = clearedTargets.map((a) => a.id);
    const clearedIdSet = new Set(clearedIds);
    setLocalAlertLedger((prev) => ({
      ...prev,
      clearedFloat: Array.from(new Set([...clearedIds, ...prev.clearedFloat])).slice(0, 2000),
    }));
    setStoreSettings((prev) => {
      const updated = {
        ...prev,
        clearedFloatAlertIds: Array.from(new Set([...clearedIds, ...(prev.clearedFloatAlertIds || [])])).slice(0, 2000),
      };
      saveStoreSettingsToFirestore(updated).catch(() => {});
      return updated;
    });

    const dismissedObjs = new Map<string, FloatDiscrepancyAlert>();
    const dismissedSysList: SystemAlertRecord[] = [];
    clearedTargets.forEach((a) => {
      const dismissedObj: FloatDiscrepancyAlert = {
        ...a,
        resolved: true,
        dismissed: true,
        dismissedBy: user.name,
        dismissedAt: nowIso,
      };
      dismissedObjs.set(a.id, dismissedObj);
      saveFloatDiscrepancyAlertToFirestore(dismissedObj).catch(() => {});
      dismissedSysList.push(buildSystemAlertFromFloatAlert(dismissedObj));
    });

    setFloatDiscrepancyAlerts((prev) => {
      const updated = prev.map((a) => (clearedIdSet.has(a.id) ? dismissedObjs.get(a.id)! : a));
      localStorage.setItem('textile_float_discrepancy_alerts', JSON.stringify(updated));
      return updated;
    });

    if (dismissedSysList.length > 0) {
      upsertSystemAlertRecords(dismissedSysList, true);
    }

    addActivityLog({
      actionType: 'alert_cleared',
      summary: `Cleared ${clearedTargets.length} Cash Drawer Float Alert(s) by ${user.name}`,
      details: `Batch cleared active float discrepancy alerts from Dashboard (retained in Analysis Alerts DB).`,
      referenceId: clearedTargets[0].id,
      isDeletedAction: true,
    });
  };

  const clearAllShifts = async (): Promise<void> => {
    const clearedShiftIds = new Set(shiftsRef.current.map((s) => s.id));
    const clearedFloatAlertIds = floatDiscrepancyAlerts.map((a) => a.id);
    setShifts([]);
    shiftsRef.current = [];
    setCurrentShiftId(null);
    setFloatDiscrepancyAlerts([]);
    localStorage.removeItem('textile_shifts');
    localStorage.removeItem('textile_current_shift_id');
    localStorage.removeItem('textile_float_discrepancy_alerts');
    idbDelete(STORES.KEYVAL, 'textile_shifts').catch(() => {});
    idbDelete(STORES.KEYVAL, 'textile_float_discrepancy_alerts').catch(() => {});

    // Purge opening-float cash transactions spawned by those shifts so Cash Flow returns to 0.00
    const floatCashIds = cashTransactionsRef.current
      .filter(
        (tx) =>
          tx.id.startsWith('csh_flt_') ||
          tx.id.startsWith('csh_float_') ||
          (tx.shiftId && clearedShiftIds.has(tx.shiftId) && (tx.description || '').toLowerCase().includes('opening float')) ||
          (tx.referenceId && clearedShiftIds.has(tx.referenceId) && (tx.description || '').toLowerCase().includes('opening float'))
      )
      .map((tx) => tx.id);

    if (floatCashIds.length > 0) {
      const floatIdSet = new Set(floatCashIds);
      setCashTransactions((prev) => {
        const next = prev.filter((tx) => !floatIdSet.has(tx.id));
        cashTransactionsRef.current = next;
        safeLocalStorageSet('textile_cash_tx', JSON.stringify(next));
        return next;
      });
      await Promise.all(
        floatCashIds.map((cid) => deleteCashTransactionFromFirestore(cid).catch(() => false))
      );
    }

    if (isMySqlActive()) {
      const ops: Array<{ op: 'delete'; collection: string; docId: string }> = [
        ...Array.from(clearedShiftIds).map((id) => ({ op: 'delete' as const, collection: 'pos_shifts', docId: id })),
        ...clearedFloatAlertIds.map((id) => ({ op: 'delete' as const, collection: 'float_discrepancy_alerts', docId: id })),
      ];
      for (let i = 0; i < ops.length; i += 100) {
        await commitOperationalOps(ops.slice(i, i + 100)).catch((err) => {
          console.warn('Failed to clear shifts/alerts from MySQL:', err);
        });
      }
      return;
    }

    await clearAllShiftsFromFirestore();
  };

  // Returns & Product Exchanges
  const processReturnOrExchange = async (
    data: Omit<ReturnExchangeRecord, 'id' | 'returnNumber' | 'date'>
  ): Promise<ReturnExchangeRecord | null> => {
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
        logSecurityAnomaly({
          actionType: 'false_return_attempt',
          severity: 'critical',
          summary: `Blocked duplicate bill return on #${origSale.invoiceNumber}`,
          details: returnValidation.error || `Staff attempted excess return on Invoice #${origSale.invoiceNumber}.`,
          referenceId: origSale.invoiceNumber,
          operatorName: data.processedBy,
          metadata: { invoiceNumber: origSale.invoiceNumber },
        });
        return null;
      }
    } else if (data.isManualReturn) {
      for (const ri of data.returnedItems || []) {
        const matchedFab = fabricsRef.current.find((f) => f.id === ri.fabricId);
        if (matchedFab) {
          const manualCheck = validateManualReturnEligibility({
            fabric: matchedFab,
            requestedQuantity: Number(ri.quantity || 0),
            fabrics: fabricsRef.current,
            sales,
            returns,
            returnVouchers: returnVouchersRef.current,
            vendorReturns,
            inwardPurchaseOrders,
            goodsReceivedNotes,
            purchaseOrders,
            supplierTransactions,
            locations,
          });
          if (!manualCheck.valid) {
            logSecurityAnomaly({
              actionType: 'false_return_attempt',
              severity: 'critical',
              summary: `Blocked false manual return: ${matchedFab.name} (Qty ${ri.quantity})`,
              details: `${manualCheck.error} | Sold: ${manualCheck.stats.totalSoldQty}, Arrived: ${manualCheck.stats.effectiveTotalArrivedQty}, Stock: ${manualCheck.stats.currentTotalStock}`,
              referenceId: matchedFab.barcode || matchedFab.code || matchedFab.id,
              operatorName: data.processedBy,
              metadata: {
                fabricId: matchedFab.id,
                fabricCode: matchedFab.code,
                barcode: matchedFab.barcode,
                anomalyReason: manualCheck.anomalyReason,
              },
            });
            return null;
          }
        }
      }
    }

    const isCreditAdjustmentMode =
      data.type === 'credit_adjustment' ||
      (data.type === 'cash_refund' && data.settlementMethod === 'store_credit') ||
      (data.type === 'exchange' && data.differenceAmount < 0 && data.settlementMethod === 'store_credit');

    const matchedCustId =
      data.customerId ||
      origSale?.customerId ||
      customers.find(
        (c) =>
          (data.customerName && c.name.toLowerCase() === data.customerName.toLowerCase()) ||
          (data.customerPhone && c.phone === data.customerPhone)
      )?.id;

    // Enforce physical cash drawer check BEFORE mutating inventory, credit, sales, or return logs
    let potentialExcessRefund = 0;
    let appliedCreditAmt = 0;
    let currentCustBalance = 0;
    if (isCreditAdjustmentMode) {
      const targetRefundAmount =
        data.type === 'exchange' ? Math.abs(data.differenceAmount) : data.totalRefundValue;
      if (matchedCustId && targetRefundAmount > 0) {
        const creditAcc = customerCreditAccounts.find((a) => a.customerId === matchedCustId);
        const custObj = customers.find((c) => c.id === matchedCustId);
        currentCustBalance = Math.max(0, Number(creditAcc?.outstandingBalance ?? custObj?.outstandingBalance ?? 0));
        appliedCreditAmt = parseFloat(Math.min(currentCustBalance, targetRefundAmount).toFixed(2));
        potentialExcessRefund = Number(Math.max(0, targetRefundAmount - currentCustBalance).toFixed(2));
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
      customerId: matchedCustId || data.customerId,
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
      ...(isCreditAdjustmentMode && appliedCreditAmt > 0 ? { creditAdjustedAmount: appliedCreditAmt } : {}),
    };

    const currSym = storeSettings.currencySymbol || 'Rs';
    const activeShift = shiftsRef.current.find((s) => s.id === currentShiftId);
    let preparedCashTx: CashTransaction | undefined;
    let preparedShiftUpdate: PosShift | undefined;
    let preparedCreditTx: CustomerCreditTransaction | undefined;
    let preparedCreditFallback: CustomerCreditAccount | undefined;

    if (isCreditAdjustmentMode && matchedCustId) {
      const custObj = customers.find((c) => c.id === matchedCustId);
      const existingAcc = customerCreditAccounts.find((a) => a.customerId === matchedCustId);
      const nextBal = parseFloat(Math.max(0, currentCustBalance - appliedCreditAmt).toFixed(2));
      if (existingAcc) {
        preparedCreditFallback = {
          ...existingAcc,
          outstandingBalance: nextBal,
          lastPaymentDate: dateStr.slice(0, 10),
          lastPaymentAmount: appliedCreditAmt,
        };
      } else if (custObj) {
        preparedCreditFallback = {
          customerId: matchedCustId,
          customerName: custObj.name,
          customerPhone: custObj.phone,
          creditLimit: custObj.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
          creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
          totalCreditSales: currentCustBalance,
          totalPaymentsReceived: 0,
          outstandingBalance: nextBal,
          isBlocked: false,
          lastPaymentDate: dateStr.slice(0, 10),
          lastPaymentAmount: appliedCreditAmt,
        };
      }
      if (appliedCreditAmt > 0) {
        preparedCreditTx = {
          id: `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          customerId: matchedCustId,
          date: dateStr,
          type: 'credit_note_return',
          amount: appliedCreditAmt,
          balanceAfter: nextBal,
          invoiceNumber: data.originalInvoiceNumber,
          returnNumber,
          receiptNumber: returnNumber,
          notes:
            data.notes ||
            `Credit Note Return (${returnNumber})${data.originalInvoiceNumber ? ` for Bill #${data.originalInvoiceNumber}` : ''} — deducted from outstanding balance`,
          handledBy: data.processedBy || currentUser.name,
        };
      }
      if (potentialExcessRefund > 0) {
        preparedCashTx = {
          id: `csh_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          date: dateStr.slice(0, 10),
          locationId: returningLocId,
          type: 'cash_out',
          category: 'sale',
          amount: potentialExcessRefund,
          description: `Excess cash refund after clearing credit balance (${data.originalInvoiceNumber}, Ref: ${returnNumber})`,
          handledBy: data.processedBy,
          referenceId: returnNumber,
        };
        if (activeShift) {
          preparedShiftUpdate = {
            ...activeShift,
            cashRefunds: parseFloat(((activeShift.cashRefunds || 0) + potentialExcessRefund).toFixed(2)),
            expectedCashAtClose: parseFloat(((activeShift.expectedCashAtClose || 0) - potentialExcessRefund).toFixed(2)),
          };
        }
      }
    } else if (data.type === 'cash_refund' || (data.type === 'exchange' && data.differenceAmount < 0)) {
      const refundCash = data.type === 'cash_refund' ? data.totalRefundValue : Math.abs(data.differenceAmount);
      if (refundCash > 0) {
        preparedCashTx = {
          id: `csh_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          date: dateStr.slice(0, 10),
          locationId: returningLocId,
          type: 'cash_out',
          category: 'sale',
          amount: refundCash,
          description: `Cash refund for ${data.type === 'cash_refund' ? 'Returned Goods' : 'Exchange Difference'} (${data.isManualReturn ? 'Manual Return' : `Bill #${data.originalInvoiceNumber}`}, Ref: ${returnNumber})`,
          handledBy: data.processedBy,
          referenceId: returnNumber,
        };
        if (activeShift) {
          preparedShiftUpdate = {
            ...activeShift,
            cashRefunds: parseFloat(((activeShift.cashRefunds || 0) + refundCash).toFixed(2)),
            expectedCashAtClose: parseFloat(((activeShift.expectedCashAtClose || 0) - refundCash).toFixed(2)),
          };
        }
      }
    } else if (data.type === 'exchange' && data.differenceAmount > 0 && data.settlementMethod === 'cash') {
      const cashReceived = data.differenceAmount;
      preparedCashTx = {
        id: `csh_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        date: dateStr.slice(0, 10),
        locationId: returningLocId,
        type: 'cash_in',
        category: 'sale',
        amount: cashReceived,
        description: `Customer payment for Exchange Difference (${data.isManualReturn ? 'Manual Return' : `Bill #${data.originalInvoiceNumber}`}, Ref: ${returnNumber})`,
        handledBy: data.processedBy,
        referenceId: returnNumber,
      };
      if (activeShift) {
        preparedShiftUpdate = {
          ...activeShift,
          cashSales: parseFloat(((activeShift.cashSales || 0) + cashReceived).toFixed(2)),
          expectedCashAtClose: parseFloat(((activeShift.expectedCashAtClose || 0) + cashReceived).toFixed(2)),
        };
      }
    }

    let preparedUpdatedOrigSale: SaleTransaction | undefined;
    if (!data.isManualReturn && origSale) {
      const postStatus = computeSaleReturnStatus({
        sale: origSale,
        allSales: sales,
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
        ? `Credit Note Adjustment (${returnNumber}): ${currSym}${(appliedCreditAmt || data.totalRefundValue).toFixed(2)} reduced from Customer Credit Balance`
        : data.type === 'cash_refund'
        ? `Cash refund issued (${returnNumber}): ${currSym}${data.totalRefundValue.toFixed(2)}`
        : `Product exchanged (${returnNumber}): Net diff ${data.differenceAmount >= 0 ? '+' : ''}${currSym}${data.differenceAmount.toFixed(2)}`;
      preparedUpdatedOrigSale = {
        ...origSale,
        returnStatus: nextReturnStatus,
        trackingLogs: [
          ...(origSale.trackingLogs || []),
          { timestamp: dateStr, note: logNote, operator: data.processedBy },
        ],
      };
    }

    const preparedInterBranchSettlement: InterBranchSettlementEntry | undefined =
      isCrossBranch && origSale
        ? {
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
            notes: `Customer purchased at ${originLoc?.name || 'Origin Branch'} and returned at ${returningLoc?.name || 'Returning Branch'}.`,
          }
        : undefined;

    const txRes = await executePosReturnOrExchange({
      isOnline,
      snapshot: getErpSnapshot(),
      returnRecord: newRecord,
      origSale,
      policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
      updatedOrigSale: preparedUpdatedOrigSale,
      creditAccountFallback: preparedCreditFallback,
      cashTx: preparedCashTx,
      customerCreditTx: preparedCreditTx,
      shiftUpdate: preparedShiftUpdate,
      interBranchSettlement: preparedInterBranchSettlement,
    });

    if (!txRes.success) {
      throw new Error(txRes.error || 'Return/Exchange transaction failed.');
    }

    const skipRemoteSync = txRes.mode !== 'local';
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync });
    }

    // Apply stock updates locally from authoritative stockBalances + variants
    const returnedIds = new Set((data.returnedItems || []).map((ri) => ri.fabricId));
    const exchangeIds = new Set((data.exchangeItems || []).map((ei) => ei.fabric?.id).filter(Boolean) as string[]);
    const newBalList = txRes.delta?.newBalances || [];
    setFabrics((prev) =>
      prev.map((fab) => {
        if (!returnedIds.has(fab.id) && !exchangeIds.has(fab.id)) return fab;
        let updatedFab = fab;
        (data.returnedItems || [])
          .filter((ri) => ri.fabricId === fab.id)
          .forEach((rm) => {
            updatedFab = applyVariantStockDelta(updatedFab, rm.variantId, returningLocId, Number(rm.quantity || 0));
          });
        (data.exchangeItems || [])
          .filter((ei) => ei.fabric.id === fab.id)
          .forEach((em) => {
            updatedFab = applyVariantStockDelta(updatedFab, em.selectedVariantId, returningLocId, -Number(em.quantity || 0));
          });
        if (newBalList.some((b) => b.fabricId === fab.id)) {
          const allForFab = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
          updatedFab = {
            ...updatedFab,
            stockByLocation: deriveLegacyStockByLocation(fab.id, allForFab, updatedFab.stockByLocation),
          };
        }
        if (!skipRemoteSync) ensureRemoteWrite('return.saveFabric', saveFabricToFirestore(updatedFab));
        return updatedFab;
      })
    );

    if (preparedInterBranchSettlement) {
      setInterBranchSettlements((prev) => [preparedInterBranchSettlement, ...prev]);
      if (!skipRemoteSync) {
        ensureRemoteWrite('return.saveIbs', saveInterBranchSettlementToFirestore(preparedInterBranchSettlement));
      }
    }

    if (preparedCreditTx && matchedCustId && preparedCreditFallback) {
      setCustomerCreditAccounts((prev) => {
        const exists = prev.some((a) => a.customerId === matchedCustId);
        return exists
          ? prev.map((a) => (a.customerId === matchedCustId ? preparedCreditFallback! : a))
          : [...prev, preparedCreditFallback!];
      });
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === matchedCustId ? { ...c, outstandingBalance: preparedCreditFallback!.outstandingBalance } : c
        )
      );
      setCustomerCreditTxs((prev) => [preparedCreditTx!, ...prev]);
      if (!skipRemoteSync) {
        ensureRemoteWrite('return.saveCreditAcc', saveCustomerCreditAccountToFirestore(preparedCreditFallback));
        ensureRemoteWrite('return.saveCreditTx', saveCustomerCreditTxToFirestore(preparedCreditTx));
      }
    }

    if (preparedCashTx) {
      setCashTransactions((prev) => {
        const next = [preparedCashTx!, ...prev];
        cashTransactionsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) ensureRemoteWrite('return.saveCashTx', saveCashTransactionToFirestore(preparedCashTx));
    }
    if (preparedShiftUpdate) {
      setShifts((prev) => prev.map((s) => (s.id === preparedShiftUpdate!.id ? preparedShiftUpdate! : s)));
      if (!skipRemoteSync) ensureRemoteWrite('return.saveShift', saveShiftToFirestore(preparedShiftUpdate));
    }
    if (preparedUpdatedOrigSale) {
      setSales((prev) =>
        prev.map((s) => (s.id === preparedUpdatedOrigSale!.id ? preparedUpdatedOrigSale! : s))
      );
      if (!skipRemoteSync) ensureRemoteWrite('return.saveOrigSale', saveSaleToFirestore(preparedUpdatedOrigSale));
    }

    setReturns((prev) => [newRecord, ...prev]);
    if (!skipRemoteSync) ensureRemoteWrite('return.saveReturn', saveReturnToFirestore(newRecord));
    if (txRes.mode === 'offline_queued') await refreshOfflineQueue();

    addActivityLog({
      actionType: data.type === 'exchange' ? 'product_exchanged' : 'product_returned',
      summary: `${
        isCreditAdjustmentMode
          ? 'Credit Return Adjusted'
          : data.type === 'cash_refund'
          ? 'Refund Processed'
          : 'Exchange Completed'
      } (${returnNumber})`,
      details: `${data.isManualReturn ? 'Manual Return (No Bill)' : `Original Bill: ${data.originalInvoiceNumber}`} • Handled by: ${data.processedBy} • Amount: ${currSym}${Math.abs(appliedCreditAmt || data.differenceAmount || data.totalRefundValue).toFixed(2)}`,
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
        logSecurityAnomaly({
          actionType: 'false_return_attempt',
          severity: 'critical',
          summary: `Blocked duplicate voucher return on #${origSale.invoiceNumber}`,
          details: returnValidation.error || `Blocked duplicate return voucher on Invoice #${origSale.invoiceNumber}.`,
          referenceId: origSale.invoiceNumber,
          operatorName: data.processedBy,
          metadata: { invoiceNumber: origSale.invoiceNumber },
        });
        return null;
      }
    } else if (data.isManualReturn) {
      for (const ri of data.returnedItems || []) {
        const matchedFab = fabricsRef.current.find((f) => f.id === ri.fabricId);
        if (matchedFab) {
          const manualCheck = validateManualReturnEligibility({
            fabric: matchedFab,
            requestedQuantity: Number(ri.quantity || 0),
            fabrics: fabricsRef.current,
            sales,
            returns,
            returnVouchers: returnVouchersRef.current,
            vendorReturns,
            inwardPurchaseOrders,
            goodsReceivedNotes,
            purchaseOrders,
            supplierTransactions,
            locations,
          });
          if (!manualCheck.valid) {
            logSecurityAnomaly({
              actionType: 'false_return_attempt',
              severity: 'critical',
              summary: `Blocked false manual return voucher: ${matchedFab.name} (Qty ${ri.quantity})`,
              details: `${manualCheck.error} | Sold: ${manualCheck.stats.totalSoldQty}, Arrived: ${manualCheck.stats.effectiveTotalArrivedQty}, Stock: ${manualCheck.stats.currentTotalStock}`,
              referenceId: matchedFab.barcode || matchedFab.code || matchedFab.id,
              operatorName: data.processedBy,
              metadata: {
                fabricId: matchedFab.id,
                fabricCode: matchedFab.code,
                barcode: matchedFab.barcode,
                anomalyReason: manualCheck.anomalyReason,
              },
            });
            return null;
          }
        }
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
        ensureRemoteWrite('issueReturnVoucher.saveFabric', saveFabricToFirestore(updatedFab));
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
      ensureRemoteWrite('issueReturnVoucher.saveIbs', saveInterBranchSettlementToFirestore(ibsEntry));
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
          ensureRemoteWrite('issueReturnVoucher.saveOrigSale', saveSaleToFirestore(updatedSale));
          return updatedSale;
        })
      );
    }

    setReturns((prev) => [returnRecord, ...prev]);
    ensureRemoteWrite('issueReturnVoucher.saveReturn', saveReturnToFirestore(returnRecord));

    const nextVouchers = [newVoucher, ...returnVouchersRef.current];
    returnVouchersRef.current = nextVouchers;
    setReturnVouchers(nextVouchers);
    ensureRemoteWrite('issueReturnVoucher.saveVoucher', saveReturnVoucherToFirestore(newVoucher));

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
    ensureRemoteWrite('redeemReturnVoucher.saveVoucher', saveReturnVoucherToFirestore(updatedVoucher));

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
      ensureRemoteWrite('redeemReturnVoucher.saveIbs', saveInterBranchSettlementToFirestore(ibsEntry));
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
    ensureRemoteWrite('voidReturnVoucher.saveVoucher', saveReturnVoucherToFirestore(updated));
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
    const existingLoc = locations.find((loc) => loc.id === locationId);
    const mergedLoc: Location | null = existingLoc ? { ...existingLoc, branchSettings: settings } : null;
    setLocations((prev) =>
      prev.map((loc) => (loc.id === locationId ? { ...loc, branchSettings: settings } : loc))
    );
    if (mergedLoc && (isMySqlActive() || isFirestoreActive())) {
      ensureRemoteWrite(
        'updateLocationBranchSettings.save',
        commitOperationalOps([
          {
            op: 'set',
            collection: 'locations',
            docId: locationId,
            data: mergedLoc as Record<string, any>,
          },
        ]).then((r) => r.success)
      );
    }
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

  const deleteSale = async (
    saleId: string,
    reason?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const sale = sales.find((s) => s.id === saleId);
    if (!sale) return { success: false, error: 'Sale invoice not found.' };
    if ((sale as any).status === 'VOIDED' || (sale.paymentStatus as any) === 'VOIDED') {
      return { success: false, error: `Invoice #${sale.invoiceNumber} is already voided.` };
    }

    const cleanReason =
      String(reason || '').trim().length >= 3
        ? String(reason).trim()
        : `Invoice #${sale.invoiceNumber} voided by ${currentUser.name}`;

    const txRes = await executePosSaleVoid({
      isOnline,
      snapshot: getErpSnapshot(),
      sale,
      reason: cleanReason,
      policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
    });

    if (!txRes.success || !txRes.data?.voidedSale) {
      return {
        success: false,
        error: txRes.error || `Failed to void invoice #${sale.invoiceNumber}.`,
      };
    }

    const skipRemoteSync = txRes.mode !== 'local';
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync });
    }

    const locId = sale.locationId || currentLocationId;
    const targetLoc = locations.find((l) => l.id === locId) || currentLocation;
    const restockedList: string[] = [];

    // 1. Update local fabric state from authoritative stockBalances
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
            qtyToRestock += it.isReturn ? -(it.quantity || 0) : (it.quantity || 0);
          });

          if (qtyToRestock !== 0) {
            restockedList.push(`${fab.name} (${qtyToRestock > 0 ? '+' : ''}${qtyToRestock.toFixed(1)}${fab.unit || 'm'})`);
            let workingFab: FabricItem = fab;
            matchedItems.forEach((it) => {
              if (
                it.selectedVariantId &&
                workingFab.allowSingleBarcodeMultiVariant &&
                Array.isArray(workingFab.variants) &&
                workingFab.variants.some((v) => v.id === it.selectedVariantId)
              ) {
                const delta = it.isReturn ? -(it.quantity || 0) : (it.quantity || 0);
                workingFab = applyVariantStockDelta(workingFab, it.selectedVariantId, locId, delta);
              }
            });
            const fabBalances = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
            const updatedFab: FabricItem =
              fabBalances.length > 0
                ? {
                    ...workingFab,
                    stockByLocation: deriveLegacyStockByLocation(
                      fab.id,
                      fabBalances,
                      workingFab.stockByLocation
                    ),
                  }
                : workingFab;
            if (!skipRemoteSync) restockedFabricsToSync.push(updatedFab);
            return updatedFab;
          }
          return fab;
        })
      );
      if (!skipRemoteSync && restockedFabricsToSync.length > 0) {
        ensureRemoteWrite('deleteSale.saveFabrics', bulkSaveFabricsToFirestore(restockedFabricsToSync));
      }
    }

    // 2. Reverse linked credit balances & shift cash drawer counters locally (authoritative server/Firestore TX already updated them)
    const creditAmt = Number(sale.payments?.creditHandExchange || 0);
    if (creditAmt > 0 && sale.customerId) {
      setCustomers((prev) => {
        const next = prev.map((c) =>
          c.id === sale.customerId
            ? { ...c, outstandingBalance: Math.max(0, Number(((c.outstandingBalance || 0) - creditAmt).toFixed(2))) }
            : c
        );
        customersRef.current = next;
        return next;
      });
      setCustomerCreditAccounts((prev) => {
        const next = prev.map((a) =>
          a.customerId === sale.customerId
            ? { ...a, outstandingBalance: Math.max(0, Number(((a.outstandingBalance || 0) - creditAmt).toFixed(2))) }
            : a
        );
        customerCreditAccountsRef.current = next;
        return next;
      });
    }

    const saleCashNet = Math.max(0, Number(sale.payments?.cash || 0) - Number(sale.balanceGiven || 0));
    if (saleCashNet > 0 && sale.shiftId) {
      setShifts((prev) =>
        prev.map((s) => {
          if (s.id !== sale.shiftId) return s;
          const nextCashRefunds = parseFloat(((s.cashRefunds || 0) + saleCashNet).toFixed(2));
          const nextExpected = parseFloat(Math.max(0, (s.expectedCashAtClose || 0) - saleCashNet).toFixed(2));
          const updatedShift: PosShift = {
            ...s,
            cashRefunds: nextCashRefunds,
            expectedCashAtClose: nextExpected,
          };
          if (!skipRemoteSync) ensureRemoteWrite('deleteSale.saveShift', saveShiftToFirestore(updatedShift));
          return updatedShift;
        })
      );
    }

    // 3. Replace sale in state with authoritative VOIDED sale (preserves audit trail)
    const voidedSale = txRes.data.voidedSale;
    setSales((prev) => prev.map((s) => (s.id === saleId ? voidedSale : s)));
    if (!skipRemoteSync) {
      ensureRemoteWrite('deleteSale.saveVoidedSale', saveSaleToFirestore(voidedSale));
    }

    // 4. Log activity trail with restocking & reason details
    const currSym = getCurrencySymbol(storeSettings);
    addActivityLog({
      actionType: 'sale_voided',
      summary: `Sale #${sale.invoiceNumber} voided & inventory restocked`,
      details: `Grand total: ${currSym} ${sale.grandTotal.toFixed(2)} reversed (${cleanReason}). Restocked at ${targetLoc.name}: ${restockedList.length > 0 ? restockedList.join(', ') : 'None'}`,
      referenceId: sale.invoiceNumber,
      isDeletedAction: true,
    });

    return { success: true };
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
              const currentLocStock = f.stockByLocation?.[locId] ?? 0;
              const newLocStock = Math.max(0, currentLocStock - delta);
              const updatedFabric = {
                ...f,
                stockByLocation: {
                  ...(f.stockByLocation || {}),
                  [locId]: newLocStock,
                },
              };
              ensureRemoteWrite('updateSale.saveFabric', saveFabricToFirestore(updatedFabric));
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

    ensureRemoteWrite('updateSale.saveSale', saveSaleToFirestore(fullUpdatedSale));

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

  // Super Admin Credentials Management (salted SHA-256 in staffCredentialsPrivate; public user stays secret-free)
  const updateStaffCredentials = async (
    staffId: string,
    updates: { username?: string; password?: string; pin?: string; role?: UserRole }
  ): Promise<{ success: boolean; error?: string }> => {
    const targetUser = effectiveStaffUsers.find((u) => u.id === staffId);
    if (!targetUser) return { success: false, error: 'Target staff user not found.' };

    if (isSandboxSession) {
      const publicPatch: Partial<StaffUser> = {
        ...(updates.username ? { username: updates.username } : {}),
        ...(updates.role ? { role: updates.role } : {}),
      };
      if (updates.password || updates.pin) {
        const res = await persistStaffCredentialUpdate({ user: targetUser, updates });
        if (!res.success) {
          return { success: false, error: res.error || 'Failed to update credentials on server.' };
        }
      }
      if (targetUser.isStaged) {
        setDummyStagedUsers((prev) =>
          prev.map((u) => (u.id === staffId ? sanitizeStaffForCloud({ ...u, ...publicPatch }) : u))
        );
      } else {
        enqueueDummyApproval({
          actionType: 'update_user',
          title: `Update Credentials: ${targetUser.name || staffId}`,
          description: `Updated attributes: ${Object.keys(updates).join(', ')}`,
          targetId: staffId,
          payload: publicPatch,
        });
      }
      return { success: true };
    }

    const res = await persistStaffCredentialUpdate({ user: targetUser, updates });
    if (!res.success) {
      return { success: false, error: res.error || 'Failed to persist credential update to server.' };
    }
    setStaffUsers((prev) => prev.map((u) => (u.id === staffId ? res.sanitizedUser : u)));

    addActivityLog({
      actionType: 'password_changed',
      summary: `Credentials updated for ${targetUser.name || staffId}`,
      details: `Updated attributes: ${Object.keys(updates).join(', ')}`,
      referenceId: staffId,
    });
    return { success: true };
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
    const prevChatIds = branchChats.map((c) => c.id);
    setBranchChats([]);
    localStorage.removeItem('textile_branch_chats');
    try {
      localStorage.removeItem('textile_web_active_inquiry_id');
    } catch {}
    if (isMySqlActive()) {
      for (let i = 0; i < prevChatIds.length; i += 100) {
        const chunk = prevChatIds.slice(i, i + 100);
        await commitOperationalOps(
          chunk.map((id) => ({
            op: 'delete' as const,
            collection: 'branch_chats',
            docId: id,
          }))
        ).catch((err) => {
          console.warn('Failed to clear all branch chats from MySQL:', err);
        });
      }
    } else if (isFirestoreActive()) {
      await clearAllBranchChatsFromFirestore().catch((err) => {
        console.warn('Failed to clear all branch chats from Firestore:', err);
      });
    }
    addActivityLog({
      actionType: 'website_chat_purged',
      summary: 'All website customer inquiries and chat sessions permanently cleared',
      details: `All chat histories purged across all branch counters and ${isMySqlActive() ? 'MySQL' : 'cloud'} database.`,
      isDeletedAction: true,
    });
  };

  // =========================================================================
  // WEBSITE STOREFRONT VISITOR & ACTIVITY TELEMETRY HANDLERS
  // =========================================================================
  const persistStorefrontSessionRemote = (session: StorefrontVisitorSession) => {
    if (isFirestoreActive()) {
      saveStorefrontSessionToFirestore(session).catch(() => {});
    } else if (isMySqlActive()) {
      fetch('/api/public/storefront-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...session,
          productViews: Object.values(session.productViews || {}),
        }),
      }).catch(() => {});
    }
  };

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
    persistStorefrontSessionRemote(sessionToPersist);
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
    persistStorefrontSessionRemote(updated);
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
    persistStorefrontSessionRemote(updated);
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
    persistStorefrontSessionRemote(updated);
  };

  const clearStorefrontAnalytics = async () => {
    const prevSessions = storefrontSessionsRef.current;
    setStorefrontSessions([]);
    try {
      localStorage.removeItem('textile_storefront_sessions');
      sessionStorage.removeItem('takkufy_active_session_id');
      sessionStorage.removeItem('takkufy_active_session_seconds');
    } catch {}
    if (isFirestoreActive()) {
      await clearAllStorefrontSessionsFromFirestore().catch(() => {});
    } else if (isMySqlActive() && prevSessions.length > 0) {
      await commitOperationalOps(
        prevSessions.map((s) => ({
          op: 'delete' as const,
          collection: 'storefront_sessions',
          docId: s.id,
        }))
      ).catch(() => {});
    }
    addActivityLog({
      actionType: 'storefront_analytics_cleared',
      summary: 'Website visitor and product analytics logs cleared',
      details: 'Storefront visitor session records cleared across terminal storage and database.',
      isDeletedAction: true,
    });
  };

  // Database Migration & Connectivity (Super Admin Only — never stores MySQL password client-side)
  const updateDatabaseConfig = (configUpdates: Partial<DatabaseConfig>) => {
    const current = storeSettings.databaseConfig || INITIAL_STORE_SETTINGS.databaseConfig;
    const updated = sanitizeDatabaseConfigForStorage({ ...current, ...configUpdates });
    if (updated?.activeProvider) {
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
      details: `Provider: ${updated.activeProvider.toUpperCase()} (Sync Interval: ${resolveAutoSyncIntervalMinutes(updated.autoSyncIntervalMinutes, updated.customSyncIntervalMinutes)}m)`,
    });
  };

  const triggerAutoSyncNow = async (isManual = false): Promise<{ success: boolean; message: string }> => {
    if (!isOnline) {
      const msg = 'Offline — sync paused until connectivity returns';
      setLastAutoSyncStatus(msg);
      return { success: false, message: msg };
    }
    if (isAutoSyncing) {
      return { success: true, message: 'Sync already in progress' };
    }
    setIsAutoSyncing(true);
    try {
      const queueRes = await syncOfflineQueue();
      const cfg = storeSettingsRef.current?.databaseConfig;
      const provider = cfg?.activeProvider || 'firestore';
      let providerOk = true;
      let providerNote = '';

      if (provider === 'mysql') {
        const res = await executeDirectMySqlMigration('latest', cfg);
        providerOk = res.success;
        providerNote = res.message;
      } else {
        providerOk = await syncSettingsWithCloud();
        if (storeSettingsRef.current?.alertSettings?.persistOperationalAlertsToDb !== false) {
          await syncAlertsToDatabaseNowRef.current().catch(() => {});
        }
        providerNote = providerOk ? 'Cloud Firestore synchronized' : 'Cloud settings sync failed';
      }

      const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const summaryMsg = `${providerNote}${queueRes.syncedCount > 0 ? ` • ${queueRes.syncedCount} queued offline item(s) synced` : ''} (${timeLabel})`;
      setLastAutoSyncTime(timeLabel);
      setLastAutoSyncStatus(summaryMsg);

      if (isManual) {
        addActivityLog({
          actionType: 'auto_sync',
          summary: `Manual database sync completed (${provider.toUpperCase()})`,
          details: summaryMsg,
        });
      }
      return { success: providerOk, message: summaryMsg };
    } catch (err: any) {
      const errMsg = err?.message || 'Auto-sync encountered a network error';
      setLastAutoSyncStatus(errMsg);
      return { success: false, message: errMsg };
    } finally {
      setIsAutoSyncing(false);
    }
  };

  const triggerAutoSyncRef = useRef(triggerAutoSyncNow);
  triggerAutoSyncRef.current = triggerAutoSyncNow;

  // Functional Auto-Sync / Replication Scheduler driven by databaseConfig interval (preset or custom minutes)
  const effectiveAutoSyncMinutes = resolveAutoSyncIntervalMinutes(
    storeSettings.databaseConfig?.autoSyncIntervalMinutes,
    storeSettings.databaseConfig?.customSyncIntervalMinutes
  );

  useEffect(() => {
    if (!isAuthenticated || !effectiveAutoSyncMinutes || effectiveAutoSyncMinutes <= 0) return;
    const intervalMs = effectiveAutoSyncMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      triggerAutoSyncRef.current(false).catch(() => {});
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isAuthenticated, effectiveAutoSyncMinutes]);

  const generateDatabaseExport = (provider: string = 'mysql'): { json: string; sql: string; tableCount?: number; totalRows?: number } => {
    return generateCompleteErpSqlDump(
      {
        storeSettings,
        locations,
        warehouseLocations,
        fabrics,
        customers,
        suppliers,
        staffUsers,
        sales,
        returns,
        returnVouchers,
        shifts,
        cashTransactions,
        tailoringOrders,
        wholesaleOrders,
        dayClosingReports,
        stockTransferNotes,
        inwardPurchaseOrders,
        goodsReceivedNotes,
        supplierInvoices,
        supplierTransactions,
        paymentAllocations,
        customerCreditAccounts,
        customerCreditTxs,
        bankAccounts,
        chartOfAccounts,
        fiscalPeriods,
        journalEntries,
        journalLines,
        stockBalances,
        stockMovements,
        auditEvents,
        syncIdempotencyKeys,
        systemAlerts,
        activityLogs,
      }
    );
  };

  // Complete Sale (Authoritative Atomic Service Orchestration)
  const completeSale = async (saleData: {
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
    saleChannel?: 'RETAIL' | 'WHOLESALE';
  }): Promise<SaleTransaction> => {
    const returnCheck = validatePosCartReturns({
      saleData,
      sales,
      returns,
      returnVouchers: returnVouchersRef.current,
      fabrics: fabricsRef.current,
      vendorReturns,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      purchaseOrders,
      supplierTransactions,
      locations,
    });
    if (!returnCheck.valid) {
      if (returnCheck.anomaly) {
        logSecurityAnomaly({
          actionType: 'false_return_attempt',
          severity: 'critical',
          summary: returnCheck.anomaly.summary,
          details: returnCheck.anomaly.details,
          referenceId: returnCheck.anomaly.referenceId,
          metadata: returnCheck.anomaly.metadata,
        });
      }
      throw new Error(returnCheck.error || 'Duplicate or invalid return blocked during POS checkout.');
    }

    const user = staffUsers.find((u) => u.id === currentUserId);
    const cashierName = user?.name || 'Active Cashier Terminal';
    const {
      newSale,
      effectiveCustomerId,
      effectiveLoyaltyPointsEarned,
      activeShift,
      preparedRedeemedVouchers,
      preparedCustomerUpdate,
      preparedCreditAccountUpdate,
      preparedCreditTx,
      preparedCashTx,
      preparedChequeRecord,
      allPreparedIbs,
      crossBranchActivityLogs,
      preparedOrigSaleUpdates,
    } = buildPosSaleArtifacts({
      saleData,
      referencedInvoicesUpper: returnCheck.referencedInvoicesUpper,
      operationalLocation,
      locations,
      sales,
      returns,
      returnVouchers: returnVouchersRef.current,
      customers: customersRef.current,
      customerCreditAccounts: customerCreditAccountsRef.current,
      suppliers: suppliersRef.current,
      shifts,
      currentShiftId,
      currentUserId,
      cashierName,
      storeSettings,
      effectiveStoreSettings,
    });
    const invoiceNumber = newSale.invoiceNumber;
    const dateStr = newSale.date;

    // 1. Execute authoritative ERP transaction FIRST (Firestore runTransaction, MySQL /api/erp/sales/post, or Offline Queue)
    const txRes = await executePosSale({
      isOnline,
      snapshot: getErpSnapshot(),
      sale: { ...newSale, customerId: effectiveCustomerId },
      policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
      activeShift,
      cashTx: preparedCashTx,
      customerCreditTx: preparedCreditTx,
      customerUpdate: preparedCustomerUpdate,
      creditAccountUpdate: preparedCreditAccountUpdate,
      redeemedVouchers: preparedRedeemedVouchers.length > 0 ? preparedRedeemedVouchers : undefined,
      chequeRecord: preparedChequeRecord,
      interBranchSettlements: allPreparedIbs.length > 0 ? allPreparedIbs : undefined,
      updatedOrigSales: preparedOrigSaleUpdates.length > 0 ? preparedOrigSaleUpdates : undefined,
    });

    if (!txRes.success) {
      throw new Error(txRes.error || 'Sale transaction failed.');
    }

    const skipRemoteSync = txRes.mode !== 'local';
    const enrichedSale = txRes.data?.updatedSale || { ...newSale, customerId: effectiveCustomerId };
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync });
    }

    // 2. Apply inventory updates locally from authoritative stockBalances + variants
    const touchedFabricIds = new Set(
      saleData.items.map((it) => it.fabric?.id).filter(Boolean) as string[]
    );
    if (touchedFabricIds.size > 0) {
      const updatedFabricsToSave: FabricItem[] = [];
      setFabrics((prev) =>
        prev.map((fab) => {
          if (!touchedFabricIds.has(fab.id)) return fab;
          let updatedFab = fab;
          saleData.items
            .filter((it) => it.fabric?.id === fab.id)
            .forEach((it) => {
              const itemDelta = it.isReturn ? Number(it.quantity || 0) : -Number(it.quantity || 0);
              updatedFab = applyVariantStockDelta(updatedFab, it.selectedVariantId, operationalLocationId, itemDelta);
            });
          const fabBalances = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
          if (fabBalances.length > 0) {
            updatedFab = {
              ...updatedFab,
              stockByLocation: deriveLegacyStockByLocation(fab.id, fabBalances, updatedFab.stockByLocation),
            };
          }
          if (!skipRemoteSync) updatedFabricsToSave.push(updatedFab);
          return updatedFab;
        })
      );
      if (!skipRemoteSync && updatedFabricsToSave.length > 0) {
        ensureRemoteWrite('completeSale.saveFabrics', bulkSaveFabricsToFirestore(updatedFabricsToSave));
      }
    }

    // 3. Apply redeemed return vouchers & inter-branch settlements locally
    if (preparedRedeemedVouchers.length > 0) {
      const voucherMap = new Map(preparedRedeemedVouchers.map((v) => [v.id, v]));
      const nextList = returnVouchersRef.current.map((v) => voucherMap.get(v.id) || v);
      returnVouchersRef.current = nextList;
      setReturnVouchers(nextList);
      if (!skipRemoteSync) {
        preparedRedeemedVouchers.forEach((v) => ensureRemoteWrite('completeSale.saveVoucher', saveReturnVoucherToFirestore(v)));
      }
    }

    if (allPreparedIbs.length > 0) {
      setInterBranchSettlements((prev) => [...allPreparedIbs, ...prev]);
      if (!skipRemoteSync) {
        allPreparedIbs.forEach((ibs) => ensureRemoteWrite('completeSale.saveIbs', saveInterBranchSettlementToFirestore(ibs)));
      }
      crossBranchActivityLogs.forEach((log) => {
        addActivityLog({
          actionType: 'cross_branch_settlement',
          summary: log.summary,
          details: log.details,
          referenceId: invoiceNumber,
        });
      });
    }

    // 5. Update customer, credit account, cash drawer & cheque local state (already persisted atomically when skipRemoteSync)
    if (preparedCustomerUpdate) {
      setCustomers((prev) => {
        const next = prev.map((c) => (c.id === preparedCustomerUpdate!.id ? preparedCustomerUpdate! : c));
        customersRef.current = next;
        return next;
      });
      if (!skipRemoteSync) ensureRemoteWrite('completeSale.saveCustomer', saveCustomerToFirestore(preparedCustomerUpdate));
    }
    if (preparedCreditAccountUpdate) {
      setCustomerCreditAccounts((prev) => {
        const exists = prev.some((a) => a.customerId === preparedCreditAccountUpdate!.customerId);
        const next = exists
          ? prev.map((a) => (a.customerId === preparedCreditAccountUpdate!.customerId ? preparedCreditAccountUpdate! : a))
          : [...prev, preparedCreditAccountUpdate!];
        customerCreditAccountsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) ensureRemoteWrite('completeSale.saveCreditAccount', saveCustomerCreditAccountToFirestore(preparedCreditAccountUpdate));
    }
    if (preparedCreditTx) {
      setCustomerCreditTxs((prev) => [preparedCreditTx!, ...prev]);
      if (!skipRemoteSync) ensureRemoteWrite('completeSale.saveCreditTx', saveCustomerCreditTxToFirestore(preparedCreditTx));
    }
    if (preparedCashTx) {
      setCashTransactions((prev) => {
        const next = [preparedCashTx, ...prev];
        cashTransactionsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) ensureRemoteWrite('completeSale.saveCashTx', saveCashTransactionToFirestore(preparedCashTx));
    }
    if (preparedChequeRecord) {
      setCheques((prev) => {
        const next = [preparedChequeRecord!, ...prev];
        chequesRef.current = next;
        safeLocalStorageSet('textile_cheques', JSON.stringify(next));
        return next;
      });
      if (!skipRemoteSync) ensureRemoteWrite('completeSale.saveCheque', saveChequeToFirestore(preparedChequeRecord));
    }

    // 6. Log tracking on original invoice & update local sales list
    if (saleData.returnedInvoiceRef) {
      addBillTrackingLog(saleData.returnedInvoiceRef, `Linked to replacement/exchange bill #${invoiceNumber}`);
    }

    const origStatusMap = new Map(preparedOrigSaleUpdates.map((u) => [u.id, u.returnStatus]));
    setSales((prev) => {
      const nextExisting =
        origStatusMap.size === 0
          ? prev
          : prev.map((orig) => {
              const nextSt = origStatusMap.get(orig.id);
              if (!nextSt) return orig;
              const updatedOrig: SaleTransaction = {
                ...orig,
                returnStatus: nextSt,
              };
              if (!skipRemoteSync) ensureRemoteWrite('completeSale.saveOrigSale', saveSaleToFirestore(updatedOrig));
              return updatedOrig;
            });
      return [enrichedSale, ...nextExisting];
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('completeSale.saveSale', saveSaleToFirestore(enrichedSale));
    }

    // 7. Update active shift stats locally (persisted atomically in Firestore/MySQL)
    const targetShiftId = activeShift?.id || currentShiftId;
    if (targetShiftId) {
      let shiftToPersist: PosShift | null = null;
      const cashNet = Number(saleData.payments.cash || 0);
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
      if (shiftToPersist && !skipRemoteSync) {
        ensureRemoteWrite('completeSale.saveShift', saveShiftToFirestore(shiftToPersist));
      }
    }

    // 8. Below-cost alert, WhatsApp notification & offline queue refresh
    const currSym = getCurrencySymbol(storeSettings);
    const isTaxBill = (saleData.taxTotal || 0) > 0;
    const taxLine = isTaxBill ? `\nTax: ${currSym} ${saleData.taxTotal.toFixed(2)}` : '';
    if (saleData.customerPhone && saleData.customerPhone.trim()) {
      const waText = formatWhatsAppTemplateFromSettings(
        storeSettings,
        'pos_invoice',
        {
          customerName: saleData.customerName,
          storeName: storeSettings.businessName || storeSettings.storeName || currentLocation.name,
          invoiceNumber,
          currency: currSym,
          amount: saleData.grandTotal.toFixed(2),
        }
      );
      sendWhatsAppNotification(
        saleData.customerName,
        saleData.customerPhone,
        'invoice',
        `${waText}${taxLine ? `\n${taxLine.trim()}` : ''}\nLoyalty Points: +${effectiveLoyaltyPointsEarned}`,
        invoiceNumber,
        false
      );
    }

    const belowCostLines = detectBelowCostCartLines(
      saleData.items,
      fabricsRef.current,
      Number(saleData.additionalDiscount?.amount || 0)
    );
    if (belowCostLines.length > 0) {
      logBelowCostViolations(belowCostLines, `POS Bill #${invoiceNumber} by ${cashierName}`);
    }

    addActivityLog({
      actionType: 'sale_completed',
      summary: `Sale completed: Bill #${invoiceNumber} (${activeShift?.counterName || 'Counter 1'})`,
      details: `${saleData.customerName || 'Walk-in'} • Total: ${currSym} ${saleData.grandTotal.toFixed(2)} (${saleData.paymentStatus}) • Handled by ${cashierName}`,
      referenceId: invoiceNumber,
    });

    if (txRes.mode === 'offline_queued') {
      await refreshOfflineQueue();
    }

    clearCart();
    return enrichedSale;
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
    ensureRemoteWrite(
      'addCustomer.saveCustomer',
      saveCustomerToFirestore(newCust),
      () => {
        setCustomers((prev) => prev.filter((c) => c.id !== newCust.id));
        setCustomerCreditAccounts((prev) => prev.filter((a) => a.customerId !== newCust.id));
      }
    );

    // Authoritative customer creation (including credit account) routes exclusively via /api/erp/customers/save above.

    // Simultaneously initialize matching local CustomerCreditAccount (server /api/erp/customers/save creates it atomically)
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

    // Automatically register this customer in Vendors under category 'Customer'
    ensureCustomerInVendors(newCust, operationalLocation.name);

    return newCust;
  };

  const updateCustomer = (id: string, updates: Partial<Customer>) => {
    const prevCustomer = customers.find((c) => c.id === id);
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...updates };
        ensureRemoteWrite(
          'updateCustomer.saveCustomer',
          saveCustomerToFirestore(next),
          prevCustomer
            ? () => setCustomers((curr) => curr.map((item) => (item.id === id ? prevCustomer : item)))
            : undefined
        );
        // Authoritative customer updates route exclusively via /api/erp/customers/save above.
        return next;
      })
    );

    if (updates.creditLimit !== undefined) {
      ensureRemoteWrite(
        'updateCustomer.creditLimit',
        updateCustomerCreditLimitToFirestore(id, Number(updates.creditLimit), {
          reason: 'Customer credit limit updated',
        }).then((r) => r.ok)
      );
    }

    // Keep local customerCreditAccounts synchronized (server /api/erp/customers/save & /api/erp/credit/limit persist atomically)
    if (updates.name !== undefined || updates.phone !== undefined || updates.creditLimit !== undefined || updates.outstandingBalance !== undefined) {
      setCustomerCreditAccounts((prev) =>
        prev.map((acc) => {
          if (acc.customerId !== id) return acc;
          const nextBal = updates.outstandingBalance !== undefined ? Number(updates.outstandingBalance) : acc.outstandingBalance;
          const payments = Number(acc.totalPaymentsReceived || 0);
          const nextSales = Math.max(Number(acc.totalCreditSales || 0), nextBal + payments);
          return {
            ...acc,
            customerName: updates.name !== undefined ? updates.name : acc.customerName,
            customerPhone: updates.phone !== undefined ? updates.phone : acc.customerPhone,
            creditLimit: updates.creditLimit !== undefined ? Number(updates.creditLimit) : acc.creditLimit,
            outstandingBalance: nextBal,
            totalCreditSales: nextSales,
          };
        })
      );
    }
  };

  // Cheques & Account Reconciliation
  const applyChequeAccountingPlan = (
    plan: ChequeAccountingMutationPlan,
    mode: 'create' | 'update',
    options?: { skipRemoteSync?: boolean }
  ) => {
    const chq = plan.cheque;
    const skipRemoteSync = Boolean(options?.skipRemoteSync);

    // 1. Update Cheques state + storage (+ Firestore when not already persisted atomically)
    setCheques((prev) => {
      const exists = prev.some((c) => c.id === chq.id);
      const updated =
        mode === 'create' && !exists
          ? [chq, ...prev]
          : prev.map((c) => (c.id === chq.id ? chq : c));
      chequesRef.current = updated;
      safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
      return updated;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('cheque.saveCheque', saveChequeToFirestore(chq));
    }

    // 2. Update Customers if any balance recalculated
    if (plan.updatedCustomers.length > 0) {
      const custMap = new Map(plan.updatedCustomers.map((c) => [c.id, c]));
      setCustomers((prev) => {
        const next = prev.map((c) => custMap.get(c.id) || c);
        customersRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        plan.updatedCustomers.forEach((c) => ensureRemoteWrite('cheque.saveCustomer', saveCustomerToFirestore(c)));
      }
    }

    // 3. Update Customer Credit Accounts
    if (plan.updatedCreditAccounts.length > 0) {
      const accMap = new Map(plan.updatedCreditAccounts.map((a) => [a.customerId, a]));
      setCustomerCreditAccounts((prev) => {
        const next = prev.map((a) => accMap.get(a.customerId) || a);
        accMap.forEach((acc, cid) => {
          if (!prev.some((p) => p.customerId === cid)) next.push(acc);
        });
        customerCreditAccountsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        plan.updatedCreditAccounts.forEach((a) => ensureRemoteWrite('cheque.saveCreditAccount', saveCustomerCreditAccountToFirestore(a)));
      }
    }

    // 4. Append new Customer Credit Transactions
    if (plan.newCreditTxs.length > 0) {
      setCustomerCreditTxs((prev) => [...plan.newCreditTxs, ...prev]);
      if (!skipRemoteSync) {
        plan.newCreditTxs.forEach((tx) => ensureRemoteWrite('cheque.saveCreditTx', saveCustomerCreditTxToFirestore(tx)));
      }
    }

    // 5. Update Suppliers if any balance adjusted
    if (plan.updatedSuppliers.length > 0) {
      const supMap = new Map(plan.updatedSuppliers.map((s) => [s.id, s]));
      setSuppliers((prev) => {
        const next = prev.map((s) => supMap.get(s.id) || s);
        suppliersRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        plan.updatedSuppliers.forEach((s) => ensureRemoteWrite('cheque.saveSupplier', saveSupplierToFirestore(s)));
      }
    }

    // 6. Append new Supplier Transactions
    if (plan.newSupplierTxs.length > 0) {
      setSupplierTransactions((prev) => {
        const next = [...plan.newSupplierTxs, ...prev];
        supplierTransactionsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        plan.newSupplierTxs.forEach((tx) => ensureRemoteWrite('cheque.saveSupplierTx', saveSupplierTransactionToFirestore(tx)));
      }
    }

    // 7. Apply Bank Account balance changes
    if (plan.bankBalanceChanges.length > 0) {
      if (skipRemoteSync) {
        const deltaMap = new Map<string, number>();
        plan.bankBalanceChanges.forEach(({ bankId, delta }) => {
          deltaMap.set(bankId, (deltaMap.get(bankId) || 0) + delta);
        });
        setBankAccounts((prev) => {
          const next = prev.map((acc) => {
            const d = deltaMap.get(acc.id);
            if (!d) return acc;
            const curBal = Number(acc.currentBalance ?? (acc as any).balance ?? 0);
            const nextBal = Number((curBal + d).toFixed(2));
            return { ...acc, currentBalance: nextBal, ...({ balance: nextBal } as any) };
          });
          bankAccountsRef.current = next;
          return next;
        });
      } else {
        plan.bankBalanceChanges.forEach(({ bankId, delta }) => {
          updateBankAccountBalance(bankId, delta);
        });
      }
    }

    // 8. Audit Activity Log
    if (plan.activitySummary) {
      addActivityLog({
        actionType: mode === 'create' ? 'cheque_registered' : 'cheque_updated',
        summary: plan.activitySummary,
        details: plan.activityDetails || '',
        referenceId: chq.chequeNumber,
      });
    }
  };

  const addCheque = (
    cheque: Omit<ChequeRecord, 'id'>,
    options?: {
      deductImmediately?: boolean;
      isPosDirect?: boolean;
      skipAccountingRegistration?: boolean;
    }
  ): ChequeRecord => {
    const newId = `chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const mysqlActive = isMySqlActive();
    const serverActive = mysqlActive || isFirestoreActive();

    if (options?.skipAccountingRegistration) {
      const directChq: ChequeRecord = {
        ...cheque,
        id: newId,
        statusHistory: cheque.statusHistory || [
          {
            timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
            status: cheque.status || 'pending',
            actor: currentUser.name,
            notes: 'Registered from vendor settlement',
          },
        ],
      };
      setCheques((prev) => {
        const updated = [directChq, ...prev];
        chequesRef.current = updated;
        safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
        return updated;
      });
      if (!mysqlActive) {
        ensureRemoteWrite('addCheque.direct', saveChequeToFirestore(directChq));
      }
      return directChq;
    }

    const prevChequesSnap = chequesRef.current;
    const prevCustomersSnap = customersRef.current;
    const prevCreditAccsSnap = customerCreditAccountsRef.current;
    const prevSuppliersSnap = suppliersRef.current;
    const prevSupTxsSnap = supplierTransactionsRef.current;

    const plan = computeChequeRegistrationPlan({
      chequeInput: cheque,
      chequeId: newId,
      customers: prevCustomersSnap,
      customerCreditAccounts: prevCreditAccsSnap,
      suppliers: prevSuppliersSnap,
      actorName: currentUser.name,
      currencySymbol: storeSettings.currencySymbol || 'Rs',
      deductImmediately: options?.deductImmediately,
      isPosDirect: options?.isPosDirect,
      defaultCreditLimit: storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
      defaultCreditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
    });

    applyChequeAccountingPlan(plan, 'create', { skipRemoteSync: mysqlActive });

    if (serverActive || !isOnline) {
      void runAuthoritativeChequeRegisterTx({
        isOnline,
        cheque: plan.cheque,
        deductImmediately: options?.deductImmediately,
        isPosDirect: options?.isPosDirect,
      }).then(async (txRes) => {
        if (!txRes.success) {
          console.warn('[ChequeRegister] Server rejected cheque registration — rolling back:', txRes.error);
          setCheques(prevChequesSnap);
          chequesRef.current = prevChequesSnap;
          safeLocalStorageSet('textile_cheques', JSON.stringify(prevChequesSnap));
          setCustomers(prevCustomersSnap);
          customersRef.current = prevCustomersSnap;
          setCustomerCreditAccounts(prevCreditAccsSnap);
          customerCreditAccountsRef.current = prevCreditAccsSnap;
          setSuppliers(prevSuppliersSnap);
          suppliersRef.current = prevSuppliersSnap;
          setSupplierTransactions(prevSupTxsSnap);
          supplierTransactionsRef.current = prevSupTxsSnap;
          if (plan.newCreditTxs.length > 0) {
            const addedIds = new Set(plan.newCreditTxs.map((t) => t.id));
            setCustomerCreditTxs((prev) => prev.filter((t) => !addedIds.has(t.id)));
          }
          return;
        }
        if (txRes.data?.cheque) {
          setCheques((prev) => {
            const next = prev.map((c) => (c.id === plan.cheque.id ? txRes.data!.cheque : c));
            chequesRef.current = next;
            safeLocalStorageSet('textile_cheques', JSON.stringify(next));
            return next;
          });
        }
        if (txRes.mode === 'offline_queued') {
          await refreshOfflineQueue();
        }
      });
    }

    if (plan.cheque.type === 'received') {
      const custPhone = customersRef.current.find((c) => c.id === plan.cheque.partyId)?.phone;
      const supPhone = suppliersRef.current.find((s) => s.id === plan.cheque.partyId)?.phone;
      const realPhone = (custPhone || supPhone || '').trim();
      if (realPhone) {
        sendWhatsAppNotification(
          plan.cheque.partyName,
          realPhone,
          'cheque_alert',
          `Cheque Received: We have received Cheque #${plan.cheque.chequeNumber} for ${storeSettings.currencySymbol || 'Rs'}${Number(plan.cheque.amount || 0).toFixed(2)} (${plan.cheque.bankName}) with maturity date ${plan.cheque.dueDate}. Reference: ${plan.cheque.relatedInvoiceOrPo || 'General'}.`,
          plan.cheque.id,
          false
        );
      }
    }

    return plan.cheque;
  };

  const endorseChequeToSupplier = (
    chequeId: string,
    supplierId: string,
    options?: {
      endorsedDate?: string;
      notes?: string;
      deductSupplierImmediately?: boolean;
    }
  ): { success: boolean; error?: string; cheque?: ChequeRecord } => {
    const targetCheque = chequesRef.current.find((c) => c.id === chequeId);
    if (!targetCheque) {
      return { success: false, error: 'Selected cheque was not found in vault.' };
    }
    const targetSupplier = suppliersRef.current.find((s) => s.id === supplierId);
    if (!targetSupplier) {
      return { success: false, error: 'Selected supplier was not found.' };
    }

    const prevChequesSnap = chequesRef.current;
    const prevSuppliersSnap = suppliersRef.current;
    const prevSupTxsSnap = supplierTransactionsRef.current;

    const res = computeThirdPartyEndorsementPlan({
      cheque: targetCheque,
      supplier: targetSupplier,
      actorName: currentUser.name,
      currencySymbol: storeSettings.currencySymbol || 'Rs',
      endorsedDate: options?.endorsedDate,
      notes: options?.notes,
      deductSupplierImmediately: options?.deductSupplierImmediately ?? false,
    });

    if (!res.success || !res.plan) {
      return { success: false, error: res.error || 'Unable to endorse cheque.' };
    }

    const mysqlActive = isMySqlActive();
    const serverActive = mysqlActive || isFirestoreActive();
    applyChequeAccountingPlan(res.plan, 'update', { skipRemoteSync: mysqlActive });

    if (serverActive || !isOnline) {
      void runAuthoritativeChequeEndorseTx({
        isOnline,
        chequeId,
        supplierId,
        endorsedDate: options?.endorsedDate,
        notes: options?.notes,
        deductSupplierImmediately: options?.deductSupplierImmediately ?? false,
        chequeSnapshot: res.plan.cheque,
      }).then(async (txRes) => {
        if (!txRes.success) {
          console.warn('[ChequeEndorse] Server rejected endorsement — rolling back:', txRes.error);
          setCheques(prevChequesSnap);
          chequesRef.current = prevChequesSnap;
          safeLocalStorageSet('textile_cheques', JSON.stringify(prevChequesSnap));
          setSuppliers(prevSuppliersSnap);
          suppliersRef.current = prevSuppliersSnap;
          setSupplierTransactions(prevSupTxsSnap);
          supplierTransactionsRef.current = prevSupTxsSnap;
          return;
        }
        if (txRes.data?.cheque) {
          setCheques((prev) => {
            const next = prev.map((c) => (c.id === chequeId ? txRes.data!.cheque! : c));
            chequesRef.current = next;
            safeLocalStorageSet('textile_cheques', JSON.stringify(next));
            return next;
          });
        }
        if (txRes.mode === 'offline_queued') {
          await refreshOfflineQueue();
        }
      });
    }

    return { success: true, cheque: res.plan.cheque };
  };

  const updateChequeStatus = async (
    id: string,
    status: ChequeStatus,
    notes?: string,
    bankAccountIdOverride?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const targeted = chequesRef.current.find((c) => c.id === id);
    if (!targeted) return { success: false, error: 'Cheque record not found.' };

    if (inFlightChequeIdsRef.current.has(id)) {
      return { success: false, error: 'This cheque update is already in progress. Please wait.' };
    }
    inFlightChequeIdsRef.current.add(id);
    try {
      const plan = computeChequeStatusTransitionPlan({
        cheque: targeted,
        targetStatus: status,
        notes,
        bankAccountIdOverride,
        customers: customersRef.current,
        customerCreditAccounts: customerCreditAccountsRef.current,
        suppliers: suppliersRef.current,
        bankAccounts: bankAccountsRef.current,
        actorName: currentUser.name,
        currencySymbol: storeSettings.currencySymbol || 'Rs',
        defaultCreditLimit: storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
        defaultCreditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
      });

      const resolvedBankId = bankAccountIdOverride || plan.cheque.bankAccountId || bankAccountsRef.current[0]?.id;
      const targetBank = resolvedBankId ? bankAccountsRef.current.find((b) => b.id === resolvedBankId) : undefined;

      const txRes = await executeChequeStatusPost({
        isOnline,
        snapshot: getErpSnapshot(),
        cheque: targeted,
        newStatus: status,
        updatedCheque: plan.cheque,
        bankAccount: targetBank,
      });

      if (!txRes.success) {
        return { success: false, error: txRes.error || 'Failed to update cheque status.' };
      }

      const skipRemoteSync = txRes.mode !== 'local';
      applyChequeAccountingPlan(plan, 'update', { skipRemoteSync });
      if (txRes.delta) {
        commitErpDelta(txRes.delta, { skipRemoteSync });
      }
      if (txRes.mode === 'offline_queued') {
        await refreshOfflineQueue();
      }

      const partyCust = customersRef.current.find(
        (c) => c.id === targeted.partyId || (c.name || '').toLowerCase() === (targeted.partyName || '').toLowerCase()
      );
      const partySupp = suppliersRef.current.find(
        (s) => s.id === targeted.partyId || (s.name || '').toLowerCase() === (targeted.partyName || '').toLowerCase()
      );
      const recipientPhone = (partyCust?.phone || partySupp?.phone || '').trim();
      const currency = storeSettings.currencySymbol || 'Rs';
      const allowChequeMsg =
        status === 'bounced'
          ? storeSettings.whatsAppSettings?.autoSendChequeBounceAlert !== false
          : true;
      if (recipientPhone && allowChequeMsg) {
        const chqMsg =
          status === 'bounced'
            ? formatWhatsAppTemplateFromSettings(storeSettings, 'cheque_bounced', {
                customerName: targeted.partyName,
                storeName: storeSettings.businessName || storeSettings.storeName || currentLocation.name,
                chequeNumber: targeted.chequeNumber,
                currency,
                amount: Number(targeted.amount || 0).toFixed(2),
                bankName: targeted.bankName,
                dueDate: targeted.dueDate,
              })
            : `Cheque Status Alert: Cheque #${targeted.chequeNumber} for ${currency} ${Number(targeted.amount || 0).toFixed(2)} has been marked as [${status.toUpperCase()}]. ${notes || ''}`;
        sendWhatsAppNotification(
          targeted.partyName,
          recipientPhone,
          'cheque_alert',
          chqMsg,
          targeted.id,
          false
        );
      }

      if (targeted.isThirdPartyEndorsed && targeted.endorsedToSupplierId && (status === 'cleared' || status === 'bounced')) {
        const endSup = suppliersRef.current.find((s) => s.id === targeted.endorsedToSupplierId);
        if (endSup?.phone) {
          sendWhatsAppNotification(
            endSup.contactPerson || endSup.name,
            endSup.phone,
            'cheque_alert',
            `🔔 3rd-Party Cheque Notice: Endorsed Cheque #${targeted.chequeNumber} (Drawer: ${targeted.partyName}, ${currency} ${Number(targeted.amount || 0).toFixed(2)}) has been marked [${status.toUpperCase()}]. ${status === 'bounced' ? 'Supplier payable balance has been recalculated accordingly.' : ''}`,
            targeted.id,
            false
          );
        }
      }
      return { success: true };
    } finally {
      inFlightChequeIdsRef.current.delete(id);
    }
  };

  const updateCheque = (id: string, updates: Partial<ChequeRecord>) => {
    const existing = chequesRef.current.find((c) => c.id === id);
    if (!existing) return;
    const updatedChq: ChequeRecord = { ...existing, ...updates };
    setCheques((prev) => {
      const updated = prev.map((c) => (c.id === id ? updatedChq : c));
      chequesRef.current = updated;
      safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
      return updated;
    });
    ensureRemoteWrite('updateCheque', saveChequeToFirestore(updatedChq));
  };

  const deleteCheque = (id: string) => {
    const targeted = chequesRef.current.find((c) => c.id === id);
    if (!targeted) return;
    const mysqlActive = isMySqlActive();
    const serverActive = mysqlActive || isFirestoreActive();

    const prevChequesSnap = chequesRef.current;
    const prevCustomersSnap = customersRef.current;
    const prevCreditAccsSnap = customerCreditAccountsRef.current;
    const prevSuppliersSnap = suppliersRef.current;
    const prevSupTxsSnap = supplierTransactionsRef.current;
    const prevBanksSnap = bankAccountsRef.current;

    let revertPlan: ChequeAccountingMutationPlan | null = null;
    if (
      (targeted.partyAccountDeltaApplied || 0) > 0 ||
      (targeted.endorsedSupplierDeltaApplied || 0) > 0 ||
      (targeted.bankBalanceApplied || 0) !== 0
    ) {
      // Revert any applied accounting deltas cleanly before removing the cheque record
      revertPlan = computeChequeStatusTransitionPlan({
        cheque: targeted,
        targetStatus: 'cancelled',
        notes: 'Cheque deleted — applied account & bank entries reversed',
        customers: prevCustomersSnap,
        customerCreditAccounts: prevCreditAccsSnap,
        suppliers: prevSuppliersSnap,
        bankAccounts: prevBanksSnap,
        actorName: currentUser.name,
        currencySymbol: storeSettings.currencySymbol || 'Rs',
      });
      applyChequeAccountingPlan(revertPlan, 'update', { skipRemoteSync: mysqlActive });
    }

    setCheques((prev) => {
      const updated = prev.filter((c) => c.id !== id);
      chequesRef.current = updated;
      safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
      return updated;
    });

    if (serverActive) {
      void runAuthoritativeChequeDeleteTx({ isOnline, chequeId: id }).then((txRes) => {
        if (!txRes.success) {
          console.warn('[ChequeDelete] Server rejected cheque deletion — rolling back:', txRes.error);
          setCheques(prevChequesSnap);
          chequesRef.current = prevChequesSnap;
          safeLocalStorageSet('textile_cheques', JSON.stringify(prevChequesSnap));
          setCustomers(prevCustomersSnap);
          customersRef.current = prevCustomersSnap;
          setCustomerCreditAccounts(prevCreditAccsSnap);
          customerCreditAccountsRef.current = prevCreditAccsSnap;
          setSuppliers(prevSuppliersSnap);
          suppliersRef.current = prevSuppliersSnap;
          setSupplierTransactions(prevSupTxsSnap);
          supplierTransactionsRef.current = prevSupTxsSnap;
          setBankAccounts(prevBanksSnap);
          bankAccountsRef.current = prevBanksSnap;
          if (revertPlan && revertPlan.newCreditTxs.length > 0) {
            const addedIds = new Set(revertPlan.newCreditTxs.map((t) => t.id));
            setCustomerCreditTxs((prev) => prev.filter((t) => !addedIds.has(t.id)));
          }
        }
      });
    } else {
      ensureRemoteWrite('deleteCheque', deleteChequeFromFirestore(id));
    }
  };

  const updateChequeReminder = (
    id: string,
    reminderEnabled: boolean,
    reminderDate?: string,
    reminderDaysBefore?: number,
    reminderNotes?: string
  ) => {
    const existing = chequesRef.current.find((c) => c.id === id);
    if (!existing) return;
    const updatedChq: ChequeRecord = {
      ...existing,
      reminderEnabled,
      reminderDate,
      reminderDaysBefore,
      ...(reminderNotes !== undefined ? { reminderNotes } : {}),
    };
    setCheques((prev) => {
      const updated = prev.map((c) => (c.id === id ? updatedChq : c));
      chequesRef.current = updated;
      safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
      return updated;
    });
    ensureRemoteWrite('updateChequeReminder', saveChequeToFirestore(updatedChq));
  };

  const returnEndorsedChequeToHand = async (
    chequeId: string,
    notes?: string
  ): Promise<{ success: boolean; error?: string; cheque?: ChequeRecord }> => {
    const targeted = chequesRef.current.find((c) => c.id === chequeId);
    if (!targeted) return { success: false, error: 'Cheque record not found.' };
    if (!targeted.isThirdPartyEndorsed && targeted.status !== 'endorsed') {
      return { success: false, error: 'This cheque is not currently endorsed to a party.' };
    }
    const serverActive = isMySqlActive() || isFirestoreActive();
    const prevSupName = targeted.endorsedToSupplierName || 'Party';
    const endorsedDelta = Math.max(0, Number(targeted.endorsedSupplierDeltaApplied || 0));
    const nowTimeStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    if (serverActive) {
      const txRes = await runAuthoritativeChequeReturnToHandTx({ isOnline, chequeId, notes });
      if (!txRes.success) {
        return { success: false, error: txRes.error || 'Failed to return cheque to hand.' };
      }
      const nextChq: ChequeRecord = (txRes.data?.cheque as ChequeRecord) || {
        ...targeted,
        status: 'pending',
        isThirdPartyEndorsed: false,
        endorsedToSupplierId: undefined,
        endorsedToSupplierName: undefined,
        endorsedDate: undefined,
        endorsedBy: undefined,
        endorsedNotes: undefined,
        endorsedAccountingState: undefined,
        endorsedSupplierDeltaApplied: 0,
        endorsedSupplierTxId: undefined,
      };
      setCheques((prev) => {
        const updated = prev.map((c) => (c.id === chequeId ? nextChq : c));
        chequesRef.current = updated;
        safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
        return updated;
      });
      if (txRes.data?.updatedSupplier) {
        const upSup = txRes.data.updatedSupplier;
        setSuppliers((prev) => {
          const updated = prev.map((s) => (s.id === upSup.id ? { ...s, ...upSup } : s));
          suppliersRef.current = updated;
          return updated;
        });
      }
      if (txRes.data?.newSupplierTx) {
        const newTx = txRes.data.newSupplierTx;
        setSupplierTransactions((prev) => {
          const updated = [newTx, ...prev];
          supplierTransactionsRef.current = updated;
          return updated;
        });
      }
      return { success: true, cheque: nextChq };
    }

    const nextChq: ChequeRecord = {
      ...targeted,
      status: 'pending',
      isThirdPartyEndorsed: false,
      endorsedToSupplierId: undefined,
      endorsedToSupplierName: undefined,
      endorsedDate: undefined,
      endorsedBy: undefined,
      endorsedNotes: undefined,
      endorsedAccountingState: undefined,
      endorsedSupplierDeltaApplied: 0,
      endorsedSupplierTxId: undefined,
      notes: `${targeted.notes ? targeted.notes + ' | ' : ''}Returned to Hand from ${prevSupName}${notes ? ` (${notes})` : ''}`,
      statusHistory: [
        ...(targeted.statusHistory || []),
        { timestamp: nowTimeStr, status: 'pending', actor: currentUser.name, notes: `Returned to Hand from ${prevSupName}${notes ? ` — ${notes}` : ''}` },
      ],
    };
    setCheques((prev) => {
      const updated = prev.map((c) => (c.id === chequeId ? nextChq : c));
      chequesRef.current = updated;
      safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
      return updated;
    });
    if (endorsedDelta > 0 && targeted.endorsedToSupplierId) {
      setSuppliers((prev) => {
        const updated = prev.map((s) =>
          s.id === targeted.endorsedToSupplierId
            ? {
                ...s,
                paidAmount: Math.max(0, Math.round(((s.paidAmount || 0) - endorsedDelta) * 100) / 100),
                outstandingPayable: Math.round(((s.outstandingPayable || 0) + endorsedDelta) * 100) / 100,
              }
            : s
        );
        suppliersRef.current = updated;
        return updated;
      });
    }
    ensureRemoteWrite('returnEndorsedChequeToHand', saveChequeToFirestore(nextChq));
    return { success: true, cheque: nextChq };
  };

  const bulkUpdateChequeStatus = async (
    chequeIds: string[],
    newStatus: 'deposited' | 'presented' | 'on_hold' | 'pending',
    notes?: string
  ): Promise<{ success: boolean; error?: string; updatedCount: number; skipped: Array<{ id: string; reason: string }> }> => {
    if (!chequeIds.length) return { success: true, updatedCount: 0, skipped: [] };
    if (isMySqlActive()) {
      const txRes = await runAuthoritativeChequeBulkStatusTx({ isOnline, chequeIds, newStatus, notes });
      if (!txRes.success) {
        return { success: false, error: txRes.error, updatedCount: 0, skipped: [] };
      }
      const updatedMap = new Map((txRes.data?.updatedCheques || []).map((c) => [c.id, c]));
      if (updatedMap.size > 0) {
        setCheques((prev) => {
          const updated = prev.map((c) => (updatedMap.has(c.id) ? { ...c, ...updatedMap.get(c.id)! } : c));
          chequesRef.current = updated;
          safeLocalStorageSet('textile_cheques', JSON.stringify(updated));
          return updated;
        });
      }
      return {
        success: true,
        updatedCount: updatedMap.size,
        skipped: txRes.data?.skipped || [],
      };
    }

    const skipped: Array<{ id: string; reason: string }> = [];
    let updatedCount = 0;
    for (const id of chequeIds) {
      const res = await updateChequeStatus(id, newStatus, notes || `Bulk marked ${newStatus}`);
      if (res.success) updatedCount += 1;
      else skipped.push({ id, reason: res.error || 'Failed' });
    }
    return { success: true, updatedCount, skipped };
  };

  // Supplier Payment Reminders
  const addSupplierReminder = (reminder: Omit<SupplierPaymentReminder, 'id' | 'createdAt'>) => {
    const newReminder: SupplierPaymentReminder = {
      ...reminder,
      id: `rem_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setSupplierPaymentReminders((prev) => [newReminder, ...prev]);
    ensureRemoteWrite(
      'addSupplierReminder.save',
      saveErpRecord('supplierPaymentReminders', newReminder)
    );
  };

  const updateSupplierReminder = (id: string, updates: Partial<SupplierPaymentReminder>) => {
    let updatedRecord: SupplierPaymentReminder | null = null;
    setSupplierPaymentReminders((prev) =>
      prev.map((r) => {
        if (r.id === id) {
          updatedRecord = { ...r, ...updates };
          return updatedRecord;
        }
        return r;
      })
    );
    if (updatedRecord) {
      ensureRemoteWrite(
        'updateSupplierReminder.save',
        saveErpRecord('supplierPaymentReminders', updatedRecord)
      );
    }
  };

  const deleteSupplierReminder = (id: string) => {
    setSupplierPaymentReminders((prev) => prev.filter((r) => r.id !== id));
    ensureRemoteWrite(
      'deleteSupplierReminder.delete',
      deleteErpRecord('supplierPaymentReminders', id)
    );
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

  // Cash Transactions (Authoritative GL & Shift Drawer)
  const addCashTransaction = async (
    tx: Omit<CashTransaction, 'id' | 'date'>
  ): Promise<{ success: boolean; error?: string }> => {
    const resolvedLocId =
      tx.locationId && tx.locationId !== GLOBAL_LOCATION_ID ? tx.locationId : operationalLocationId;

    const dedupeKey = [
      resolvedLocId,
      tx.type,
      tx.category,
      Number(tx.amount || 0).toFixed(2),
      (tx.description || '').trim().toLowerCase(),
      tx.fromType || '',
      tx.toType || '',
      tx.toBankId || tx.fromBankId || (tx as any).bankAccountId || '',
    ].join('|');

    if (inFlightCashTxKeysRef.current.has(dedupeKey)) {
      return { success: false, error: 'This cash entry is already being posted. Please wait.' };
    }

    inFlightCashTxKeysRef.current.add(dedupeKey);
    try {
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

      const targetShiftId = tx.shiftId || currentShiftId;
      const activeShiftForTx =
        targetShiftId && tx.category !== 'sale'
          ? shiftsRef.current.find((s) => s.id === targetShiftId)
          : undefined;
      const bankRefId = tx.toBankId || tx.fromBankId;
      const targetBank = bankRefId ? bankAccountsRef.current.find((b) => b.id === bankRefId) : undefined;

      const txRes = await executeCashExpensePost({
        isOnline,
        snapshot: getErpSnapshot(),
        cashTx: newTx,
        activeShift: activeShiftForTx,
        bankAccount: targetBank,
      });

      if (!txRes.success) {
        return { success: false, error: txRes.error || 'Cash transaction failed.' };
      }

      const skipRemoteSync = txRes.mode !== 'local';
      setCashTransactions((prev) => {
        const next = [newTx, ...prev];
        cashTransactionsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        ensureRemoteWrite('cashTx.save', saveCashTransactionToFirestore(newTx));
      }

      if (targetShiftId && tx.category !== 'sale') {
        let shiftToPersist: PosShift | null = null;
        setShifts((prev) =>
          prev.map((s) => {
            if (s.id !== targetShiftId) return s;
            if (tx.type === 'cash_out') {
              const nextExpenses = parseFloat(((s.cashExpenses || 0) + tx.amount).toFixed(2));
              const nextExpected = parseFloat(
                ((s.openingFloat || 0) + (s.cashSales || 0) + ((s as any).nonSaleCashIn || 0) - (s.cashRefunds || 0) - nextExpenses).toFixed(2)
              );
              shiftToPersist = {
                ...s,
                cashExpenses: nextExpenses,
                expectedCashAtClose: nextExpected,
              };
              return shiftToPersist;
            } else if (tx.type === 'cash_in') {
              const nextCashIn = parseFloat((((s as any).nonSaleCashIn || 0) + tx.amount).toFixed(2));
              const nextExpected = parseFloat(
                ((s.openingFloat || 0) + (s.cashSales || 0) + nextCashIn - (s.cashRefunds || 0) - (s.cashExpenses || 0)).toFixed(2)
              );
              shiftToPersist = {
                ...s,
                nonSaleCashIn: nextCashIn,
                expectedCashAtClose: nextExpected,
              };
              return shiftToPersist;
            }
            return s;
          })
        );
        if (shiftToPersist && !skipRemoteSync) {
          ensureRemoteWrite('cashTx.saveShift', saveShiftToFirestore(shiftToPersist));
        }
      }

      if (txRes.delta) {
        commitErpDelta(txRes.delta, { skipRemoteSync });
      }
      if (txRes.mode === 'offline_queued') {
        await refreshOfflineQueue();
      }
      return { success: true };
    } finally {
      inFlightCashTxKeysRef.current.delete(dedupeKey);
    }
  };

  // Hand Exchanges & Cash Flow Deletes
  const deleteCashTransaction = (txId: string) => {
    const tx = cashTransactionsRef.current.find((t) => t.id === txId);
    setCashTransactions((prev) => {
      const next = prev.filter((t) => t.id !== txId);
      cashTransactionsRef.current = next;
      safeLocalStorageSet('textile_cash_tx', JSON.stringify(next));
      return next;
    });
    ensureRemoteWrite('cashTx.delete', deleteCashTransactionFromFirestore(txId));

    // Zero shift opening float or reverse shift cash accumulator so Cash Flow computes 0.00 cleanly
    if (tx) {
      const isOpeningFloatTx =
        tx.id.startsWith('csh_flt_') ||
        tx.id.startsWith('csh_float_') ||
        (tx.description || '').toLowerCase().includes('opening float');
      const targetShiftId =
        tx.shiftId ||
        (isOpeningFloatTx ? tx.referenceId : undefined) ||
        currentShiftId;

      if (targetShiftId) {
        setShifts((prev) =>
          prev.map((s) => {
            if (s.id !== targetShiftId) return s;
            let nextOpeningFloat = s.openingFloat || 0;
            let nextCashSales = s.cashSales || 0;
            let nextCashRefunds = s.cashRefunds || 0;
            let nextCashExpenses = s.cashExpenses || 0;
            let nextNonSaleCashIn = (s as any).nonSaleCashIn || 0;

            if (isOpeningFloatTx) {
              nextOpeningFloat = 0;
            } else if (tx.category === 'sale') {
              if (tx.type === 'cash_in') {
                nextCashSales = Math.max(0, parseFloat((nextCashSales - tx.amount).toFixed(2)));
              } else {
                nextCashRefunds = Math.max(0, parseFloat((nextCashRefunds - tx.amount).toFixed(2)));
              }
            } else if (tx.type === 'cash_out') {
              nextCashExpenses = Math.max(0, parseFloat((nextCashExpenses - tx.amount).toFixed(2)));
            } else if (tx.type === 'cash_in') {
              nextNonSaleCashIn = Math.max(0, parseFloat((nextNonSaleCashIn - tx.amount).toFixed(2)));
            }

            const nextExpected = parseFloat(
              (nextOpeningFloat + nextCashSales + nextNonSaleCashIn - nextCashRefunds - nextCashExpenses).toFixed(2)
            );
            const updatedShift: PosShift = {
              ...s,
              openingFloat: nextOpeningFloat,
              cashSales: nextCashSales,
              cashRefunds: nextCashRefunds,
              cashExpenses: nextCashExpenses,
              expectedCashAtClose: nextExpected,
              ...({ nonSaleCashIn: nextNonSaleCashIn } as any),
            };
            ensureRemoteWrite('deleteCashTx.saveShift', saveShiftToFirestore(updatedShift));
            return updatedShift;
          })
        );
      }
    }

    addActivityLog({
      actionType: 'petty_cash_expense',
      summary: `Cash entry removed (${tx?.type === 'cash_out' ? 'Expense' : 'Receipt'})`,
      details: `Amount: ${getCurrencySymbol(storeSettings)}${tx?.amount.toFixed(2) || '0.00'} • Ref: ${tx?.referenceId || txId}`,
      referenceId: txId,
      isDeletedAction: true,
    });
  };

  const clearAllCashTransactions = async (): Promise<void> => {
    const prevCash = cashTransactionsRef.current;
    const prevShifts = shifts;
    const idempotencyKey = `cash_clear_${
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    }`;

    // Server determines authorized records, deletes them atomically, zeroes shift cash counters, and logs audit event
    const ok = await clearAllCashTransactionsFromFirestore(operationalLocationId, idempotencyKey);
    if (!ok) {
      setCashTransactions(prevCash);
      setShifts(prevShifts);
      return;
    }

    setCashTransactions([]);
    cashTransactionsRef.current = [];
    localStorage.setItem('textile_cash_tx', JSON.stringify([]));
    localStorage.removeItem('textile_cash_transactions');
    idbDelete(STORES.KEYVAL, 'textile_cash_tx').catch((err) => {
      console.warn('IDB clear textile_cash_tx warning:', err);
    });

    setShifts((prev) =>
      prev.map((s) => ({
        ...s,
        openingFloat: 0,
        cashSales: 0,
        cashRefunds: 0,
        cashExpenses: 0,
        expectedCashAtClose: 0,
        ...({ nonSaleCashIn: 0 } as any),
      }))
    );

    addActivityLog({
      actionType: 'petty_cash_expense',
      summary: 'Cash Flow register cleared & drawer balances zeroed',
      details: 'All authorized cash ledger entries purged and open shift float carryovers reset via server transaction',
      isDeletedAction: true,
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
          const totalSettled = Number(item.settledAmount || 0) + Number(settleAmount || 0);
          const status = totalSettled >= Number(item.amount || 0) ? 'settled' : 'partially_settled';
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
      amount: Number(settleAmount || 0),
      description: `Hand exchange settlement repayment ${targeted.direction === 'given' ? 'from' : 'to'} ${targeted.partyName} (Total settled: ${getCurrencySymbol(storeSettings)}${(Number(targeted.settledAmount || 0) + Number(settleAmount || 0)).toFixed(2)})`,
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

    // Purge linked cash transactions (initial float/advance + settlement repayment entries)
    const linkedHexCashIds = cashTransactionsRef.current
      .filter((c) => c.category === 'hand_exchange' && c.referenceId === id)
      .map((c) => c.id);
    if (linkedHexCashIds.length > 0) {
      const idSet = new Set(linkedHexCashIds);
      setCashTransactions((prev) => {
        const next = prev.filter((c) => !idSet.has(c.id));
        cashTransactionsRef.current = next;
        safeLocalStorageSet('textile_cash_tx', JSON.stringify(next));
        return next;
      });
      linkedHexCashIds.forEach((cid) => {
        ensureRemoteWrite('deleteHandExchange.deleteCashTx', deleteCashTransactionFromFirestore(cid));
      });
    }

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
      locationId: orderData.locationId || operationalLocationId,
    };
    setWholesaleOrders((prev) => {
      const updated = [newOrder, ...prev];
      localStorage.setItem('textile_wholesale_orders', JSON.stringify(updated));
      return updated;
    });
    saveWholesaleOrderToFirestore(newOrder).catch((err) =>
      console.warn('Wholesale order sync error:', err)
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

  const updateWholesaleOrder = (id: string, updates: Partial<WholesaleOrder>) => {
    setWholesaleOrders((prev) => {
      const updated = prev.map((order) => {
        if (order.id !== id) return order;
        const merged: WholesaleOrder = {
          ...order,
          ...updates,
          locationId: updates.locationId || order.locationId || operationalLocationId,
        };
        saveWholesaleOrderToFirestore(merged).catch((err) =>
          console.warn('Wholesale order update sync error:', err)
        );
        return merged;
      });
      localStorage.setItem('textile_wholesale_orders', JSON.stringify(updated));
      return updated;
    });
  };

  const updateWholesaleStatus = (id: string, status: WholesaleOrder['status'], tracking?: string, transporter?: string) => {
    setWholesaleOrders((prev) => {
      const updated = prev.map((order) => {
        if (order.id === id) {
          const updatedOrder: WholesaleOrder = {
            ...order,
            status,
            locationId: order.locationId || operationalLocationId,
            trackingNumber: tracking || order.trackingNumber,
            transporterName: transporter || order.transporterName,
          };
          saveWholesaleOrderToFirestore(updatedOrder).catch((err) =>
            console.warn('Wholesale status sync error:', err)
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

  const deleteWholesaleOrder = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const res = await deleteWholesaleOrderFromFirestore(id);
    if (!res.ok) {
      return { success: false, error: res.error || 'Failed to delete wholesale order.' };
    }
    setWholesaleOrders((prev) => {
      const updated = prev.filter((o) => o.id !== id);
      localStorage.setItem('textile_wholesale_orders', JSON.stringify(updated));
      return updated;
    });
    return { success: true };
  };

  const deletePurchaseOrder = async (id: string): Promise<{ success: boolean; error?: string }> => {
    const res = await deletePurchaseOrderFromFirestore(id);
    if (!res.ok) {
      return { success: false, error: res.error || 'Failed to delete purchase order.' };
    }
    setPurchaseOrders((prev) => {
      const updated = prev.filter((p) => p.id !== id);
      localStorage.setItem('textile_purchase_orders', JSON.stringify(updated));
      return updated;
    });
    return { success: true };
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

  const updatePurchaseOrder = (id: string, updates: Partial<PurchaseOrder>) => {
    setPurchaseOrders((prev) => {
      const updated = prev.map((po) => {
        if (po.id !== id) return po;
        const merged: PurchaseOrder = {
          ...po,
          ...updates,
          locationId: updates.locationId || po.locationId || operationalLocationId,
        };
        savePurchaseOrderToFirestore(merged).catch((err) =>
          console.warn('Purchase order update sync error:', err)
        );
        return merged;
      });
      localStorage.setItem('textile_purchase_orders', JSON.stringify(updated));
      return updated;
    });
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
          const currentQty = f.stockByLocation?.[po.locationId] || 0;
          const updatedFab: FabricItem = {
            ...f,
            stockByLocation: {
              ...(f.stockByLocation || {}),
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
          const currentQty = f.stockByLocation?.[newRtv.locationId] || 0;
          const updatedFabric: FabricItem = {
            ...f,
            stockByLocation: {
              ...(f.stockByLocation || {}),
              [newRtv.locationId]: Math.max(0, currentQty - item.metersOrUnits),
            },
          };
          ensureRemoteWrite('createVendorReturn.saveFabric', saveFabricToFirestore(updatedFabric));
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
            ensureRemoteWrite('createVendorReturn.saveSupplier', saveSupplierToFirestore(updatedSup));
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

    // 3. WhatsApp dispatch alert (only when supplier has a saved phone)
    const curr = getCurrencySymbol(storeSettings);
    const rtvSupplier = suppliersRef.current.find(
      (s) => s.id === newRtv.supplierId || s.name === newRtv.supplierName
    );
    if (rtvSupplier?.phone && rtvSupplier.phone.trim()) {
      sendWhatsAppNotification(
        newRtv.supplierName,
        rtvSupplier.phone,
        'invoice',
        `PURCHASE RETURN & DEBIT NOTE ISSUED\nDear ${newRtv.supplierName},\nDebit Note #${debitNoteNumber} (RTV #${returnNumber}) has been issued for ${curr}${newRtv.totalDebitAmount.toFixed(2)} (${totalMeters}m rejected/off-spec fabric). Please adjust against our current statement of account.`,
        debitNoteNumber,
        false
      );
    }

    addActivityLog({
      actionType: 'product_returned',
      summary: `RTV & Debit Note Created: ${debitNoteNumber}`,
      details: `Returned ${totalMeters}m fabric worth ${curr}${newRtv.totalDebitAmount.toFixed(2)} to ${newRtv.supplierName}`,
    });

    setVendorReturns((prev) => [newRtv, ...prev]);
    ensureRemoteWrite('createVendorReturn.save', saveErpRecord('vendorReturns', newRtv));
    return newRtv;
  };

  const updateVendorReturnStatus = (id: string, status: VendorReturn['status']) => {
    let updatedRtv: VendorReturn | null = null;
    setVendorReturns((prev) =>
      prev.map((r) => {
        if (r.id === id) {
          updatedRtv = { ...r, status };
          return updatedRtv;
        }
        return r;
      })
    );
    if (updatedRtv) {
      ensureRemoteWrite('updateVendorReturnStatus.save', saveErpRecord('vendorReturns', updatedRtv));
    }
  };

  const deleteVendorReturn = (id: string) => {
    const existing = vendorReturns.find((r) => r.id === id);
    setVendorReturns((prev) => prev.filter((r) => r.id !== id));
    ensureRemoteWrite('deleteVendorReturn.delete', deleteErpRecord('vendorReturns', id));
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
      const approvedUser = sanitizeStaffForCloud({
        ...approval.payload,
        isStaged: false,
        stagedStatus: 'approved',
      });
      setStaffUsers((prev) => {
        if (prev.some((u) => u.id === approvedUser.id)) return prev;
        return [...prev, approvedUser];
      });
      setDummyStagedUsers((prev) => prev.filter((u) => u.id !== approvedUser.id));
      if (approval.payload.password || approval.payload.pin) {
        await persistStaffCredentialUpdate({
          user: approvedUser,
          updates: {
            username: approvedUser.username,
            password: approval.payload.password,
            pin: approval.payload.pin,
          },
        }).then((r) => {
          if (!r.success) reportRemoteSyncFailure('approval.createStaffCredentials', r.error);
        }).catch((err) => reportRemoteSyncFailure('approval.createStaffCredentials', err));
      } else {
        ensureRemoteWrite('approval.createStaff', saveStaffUserToFirestore(approvedUser));
      }
    } else if (approval.actionType === 'update_user' && approval.targetId && approval.payload) {
      const existingTarget = staffUsers.find((u) => u.id === approval.targetId);
      setStaffUsers((prev) => {
        const updated = prev.map((u) =>
          u.id === approval.targetId ? sanitizeStaffForCloud({ ...u, ...approval.payload }) : u
        );
        const target = updated.find((u) => u.id === approval.targetId);
        if (target) ensureRemoteWrite('approval.updateStaff', saveStaffUserToFirestore(target));
        return updated;
      });
      if (existingTarget && (approval.payload.password || approval.payload.pin)) {
        await persistStaffCredentialUpdate({
          user: existingTarget,
          updates: {
            username: approval.payload.username || existingTarget.username,
            password: approval.payload.password,
            pin: approval.payload.pin,
          },
        }).then((r) => {
          if (!r.success) reportRemoteSyncFailure('approval.updateStaffCredentials', r.error);
        }).catch((err) => reportRemoteSyncFailure('approval.updateStaffCredentials', err));
      }
    } else if (approval.actionType === 'delete_user' && approval.targetId) {
      setStaffUsers((prev) => prev.filter((u) => u.id !== approval.targetId));
      ensureRemoteWrite('approval.deleteStaff', deleteStaffUserFromFirestore(approval.targetId));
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
      const safeApprovedMerged = sanitizeStoreSettingsForClientStorage(merged);
      storeSettingsRef.current = safeApprovedMerged;
      setStoreSettings(safeApprovedMerged);
      safeLocalStorageSet('textile_settings', JSON.stringify(safeApprovedMerged));
      idbSet(STORES.KEYVAL, 'textile_settings', safeApprovedMerged);
      ensureRemoteWrite('approval.saveSettings', saveStoreSettingsToFirestore(safeApprovedMerged));
    } else if (approval.actionType === 'general_change' && approval.payload) {
      const { entity, op, id, data } = approval.payload;
      if (entity === 'location') {
        if (op === 'add' && data) setLocations((prev) => [...prev, data]);
        else if (op === 'update' && id) setLocations((prev) => prev.map((l) => (l.id === id ? { ...l, ...data } : l)));
        else if (op === 'delete' && id) setLocations((prev) => prev.filter((l) => l.id !== id));
      } else if (entity === 'fabric') {
        if (op === 'add' && data) {
          const safeData = {
            ...data,
            stockByLocation: data?.stockByLocation && typeof data.stockByLocation === 'object' ? data.stockByLocation : {},
          };
          setFabrics((prev) => [safeData, ...prev]);
          ensureRemoteWrite('approval.addFabric', saveFabricToFirestore(safeData));
        } else if (op === 'update' && id) {
          setFabrics((prev) => {
            const next = prev.map((f) => (f.id === id ? { ...f, ...data } : f));
            const t = next.find((f) => f.id === id);
            if (t) ensureRemoteWrite('approval.updateFabric', saveFabricToFirestore(t, { profileOnly: true }));
            return next;
          });
        } else if (op === 'delete' && id) {
          markEntitiesDeleted('fabrics', [{ id }], true);
          setFabrics((prev) => prev.filter((f) => f.id !== id));
          deleteFabricFromFirestore(id)
            .then((ok) => {
              if (ok) {
                persistTombstones(clearPendingCloudDeletes(tombstoneStateRef.current, 'fabrics', [id]));
              } else {
                reportRemoteSyncFailure('approval.deleteFabric', 'Remote fabric delete rejected');
              }
            })
            .catch((err) => reportRemoteSyncFailure('approval.deleteFabric', err));
        }
      } else if (entity === 'supplier') {
        if (op === 'add' && data) {
          setSuppliers((prev) => [data, ...prev]);
          ensureRemoteWrite('approval.addSupplier', saveSupplierToFirestore(data));
        } else if (op === 'update' && id) {
          setSuppliers((prev) =>
            prev.map((s) => {
              if (s.id === id) {
                const updated = sanitizeUpdatedSupplier(s, data || {});
                ensureRemoteWrite('approval.updateSupplier', saveSupplierToFirestore(updated));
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

  // Stock Transfers (Unified In-Transit Accounting DR 1210 / CR 1200 + Stock Ledger)
  const createStockTransfer = async (
    fromLocId: string,
    toLocId: string,
    items: { fabricId: string; fabricName: string; quantity: number; unit: any }[],
    notes?: string
  ): Promise<{ success: boolean; error?: string }> => {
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
      transferredBy: currentUser?.name || 'Dispatch Coordinator',
      notes,
    };

    const stn = convertLegacyTransferToStn(
      newTrf,
      effectiveLocations,
      currentUser?.name || 'Dispatch Coordinator'
    );

    const txRes = await executeTransferStageDispatch({
      isOnline,
      snapshot: getErpSnapshot(),
      stn,
      policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
      collectionName: 'stockTransfers',
    });

    if (!txRes.success) {
      return { success: false, error: txRes.error || 'Stock transfer dispatch failed.' };
    }

    const skipRemoteSync = txRes.mode !== 'local';
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync });
    }

    const touchedIds = new Set(items.map((i) => i.fabricId));
    const changedFabrics: FabricItem[] = [];
    setFabrics((prev) =>
      prev.map((fab) => {
        if (!touchedIds.has(fab.id)) return fab;
        const fabBalances = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
        const updatedFab: FabricItem = {
          ...fab,
          stockByLocation:
            fabBalances.length > 0
              ? deriveLegacyStockByLocation(fab.id, fabBalances, fab.stockByLocation)
              : fab.stockByLocation,
        };
        if (!skipRemoteSync) changedFabrics.push(updatedFab);
        return updatedFab;
      })
    );
    if (!skipRemoteSync && changedFabrics.length > 0) {
      ensureRemoteWrite('transferDispatch.saveFabrics', bulkSaveFabricsToFirestore(changedFabrics));
    }

    const stampedTrf: StockTransfer = {
      ...newTrf,
      ...(txRes.data?.updatedStn ? {
        inTransitDispatched: true,
        inTransitDispatchedAt: txRes.data.updatedStn.inTransitDispatchedAt,
        inTransitTotalCost: txRes.data.updatedStn.inTransitTotalCost,
      } : { inTransitDispatched: true }),
    } as StockTransfer;

    setStockTransfers((prev) => {
      const updated = [stampedTrf, ...prev];
      localStorage.setItem('textile_stock_transfers', JSON.stringify(updated));
      return updated;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('transferDispatch.saveTransfer', saveStockTransferToFirestore(stampedTrf));
    }
    if (txRes.mode === 'offline_queued') {
      await refreshOfflineQueue();
    }
    return { success: true };
  };

  const receiveStockTransfer = async (
    transferId: string
  ): Promise<{ success: boolean; error?: string }> => {
    const trf = stockTransfers.find((t) => t.id === transferId);
    if (!trf) return { success: false, error: 'Stock transfer record not found.' };
    if (trf.status === 'received' || (trf as any).receiptConfirmedAt) {
      return { success: false, error: 'Transfer has already been received.' };
    }

    let stn = convertLegacyTransferToStn(trf, effectiveLocations, currentUser?.name || 'Receiver');

    // Ensure In-Transit dispatch is recorded atomically before clearing In-Transit on receipt
    if (!stn.inTransitDispatched) {
      const dispRes = await executeTransferStageDispatch({
        isOnline,
        snapshot: getErpSnapshot(),
        stn,
        policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
        collectionName: 'stockTransfers',
      });
      if (!dispRes.success) {
        return { success: false, error: dispRes.error || 'Origin dispatch validation failed.' };
      }
      const dispSkip = dispRes.mode === 'firestore' || dispRes.mode === 'mysql';
      if (dispRes.delta) {
        commitErpDelta(dispRes.delta, { skipRemoteSync: dispSkip });
      }
      if (dispRes.data?.updatedStn) {
        stn = dispRes.data.updatedStn;
      } else {
        stn = { ...stn, inTransitDispatched: true };
      }
    }

    const recRes = await executeTransferReceipt({
      isOnline,
      snapshot: getErpSnapshot(),
      stn,
      collectionName: 'stockTransfers',
    });

    if (!recRes.success) {
      return { success: false, error: recRes.error || 'Stock transfer receipt failed.' };
    }

    const skipRemoteSync = recRes.mode !== 'local';
    if (recRes.delta) {
      commitErpDelta(recRes.delta, { skipRemoteSync });
    }

    const touchedIds = new Set(trf.items.map((i) => i.fabricId));
    const changedReceiveFabrics: FabricItem[] = [];
    setFabrics((prev) =>
      prev.map((fab) => {
        if (!touchedIds.has(fab.id)) return fab;
        const fabBalances = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
        const updatedFab: FabricItem = {
          ...fab,
          stockByLocation:
            fabBalances.length > 0
              ? deriveLegacyStockByLocation(fab.id, fabBalances, fab.stockByLocation)
              : fab.stockByLocation,
        };
        if (!skipRemoteSync) changedReceiveFabrics.push(updatedFab);
        return updatedFab;
      })
    );
    if (!skipRemoteSync && changedReceiveFabrics.length > 0) {
      ensureRemoteWrite('transferReceive.saveFabrics', bulkSaveFabricsToFirestore(changedReceiveFabrics));
    }

    setStockTransfers((prev) => {
      const updated = prev.map((t) => {
        if (t.id !== transferId) return t;
        const updatedTrf: StockTransfer = {
          ...t,
          status: 'received',
          ...(recRes.data?.updatedStn?.receiptConfirmedAt
            ? { receiptConfirmedAt: recRes.data.updatedStn.receiptConfirmedAt }
            : {}),
        } as StockTransfer;
        if (!skipRemoteSync) {
          ensureRemoteWrite('transferReceive.saveTransfer', saveStockTransferToFirestore(updatedTrf));
        }
        return updatedTrf;
      });
      localStorage.setItem('textile_stock_transfers', JSON.stringify(updated));
      return updated;
    });
    if (recRes.mode === 'offline_queued') {
      await refreshOfflineQueue();
    }
    return { success: true };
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

  // WhatsApp Marketing, Automated CRM & Offline Reconnect Engine
  const openWaLinkInDom = (url: string) => {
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
  };

  const sendWhatsAppNotification = (
    recipientName: string,
    recipientPhone: string,
    type: WhatsAppNotification['type'],
    message: string,
    referenceId?: string,
    openDirectLink: boolean = false
  ) => {
    const waSettings = storeSettingsRef.current?.whatsAppSettings || DEFAULT_WHATSAPP_AUTOMATION_SETTINGS;
    if (waSettings.enabled === false) {
      return;
    }
    const cleanPhone = String(recipientPhone || '').trim();
    if (!cleanPhone) {
      return;
    }
    const normPhone = normalizePhoneNumber(cleanPhone, waSettings.defaultCountryCode);
    const waUrl = generateWaLink(normPhone || cleanPhone, message, waSettings.defaultCountryCode);
    const nowIso = new Date().toISOString();

    if (openDirectLink) {
      openWaLinkInDom(waUrl);
    }

    const queueLocally = () => {
      enqueueOfflineWhatsAppItem({
        recipientName,
        recipientPhone: normPhone || cleanPhone,
        type,
        message,
        referenceId,
        locationId: operationalLocationId,
      });
      setWhatsAppOutbox(loadWhatsAppOutbox());
      const queuedLog: WhatsAppNotification = {
        id: `wa_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        timestamp: nowIso,
        recipientName,
        recipientPhone: normPhone || cleanPhone,
        type,
        message,
        status: 'queued_offline',
        provider: waSettings.provider || 'wa_link',
        referenceId,
        locationId: operationalLocationId,
        queuedOffline: true,
      };
      setWhatsAppNotifications((prev) => [queuedLog, ...prev]);
    };

    if (!isOnlineRef.current && waSettings.queueWhenOffline) {
      queueLocally();
      return;
    }

    if (hasAuthoritativeWhatsAppBackend() && waSettings.provider !== 'wa_link') {
      void sendWhatsAppViaServer({
        phoneNumber: normPhone || cleanPhone,
        customerName: recipientName,
        messageText: message,
        type,
        locationId: operationalLocationId,
        referenceId,
        bypassQuietHours: false,
      }).then((res) => {
        if (res.notification) {
          setWhatsAppNotifications((prev) => [res.notification!, ...prev.filter((w) => w.id !== res.notification!.id)]);
          return;
        }
        if (!res.success && waSettings.queueWhenOffline && isTransientWhatsAppNetworkError(res.error)) {
          queueLocally();
          return;
        }
        if (!res.success && openDirectLink && waSettings.fallbackToWaLinkWhenGatewayDown) {
          openWaLinkInDom(waUrl);
        }
        const fallbackLog: WhatsAppNotification = {
          id: `wa_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          timestamp: nowIso,
          recipientName,
          recipientPhone: normPhone || cleanPhone,
          type,
          message,
          status: res.success ? 'sent' : 'failed',
          provider: waSettings.provider,
          referenceId,
          errorMessage: res.error,
        };
        setWhatsAppNotifications((prev) => [fallbackLog, ...prev]);
      });
      return;
    }

    const newLog: WhatsAppNotification = {
      id: `wa_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      timestamp: nowIso,
      recipientName,
      recipientPhone: normPhone || cleanPhone,
      type,
      message,
      status: 'delivered',
      provider: waSettings.provider || 'wa_link',
      referenceId,
      locationId: operationalLocationId,
    };

    setWhatsAppNotifications((prev) => [newLog, ...prev]);
    if (hasAuthoritativeWhatsAppBackend()) {
      ensureRemoteWrite(
        'sendWhatsAppNotification.save',
        saveErpRecord('whatsAppNotifications', toDbWhatsAppNotification(newLog, currentUser?.name || 'System'))
      );
    }
  };

  const sendWhatsAppMessageWithApi: AppContextType['sendWhatsAppMessageWithApi'] = async (params) => {
    const waSettings = storeSettingsRef.current?.whatsAppSettings || DEFAULT_WHATSAPP_AUTOMATION_SETTINGS;
    if (waSettings.enabled === false) {
      return { success: false, error: 'WhatsApp automation engine is disabled in Settings -> WhatsApp.' };
    }
    const normPhone = normalizePhoneNumber(params.recipientPhone, waSettings.defaultCountryCode);
    const waUrl = generateWaLink(normPhone || params.recipientPhone, params.message, waSettings.defaultCountryCode);
    const nowIso = new Date().toISOString();

    if (params.openWaLink) {
      openWaLinkInDom(waUrl);
    }

    const enqueueLocalMsg = (): { success: true; queuedOffline: true; waLinkUrl: string } => {
      enqueueOfflineWhatsAppItem({
        recipientName: params.recipientName,
        recipientPhone: normPhone || params.recipientPhone,
        recipientType: params.supplierId ? 'supplier' : params.customerId ? 'customer' : 'other',
        recipientId: params.customerId || params.supplierId,
        type: params.type,
        message: params.message,
        referenceId: params.referenceId,
        templateKey: params.templateKey,
        locationId: operationalLocationId,
      });
      setWhatsAppOutbox(loadWhatsAppOutbox());
      const queuedLog: WhatsAppNotification = {
        id: `wa_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        timestamp: nowIso,
        recipientName: params.recipientName,
        recipientPhone: normPhone || params.recipientPhone,
        type: params.type,
        message: params.message,
        status: 'queued_offline',
        provider: waSettings.provider || 'wa_link',
        referenceId: params.referenceId,
        templateKey: params.templateKey,
        locationId: operationalLocationId,
        queuedOffline: true,
      };
      setWhatsAppNotifications((prev) => [queuedLog, ...prev]);
      return { success: true, queuedOffline: true, waLinkUrl: waUrl };
    };

    if (!isOnlineRef.current) {
      if (waSettings.queueWhenOffline) {
        return enqueueLocalMsg();
      }
      return { success: false, error: 'Internet connection is offline and offline queueing is disabled.' };
    }

    if (hasAuthoritativeWhatsAppBackend()) {
      const res = await sendWhatsAppViaServer({
        phoneNumber: normPhone || params.recipientPhone,
        customerName: params.recipientName,
        messageText: params.message,
        type: params.type,
        customerId: params.customerId,
        supplierId: params.supplierId,
        locationId: operationalLocationId,
        referenceId: params.referenceId,
        templateKey: params.templateKey,
        bypassQuietHours: params.bypassQuietHours,
      });
      if (res.notification) {
        setWhatsAppNotifications((prev) => [res.notification!, ...prev.filter((w) => w.id !== res.notification!.id)]);
      } else if (!res.success && waSettings.queueWhenOffline && isTransientWhatsAppNetworkError(res.error)) {
        return enqueueLocalMsg();
      }
      if (!res.success && waSettings.fallbackToWaLinkWhenGatewayDown) {
        openWaLinkInDom(waUrl);
      }
      return {
        success: res.success,
        waLinkUrl: res.waLinkUrl || waUrl,
        error: res.error,
      };
    }

    const localLog: WhatsAppNotification = {
      id: `wa_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      timestamp: nowIso,
      recipientName: params.recipientName,
      recipientPhone: normPhone || params.recipientPhone,
      type: params.type,
      message: params.message,
      status: 'delivered',
      provider: waSettings.provider || 'wa_link',
      referenceId: params.referenceId,
      templateKey: params.templateKey,
      locationId: operationalLocationId,
    };
    setWhatsAppNotifications((prev) => [localLog, ...prev]);
    return { success: true, waLinkUrl: waUrl };
  };

  const launchWhatsAppCampaign: AppContextType['launchWhatsAppCampaign'] = async (params) => {
    const waSettings = storeSettingsRef.current?.whatsAppSettings || DEFAULT_WHATSAPP_AUTOMATION_SETTINGS;
    if (waSettings.enabled === false) {
      return { success: false, error: 'WhatsApp automation engine is disabled in Settings -> WhatsApp.' };
    }
    const recipients = buildCampaignAudience({
      segment: params.audienceSegment,
      customers,
      creditAccounts: customerCreditAccounts,
      tailoringOrders,
      wholesaleOrders,
      sales,
      targetCity: params.targetCity,
      minPurchases: params.minPurchases,
      customCustomerIds: params.customCustomerIds,
      defaultCountryCode: waSettings.defaultCountryCode,
    });

    if (recipients.length === 0) {
      return { success: false, error: 'No matching customers with valid phone numbers found for this segment.' };
    }

    const queueCampaignOffline = (): { success: true; campaign: WhatsAppCampaign } => {
      const campaignId = `wacamp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const nowIso = new Date().toISOString();
      const storeName = storeSettings.businessName || storeSettings.storeName || 'Our Store';
      const currency = getCurrencySymbol(storeSettings);
      const queuedNotifs: WhatsAppNotification[] = [];

      recipients.slice(0, 50).forEach((rec) => {
        const rendered = params.messageTemplate
          .replace(/\{\{\s*customerName\s*\}\}/gi, rec.name)
          .replace(/\{\{\s*storeName\s*\}\}/gi, storeName)
          .replace(/\{\{\s*city\s*\}\}/gi, rec.city || '')
          .replace(/\{\{\s*loyaltyPoints\s*\}\}/gi, String(rec.loyaltyPoints || 0))
          .replace(/\{\{\s*outstandingAmount\s*\}\}/gi, `${currency}${Number(rec.outstandingAmount || 0).toFixed(2)}`);

        enqueueOfflineWhatsAppItem({
          recipientName: rec.name,
          recipientPhone: rec.phone,
          recipientType: 'customer',
          recipientId: rec.customerId,
          type: 'marketing_campaign',
          message: rendered,
          campaignId,
          templateKey: 'promo_campaign',
          locationId: operationalLocationId,
        });
        queuedNotifs.push({
          id: `wa_q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowIso,
          recipientName: rec.name,
          recipientPhone: rec.phone,
          type: 'marketing_campaign',
          message: rendered,
          status: 'queued_offline',
          provider: waSettings.provider || 'wa_link',
          campaignId,
          locationId: operationalLocationId,
          queuedOffline: true,
        });
      });
      setWhatsAppOutbox(loadWhatsAppOutbox());
      setWhatsAppNotifications((prev) => [...queuedNotifs, ...prev]);

      const queuedCampaign: WhatsAppCampaign = {
        id: campaignId,
        name: params.name,
        audienceSegment: params.audienceSegment,
        targetCity: params.targetCity,
        minPurchases: params.minPurchases,
        messageTemplate: params.messageTemplate,
        recipientCount: queuedNotifs.length,
        sentCount: 0,
        queuedCount: queuedNotifs.length,
        failedCount: 0,
        status: 'partially_queued',
        locationId: operationalLocationId,
        createdBy: currentUser?.name || 'Staff',
        createdAt: nowIso,
      };
      setWhatsAppCampaigns((prev) => [queuedCampaign, ...prev]);
      return { success: true, campaign: queuedCampaign };
    };

    if (!isOnlineRef.current) {
      if (!waSettings.queueWhenOffline) {
        return { success: false, error: 'Offline: enable "Queue Messages Offline" in Settings -> WhatsApp to queue campaigns.' };
      }
      return queueCampaignOffline();
    }

    if (hasAuthoritativeWhatsAppBackend()) {
      const res = await launchWhatsAppCampaignOnServer({
        name: params.name,
        audienceSegment: params.audienceSegment,
        audienceFilterCity: params.targetCity,
        messageTemplate: params.messageTemplate,
        recipients,
        ignoreQuietHours: params.ignoreQuietHours,
      });
      if (!res.success || !res.campaign) {
        if (waSettings.queueWhenOffline && isTransientWhatsAppNetworkError(res.error)) {
          return queueCampaignOffline();
        }
        return { success: false, error: res.error || 'Server failed to launch campaign.' };
      }
      setWhatsAppCampaigns((prev) => [res.campaign!, ...prev]);
      if (res.notifications && res.notifications.length > 0) {
        setWhatsAppNotifications((prev) => [...res.notifications!, ...prev]);
      }
      return { success: true, campaign: res.campaign };
    }

    const storeName = storeSettings.businessName || storeSettings.storeName || 'Our Store';
    const currency = getCurrencySymbol(storeSettings);
    const campaignId = `wacamp_${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();
    const logs: WhatsAppNotification[] = recipients.slice(0, 50).map((rec, idx) => ({
      id: `wa_camp_${Date.now()}_${idx}`,
      timestamp: formatReadableTimestamp(),
      recipientName: rec.name,
      recipientPhone: rec.phone,
      type: 'marketing_campaign',
      message: params.messageTemplate
        .replace(/\{\{\s*customerName\s*\}\}/gi, rec.name)
        .replace(/\{\{\s*storeName\s*\}\}/gi, storeName)
        .replace(/\{\{\s*loyaltyPoints\s*\}\}/gi, String(rec.loyaltyPoints || 0))
        .replace(/\{\{\s*outstandingAmount\s*\}\}/gi, `${currency}${Number(rec.outstandingAmount || 0).toFixed(2)}`),
      status: 'sent',
      provider: waSettings.provider || 'wa_link',
      campaignId,
      locationId: operationalLocationId,
    }));
    const campaign: WhatsAppCampaign = {
      id: campaignId,
      name: params.name,
      audienceSegment: params.audienceSegment,
      targetCity: params.targetCity,
      minPurchases: params.minPurchases,
      messageTemplate: params.messageTemplate,
      recipientCount: logs.length,
      sentCount: logs.length,
      queuedCount: 0,
      failedCount: 0,
      status: 'completed',
      locationId: operationalLocationId,
      createdBy: currentUser?.name || 'Staff',
      createdAt: nowIso,
      sentAt: nowIso,
    };
    setWhatsAppCampaigns((prev) => [campaign, ...prev]);
    setWhatsAppNotifications((prev) => [...logs, ...prev]);
    return { success: true, campaign };
  };

  const saveWhatsAppCrmRule: AppContextType['saveWhatsAppCrmRule'] = async (rule) => {
    const cleanRule: WhatsAppCrmRule = {
      ...rule,
      updatedAt: new Date().toISOString(),
      createdBy: rule.createdBy || currentUser?.name || 'Staff',
    };
    setWhatsAppCrmRules((prev) => {
      const exists = prev.some((r) => r.id === cleanRule.id);
      return exists ? prev.map((r) => (r.id === cleanRule.id ? cleanRule : r)) : [cleanRule, ...prev];
    });
    if (hasAuthoritativeWhatsAppBackend()) {
      return saveErpRecord('whatsAppCrmRules', toDbWhatsAppCrmRule(cleanRule));
    }
    return true;
  };

  const deleteWhatsAppCrmRule: AppContextType['deleteWhatsAppCrmRule'] = async (ruleId) => {
    setWhatsAppCrmRules((prev) => prev.filter((r) => r.id !== ruleId));
    if (hasAuthoritativeWhatsAppBackend()) {
      return deleteErpRecord('whatsAppCrmRules', ruleId);
    }
    return true;
  };

  const runWhatsAppCrmAutomation: AppContextType['runWhatsAppCrmAutomation'] = async (ignoreQuietHours = false) => {
    const waSettings = storeSettings.whatsAppSettings || DEFAULT_WHATSAPP_AUTOMATION_SETTINGS;
    if (waSettings.enabled === false) {
      return {
        success: false,
        dispatchedCount: 0,
        queuedCount: 0,
        skippedCooldownCount: 0,
        error: 'WhatsApp automation engine is disabled in Settings -> WhatsApp.',
      };
    }
    if (!ignoreQuietHours && isQuietHoursNow(waSettings)) {
      return {
        success: false,
        dispatchedCount: 0,
        queuedCount: 0,
        skippedCooldownCount: 0,
        error: `CRM automation paused during quiet hours (${waSettings.quietHoursStart} - ${waSettings.quietHoursEnd}).`,
      };
    }

    const candidates = evaluateCrmRuleCandidates({
      rules: whatsAppCrmRules,
      settings: storeSettings,
      customers,
      creditAccounts: customerCreditAccounts,
      cheques,
      tailoringOrders,
      suppliers,
      supplierPaymentReminders,
      sales,
      existingNotifications: whatsAppNotifications,
    });

    if (candidates.length === 0) {
      return { success: true, dispatchedCount: 0, queuedCount: 0, skippedCooldownCount: 0 };
    }

    if (!isOnlineRef.current) {
      if (!waSettings.queueWhenOffline) {
        return {
          success: false,
          dispatchedCount: 0,
          queuedCount: 0,
          skippedCooldownCount: 0,
          error: 'Offline: enable offline queuing in Settings -> WhatsApp to queue CRM reminders.',
        };
      }
      const queuedLogs: WhatsAppNotification[] = [];
      candidates.forEach((c) => {
        enqueueOfflineWhatsAppItem({
          recipientName: c.customerName,
          recipientPhone: c.phoneNumber,
          recipientType: c.recipientType,
          recipientId: c.customerId || c.supplierId,
          type: 'crm_alert',
          message: c.messageText,
          referenceId: c.referenceId,
          crmRuleId: c.ruleId,
          templateKey: c.templateKey,
          locationId: c.locationId || operationalLocationId,
        });
        queuedLogs.push({
          id: `wa_crm_q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatReadableTimestamp(),
          recipientName: c.customerName,
          recipientPhone: c.phoneNumber,
          type: 'crm_alert',
          message: c.messageText,
          status: 'queued_offline',
          provider: waSettings.provider || 'wa_link',
          crmRuleId: c.ruleId,
          referenceId: c.referenceId,
          queuedOffline: true,
        });
      });
      setWhatsAppOutbox(loadWhatsAppOutbox());
      setWhatsAppNotifications((prev) => [...queuedLogs, ...prev]);
      return { success: true, dispatchedCount: 0, queuedCount: queuedLogs.length, skippedCooldownCount: 0 };
    }

    if (hasAuthoritativeWhatsAppBackend()) {
      const res = await runWhatsAppCrmOnServer({ candidates, ignoreQuietHours });
      if (!res.success) {
        return {
          success: false,
          dispatchedCount: 0,
          queuedCount: 0,
          skippedCooldownCount: 0,
          error: res.error,
        };
      }
      if (res.notifications && res.notifications.length > 0) {
        setWhatsAppNotifications((prev) => [...res.notifications!, ...prev]);
      }
      const nowIso = new Date().toISOString();
      const ruleHitCounts = new Map<string, number>();
      (res.notifications || []).forEach((n) => {
        if (n.crmRuleId && n.status !== 'failed') {
          ruleHitCounts.set(n.crmRuleId, (ruleHitCounts.get(n.crmRuleId) || 0) + 1);
        }
      });
      setWhatsAppCrmRules((prev) =>
        prev.map((r) =>
          ruleHitCounts.has(r.id)
            ? { ...r, lastRunAt: nowIso, lastDispatchedCount: ruleHitCounts.get(r.id) }
            : r
        )
      );
      return {
        success: true,
        dispatchedCount: res.dispatchedCount || 0,
        queuedCount: 0,
        skippedCooldownCount: res.skippedCooldownCount || 0,
      };
    }

    const nowIso = new Date().toISOString();
    const localLogs: WhatsAppNotification[] = candidates.map((c, idx) => ({
      id: `wa_crm_${Date.now()}_${idx}`,
      timestamp: formatReadableTimestamp(),
      recipientName: c.customerName,
      recipientPhone: c.phoneNumber,
      type: 'crm_alert',
      message: c.messageText,
      status: 'sent',
      provider: waSettings.provider || 'wa_link',
      crmRuleId: c.ruleId,
      referenceId: c.referenceId,
      recipientType: c.recipientType,
      recipientId: c.customerId || c.supplierId,
      locationId: c.locationId || operationalLocationId,
    }));
    setWhatsAppNotifications((prev) => [...localLogs, ...prev]);
    setWhatsAppCrmRules((prev) =>
      prev.map((r) => {
        const count = candidates.filter((c) => c.ruleId === r.id).length;
        return count > 0 ? { ...r, lastRunAt: nowIso, lastDispatchedCount: count } : r;
      })
    );
    return {
      success: true,
      dispatchedCount: localLogs.length,
      queuedCount: 0,
      skippedCooldownCount: 0,
    };
  };

  const flushWhatsAppOutbox = async (): Promise<{ flushedCount: number; failedCount: number }> => {
    const pending = whatsAppOutboxRef.current;
    if (!isOnlineRef.current || pending.length === 0) {
      return { flushedCount: 0, failedCount: 0 };
    }
    setIsFlushingWhatsAppOutbox(true);
    try {
      const waSettings = storeSettingsRef.current?.whatsAppSettings || DEFAULT_WHATSAPP_AUTOMATION_SETTINGS;
      const result = await flushWhatsAppOutboxQueue({
        outbox: pending,
        isOnline: isOnlineRef.current,
        defaultCountryCode: waSettings.defaultCountryCode,
      });
      setWhatsAppOutbox(result.remaining);
      if (result.sentNotifications.length > 0) {
        setWhatsAppNotifications((prev) => [...result.sentNotifications, ...prev]);
      }
      return { flushedCount: result.flushedCount, failedCount: result.failedCount };
    } finally {
      setIsFlushingWhatsAppOutbox(false);
    }
  };
  flushWhatsAppOutboxRef.current = flushWhatsAppOutbox;

  useEffect(() => {
    if (
      isServerBackendReady &&
      isOnline &&
      whatsAppOutboxRef.current.length > 0 &&
      storeSettingsRef.current?.whatsAppSettings?.autoRetryOfflineOnReconnect !== false
    ) {
      void flushWhatsAppOutboxRef.current();
    }
  }, [isServerBackendReady, isOnline]);

  const saveWhatsAppApiConfig: AppContextType['saveWhatsAppApiConfig'] = async (params) => {
    const res = await saveWhatsAppConfigOnServer(params);
    if (!res.success) {
      return { success: false, error: res.error };
    }
    const mergedWa = {
      ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
      ...(res.whatsAppSettings || params.whatsAppSettings),
    };
    setStoreSettings((prev) => {
      const updated = sanitizeStoreSettingsForClientStorage({
        ...prev,
        whatsAppSettings: mergedWa,
      });
      storeSettingsRef.current = updated;
      safeLocalStorageSet('textile_settings', JSON.stringify(updated));
      idbSet(STORES.KEYVAL, 'textile_settings', updated).catch(() => {});
      return updated;
    });
    return { success: true };
  };

  const sendWhatsAppTestMessage: AppContextType['sendWhatsAppTestMessage'] = async (params) => {
    const res = await sendWhatsAppTestOnServer(params);
    if (res.notification) {
      setWhatsAppNotifications((prev) => [res.notification!, ...prev]);
    }
    if (res.waLinkUrl && (params.whatsAppSettings?.provider === 'wa_link' || !hasAuthoritativeWhatsAppBackend())) {
      openWaLinkInDom(res.waLinkUrl);
    }
    return { success: res.success, waLinkUrl: res.waLinkUrl, error: res.error };
  };

  const deleteWhatsAppNotification = (id: string) => {
    setWhatsAppNotifications((prev) => {
      const remaining = prev.filter((w) => w.id !== id);
      localStorage.setItem('textile_whatsapp_logs', JSON.stringify(remaining));
      return remaining;
    });
    if (hasAuthoritativeWhatsAppBackend()) {
      ensureRemoteWrite(
        'deleteWhatsAppNotification.delete',
        deleteErpRecord('whatsAppNotifications', id)
      );
    }
  };

  const autoRanCrmRef = useRef<boolean>(false);
  useEffect(() => {
    if (
      isServerBackendReady &&
      isOnline &&
      !autoRanCrmRef.current &&
      storeSettings.whatsAppSettings?.enabled !== false &&
      storeSettings.whatsAppSettings?.autoRunCrmOnLoad === true &&
      ['super_admin', 'branch_admin', 'store_manager', 'accountant'].includes(currentUser?.role || '')
    ) {
      autoRanCrmRef.current = true;
      void runWhatsAppCrmAutomation(false);
    }
  }, [isServerBackendReady, isOnline, storeSettings.whatsAppSettings?.enabled, storeSettings.whatsAppSettings?.autoRunCrmOnLoad, currentUser?.role]);

  const clearWhatsAppNotifications = () => {
    const existingIds = whatsAppNotifications.map((w) => w.id).filter(Boolean);
    setWhatsAppNotifications([]);
    localStorage.removeItem('textile_whatsapp_logs');
    if (hasAuthoritativeWhatsAppBackend() && existingIds.length > 0) {
      const targetCol = isMySqlActive() ? 'whatsapp_notifications' : 'whatsAppNotifications';
      ensureRemoteWrite(
        'clearWhatsAppNotifications.delete',
        (async () => {
          let allOk = true;
          for (let i = 0; i < existingIds.length; i += 150) {
            const batch = existingIds.slice(i, i + 150);
            const r = await commitOperationalOps(
              batch.map((id) => ({
                op: 'delete' as const,
                collection: targetCol,
                docId: id,
              }))
            );
            if (!r.success) allOk = false;
          }
          return allOk;
        })()
      );
    }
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

    const currentStock = fabric.stockByLocation?.[operationalLocationId] || 0;
    const newStock = Math.max(0, currentStock - meters);
    updateFabric(
      fabricId,
      {
        stockByLocation: {
          ...(fabric.stockByLocation || {}),
          [operationalLocationId]: newStock,
        },
      },
      { skipStockAlert: true }
    );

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
      ensureRemoteWrite('recordCustomerCreditSale.saveAccount', saveCustomerCreditAccountToFirestore(savedAcc));
    }

    // Also update customer outstandingBalance in customers collection
    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        const updatedCust = {
          ...c,
          outstandingBalance: finalBalance,
        };
        ensureRemoteWrite('recordCustomerCreditSale.saveCustomer', saveCustomerToFirestore(updatedCust));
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
    ensureRemoteWrite('recordCustomerCreditSale.saveCreditTx', saveCustomerCreditTxToFirestore(newTx));
  };

  const updateCustomerCreditLimit = (customerId: string, newLimit: number, newPeriodDays?: number) => {
    const prevAcc = customerCreditAccounts.find((a) => a.customerId === customerId);
    const prevCust = customers.find((c) => c.id === customerId);

    setCustomerCreditAccounts((prev) => {
      const existing = prev.find((a) => a.customerId === customerId);
      if (existing) {
        return prev.map((acc) => {
          if (acc.customerId !== customerId) return acc;
          return {
            ...acc,
            creditLimit: newLimit,
            creditPeriodDays: newPeriodDays !== undefined ? newPeriodDays : acc.creditPeriodDays,
          };
        });
      }
      const currentBal = Number(prevCust?.outstandingBalance || 0);
      const newAcc: CustomerCreditAccount = {
        customerId,
        customerName: prevCust?.name || 'Customer',
        customerPhone: prevCust?.phone || '',
        creditLimit: newLimit,
        creditPeriodDays: newPeriodDays !== undefined ? newPeriodDays : 30,
        totalCreditSales: currentBal,
        totalPaymentsReceived: 0,
        outstandingBalance: currentBal,
        isBlocked: false,
      };
      return [...prev, newAcc];
    });

    setCustomers((prev) =>
      prev.map((c) => (c.id === customerId ? { ...c, creditLimit: newLimit } : c))
    );

    ensureRemoteWrite(
      'updateCustomerCreditLimit',
      updateCustomerCreditLimitToFirestore(customerId, newLimit, {
        creditPeriodDays: newPeriodDays,
        reason: 'Credit limit updated via ERP',
      }).then((r) => r.ok),
      () => {
        if (prevAcc) {
          setCustomerCreditAccounts((prev) =>
            prev.map((acc) => (acc.customerId === customerId ? prevAcc : acc))
          );
        }
        if (prevCust) {
          setCustomers((prev) =>
            prev.map((c) => (c.id === customerId ? prevCust : c))
          );
        }
      }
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
      ensureRemoteWrite('recordCustomerCreditReturn.saveAccount', saveCustomerCreditAccountToFirestore(accToSave));
    }

    setCustomers((prev) =>
      prev.map((c) => {
        if (c.id !== customerId) return c;
        const updatedCust = {
          ...c,
          outstandingBalance: newBalance,
        };
        ensureRemoteWrite('recordCustomerCreditReturn.saveCustomer', saveCustomerToFirestore(updatedCust));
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
      ensureRemoteWrite('recordCustomerCreditReturn.saveCreditTx', saveCustomerCreditTxToFirestore(newTx));
    }

    addActivityLog({
      actionType: 'product_returned',
      summary: `Credit Customer Return Adjusted: ${customer?.name || customerId}`,
      details: `Ref: ${referenceNumber}${originalInvoiceNumber ? ` • Bill #${originalInvoiceNumber}` : ''} • Credit Deducted: ${(storeSettings.currencySymbol || 'Rs')} ${appliedCredit.toFixed(2)} • New Balance: ${(storeSettings.currencySymbol || 'Rs')} ${newBalance.toFixed(2)}`,
      referenceId: referenceNumber,
    });

    return { appliedCredit, excessRefund, newBalance };
  };

  const recordCustomerCreditPayment = async (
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
  ): Promise<{ success: boolean; error?: string }> => {
    const customer = customersRef.current.find((c) => c.id === customerId);
    if (!customer) {
      return { success: false, error: 'Customer not found.' };
    }

    const custPayKey = `${customerId}|${paymentMode}|${Number(amount || 0).toFixed(2)}|${destinationType || 'cash_drawer'}|${bankAccountId || ''}|${(notes || '').trim().toLowerCase()}`;
    if (inFlightCustPayKeysRef.current.has(custPayKey)) {
      return { success: false, error: 'This customer payment is already being posted. Please wait.' };
    }
    inFlightCustPayKeysRef.current.add(custPayKey);
    try {
      const existingAcc = customerCreditAccountsRef.current.find((a) => a.customerId === customerId);
      const {
        savedAcc,
        newTx,
        remainingBalance,
        resolvedDest,
        targetBank,
        cashTxRecord,
        activeShiftForTx,
      } = buildCustomerCreditPaymentArtifacts({
        customer,
        existingAcc,
        amount,
        paymentMode,
        receiptNumber,
        notes,
        destinationType,
        bankAccountId,
        bankAccounts: bankAccountsRef.current,
        fromDetails,
        toDetails,
        skipCashTransaction,
        shifts: shiftsRef.current,
        currentShiftId,
        currentUserId,
        actorName: currentUser.name,
        operationalLocationId,
        storeSettings,
      });
      const dateStr = newTx.date;

      const txRes = await executeCustomerCreditPayment({
        isOnline,
        snapshot: getErpSnapshot(),
        creditTx: newTx,
        customer,
        creditAccount: savedAcc,
        locationId: operationalLocationId,
        paymentMode,
        destinationType: resolvedDest,
        bankAccount: targetBank,
        cashTx: cashTxRecord,
        activeShift: cashTxRecord ? activeShiftForTx : undefined,
      });

      if (!txRes.success) {
        return { success: false, error: txRes.error || 'Customer credit payment failed.' };
      }

      const skipRemoteSync = txRes.mode !== 'local';
      if (txRes.delta) {
        commitErpDelta(txRes.delta, { skipRemoteSync });
      }

      setCustomerCreditAccounts((prev) => {
        const exists = prev.some((a) => a.customerId === customerId);
        const next = exists
          ? prev.map((a) => (a.customerId === customerId ? savedAcc : a))
          : [...prev, savedAcc];
        customerCreditAccountsRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        ensureRemoteWrite('recordCustomerCreditPayment.saveAccount', saveCustomerCreditAccountToFirestore(savedAcc));
      }

      setCustomers((prev) => {
        const next = prev.map((c) =>
          c.id === customerId ? { ...c, outstandingBalance: remainingBalance } : c
        );
        customersRef.current = next;
        return next;
      });
      if (!skipRemoteSync) {
        ensureRemoteWrite('recordCustomerCreditPayment.saveCustomer', saveCustomerToFirestore({ ...customer, outstandingBalance: remainingBalance }));
      }

      setCustomerCreditTxs((prev) => [newTx, ...prev]);
      if (!skipRemoteSync) {
        ensureRemoteWrite('recordCustomerCreditPayment.saveCreditTx', saveCustomerCreditTxToFirestore(newTx));
      }

      if (resolvedDest === 'bank_account' && targetBank) {
        const nextTargetBal = Number((Number(targetBank.currentBalance ?? (targetBank as any).balance ?? 0) + Number(amount || 0)).toFixed(2));
        setBankAccounts((prev) => {
          const next = prev.map((b) =>
            b.id === targetBank.id
              ? { ...b, currentBalance: Number((Number(b.currentBalance ?? (b as any).balance ?? 0) + Number(amount || 0)).toFixed(2)) }
              : b
          );
          bankAccountsRef.current = next;
          return next;
        });
        if (!skipRemoteSync) {
          ensureRemoteWrite(
            'recordCustomerCreditPayment.saveBankAccount',
            saveBankAccountToFirestore({
              ...targetBank,
              currentBalance: nextTargetBal,
            })
          );
        }
      }

      if (cashTxRecord) {
        setCashTransactions((prev) => {
          const next = [cashTxRecord, ...prev];
          cashTransactionsRef.current = next;
          return next;
        });
        if (!skipRemoteSync) {
          ensureRemoteWrite('recordCustomerCreditPayment.saveCashTx', saveCashTransactionToFirestore(cashTxRecord));
        }
        if (activeShiftForTx) {
          let updatedShift: PosShift | null = null;
          setShifts((prev) =>
            prev.map((s) => {
              if (s.id !== activeShiftForTx.id) return s;
              const nextNonSale = parseFloat((Number((s as any).nonSaleCashIn || 0) + Number(amount || 0)).toFixed(2));
              const nextExp = parseFloat(
                (Number(s.openingFloat || 0) + Number(s.cashSales || 0) + nextNonSale - Number(s.cashRefunds || 0) - Number(s.cashExpenses || 0)).toFixed(2)
              );
              updatedShift = { ...s, nonSaleCashIn: nextNonSale, expectedCashAtClose: nextExp } as PosShift;
              return updatedShift;
            })
          );
          if (updatedShift && !skipRemoteSync) {
            ensureRemoteWrite('recordCustomerCreditPayment.saveShift', saveShiftToFirestore(updatedShift));
          }
        }
      }

      if (txRes.mode === 'offline_queued') {
        await refreshOfflineQueue();
      }
      void dateStr;
      return { success: true };
    } finally {
      inFlightCustPayKeysRef.current.delete(custPayKey);
    }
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

  const createGoodsReceivedNote = async (
    grnData: Omit<GoodsReceivedNote, 'id' | 'grnNumber' | 'date'>
  ): Promise<GoodsReceivedNote> => {
    const draftGrn = buildDraftGrnRecord({
      grnData,
      grnPrefix: storeSettings.featureModules?.grnPrefix || 'GRN-',
      existingGrnCount: goodsReceivedNotes.length,
    });
    const grnNumber = draftGrn.grnNumber;

    const linkedPo = grnData.purchaseOrderId
      ? inwardPurchaseOrders.find((p) => p.id === grnData.purchaseOrderId)
      : undefined;

    const txRes = await executeGrnReceipt({
      isOnline,
      snapshot: getErpSnapshot(),
      grn: draftGrn,
      linkedPo,
    });

    if (!txRes.success) {
      throw new Error(txRes.error || 'Goods Received Note failed.');
    }

    const skipRemoteSync = txRes.mode !== 'local';
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync });
    }

    const touchedIds = new Set(
      grnData.items.map((i) => i.fabricIdTarget).filter(Boolean) as string[]
    );
    if (touchedIds.size > 0) {
      const updatedFabrics: FabricItem[] = [];
      setFabrics((prev) => {
        const res = projectFabricStockFromBalances(
          prev,
          touchedIds,
          stockBalancesRef.current,
          txRes.delta?.newBalances
        );
        if (!skipRemoteSync) updatedFabrics.push(...res.changedFabrics);
        return res.nextFabrics;
      });
      if (!skipRemoteSync && updatedFabrics.length > 0) {
        ensureRemoteWrite('createGrn.bulkSaveFabrics', bulkSaveFabricsToFirestore(updatedFabrics));
      }
    }

    let generatedRtvId: string | undefined = undefined;
    if (storeSettings.featureModules?.autoGenerateRtvOnShortage && grnData.totalShortageMeters > 0) {
      const rtvPayload = buildShortageRtvFromGrn({
        grnData,
        grnNumber,
        locations,
        actorName: currentUser.name,
      });
      if (rtvPayload) {
        const rtvRecord = createVendorReturn(rtvPayload);
        generatedRtvId = rtvRecord.id;
      }
    }

    if (grnData.purchaseOrderId) {
      setInwardPurchaseOrders((prev) =>
        prev.map((po) => {
          if (po.id !== grnData.purchaseOrderId) return po;
          const updatedPo = computePoAfterGrnReceipt(po, grnData.items);
          if (!skipRemoteSync) {
            ensureRemoteWrite('createGrn.saveInwardPo', saveInwardPurchaseOrderToFirestore(updatedPo));
          }
          return updatedPo;
        })
      );
    }

    const newGrn: GoodsReceivedNote = {
      ...draftGrn,
      generatedRtvId,
    };

    setGoodsReceivedNotes((prev) => {
      const updated = [newGrn, ...prev];
      localStorage.setItem('textile_goods_received_notes', JSON.stringify(updated));
      return updated;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('createGrn.saveGrn', saveGoodsReceivedNoteToFirestore(newGrn));
    }
    if (txRes.mode === 'offline_queued') {
      await refreshOfflineQueue();
    }
    return newGrn;
  };

  // -------------------------------------------------------------
  // Operational Feature 4: Custom Tailoring Orders
  // -------------------------------------------------------------
  const addTailoringOrder = async (
    orderData: Omit<TailoringOrder, 'id' | 'orderNumber' | 'bookingDate'>
  ): Promise<TailoringOrder> => {
    const yr = new Date().getFullYear();
    const count = tailoringOrders.length + 1;
    const orderNumber = `TLR-${yr.toString().slice(-2)}${String(count).padStart(3, '0')}`;
    const draftOrder: TailoringOrder = {
      ...orderData,
      id: `tlr_${Date.now()}`,
      orderNumber,
      bookingDate: new Date().toISOString().slice(0, 10),
    };

    let finalOrder = draftOrder;
    let skipRemoteSync = false;
    const consumedMeters = Number(draftOrder.fabricMetersConsumed ?? draftOrder.storeFabricMeters ?? 0);

    if (draftOrder.linkedFabricId && consumedMeters > 0) {
      const txRes = await executeTailoringOrderWithConsumption({
        isOnline,
        snapshot: getErpSnapshot(),
        order: draftOrder,
        policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
      });

      if (!txRes.success) {
        throw new Error(txRes.error || 'Tailoring fabric consumption failed.');
      }

      skipRemoteSync = txRes.mode !== 'local';
      finalOrder = txRes.data?.updatedOrder || draftOrder;
      if (txRes.delta) {
        commitErpDelta(txRes.delta, { skipRemoteSync });
      }

      const fab = fabricsRef.current.find((f) => f.id === draftOrder.linkedFabricId);
      if (fab) {
        const fabBalances = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
        const updatedFab: FabricItem = {
          ...fab,
          stockByLocation:
            fabBalances.length > 0
              ? deriveLegacyStockByLocation(fab.id, fabBalances, fab.stockByLocation)
              : fab.stockByLocation,
        };
        setFabrics((prev) => prev.map((f) => (f.id === fab.id ? updatedFab : f)));
        if (!skipRemoteSync) {
          ensureRemoteWrite('addTailoringOrder.saveFabric', saveFabricToFirestore(updatedFab));
        }
      }
      if (txRes.mode === 'offline_queued') {
        await refreshOfflineQueue();
      }
    }

    setTailoringOrders((prev) => {
      const updated = [finalOrder, ...prev];
      localStorage.setItem('textile_tailoring_orders', JSON.stringify(updated));
      return updated;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('addTailoringOrder.saveOrder', saveTailoringOrderToFirestore(finalOrder));
    }
    return finalOrder;
  };

  const updateTailoringOrderStatus = (id: string, status: TailoringOrderStatus) => {
    setTailoringOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id !== id) return o;
        const updatedOrder = { ...o, status };
        saveTailoringOrderToFirestore(updatedOrder).catch((err) =>
          console.warn('Firestore updateTailoringOrderStatus error:', err)
        );
        if (
          (storeSettings.featureModules?.autoNotifyTailoringReady || storeSettings.whatsAppSettings?.autoSendTailoringReady) &&
          (status === 'trial_ready' || status === 'ready_for_delivery') &&
          o.customerPhone &&
          o.customerPhone.trim()
        ) {
          const msg =
            status === 'trial_ready'
              ? `Dear ${o.customerName}, your tailored ${o.garmentType} (${o.orderNumber}) is ready for Trial Fitting at ${currentLocation.name}. Kindly visit us!`
              : formatWhatsAppTemplateFromSettings(storeSettings, 'tailoring_ready', {
                  customerName: o.customerName,
                  storeName: storeSettings.businessName || storeSettings.storeName || currentLocation.name,
                  orderNumber: o.orderNumber,
                  garmentType: o.garmentType,
                  currency: storeSettings.currencySymbol || 'Rs',
                  balanceDue: Number(o.balanceDue || 0).toFixed(2),
                });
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

  const updateStockTransferStage = async (
    id: string,
    newStage: StockTransferStatus,
    details?: {
      notes?: string;
      driverOrCourierName?: string;
      driverPhone?: string;
      vehicleNumber?: string;
      operatorName?: string;
    }
  ): Promise<{ success: boolean; error?: string }> => {
    const stn = stockTransferNotes.find((s) => s.id === id);
    if (!stn) return { success: false, error: 'Stock Transfer Note not found.' };
    if (stn.status === 'confirmed_received' || stn.status === 'received') {
      return { success: false, error: 'Transfer has already been confirmed and received.' };
    }

    const opName = details?.operatorName || currentUser.name;
    const { candidateStn, shouldDispatchInTransit } = buildTransferStageDispatchDraft({
      stn,
      newStage,
      operatorName: opName,
      details,
    });

    let finalStn = candidateStn;
    let skipRemoteSync = false;

    if (shouldDispatchInTransit) {
      const txRes = await executeTransferStageDispatch({
        isOnline,
        snapshot: getErpSnapshot(),
        stn: candidateStn,
        policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
        collectionName: 'stockTransferNotes',
      });

      if (!txRes.success) {
        return { success: false, error: txRes.error || 'Transfer dispatch failed.' };
      }

      skipRemoteSync = txRes.mode !== 'local';
      finalStn = {
        ...candidateStn,
        ...(txRes.data?.updatedStn || {}),
        inTransitDispatched: true,
      };

      if (txRes.delta) {
        commitErpDelta(txRes.delta, { skipRemoteSync });
      }

      const touchedIds = new Set<string>(stn.items.map((i) => i.fabricId));
      const changedFabrics: FabricItem[] = [];
      setFabrics((prev) => {
        const res = projectFabricStockFromBalances(prev, touchedIds, stockBalancesRef.current);
        if (!skipRemoteSync) changedFabrics.push(...res.changedFabrics);
        return res.nextFabrics;
      });
      if (!skipRemoteSync && changedFabrics.length > 0) {
        ensureRemoteWrite('stnStage.saveFabrics', bulkSaveFabricsToFirestore(changedFabrics));
      }
      if (txRes.mode === 'offline_queued') {
        await refreshOfflineQueue();
      }
    }

    setStockTransferNotes((prev) => {
      const updatedList = prev.map((s) => (s.id === id ? finalStn : s));
      localStorage.setItem('textile_stock_transfer_notes', JSON.stringify(updatedList));
      return updatedList;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('stnStage.saveStn', saveStockTransferNoteToFirestore(finalStn));
    }

    addActivityLog({
      actionType: 'stock_transfer',
      operatorId: currentUser.id,
      operatorName: opName,
      summary: `STN ${stn.stnNumber || stn.transferNumber} status updated to: ${newStage.replace(/_/g, ' ').toUpperCase()}`,
      details: details?.notes || `Logistics stage transition to ${newStage}`,
    });
    return { success: true };
  };

  const confirmDestinationBranchTransfer = async (
    id: string,
    managerName: string,
    inspectionNotes?: string,
    verifiedItems?: { fabricId: string; metersReceived: number }[],
    discrepancies?: StockTransferDiscrepancy[],
    receivingManagerPin?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const stn = stockTransferNotes.find((s) => s.id === id);
    if (!stn) return { success: false, error: 'Stock Transfer Note not found.' };
    if (stn.status === 'confirmed_received' || stn.status === 'received' || stn.receiptConfirmedAt) {
      return { success: false, error: 'Transfer has already been confirmed and received.' };
    }

    const fromLocName = stn.fromLocationName || stn.sourceLocationName || 'Origin Branch';
    const toLocId = stn.toLocationId || stn.destinationLocationId || '';
    const toLocName = stn.toLocationName || stn.destinationLocationName || 'Destination Branch';
    const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

    let workingStn = stn;
    if (!workingStn.inTransitDispatched) {
      const dispRes = await executeTransferStageDispatch({
        isOnline,
        snapshot: getErpSnapshot(),
        stn: workingStn,
        policy: { allowNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed) },
        collectionName: 'stockTransferNotes',
      });
      if (!dispRes.success) {
        return { success: false, error: dispRes.error || 'Origin dispatch validation failed.' };
      }
      const dispSkip = dispRes.mode !== 'local';
      if (dispRes.delta) {
        commitErpDelta(dispRes.delta, { skipRemoteSync: dispSkip });
      }
      workingStn = {
        ...workingStn,
        ...(dispRes.data?.updatedStn || {}),
        inTransitDispatched: true,
      };
    }

    const {
      confirmedDraft,
      totalVarianceM,
      hasDisc,
    } = buildConfirmedTransferReceiptDraft({
      stn: workingStn,
      fabrics: fabricsRef.current,
      managerName,
      inspectionNotes,
      verifiedItems,
      discrepancies,
      receivingManagerPin,
      dateStr,
    });

    const recRes = await executeTransferReceipt({
      isOnline,
      snapshot: getErpSnapshot(),
      stn: confirmedDraft,
      verifiedItems,
      collectionName: 'stockTransferNotes',
    });

    if (!recRes.success) {
      return { success: false, error: recRes.error || 'Transfer receipt failed.' };
    }

    const skipRemoteSync = recRes.mode !== 'local';
    if (recRes.delta) {
      commitErpDelta(recRes.delta, { skipRemoteSync });
    }

    // Update fabrics from authoritative stockBalances ONLY (zero double deduction)
    const touchedIds = new Set(workingStn.items.map((i) => i.fabricId));
    const changedFabrics: FabricItem[] = [];
    setFabrics((prev) =>
      prev.map((fab) => {
        if (!touchedIds.has(fab.id)) return fab;
        const fabBalances = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
        const updatedFab: FabricItem = {
          ...fab,
          stockByLocation:
            fabBalances.length > 0
              ? deriveLegacyStockByLocation(fab.id, fabBalances, fab.stockByLocation)
              : fab.stockByLocation,
        };
        if (!skipRemoteSync) changedFabrics.push(updatedFab);
        return updatedFab;
      })
    );
    if (!skipRemoteSync && changedFabrics.length > 0) {
      ensureRemoteWrite('stnConfirm.saveFabrics', bulkSaveFabricsToFirestore(changedFabrics));
    }

    const finalConfirmedStn: StockTransferNote = {
      ...confirmedDraft,
      ...(recRes.data?.updatedStn || {}),
      status: 'confirmed_received',
      destinationManagerConfirmed: true,
    };

    setStockTransferNotes((prev) => {
      const updatedList = prev.map((s) => (s.id === id ? finalConfirmedStn : s));
      localStorage.setItem('textile_stock_transfer_notes', JSON.stringify(updatedList));
      return updatedList;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('stnConfirm.saveStn', saveStockTransferNoteToFirestore(finalConfirmedStn));
    }
    if (recRes.mode === 'offline_queued') {
      await refreshOfflineQueue();
    }

    addActivityLog({
      actionType: 'stock_transfer',
      operatorId: currentUser.id,
      operatorName: managerName,
      locationId: toLocId,
      summary: `STN ${stn.stnNumber || stn.transferNumber} Confirmed by Destination Manager (${managerName}) - Stocks Transferred${hasDisc ? ` [Variance: ${totalVarianceM.toFixed(1)}m]` : ''}`,
      details: `Stock moved atomically via In-Transit (1210) from ${fromLocName} to ${toLocName} (${stn.totalMeters}m dispatched, variance: ${totalVarianceM.toFixed(1)}m).`,
    });
    return { success: true };
  };

  const receiveStockTransferNote = async (
    id: string,
    receivedBy: string
  ): Promise<{ success: boolean; error?: string }> => {
    return confirmDestinationBranchTransfer(id, receivedBy);
  };

  const wipeAllDataExceptSettings = async (): Promise<{
    success: boolean;
    deletedCount: number;
    errors: string[];
  }> => {
    // Preserve store settings (stripped of stale wiped alert IDs), locations, branch selection, and auth status
    const cleanedSettings = stripOperationalAlertsFromSettings(
      storeSettingsRef.current || storeSettings
    );
    const savedLocations = localStorage.getItem('textile_locations');
    const savedLocId = localStorage.getItem('textile_loc_id');
    const savedAuth = localStorage.getItem('textile_auth_status');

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
      WHATSAPP_CAMPAIGNS_STORAGE_KEY,
      WHATSAPP_CRM_RULES_STORAGE_KEY,
      WHATSAPP_OUTBOX_STORAGE_KEY,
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
      'textile_system_alerts',
      'textile_local_alert_ledger',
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
      'textile_dummy_pending_approvals',
      'textile_dummy_staged_settings',
      'textile_dummy_staged_users',
      'textile_web_active_inquiry_id',
      'textile_web_cust_name',
      'textile_web_cust_phone',
      'textile_erp_stock_balances',
      'textile_erp_rfqs',
      'textile_erp_supplier_quotations',
      'textile_erp_supplier_invoices',
      'textile_erp_pricing_rules',
      'textile_erp_storefront_orders',
      TOMBSTONES_STORAGE_KEY,
    ];
    try {
      const mysqlBufferKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('textile_mysql_buffer_')) {
          mysqlBufferKeys.push(k);
        }
      }
      mysqlBufferKeys.forEach((k) => localStorage.removeItem(k));
    } catch {}
    keysToRemove.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });
    tombstoneStateRef.current = createEmptyTombstoneState();

    try {
      sessionStorage.removeItem('takkufy_active_session_id');
      sessionStorage.removeItem('takkufy_active_session_seconds');
    } catch {}

    // Preserve active super admin account (sanitized — never keep plaintext secrets)
    const activeSuperUser = sanitizeStaffForCloud(
      (currentUser?.role === 'super_admin' && !currentUser.isDummyAdmin && !currentUser.isStaged
        ? currentUser
        : staffUsers.find((u) => u.id === 'usr_superadmin')) ||
      INITIAL_STAFF_USERS.find((u) => u.role === 'super_admin') ||
      INITIAL_STAFF_USERS[0]
    );
    const preservedStaff = [activeSuperUser];

    // Ensure preserved settings, locations, branch, and active superadmin remain intact in localStorage
    safeLocalStorageSet('textile_settings', JSON.stringify(cleanedSettings));
    if (savedLocations) localStorage.setItem('textile_locations', savedLocations);
    if (savedLocId) localStorage.setItem('textile_loc_id', savedLocId);
    if (savedAuth) localStorage.setItem('textile_auth_status', savedAuth);
    safeLocalStorageSet('textile_staff_users', JSON.stringify(preservedStaff));
    safeLocalStorageSet('textile_current_user_id', activeSuperUser.id);

    // Clear ALL operational caches and queued items in IndexedDB (preserving textile_settings & textile_locations)
    try {
      await Promise.all([
        ...keysToRemove.map((k) => idbDelete(STORES.KEYVAL, k)),
        idbSet(STORES.KEYVAL, 'textile_settings', cleanedSettings),
        idbSet(STORES.KEYVAL, 'textile_staff_users', preservedStaff),
        idbClear(STORES.OFFLINE_QUEUE),
        idbClear(STORES.IMAGES),
      ]);
      setOfflineQueue([]);
      await refreshStorageEstimate();
    } catch (idbErr) {
      console.warn('IndexedDB operational cache cleanup notice:', idbErr);
    }

    // Clear refs synchronously so any background sync reads empty operational datasets immediately
    storeSettingsRef.current = cleanedSettings;
    fabricsRef.current = [];
    customersRef.current = [];
    storefrontSessionsRef.current = [];
    chequesRef.current = [];
    suppliersRef.current = [];
    supplierTransactionsRef.current = [];
    bankAccountsRef.current = [];
    returnVouchersRef.current = [];
    systemAlertsRef.current = [];
    customerCreditAccountsRef.current = [];
    cashTransactionsRef.current = [];
    shiftsRef.current = [];
    lastOperationalSyncKeyRef.current = '';

    // Reset all React state to clean empty datasets while keeping storeSettings & locations intact
    setStoreSettings(cleanedSettings);
    setFabrics([]);
    setCustomers([]);
    setCheques([]);
    setCashTransactions([]);
    setHandExchanges([]);
    setWholesaleOrders([]);
    setPurchaseOrders([]);
    setWhatsAppNotifications([]);
    setWhatsAppCampaigns([]);
    setWhatsAppCrmRules(INITIAL_WHATSAPP_CRM_RULES);
    setWhatsAppOutbox([]);
    setSuppliers([]);
    setSupplierTransactions([]);
    setSupplierPaymentReminders([]);
    setVendorReturns([]);
    setBankAccounts([]);
    setStaffUsers(preservedStaff);
    setCurrentUserId(activeSuperUser.id);
    setDummyPendingApprovals([]);
    setDummyStagedSettings(null);
    setDummyStagedUsers([]);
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
    setSystemAlerts([]);
    setLocalAlertLedger({
      acknowledgedSecurity: [],
      resolvedSecurity: [],
      clearedSecurity: [],
      resolvedOperational: [],
      clearedOperational: [],
      resolvedFloat: [],
      clearedFloat: [],
    });
    setShifts([]);
    setCurrentShiftId(null);
    setActivityLogs([]);
    setStockBalances([]);
    stockBalancesRef.current = [];
    setRfqs([]);
    setSupplierQuotations([]);
    setSupplierInvoices([]);
    supplierInvoicesRef.current = [];
    setPricingRules([]);
    setStorefrontOrders([]);

    // Permanently wipe all transactional collections from Firestore (and MySQL if active)
    let deletedCount = 0;
    const errors: string[] = [];
    let success = true;

    try {
      await saveStaffUserToFirestore(activeSuperUser).catch((err) => {
        reportRemoteSyncFailure('wipeData.saveSuperUser', err);
        errors.push(`Staff session preserve failed: ${err?.message || err}`);
      });
      await syncActiveTerminalSession(activeSuperUser);
      await saveStoreSettingsToFirestore(cleanedSettings).catch((err) => {
        reportRemoteSyncFailure('wipeData.saveSettings', err);
        errors.push(`Store settings preserve failed: ${err?.message || err}`);
      });
      const fsResult = await wipeFirestoreCollectionsExceptSettings(activeSuperUser.id);
      deletedCount += fsResult.deletedCount;
      if (!fsResult.success) {
        success = false;
        errors.push(...fsResult.errors);
      }

      if (isMySqlActive()) {
        const mySqlResult = await wipeMySqlOperationalTables(
          activeSuperUser.id,
          cleanedSettings.databaseConfig
        );
        deletedCount += mySqlResult.deletedCount || 0;
        if (!mySqlResult.success) {
          success = false;
          if (mySqlResult.errors?.length) errors.push(...mySqlResult.errors);
        }
      }

      return { success, deletedCount, errors };
    } catch (err: any) {
      console.warn('wipeAllDataExceptSettings remote wipe failed:', err);
      return { success: false, deletedCount, errors: [err?.message || String(err)] };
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

  // -------------------------------------------------------------
  // ERP Core Ledger, Stock Ledger, Purchasing, Override & P2 Helpers
  // -------------------------------------------------------------
  function getErpSnapshot(): ErpLedgerContextSnapshot {
    return {
      coa: chartOfAccountsRef.current,
      fiscalPeriods: fiscalPeriodsRef.current,
      journalEntries: journalEntriesRef.current,
      stockBalances: stockBalancesRef.current,
      stockMovements: stockMovementsRef.current,
      fabrics: fabricsRef.current,
      actorId: currentUser?.id || currentUserId || 'system',
      actorName: currentUser?.name || 'System',
      actorRole: currentUser?.role || 'staff',
    };
  }

  function commitErpDelta(
    delta: ErpMutationDelta,
    _options?: { skipRemoteSync?: boolean }
  ): void {
    // Client trust boundary: commitErpDelta ONLY applies authoritative server/atomic-TX deltas to React state & refs.
    // Generic bulkSaveErpRecords writes to ledger collections are never triggered from client state updates.
    if (delta.newBalances.length > 0) {
      setStockBalances((prev) => {
        const map = new Map<string, StockBalance>(prev.map((b) => [b.id, b]));
        delta.newBalances.forEach((b) => map.set(b.id, b));
        const next = Array.from(map.values());
        stockBalancesRef.current = next;
        return next;
      });
    }
    if (delta.newMovements.length > 0) {
      setStockMovements((prev) => {
        const next = [...delta.newMovements, ...prev];
        stockMovementsRef.current = next;
        return next;
      });
    }
    if (delta.newCostSnapshots.length > 0) {
      setInventoryCostSnapshots((prev) => {
        const next = [...delta.newCostSnapshots, ...prev];
        inventoryCostSnapshotsRef.current = next;
        return next;
      });
    }
    if (delta.newJournalEntries.length > 0) {
      setJournalEntries((prev) => {
        const next = [...delta.newJournalEntries, ...prev];
        journalEntriesRef.current = next;
        return next;
      });
    }
    if (delta.newJournalLines.length > 0) {
      setJournalLines((prev) => {
        const next = [...delta.newJournalLines, ...prev];
        journalLinesRef.current = next;
        return next;
      });
    }
    if (delta.newAuditEvents.length > 0) {
      setAuditEvents((prev) => {
        const next = [...delta.newAuditEvents, ...prev];
        auditEventsRef.current = next;
        return next;
      });
    }
  }

  const unifiedPurchaseOrders = useMemo(
    () => normalizeLegacyPurchaseOrders(inwardPurchaseOrders, purchaseOrders),
    [inwardPurchaseOrders, purchaseOrders]
  );

  const verifyManagerOverride = async (params: {
    usernameOrPin: string;
    action: string;
    branchId?: string;
  }): Promise<{ authorized: boolean; overrideToken?: string; approverName?: string; error?: string }> => {
    const branchId = params.branchId || operationalLocationId;
    const res = await verifyManagerOverrideService({
      usernameOrPin: params.usernameOrPin,
      action: params.action,
      branchId,
      staffUsers,
      currentUser,
      dbConfig: storeSettings.databaseConfig,
    });
    if (res.authorized && res.auditEvent) {
      commitErpDelta(
        {
          newBalances: [],
          newMovements: [],
          newCostSnapshots: [],
          newJournalEntries: [],
          newJournalLines: [],
          newAuditEvents: [res.auditEvent],
        },
        { skipRemoteSync: true }
      );
    }
    return {
      authorized: res.authorized,
      overrideToken: res.overrideToken,
      approverName: res.approverName,
      error: res.error,
    };
  };

  const postBalancedJournal = async (
    input: CreatePostedJournalInput
  ): Promise<{ success: boolean; entry?: JournalEntry; error?: string }> => {
    try {
      const txRes = await runAuthoritativeManualJournalTx({
        isOnline,
        snapshot: getErpSnapshot(),
        input,
      });
      if (!txRes.success) {
        return { success: false, error: txRes.error || 'Journal posting failed' };
      }
      if (txRes.delta) {
        commitErpDelta(txRes.delta, { skipRemoteSync: true });
      }
      return { success: true, entry: txRes.data?.entry };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Journal posting failed' };
    }
  };

  const closeFiscalPeriod = async (
    periodId: string
  ): Promise<{ success: boolean; error?: string }> => {
    const period = fiscalPeriodsRef.current.find((p) => p.id === periodId);
    if (!period) return { success: false, error: 'Fiscal period not found.' };
    if (period.status === 'closed') return { success: false, error: 'Period is already closed.' };

    const txRes = await executeFiscalPeriodClose({
      isOnline,
      coa: chartOfAccountsRef.current,
      fiscalPeriod: period,
      entries: journalEntriesRef.current,
      lines: journalLinesRef.current,
      locationId: operationalLocationId,
      closedBy: currentUser.name,
      actorId: currentUser.id,
    });

    if (!txRes.success || !txRes.data) {
      return { success: false, error: txRes.error || 'Failed to close fiscal period' };
    }

    const skipRemoteSync = txRes.mode !== 'local';
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync: true });
    } else if (txRes.data.closingEntry) {
      commitErpDelta(
        {
          newBalances: [],
          newMovements: [],
          newCostSnapshots: [],
          newJournalEntries: [txRes.data.closingEntry],
          newJournalLines: txRes.data.closingLines || [],
          newAuditEvents: [],
        },
        { skipRemoteSync: true }
      );
    }

    const closedPeriod = txRes.data.closedPeriod;
    setFiscalPeriods((prev) => {
      const next = prev.map((p) => (p.id === periodId ? closedPeriod : p));
      fiscalPeriodsRef.current = next;
      return next;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('closeFiscalPeriod.savePeriod', saveErpRecord('fiscalPeriods', closedPeriod));
    }

    return { success: true };
  };

  const reconcileArApWithGl = (): SubledgerReconciliationReport => {
    return reconcileArApSubledgersWithGl({
      coa: chartOfAccountsRef.current,
      entries: journalEntriesRef.current,
      lines: journalLinesRef.current,
      creditAccounts: customerCreditAccounts,
      customers,
      suppliers,
    });
  };

  const verifyErpMigration = () =>
    verifyErpMigrationIntegrity({
      chartOfAccounts: chartOfAccountsRef.current,
      journalEntries: journalEntriesRef.current,
      journalLines: journalLinesRef.current,
      stockBalances: stockBalancesRef.current,
      stockMovements: stockMovementsRef.current,
      creditAccounts: customerCreditAccountsRef.current,
      suppliers: suppliersRef.current,
      syncIdempotencyKeys,
    });

  const runFullIntegrityCheck = async (): Promise<ErpIntegrityReport> => {
    if (isMySqlActive() || isFirestoreActive()) {
      const res = await callAuthoritativeErpEndpoint<{ report?: ErpIntegrityReport }>(
        '/api/erp/integrity-check',
        {}
      );
      if (res.success && res.data?.report) {
        return res.data.report;
      }
      throw new Error(res.error || 'Server ERP integrity audit request failed.');
    }
    return runErpIntegrityCheck({
      chartOfAccounts: chartOfAccountsRef.current,
      fiscalPeriods: fiscalPeriodsRef.current,
      journalEntries: journalEntriesRef.current,
      journalLines: journalLinesRef.current,
      stockBalances: stockBalancesRef.current,
      stockMovements: stockMovementsRef.current,
      fabrics: fabricsRef.current,
      customers: customersRef.current,
      creditAccounts: customerCreditAccountsRef.current,
      suppliers: suppliersRef.current,
      supplierInvoices: supplierInvoicesRef.current,
      paymentAllocations,
      sales,
      returns,
      stockTransferNotes,
      goodsReceivedNotes,
      syncIdempotencyKeys: syncIdempotencyKeysRef.current,
      storeAllowsNegativeStock: Boolean(storeSettings.featureModules?.negativeStockAllowed),
    });
  };

  const getTrialBalanceReport = (branchId?: string): TrialBalanceRow[] =>
    computeTrialBalance(chartOfAccountsRef.current, journalEntriesRef.current, journalLinesRef.current, {
      locationId: branchId,
    });

  const getGlIncomeStatement = (fromDate?: string, toDate?: string, branchId?: string): IncomeStatementReport =>
    computeIncomeStatementFromGl(chartOfAccountsRef.current, journalEntriesRef.current, journalLinesRef.current, {
      fromDate,
      toDate,
      locationId: branchId,
    });

  const getGlBalanceSheet = (asOfDate?: string, branchId?: string): BalanceSheetReport =>
    computeBalanceSheetFromGl(chartOfAccountsRef.current, journalEntriesRef.current, journalLinesRef.current, {
      asOfDate,
      locationId: branchId,
    });

  const explainSkuStock = (fabricId: string, branchId?: string) => {
    const fab = fabricsRef.current.find((f) => f.id === fabricId) || {
      id: fabricId,
      costPrice: 0,
      stockByLocation: {},
    };
    return explainSkuStockBalance(
      fab,
      branchId || operationalLocationId,
      stockBalancesRef.current,
      stockMovementsRef.current
    );
  };

  const getBranchSkuStockSummary = (fabricId: string, branchId?: string) =>
    getBranchStockSummary(stockBalancesRef.current, fabricId, branchId || operationalLocationId);

  const adjustStockWithLedger = async (params: {
    fabricId: string;
    variantId?: string;
    branchId?: string;
    warehouseLocationId?: string;
    deltaQty: number;
    unitCost?: number;
    movementType: StockMovementType;
    reason: string;
    allowNegativeOverride?: boolean;
    overrideToken?: string;
  }): Promise<{ success: boolean; error?: string }> => {
    const targetBranch = params.branchId || operationalLocationId;
    const allowNegative =
      Boolean(storeSettings.featureModules?.negativeStockAllowed) ||
      Boolean(params.allowNegativeOverride);

    const txRes = await executeManualStockAdjustment({
      isOnline,
      snapshot: getErpSnapshot(),
      fabricId: params.fabricId,
      variantId: params.variantId,
      branchId: targetBranch,
      warehouseLocationId: params.warehouseLocationId,
      deltaQty: params.deltaQty,
      unitCost: params.unitCost,
      movementType: params.movementType,
      reason: params.reason,
      allowNegativeStock: allowNegative,
      overrideToken: params.overrideToken,
    });

    if (!txRes.success) {
      return { success: false, error: txRes.error || 'Stock adjustment failed' };
    }

    const skipRemoteSync = txRes.mode !== 'local';
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync });
    }

    const fab = fabricsRef.current.find((f) => f.id === params.fabricId);
    if (fab) {
      let updatedFab = applyVariantStockDelta(fab, params.variantId, targetBranch, params.deltaQty);
      const fabBalances = stockBalancesRef.current.filter((b) => b.fabricId === fab.id);
      if (fabBalances.length > 0) {
        updatedFab = {
          ...updatedFab,
          stockByLocation: deriveLegacyStockByLocation(fab.id, fabBalances, updatedFab.stockByLocation),
        };
      }
      setFabrics((prev) => prev.map((f) => (f.id === fab.id ? updatedFab : f)));
      if (!skipRemoteSync) {
        ensureRemoteWrite('stockAdjust.saveFabric', saveFabricToFirestore(updatedFab));
      }
    }

    if (txRes.mode === 'offline_queued') {
      await refreshOfflineQueue();
    }
    return { success: true };
  };

  const addRfq = (rfqData: Omit<RfqRecord, 'id' | 'rfqNumber'>): RfqRecord => {
    const rfqNumber = `RFQ-${new Date().getFullYear().toString().slice(-2)}-${String(rfqs.length + 1).padStart(4, '0')}`;
    const newRfq: RfqRecord = {
      ...rfqData,
      id: `rfq_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      rfqNumber,
    };
    setRfqs((prev) => [newRfq, ...prev]);
    ensureRemoteWrite('addRfq.save', saveErpRecord('rfqs', newRfq));
    return newRfq;
  };

  const addSupplierQuotation = (quoteData: Omit<SupplierQuotation, 'id' | 'quotationNumber'>): SupplierQuotation => {
    const quotationNumber = `SQ-${new Date().getFullYear().toString().slice(-2)}-${String(supplierQuotations.length + 1).padStart(4, '0')}`;
    const newQuote: SupplierQuotation = {
      ...quoteData,
      id: `sq_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      quotationNumber,
    };
    setSupplierQuotations((prev) => [newQuote, ...prev]);
    ensureRemoteWrite('addSupplierQuotation.save', saveErpRecord('supplierQuotations', newQuote));
    if (newQuote.rfqId) {
      setRfqs((prev) => prev.map((r) => (r.id === newQuote.rfqId ? { ...r, status: 'quoted' } : r)));
    }
    return newQuote;
  };

  const convertQuotationToPo = (quotationId: string): InwardPurchaseOrder | null => {
    const quote = supplierQuotations.find((q) => q.id === quotationId);
    if (!quote) return null;
    const rfq = quote.rfqId ? rfqs.find((r) => r.id === quote.rfqId) : undefined;
    const poPayload = buildPoFromQuotation({
      quotation: quote,
      rfq,
      createdBy: currentUser.name,
    });
    const createdPo = addInwardPurchaseOrder(poPayload);
    const updatedQuote: SupplierQuotation = {
      ...quote,
      status: 'converted_to_po',
      linkedPoId: createdPo.id,
    };
    setSupplierQuotations((prev) =>
      prev.map((q) => (q.id === quotationId ? updatedQuote : q))
    );
    ensureRemoteWrite(
      'convertQuotationToPo.saveQuote',
      saveErpRecord('supplierQuotations', updatedQuote)
    );
    if (rfq) {
      const updatedRfq: RfqRecord = { ...rfq, status: 'converted_to_po' };
      setRfqs((prev) => prev.map((r) => (r.id === rfq.id ? updatedRfq : r)));
      ensureRemoteWrite('convertQuotationToPo.saveRfq', saveErpRecord('rfqs', updatedRfq));
    }
    return createdPo;
  };

  const postSupplierInvoice = async (params: {
    invoiceInput: Omit<SupplierInvoice, 'id' | 'invoiceNumber' | 'threeWayMatchStatus' | 'matchVarianceAmount' | 'createdAt' | 'createdBy' | 'journalEntryId'>;
    approveOverride?: boolean;
    overrideToken?: string;
  }): Promise<{ invoice?: SupplierInvoice; success: boolean; error?: string }> => {
    const po = params.invoiceInput.purchaseOrderId
      ? unifiedPurchaseOrders.find((p) => p.id === params.invoiceInput.purchaseOrderId)
      : undefined;
    const grn = params.invoiceInput.grnId
      ? goodsReceivedNotes.find((g) => g.id === params.invoiceInput.grnId)
      : undefined;

    const txRes = await executeSupplierInvoicePost({
      isOnline,
      snapshot: getErpSnapshot(),
      invoiceInput: params.invoiceInput,
      existingCount: supplierInvoicesRef.current.length,
      po,
      grn,
      existingInvoices: supplierInvoicesRef.current,
      approveOverride: params.approveOverride,
      overrideToken: params.overrideToken,
    });

    if (!txRes.success || !txRes.data?.invoice) {
      return { success: false, error: txRes.error || 'Supplier invoice posting failed.' };
    }

    const skipRemoteSync = txRes.mode !== 'local';
    const postedInv = txRes.data.invoice;

    setSupplierInvoices((prev) => {
      const next = [postedInv, ...prev];
      supplierInvoicesRef.current = next;
      return next;
    });
    if (!skipRemoteSync) {
      ensureRemoteWrite('postSupplierInvoice.save', saveErpRecord('supplierInvoices', postedInv));
    }
    if (txRes.delta) {
      commitErpDelta(txRes.delta, { skipRemoteSync });
    }

    if (postedInv.status === 'posted') {
      setSuppliers((prev) => {
        const next = prev.map((s) => {
          if (s.id !== postedInv.supplierId) return s;
          const updatedSup = {
            ...s,
            totalPurchases: Number(((s.totalPurchases || 0) + postedInv.grandTotal).toFixed(2)),
            outstandingPayable: Number(((s.outstandingPayable || 0) + postedInv.grandTotal).toFixed(2)),
          };
          if (!skipRemoteSync) ensureRemoteWrite('postSupplierInvoice.saveSupplier', saveSupplierToFirestore(updatedSup));
          return updatedSup;
        });
        suppliersRef.current = next;
        return next;
      });
    }

    if (txRes.mode === 'offline_queued') {
      await refreshOfflineQueue();
    }
    return { invoice: postedInv, success: true };
  };

  const addPricingRule = (ruleData: Omit<PricingRule, 'id'>): PricingRule => {
    const newRule: PricingRule = {
      ...ruleData,
      id: `prule_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    };
    setPricingRules((prev) => [newRule, ...prev]);
    ensureRemoteWrite('addPricingRule.save', saveErpRecord('pricingRules', newRule));
    return newRule;
  };

  const togglePricingRule = (id: string) => {
    setPricingRules((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const updated = { ...r, active: !r.active };
        ensureRemoteWrite('togglePricingRule.save', saveErpRecord('pricingRules', updated));
        return updated;
      })
    );
  };

  const createStorefrontOrder = (params: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    deliveryAddress?: string;
    branchId: string;
    paymentMethod: StorefrontOrder['paymentMethod'];
    items: Array<{ fabric: FabricItem; variantId?: string; quantity: number; unitPrice?: number }>;
  }): StorefrontOrder => {
    const order = buildStorefrontOrder(params);
    setStorefrontOrders((prev) => [order, ...prev]);
    if (isMySqlActive()) {
      ensureRemoteWrite(
        'createStorefrontOrder.save',
        fetch('/api/public/storefront-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify({
            customerName: params.customerName,
            customerPhone: params.customerPhone,
            customerEmail: params.customerEmail,
            deliveryAddress: params.deliveryAddress,
            branchId: params.branchId,
            paymentMethod: params.paymentMethod,
            items: params.items.map((it) => ({
              fabricId: it.fabric.id,
              quantity: it.quantity,
            })),
          }),
        })
          .then((r) => r.ok)
          .catch(() => false)
      );
    } else {
      ensureRemoteWrite('createStorefrontOrder.save', saveErpRecord('storefrontOrders', order));
    }
    addActivityLog({
      actionType: 'sale_completed',
      summary: `Web Storefront Order ${order.orderNumber} placed by ${order.customerName}`,
      details: `${order.items.length} item(s) • Total: ${getCurrencySymbol(storeSettings)} ${order.grandTotal.toFixed(2)} (${order.paymentMethod})`,
      referenceId: order.orderNumber,
    });
    return order;
  };

  const updateStorefrontOrderStatus = (id: string, status: StorefrontOrder['status']) => {
    setStorefrontOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const updated = { ...o, status };
        if (isMySqlActive()) {
          ensureRemoteWrite(
            'updateStorefrontOrderStatus.save',
            dispatchMySqlMutation('storefront_orders', 'UPDATE', { id, status }).then((r) => r.success)
          );
        } else {
          ensureRemoteWrite('updateStorefrontOrderStatus.save', saveErpRecord('storefrontOrders', updated));
        }
        return updated;
      })
    );
  };

  const getReplenishmentSuggestions = (branchId?: string): ReplenishmentSuggestion[] =>
    generateReplenishmentSuggestions({
      fabrics: fabricsRef.current,
      stockBalances: stockBalancesRef.current,
      suppliers: suppliersRef.current,
      branchId: branchId || operationalLocationId,
    });

  const evaluateCartLinePricing = (
    fabric: FabricItem,
    quantity: number,
    baseUnitPrice: number,
    branchId?: string
  ) =>
    evaluatePromotionalPricing({
      fabric,
      quantity,
      baseUnitPrice,
      branchId: branchId || operationalLocationId,
      rules: pricingRules,
    });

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
        exportFullSystemBackup,
        restoreFullSystemBackup,

        // Cloud Database Sync
        cloudDbSyncState,
        lastCloudDbSyncTime,
        syncSettingsWithCloud,
        testCloudDbConnection,
        lastAutoSyncTime,
        lastAutoSyncStatus,
        isAutoSyncing,
        triggerAutoSyncNow,

        // Authentication & RBAC
        isAuthenticated,
        login,
        loginWithServerVerification,
        adoptAuthenticatedSession,
        logout,
        staffUsers: effectiveStaffUsers,
        currentUserId,
        currentUser,
        switchUser,
        addStaffUser,
        addStaffUserAsync,
        updateStaffUser,
        updateStaffUserAsync,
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
        addSupplierAuthoritative,
        updateSupplier,
        updateSupplierAuthoritative,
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
        allReturnVouchers: returnVouchers,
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
        deleteFloatDiscrepancyAlert,
        resolveAllFloatDiscrepancyAlerts,
        clearAllFloatDiscrepancyAlerts,
        activityLogs,
        addActivityLog,
        deleteActivityLog,
        clearAllActivityLogs,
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
        runInventoryFraudScan,
        systemAlerts,
        resolveSystemAlert,
        reopenSystemAlert,
        deleteSystemAlert,
        bulkUpdateSystemAlertsStatus,
        purgeResolvedAndClearedAlerts,
        syncAlertsToDatabaseNow,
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

        serverCapabilities,
        capabilitiesChecked,
        capabilitiesError,
        refreshServerCapabilities,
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
        endorseChequeToSupplier,
        returnEndorsedChequeToHand,
        bulkUpdateChequeStatus,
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
        clearAllCashTransactions,
        updateCashTransaction,
        handExchanges: visibleHandExchanges,
        addHandExchange,
        settleHandExchange,
        deleteHandExchange,
        wholesaleOrders,
        addWholesaleOrder,
        updateWholesaleOrder,
        updateWholesaleStatus,
        deleteWholesaleOrder,
        purchaseOrders,
        addPurchaseOrder,
        updatePurchaseOrder,
        receivePurchaseOrder,
        deletePurchaseOrder,
        vendorReturns,
        createVendorReturn,
        updateVendorReturnStatus,
        deleteVendorReturn,
        stockTransfers: visibleStockTransfers,
        createStockTransfer,
        receiveStockTransfer,
        bulkStockTransfers,
        whatsAppNotifications,
        whatsAppCampaigns,
        whatsAppCrmRules,
        whatsAppOutbox,
        isFlushingWhatsAppOutbox,
        sendWhatsAppNotification,
        sendWhatsAppMessageWithApi,
        launchWhatsAppCampaign,
        saveWhatsAppCrmRule,
        deleteWhatsAppCrmRule,
        runWhatsAppCrmAutomation,
        flushWhatsAppOutbox,
        saveWhatsAppApiConfig,
        sendWhatsAppTestMessage,
        deleteWhatsAppNotification,
        clearWhatsAppNotifications,
        cart,
        addToCart,
        repriceCartForMode,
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

        // ERP Core Ledger, Stock Ledger, Purchasing, Auth & P2 Extensions
        chartOfAccounts,
        fiscalPeriods,
        journalEntries,
        journalLines,
        warehouseLocations,
        stockBalances,
        stockMovements,
        inventoryCostSnapshots,
        rfqs,
        supplierQuotations,
        supplierInvoices,
        paymentAllocations,
        auditEvents,
        syncIdempotencyKeys,
        pricingRules,
        storefrontOrders,
        unifiedPurchaseOrders,
        verifyManagerOverride,
        postBalancedJournal,
        closeFiscalPeriod,
        reconcileArApWithGl,
        verifyErpMigration,
        runFullIntegrityCheck,
        getTrialBalanceReport,
        getGlIncomeStatement,
        getGlBalanceSheet,
        explainSkuStock,
        getBranchSkuStockSummary,
        adjustStockWithLedger,
        addRfq,
        addSupplierQuotation,
        convertQuotationToPo,
        postSupplierInvoice,
        addPricingRule,
        togglePricingRule,
        createStorefrontOrder,
        updateStorefrontOrderStatus,
        getReplenishmentSuggestions,
        evaluateCartLinePricing,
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
