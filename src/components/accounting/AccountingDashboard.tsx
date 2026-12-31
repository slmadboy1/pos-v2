import React, { useState, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { ChequeRecord, HandExchange, Customer, CashTransaction, SaleTransaction, CashTransactionPartyType, CustomerCreditAccount } from '../../types';
import { LOYALTY_TIERS } from '../../data/initialData';
import { executePrintReceipt, printHtmlDocument } from '../../utils/printReceipt';
import { buildCsvRow, downloadCsvFile } from '../../utils/csvHelpers';
import { escapeHtml } from '../../utils/securityUtils';
import { buildAdaptiveDocumentCss, resolveDocumentPaperProfile } from '../../utils/documentPaperUtils';
import { getActiveDatabaseProvider } from '../../lib/databaseRouter';
import { generateStandardInvoiceNumber } from '../../utils/invoiceNumberUtils';
import { getOrgNameFontCssStyle } from '../../utils/customFontManager';
import { computePnlMetrics, isSaleVoided } from '../../utils/profitCalculation';
import {
  computePartyPendingChequeTotals,
  isChequeAvailableForThirdPartyEndorsement,
} from '../../utils/chequeAccountingUtils';
import { aggregateAuthoritativeTaxSchedule } from '../../erp/taxEngine';
import { ErpIntegrityReport } from '../../erp/integrityChecker';
import { groupSupplierLedgerTransactions, safeParseArray } from '../../utils/vendorLedgerUtils';
import {
  Banknote,
  Users,
  Receipt,
  ArrowDownRight,
  ArrowUpRight,
  ArrowRightLeft,
  DollarSign,
  Plus,
  CheckCircle2,
  AlertCircle,
  Clock,
  Search,
  FileText,
  Building2,
  Calendar,
  X,
  CreditCard,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Landmark,
  Printer,
  Eye,
  RefreshCw,
  Share2,
  Trash2,
  Edit,
  Filter,
  Tag,
  SlidersHorizontal,
  Package,
  ShoppingBag,
  Check,
  RotateCcw,
  Bell,
  ArrowRight,
  ArrowUpDown,
  SortDesc,
  SortAsc,
  AlertTriangle,
  Cloud,
  ChevronDown,
  ChevronRight,
  Download,
} from 'lucide-react';


export interface CashRegisterCategoryDef {
  id: string;
  label: string;
  defaultType: "cash_in" | "cash_out";
  defaultFromType: CashTransactionPartyType;
  defaultToType: CashTransactionPartyType;
  options: string[];
}

export const CASH_REGISTER_CATEGORIES: CashRegisterCategoryDef[] = [
  {
    id: "petty_cash",
    label: "Petty Cash & Daily Refreshments",
    defaultType: "cash_out",
    defaultFromType: "cash_drawer",
    defaultToType: "petty_cash",
    options: [
      "Tea, Coffee & Staff Refreshments",
      "Drinking Water Bottles & Mineral Cans",
      "Boutique Guest Hospitality & Welcome Snacks",
      "Office Stationery & Thermal Paper Rolls",
      "Daily Cleaning & Sanitization Supplies",
      "Postage, Stamp & Local Courier Dispatch",
      "Cashier Local Conveyance & Errand Fare",
      "Emergency Minor Hardware & Electrical Repair",
      "Packaging Bags & Polythene Materials",
      "Tailoring Chalk, Pins & Measuring Tape",
      "Custom / Other Petty Cash Expense",
    ],
  },
  {
    id: "expense",
    label: "Store Operating Expenses & Overheads",
    defaultType: "cash_out",
    defaultFromType: "cash_drawer",
    defaultToType: "expense",
    options: [
      "Store Electricity & Commercial Power Bill",
      "High-Speed Commercial Broadband / WiFi",
      "Showroom Monthly Space Rent / Lease",
      "Air Conditioning & Lighting Servicing",
      "Security Guard Patrol & Facility Maintenance",
      "Municipal Trade License & Waste Disposal Tax",
      "Local Print Advertising, Flyers & Vinyl Signage",
      "Fire Extinguisher & Safety Equipment Inspection",
      "Staff Overtime Working Meal Allowance",
      "POS Computer & Barcode Scanner Maintenance",
      "Custom / Other Operational Expense",
    ],
  },
  {
    id: "supplier_payment",
    label: "Direct Supplier / Vendor Cash Settlement",
    defaultType: "cash_out",
    defaultFromType: "cash_drawer",
    defaultToType: "supplier",
    options: [
      "Supplier Outstanding Ledger Invoice Settlement",
      "Textile Weaving Mill Advance Payment",
      "Jobwork Dyeing & Printing Labour Bill",
      "Master Weaver Handloom Advance",
      "Raw Silk & Cotton Yarn Consignment Clearance",
      "Urgent Transport / Freight Clearance Surcharge",
      "Custom / Other Supplier Disbursement",
    ],
  },
  {
    id: "customer_collection",
    label: "Customer Credit Collection / Advance Receipt",
    defaultType: "cash_in",
    defaultFromType: "customer",
    defaultToType: "cash_drawer",
    options: [
      "Customer Credit Ledger Outstanding Settlement",
      "Wholesale Bulk Fabric Order Advance Deposit",
      "Bespoke Bridal Gown / Tuxedo Tailoring Advance",
      "Fabric Swatch Sample Consultation Fee",
      "Custom Tailoring Trial Advance",
      "Customer Overdue Payment Recovery",
      "Custom / Other Customer Receipt",
    ],
  },
  {
    id: "bank_deposit",
    label: "Bank Cash Deposit (Drawer ➔ Bank)",
    defaultType: "cash_out",
    defaultFromType: "cash_drawer",
    defaultToType: "bank",
    options: [
      "End-of-Day Evening Register Cash Banking",
      "Excess Drawer Float Banking Deposit",
      "Supplier RTGS / Cheque Clearance Deposit",
      "Inter-Branch Banking Remittance",
      "Weekly Surplus Sales Proceeds Banking",
      "Custom / Other Bank Deposit",
    ],
  },
  {
    id: "bank_withdrawal",
    label: "Bank Cash Withdrawal (Bank ➔ Drawer)",
    defaultType: "cash_in",
    defaultFromType: "bank",
    defaultToType: "cash_drawer",
    options: [
      "Morning POS Register Float Replenishment",
      "Weekend Change & Small Denomination Float",
      "Emergency Cash Reserve Withdrawal",
      "Custom / Other Cash Withdrawal",
    ],
  },
  {
    id: "owner_capital",
    label: "Owner Capital Infusion / Personal Drawings",
    defaultType: "cash_in",
    defaultFromType: "owner_capital",
    defaultToType: "cash_drawer",
    options: [
      "Proprietor Fresh Capital Infusion (Cash In)",
      "Proprietor Personal Cash Drawings (Cash Out)",
      "Partner Monthly Profit Share Disbursement",
      "Director Emergency Working Capital Float",
      "Custom / Other Capital Transaction",
    ],
  },
  {
    id: "sale",
    label: "Direct Cash Sale (Over-the-Counter)",
    defaultType: "cash_in",
    defaultFromType: "customer",
    defaultToType: "cash_drawer",
    options: [
      "Direct Over-the-Counter Cash Sale",
      "Fabric Remnant / Off-Cut Clearance Sale",
      "Bespoke Tailoring & Alteration Service Charge",
      "Wholesale Swatch Sample Catalogue Sale",
      "Unbilled Minor Fabric Cut Sale",
      "Custom / Other Direct Sale",
    ],
  },
];

export const AccountingDashboard: React.FC = () => {
  const {
    currentLocation,
    operationalLocation,
    isGlobalLocation,
    locations,
    storeSettings,
    customers,
    updateCustomer,
    cheques,
    addCheque,
    updateChequeStatus,
    endorseChequeToSupplier,
    updateCheque,
    deleteCheque,
    updateChequeReminder,
    cashTransactions,
    addCashTransaction,
    deleteCashTransaction,
    clearAllCashTransactions,
    updateCashTransaction,
    handExchanges,
    addHandExchange,
    settleHandExchange,
    deleteHandExchange,
    sales,
    deleteSale,
    updateSale,
    addManualSale,
    returns,
    supplierTransactions,
    deleteSupplierTransaction,
    clearAllSupplierTransactions,
    pettyCashCategories,
    fabrics,
    getRegisterBalance,
    shifts,
    suppliers,
    supplierInvoices = [],
    inwardPurchaseOrders = [],
    vendorReturns = [],
    bankAccounts,
    updateBankAccountBalance,
    sendWhatsAppNotification,
    recordSupplierPayment,
    recordCustomerCreditPayment,
    customerCreditAccounts,
    customerCreditTxs,
    navigationTarget,
    clearNavigationTarget,
    checkPermission,
    checkModuleFeature,
    currentUser,
    chartOfAccounts,
    fiscalPeriods,
    journalEntries,
    journalLines,
    getTrialBalanceReport,
    getGlIncomeStatement,
    getGlBalanceSheet,
    reconcileArApWithGl,
    closeFiscalPeriod,
    runFullIntegrityCheck,
  } = useApp();

  const [showClearCashConfirmModal, setShowClearCashConfirmModal] = useState(false);

  const currency = storeSettings.currencySymbol || "Rs";

  const canAccessCheques = checkPermission('canManageCheques') && checkModuleFeature('accounting', 'cheque_management');
  const canAccessHandExchange = checkPermission('canManageHandExchange') && checkModuleFeature('accounting', 'hand_exchange');
  const canAccessPettyCash = checkPermission('canAccessPettyCash') && checkModuleFeature('accounting', 'petty_cash');

  const [activeTab, setActiveTab] = useState<
    'customers' | 'sales' | 'purchases' | 'cheques' | 'cashflow' | 'expenses' | 'handexchange' | 'reports' | 'gl'
  >('customers');
  const [glActionNotice, setGlActionNotice] = useState<string | null>(null);
  const [integrityReport, setIntegrityReport] = useState<ErpIntegrityReport | null>(null);
  const [isRunningIntegrityCheck, setIsRunningIntegrityCheck] = useState(false);
  const [integrityCheckError, setIntegrityCheckError] = useState<string | null>(null);

  // Auto fallback if activeTab is restricted
  React.useEffect(() => {
    if (activeTab === 'cheques' && !canAccessCheques) {
      setActiveTab('customers');
    } else if (activeTab === 'handexchange' && !canAccessHandExchange) {
      setActiveTab('customers');
    }
  }, [activeTab, canAccessCheques, canAccessHandExchange]);

  // Search & Filter
  const [customerSearch, setCustomerSearch] = useState('');
  const [chequeFilterType, setChequeFilterType] = useState<'all' | 'received' | 'issued' | 'third_party' | 'pending' | 'cleared' | 'bounced'>('all');
  const [chequeSearch, setChequeSearch] = useState('');
  const [handExchangeFilter, setHandExchangeFilter] = useState<'all' | 'given' | 'taken'>('all');

  // Handle incoming deep link navigation target
  React.useEffect(() => {
    if (navigationTarget?.tab === 'accounting') {
      if (navigationTarget.subTab === 'sales') {
        setActiveTab('sales');
        if (navigationTarget.billNumber || navigationTarget.filter) {
          setSalesSearch(navigationTarget.billNumber || navigationTarget.filter || '');
        }
      } else if (navigationTarget.subTab === 'purchases') {
        setActiveTab('purchases');
        if (navigationTarget.billNumber || navigationTarget.filter) {
          setPurchaseSearch(navigationTarget.billNumber || navigationTarget.filter || '');
        }
      } else if (navigationTarget.subTab === 'customers') {
        setActiveTab('customers');
        if (navigationTarget.filter) {
          setCustomerSearch(navigationTarget.filter);
        }
      } else if (navigationTarget.subTab === 'cheques') {
        setActiveTab('cheques');
        const filterVal = navigationTarget.filter || '';
        if (filterVal === 'received' || filterVal === 'issued') {
          setChequeFilterType(filterVal);
          setChequeSearch('');
        } else {
          setChequeFilterType('all');
          setChequeSearch(filterVal);
        }
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, clearNavigationTarget]);

  // Expense Management Filters & Sorting
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('all');
  const [expenseLocationFilter, setExpenseLocationFilter] = useState(() => (isGlobalLocation ? 'all' : operationalLocation.id));
  const [expenseSortOrder, setExpenseSortOrder] = useState<'top' | 'low' | 'newest' | 'oldest'>('top');
  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseStartDate, setExpenseStartDate] = useState('');
  const [expenseEndDate, setExpenseEndDate] = useState('');
  const [expenseMinAmount, setExpenseMinAmount] = useState('');
  const [expenseMaxAmount, setExpenseMaxAmount] = useState('');
  const [showAddExpenseModal, setShowAddExpenseModal] = useState(false);

  // Cheque Reminder Modal State
  const [reminderModalCheque, setReminderModalCheque] = useState<ChequeRecord | null>(null);
  const [reminderDateInput, setReminderDateInput] = useState('');
  const [reminderDaysBeforeInput, setReminderDaysBeforeInput] = useState(2);
  const [reminderNotesInput, setReminderNotesInput] = useState('');

  // -------------------------------------------------------------
  // Comprehensive Sales Filters & Search
  // -------------------------------------------------------------
  const [salesSearch, setSalesSearch] = useState('');
  const [salesReceiptFilter, setSalesReceiptFilter] = useState('');
  const [salesProductFilter, setSalesProductFilter] = useState('');
  const [salesBarcodeFilter, setSalesBarcodeFilter] = useState('');
  const [salesCustomerFilter, setSalesCustomerFilter] = useState('all');
  const [salesVendorFilter, setSalesVendorFilter] = useState('all');
  const [salesLocationFilter, setSalesLocationFilter] = useState(() => (isGlobalLocation ? 'all' : operationalLocation.id));
  const [salesStatusFilter, setSalesStatusFilter] = useState('all');

  React.useEffect(() => {
    const nextLoc = isGlobalLocation ? 'all' : operationalLocation.id;
    setExpenseLocationFilter(nextLoc);
    setSalesLocationFilter(nextLoc);
  }, [isGlobalLocation, operationalLocation.id]);
  const [salesReturnsFilter, setSalesReturnsFilter] = useState<'all' | 'sales_only' | 'returns_only'>('all');
  const [salesStartDate, setSalesStartDate] = useState('');
  const [salesEndDate, setSalesEndDate] = useState('');
  const [salesTimePeriod, setSalesTimePeriod] = useState<'all' | 'morning' | 'afternoon' | 'evening'>('all');
  const [salesMinPrice, setSalesMinPrice] = useState('');
  const [salesMaxPrice, setSalesMaxPrice] = useState('');
  const [showAdvancedSalesFilters, setShowAdvancedSalesFilters] = useState(false);

  // Sales Editing & Modals
  const [selectedSaleForSlip, setSelectedSaleForSlip] = useState<SaleTransaction | null>(null);
  const [showAddSaleModal, setShowAddSaleModal] = useState(false);
  const [editingSale, setEditingSale] = useState<SaleTransaction | null>(null);
  const [saleToDelete, setSaleToDelete] = useState<SaleTransaction | null>(null);
  const [voidReason, setVoidReason] = useState<string>('');
  const [isVoidingSale, setIsVoidingSale] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  // New Manual Sale Form State (Standardized branchcodeyymmddxxx format for invoiceNumber)
  const generateNextReceiptNumber = (targetDate?: Date) => {
    return generateStandardInvoiceNumber(currentLocation, sales, storeSettings, targetDate || new Date());
  };

  const [newManualSale, setNewManualSale] = useState({
    invoiceNumber: '',
    customerName: 'Walk-in Retail Customer',
    customerPhone: '',
    date: new Date().toISOString().replace('T', ' ').slice(0, 19),
    locationId: currentLocation.id,
    grandTotal: 150,
    paymentStatus: 'paid' as 'paid' | 'credit' | 'partial',
    paymentMethod: 'cash' as 'cash' | 'card' | 'upi' | 'cheque',
    customNotes: '',
  });

  const [editSaleForm, setEditSaleForm] = useState({
    invoiceNumber: '',
    customerName: '',
    customerPhone: '',
    date: '',
    grandTotal: 0,
    paymentStatus: 'paid' as 'paid' | 'credit' | 'partial',
    customNotes: '',
    notes: '',
  });

  // -------------------------------------------------------------
  // Comprehensive Expense / Cash Filters & Modals
  // -------------------------------------------------------------
  const [expenseFlowType, setExpenseFlowType] = useState<'all' | 'cash_out' | 'cash_in'>('all');
  const [expenseTimePeriod, setExpenseTimePeriod] = useState<'all' | 'morning' | 'afternoon' | 'evening'>('all');
  const [showAdvancedExpenseFilters, setShowAdvancedExpenseFilters] = useState(false);

  const [editingCashTx, setEditingCashTx] = useState<CashTransaction | null>(null);
  const [cashTxToDelete, setCashTxToDelete] = useState<CashTransaction | null>(null);
  const [chequeToDelete, setChequeToDelete] = useState<ChequeRecord | null>(null);
  const [handExchangeToDelete, setHandExchangeToDelete] = useState<HandExchange | null>(null);
  const [editCashTxForm, setEditCashTxForm] = useState({
    type: 'cash_out' as 'cash_in' | 'cash_out',
    category: 'petty_cash' as any,
    amount: 0,
    description: '',
    handledBy: '',
    date: '',
  });

  // -------------------------------------------------------------
  // Comprehensive Purchases Filters
  // -------------------------------------------------------------
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [purchaseSupplierFilter, setPurchaseSupplierFilter] = useState('all');
  const [purchaseTypeFilter, setPurchaseTypeFilter] = useState<'all' | 'purchase_bill' | 'payment_made' | 'debit_note' | 'cheque_bounce_reversal'>('all');
  const [purchaseStartDate, setPurchaseStartDate] = useState('');
  const [purchaseEndDate, setPurchaseEndDate] = useState('');
  const [purchaseMinAmount, setPurchaseMinAmount] = useState('');
  const [purchaseMaxAmount, setPurchaseMaxAmount] = useState('');

  // Purchase Deletion & Modals
  const [supplierTxToDelete, setSupplierTxToDelete] = useState<any | null>(null);
  const [expandedPurchaseTxIds, setExpandedPurchaseTxIds] = useState<Record<string, boolean>>({});
  const [showClearAllPurchasesConfirm, setShowClearAllPurchasesConfirm] = useState(false);
  const [isDeletingSupplierTx, setIsDeletingSupplierTx] = useState(false);
  const [isClearingAllPurchases, setIsClearingAllPurchases] = useState(false);
  const [purchasesDeletionError, setPurchasesDeletionError] = useState<string | null>(null);

  const enrichedPurchaseByTxId = useMemo(() => {
    const grouped = groupSupplierLedgerTransactions(supplierTransactions, vendorReturns, storeSettings.currencySymbol || 'Rs', {
      suppliers,
      supplierInvoices,
      inwardPurchaseOrders,
      fabrics,
    });
    const map = new Map<string, ReturnType<typeof groupSupplierLedgerTransactions>[number]>();
    grouped.forEach((g) => {
      map.set(g.id, g);
      g.sourceTransactionIds.forEach((id) => map.set(id, g));
    });
    return map;
  }, [supplierTransactions, vendorReturns, storeSettings.currencySymbol, suppliers, supplierInvoices, inwardPurchaseOrders, fabrics]);

  // Modals
  const [showAddChequeModal, setShowAddChequeModal] = useState(false);
  const [showAddCashTxModal, setShowAddCashTxModal] = useState(false);
  const [showAddHandExchangeModal, setShowAddHandExchangeModal] = useState(false);
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [showReceivePaymentModal, setShowReceivePaymentModal] = useState(false);
  const [showEquityBreakdownModal, setShowEquityBreakdownModal] = useState(false);
  const [cashTxError, setCashTxError] = useState<string | null>(null);
  const [isSubmittingCashTx, setIsSubmittingCashTx] = useState(false);
  const cashTxSubmitLockRef = useRef(false);
  const [isClearingCheque, setIsClearingCheque] = useState(false);
  const clearChequeLockRef = useRef(false);
  const [isBouncingCheque, setIsBouncingCheque] = useState(false);
  const bounceChequeLockRef = useRef(false);
  const [isReceivingCustomerPayment, setIsReceivingCustomerPayment] = useState(false);
  const receiveCustPayLockRef = useRef(false);
  const saveChequeLockRef = useRef(false);
  const endorseChequeLockRef = useRef(false);
  const handExchangeLockRef = useRef(false);
  const settleHandExLockRef = useRef(false);
  const manualSaleLockRef = useRef(false);
  const [handExchangeError, setHandExchangeError] = useState<string | null>(null);
  const [settleError, setSettleError] = useState<string | null>(null);

  // -------------------------------------------------------------
  // Filtered Sales Logic
  // -------------------------------------------------------------
  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      const q = salesSearch.toLowerCase().trim();
      const matchesGeneral =
        !q ||
        (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(q)) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.customerPhone && s.customerPhone.includes(q)) ||
        (s.date && s.date.includes(q)) ||
        (s.notes && s.notes.toLowerCase().includes(q)) ||
        (s.customNotes && s.customNotes.toLowerCase().includes(q)) ||
        s.items.some(
          (it) =>
            (it.fabric && it.fabric.name && it.fabric.name.toLowerCase().includes(q)) ||
            (it.fabric && it.fabric.barcode && it.fabric.barcode.toLowerCase().includes(q)) ||
            (it.fabric && it.fabric.code && it.fabric.code.toLowerCase().includes(q))
        );

      if (!matchesGeneral) return false;

      // Filter by Receipt No
      if (salesReceiptFilter.trim()) {
        const rq = salesReceiptFilter.toLowerCase().trim();
        if (!s.invoiceNumber || !s.invoiceNumber.toLowerCase().includes(rq)) return false;
      }

      // Filter by Product (Name or Code)
      if (salesProductFilter.trim()) {
        const pq = salesProductFilter.toLowerCase().trim();
        const hasProduct = s.items.some(
          (it) =>
            (it.fabric && it.fabric.name && it.fabric.name.toLowerCase().includes(pq)) ||
            (it.fabric && it.fabric.code && it.fabric.code.toLowerCase().includes(pq))
        );
        if (!hasProduct) return false;
      }

      // Filter by Barcode
      if (salesBarcodeFilter.trim()) {
        const bq = salesBarcodeFilter.toLowerCase().trim();
        const hasBarcode = s.items.some(
          (it) => it.fabric && it.fabric.barcode && it.fabric.barcode.toLowerCase().includes(bq)
        );
        if (!hasBarcode) return false;
      }

      // Filter by Customer
      if (salesCustomerFilter !== 'all') {
        if (s.customerName !== salesCustomerFilter && s.customerId !== salesCustomerFilter) {
          return false;
        }
      }

      // Filter by Vendor (Weaver / Sourcing Mill)
      if (salesVendorFilter !== 'all') {
        const matchesVendor = s.items.some(
          (it) => it.fabric && (it.fabric.supplierId === salesVendorFilter || it.fabric.supplierName === salesVendorFilter)
        );
        if (!matchesVendor) return false;
      }

      // Filter by Branch Location
      if (salesLocationFilter !== 'all' && s.locationId !== salesLocationFilter) {
        return false;
      }

      // Filter by Payment Status
      if (salesStatusFilter !== 'all' && s.paymentStatus !== salesStatusFilter) {
        return false;
      }

      // Filter by Returns / Exchanges
      if (salesReturnsFilter === 'returns_only') {
        const hasReturn =
          (s.returnStatus && s.returnStatus !== 'none') ||
          returns.some((r) => r.originalInvoiceNumber === s.invoiceNumber);
        if (!hasReturn) return false;
      } else if (salesReturnsFilter === 'sales_only') {
        const hasReturn =
          (s.returnStatus && s.returnStatus !== 'none') ||
          returns.some((r) => r.originalInvoiceNumber === s.invoiceNumber);
        if (hasReturn) return false;
      }

      // Price Range Filter
      if (salesMinPrice !== '' && s.grandTotal < parseFloat(salesMinPrice)) {
        return false;
      }
      if (salesMaxPrice !== '' && s.grandTotal > parseFloat(salesMaxPrice)) {
        return false;
      }

      // Date Range Filter
      const saleDateOnly = (s.date || '').slice(0, 10);
      if (salesStartDate && saleDateOnly < salesStartDate) {
        return false;
      }
      if (salesEndDate && saleDateOnly > salesEndDate) {
        return false;
      }

      // Time Period Filter
      if (salesTimePeriod !== 'all') {
        let hour = 12;
        if (s.date && s.date.includes(':')) {
          const match = s.date.match(/(\d{1,2}):(\d{2})/);
          if (match) hour = parseInt(match[1], 10);
        }
        if (salesTimePeriod === 'morning' && (hour < 6 || hour >= 12)) return false;
        if (salesTimePeriod === 'afternoon' && (hour < 12 || hour >= 17)) return false;
        if (salesTimePeriod === 'evening' && (hour < 17 || hour > 23)) return false;
      }

      return true;
    });
  }, [
    sales,
    salesSearch,
    salesReceiptFilter,
    salesProductFilter,
    salesBarcodeFilter,
    salesCustomerFilter,
    salesVendorFilter,
    salesLocationFilter,
    salesStatusFilter,
    salesReturnsFilter,
    salesMinPrice,
    salesMaxPrice,
    salesStartDate,
    salesEndDate,
    salesTimePeriod,
    returns,
  ]);

  // -------------------------------------------------------------
  // Filtered Cash / Expense Logic
  // -------------------------------------------------------------
  const filteredCashTransactions = useMemo(() => {
    return cashTransactions.filter((tx) => {
      const q = expenseSearch.toLowerCase().trim();
      if (q) {
        const matchesQ =
          (tx.description && tx.description.toLowerCase().includes(q)) ||
          (tx.handledBy && tx.handledBy.toLowerCase().includes(q)) ||
          (tx.referenceId && tx.referenceId.toLowerCase().includes(q)) ||
          (tx.category && tx.category.toLowerCase().includes(q));
        if (!matchesQ) return false;
      }

      if (expenseFlowType !== 'all' && tx.type !== expenseFlowType) {
        return false;
      }

      if (expenseCategoryFilter !== 'all' && tx.category !== expenseCategoryFilter) {
        return false;
      }

      if (expenseMinAmount !== '' && tx.amount < parseFloat(expenseMinAmount)) {
        return false;
      }

      if (expenseMaxAmount !== '' && tx.amount > parseFloat(expenseMaxAmount)) {
        return false;
      }

      const txDate = (tx.date || '').slice(0, 10);
      if (expenseStartDate && txDate < expenseStartDate) return false;
      if (expenseEndDate && txDate > expenseEndDate) return false;

      if (expenseTimePeriod !== 'all') {
        let hour = 12;
        if (tx.date && tx.date.includes(':')) {
          const match = tx.date.match(/(\d{1,2}):(\d{2})/);
          if (match) hour = parseInt(match[1], 10);
        }
        if (expenseTimePeriod === 'morning' && (hour < 6 || hour >= 12)) return false;
        if (expenseTimePeriod === 'afternoon' && (hour < 12 || hour >= 17)) return false;
        if (expenseTimePeriod === 'evening' && (hour < 17 || hour > 23)) return false;
      }

      return true;
    });
  }, [
    cashTransactions,
    expenseSearch,
    expenseCategoryFilter,
    expenseFlowType,
    expenseStartDate,
    expenseEndDate,
    expenseTimePeriod,
    expenseMinAmount,
    expenseMaxAmount,
  ]);

  // -------------------------------------------------------------
  // Filtered Purchases Logic
  // -------------------------------------------------------------
  const filteredPurchases = useMemo(() => {
    return supplierTransactions.filter((tx) => {
      const q = purchaseSearch.toLowerCase().trim();
      if (q) {
        const matchesQ =
          (tx.supplierName && tx.supplierName.toLowerCase().includes(q)) ||
          (tx.referenceNumber && tx.referenceNumber.toLowerCase().includes(q)) ||
          (tx.notes && tx.notes.toLowerCase().includes(q)) ||
          (tx.itemsSummary && tx.itemsSummary.toLowerCase().includes(q));
        if (!matchesQ) return false;
      }

      if (
        purchaseSupplierFilter !== 'all' &&
        tx.supplierId !== purchaseSupplierFilter &&
        tx.supplierName !== purchaseSupplierFilter
      ) {
        return false;
      }

      if (purchaseTypeFilter !== 'all' && tx.type !== purchaseTypeFilter) {
        return false;
      }

      if (purchaseMinAmount !== '' && tx.amount < parseFloat(purchaseMinAmount)) {
        return false;
      }

      if (purchaseMaxAmount !== '' && tx.amount > parseFloat(purchaseMaxAmount)) {
        return false;
      }

      const txDate = (tx.date || '').slice(0, 10);
      if (purchaseStartDate && txDate < purchaseStartDate) return false;
      if (purchaseEndDate && txDate > purchaseEndDate) return false;

      return true;
    });
  }, [
    supplierTransactions,
    purchaseSearch,
    purchaseSupplierFilter,
    purchaseTypeFilter,
    purchaseStartDate,
    purchaseEndDate,
    purchaseMinAmount,
    purchaseMaxAmount,
  ]);

  const [accountingPrintToast, setAccountingPrintToast] = useState<string | null>(null);

  const handleReprintReceipt = (sale: SaleTransaction) => {
    const saleLoc = locations.find((l) => l.id === sale.locationId) || currentLocation;
    let pm = 'Cash';
    if (sale.payments?.card > 0) pm = 'Card';
    else if (sale.payments?.upiOnline > 0) pm = 'UPI';
    else if (sale.payments?.cheque > 0) pm = 'Cheque';
    else if (sale.payments?.creditHandExchange > 0) pm = 'Credit';

    executePrintReceipt(
      {
        invoiceNumber: sale.invoiceNumber,
        date: sale.date,
        customerName: sale.customerName,
        customerPhone: sale.customerPhone,
        items: sale.items,
        subtotal: sale.subtotal,
        discountTotal: sale.discountTotal,
        itemDiscountsTotal: sale.discountTotal,
        additionalDiscount: sale.additionalDiscount,
        taxTotal: sale.taxTotal,
        grandTotal: sale.grandTotal,
        paymentMethod: pm,
        notes: sale.customNotes || sale.notes,
      },
      storeSettings,
      saleLoc
    );
    setAccountingPrintToast(`Receipt #${sale.invoiceNumber} sent to printer!`);
    setTimeout(() => setAccountingPrintToast(null), 2500);
  };

  // Active target for modal
  const [selectedHandExchange, setSelectedHandExchange] = useState<HandExchange | null>(null);
  const [selectedCustomerForPayment, setSelectedCustomerForPayment] = useState<Customer | null>(null);

  // Form states
  const [settleAmount, setSettleAmount] = useState<number>(0);
  const [settleNotes, setSettleNotes] = useState<string>('');

  const [receivedPaymentAmount, setReceivedPaymentAmount] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<'cash' | 'card' | 'cheque' | 'upi'>('cash');
  const [receivePaymentDestination, setReceivePaymentDestination] = useState<'cash_drawer' | 'bank_account'>('cash_drawer');
  const [receivePaymentBankId, setReceivePaymentBankId] = useState<string>('');
  const [recChequeNumber, setRecChequeNumber] = useState<string>('');
  const [recChequeBank, setRecChequeBank] = useState<string>('');
  const [recChequeDueDate, setRecChequeDueDate] = useState<string>(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [recChequeDeductNow, setRecChequeDeductNow] = useState<boolean>(false);

  // Cheque Action Modals (Endorse 3rd-Party, Clear/Pass, Bounce Recalculation)
  const [endorseModalCheque, setEndorseModalCheque] = useState<ChequeRecord | null>(null);
  const [endorseSupplierId, setEndorseSupplierId] = useState<string>('');
  const [endorseDate, setEndorseDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [endorseNotes, setEndorseNotes] = useState<string>('');
  const [endorseDeductNow, setEndorseDeductNow] = useState<boolean>(false);
  const [endorseError, setEndorseError] = useState<string | null>(null);

  const [clearModalCheque, setClearModalCheque] = useState<ChequeRecord | null>(null);
  const [clearBankAccountId, setClearBankAccountId] = useState<string>('');
  const [clearNotes, setClearNotes] = useState<string>('');

  const [bounceModalCheque, setBounceModalCheque] = useState<ChequeRecord | null>(null);
  const [bounceReason, setBounceReason] = useState<string>('Insufficient Funds / Refer to Drawer');

  const [chequeModalError, setChequeModalError] = useState<string | null>(null);

  const availableThirdPartyCheques = useMemo(
    () => cheques.filter((c) => isChequeAvailableForThirdPartyEndorsement(c)),
    [cheques]
  );

  const partyPendingChequeSummary = useMemo(
    () => computePartyPendingChequeTotals(cheques),
    [cheques]
  );

  // New Cheque State
  const [newCheque, setNewCheque] = useState<{
    chequeNumber: string;
    bankName: string;
    type: 'received' | 'issued';
    partyType: 'customer' | 'supplier' | 'other';
    partyId: string;
    partyName: string;
    bankAccountId: string;
    amount: number;
    issueDate: string;
    dueDate: string;
    notes: string;
    deductImmediately: boolean;
    useThirdPartyCheque: boolean;
    selectedThirdPartyChequeId: string;
    enableReminder: boolean;
    reminderDate: string;
    reminderDaysBefore: number;
    reminderNotes: string;
  }>({
    chequeNumber: '',
    bankName: '',
    type: 'received',
    partyType: 'customer',
    partyId: '',
    partyName: '',
    bankAccountId: '',
    amount: 0,
    issueDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    notes: '',
    deductImmediately: false,
    useThirdPartyCheque: false,
    selectedThirdPartyChequeId: '',
    enableReminder: true,
    reminderDate: new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    reminderDaysBefore: 2,
    reminderNotes: '',
  });

  // New Cash Tx State
  const [newCashTx, setNewCashTx] = useState<{
    type: 'cash_in' | 'cash_out';
    category: CashTransaction['category'] | 'customer_collection' | 'bank_withdrawal' | 'owner_capital';
    categoryOption: string;
    amount: number;
    description: string;
    handledBy: string;
    fromType: CashTransactionPartyType;
    fromDetails: string;
    toType: CashTransactionPartyType;
    toDetails: string;
    bankAccountId?: string;
    customerId?: string;
    supplierId?: string;
    locationId?: string;
    applyLedgerCalculation: boolean;
  }>({
    type: 'cash_out',
    category: 'petty_cash',
    categoryOption: 'Tea, Coffee & Staff Refreshments',
    amount: 0,
    description: '',
    handledBy: '',
    fromType: 'cash_drawer',
    fromDetails: 'POS Cash Drawer',
    toType: 'petty_cash',
    toDetails: 'Tea & Refreshments',
    bankAccountId: '',
    customerId: '',
    supplierId: '',
    locationId: operationalLocation.id,
    applyLedgerCalculation: true,
  });

  const getAccountingLedgerPreview = () => {
    let debitAccount = '';
    let creditAccount = '';
    let debitImpact = '';
    let creditImpact = '';
    const amt = Number(newCashTx.amount) || 0;

    const selectedCust = customers.find(
      (c) => c.id === newCashTx.customerId || c.name === newCashTx.fromDetails || c.name === newCashTx.toDetails
    );
    const selectedSupp = suppliers.find(
      (s) => s.id === newCashTx.supplierId || s.name === newCashTx.toDetails || s.name === newCashTx.fromDetails
    );
    const selectedBank = bankAccounts.find((b) => b.id === newCashTx.bankAccountId);

    if (newCashTx.type === 'cash_out') {
      if (newCashTx.fromType === 'bank' && selectedBank) {
        const bAcc = selectedBank.accountNumber || (selectedBank as any).accountNumberMasked || '****';
        const bBal = Number(selectedBank.currentBalance ?? (selectedBank as any).balance ?? 0);
        creditAccount = `Bank Asset: ${selectedBank.bankName} (${bAcc.slice(-4)})`;
        creditImpact = `Deducts ${currency} ${amt.toFixed(2)} (New balance: ${currency} ${(bBal - amt).toFixed(2)})`;
      } else {
        creditAccount = `Cash Asset: POS Cash Drawer (${operationalLocation.name})`;
        creditImpact = `Reduces physical drawer cash by ${currency} ${amt.toFixed(2)}`;
      }

      if (newCashTx.toType === 'supplier' || newCashTx.category === 'supplier_payment') {
        const suppName = selectedSupp ? selectedSupp.name : (newCashTx.toDetails || 'Supplier');
        const suppBal = Number(selectedSupp?.outstandingPayable || 0);
        debitAccount = `Accounts Payable (Liability): ${suppName}`;
        if (selectedSupp) {
          debitImpact = `Decreases supplier debt from ${currency} ${suppBal.toFixed(2)} to ${currency} ${Math.max(0, suppBal - amt).toFixed(2)}`;
        } else {
          debitImpact = `Reduces accounts payable by ${currency} ${amt.toFixed(2)}`;
        }
      } else if (newCashTx.toType === 'bank' && selectedBank) {
        const bAcc = selectedBank.accountNumber || (selectedBank as any).accountNumberMasked || '****';
        const bBal = Number(selectedBank.currentBalance ?? (selectedBank as any).balance ?? 0);
        debitAccount = `Bank Asset: ${selectedBank.bankName} (${bAcc.slice(-4)})`;
        debitImpact = `Increases bank balance by ${currency} ${amt.toFixed(2)} (New balance: ${currency} ${(bBal + amt).toFixed(2)})`;
      } else if (newCashTx.category === 'owner_capital' && newCashTx.categoryOption?.includes('Drawings')) {
        debitAccount = 'Owner Equity (Drawings): Proprietor Personal Account';
        debitImpact = `Deducts ${currency} ${amt.toFixed(2)} from business capital equity`;
      } else if (newCashTx.toType === 'customer') {
        const custName = selectedCust ? selectedCust.name : (newCashTx.toDetails || 'Customer');
        debitAccount = `Customer Ledger Adjustment: ${custName}`;
        debitImpact = `Disbursed ${currency} ${amt.toFixed(2)} to customer`;
      } else {
        debitAccount = `Operational Expense / Petty Cash: ${newCashTx.categoryOption || newCashTx.description || 'General Expense'}`;
        debitImpact = `Debited to store P&L operational expense ledger (+${currency} ${amt.toFixed(2)})`;
      }
    } else {
      if (newCashTx.toType === 'bank' && selectedBank) {
        const bAcc = selectedBank.accountNumber || (selectedBank as any).accountNumberMasked || '****';
        const bBal = Number(selectedBank.currentBalance ?? (selectedBank as any).balance ?? 0);
        debitAccount = `Bank Asset: ${selectedBank.bankName} (${bAcc.slice(-4)})`;
        debitImpact = `Increases bank balance by ${currency} ${amt.toFixed(2)} (New balance: ${currency} ${(bBal + amt).toFixed(2)})`;
      } else {
        debitAccount = `Cash Asset: POS Cash Drawer (${operationalLocation.name})`;
        debitImpact = `Increases physical drawer cash by ${currency} ${amt.toFixed(2)}`;
      }

      if (newCashTx.fromType === 'customer' || newCashTx.category === 'customer_collection') {
        const custName = selectedCust ? selectedCust.name : (newCashTx.fromDetails || 'Customer');
        const custBal = Number(selectedCust?.outstandingBalance || 0);
        creditAccount = `Accounts Receivable (Asset): ${custName}`;
        if (selectedCust) {
          creditImpact = `Reduces customer receivable from ${currency} ${custBal.toFixed(2)} to ${currency} ${Math.max(0, custBal - amt).toFixed(2)}`;
        } else {
          creditImpact = `Reduces accounts receivable by ${currency} ${amt.toFixed(2)}`;
        }
      } else if (newCashTx.fromType === 'bank' && selectedBank) {
        const bAcc = selectedBank.accountNumber || (selectedBank as any).accountNumberMasked || '****';
        const bBal = Number(selectedBank.currentBalance ?? (selectedBank as any).balance ?? 0);
        creditAccount = `Bank Asset: ${selectedBank.bankName} (${bAcc.slice(-4)})`;
        creditImpact = `Reduces bank balance by ${currency} ${amt.toFixed(2)} (New balance: ${currency} ${(bBal - amt).toFixed(2)})`;
      } else if (newCashTx.category === 'owner_capital') {
        creditAccount = 'Owner Capital (Equity): Proprietor Infusion';
        creditImpact = `Increases business capital equity by ${currency} ${amt.toFixed(2)}`;
      } else if (newCashTx.category === 'sale') {
        creditAccount = 'Sales Revenue Ledger Account';
        creditImpact = `Increases recognized cash revenue by ${currency} ${amt.toFixed(2)}`;
      } else if (newCashTx.fromType === 'supplier') {
        const suppName = selectedSupp ? selectedSupp.name : (newCashTx.fromDetails || 'Supplier');
        creditAccount = `Supplier Credit / Rebate: ${suppName}`;
        creditImpact = `Recorded supplier refund or rebate of ${currency} ${amt.toFixed(2)}`;
      } else {
        creditAccount = `Cash Inflow Receipt: ${newCashTx.fromDetails || 'Direct Inflow'}`;
        creditImpact = `Miscellaneous cash inflow recognized (+${currency} ${amt.toFixed(2)})`;
      }
    }

    return {
      debitAccount,
      creditAccount,
      debitImpact,
      creditImpact,
      amount: amt,
    };
  };

  // New Hand Exchange State
  const [newHandEx, setNewHandEx] = useState<{
    partyName: string;
    partyPhone: string;
    direction: 'given' | 'taken';
    amount: number;
    purpose: string;
    expectedReturnDate: string;
  }>({
    partyName: '',
    partyPhone: '',
    direction: 'given',
    amount: 0,
    purpose: '',
    expectedReturnDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  });

  // Calculations for Financial Reports
  const financialSummary = useMemo(() => {
    const pnl = computePnlMetrics({
      sales,
      returns,
      fabrics,
      cashTransactions,
    });

    const totalSalesRevenue = pnl.netSalesExclTax;
    const grossSales = pnl.grossSales;
    const totalReturns = pnl.totalReturns;
    const totalTaxCollected = pnl.totalTaxCollected;
    const totalDiscounts = pnl.totalDiscounts;
    const estimatedCOGS = pnl.netCogs;
    const returnedCogs = pnl.returnedCogs;
    const operatingExpenses = pnl.operatingExpenses;
    const grossProfit = pnl.grossProfit;
    const netProfit = pnl.netProfit;

    // Balance sheet elements:
    // Single unified source of truth for customer credit accounts across the entire application
    // Pull reliably from customer credit ledger documents linked by customer ID to prevent double-counting
    const creditAccountMap = new Map<string, CustomerCreditAccount>();
    customerCreditAccounts.forEach((acc) => {
      if (acc.customerId) {
        creditAccountMap.set(acc.customerId, acc);
      }
    });

    const processedCustomerIds = new Set<string>();
    const unifiedAccounts: CustomerCreditAccount[] = [];

    // 1. Process all customers with their authoritative credit ledger document
    customers.forEach((c) => {
      processedCustomerIds.add(c.id);
      const ledgerDoc = creditAccountMap.get(c.id);
      // Authority: if customer credit ledger doc exists, use ledgerDoc.outstandingBalance!
      // Otherwise fall back to c.outstandingBalance only when no ledger document exists yet
      const outstanding = ledgerDoc?.outstandingBalance !== undefined
        ? Number(ledgerDoc.outstandingBalance || 0)
        : Number(c.outstandingBalance || 0);
      const payments = Number(ledgerDoc?.totalPaymentsReceived || 0);
      const invoiced = ledgerDoc?.totalCreditSales !== undefined
        ? Number(ledgerDoc.totalCreditSales || 0)
        : Math.max(outstanding + payments, outstanding);

      unifiedAccounts.push({
        customerId: c.id,
        customerName: c.name || ledgerDoc?.customerName || 'Customer',
        customerPhone: c.phone || ledgerDoc?.customerPhone || '',
        creditLimit: ledgerDoc?.creditLimit || c.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
        creditPeriodDays: ledgerDoc?.creditPeriodDays || storeSettings.featureModules?.defaultCreditPeriodDays || 30,
        totalCreditSales: invoiced,
        totalPaymentsReceived: payments,
        outstandingBalance: outstanding,
        isBlocked: ledgerDoc?.isBlocked || false,
        lastPaymentDate: ledgerDoc?.lastPaymentDate,
        lastPaymentAmount: ledgerDoc?.lastPaymentAmount,
      });
    });

    // 2. Safely include any standalone credit ledger accounts not present in customers catalog
    customerCreditAccounts.forEach((cca) => {
      if (cca.customerId && !processedCustomerIds.has(cca.customerId)) {
        processedCustomerIds.add(cca.customerId);
        const outstanding = Number(cca.outstandingBalance || 0);
        const payments = Number(cca.totalPaymentsReceived || 0);
        const invoiced = cca.totalCreditSales !== undefined
          ? Number(cca.totalCreditSales || 0)
          : Math.max(outstanding + payments, outstanding);

        unifiedAccounts.push({
          customerId: cca.customerId,
          customerName: cca.customerName || 'Customer',
          customerPhone: cca.customerPhone || '',
          creditLimit: cca.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
          creditPeriodDays: cca.creditPeriodDays || storeSettings.featureModules?.defaultCreditPeriodDays || 30,
          totalCreditSales: invoiced,
          totalPaymentsReceived: payments,
          outstandingBalance: outstanding,
          isBlocked: cca.isBlocked || false,
          lastPaymentDate: cca.lastPaymentDate,
          lastPaymentAmount: cca.lastPaymentAmount,
        });
      }
    });

    const sumInitialCreditInvoices = unifiedAccounts.reduce(
      (sum, a) => sum + Number(a.totalCreditSales || 0),
      0
    );
    const sumTotalPaymentsAgainstCredit = unifiedAccounts.reduce(
      (sum, a) => sum + Number(a.totalPaymentsReceived || 0),
      0
    );
    // Strictly compute net collectibles from unified customer credit ledger: Sum(Outstanding Balances)
    const totalCollectibles = unifiedAccounts.reduce(
      (sum, a) => sum + Math.max(0, Number(a.outstandingBalance || 0)),
      0
    );
    const totalReceivables = totalCollectibles;

    const totalChequesInHand = cheques
      .filter((c) => c.type === 'received' && (c.status === 'pending' || c.status === 'deposited'))
      .reduce((sum, c) => sum + Number(c.amount || 0), 0);
    const totalChequesIssued = cheques
      .filter((c) => c.type === 'issued' && c.status === 'pending')
      .reduce((sum, c) => sum + Number(c.amount || 0), 0);

    // Hand exchange balances - strictly exclude any legacy sales-linked loans so receivables are never double counted
    let handExchangeLentOutstanding = 0;
    let handExchangeBorrowedOutstanding = 0;

    handExchanges.forEach((h) => {
      const isSalesLinked =
        (h.settlementNotes && h.settlementNotes.includes('Auto-linked from POS')) ||
        (h.purpose && h.purpose.includes('informal hand credit / ledger for invoice'));
      if (isSalesLinked) return; // Prevent double-counting credit sales

      const remaining = Math.max(0, Number(h.amount || 0) - Number(h.settledAmount || 0));
      if (h.direction === 'given') handExchangeLentOutstanding += remaining;
      else handExchangeBorrowedOutstanding += remaining;
    });

    // Total Inventory Asset Valuation (branch-isolated unless Global mode)
    let inventoryAssetValue = 0;
    fabrics.forEach((f) => {
      const totalQty = isGlobalLocation
        ? (Object.values(f.stockByLocation || {}) as number[]).reduce((a, b) => a + Number(b || 0), 0)
        : Number(f.stockByLocation?.[operationalLocation.id] || 0);
      inventoryAssetValue += totalQty * Number(f.costPrice || 0);
    });

    // Supplier payables & Bank balances
    const totalSupplierPayables = suppliers.reduce((sum, s) => sum + Number(s.outstandingPayable || 0), 0);
    const totalBankLiquidity = bankAccounts.reduce((sum, b) => sum + Number(b.currentBalance ?? (b as any).balance ?? 0), 0);

    // Physical cash register balances: enterprise-wide in Global mode, active branch otherwise
    const scopedLocations = isGlobalLocation ? locations : [operationalLocation];
    const cashByLocation = scopedLocations.map((loc) => ({
      locationId: loc.id,
      locationName: loc.name,
      balance: Number(getRegisterBalance(loc.id) || 0),
    }));
    const knownLocationIds = new Set(locations.map((l) => l.id));
    let unmappedLocationCash = 0;
    if (isGlobalLocation) {
      cashTransactions
        .filter((t) => !knownLocationIds.has(t.locationId))
        .forEach((t) => {
          if (t.type === 'cash_in') {
            if (t.toType !== 'bank') unmappedLocationCash += Number(t.amount || 0);
          } else {
            if (t.fromType !== 'bank') unmappedLocationCash -= Number(t.amount || 0);
          }
        });
    }
    const currentBranchCashBalance = Number(getRegisterBalance(operationalLocation.id) || 0);
    const totalCashInAllRegisters = isGlobalLocation
      ? Math.max(0, cashByLocation.reduce((sum, entry) => sum + entry.balance, 0) + Math.max(0, unmappedLocationCash))
      : currentBranchCashBalance;
    const cashInRegister = totalCashInAllRegisters;

    const totalAssets =
      totalCashInAllRegisters +
      totalBankLiquidity +
      totalChequesInHand +
      totalReceivables +
      handExchangeLentOutstanding +
      inventoryAssetValue;
    const totalLiabilities =
      totalSupplierPayables +
      totalChequesIssued +
      handExchangeBorrowedOutstanding;
    const netOwnerEquity = totalAssets - totalLiabilities;

    return {
      grossSales,
      totalReturns,
      totalSalesRevenue,
      totalTaxCollected,
      totalDiscounts,
      estimatedCOGS,
      returnedCogs,
      operatingExpenses,
      grossProfit,
      netProfit,
      totalReceivables,
      totalCollectibles,
      sumInitialCreditInvoices,
      sumTotalPaymentsAgainstCredit,
      totalSupplierPayables,
      totalBankLiquidity,
      totalChequesInHand,
      totalChequesIssued,
      handExchangeLentOutstanding,
      handExchangeBorrowedOutstanding,
      inventoryAssetValue,
      cashInRegister,
      totalCashInAllRegisters,
      currentBranchCashBalance,
      cashByLocation,
      totalAssets,
      totalLiabilities,
      netOwnerEquity,
      unifiedAccounts,
    };
  }, [sales, returns, cashTransactions, customers, customerCreditAccounts, cheques, handExchanges, fabrics, suppliers, bankAccounts, locations, operationalLocation, isGlobalLocation, getRegisterBalance, storeSettings.featureModules]);

  // Cheque reminders due or imminent (within 3 days)
  const chequeReminderAlerts = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return cheques.filter((c) => {
      if (c.status === 'cleared' || c.status === 'bounced') return false;
      if (!c.reminderDate) return false;
      const daysDiff = (new Date(c.reminderDate).getTime() - new Date(today).getTime()) / (1000 * 60 * 60 * 24);
      return daysDiff <= 3;
    });
  }, [cheques]);

  // Party Label Formatter for Cash Register From - To
  const getPartyLabel = (type?: CashTransactionPartyType, details?: string, fallback: string = 'Cash Drawer') => {
    if (!type && !details) return fallback;
    if (type === 'bank') return details ? `Bank: ${details}` : 'Bank Account';
    if (type === 'customer') return details ? `Customer: ${details}` : 'Customer';
    if (type === 'supplier') return details ? `Supplier: ${details}` : 'Supplier';
    if (type === 'cash_drawer') return 'Cash Drawer';
    if (type === 'petty_cash') return details ? `Petty Cash: ${details}` : 'Petty Cash';
    if (type === 'expense') return details ? `Expense: ${details}` : 'Store Overhead';
    if (type === 'owner_capital') return 'Owner Capital';
    return details || fallback;
  };

  // Filtered & Sorted Expenses
  const filteredExpenses = useMemo(() => {
    return cashTransactions
      .filter((tx) => {
        const isExpense = tx.type === 'cash_out' || tx.category === 'expense' || tx.category === 'petty_cash';
        if (!isExpense) return false;
        if (expenseLocationFilter !== 'all' && tx.locationId !== expenseLocationFilter) return false;
        if (expenseCategoryFilter !== 'all' && tx.category !== expenseCategoryFilter) return false;
        if (expenseStartDate && tx.date < expenseStartDate) return false;
        if (expenseEndDate && tx.date > expenseEndDate) return false;
        if (expenseMinAmount && tx.amount < parseFloat(expenseMinAmount)) return false;
        if (expenseMaxAmount && tx.amount > parseFloat(expenseMaxAmount)) return false;
        if (expenseSearch) {
          const q = expenseSearch.toLowerCase();
          const matchDesc = tx.description?.toLowerCase().includes(q);
          const matchFrom = tx.fromDetails?.toLowerCase().includes(q);
          const matchTo = tx.toDetails?.toLowerCase().includes(q);
          const matchHandled = tx.handledBy?.toLowerCase().includes(q);
          if (!matchDesc && !matchFrom && !matchTo && !matchHandled) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (expenseSortOrder === 'top') return b.amount - a.amount; // Highest first
        if (expenseSortOrder === 'low') return a.amount - b.amount; // Lowest first
        if (expenseSortOrder === 'newest') return new Date(b.date).getTime() - new Date(a.date).getTime();
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      });
  }, [
    cashTransactions,
    expenseLocationFilter,
    expenseCategoryFilter,
    expenseStartDate,
    expenseEndDate,
    expenseMinAmount,
    expenseMaxAmount,
    expenseSearch,
    expenseSortOrder,
  ]);

  // Handlers
  const openFreshAddChequeModal = () => {
    setChequeModalError(null);
    const due = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const rem = new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setNewCheque({
      chequeNumber: '',
      bankName: '',
      type: 'received',
      partyType: 'customer',
      partyId: customers[0]?.id || '',
      partyName: customers[0]?.name || '',
      bankAccountId: bankAccounts[0]?.id || '',
      amount: 0,
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: due,
      notes: '',
      deductImmediately: false,
      useThirdPartyCheque: false,
      selectedThirdPartyChequeId: availableThirdPartyCheques[0]?.id || '',
      enableReminder: true,
      reminderDate: rem,
      reminderDaysBefore: 2,
      reminderNotes: '',
    });
    setShowAddChequeModal(true);
  };

  const handleSaveCheque = (e: React.FormEvent) => {
    e.preventDefault();
    if (saveChequeLockRef.current) return;
    setChequeModalError(null);
    saveChequeLockRef.current = true;
    setTimeout(() => { saveChequeLockRef.current = false; }, 350);

    // Case 1: Distributing an existing Customer Cheque (Third-Party Endorsement) to a Supplier
    if (newCheque.type === 'issued' && newCheque.partyType === 'supplier' && newCheque.useThirdPartyCheque) {
      if (!newCheque.selectedThirdPartyChequeId) {
        setChequeModalError('Please choose an available received customer cheque to distribute.');
        return;
      }
      if (!newCheque.partyId) {
        setChequeModalError('Please choose the Supplier receiving this third-party cheque.');
        return;
      }
      const res = endorseChequeToSupplier(newCheque.selectedThirdPartyChequeId, newCheque.partyId, {
        notes: newCheque.notes || undefined,
        deductSupplierImmediately: newCheque.deductImmediately,
      });
      if (!res.success) {
        setChequeModalError(res.error || 'Unable to distribute third-party cheque.');
        return;
      }
      setAccountingPrintToast(
        `3rd-Party Cheque #${res.cheque?.chequeNumber} endorsed to ${res.cheque?.endorsedToSupplierName}!`
      );
      setTimeout(() => setAccountingPrintToast(null), 3500);
      setShowAddChequeModal(false);
      return;
    }

    // Case 2: Standard Received or Issued Cheque Registration linked to Customer / Supplier
    const resolvedName = newCheque.partyName.trim();
    if (!newCheque.chequeNumber.trim() || !resolvedName || (newCheque.amount || 0) <= 0) {
      setChequeModalError('Cheque number, valid party, and amount (> 0) are required.');
      return;
    }

    const created = addCheque(
      {
        chequeNumber: newCheque.chequeNumber.trim(),
        bankName: newCheque.bankName.trim() || 'Merchant Bank',
        type: newCheque.type,
        partyType: newCheque.partyType,
        partyId: newCheque.partyType === 'other' ? undefined : newCheque.partyId || undefined,
        partyName: resolvedName,
        bankAccountId: newCheque.bankAccountId || undefined,
        amount: newCheque.amount,
        issueDate: newCheque.issueDate,
        dueDate: newCheque.dueDate,
        status: 'pending',
        locationId: operationalLocation.id,
        notes: newCheque.notes,
        reminderEnabled: newCheque.enableReminder,
        reminderDate: newCheque.enableReminder ? newCheque.reminderDate : undefined,
        reminderDaysBefore: newCheque.enableReminder ? newCheque.reminderDaysBefore : undefined,
        reminderNotes: newCheque.enableReminder ? newCheque.reminderNotes : undefined,
      },
      { deductImmediately: newCheque.deductImmediately }
    );

    setAccountingPrintToast(
      `Cheque #${created.chequeNumber} added to ${created.partyName} (${created.partyType?.toUpperCase() || 'PARTY'}) account!`
    );
    setTimeout(() => setAccountingPrintToast(null), 3500);
    setShowAddChequeModal(false);
  };

  const handleConfirmEndorseCheque = (e: React.FormEvent) => {
    e.preventDefault();
    if (!endorseModalCheque || endorseChequeLockRef.current) return;
    endorseChequeLockRef.current = true;
    setTimeout(() => { endorseChequeLockRef.current = false; }, 350);
    setEndorseError(null);
    if (!endorseSupplierId) {
      setEndorseError('Please select a supplier to distribute this cheque to.');
      return;
    }
    const res = endorseChequeToSupplier(endorseModalCheque.id, endorseSupplierId, {
      endorsedDate: endorseDate,
      notes: endorseNotes.trim() || undefined,
      deductSupplierImmediately: endorseDeductNow,
    });
    if (!res.success) {
      setEndorseError(res.error || 'Failed to endorse cheque.');
      return;
    }
    setAccountingPrintToast(
      `Distributed Cheque #${endorseModalCheque.chequeNumber} (${endorseModalCheque.partyName}) ➔ ${res.cheque?.endorsedToSupplierName}`
    );
    setTimeout(() => setAccountingPrintToast(null), 3500);
    setEndorseModalCheque(null);
  };

  const handleConfirmClearCheque = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clearModalCheque || clearChequeLockRef.current) return;
    clearChequeLockRef.current = true;
    setIsClearingCheque(true);
    try {
      const res = await updateChequeStatus(
        clearModalCheque.id,
        'cleared',
        clearNotes.trim() || (clearModalCheque.isThirdPartyEndorsed ? 'Passed / Cleared directly between customer & supplier' : 'Cleared in business bank account'),
        clearModalCheque.isThirdPartyEndorsed ? undefined : clearBankAccountId || undefined
      );
      if (!res.success) {
        setAccountingPrintToast(res.error || 'Unable to clear cheque.');
        setTimeout(() => setAccountingPrintToast(null), 4000);
        return;
      }
      setAccountingPrintToast(`Cheque #${clearModalCheque.chequeNumber} marked CLEARED & accounts updated.`);
      setTimeout(() => setAccountingPrintToast(null), 3500);
      setClearModalCheque(null);
    } finally {
      clearChequeLockRef.current = false;
      setIsClearingCheque(false);
    }
  };

  const handleConfirmBounceCheque = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bounceModalCheque || bounceChequeLockRef.current) return;
    bounceChequeLockRef.current = true;
    setIsBouncingCheque(true);
    try {
      const res = await updateChequeStatus(
        bounceModalCheque.id,
        'bounced',
        bounceReason.trim() || 'Marked bounced - insufficient balance'
      );
      if (!res.success) {
        setAccountingPrintToast(res.error || 'Unable to mark cheque bounced.');
        setTimeout(() => setAccountingPrintToast(null), 4000);
        return;
      }
      setAccountingPrintToast(
        `Cheque #${bounceModalCheque.chequeNumber} marked BOUNCED & affected party accounts recalculated.`
      );
      setTimeout(() => setAccountingPrintToast(null), 3500);
      setBounceModalCheque(null);
    } finally {
      bounceChequeLockRef.current = false;
      setIsBouncingCheque(false);
    }
  };

  const handleSaveCashTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cashTxSubmitLockRef.current) return;
    setCashTxError(null);
    if (newCashTx.amount <= 0) return;

    cashTxSubmitLockRef.current = true;
    setIsSubmittingCashTx(true);

    try {
      const normalizedCategory: CashTransaction['category'] =
        newCashTx.category === 'customer_collection'
          ? 'sale'
          : newCashTx.category === 'bank_withdrawal'
          ? 'bank_deposit'
          : newCashTx.category === 'owner_capital'
          ? 'petty_cash'
          : (newCashTx.category as any);

      const isCustomerCollection = newCashTx.fromType === 'customer' || newCashTx.category === 'customer_collection';
      const isSupplierPayment = newCashTx.toType === 'supplier' || newCashTx.category === 'supplier_payment';
      const targetSupplier = suppliers.find(
        (s) =>
          s.id === newCashTx.supplierId ||
          (s.name || '').toLowerCase() === (newCashTx.toDetails || '').toLowerCase() ||
          (s.name || '').toLowerCase() === (newCashTx.fromDetails || '').toLowerCase()
      );

      // When settling a matched supplier ledger in cash/bank, recordSupplierPayment records the Cash Register outflow once
      const delegateSupplierPayment = Boolean(newCashTx.applyLedgerCalculation && isSupplierPayment && targetSupplier);

      if (delegateSupplierPayment && targetSupplier) {
        const payResult = await recordSupplierPayment(
          targetSupplier.id,
          newCashTx.amount,
          newCashTx.fromType === 'bank' ? 'bank_transfer' : 'cash',
          `CASH-REG-${Date.now().toString().slice(-5)}`,
          newCashTx.description || `Cash Register disbursement: ${newCashTx.categoryOption}`,
          newCashTx.bankAccountId
        );
        if (!payResult.success) {
          setCashTxError(payResult.error || 'Insufficient cash in drawer for this supplier payment.');
          return;
        }
        setShowAddCashTxModal(false);
        return;
      }

      const resolvedBranchId = newCashTx.locationId || operationalLocation.id;
      const txResult = await addCashTransaction({
        locationId: resolvedBranchId,
        type: newCashTx.type,
        category: normalizedCategory,
        amount: newCashTx.amount,
        description: newCashTx.description || newCashTx.categoryOption,
        handledBy: newCashTx.handledBy || 'Store Supervisor',
        fromType: newCashTx.fromType,
        fromDetails: newCashTx.fromDetails,
        toType: newCashTx.toType,
        toDetails: newCashTx.toDetails,
        bankAccountId: newCashTx.bankAccountId || undefined,
      });

      if (!txResult.success) {
        setCashTxError(txResult.error || 'Insufficient cash in drawer for this transaction.');
        return;
      }

      if (newCashTx.applyLedgerCalculation) {
        // 1. Bank balance calculation (only for direct bank deposit/withdrawal, avoiding double-count with customer/supplier ledger routines)
        if (newCashTx.bankAccountId && !isCustomerCollection && !isSupplierPayment) {
          if (newCashTx.fromType === 'bank') {
            updateBankAccountBalance(newCashTx.bankAccountId, -newCashTx.amount);
          } else if (newCashTx.toType === 'bank') {
            updateBankAccountBalance(newCashTx.bankAccountId, newCashTx.amount);
          }
        }

        // 2. Customer accounts receivable & credit ledger calculation
        const targetCustomer = customers.find(
          (c) =>
            c.id === newCashTx.customerId ||
            (c.name || '').toLowerCase() === (newCashTx.fromDetails || '').toLowerCase() ||
            (c.name || '').toLowerCase() === (newCashTx.toDetails || '').toLowerCase()
        );
        if (targetCustomer && isCustomerCollection) {
          const creditRes = await recordCustomerCreditPayment(
            targetCustomer.id,
            newCashTx.amount,
            newCashTx.fromType === 'bank' ? 'bank_transfer' : 'cash',
            `CASH-REC-${Date.now().toString().slice(-5)}`,
            newCashTx.description || `Cash Register receipt: ${newCashTx.categoryOption}`,
            newCashTx.toType === 'bank' ? 'bank_account' : 'cash_drawer',
            newCashTx.bankAccountId,
            newCashTx.fromDetails || targetCustomer.name,
            newCashTx.toDetails || (newCashTx.toType === 'bank' ? 'Bank Account' : 'POS Cash Drawer'),
            true // skipCashTransaction: true so it doesn't duplicate the cash transaction already registered above
          );
          if (!creditRes.success) {
            setCashTxError(creditRes.error || 'Failed to update customer credit ledger.');
            return;
          }
        }
      }

      setShowAddCashTxModal(false);
    } finally {
      cashTxSubmitLockRef.current = false;
      setIsSubmittingCashTx(false);
    }
  };

  const handleSaveHandExchange = (e: React.FormEvent) => {
    e.preventDefault();
    if (handExchangeLockRef.current) return;
    setHandExchangeError(null);
    if (!newHandEx.partyName) return;
    handExchangeLockRef.current = true;
    setTimeout(() => { handExchangeLockRef.current = false; }, 350);

    const res = addHandExchange({
      locationId: operationalLocation.id,
      partyName: newHandEx.partyName,
      partyPhone: newHandEx.partyPhone || '+1 (555) 000-0000',
      direction: newHandEx.direction,
      amount: newHandEx.amount,
      purpose: newHandEx.purpose,
      expectedReturnDate: newHandEx.expectedReturnDate,
    });

    if (!res.success) {
      setHandExchangeError(res.error || 'Insufficient cash in drawer for this hand advance.');
      return;
    }

    setShowAddHandExchangeModal(false);
  };

  const handleConfirmSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (settleHandExLockRef.current) return;
    setSettleError(null);
    if (!selectedHandExchange || settleAmount <= 0) return;
    settleHandExLockRef.current = true;
    setTimeout(() => { settleHandExLockRef.current = false; }, 350);

    const res = settleHandExchange(selectedHandExchange.id, settleAmount, settleNotes);
    if (!res.success) {
      setSettleError(res.error || 'Insufficient cash in drawer for this repayment.');
      return;
    }
    setShowSettleModal(false);
    setSelectedHandExchange(null);
    setSettleAmount(0);
    setSettleNotes('');
  };

  const handleReceiveCustomerPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerForPayment || receivedPaymentAmount <= 0 || receiveCustPayLockRef.current) return;
    receiveCustPayLockRef.current = true;
    setIsReceivingCustomerPayment(true);
    try {
      const selectedBank = bankAccounts.find((b) => b.id === receivePaymentBankId);
      const fromDetails = `${selectedCustomerForPayment.name} (${selectedCustomerForPayment.phone || 'Credit Account'})`;
      const toDetails =
        receivePaymentDestination === 'bank_account' && selectedBank
          ? `${selectedBank.bankName} - A/C ...${(selectedBank.accountNumber || (selectedBank as any).accountNumberMasked || '****').slice(-4)}`
          : `POS Cash Drawer (${operationalLocation.name})`;

      if (paymentMode === 'cheque') {
        const chqNo = recChequeNumber.trim() || `CHQ-${Date.now().toString().slice(-6)}`;
        const created = addCheque(
          {
            chequeNumber: chqNo,
            bankName: recChequeBank.trim() || 'Customer Bank',
            type: 'received',
            partyType: 'customer',
            partyId: selectedCustomerForPayment.id,
            partyName: selectedCustomerForPayment.name,
            bankAccountId: receivePaymentDestination === 'bank_account' ? receivePaymentBankId || undefined : undefined,
            amount: receivedPaymentAmount,
            issueDate: new Date().toISOString().slice(0, 10),
            dueDate: recChequeDueDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
            status: 'pending',
            locationId: operationalLocation.id,
            notes: `Customer credit account payment cheque from ${selectedCustomerForPayment.name}`,
          },
          { deductImmediately: recChequeDeductNow }
        );
        setAccountingPrintToast(
          `Registered Cheque #${created.chequeNumber} (${currency} ${Number(receivedPaymentAmount || 0).toFixed(2)}) for ${selectedCustomerForPayment.name} — ${recChequeDeductNow ? 'Provisional deduction applied (recalculates if bounced)' : 'Deducts upon passing'}`
        );
        setTimeout(() => setAccountingPrintToast(null), 3500);
        setRecChequeNumber('');
        setRecChequeBank('');
        setRecChequeDeductNow(false);
        setShowReceivePaymentModal(false);
        setSelectedCustomerForPayment(null);
        setReceivedPaymentAmount(0);
        return;
      }

      const payRes = await recordCustomerCreditPayment(
        selectedCustomerForPayment.id,
        receivedPaymentAmount,
        paymentMode,
        `REC-${Date.now().toString().slice(-5)}`,
        `Customer receivable collection via ${paymentMode.toUpperCase()}`,
        receivePaymentDestination,
        receivePaymentDestination === 'bank_account' ? receivePaymentBankId : undefined,
        fromDetails,
        toDetails
      );

      if (!payRes.success) {
        setAccountingPrintToast(payRes.error || 'Unable to record customer credit payment.');
        setTimeout(() => setAccountingPrintToast(null), 4000);
        return;
      }

      setAccountingPrintToast(
        `Received ${currency} ${Number(receivedPaymentAmount || 0).toFixed(2)} from ${selectedCustomerForPayment.name} (Routed to ${receivePaymentDestination === 'bank_account' ? selectedBank?.bankName || 'Bank' : 'Cash Drawer'})!`
      );
      setTimeout(() => setAccountingPrintToast(null), 3000);

      setShowReceivePaymentModal(false);
      setSelectedCustomerForPayment(null);
      setReceivedPaymentAmount(0);
    } finally {
      receiveCustPayLockRef.current = false;
      setIsReceivingCustomerPayment(false);
    }
  };

  const handleSaveManualSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualSaleLockRef.current) return;
    manualSaleLockRef.current = true;
    setTimeout(() => { manualSaleLockRef.current = false; }, 350);
    const amt = Math.max(0, Number(newManualSale.grandTotal) || 0);
    const invoiceNum = newManualSale.invoiceNumber.trim() || generateNextReceiptNumber();
    const locId = newManualSale.locationId || currentLocation.id;
    const pm = newManualSale.paymentMethod;

    // Isolate manual ledger sales into dedicated non-inventory General Ledger entries
    // Never pollute real fabric roll stocks, inventory velocity, or create ghost fabric catalog records
    const manualSaleItem = {
      fabric: {
        id: 'gl_manual_sale_adjustment',
        code: 'GL-ADJUSTMENT',
        barcode: 'GL-ADJUSTMENT',
        name: newManualSale.customNotes?.trim() || 'Manual General Ledger Sale Adjustment',
        category: 'General Ledger',
        weave: 'Non-Inventory',
        color: 'N/A',
        colorHex: '#64748b',
        widthInches: 0,
        gsm: 0,
        rollId: 'N/A',
        batchNumber: 'GL-ENTRY',
        unit: 'pieces',
        productType: 'ready_made',
        costPrice: 0, // Zero inventory cost so inventory valuation & stock velocity are NOT distorted
        wholesalePrice: amt,
        retailPrice: amt,
        minWholesaleQty: 1,
        taxRatePercent: 0,
        hsnCode: '9983', // General Service / Non-fabric Accounting Code
        featuredImage: '',
        description: 'Direct non-inventory general ledger accounting adjustment',
        stockByLocation: {}, // Empty stock mapping - strictly non-inventory
      } as any,
      quantity: 1,
      unitPrice: amt,
      customPrice: amt,
      discountPercent: 0,
      hsnCode: '9983',
      taxRatePercent: 0,
      taxAmount: 0,
      subtotal: amt,
      total: amt,
    };

    const newSaleRecord: SaleTransaction = {
      id: `manual-sale-${Date.now()}`,
      invoiceNumber: invoiceNum,
      date: newManualSale.date || new Date().toISOString().replace('T', ' ').slice(0, 19),
      locationId: locId,
      cashierId: 'admin',
      cashierName: 'Admin / Manager',
      customerName: newManualSale.customerName.trim() || 'Walk-in Retail Customer',
      customerPhone: newManualSale.customerPhone.trim() || '',
      items: [manualSaleItem],
      subtotal: amt,
      discountTotal: 0,
      taxTotal: 0,
      taxBreakdown: [],
      loyaltyPointsUsed: 0,
      loyaltyDiscount: 0,
      loyaltyPointsEarned: 0,
      grandTotal: amt,
      payments: {
        cash: pm === 'cash' ? amt : 0,
        card: pm === 'card' ? amt : 0,
        upiOnline: pm === 'upi' ? amt : 0,
        cheque: pm === 'cheque' ? amt : 0,
        creditHandExchange: newManualSale.paymentStatus === 'credit' ? amt : 0,
      },
      paymentStatus: newManualSale.paymentStatus,
      customNotes: newManualSale.customNotes.trim() || undefined,
      notes: newManualSale.customNotes.trim() || undefined,
      returnStatus: 'none',
    };

    addManualSale(newSaleRecord);
    setShowAddSaleModal(false);
    setAccountingPrintToast(`Sale #${invoiceNum} saved to accounts!`);
  };

  const handleSaveEditSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSale) return;
    const updatedAmt = Math.max(0, Number(editSaleForm.grandTotal) || 0);

    updateSale(editingSale.id, {
      invoiceNumber: editSaleForm.invoiceNumber.trim() || editingSale.invoiceNumber,
      customerName: editSaleForm.customerName.trim() || editingSale.customerName,
      customerPhone: editSaleForm.customerPhone.trim() || undefined,
      date: editSaleForm.date || editingSale.date,
      grandTotal: updatedAmt,
      subtotal: updatedAmt,
      paymentStatus: editSaleForm.paymentStatus,
      customNotes: editSaleForm.customNotes.trim() || undefined,
      notes: editSaleForm.notes.trim() || undefined,
    });

    setEditingSale(null);
    setAccountingPrintToast(`Invoice #${editSaleForm.invoiceNumber || editingSale.invoiceNumber} updated successfully!`);
  };

  const handleConfirmDeleteSale = async () => {
    if (!saleToDelete) return;
    setIsVoidingSale(true);
    setVoidError(null);
    try {
      const res = await deleteSale(
        saleToDelete.id,
        voidReason.trim() || 'Voided from Accounting Dashboard'
      );
      if (!res?.success) {
        setVoidError(res?.error || 'Unable to void sale transaction.');
        return;
      }
      setAccountingPrintToast(
        `Sale #${saleToDelete.invoiceNumber} voided, GL reversed, & inventory restocked!`
      );
      setSaleToDelete(null);
      setVoidReason('');
    } catch (err: any) {
      setVoidError(err?.message || 'Unexpected error while voiding sale.');
    } finally {
      setIsVoidingSale(false);
    }
  };

  const handleConfirmDeleteSupplierTx = async () => {
    if (!supplierTxToDelete) return;
    setIsDeletingSupplierTx(true);
    setPurchasesDeletionError(null);
    try {
      await deleteSupplierTransaction(supplierTxToDelete.id);
      setAccountingPrintToast(
        `Voucher ${supplierTxToDelete.referenceNumber || supplierTxToDelete.id} deleted from Cloud Database.`
      );
      setSupplierTxToDelete(null);
    } catch (err: any) {
      const msg = err?.message || 'Failed to delete transaction. Please check your connection.';
      setPurchasesDeletionError(msg);
      setAccountingPrintToast(`Deletion error: ${msg}`);
      console.error('Failed to delete transaction:', err);
    } finally {
      setIsDeletingSupplierTx(false);
    }
  };

  const handleConfirmClearAllPurchases = async () => {
    setIsClearingAllPurchases(true);
    setPurchasesDeletionError(null);
    try {
      await clearAllSupplierTransactions();
      setAccountingPrintToast('All purchase & vendor bill records cleared from Cloud Database.');
      setShowClearAllPurchasesConfirm(false);
    } catch (err: any) {
      const msg = err?.message || 'Failed to clear supplier transactions. Connection timeout.';
      setPurchasesDeletionError(msg);
      setAccountingPrintToast(`Clear error: ${msg}`);
      console.error('Failed to clear supplier transactions:', err);
    } finally {
      setIsClearingAllPurchases(false);
    }
  };

  return (
    <div className="w-full px-3 sm:px-4 py-3 space-y-3">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <span>ACCOUNTING & FINANCIAL LEDGER</span>
            </h1>
            <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300">
              AUDITED
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Customer ledgers, post-dated cheques, cash flow register, hand exchanges, and tax/P&L statements.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowAddChequeModal(true)}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-md text-xs flex items-center gap-1 shadow-xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-indigo-400" />
            <span>Record Cheque</span>
          </button>

          <button
            onClick={() => {
              setHandExchangeError(null);
              setShowAddHandExchangeModal(true);
            }}
            className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs flex items-center gap-1 shadow-xs transition-colors"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Hand Advance</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>Receivables (Customers)</span>
            <Users className="w-3.5 h-3.5 text-indigo-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-bold font-mono text-slate-900">{currency} {financialSummary.totalReceivables.toFixed(2)}</span>
            <span className="text-[10px] text-amber-700 font-semibold font-mono">Credit</span>
          </div>
        </div>

        <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>Payables (Suppliers)</span>
            <Building2 className="w-3.5 h-3.5 text-rose-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-bold font-mono text-rose-700">{currency} {financialSummary.totalSupplierPayables.toFixed(2)}</span>
            <span className="text-[10px] text-rose-600 font-semibold font-mono">Due</span>
          </div>
        </div>

        <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>Bank Liquidity</span>
            <Landmark className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-bold font-mono text-slate-900">{currency} {financialSummary.totalBankLiquidity.toFixed(2)}</span>
            <span className="text-[10px] text-emerald-600 font-semibold font-mono">{bankAccounts.length} Accts</span>
          </div>
        </div>

        <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>Cheques in Vault</span>
            <Receipt className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-bold font-mono text-slate-900">{currency} {financialSummary.totalChequesInHand.toFixed(2)}</span>
            <span className="text-[10px] text-emerald-600 font-semibold font-mono">
              {cheques.filter((c) => c.type === 'received' && c.status === 'pending').length} Pnd
            </span>
          </div>
        </div>

        <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>Hand Advances</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-purple-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-lg font-bold font-mono text-slate-900">{currency} {Number(financialSummary.handExchangeLentOutstanding || 0).toFixed(2)}</span>
            <span className="text-[10px] text-purple-600 font-semibold font-mono">Lent</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowEquityBreakdownModal(true)}
          className="bg-white p-2.5 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/30 shadow-xs text-left transition-all cursor-pointer group"
          title="Click to inspect full Assets vs. Liabilities breakdown"
        >
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>Net Owner Equity</span>
            <ShieldCheck className="w-3.5 h-3.5 text-blue-500 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className={`text-lg font-bold font-mono ${financialSummary.netOwnerEquity >= 0 ? 'text-slate-900' : 'text-rose-700'}`}>
              {currency} {Number(financialSummary.netOwnerEquity || 0).toFixed(2)}
            </span>
            <span className="text-[10px] text-blue-600 font-semibold font-mono underline decoration-dotted">Assets-Liab</span>
          </div>
        </button>
      </div>

      {/* Main Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        <button
          onClick={() => setActiveTab('customers')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'customers'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Customers & Receivables ({customers.length})
        </button>

        <button
          onClick={() => setActiveTab('sales')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === 'sales'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Receipt className="w-3.5 h-3.5 text-indigo-600" />
          <span>Sales & Invoices ({sales.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('purchases')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === 'purchases'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Building2 className="w-3.5 h-3.5 text-rose-600" />
          <span>Purchases & Vendor Bills ({supplierTransactions.length})</span>
        </button>

        {canAccessCheques && (
          <button
            onClick={() => setActiveTab('cheques')}
            className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap ${
              activeTab === 'cheques'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Cheque Register ({cheques.length})
          </button>
        )}

        <button
          onClick={() => setActiveTab('cashflow')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'cashflow'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Cash Register ({cashTransactions.length})
        </button>

        <button
          onClick={() => setActiveTab('expenses')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap flex items-center gap-1.5 ${
            activeTab === 'expenses'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Wallet className="w-3.5 h-3.5 text-amber-600" />
          <span>Expenses & Overheads</span>
        </button>

        {canAccessHandExchange && (
          <button
            onClick={() => setActiveTab('handexchange')}
            className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap ${
              activeTab === 'handexchange'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Hand Exchanges ({handExchanges.length})
          </button>
        )}

        <button
          onClick={() => setActiveTab('reports')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'reports'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Financial Reports (P&L, Tax)
        </button>

        <button
          onClick={() => setActiveTab('gl')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 whitespace-nowrap ${
            activeTab === 'gl'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          General Ledger &amp; COA ({journalEntries.length})
        </button>
      </div>

      {/* 1. CUSTOMER MANAGEMENT & RECEIVABLES (CREDIT LEDGER) */}
      {activeTab === 'customers' && (
        <div className="space-y-2.5">
          <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search customers by name, phone, city..."
                className="w-full pl-8 pr-3 py-1 text-xs bg-slate-50 border border-slate-300 rounded focus:outline-none focus:bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="px-2 py-1 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700">
                Credit Invoiced: <strong className="text-slate-900 font-bold">{currency} {financialSummary.sumInitialCreditInvoices.toFixed(2)}</strong>
              </div>
              <div className="px-2 py-1 rounded bg-emerald-50 border border-emerald-200 font-mono text-[11px] text-emerald-800">
                Repayments: <strong className="font-bold">-{currency} {financialSummary.sumTotalPaymentsAgainstCredit.toFixed(2)}</strong>
              </div>
              <div className="px-2.5 py-1 rounded bg-indigo-50 border border-indigo-200 font-mono text-xs text-indigo-900">
                Net Collectibles: <strong className="text-rose-700 font-bold">{currency} {financialSummary.totalCollectibles.toFixed(2)}</strong>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Customer / Studio</th>
                    <th className="py-2.5 px-3">Contact</th>
                    <th className="py-2.5 px-3">Loyalty Tier</th>
                    <th className="py-2.5 px-3">Credit Limit</th>
                    <th className="py-2.5 px-3">Invoiced Credit</th>
                    <th className="py-2.5 px-3">Repaid</th>
                    <th className="py-2.5 px-3">Outstanding</th>
                    <th className="py-2.5 px-3">Purchases</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {customers
                    .filter((c) => {
                      const cSearch = customerSearch.toLowerCase();
                      return (
                        (c.name && c.name.toLowerCase().includes(cSearch)) ||
                        (c.phone && c.phone.includes(customerSearch)) ||
                        (c.city && c.city.toLowerCase().includes(cSearch))
                      );
                    })
                    .map((cust) => {
                      const hasBalance = Number(cust.outstandingBalance || 0) > 0;
                      const tier = LOYALTY_TIERS[cust.loyaltyTier];
                      const custCreditSales = sales.filter(
                        (s) => s.customerId === cust.id && (s.paymentMethod === 'credit' || s.isCreditSale)
                      );
                      const unpaidSalesWithDue = custCreditSales.filter((s) => s.creditDueDate);
                      const todayStr = new Date().toISOString().split('T')[0];
                      const overdueSale = unpaidSalesWithDue.find(
                        (s) => s.creditDueDate && s.creditDueDate < todayStr && Number(cust.outstandingBalance || 0) > 0
                      );
                      const nearestDueSale = [...unpaidSalesWithDue].sort((a, b) =>
                        (a.creditDueDate || '').localeCompare(b.creditDueDate || '')
                      )[0];

                      return (
                        <tr key={cust.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900 text-xs">{cust.name}</div>
                            {cust.notes && <div className="text-[10px] text-slate-400 italic line-clamp-1">{cust.notes}</div>}
                          </td>
                          <td className="py-2 px-3 text-slate-600">
                            <div className="font-mono text-[11px]">{cust.phone}</div>
                            <div className="text-[10px] text-slate-400">{cust.city}</div>
                          </td>
                          <td className="py-2 px-3">
                            <span className={`px-2 py-0.2 rounded-full font-bold text-[10px] border ${tier?.badgeColor || 'bg-slate-100 text-slate-800'}`}>
                              {cust.loyaltyTier} ({cust.loyaltyPoints} pts)
                            </span>
                          </td>
                          <td className="py-2 px-3 text-slate-700 font-mono font-semibold">{currency} {Number(cust.creditLimit || 0).toFixed(2)}</td>
                          {(() => {
                            const uAcc = financialSummary.unifiedAccounts?.find((a) => a.customerId === cust.id);
                            const invoiced = Number(uAcc?.totalCreditSales || cust.outstandingBalance || 0);
                            const repaid = Number(uAcc?.totalPaymentsReceived || 0);
                            const outstanding = Number(uAcc?.outstandingBalance !== undefined ? uAcc.outstandingBalance : (cust.outstandingBalance || 0));
                            const hasDues = outstanding > 0;
                            return (
                              <>
                                <td className="py-2 px-3 text-slate-700 font-mono text-[11px]">{currency} {invoiced.toFixed(2)}</td>
                                <td className="py-2 px-3 text-emerald-700 font-mono text-[11px] font-semibold">{repaid > 0 ? `-${currency} ${repaid.toFixed(2)}` : '—'}</td>
                                <td className="py-2 px-3 font-mono">
                                  <span className={`font-bold ${hasDues ? 'text-rose-600 font-black' : 'text-emerald-700'}`}>
                                    {currency} {outstanding.toFixed(2)}
                                  </span>
                                  {hasDues && overdueSale && (
                                    <div className="mt-1 flex items-center gap-1 px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 border border-rose-300 font-bold text-[9px]">
                                      <AlertTriangle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                                      <span>Overdue: {overdueSale.creditDueDate}</span>
                                    </div>
                                  )}
                                  {hasDues && !overdueSale && nearestDueSale?.creditDueDate && (
                                    <div className="mt-1 flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[9px]">
                                      <Calendar className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                                      <span>Due: {nearestDueSale.creditDueDate}</span>
                                    </div>
                                  )}
                                </td>
                              </>
                            );
                          })()}
                          <td className="py-2 px-3 text-slate-800 font-mono font-semibold">{currency} {Number(cust.totalPurchases || 0).toFixed(2)}</td>
                          <td className="py-2 px-3 text-right">
                            {(() => {
                              const uAcc = financialSummary.unifiedAccounts?.find((a) => a.customerId === cust.id);
                              const outstanding = Number(uAcc?.outstandingBalance !== undefined ? uAcc.outstandingBalance : (cust.outstandingBalance || 0));
                              return outstanding > 0 ? (
                                <button
                                  onClick={() => {
                                    setSelectedCustomerForPayment(cust);
                                    setReceivedPaymentAmount(outstanding);
                                    setPaymentMode('cash');
                                    setReceivePaymentDestination('cash_drawer');
                                    setReceivePaymentBankId(bankAccounts[0]?.id || '');
                                    setShowReceivePaymentModal(true);
                                  }}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 ml-auto shadow-xs cursor-pointer"
                                >
                                  <DollarSign className="w-3 h-3" />
                                  Collect
                                </button>
                              ) : null;
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SALES & INVOICES MANAGEMENT (WITH FULL FILTERS & CRUD: ADD, EDIT, DELETE) */}
      {activeTab === 'sales' && (
        <div className="space-y-3">
          {/* Top Filter and Controls Bar */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Sales Ledger & Invoices Management</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Filter by receipt #, product, price, barcode, returns, customer, vendor, date & time period.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdvancedSalesFilters(!showAdvancedSalesFilters)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors border ${
                    showAdvancedSalesFilters
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{showAdvancedSalesFilters ? 'Hide Advanced Filters' : 'Advanced Filters'}</span>
                  {(salesReceiptFilter || salesProductFilter || salesBarcodeFilter || salesCustomerFilter !== 'all' || salesVendorFilter !== 'all' || salesReturnsFilter !== 'all' || salesStartDate || salesEndDate || salesTimePeriod !== 'all' || salesMinPrice || salesMaxPrice) && (
                    <span className="w-2 h-2 rounded-full bg-indigo-600"></span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const invoiceNum = generateNextReceiptNumber();
                    setNewManualSale({
                      invoiceNumber: invoiceNum,
                      customerName: 'Walk-in Retail Customer',
                      customerPhone: '',
                      date: new Date().toISOString().replace('T', ' ').slice(0, 19),
                      locationId: currentLocation.id,
                      grandTotal: 120,
                      paymentStatus: 'paid',
                      paymentMethod: 'cash',
                      customNotes: '',
                    });
                    setShowAddSaleModal(true);
                  }}
                  className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Record Manual Sale</span>
                </button>
              </div>
            </div>

            {/* Quick Filter Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={salesSearch}
                    onChange={(e) => setSalesSearch(e.target.value)}
                    placeholder="Search receipt #, customer, phone, notes, product..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white font-mono"
                  />
                </div>

                {/* Location Filter */}
                <select
                  aria-label="Filter sales by branch location"
                  value={salesLocationFilter}
                  disabled={!isGlobalLocation}
                  onChange={(e) => setSalesLocationFilter(e.target.value)}
                  className={`px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 ${
                    !isGlobalLocation ? 'cursor-not-allowed opacity-85' : ''
                  }`}
                >
                  {isGlobalLocation && <option value="all">All Branches</option>}
                  {(isGlobalLocation ? locations : [operationalLocation]).map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>

                {/* Payment Status Filter */}
                <select
                  aria-label="Filter sales by payment status"
                  value={salesStatusFilter}
                  onChange={(e) => setSalesStatusFilter(e.target.value)}
                  className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="paid">Paid</option>
                  <option value="credit">On Account / Credit</option>
                  <option value="partial">Partial</option>
                </select>

                {/* Returns / Exchanges Filter */}
                <select
                  aria-label="Filter sales by returns and exchanges"
                  value={salesReturnsFilter}
                  onChange={(e) => setSalesReturnsFilter(e.target.value as any)}
                  className="px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Sales & Returns</option>
                  <option value="sales_only">Standard Sales Only</option>
                  <option value="returns_only">With Returns / Exchanges</option>
                </select>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="px-2 py-1 bg-slate-100 text-slate-700 rounded-md font-semibold font-mono">
                  Showing {filteredSales.length} of {sales.length} bills
                </span>
                <span className="px-2 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md font-bold font-mono">
                  Total: {currency} {filteredSales.filter((s) => !isSaleVoided(s)).reduce((acc, s) => acc + Number(s.grandTotal || 0), 0).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Advanced Filters Panel */}
            {showAdvancedSalesFilters && (
              <div className="p-3 bg-slate-50/80 rounded-lg border border-slate-200 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Receipt No</label>
                  <input
                    type="text"
                    placeholder="e.g. 2609001"
                    value={salesReceiptFilter}
                    onChange={(e) => setSalesReceiptFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Product Name / Code</label>
                  <input
                    type="text"
                    placeholder="e.g. Silk Brocade or SILK-01"
                    value={salesProductFilter}
                    onChange={(e) => setSalesProductFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Barcode</label>
                  <input
                    type="text"
                    placeholder="Scan or enter barcode..."
                    value={salesBarcodeFilter}
                    onChange={(e) => setSalesBarcodeFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Customer</label>
                  <select
                    value={salesCustomerFilter}
                    onChange={(e) => setSalesCustomerFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-medium text-slate-800"
                  >
                    <option value="all">All Customers</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Vendor / Sourcing Mill</label>
                  <select
                    value={salesVendorFilter}
                    onChange={(e) => setSalesVendorFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-medium text-slate-800"
                  >
                    <option value="all">All Vendors / Sourcing Mills</option>
                    {suppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Price Range ({currency})</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      placeholder={`Min ${currency}`}
                      value={salesMinPrice}
                      onChange={(e) => setSalesMinPrice(e.target.value)}
                      className="w-1/2 px-2 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                    />
                    <span className="text-slate-400">-</span>
                    <input
                      type="number"
                      placeholder={`Max ${currency}`}
                      value={salesMaxPrice}
                      onChange={(e) => setSalesMaxPrice(e.target.value)}
                      className="w-1/2 px-2 py-1.5 bg-white border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Date Period</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={salesStartDate}
                      onChange={(e) => setSalesStartDate(e.target.value)}
                      className="w-1/2 px-2 py-1.5 bg-white border border-slate-300 rounded-md text-[11px]"
                    />
                    <span className="text-slate-400">to</span>
                    <input
                      type="date"
                      value={salesEndDate}
                      onChange={(e) => setSalesEndDate(e.target.value)}
                      className="w-1/2 px-2 py-1.5 bg-white border border-slate-300 rounded-md text-[11px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Time Period of Day</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={salesTimePeriod}
                      onChange={(e) => setSalesTimePeriod(e.target.value as any)}
                      className="flex-1 px-2.5 py-1.5 bg-white border border-slate-300 rounded-md font-medium text-slate-800"
                    >
                      <option value="all">Any Time</option>
                      <option value="morning">Morning (06:00 - 12:00)</option>
                      <option value="afternoon">Afternoon (12:00 - 17:00)</option>
                      <option value="evening">Evening (17:00 - 23:59)</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setSalesReceiptFilter('');
                        setSalesProductFilter('');
                        setSalesBarcodeFilter('');
                        setSalesCustomerFilter('all');
                        setSalesVendorFilter('all');
                        setSalesMinPrice('');
                        setSalesMaxPrice('');
                        setSalesStartDate('');
                        setSalesEndDate('');
                        setSalesTimePeriod('all');
                        setSalesReturnsFilter('all');
                        setSalesStatusFilter('all');
                        setSalesLocationFilter('all');
                        setSalesSearch('');
                      }}
                      className="px-2 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-md text-[11px] whitespace-nowrap"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sales Table */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Receipt / Invoice #</th>
                    <th className="py-2.5 px-3">Date & Time</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Branch Location</th>
                    <th className="py-2.5 px-3">Items Purchased</th>
                    <th className="py-2.5 px-3">Vendor / Mill</th>
                    <th className="py-2.5 px-3">Returns Status</th>
                    <th className="py-2.5 px-3">Grand Total</th>
                    <th className="py-2.5 px-3">Payment</th>
                    <th className="py-2.5 px-3 text-right">Actions (Edit/Delete)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredSales.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400 italic">
                        No sales transactions match the given criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredSales.map((sale) => {
                      const saleLoc = locations.find((l) => l.id === sale.locationId);
                      const safeItems = safeParseArray<any>(sale.items);
                      const totalMeters = safeItems.reduce((sum, it) => sum + Number(it?.quantity || 0), 0);
                      const vendorNames = Array.from(
                        new Set(
                          safeItems
                            .map((it) => it?.fabric?.supplierName)
                            .filter(Boolean)
                        )
                      ).join(', ');

                      let pm = 'Cash';
                      if ((sale.payments?.card ?? 0) > 0) pm = 'Card';
                      else if ((sale.payments?.upiOnline ?? 0) > 0) pm = 'UPI';
                      else if ((sale.payments?.cheque ?? 0) > 0) pm = 'Cheque';
                      else if ((sale.payments?.creditHandExchange ?? 0) > 0) pm = 'Credit';

                      const hasReturn =
                        (sale.returnStatus && sale.returnStatus !== 'none') ||
                        returns.some((r) => r.originalInvoiceNumber === sale.invoiceNumber);

                      const isVoided = isSaleVoided(sale);
                      return (
                        <tr
                          key={sale.id}
                          onClick={() => setSelectedSaleForSlip({ ...sale, items: safeItems })}
                          title="Click to view sold products and receipt details"
                          className={`cursor-pointer hover:bg-indigo-50/40 transition-colors ${isVoided ? 'opacity-70 bg-rose-50/30' : ''}`}
                        >
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-1.5">
                              <span className={`font-mono font-bold px-2 py-0.5 rounded text-[11px] border ${
                                isVoided
                                  ? 'text-rose-700 bg-rose-50 border-rose-200 line-through'
                                  : 'text-indigo-700 bg-indigo-50 border-indigo-200'
                              }`}>
                                #{sale.invoiceNumber}
                              </span>
                            </div>
                            {sale.customNotes && (
                              <div className="text-[10px] text-slate-500 italic mt-0.5 truncate max-w-[150px]">
                                Note: {sale.customNotes}
                              </div>
                            )}
                          </td>

                          <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">
                            {sale.date}
                          </td>

                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900">{sale.customerName}</div>
                            {sale.customerPhone && (
                              <div className="text-[10px] text-slate-500 font-mono">{sale.customerPhone}</div>
                            )}
                          </td>

                          <td className="py-2 px-3 text-slate-700">
                            <span className="text-[11px] font-medium">{saleLoc?.name || sale.locationId}</span>
                          </td>

                          <td className="py-2 px-3">
                            <div className="text-slate-800 font-medium">
                              {safeItems.length} item{safeItems.length !== 1 ? 's' : ''} ({Number(totalMeters || 0).toFixed(1)}m)
                            </div>
                            <div className="text-[10px] text-slate-500 truncate max-w-[160px]">
                              {safeItems.map((it) => it?.fabric?.name || 'Fabric').join(', ')}
                            </div>
                          </td>

                          <td className="py-2 px-3 text-slate-600 text-[11px]">
                            {vendorNames || <span className="text-slate-400 italic">Store Stock</span>}
                          </td>

                          <td className="py-2 px-3">
                            {isVoided ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 w-fit inline-block">
                                VOIDED
                              </span>
                            ) : hasReturn ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200 flex items-center gap-1 w-fit">
                                <RotateCcw className="w-2.5 h-2.5" />
                                {sale.returnStatus === 'fully_returned' ? 'Returned' : 'Exchanged'}
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded text-[10px] text-slate-400">
                                Normal
                              </span>
                            )}
                          </td>

                          <td className={`py-2 px-3 font-mono font-bold ${isVoided ? 'text-rose-700 line-through' : 'text-slate-900'}`}>
                            {currency} {(sale.grandTotal ?? 0).toFixed(2)}
                            {(sale.taxTotal ?? 0) > 0 && (
                              <div className="text-[10px] font-normal text-slate-500">
                                Tax: {currency} {(sale.taxTotal ?? 0).toFixed(2)}
                              </div>
                            )}
                          </td>

                          <td className="py-2 px-3">
                            <div className="flex flex-col gap-0.5">
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-700 font-mono font-semibold rounded text-[10px] uppercase w-fit">
                                {pm}
                              </span>
                              <span
                                className={`px-1.5 py-0.2 rounded-full font-bold text-[9px] uppercase w-fit ${
                                  isVoided
                                    ? 'bg-rose-100 text-rose-800'
                                    : sale.paymentStatus === 'paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : sale.paymentStatus === 'credit'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-indigo-100 text-indigo-800'
                                }`}
                              >
                                {isVoided ? 'VOIDED' : sale.paymentStatus}
                              </span>
                            </div>
                          </td>

                          <td className="py-2 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              {/* Print Receipt Button */}
                              <button
                                type="button"
                                onClick={() => handleReprintReceipt(sale)}
                                title="Reprint thermal receipt / invoice"
                                className="px-1.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-[11px] transition-colors flex items-center gap-1 shadow-xs cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                                <span className="hidden sm:inline">Reprint</span>
                              </button>

                              {/* View Slip Button */}
                              <button
                                type="button"
                                onClick={() => setSelectedSaleForSlip(sale)}
                                title="View receipt slip and WhatsApp share"
                                className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs transition-colors border border-slate-200 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>

                              {/* Edit Sale Button */}
                              {!isVoided && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingSale(sale);
                                    setEditSaleForm({
                                      invoiceNumber: sale.invoiceNumber || '',
                                      customerName: sale.customerName || 'Walk-in Retail Customer',
                                      customerPhone: sale.customerPhone || '',
                                      date: sale.date || '',
                                      grandTotal: sale.grandTotal ?? 0,
                                      paymentStatus: sale.paymentStatus || 'paid',
                                      customNotes: sale.customNotes || sale.notes || '',
                                      notes: sale.notes || '',
                                    });
                                  }}
                                  title="Edit invoice details"
                                  className="p-1 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded text-xs transition-colors border border-amber-200 cursor-pointer"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {/* Void Sale Button */}
                              {!isVoided && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVoidError(null);
                                    setVoidReason('');
                                    setSaleToDelete(sale);
                                  }}
                                  title="Void sale invoice & restock inventory"
                                  className="p-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-xs transition-colors border border-rose-200 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PURCHASES & VENDOR BILLS MANAGEMENT (WITH COMPREHENSIVE FILTERS) */}
      {activeTab === 'purchases' && (
        <div className="space-y-3">
          {/* Top Filter and Controls Bar */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-rose-600" />
                  <span>Purchases & Vendor Bills Ledger</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Filter purchases by supplier mill, voucher number, item particulars, date period, and cost amounts.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md font-bold text-[11px] flex items-center gap-1">
                  <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Firestore DB: Live</span>
                </span>
                <span className="px-2 py-1 bg-slate-100 text-slate-700 rounded-md font-semibold font-mono">
                  Showing {filteredPurchases.length} of {supplierTransactions.length} records
                </span>
                <span className="px-2 py-1 bg-rose-50 text-rose-800 border border-rose-200 rounded-md font-bold font-mono">
                  Purchases: {currency} {filteredPurchases.filter(p => p.type === 'purchase_bill').reduce((acc, p) => acc + Number(p.amount || 0), 0).toFixed(2)}
                </span>
                <span className="px-2 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md font-bold font-mono">
                  Paid: {currency} {filteredPurchases.filter(p => p.type === 'payment_made').reduce((acc, p) => acc + Number(p.amount || 0), 0).toFixed(2)}
                </span>
                {supplierTransactions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowClearAllPurchasesConfirm(true)}
                    className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-md font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All Bills</span>
                  </button>
                )}
              </div>
            </div>

            {/* Filter Controls Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 text-xs pt-2 border-t border-slate-100">
              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Search Purchases</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={purchaseSearch}
                    onChange={(e) => setPurchaseSearch(e.target.value)}
                    placeholder="Voucher #, supplier, notes, fabric item..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Supplier / Mill</label>
                <select
                  value={purchaseSupplierFilter}
                  onChange={(e) => setPurchaseSupplierFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Suppliers</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Transaction Type</label>
                <select
                  value={purchaseTypeFilter}
                  onChange={(e) => setPurchaseTypeFilter(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Types</option>
                  <option value="purchase_bill">Purchase Bills (Stock In)</option>
                  <option value="payment_made">Payments Made (Disbursed)</option>
                  <option value="debit_note">Debit Notes (Reversals)</option>
                  <option value="cheque_bounce_reversal">Bounced Cheque Reversals (+Payable)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Date Range</label>
                <div className="flex items-center gap-1">
                  <input
                    type="date"
                    value={purchaseStartDate}
                    onChange={(e) => setPurchaseStartDate(e.target.value)}
                    className="w-1/2 px-1.5 py-1 bg-slate-50 border border-slate-300 rounded text-[11px]"
                  />
                  <input
                    type="date"
                    value={purchaseEndDate}
                    onChange={(e) => setPurchaseEndDate(e.target.value)}
                    className="w-1/2 px-1.5 py-1 bg-slate-50 border border-slate-300 rounded text-[11px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Amount Range ({currency})</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    placeholder={`Min ${currency}`}
                    value={purchaseMinAmount}
                    onChange={(e) => setPurchaseMinAmount(e.target.value)}
                    className="w-1/2 px-1.5 py-1 bg-slate-50 border border-slate-300 rounded font-mono text-[11px]"
                  />
                  <input
                    type="number"
                    placeholder={`Max ${currency}`}
                    value={purchaseMaxAmount}
                    onChange={(e) => setPurchaseMaxAmount(e.target.value)}
                    className="w-1/2 px-1.5 py-1 bg-slate-50 border border-slate-300 rounded font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPurchaseSearch('');
                      setPurchaseSupplierFilter('all');
                      setPurchaseTypeFilter('all');
                      setPurchaseStartDate('');
                      setPurchaseEndDate('');
                      setPurchaseMinAmount('');
                      setPurchaseMaxAmount('');
                    }}
                    className="p-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded text-[10px] font-bold"
                    title="Reset purchase filters"
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Purchases Table */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Voucher / Bill #</th>
                    <th className="py-2.5 px-3">Supplier / Mill</th>
                    <th className="py-2.5 px-3">Transaction Type</th>
                    <th className="py-2.5 px-3">Payment Method</th>
                    <th className="py-2.5 px-3">Particulars & Items</th>
                    <th className="py-2.5 px-3 text-right">Amount ({currency})</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400 italic">
                        No purchase or vendor records match the filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredPurchases.map((tx) => {
                      const enriched = enrichedPurchaseByTxId.get(tx.id);
                      const lineItems = enriched?.resolvedLineItems || [];
                      const canExpand =
                        tx.type === 'purchase_bill' ||
                        tx.type === 'debit_note' ||
                        lineItems.length > 0 ||
                        Boolean(tx.notes) ||
                        Boolean(enriched?.linkedInvoice);
                      const isExpanded = !!expandedPurchaseTxIds[tx.id];
                      const resolvedSupplierName =
                        tx.supplierName ||
                        enriched?.supplierName ||
                        suppliers.find((s) => s.id === tx.supplierId)?.name ||
                        'Supplier';
                      return (
                        <React.Fragment key={tx.id}>
                          <tr
                            onClick={() =>
                              canExpand &&
                              setExpandedPurchaseTxIds((prev) => ({ ...prev, [tx.id]: !prev[tx.id] }))
                            }
                            className={`transition-colors ${canExpand ? 'cursor-pointer hover:bg-indigo-50/40' : 'hover:bg-slate-50/70'} ${isExpanded ? 'bg-indigo-50/40' : ''}`}
                          >
                            <td className="py-2 px-3 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                              <span className="inline-flex items-center gap-1">
                                {canExpand && (
                                  isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  )
                                )}
                                {tx.date}
                              </span>
                            </td>
                            <td className="py-2 px-3">
                              <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                                {tx.referenceNumber || 'N/A'}
                              </span>
                              {lineItems.length > 0 && (
                                <span className="ml-1 text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                                  {lineItems.length} item{lineItems.length === 1 ? '' : 's'}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-900">
                              {resolvedSupplierName}
                            </td>
                            <td className="py-2 px-3">
                              {tx.type === 'purchase_bill' ? (
                                <span className="px-2 py-0.5 rounded-full text-rose-800 bg-rose-100 font-bold text-[10px] border border-rose-200">
                                  Stock Purchase Bill
                                </span>
                              ) : tx.type === 'payment_made' ? (
                                <span className="px-2 py-0.5 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px] border border-emerald-200">
                                  Payment Made
                                </span>
                              ) : tx.type === 'cheque_bounce_reversal' ? (
                                <span className="px-2 py-0.5 rounded-full text-rose-800 bg-rose-100 font-bold text-[10px] border border-rose-300">
                                  Cheque Bounced (+Payable)
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-indigo-800 bg-indigo-100 font-bold text-[10px] border border-indigo-200">
                                  Debit Note
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-700 font-mono font-semibold rounded text-[10px] uppercase">
                                {tx.paymentMethod ? tx.paymentMethod.replace('_', ' ') : 'Credit'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-slate-700">
                              <div className="font-medium text-slate-800">
                                {tx.itemsSummary || enriched?.itemsSummary || tx.notes || 'Purchased fabric stock'}
                              </div>
                              {tx.notes && (tx.itemsSummary || enriched?.itemsSummary) && (
                                <div className="text-[10px] text-slate-500 italic truncate max-w-[200px]">
                                  {tx.notes}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-bold font-mono text-xs">
                              <span className={tx.type === 'purchase_bill' || tx.type === 'cheque_bounce_reversal' ? 'text-rose-700' : 'text-emerald-700'}>
                                {tx.type === 'purchase_bill' || tx.type === 'cheque_bounce_reversal' ? '-' : '+ '}{currency} {Number(tx.amount || 0).toFixed(2)}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => setSupplierTxToDelete(tx)}
                                title="Delete voucher from database"
                                className="p-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-xs transition-colors border border-rose-200 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                          {isExpanded && canExpand && (
                            <tr className="bg-slate-50">
                              <td colSpan={8} className="p-3 border-t border-slate-200">
                                <div className="bg-white rounded-lg border border-slate-200 p-2.5 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                    <span className="font-bold text-slate-800">
                                      Purchased / Returned Products — Ref #{tx.referenceNumber || tx.id}
                                    </span>
                                    {enriched?.linkedInvoice && (
                                      <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold">
                                        Invoice: {enriched.linkedInvoice.status?.replace(/_/g, ' ').toUpperCase()} • Due: {currency} {Number(enriched.linkedInvoice.balanceDue || 0).toFixed(2)}
                                      </span>
                                    )}
                                  </div>
                                  {lineItems.length > 0 ? (
                                    <div className="overflow-x-auto rounded border border-slate-200">
                                      <table className="w-full text-left text-[11px]">
                                        <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[9.5px]">
                                          <tr>
                                            <th className="py-1.5 px-2">#</th>
                                            <th className="py-1.5 px-2">Product</th>
                                            <th className="py-1.5 px-2">Code / SKU</th>
                                            <th className="py-1.5 px-2 text-right">Qty</th>
                                            <th className="py-1.5 px-2 text-right">Unit Cost</th>
                                            <th className="py-1.5 px-2 text-right">Total Cost</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {lineItems.map((li, idx) => (
                                            <tr key={`${tx.id}-apli-${idx}`}>
                                              <td className="py-1 px-2 font-mono text-slate-400">{idx + 1}</td>
                                              <td className="py-1 px-2 font-semibold text-slate-900">{li.fabricName}</td>
                                              <td className="py-1 px-2 font-mono text-slate-500">{li.fabricCode || '-'}</td>
                                              <td className="py-1 px-2 text-right font-mono">{li.quantity} {li.unit || ''}</td>
                                              <td className="py-1 px-2 text-right font-mono">{currency} {Number(li.unitCost || 0).toFixed(2)}</td>
                                              <td className="py-1 px-2 text-right font-mono font-bold">{currency} {Number(li.totalCost || 0).toFixed(2)}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-slate-600 italic">
                                      {tx.notes || tx.itemsSummary || 'No individual product line items recorded for this voucher.'}
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. CHEQUE MANAGEMENT */}
      {activeTab === 'cheques' && (
        <div className="space-y-2.5">
          {/* Cheque Portfolio KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-2.5">
              <span className="text-[10px] font-bold text-emerald-700 uppercase block">Received Pending</span>
              <span className="font-black font-mono text-sm text-emerald-900">
                {currency} {cheques.filter((c) => c.type === 'received' && !c.isThirdPartyEndorsed && (c.status === 'pending' || c.status === 'deposited')).reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-emerald-600 block">
                {cheques.filter((c) => c.type === 'received' && !c.isThirdPartyEndorsed && (c.status === 'pending' || c.status === 'deposited')).length} in vault
              </span>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
              <span className="text-[10px] font-bold text-amber-700 uppercase block">Issued Pending</span>
              <span className="font-black font-mono text-sm text-amber-900">
                {currency} {cheques.filter((c) => c.type === 'issued' && (c.status === 'pending' || c.status === 'deposited')).reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-amber-600 block">
                {cheques.filter((c) => c.type === 'issued' && (c.status === 'pending' || c.status === 'deposited')).length} own cheques
              </span>
            </div>
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-2.5">
              <span className="text-[10px] font-bold text-indigo-700 uppercase block">3rd-Party Endorsed</span>
              <span className="font-black font-mono text-sm text-indigo-900">
                {currency} {cheques.filter((c) => c.isThirdPartyEndorsed && (c.status === 'pending' || c.status === 'deposited')).reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-indigo-600 block">
                {cheques.filter((c) => c.isThirdPartyEndorsed).length} given to suppliers
              </span>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              <span className="text-[10px] font-bold text-slate-600 uppercase block">Passed / Cleared</span>
              <span className="font-black font-mono text-sm text-slate-900">
                {currency} {cheques.filter((c) => c.status === 'cleared').reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-slate-500 block">
                {cheques.filter((c) => c.status === 'cleared').length} cleared
              </span>
            </div>
            <div className="bg-rose-50/70 border border-rose-200 rounded-lg p-2.5">
              <span className="text-[10px] font-bold text-rose-700 uppercase block">Bounced / Dishonored</span>
              <span className="font-black font-mono text-sm text-rose-900">
                {currency} {cheques.filter((c) => c.status === 'bounced').reduce((s, c) => s + Number(c.amount || 0), 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-rose-600 block">
                {cheques.filter((c) => c.status === 'bounced').length} recalculated
              </span>
            </div>
          </div>

          {/* Reminder Alert Banner */}
          {chequeReminderAlerts.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 text-xs shadow-xs">
              <div className="flex items-center gap-2 font-bold text-amber-900 mb-1.5">
                <Bell className="w-4 h-4 text-amber-700 animate-bounce" />
                <span>Cheque Maturity & Collection Reminders ({chequeReminderAlerts.length} Action Required)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {chequeReminderAlerts.map((chq) => (
                  <div key={chq.id} className="bg-white p-2 rounded border border-amber-200 shadow-2xs flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 font-mono">#{chq.chequeNumber} • {currency} {Number(chq.amount || 0).toFixed(2)}</div>
                      <div className="text-[11px] text-slate-600 truncate max-w-[200px]">
                        {chq.partyName}
                        {chq.isThirdPartyEndorsed && chq.endorsedToSupplierName ? ` ➔ ${chq.endorsedToSupplierName}` : ` (${chq.type})`}
                      </div>
                      <div className="text-[10px] text-amber-700 font-semibold">Reminder: {chq.reminderDate} (Due: {chq.dueDate})</div>
                    </div>
                    <button
                      onClick={() => {
                        setReminderModalCheque(chq);
                        setReminderDateInput(chq.reminderDate || chq.dueDate);
                        setReminderDaysBeforeInput(chq.reminderDaysBefore || 2);
                        setReminderNotesInput(chq.reminderNotes || '');
                      }}
                      className="px-2 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold rounded text-[10px] whitespace-nowrap"
                    >
                      Update
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 text-xs">
              {[
                { id: 'all', label: `All (${cheques.length})` },
                { id: 'received', label: `Received (${cheques.filter((c) => c.type === 'received').length})` },
                { id: 'issued', label: `Issued (${cheques.filter((c) => c.type === 'issued').length})` },
                { id: 'third_party', label: `3rd-Party Endorsed (${cheques.filter((c) => c.isThirdPartyEndorsed).length})` },
                { id: 'pending', label: `Pending (${cheques.filter((c) => c.status === 'pending' || c.status === 'deposited').length})` },
                { id: 'cleared', label: `Cleared (${cheques.filter((c) => c.status === 'cleared').length})` },
                { id: 'bounced', label: `Bounced (${cheques.filter((c) => c.status === 'bounced').length})` },
              ].map((flt) => (
                <button
                  key={flt.id}
                  onClick={() => setChequeFilterType(flt.id as any)}
                  className={`px-2.5 py-1 rounded font-bold transition-colors ${
                    chequeFilterType === flt.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {flt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={chequeSearch}
                  onChange={(e) => setChequeSearch(e.target.value)}
                  placeholder="Cheque #, customer, supplier, bank..."
                  className="pl-7 pr-6 py-1 text-xs border border-slate-300 rounded-md bg-white w-56 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                {chequeSearch && (
                  <button
                    type="button"
                    onClick={() => setChequeSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                onClick={openFreshAddChequeModal}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs flex items-center gap-1 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Register / Distribute Cheque</span>
              </button>
            </div>
          </div>

          {/* Cheques Table */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Cheque & Bank</th>
                    <th className="py-2.5 px-3">Direction / Linked Accounts</th>
                    <th className="py-2.5 px-3">Issue / Due Date</th>
                    <th className="py-2.5 px-3">Accounting Reconciliation</th>
                    <th className="py-2.5 px-3">Reminder</th>
                    <th className="py-2.5 px-3">Amount</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {cheques
                    .filter((c) => {
                      if (chequeFilterType === 'all') return true;
                      if (chequeFilterType === 'received') return c.type === 'received';
                      if (chequeFilterType === 'issued') return c.type === 'issued';
                      if (chequeFilterType === 'third_party') return Boolean(c.isThirdPartyEndorsed);
                      if (chequeFilterType === 'pending') return c.status === 'pending' || c.status === 'deposited';
                      if (chequeFilterType === 'cleared') return c.status === 'cleared';
                      if (chequeFilterType === 'bounced') return c.status === 'bounced';
                      return true;
                    })
                    .filter((c) => {
                      const q = chequeSearch.trim().toLowerCase();
                      if (!q) return true;
                      const hay = `${c.chequeNumber || ''} ${c.partyName || ''} ${c.endorsedToSupplierName || ''} ${c.bankName || ''} ${c.notes || ''} ${c.relatedInvoiceOrPo || ''}`.toLowerCase();
                      return hay.includes(q);
                    })
                    .map((chq) => {
                      const linkedBank = chq.bankAccountId ? bankAccounts.find((b) => b.id === chq.bankAccountId) : undefined;
                      const canEndorse = isChequeAvailableForThirdPartyEndorsement(chq);
                      return (
                        <tr key={chq.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2 px-3">
                            <div className="font-bold font-mono text-slate-900 text-xs">{chq.chequeNumber}</div>
                            <div className="text-[11px] text-slate-500">{chq.bankName}</div>
                            {linkedBank && !chq.isThirdPartyEndorsed && (
                              <div className="text-[10px] text-indigo-700 font-semibold">
                                Vault/Bank: {linkedBank.bankName}
                              </div>
                            )}
                            {chq.relatedInvoiceOrPo && (
                              <div className="text-[10px] text-slate-500 font-mono">Ref: {chq.relatedInvoiceOrPo}</div>
                            )}
                            {chq.notes && <div className="text-[10px] text-slate-400 italic max-w-[200px] truncate" title={chq.notes}>{chq.notes}</div>}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex flex-wrap items-center gap-1 font-semibold text-slate-800">
                              {chq.type === 'received' ? (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold">Received</span>
                              ) : (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-bold">Issued</span>
                              )}
                              {chq.partyType && chq.partyType !== 'other' && (
                                <span className={`text-[9px] uppercase px-1.5 py-0.2 rounded font-bold ${
                                  chq.partyType === 'customer' ? 'bg-sky-100 text-sky-800' : 'bg-purple-100 text-purple-800'
                                }`}>
                                  {chq.partyType}
                                </span>
                              )}
                              <span>{chq.partyName}</span>
                            </div>
                            {chq.isThirdPartyEndorsed && chq.endorsedToSupplierName && (
                              <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800">
                                <ArrowRightLeft className="w-3 h-3 text-indigo-600" />
                                <span>3rd-Party ➔ Supplier: {chq.endorsedToSupplierName}</span>
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">
                            <div>Due: <strong className="text-slate-900">{chq.dueDate}</strong></div>
                            <div className="text-[10px] text-slate-400">Issued: {chq.issueDate}</div>
                            {chq.endorsedDate && (
                              <div className="text-[10px] text-indigo-600">Endorsed: {chq.endorsedDate}</div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-[10px]">
                            <div className="space-y-0.5">
                              {Number(chq.partyAccountDeltaApplied || 0) > 0 ? (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                                  {chq.partyType === 'supplier' ? 'Payable Deducted' : chq.accountingState === 'pos_paid_direct' ? 'POS Settled' : 'Receivable Deducted'}: {currency} {Number(chq.partyAccountDeltaApplied || 0).toFixed(0)}
                                </span>
                              ) : chq.status === 'bounced' ? (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 font-bold">
                                  Bounced • Balance Recalculated
                                </span>
                              ) : chq.partyId ? (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                                  In Account • Deducts on Pass
                                </span>
                              ) : (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                                  Unlinked Walk-in
                                </span>
                              )}

                              {chq.isThirdPartyEndorsed && (
                                <div>
                                  {(chq.endorsedSupplierDeltaApplied || 0) > 0 ? (
                                    <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
                                      Supplier Deducted: {currency} {(chq.endorsedSupplierDeltaApplied || 0).toFixed(0)}
                                    </span>
                                  ) : chq.status === 'bounced' ? (
                                    <span className="inline-block px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                                      Supplier Payable Restored
                                    </span>
                                  ) : (
                                    <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold">
                                      Supplier Pending Clearing
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            {chq.reminderDate ? (
                              <div className="flex items-center gap-1">
                                <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold text-[10px] flex items-center gap-1">
                                  <Bell className="w-2.5 h-2.5" />
                                  {chq.reminderDate}
                                </span>
                                <button
                                  title="Edit reminder setting"
                                  onClick={() => {
                                    setReminderModalCheque(chq);
                                    setReminderDateInput(chq.reminderDate || chq.dueDate);
                                    setReminderDaysBeforeInput(chq.reminderDaysBefore || 2);
                                    setReminderNotesInput(chq.reminderNotes || '');
                                  }}
                                  className="p-1 hover:bg-slate-200 text-slate-500 rounded"
                                >
                                  <Edit className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => {
                                  setReminderModalCheque(chq);
                                  setReminderDateInput(chq.dueDate);
                                  setReminderDaysBeforeInput(2);
                                  setReminderNotesInput('');
                                }}
                                className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded text-[10px] flex items-center gap-1"
                              >
                                <Bell className="w-2.5 h-2.5 text-slate-400" />
                                <span>Set</span>
                              </button>
                            )}
                          </td>
                          <td className="py-2 px-3 font-bold font-mono text-xs text-slate-900">
                            {currency} {Number(chq.amount || 0).toFixed(2)}
                          </td>
                          <td className="py-2 px-3">
                            {chq.status === 'cleared' && (
                              <span className="px-2 py-0.2 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                <CheckCircle2 className="w-3 h-3" /> Passed / Cleared
                              </span>
                            )}
                            {chq.status === 'pending' && (
                              <span className="px-2 py-0.2 rounded-full text-amber-800 bg-amber-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                <Clock className="w-3 h-3" /> Pending
                              </span>
                            )}
                            {chq.status === 'bounced' && (
                              <div>
                                <span className="px-2 py-0.2 rounded-full text-rose-800 bg-rose-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                  <AlertCircle className="w-3 h-3" /> Bounced
                                </span>
                                {chq.bounceReason && (
                                  <span className="text-[9.5px] text-rose-600 block mt-0.5 max-w-[140px] truncate" title={chq.bounceReason}>
                                    {chq.bounceReason}
                                  </span>
                                )}
                              </div>
                            )}
                            {chq.status === 'deposited' && (
                              <span className="px-2 py-0.2 rounded-full text-blue-800 bg-blue-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                <Building2 className="w-3 h-3" /> Deposited
                              </span>
                            )}
                            {chq.status === 'cancelled' && (
                              <span className="px-2 py-0.2 rounded-full text-slate-700 bg-slate-200 font-bold text-[10px] w-fit">
                                Cancelled
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              {canEndorse && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEndorseModalCheque(chq);
                                    setEndorseSupplierId(suppliers[0]?.id || '');
                                    setEndorseDate(new Date().toISOString().slice(0, 10));
                                    setEndorseNotes('');
                                    setEndorseDeductNow(false);
                                    setEndorseError(null);
                                  }}
                                  className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-300 rounded font-bold text-[10px] transition-colors flex items-center gap-1"
                                  title="Distribute / endorse this customer cheque to a supplier (3rd-party cheque)"
                                >
                                  <ArrowRightLeft className="w-2.5 h-2.5" />
                                  <span>Endorse ➔ Supplier</span>
                                </button>
                              )}
                              {chq.status !== 'cleared' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setClearModalCheque(chq);
                                    setClearBankAccountId(chq.bankAccountId || bankAccounts[0]?.id || '');
                                    setClearNotes('');
                                  }}
                                  className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded font-bold text-[10px] transition-colors"
                                >
                                  Pass / Clear
                                </button>
                              )}
                              {chq.status === 'pending' && !chq.isThirdPartyEndorsed && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await updateChequeStatus(chq.id, 'deposited', 'Deposited into clearing house');
                                    if (!res.success) {
                                      setAccountingPrintToast(res.error || 'Unable to deposit cheque.');
                                      setTimeout(() => setAccountingPrintToast(null), 4000);
                                    }
                                  }}
                                  className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-300 rounded font-bold text-[10px] transition-colors"
                                >
                                  Deposit
                                </button>
                              )}
                              {chq.status !== 'bounced' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBounceModalCheque(chq);
                                    setBounceReason('Insufficient Balance / Dishonored');
                                  }}
                                  className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded font-bold text-[10px] transition-colors"
                                >
                                  Bounce
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setChequeToDelete(chq)}
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                title="Delete Cheque Record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. CASH FLOW REGISTER (FROM - TO ROUTING) */}
      {activeTab === 'cashflow' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
            <div>
              <span className="text-[10px] text-slate-500 uppercase tracking-wider block font-bold">
                Physical Cash Drawer Float ({operationalLocation.name})
              </span>
              <span className="text-xl font-bold font-mono text-emerald-700">
                {currency} {Number(getRegisterBalance(operationalLocation.id) || 0).toFixed(2)}
              </span>
              <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                {isGlobalLocation && (
                  <span>All Branches Combined Cash: <strong className="font-mono text-slate-700">{currency} {Number(financialSummary.totalCashInAllRegisters || 0).toFixed(2)}</strong></span>
                )}
                {(() => {
                  const openShift = shifts.find((s) => s.locationId === operationalLocation.id && s.status === 'open');
                  if (!openShift) return <span>• No active POS shift open (starts at {currency} 0.00)</span>;
                  return (
                    <span>
                      • Active Shift Opening Float: <strong className="font-mono text-indigo-700">{currency} {Number(openShift.openingFloat || 0).toFixed(2)}</strong> ({openShift.counterName})
                    </span>
                  );
                })()}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {cashTransactions.length > 0 &&
                (currentUser?.role === 'super_admin' ||
                  currentUser?.role === 'branch_admin' ||
                  currentUser?.role === 'store_manager') && (
                  <button
                    type="button"
                    onClick={() => setShowClearCashConfirmModal(true)}
                    className="px-2.5 py-1.5 border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold rounded-md text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Cash Ledger</span>
                  </button>
                )}
              <button
                type="button"
                onClick={() => {
                  setCashTxError(null);
                  setNewCashTx({
                    type: 'cash_out',
                    category: 'petty_cash',
                    categoryOption: 'Tea, Coffee & Staff Refreshments',
                    amount: 0,
                    description: '',
                    handledBy: 'Cashier / Supervisor',
                    fromType: 'cash_drawer',
                    fromDetails: 'POS Drawer',
                    toType: 'expense',
                    toDetails: '',
                    bankAccountId: '',
                    customerId: '',
                    supplierId: '',
                    locationId: operationalLocation.id,
                    applyLedgerCalculation: true,
                  });
                  setShowAddCashTxModal(true);
                }}
                className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Cash Entry (From ➔ To)</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Flow Type</th>
                    <th className="py-2.5 px-3">Route (From ➔ To)</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Description</th>
                    <th className="py-2.5 px-3">Handled By</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {cashTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">{tx.date}</td>
                      <td className="py-2 px-3">
                        {tx.type === 'cash_in' ? (
                          <span className="px-2 py-0.2 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                            <ArrowDownRight className="w-3 h-3" /> Cash In (+)
                          </span>
                        ) : (
                          <span className="px-2 py-0.2 rounded-full text-rose-800 bg-rose-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                            <ArrowUpRight className="w-3 h-3" /> Cash Out (-)
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1 text-[11px] font-medium">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 font-bold text-[10px] text-slate-800 truncate max-w-[120px]" title={getPartyLabel(tx.fromType, tx.fromDetails, tx.type === 'cash_in' ? 'Customer' : 'Cash Drawer')}>
                            {getPartyLabel(tx.fromType, tx.fromDetails, tx.type === 'cash_in' ? 'Customer' : 'Cash Drawer')}
                          </span>
                          <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 font-bold text-[10px] text-slate-800 truncate max-w-[120px]" title={getPartyLabel(tx.toType, tx.toDetails, tx.type === 'cash_in' ? 'Cash Drawer' : 'Payee / Expense')}>
                            {getPartyLabel(tx.toType, tx.toDetails, tx.type === 'cash_in' ? 'Cash Drawer' : 'Payee / Expense')}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3 font-semibold text-slate-700 uppercase text-[10px]">
                        {(tx.category || '').replace('_', ' ')}
                      </td>
                      <td className="py-2 px-3 text-slate-800">{tx.description}</td>
                      <td className="py-2 px-3 text-slate-500 text-[11px]">{tx.handledBy}</td>
                      <td className="py-2 px-3 text-right font-bold font-mono text-xs">
                        <span className={tx.type === 'cash_in' ? 'text-emerald-700' : 'text-rose-700'}>
                          {tx.type === 'cash_in' ? '+ ' : '- '}{currency} {Number(tx.amount || 0).toFixed(2)}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setCashTxToDelete(tx)}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                          title="Delete Cash Register Entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. EXPENSE MANAGEMENT (WITH FILTERING, TOP & LOW SORTING) */}
      {activeTab === 'expenses' && (
        <div className="space-y-3">
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider block font-bold">Total Expenses</span>
              <span className="text-xl font-bold font-mono text-rose-700">
                {currency} {filteredExpenses.reduce((s, e) => s + Number(e.amount || 0), 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">{filteredExpenses.length} records</span>
            </div>
            <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider block font-bold">Top Single Expense</span>
              <span className="text-xl font-bold font-mono text-slate-900">
                {currency} {(filteredExpenses.length ? Math.max(...filteredExpenses.map((e) => Number(e.amount || 0))) : 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-indigo-600 font-semibold block mt-0.5">Highest outflow</span>
            </div>
            <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider block font-bold">Lowest Expense</span>
              <span className="text-xl font-bold font-mono text-slate-900">
                {currency} {(filteredExpenses.length ? Math.min(...filteredExpenses.map((e) => Number(e.amount || 0))) : 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-emerald-600 font-semibold block mt-0.5">Lowest outflow</span>
            </div>
            <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
              <span className="text-[10px] text-slate-500 uppercase tracking-wider block font-bold">Average Outflow</span>
              <span className="text-xl font-bold font-mono text-slate-900">
                {currency} {(filteredExpenses.length ? filteredExpenses.reduce((s, e) => s + Number(e.amount || 0), 0) / filteredExpenses.length : 0).toFixed(2)}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">Per expense entry</span>
            </div>
          </div>

          {/* Filtering & Sorting Controls Bar */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Sort selector: TOP, LOW, NEWEST, OLDEST */}
              <div className="flex items-center gap-1 text-xs">
                <span className="text-[11px] font-bold text-slate-500 uppercase mr-1 flex items-center gap-1">
                  <ArrowUpDown className="w-3 h-3 text-slate-400" /> Sort:
                </span>
                <button
                  onClick={() => setExpenseSortOrder('top')}
                  className={`px-2.5 py-1 rounded font-bold transition-colors flex items-center gap-1 text-xs ${
                    expenseSortOrder === 'top' ? 'bg-rose-600 text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <SortDesc className="w-3 h-3" /> Top Expenses (Highest)
                </button>
                <button
                  onClick={() => setExpenseSortOrder('low')}
                  className={`px-2.5 py-1 rounded font-bold transition-colors flex items-center gap-1 text-xs ${
                    expenseSortOrder === 'low' ? 'bg-emerald-700 text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <SortAsc className="w-3 h-3" /> Low Expenses (Lowest)
                </button>
                <button
                  onClick={() => setExpenseSortOrder('newest')}
                  className={`px-2.5 py-1 rounded font-bold transition-colors text-xs ${
                    expenseSortOrder === 'newest' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Newest
                </button>
                <button
                  onClick={() => setExpenseSortOrder('oldest')}
                  className={`px-2.5 py-1 rounded font-bold transition-colors text-xs ${
                    expenseSortOrder === 'oldest' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Oldest
                </button>
              </div>

              {/* Action Button */}
              <button
                onClick={() => {
                  setCashTxError(null);
                  setNewCashTx({
                    type: 'cash_out',
                    category: 'expense',
                    categoryOption: 'Store Electricity & Commercial Power Bill',
                    amount: 0,
                    description: '',
                    handledBy: 'Store Supervisor',
                    fromType: 'cash_drawer',
                    fromDetails: 'Cash Drawer',
                    toType: 'expense',
                    toDetails: '',
                    bankAccountId: '',
                    customerId: '',
                    supplierId: '',
                    locationId: operationalLocation.id,
                    applyLedgerCalculation: true,
                  });
                  setShowAddCashTxModal(true);
                }}
                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-md text-xs flex items-center gap-1 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record New Expense</span>
              </button>
            </div>

            {/* Advanced Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
                <input
                  type="text"
                  placeholder="Search description, payee..."
                  value={expenseSearch}
                  onChange={(e) => setExpenseSearch(e.target.value)}
                  className="w-full pl-7 pr-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-800 text-xs"
                />
              </div>

              <div>
                <select
                  value={expenseCategoryFilter}
                  onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-800 text-xs"
                >
                  <option value="all">All Categories</option>
                  <option value="petty_cash">Petty Cash (Tea, Refreshments)</option>
                  <option value="expense">Maintenance & Utilities</option>
                  <option value="supplier_payment">Supplier Settlement</option>
                  <option value="bank_deposit">Bank Deposit</option>
                </select>
              </div>

              <div>
                <select
                  value={expenseLocationFilter}
                  disabled={!isGlobalLocation}
                  onChange={(e) => setExpenseLocationFilter(e.target.value)}
                  className={`w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-800 text-xs ${
                    !isGlobalLocation ? 'cursor-not-allowed opacity-85' : ''
                  }`}
                >
                  {isGlobalLocation && <option value="all">All Locations</option>}
                  {(isGlobalLocation ? locations : [operationalLocation]).map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1">
                <input
                  type="date"
                  placeholder="From"
                  value={expenseStartDate}
                  onChange={(e) => setExpenseStartDate(e.target.value)}
                  className="w-full px-1.5 py-1 bg-slate-50 border border-slate-300 rounded text-slate-800 text-[11px]"
                />
                <span className="text-slate-400 text-xs">-</span>
                <input
                  type="date"
                  placeholder="To"
                  value={expenseEndDate}
                  onChange={(e) => setExpenseEndDate(e.target.value)}
                  className="w-full px-1.5 py-1 bg-slate-50 border border-slate-300 rounded text-slate-800 text-[11px]"
                />
              </div>

              <div className="flex items-center gap-1">
                <input
                  type="number"
                  placeholder={`Min ${currency}`}
                  value={expenseMinAmount}
                  onChange={(e) => setExpenseMinAmount(e.target.value)}
                  className="w-full px-1.5 py-1 bg-slate-50 border border-slate-300 rounded text-slate-800 text-[11px]"
                />
                <span className="text-slate-400 text-xs">-</span>
                <input
                  type="number"
                  placeholder={`Max ${currency}`}
                  value={expenseMaxAmount}
                  onChange={(e) => setExpenseMaxAmount(e.target.value)}
                  className="w-full px-1.5 py-1 bg-slate-50 border border-slate-300 rounded text-slate-800 text-[11px]"
                />
              </div>
            </div>
          </div>

          {/* Expenses List Table */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Paid From ➔ To</th>
                    <th className="py-2.5 px-3">Description / Payee</th>
                    <th className="py-2.5 px-3">Handled By</th>
                    <th className="py-2.5 px-3 text-right">Amount ({currency})</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No expenses match the current filters.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600">{exp.date}</td>
                        <td className="py-2 px-3">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px] uppercase">
                            {exp.category.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1 text-[11px]">
                            <span className="font-semibold text-slate-700">
                              {getPartyLabel(exp.fromType, exp.fromDetails, 'Cash Drawer')}
                            </span>
                            <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-semibold text-rose-700">
                              {getPartyLabel(exp.toType, exp.toDetails, 'Store Payee')}
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-slate-900 font-medium">{exp.description}</td>
                        <td className="py-2 px-3 text-slate-500 text-[11px]">{exp.handledBy}</td>
                        <td className="py-2 px-3 text-right font-bold font-mono text-xs text-rose-600">
                          -{currency} {Number(exp.amount || 0).toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setCashTxToDelete(exp)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                            title="Delete Expense Record"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. HAND EXCHANGES (INFORMAL ADVANCES & PARTNER FLOATS) */}
      {activeTab === 'handexchange' && (
        <div className="space-y-2.5">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div>
              <h3 className="font-bold text-slate-900 text-xs flex items-center gap-1.5 uppercase tracking-wider">
                <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600" />
                Textile Hand Exchanges & Cash Advances
              </h3>
              <p className="text-slate-500 text-[11px] mt-0.5">
                Tracks informal cash advances given to Master Weavers & Dyeing Units, or emergency change float taken from partner merchants.
              </p>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setHandExchangeFilter('all')}
                className={`px-2.5 py-1 rounded font-bold transition-colors ${
                  handExchangeFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-300'
                }`}
              >
                All
              </button>
              <button
                onClick={() => setHandExchangeFilter('given')}
                className={`px-2.5 py-1 rounded font-bold transition-colors ${
                  handExchangeFilter === 'given' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-300'
                }`}
              >
                Given (Lent)
              </button>
              <button
                onClick={() => setHandExchangeFilter('taken')}
                className={`px-2.5 py-1 rounded font-bold transition-colors ${
                  handExchangeFilter === 'taken' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 border border-slate-300'
                }`}
              >
                Taken (Float)
              </button>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Party & Purpose</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Expected Date</th>
                    <th className="py-2.5 px-3">Amount</th>
                    <th className="py-2.5 px-3">Settled</th>
                    <th className="py-2.5 px-3">Remaining</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {handExchanges
                    .filter((h) => handExchangeFilter === 'all' || h.direction === handExchangeFilter)
                    .map((item) => {
                      const remaining = Math.max(0, Number(item.amount || 0) - Number(item.settledAmount || 0));

                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900 text-xs">{item.partyName}</div>
                            <div className="text-[11px] text-slate-500">{item.purpose}</div>
                            {item.settlementNotes && (
                              <div className="text-[10px] text-slate-400 italic mt-0.5">"{item.settlementNotes}"</div>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            {item.direction === 'given' ? (
                              <span className="px-2 py-0.2 rounded bg-purple-100 text-purple-800 font-bold text-[10px]">
                                Lent
                              </span>
                            ) : (
                              <span className="px-2 py-0.2 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
                                Float
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">{item.expectedReturnDate}</td>
                          <td className="py-2 px-3 font-bold font-mono text-slate-900">{currency} {Number(item.amount || 0).toFixed(2)}</td>
                          <td className="py-2 px-3 text-emerald-700 font-mono font-semibold">{currency} {Number(item.settledAmount || 0).toFixed(2)}</td>
                          <td className="py-2 px-3 font-bold font-mono text-rose-600">{currency} {Number(remaining || 0).toFixed(2)}</td>
                          <td className="py-2 px-3">
                            {item.status === 'settled' && (
                              <span className="px-2 py-0.2 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px]">
                                Settled
                              </span>
                            )}
                            {item.status === 'partially_settled' && (
                              <span className="px-2 py-0.2 rounded-full text-amber-800 bg-amber-100 font-bold text-[10px]">
                                Partial
                              </span>
                            )}
                            {item.status === 'open' && (
                              <span className="px-2 py-0.2 rounded-full text-slate-800 bg-slate-100 font-bold text-[10px]">
                                Open
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {item.status !== 'settled' && (
                                <button
                                  onClick={() => {
                                    setSettleError(null);
                                    setSelectedHandExchange(item);
                                    setSettleAmount(remaining);
                                    setShowSettleModal(true);
                                  }}
                                  className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 shadow-xs"
                                >
                                  <DollarSign className="w-3 h-3" />
                                  Settle
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setHandExchangeToDelete(item)}
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                title="Delete Hand Exchange Entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. INTEGRATED FINANCIAL REPORTS */}
      {activeTab === 'reports' && (() => {
        const isDesktopOffline = typeof window !== 'undefined' && Boolean((window as any).desktopApi?.isDesktop);
        const activeDbProvider = getActiveDatabaseProvider();
        const dbBannerTitle =
          isDesktopOffline || activeDbProvider === 'sqlite'
            ? 'Offline SQLite Engine Financial Statements'
            : activeDbProvider === 'mysql'
              ? 'MySQL Enterprise Financial Statements'
              : activeDbProvider === 'postgresql'
                ? 'PostgreSQL Financial Statements'
                : 'Cloud Firestore Financial Statements';
        const taxScheduleForExport = aggregateAuthoritativeTaxSchedule(
          sales,
          returns,
          isGlobalLocation ? 'all' : currentLocation.id
        );

        const handleExportStatementsCsv = () => {
          const lines: string[] = [
            buildCsvRow(['RAZT Financial Statements', storeSettings?.storeName || 'RAZT POS & ERP', new Date().toISOString().slice(0, 10)]),
            buildCsvRow(['Database Engine', dbBannerTitle, 'Scope', isGlobalLocation ? 'Global (All Branches)' : currentLocation.name]),
            '',
            buildCsvRow(['PROFIT & LOSS STATEMENT', 'Amount (' + currency + ')']),
            buildCsvRow(['Gross Sales (Before Discounts & Returns)', Number(financialSummary.grossSales || 0).toFixed(2)]),
            buildCsvRow(['Less: Discounts & Loyalty Redemptions', (-Number(financialSummary.totalDiscounts || 0)).toFixed(2)]),
            buildCsvRow(['Less: Product Returns & Credit Adjustments', (-Number(financialSummary.totalReturns || 0)).toFixed(2)]),
            buildCsvRow(['Net Sales Revenue (Excl. Tax)', Number(financialSummary.totalSalesRevenue || 0).toFixed(2)]),
            buildCsvRow(['Sales Tax Collected (Remitted Separately)', Number(financialSummary.totalTaxCollected || 0).toFixed(2)]),
            buildCsvRow(['Less: Net Cost of Goods Sold (COGS)', (-Number(financialSummary.estimatedCOGS || 0)).toFixed(2)]),
            buildCsvRow(['Gross Profit', Number(financialSummary.grossProfit || 0).toFixed(2)]),
            buildCsvRow(['Less: Operating & Petty Store Expenses', (-Number(financialSummary.operatingExpenses || 0)).toFixed(2)]),
            buildCsvRow(['NET OPERATING PROFIT', Number(financialSummary.netProfit || 0).toFixed(2)]),
            '',
            buildCsvRow(['CONSOLIDATED BALANCE SHEET', 'Amount (' + currency + ')']),
            buildCsvRow(['Asset: Cash in Register & Petty Drawer', Number(financialSummary.cashInRegister || 0).toFixed(2)]),
            buildCsvRow(['Asset: Bank Balances', Number(financialSummary.totalBankLiquidity || 0).toFixed(2)]),
            buildCsvRow(['Asset: Cheques in Hand (Pending)', Number(financialSummary.totalChequesInHand || 0).toFixed(2)]),
            buildCsvRow(['Asset: Accounts Receivable', Number(financialSummary.totalReceivables || 0).toFixed(2)]),
            buildCsvRow(['Asset: Hand Exchanges Lent', Number(financialSummary.handExchangeLentOutstanding || 0).toFixed(2)]),
            buildCsvRow(['Asset: Inventory Asset (Cost Valuation)', Number(financialSummary.inventoryAssetValue || 0).toFixed(2)]),
            buildCsvRow(['TOTAL ASSETS', Number(financialSummary.totalAssets || 0).toFixed(2)]),
            buildCsvRow(['Liability: Accounts Payable (Suppliers)', Number(financialSummary.totalSupplierPayables || 0).toFixed(2)]),
            buildCsvRow(['Liability: Cheques Issued (Pending)', Number(financialSummary.totalChequesIssued || 0).toFixed(2)]),
            buildCsvRow(['Liability: Hand Exchanges Borrowed', Number(financialSummary.handExchangeBorrowedOutstanding || 0).toFixed(2)]),
            buildCsvRow(['TOTAL LIABILITIES', Number(financialSummary.totalLiabilities || 0).toFixed(2)]),
            buildCsvRow(['NET EQUITY (Capital)', Number(financialSummary.netOwnerEquity || 0).toFixed(2)]),
            '',
            buildCsvRow(['AUTHORITATIVE TAX & GST / VAT SCHEDULE', 'Taxable Base', 'Tax Amount', 'Net Tax Due']),
            ...taxScheduleForExport.slabs.map((slab) =>
              buildCsvRow([
                slab.label || `GST ${slab.taxRate}%`,
                Number(slab.taxableAmount || 0).toFixed(2),
                Number(slab.taxAmount || 0).toFixed(2),
                Number(slab.taxAmount || 0).toFixed(2),
              ])
            ),
            buildCsvRow([
              'Net Authoritative Tax Liability (After Return Reversals)',
              Number(taxScheduleForExport.totalTaxableAmount || 0).toFixed(2),
              Number(taxScheduleForExport.totalOutputTax || 0).toFixed(2),
              Number(taxScheduleForExport.netTaxLiabilityToRemit || 0).toFixed(2),
            ]),
          ];
          downloadCsvFile(`Financial_Statements_${new Date().toISOString().slice(0, 10)}.csv`, lines);
        };

        const handlePrintStatements = () => {
          const paperProfile = resolveDocumentPaperProfile(storeSettings, 'reports', operationalLocation);
          const adaptiveCss = buildAdaptiveDocumentCss(paperProfile);
          const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Financial Statements — ${escapeHtml(storeSettings?.storeName || 'RAZT')}</title>
  <style>${adaptiveCss}
    body { font-family: Inter, system-ui, sans-serif; color: #0f172a; padding: 16px; }
    h1 { font-size: 16px; margin: 0 0 4px; text-transform: uppercase; letter-spacing: 0.04em; }
    .meta { font-size: 11px; color: #475569; margin-bottom: 14px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 12px; }
    .card h2 { font-size: 12px; text-transform: uppercase; margin: 0 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    td { padding: 4px 2px; border-bottom: 1px solid #f1f5f9; }
    td.num { text-align: right; font-family: monospace; font-weight: 600; }
    tr.total td { border-top: 1px solid #0f172a; font-weight: 700; padding-top: 6px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(storeSettings?.storeName || 'RAZT POS & ERP')} — Financial Statements</h1>
  <div class="meta">${escapeHtml(dbBannerTitle)} · Scope: ${escapeHtml(isGlobalLocation ? 'Global (All Branches)' : currentLocation.name)} · Generated: ${escapeHtml(new Date().toLocaleString())}</div>
  <div class="grid">
    <div class="card">
      <h2>Profit &amp; Loss Statement</h2>
      <table>
        <tr><td>Gross Sales</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.grossSales || 0).toFixed(2)}</td></tr>
        <tr><td>Less: Discounts</td><td class="num">-${escapeHtml(currency)} ${Number(financialSummary.totalDiscounts || 0).toFixed(2)}</td></tr>
        <tr><td>Less: Returns</td><td class="num">-${escapeHtml(currency)} ${Number(financialSummary.totalReturns || 0).toFixed(2)}</td></tr>
        <tr class="total"><td>Net Sales Revenue (Excl. Tax)</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalSalesRevenue || 0).toFixed(2)}</td></tr>
        <tr><td>Sales Tax Collected</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalTaxCollected || 0).toFixed(2)}</td></tr>
        <tr><td>Less: Net COGS</td><td class="num">-${escapeHtml(currency)} ${Number(financialSummary.estimatedCOGS || 0).toFixed(2)}</td></tr>
        <tr class="total"><td>Gross Profit</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.grossProfit || 0).toFixed(2)}</td></tr>
        <tr><td>Less: Operating Expenses</td><td class="num">-${escapeHtml(currency)} ${Number(financialSummary.operatingExpenses || 0).toFixed(2)}</td></tr>
        <tr class="total"><td>NET OPERATING PROFIT</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.netProfit || 0).toFixed(2)}</td></tr>
      </table>
    </div>
    <div class="card">
      <h2>Consolidated Balance Sheet</h2>
      <table>
        <tr><td>Cash in Register &amp; Petty Drawer</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.cashInRegister || 0).toFixed(2)}</td></tr>
        <tr><td>Bank Balances</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalBankLiquidity || 0).toFixed(2)}</td></tr>
        <tr><td>Cheques in Hand (Pending)</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalChequesInHand || 0).toFixed(2)}</td></tr>
        <tr><td>Accounts Receivable</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalReceivables || 0).toFixed(2)}</td></tr>
        <tr><td>Hand Exchanges Lent</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.handExchangeLentOutstanding || 0).toFixed(2)}</td></tr>
        <tr><td>Inventory Asset (Cost)</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.inventoryAssetValue || 0).toFixed(2)}</td></tr>
        <tr class="total"><td>TOTAL ASSETS</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalAssets || 0).toFixed(2)}</td></tr>
        <tr><td>Accounts Payable (Suppliers)</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalSupplierPayables || 0).toFixed(2)}</td></tr>
        <tr><td>Cheques Issued (Pending)</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalChequesIssued || 0).toFixed(2)}</td></tr>
        <tr><td>Hand Exchanges Borrowed</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.handExchangeBorrowedOutstanding || 0).toFixed(2)}</td></tr>
        <tr class="total"><td>TOTAL LIABILITIES</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.totalLiabilities || 0).toFixed(2)}</td></tr>
        <tr class="total"><td>NET EQUITY (Capital)</td><td class="num">${escapeHtml(currency)} ${Number(financialSummary.netOwnerEquity || 0).toFixed(2)}</td></tr>
      </table>
    </div>
  </div>
</body>
</html>`;
          printHtmlDocument(html, `Financial_Statements_${new Date().toISOString().slice(0, 10)}`);
        };

        return (
        <div className="space-y-3">
          {/* Database Ledger Sync Banner */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5 text-indigo-600" />
                <span>{dbBannerTitle}</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                P&amp;L, Balance Sheet, and GST returns calculate dynamically from verified persistent database transactions.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md font-bold text-[11px] flex items-center gap-1">
                <Cloud className="w-3.5 h-3.5 text-emerald-600" />
                <span>Live DB Connected</span>
              </span>
              <span className="px-2 py-1 bg-slate-100 text-slate-700 rounded-md font-mono text-[11px]">
                {sales.length} Sales | {supplierTransactions.length} Purchases | {cashTransactions.length} Expenses
              </span>
              <button
                type="button"
                onClick={handleExportStatementsCsv}
                className="px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-md font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Statements CSV</span>
              </button>
              <button
                type="button"
                onClick={handlePrintStatements}
                className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Statements</span>
              </button>
            </div>
          </div>

          {/* Clean baseline notice when database is fresh with no transactions */}
          {sales.length === 0 && supplierTransactions.length === 0 && cashTransactions.length === 0 && (
            <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2.5 shadow-2xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                System database is clear and ready. All accounting ledgers and statutory tax schedules start at clean baseline ({currency} 0.00). Transactions recorded via POS, Purchases, or Cash Register will dynamically update these reports in real time.
              </span>
            </div>
          )}

          {/* Row 1: Profit & Loss Statement and Balance Sheet */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {/* Profit & Loss Card */}
            <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">PROFIT &amp; LOSS STATEMENT</h3>
                  <p className="text-[11px] text-slate-500">Accrual basis accounting for current period</p>
                </div>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>

              <div className="space-y-1.5 text-xs divide-y divide-slate-100">
                <div className="flex justify-between py-1">
                  <span className="font-semibold text-slate-700">Gross Sales (Before Discounts &amp; Returns)</span>
                  <span className="font-bold font-mono text-slate-900">{currency} {Number(financialSummary.grossSales || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-1 text-rose-600 font-mono">
                  <span>Less: Discounts &amp; Loyalty Redemptions</span>
                  <span>-{currency} {Number(financialSummary.totalDiscounts || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-1 text-amber-700 font-mono">
                  <span>Less: Product Returns &amp; Credit Adjustments</span>
                  <span>-{currency} {Number(financialSummary.totalReturns || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-1.5 font-bold bg-slate-50 px-2 rounded font-mono text-slate-900">
                  <span>Net Sales Revenue (Excl. Tax)</span>
                  <span>{currency} {Number(financialSummary.totalSalesRevenue || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-1 text-slate-500 font-mono">
                  <span>Sales Tax Collected (Remitted Separately)</span>
                  <span>{currency} {Number(financialSummary.totalTaxCollected || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-1 text-slate-700 font-medium font-mono">
                  <span>
                    Less: Net Cost of Goods Sold (COGS)
                    {Number(financialSummary.returnedCogs || 0) > 0 && (
                      <span className="text-[10px] text-emerald-700 ml-1">
                        (Reversed {currency}{Number(financialSummary.returnedCogs || 0).toFixed(2)} returned stock)
                      </span>
                    )}
                  </span>
                  <span>-{currency} {Number(financialSummary.estimatedCOGS || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-1.5 border-t border-slate-200 font-bold bg-slate-50 px-2 rounded font-mono">
                  <span>Gross Profit</span>
                  <span className="text-slate-900">{currency} {Number(financialSummary.grossProfit || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-1 text-slate-600 font-mono">
                  <span>Less: Operating &amp; Petty Store Expenses</span>
                  <span>-{currency} {Number(financialSummary.operatingExpenses || 0).toFixed(2)}</span>
                </div>

                <div className="flex justify-between py-2 border-t border-slate-900 font-bold text-sm text-emerald-700 bg-emerald-50/60 px-2 rounded font-mono">
                  <span>NET OPERATING PROFIT</span>
                  <span>{currency} {Number(financialSummary.netProfit || 0).toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Balance Sheet Card */}
            <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">CONSOLIDATED BALANCE SHEET</h3>
                  <p className="text-[11px] text-slate-500">Assets, Liabilities &amp; Capital position</p>
                </div>
                <Building2 className="w-4 h-4 text-blue-600" />
              </div>

              <div className="space-y-2.5 text-xs">
                {/* Assets */}
                <div className="space-y-1">
                  <span className="font-bold text-slate-800 uppercase tracking-wider block text-[10px] text-emerald-800">
                    Current Assets
                  </span>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Cash in Register &amp; Petty Drawer</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.cashInRegister || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Cheques in Hand (Pending)</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.totalChequesInHand || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Accounts Receivable</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.totalReceivables || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Hand Exchanges Lent</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.handExchangeLentOutstanding || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Inventory Asset (Cost Valuation)</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.inventoryAssetValue || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-800 pt-1 border-t border-slate-200 font-mono">
                    <span>TOTAL ASSETS</span>
                    <span>{currency} {Number(financialSummary.totalAssets || 0).toFixed(2)}</span>
                  </div>
                </div>

                {/* Liabilities */}
                <div className="space-y-1 pt-1.5 border-t border-slate-200">
                  <span className="font-bold text-slate-800 uppercase tracking-wider block text-[10px] text-rose-800">
                    Liabilities
                  </span>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Accounts Payable (Suppliers)</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.totalSupplierPayables || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Cheques Issued (Pending)</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.totalChequesIssued || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 pl-2 font-mono text-[11px]">
                    <span>Hand Exchanges Borrowed</span>
                    <span className="font-semibold text-slate-900">{currency} {Number(financialSummary.handExchangeBorrowedOutstanding || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-rose-800 pt-1 border-t border-slate-200 font-mono">
                    <span>TOTAL LIABILITIES</span>
                    <span>{currency} {Number(financialSummary.totalLiabilities || 0).toFixed(2)}</span>
                  </div>
                </div>

                {/* Equity */}
                <div className="flex justify-between py-1.5 border-t-2 border-slate-900 font-bold text-xs text-blue-700 bg-blue-50/60 px-2 rounded font-mono">
                  <span>NET EQUITY (Capital)</span>
                  <span>{currency} {Number(financialSummary.netOwnerEquity || 0).toFixed(2)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Row 2: Authoritative Line-Level Tax Schedule (Replaces hardcoded 45%/55% split) */}
          {(() => {
            const taxSchedule = aggregateAuthoritativeTaxSchedule(
              sales,
              returns,
              isGlobalLocation ? 'all' : currentLocation.id
            );
            return (
              <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <div>
                    <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">AUTHORITATIVE TAX &amp; GST / VAT SCHEDULE</h3>
                    <p className="text-[11px] text-slate-500">Aggregated directly from persisted POS invoice taxBreakdown &amp; return tax adjustments</p>
                  </div>
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  {taxSchedule.slabs.length === 0 ? (
                    <div className="md:col-span-2 bg-slate-50 p-3 rounded-lg border border-slate-200 text-slate-500 flex items-center">
                      No taxable line items recorded yet for the active branch filter.
                    </div>
                  ) : (
                    taxSchedule.slabs.map((slab) => (
                      <div key={slab.taxRate} className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                        <span className="text-slate-500 block mb-1 text-[11px] font-medium">
                          {slab.label} ({slab.transactionCount} lines)
                        </span>
                        <span className="text-lg font-bold font-mono text-slate-900">
                          {currency} {slab.taxableAmount.toFixed(2)}
                        </span>
                        <div className="text-[11px] font-mono text-slate-600 mt-1.5 space-y-0.5">
                          <div>Total Output Tax: {currency} {slab.taxAmount.toFixed(2)}</div>
                          <div>CGST ({(slab.taxRate / 2).toFixed(2)}%): {currency} {slab.cgstAmount.toFixed(2)}</div>
                          <div>SGST ({(slab.taxRate / 2).toFixed(2)}%): {currency} {slab.sgstAmount.toFixed(2)}</div>
                        </div>
                      </div>
                    ))
                  )}

                  <div className="bg-indigo-50/70 p-2.5 rounded-lg border border-indigo-200">
                    <span className="text-indigo-800 font-bold block mb-1 text-[11px]">Authoritative Net Tax Liability</span>
                    <span className="text-xl font-bold font-mono text-indigo-900">
                      {currency} {taxSchedule.netTaxLiabilityToRemit.toFixed(2)}
                    </span>
                    <div className="text-[10px] font-mono text-indigo-700 mt-1 space-y-0.5">
                      <div>Taxable Turnover: {currency} {taxSchedule.totalTaxableAmount.toFixed(2)}</div>
                      {taxSchedule.totalReturnTaxAdjustment > 0 && (
                        <div>Return Reversals: -{currency} {taxSchedule.totalReturnTaxAdjustment.toFixed(2)}</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
        );
      })()}

      {/* 6. GENERAL LEDGER, COA, TRIAL BALANCE, FISCAL PERIODS & SUBLEDGER RECONCILIATION */}
      {activeTab === 'gl' && (() => {
        const branchScope = isGlobalLocation ? 'all' : currentLocation.id;
        const tbRows = getTrialBalanceReport(branchScope);
        const glPnl = getGlIncomeStatement(undefined, undefined, branchScope);
        const glBs = getGlBalanceSheet(undefined, branchScope);
        const arApRecon = reconcileArApWithGl();
        const totalTbDebit = tbRows.reduce((s, r) => s + r.totalDebit, 0);
        const totalTbCredit = tbRows.reduce((s, r) => s + r.totalCredit, 0);

        return (
          <div className="space-y-4">
            {glActionNotice && (
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-900 font-semibold flex items-center justify-between">
                <span>{glActionNotice}</span>
                <button onClick={() => setGlActionNotice(null)} className="text-indigo-600 hover:text-indigo-900">✕</button>
              </div>
            )}

            {/* AR/AP Subledger Control Reconciliation & Fiscal Periods */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h3 className="font-bold text-slate-900 uppercase tracking-wider">AR &amp; AP Subledger → GL Control Reconciliation</h3>
                  <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                    arApRecon.arReconciled && arApRecon.apReconciled
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}>
                    {arApRecon.arReconciled && arApRecon.apReconciled ? 'RECONCILED' : 'VARIANCE DETECTED'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 font-mono">
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200 space-y-1">
                    <div className="font-sans font-bold text-slate-700">Accounts Receivable (1120)</div>
                    <div>GL Control: <strong>{currency} {arApRecon.arGlControlBalance.toFixed(2)}</strong></div>
                    <div>Customer Subledger: <strong>{currency} {arApRecon.arSubledgerBalance.toFixed(2)}</strong></div>
                    <div className={arApRecon.arReconciled ? 'text-emerald-700' : 'text-rose-600'}>
                      Diff: {currency} {arApRecon.arVariance.toFixed(2)}
                    </div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200 space-y-1">
                    <div className="font-sans font-bold text-slate-700">Accounts Payable (2100)</div>
                    <div>GL Control: <strong>{currency} {arApRecon.apGlControlBalance.toFixed(2)}</strong></div>
                    <div>Supplier Subledger: <strong>{currency} {arApRecon.apSubledgerBalance.toFixed(2)}</strong></div>
                    <div className={arApRecon.apReconciled ? 'text-emerald-700' : 'text-rose-600'}>
                      Diff: {currency} {arApRecon.apVariance.toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h3 className="font-bold text-slate-900 uppercase tracking-wider">Fiscal Periods &amp; Retained Earnings Close</h3>
                  <span className="text-[11px] text-slate-500">{fiscalPeriods.length} Periods</span>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {fiscalPeriods.map((fp) => (
                    <div key={fp.id} className="p-2 bg-slate-50 rounded border border-slate-200 flex items-center justify-between">
                      <div>
                        <span className="font-bold text-slate-900">{fp.name}</span>
                        <span className="text-[11px] font-mono text-slate-500 ml-2">({fp.startDate} → {fp.endDate})</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          fp.status === 'closed' ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {fp.status}
                        </span>
                        {fp.status === 'open' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await closeFiscalPeriod(fp.id);
                              setGlActionNotice(
                                res.success
                                  ? `Fiscal Period ${fp.name} closed and net profit transferred to Retained Earnings.`
                                  : res.error || 'Unable to close period.'
                              );
                            }}
                            className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[11px] font-semibold"
                          >
                            Close Period
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 12-Invariant ERP Integrity Audit */}
            <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <div>
                  <h3 className="font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-indigo-600" />
                    <span>12-Invariant ERP Ledger &amp; Stock Integrity Audit</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Verifies balanced journals, trial balance, stock movement vs balance parity, AVCO bounds, AR/AP controls, and transit clearing.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {integrityReport && (
                    <span className={`px-2 py-0.5 rounded font-bold text-[10px] border ${
                      integrityReport.overallStatus === 'PASS'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : integrityReport.overallStatus === 'WARNING'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}>
                      {integrityReport.overallStatus} ({integrityReport.passedCount}/{integrityReport.invariants.length} Passed)
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={isRunningIntegrityCheck}
                    onClick={async () => {
                      setIsRunningIntegrityCheck(true);
                      setIntegrityCheckError(null);
                      try {
                        const report = await runFullIntegrityCheck();
                        setIntegrityReport(report);
                      } catch (err: any) {
                        setIntegrityCheckError(err?.message || 'Unable to run ERP integrity check.');
                      } finally {
                        setIsRunningIntegrityCheck(false);
                      }
                    }}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded font-bold text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRunningIntegrityCheck ? 'animate-spin' : ''}`} />
                    <span>{isRunningIntegrityCheck ? 'Auditing...' : 'Run 12-Invariant Audit'}</span>
                  </button>
                </div>
              </div>

              {integrityCheckError && (
                <div className="p-2 bg-rose-50 border border-rose-200 rounded text-rose-800 font-semibold">
                  {integrityCheckError}
                </div>
              )}

              {integrityReport && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {integrityReport.invariants.map((chk) => (
                    <div
                      key={chk.code}
                      className={`p-2 rounded border space-y-0.5 ${
                        chk.status === 'PASS'
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : chk.status === 'WARNING'
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-rose-50 border-rose-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-slate-900 truncate">{chk.title}</span>
                        <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                          chk.status === 'PASS'
                            ? 'bg-emerald-100 text-emerald-800'
                            : chk.status === 'WARNING'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}>
                          {chk.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600">{chk.summary}</div>
                      {chk.affectedIds.length > 0 && (
                        <div className="text-[10px] font-mono text-rose-700 truncate">
                          Affected ({chk.affectedIds.length}): {chk.affectedIds.slice(0, 3).join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* GL-Derived Income Statement & Balance Sheet */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2 text-xs">
                <h3 className="font-bold text-slate-900 uppercase tracking-wider border-b pb-2">GL Income Statement (Double-Entry Verified)</h3>
                <div className="space-y-1 font-mono">
                  <div className="flex justify-between"><span>Gross Revenue:</span><span>{currency} {glPnl.grossRevenue.toFixed(2)}</span></div>
                  <div className="flex justify-between text-rose-600"><span>Discounts &amp; Returns:</span><span>-{currency} {(glPnl.salesDiscounts + glPnl.salesReturns).toFixed(2)}</span></div>
                  <div className="flex justify-between font-bold bg-slate-50 px-1.5 py-1 rounded"><span>Net Revenue:</span><span>{currency} {glPnl.netRevenue.toFixed(2)}</span></div>
                  <div className="flex justify-between text-amber-700"><span>COGS (AVCO Cost at Sale):</span><span>-{currency} {glPnl.cogs.toFixed(2)}</span></div>
                  <div className="flex justify-between text-amber-700"><span>Tailoring Material WIP/Cost:</span><span>-{currency} {glPnl.tailoringCost.toFixed(2)}</span></div>
                  <div className="flex justify-between font-bold text-emerald-700"><span>Gross Profit:</span><span>{currency} {glPnl.grossProfit.toFixed(2)}</span></div>
                  <div className="flex justify-between text-rose-600"><span>Expenses &amp; Shrinkage:</span><span>-{currency} {(glPnl.operatingExpenses + glPnl.shrinkageAndDamage).toFixed(2)}</span></div>
                  <div className="flex justify-between font-bold border-t pt-1 text-indigo-800"><span>GL Net Profit:</span><span>{currency} {glPnl.netProfit.toFixed(2)}</span></div>
                </div>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2 text-xs">
                <div className="flex items-center justify-between border-b pb-2">
                  <h3 className="font-bold text-slate-900 uppercase tracking-wider">GL Balance Sheet</h3>
                  <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                    glBs.isBalanced ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                  }`}>
                    {glBs.isBalanced ? 'A = L + E BALANCED' : 'OUT OF BALANCE'}
                  </span>
                </div>
                <div className="space-y-1 font-mono">
                  <div className="flex justify-between font-bold text-emerald-800"><span>Total Assets:</span><span>{currency} {glBs.totalAssets.toFixed(2)}</span></div>
                  <div className="flex justify-between font-bold text-rose-800"><span>Total Liabilities:</span><span>{currency} {glBs.totalLiabilities.toFixed(2)}</span></div>
                  <div className="flex justify-between font-bold text-indigo-800"><span>Total Equity (incl. Current Net Profit):</span><span>{currency} {glBs.totalEquity.toFixed(2)}</span></div>
                  <div className="flex justify-between text-slate-500 pt-1 border-t"><span>Current Period Net Profit:</span><span>{currency} {glBs.currentPeriodNetProfit.toFixed(2)}</span></div>
                </div>
              </div>
            </div>

            {/* Trial Balance & Chart of Accounts */}
            <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="font-bold text-slate-900 uppercase tracking-wider">Trial Balance ({tbRows.length} Active Accounts / {chartOfAccounts.length} COA)</h3>
                <span className="font-mono text-[11px] font-bold text-slate-700">
                  DR {currency}{totalTbDebit.toFixed(2)} = CR {currency}{totalTbCredit.toFixed(2)}
                </span>
              </div>
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 uppercase border-b">
                    <tr>
                      <th className="px-3 py-2">Code</th>
                      <th className="px-3 py-2 font-sans">Account Name</th>
                      <th className="px-3 py-2 font-sans">Class</th>
                      <th className="px-3 py-2 text-right">Debit</th>
                      <th className="px-3 py-2 text-right">Credit</th>
                      <th className="px-3 py-2 text-right">Net Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tbRows.map((row) => (
                      <tr key={row.accountId} className="hover:bg-slate-50">
                        <td className="px-3 py-1.5 font-bold text-indigo-700">{row.accountCode}</td>
                        <td className="px-3 py-1.5 font-sans font-medium text-slate-800">{row.accountName}</td>
                        <td className="px-3 py-1.5 font-sans uppercase text-[10px] text-slate-500">{row.classification}</td>
                        <td className="px-3 py-1.5 text-right">{currency} {Number(row.totalDebit || 0).toFixed(2)}</td>
                        <td className="px-3 py-1.5 text-right">{currency} {Number(row.totalCredit || 0).toFixed(2)}</td>
                        <td className="px-3 py-1.5 text-right font-bold">{currency} {Number(row.netBalance || 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Journal Entries */}
            <div className="bg-white rounded-lg border border-slate-200 p-3.5 shadow-xs space-y-2.5 text-xs">
              <h3 className="font-bold text-slate-900 uppercase tracking-wider border-b pb-2">
                Posted General Ledger Journal Entries (Latest 20 of {journalEntries.length})
              </h3>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {journalEntries.slice(0, 20).map((je) => {
                  const jeLines = journalLines.filter((l) => l.journalEntryId === je.id);
                  return (
                    <div key={je.id} className="p-2.5 rounded border border-slate-200 bg-slate-50 space-y-1">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="font-bold text-indigo-700">{je.entryNumber} — {je.sourceModule} ({je.sourceReference || je.sourceDocumentId})</span>
                        <span className="text-slate-500">{je.postingDate} | DR {currency}{Number(je.totalDebit || 0).toFixed(2)} / CR {currency}{Number(je.totalCredit || 0).toFixed(2)}</span>
                      </div>
                      <div className="text-[11px] text-slate-700">{je.description}</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1 pt-1 font-mono text-[10px] text-slate-600">
                        {jeLines.map((l) => (
                          <div key={l.id} className="flex justify-between bg-white px-2 py-0.5 rounded border border-slate-100">
                            <span>{l.accountCode} {l.accountName}</span>
                            <span>{Number(l.debit || 0) > 0 ? `DR ${currency}${Number(l.debit || 0).toFixed(2)}` : `CR ${currency}${Number(l.credit || 0).toFixed(2)}`}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: ADD / REGISTER / DISTRIBUTE CHEQUE RECORD */}
      {showAddChequeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-lg w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150 my-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Register / Distribute Cheque</h3>
                <p className="text-[11px] text-slate-500">Links directly to Customer / Supplier account with auto Pass &amp; Bounce recalculation</p>
              </div>
              <button onClick={() => setShowAddChequeModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            {chequeModalError && (
              <div className="p-2 rounded bg-rose-50 border border-rose-300 text-rose-800 text-xs font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{chequeModalError}</span>
              </div>
            )}

            <form onSubmit={handleSaveCheque} className="space-y-2.5 text-xs">
              {/* Direction Toggle */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const firstCust = customers[0];
                    setChequeModalError(null);
                    setNewCheque({
                      ...newCheque,
                      type: 'received',
                      partyType: 'customer',
                      partyId: firstCust?.id || '',
                      partyName: firstCust?.name || '',
                      useThirdPartyCheque: false,
                    });
                  }}
                  className={`py-1.5 rounded font-bold border transition-colors ${
                    newCheque.type === 'received' ? 'bg-emerald-600 text-white border-emerald-700' : 'bg-slate-50 text-slate-700'
                  }`}
                >
                  Cheque Received (Inward)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const firstSup = suppliers[0];
                    setChequeModalError(null);
                    setNewCheque({
                      ...newCheque,
                      type: 'issued',
                      partyType: 'supplier',
                      partyId: firstSup?.id || '',
                      partyName: firstSup?.name || '',
                      useThirdPartyCheque: false,
                    });
                  }}
                  className={`py-1.5 rounded font-bold border transition-colors ${
                    newCheque.type === 'issued' ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-slate-50 text-slate-700'
                  }`}
                >
                  Cheque Given / Issued (Outward)
                </button>
              </div>

              {/* Party Type Selector: Customer vs Supplier vs Other */}
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                <label className="text-slate-700 font-bold block text-[11px] uppercase tracking-wide">
                  {newCheque.type === 'received' ? 'Who Gave This Cheque? *' : 'Who Are We Giving This Cheque To? *'}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['customer', 'supplier', 'other'] as const).map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => {
                        setChequeModalError(null);
                        if (pt === 'customer') {
                          const c = customers[0];
                          setNewCheque({
                            ...newCheque,
                            partyType: 'customer',
                            partyId: c?.id || '',
                            partyName: c?.name || '',
                            useThirdPartyCheque: false,
                          });
                        } else if (pt === 'supplier') {
                          const s = suppliers[0];
                          setNewCheque({
                            ...newCheque,
                            partyType: 'supplier',
                            partyId: s?.id || '',
                            partyName: s?.name || '',
                          });
                        } else {
                          setNewCheque({
                            ...newCheque,
                            partyType: 'other',
                            partyId: '',
                            partyName: '',
                            useThirdPartyCheque: false,
                          });
                        }
                      }}
                      className={`py-1 rounded font-bold text-[11px] border capitalize transition-colors ${
                        newCheque.partyType === pt
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {pt === 'supplier' ? 'Supplier / Vendor' : pt}
                    </button>
                  ))}
                </div>

                {newCheque.partyType === 'customer' && (
                  <div>
                    <select
                      required
                      value={newCheque.partyId}
                      onChange={(e) => {
                        const c = customers.find((x) => x.id === e.target.value);
                        setNewCheque({
                          ...newCheque,
                          partyId: c?.id || '',
                          partyName: c?.name || '',
                        });
                      }}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-semibold"
                    >
                      <option value="">-- Select Customer Account --</option>
                      {customers.map((c) => {
                        const pending = partyPendingChequeSummary.customerPendingById[c.id];
                        return (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.phone || 'No phone'}) — Bal Due: {currency} {Number(c.outstandingBalance || 0).toFixed(2)}
                            {pending?.count ? ` | Pending Chq: ${currency} ${pending.total.toFixed(0)}` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {newCheque.partyType === 'supplier' && (
                  <div>
                    <select
                      required
                      value={newCheque.partyId}
                      onChange={(e) => {
                        const s = suppliers.find((x) => x.id === e.target.value);
                        setNewCheque({
                          ...newCheque,
                          partyId: s?.id || '',
                          partyName: s?.name || '',
                        });
                      }}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-semibold"
                    >
                      <option value="">-- Select Supplier / Vendor Account --</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.category}) — Payable Due: {currency} {Number(s.outstandingPayable || 0).toFixed(2)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {newCheque.partyType === 'other' && (
                  <input
                    type="text"
                    required
                    placeholder="Enter external party / payee name"
                    value={newCheque.partyName || ''}
                    onChange={(e) => setNewCheque({ ...newCheque, partyName: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900"
                  />
                )}
              </div>

              {/* Third-Party Customer Cheque Option when Giving to a Supplier */}
              {newCheque.type === 'issued' && newCheque.partyType === 'supplier' && (
                <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-indigo-900 flex items-center gap-1">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600" />
                      Payment Cheque Source:
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setNewCheque({ ...newCheque, useThirdPartyCheque: false })}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          !newCheque.useThirdPartyCheque
                            ? 'bg-indigo-600 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        Issue Own Cheque
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setNewCheque({
                            ...newCheque,
                            useThirdPartyCheque: true,
                            selectedThirdPartyChequeId: availableThirdPartyCheques[0]?.id || '',
                          })
                        }
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          newCheque.useThirdPartyCheque
                            ? 'bg-indigo-600 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        Pass Customer Cheque ({availableThirdPartyCheques.length})
                      </button>
                    </div>
                  </div>

                  {newCheque.useThirdPartyCheque && (
                    <div>
                      {availableThirdPartyCheques.length === 0 ? (
                        <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                          No un-cleared customer cheques are currently in hand. Switch to &ldquo;Issue Own Cheque&rdquo; or receive a customer cheque first.
                        </div>
                      ) : (
                        <select
                          required
                          value={newCheque.selectedThirdPartyChequeId}
                          onChange={(e) => setNewCheque({ ...newCheque, selectedThirdPartyChequeId: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-indigo-300 rounded text-slate-900 font-semibold"
                        >
                          {availableThirdPartyCheques.map((c) => (
                            <option key={c.id} value={c.id}>
                              #{c.chequeNumber} • From: {c.partyName} • {currency} {Number(c.amount || 0).toFixed(2)} • Due {c.dueDate} ({c.bankName})
                            </option>
                          ))}
                        </select>
                      )}
                      <p className="text-[10px] text-indigo-700 mt-1">
                        3rd-Party endorsement passes this customer cheque to {newCheque.partyName || 'supplier'}. If it bounces later, BOTH customer receivable and supplier payable automatically recalculate!
                      </p>
                    </div>
                  )}
                </div>
              )}

              {!(newCheque.type === 'issued' && newCheque.partyType === 'supplier' && newCheque.useThirdPartyCheque) && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-slate-700 font-bold block mb-1">Cheque Number *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. CHQ-990182"
                        value={newCheque.chequeNumber || ''}
                        onChange={(e) => setNewCheque({ ...newCheque, chequeNumber: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 font-bold block mb-1">Amount ({currency}) *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={newCheque.amount ?? 0}
                        onChange={(e) => setNewCheque({ ...newCheque, amount: parseFloat(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-slate-700 font-bold block mb-1">Drawer / Issuing Bank Name</label>
                      <input
                        type="text"
                        placeholder={newCheque.type === 'received' ? 'Customer Bank Name' : 'Business Bank Name'}
                        value={newCheque.bankName || ''}
                        onChange={(e) => setNewCheque({ ...newCheque, bankName: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 font-bold block mb-1">
                        {newCheque.type === 'received' ? 'Deposit To Business Bank' : 'Drawn From Business Bank'}
                      </label>
                      <select
                        value={newCheque.bankAccountId || ''}
                        onChange={(e) => {
                          const bId = e.target.value;
                          const bankObj = bankAccounts.find((b) => b.id === bId);
                          setNewCheque({
                            ...newCheque,
                            bankAccountId: bId,
                            bankName: newCheque.type === 'issued' && bankObj ? bankObj.bankName : newCheque.bankName,
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                      >
                        <option value="">-- Select on Clearing --</option>
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} (...{(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-slate-700 font-bold block mb-1">Issue Date</label>
                      <input
                        type="date"
                        value={newCheque.issueDate || ''}
                        onChange={(e) => setNewCheque({ ...newCheque, issueDate: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 font-bold block mb-1">Due / Maturity Date *</label>
                      <input
                        type="date"
                        required
                        value={newCheque.dueDate || ''}
                        onChange={(e) => {
                          const due = e.target.value;
                          let remDate = newCheque.reminderDate;
                          if (newCheque.enableReminder && due) {
                            const d = new Date(due);
                            d.setDate(d.getDate() - (newCheque.reminderDaysBefore || 2));
                            remDate = d.toISOString().slice(0, 10);
                          }
                          setNewCheque({ ...newCheque, dueDate: due, reminderDate: remDate });
                        }}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="text-slate-700 font-bold block mb-1">Notes / Invoice or PO Ref</label>
                <input
                  type="text"
                  placeholder="Optional reference or remarks"
                  value={newCheque.notes || ''}
                  onChange={(e) => setNewCheque({ ...newCheque, notes: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              {newCheque.partyType !== 'other' && (
                <label className="flex items-start gap-2 p-2 rounded-lg bg-amber-50/70 border border-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newCheque.deductImmediately}
                    onChange={(e) => setNewCheque({ ...newCheque, deductImmediately: e.target.checked })}
                    className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-[11px] text-amber-950">
                    <strong>Deduct party balance immediately</strong> (Provisional settlement — leave unchecked to add to account as Pending and automatically <strong>deduct only when Passed/Cleared</strong>; either way, marking <strong>Bounced</strong> recalculates automatically).
                  </span>
                </label>
              )}

              {/* Cheque Reminder Settings */}
              {!(newCheque.type === 'issued' && newCheque.partyType === 'supplier' && newCheque.useThirdPartyCheque) && (
                <div className="p-2.5 bg-indigo-50/60 border border-indigo-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-1.5 font-bold text-indigo-900 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={newCheque.enableReminder}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          let remDate = newCheque.reminderDate;
                          if (checked && newCheque.dueDate) {
                            const d = new Date(newCheque.dueDate);
                            d.setDate(d.getDate() - (newCheque.reminderDaysBefore || 2));
                            remDate = d.toISOString().slice(0, 10);
                          }
                          setNewCheque({ ...newCheque, enableReminder: checked, reminderDate: remDate });
                        }}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <Bell className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Set Cheque Due/Collection Reminder</span>
                    </label>
                  </div>

                  {newCheque.enableReminder && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="text-slate-600 block text-[11px] mb-0.5 font-semibold">Reminder Alert Date</label>
                        <input
                          type="date"
                          value={newCheque.reminderDate || ''}
                          onChange={(e) => setNewCheque({ ...newCheque, reminderDate: e.target.value })}
                          className="w-full px-2 py-1 bg-white border border-indigo-200 rounded text-slate-900 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-slate-600 block text-[11px] mb-0.5 font-semibold">Days in Advance</label>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={newCheque.reminderDaysBefore || 2}
                          onChange={(e) => {
                            const days = parseInt(e.target.value) || 0;
                            let remDate = newCheque.reminderDate;
                            if (newCheque.dueDate) {
                              const d = new Date(newCheque.dueDate);
                              d.setDate(d.getDate() - days);
                              remDate = d.toISOString().slice(0, 10);
                            }
                            setNewCheque({ ...newCheque, reminderDaysBefore: days, reminderDate: remDate });
                          }}
                          className="w-full px-2 py-1 bg-white border border-indigo-200 rounded text-slate-900 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddChequeModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  {newCheque.type === 'issued' && newCheque.partyType === 'supplier' && newCheque.useThirdPartyCheque
                    ? 'Endorse & Distribute to Supplier'
                    : 'Save & Link Cheque to Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ENDORSE THIRD-PARTY CUSTOMER CHEQUE TO SUPPLIER */}
      {endorseModalCheque && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-indigo-600" />
                <h3 className="font-bold text-slate-900 text-sm">Distribute Customer Cheque (3rd-Party)</h3>
              </div>
              <button onClick={() => setEndorseModalCheque(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold font-mono text-slate-900">#{endorseModalCheque.chequeNumber}</span>
                <span className="font-extrabold font-mono text-emerald-700">
                  {currency} {Number(endorseModalCheque.amount || 0).toFixed(2)}
                </span>
              </div>
              <div className="text-[11px] text-slate-600">
                From Customer: <strong>{endorseModalCheque.partyName}</strong> • {endorseModalCheque.bankName} • Due {endorseModalCheque.dueDate}
              </div>
            </div>

            {endorseError && (
              <div className="p-2 rounded bg-rose-50 border border-rose-300 text-rose-800 text-xs font-semibold">
                {endorseError}
              </div>
            )}

            <form onSubmit={handleConfirmEndorseCheque} className="space-y-2.5 text-xs">
              <div>
                <label className="text-slate-700 font-bold block mb-1">Distribute / Endorse to Supplier *</label>
                <select
                  required
                  value={endorseSupplierId}
                  onChange={(e) => setEndorseSupplierId(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-semibold"
                >
                  <option value="">-- Select Supplier --</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.category}) — Payable: {currency} {Number(s.outstandingPayable || 0).toFixed(2)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Endorsement Date</label>
                  <input
                    type="date"
                    value={endorseDate}
                    onChange={(e) => setEndorseDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Remarks</label>
                  <input
                    type="text"
                    placeholder="e.g. Against yarn bill"
                    value={endorseNotes}
                    onChange={(e) => setEndorseNotes(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 p-2 rounded-lg bg-indigo-50/70 border border-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={endorseDeductNow}
                  onChange={(e) => setEndorseDeductNow(e.target.checked)}
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-[11px] text-indigo-950">
                  Deduct supplier payable immediately (Provisional). If left unchecked, adds to supplier ledger &amp; deducts when Passed. <strong>If Bounced later, both customer &amp; supplier accounts recalculate.</strong>
                </span>
              </label>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEndorseModalCheque(null)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs"
                >
                  Confirm Endorsement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PASS / CLEAR CHEQUE WITH ACCOUNT DEDUCTION */}
      {clearModalCheque && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-slate-900 text-sm">Pass / Clear Cheque #{clearModalCheque.chequeNumber}</h3>
              </div>
              <button onClick={() => setClearModalCheque(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1 text-emerald-950">
              <div className="font-bold">
                Amount: {currency} {Number(clearModalCheque.amount || 0).toFixed(2)} ({(clearModalCheque.type || 'received').toUpperCase()})
              </div>
              <div className="text-[11px]">
                {clearModalCheque.isThirdPartyEndorsed ? (
                  <span>
                    <strong>3rd-Party Cheque</strong>: Customer <strong>{clearModalCheque.partyName}</strong> ➔ Supplier <strong>{clearModalCheque.endorsedToSupplierName}</strong>. Passing will deduct any pending balance from both accounts (business bank untouched).
                  </span>
                ) : (
                  <span>
                    Linked Party: <strong>{clearModalCheque.partyName}</strong> ({clearModalCheque.partyType || 'party'}). Passing finalizes account deduction &amp; updates selected business bank balance.
                  </span>
                )}
              </div>
            </div>

            <form onSubmit={handleConfirmClearCheque} className="space-y-2.5 text-xs">
              {!clearModalCheque.isThirdPartyEndorsed && (
                <div>
                  <label className="text-slate-700 font-bold block mb-1">
                    {clearModalCheque.type === 'received' ? 'Deposit Into Business Bank Account' : 'Cleared From Business Bank Account'}
                  </label>
                  <select
                    value={clearBankAccountId}
                    onChange={(e) => setClearBankAccountId(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-semibold"
                  >
                    <option value="">-- No Business Bank Adjustment --</option>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} (...{(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)}) • Bal: {currency} {Number(b.currentBalance ?? (b as any).balance ?? 0).toFixed(2)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-slate-700 font-bold block mb-1">Clearing Notes</label>
                <input
                  type="text"
                  placeholder="Optional bank clearing slip / UTR reference"
                  value={clearNotes}
                  onChange={(e) => setClearNotes(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isClearingCheque}
                  onClick={() => setClearModalCheque(null)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isClearingCheque}
                  className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isClearingCheque ? 'Clearing...' : 'Confirm Passed & Deduct'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MARK CHEQUE BOUNCED & RECALCULATE ACCOUNTS */}
      {bounceModalCheque && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600" />
                <h3 className="font-bold text-slate-900 text-sm">Mark Cheque Bounced #{bounceModalCheque.chequeNumber}</h3>
              </div>
              <button onClick={() => setBounceModalCheque(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs space-y-1 text-rose-950">
              <div className="font-bold">Account Recalculation Preview:</div>
              <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                {Number(bounceModalCheque.partyAccountDeltaApplied || 0) > 0 && (
                  <li>
                    <strong>{bounceModalCheque.partyName}</strong>: Re-adds{' '}
                    <span className="font-mono font-bold">+{currency} {Number(bounceModalCheque.partyAccountDeltaApplied || 0).toFixed(2)}</span>{' '}
                    back to {bounceModalCheque.partyType === 'supplier' ? 'Supplier Payable' : 'Customer Receivable'}.
                  </li>
                )}
                {Number(bounceModalCheque.endorsedSupplierDeltaApplied || 0) > 0 && bounceModalCheque.endorsedToSupplierName && (
                  <li>
                    <strong>{bounceModalCheque.endorsedToSupplierName} (3rd-Party)</strong>: Re-adds{' '}
                    <span className="font-mono font-bold">+{currency} {Number(bounceModalCheque.endorsedSupplierDeltaApplied || 0).toFixed(2)}</span>{' '}
                    back to Supplier Payable.
                  </li>
                )}
                {Number(bounceModalCheque.bankBalanceApplied || 0) !== 0 && (
                  <li>
                    Business bank adjustment of{' '}
                    <span className="font-mono font-bold">{currency} {Math.abs(Number(bounceModalCheque.bankBalanceApplied || 0)).toFixed(2)}</span> will be reversed.
                  </li>
                )}
                {Number(bounceModalCheque.partyAccountDeltaApplied || 0) === 0 && Number(bounceModalCheque.endorsedSupplierDeltaApplied || 0) === 0 && (
                  <li>Pending cheque credit will be voided &amp; logged on affected party ledger(s).</li>
                )}
              </ul>
            </div>

            <form onSubmit={handleConfirmBounceCheque} className="space-y-2.5 text-xs">
              <div>
                <label className="text-slate-700 font-bold block mb-1">Bounce / Dishonor Reason *</label>
                <input
                  type="text"
                  required
                  value={bounceReason}
                  onChange={(e) => setBounceReason(e.target.value)}
                  placeholder="e.g. Insufficient Balance / Signature Mismatch / Stop Payment"
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBouncingCheque}
                  onClick={() => setBounceModalCheque(null)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBouncingCheque}
                  className="flex-1 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isBouncingCheque ? 'Processing...' : 'Confirm Bounce & Recalculate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT CHEQUE REMINDER QUICK MODAL */}
      {reminderModalCheque && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-lg border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-indigo-600" />
                <h3 className="font-bold text-slate-900 text-sm">Cheque Reminder Setting</h3>
              </div>
              <button onClick={() => setReminderModalCheque(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs bg-slate-50 p-2 rounded border border-slate-200 font-mono">
              <div className="font-bold text-slate-900">Cheque #{reminderModalCheque.chequeNumber}</div>
              <div className="text-slate-600 text-[11px]">{reminderModalCheque.partyName} • {currency} {Number(reminderModalCheque.amount || 0).toFixed(2)}</div>
              <div className="text-slate-500 text-[10px]">Due Date: {reminderModalCheque.dueDate}</div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="text-slate-700 font-bold block mb-1">Reminder Date</label>
                <input
                  type="date"
                  value={reminderDateInput}
                  onChange={(e) => setReminderDateInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs font-bold"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Days in Advance</label>
                <input
                  type="number"
                  min="0"
                  max="30"
                  value={reminderDaysBeforeInput}
                  onChange={(e) => {
                    const days = parseInt(e.target.value) || 0;
                    setReminderDaysBeforeInput(days);
                    if (reminderModalCheque.dueDate) {
                      const d = new Date(reminderModalCheque.dueDate);
                      d.setDate(d.getDate() - days);
                      setReminderDateInput(d.toISOString().slice(0, 10));
                    }
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Reminder Notes</label>
                <input
                  type="text"
                  placeholder="Instructions for collection/clearing..."
                  value={reminderNotesInput}
                  onChange={(e) => setReminderNotesInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    // Clear reminder
                    updateCheque(reminderModalCheque.id, {
                      reminderDate: undefined,
                      reminderDaysBefore: undefined,
                      reminderNotes: undefined,
                    });
                    setReminderModalCheque(null);
                  }}
                  className="py-1.5 px-3 border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold rounded text-xs"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateCheque(reminderModalCheque.id, {
                      reminderDate: reminderDateInput,
                      reminderDaysBefore: reminderDaysBeforeInput,
                      reminderNotes: reminderNotesInput,
                    });
                    setReminderModalCheque(null);
                  }}
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  Save Reminder
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD CASH TX / PETTY CASH (FROM - TO ROUTING & LEDGER SETTLEMENT) */}
      {showAddCashTxModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-xl w-full p-4 sm:p-5 shadow-2xl border border-slate-200 space-y-3.5 my-auto animate-in zoom-in duration-150 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className={`p-2 rounded-lg ${newCashTx.type === 'cash_out' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}>
                  <ArrowRightLeft className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Record Cash Movement & Ledger Settlement</h3>
                  <p className="text-[11px] text-slate-500">Double-entry source-to-destination posting with real-time balance calculations</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSubmittingCashTx}
                onClick={() => setShowAddCashTxModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCashTx} className="space-y-3.5 text-xs overflow-y-auto pr-1">
              {/* Cash In vs Cash Out Direction Toggle */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    const defaultCat = CASH_REGISTER_CATEGORIES.find((c) => c.defaultType === 'cash_out') || CASH_REGISTER_CATEGORIES[0];
                    setNewCashTx({
                      ...newCashTx,
                      type: 'cash_out',
                      category: defaultCat.id as any,
                      categoryOption: defaultCat.options[0] || 'General Expense',
                      description: defaultCat.options[0] || 'General Expense',
                      fromType: defaultCat.defaultFromType,
                      fromDetails: 'POS Cash Drawer',
                      toType: defaultCat.defaultToType,
                      toDetails: defaultCat.options[0] || 'Expense',
                    });
                  }}
                  className={`py-2 px-3 rounded-md font-bold transition-all flex items-center justify-center gap-1.5 ${
                    newCashTx.type === 'cash_out'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  <ArrowDownRight className="w-4 h-4" />
                  Cash Out (Expense / Disbursement)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const defaultCat = CASH_REGISTER_CATEGORIES.find((c) => c.defaultType === 'cash_in') || CASH_REGISTER_CATEGORIES[0];
                    setNewCashTx({
                      ...newCashTx,
                      type: 'cash_in',
                      category: defaultCat.id as any,
                      categoryOption: defaultCat.options[0] || 'Direct Receipt',
                      description: defaultCat.options[0] || 'Direct Receipt',
                      fromType: defaultCat.defaultFromType,
                      fromDetails: customers[0]?.name || 'Walk-in Retail Customer',
                      toType: defaultCat.defaultToType,
                      toDetails: 'POS Cash Drawer',
                      customerId: customers[0]?.id || '',
                    });
                  }}
                  className={`py-2 px-3 rounded-md font-bold transition-all flex items-center justify-center gap-1.5 ${
                    newCashTx.type === 'cash_in'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  <ArrowUpRight className="w-4 h-4" />
                  Cash In (Collection / Receipt)
                </button>
              </div>

              {/* Category & Specific Purpose/Subcategory */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Transaction Category</label>
                  <select
                    value={newCashTx.category}
                    onChange={(e) => {
                      const catId = e.target.value;
                      const catDef = CASH_REGISTER_CATEGORIES.find((c) => c.id === catId);
                      if (catDef) {
                        let fromDet = newCashTx.fromDetails;
                        let toDet = newCashTx.toDetails;
                        let custId = newCashTx.customerId;
                        let suppId = newCashTx.supplierId;
                        let bankId = newCashTx.bankAccountId;

                        if (catDef.defaultFromType === 'cash_drawer') fromDet = 'POS Cash Drawer';
                        if (catDef.defaultToType === 'cash_drawer') toDet = 'POS Cash Drawer';

                        if (catId === 'supplier_payment') {
                          toDet = suppliers[0]?.name || 'Fabric Supplier';
                          suppId = suppliers[0]?.id || '';
                        }
                        if (catId === 'customer_collection') {
                          fromDet = customers[0]?.name || 'Walk-in Retail Customer';
                          custId = customers[0]?.id || '';
                        }
                        if (catId === 'bank_deposit') {
                          toDet = bankAccounts[0] ? `${bankAccounts[0].bankName} (${(bankAccounts[0].accountNumber || (bankAccounts[0] as any).accountNumberMasked || '****').slice(-4)})` : 'Primary Bank';
                          bankId = bankAccounts[0]?.id || '';
                        }
                        if (catId === 'bank_withdrawal') {
                          fromDet = bankAccounts[0] ? `${bankAccounts[0].bankName} (${(bankAccounts[0].accountNumber || (bankAccounts[0] as any).accountNumberMasked || '****').slice(-4)})` : 'Primary Bank';
                          bankId = bankAccounts[0]?.id || '';
                        }

                        setNewCashTx({
                          ...newCashTx,
                          category: catId as any,
                          type: catDef.defaultType,
                          categoryOption: catDef.options[0] || '',
                          description: catDef.options[0] || '',
                          fromType: catDef.defaultFromType,
                          toType: catDef.defaultToType,
                          fromDetails: fromDet,
                          toDetails: toDet,
                          customerId: custId,
                          supplierId: suppId,
                          bankAccountId: bankId,
                        });
                      } else {
                        setNewCashTx({ ...newCashTx, category: catId as any });
                      }
                    }}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:ring-1 focus:ring-indigo-500 focus:bg-white"
                  >
                    {CASH_REGISTER_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label} ({cat.defaultType === 'cash_in' ? 'IN' : 'OUT'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-slate-700 font-bold block mb-1">Preset Subcategory / Purpose</label>
                  {(() => {
                    const curCatDef = CASH_REGISTER_CATEGORIES.find((c) => c.id === newCashTx.category);
                    const opts = curCatDef ? curCatDef.options : [];
                    const isCustom = !opts.includes(newCashTx.categoryOption) && newCashTx.categoryOption !== '';

                    return (
                      <div className="space-y-1">
                        <select
                          value={isCustom ? '__custom__' : newCashTx.categoryOption}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '__custom__') {
                              setNewCashTx({ ...newCashTx, categoryOption: '', description: '' });
                            } else {
                              setNewCashTx({ ...newCashTx, categoryOption: val, description: val });
                            }
                          }}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:ring-1 focus:ring-indigo-500 focus:bg-white"
                        >
                          {opts.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                          <option value="__custom__">+ Enter Custom Purpose / Description...</option>
                        </select>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Amount & Quick Chips */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-slate-700 font-bold block">
                    Disbursement / Receipt Amount ({currency}) *
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {isGlobalLocation && locations.length > 0 && (
                      <select
                        value={newCashTx.locationId || operationalLocation.id}
                        onChange={(e) => {
                          setCashTxError(null);
                          setNewCashTx({ ...newCashTx, locationId: e.target.value });
                        }}
                        className="px-2 py-0.5 bg-white border border-slate-300 rounded text-[11px] font-bold text-slate-800"
                        title="Select branch cash drawer"
                      >
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name} ({currency} {Number(getRegisterBalance(loc.id) || 0).toFixed(0)})
                          </option>
                        ))}
                      </select>
                    )}
                    {newCashTx.type === 'cash_out' && newCashTx.fromType !== 'bank' && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                        Drawer Available ({locations.find((l) => l.id === (newCashTx.locationId || operationalLocation.id))?.name || operationalLocation.name}): {currency} {Number(getRegisterBalance(newCashTx.locationId || operationalLocation.id) || 0).toFixed(2)}
                      </span>
                    )}
                    <span className="text-[11px] font-mono text-slate-500">
                      Formatted: <strong className="text-slate-800">{currency} {Number(newCashTx.amount || 0).toLocaleString()}</strong>
                    </span>
                  </div>
                </div>
                {cashTxError && (
                  <div className="p-2 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-bold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{cashTxError}</span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400 font-mono text-sm">
                      {currency}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.5"
                      required
                      value={newCashTx.amount ?? 0}
                      onChange={(e) => setNewCashTx({ ...newCashTx, amount: parseFloat(e.target.value) || 0 })}
                      className="w-full pl-10 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 font-bold font-mono text-base focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    {[100, 500, 1000, 5000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setNewCashTx({ ...newCashTx, amount: preset })}
                        className="px-2 py-1.5 bg-white border border-slate-200 hover:border-slate-300 text-slate-600 hover:text-slate-900 text-[11px] font-mono font-medium rounded transition-colors"
                      >
                        +{preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Cash Register FROM - TO Route Configuration */}
              <div className="p-3 bg-indigo-50/40 border border-indigo-100 rounded-lg space-y-2.5">
                <span className="text-[11px] font-bold text-indigo-900 uppercase tracking-wider block flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600" />
                    Transaction Route (From ➔ To Tracking)
                  </span>
                  <span className="text-[10px] text-indigo-600 font-normal normal-case">
                    Source and target party accounts
                  </span>
                </span>

                {/* FROM BOX */}
                <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">FROM (Source):</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <select
                        value={newCashTx.fromType}
                        onChange={(e) => {
                          const fType = e.target.value as CashTransactionPartyType;
                          let fDet = newCashTx.fromDetails;
                          let bankId = newCashTx.bankAccountId;
                          let custId = newCashTx.customerId;
                          let suppId = newCashTx.supplierId;
                          if (fType === 'cash_drawer') fDet = 'POS Cash Drawer';
                          if (fType === 'customer') {
                            const firstC = customers[0];
                            fDet = firstC ? firstC.name : 'Walk-in Retail Customer';
                            custId = firstC?.id || '';
                          }
                          if (fType === 'supplier') {
                            const firstS = suppliers[0];
                            fDet = firstS ? firstS.name : 'Fabric Supplier';
                            suppId = firstS?.id || '';
                          }
                          if (fType === 'bank') {
                            const firstB = bankAccounts[0];
                            fDet = firstB ? `${firstB.bankName} (${firstB.accountNumber || (firstB as any).accountNumberMasked || '****'})` : 'Primary Bank';
                            bankId = firstB?.id || '';
                          }
                          if (fType === 'petty_cash') fDet = 'Store Petty Cash Box';
                          if (fType === 'owner_capital') fDet = 'Proprietor Capital';
                          setNewCashTx({
                            ...newCashTx,
                            fromType: fType,
                            fromDetails: fDet,
                            bankAccountId: bankId,
                            customerId: custId,
                            supplierId: suppId,
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs font-semibold"
                      >
                        <option value="cash_drawer">Cash Drawer</option>
                        <option value="customer">Customer</option>
                        <option value="supplier">Supplier / Refund</option>
                        <option value="bank">Bank Account</option>
                        <option value="petty_cash">Petty Cash Box</option>
                        <option value="owner_capital">Owner / Capital</option>
                      </select>
                    </div>

                    <div>
                      {newCashTx.fromType === 'bank' ? (
                        <select
                          value={newCashTx.bankAccountId || ''}
                          onChange={(e) => {
                            const bId = e.target.value;
                            const b = bankAccounts.find((x) => x.id === bId);
                            setNewCashTx({
                              ...newCashTx,
                              bankAccountId: bId,
                              fromDetails: b ? `${b.bankName} (${(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)})` : '',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
                        >
                          <option value="">Select Bank Account</option>
                          {bankAccounts.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.bankName} ({(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)}) - {currency} {Number(b.currentBalance ?? (b as any).balance ?? 0).toFixed(0)}
                            </option>
                          ))}
                        </select>
                      ) : newCashTx.fromType === 'customer' ? (
                        <div className="space-y-1">
                          <select
                            value={
                              customers.some((c) => c.name === newCashTx.fromDetails || c.id === newCashTx.customerId)
                                ? newCashTx.customerId || newCashTx.fromDetails
                                : newCashTx.fromDetails === 'Walk-in Retail Customer'
                                ? 'Walk-in Retail Customer'
                                : '__custom__'
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setNewCashTx({ ...newCashTx, fromDetails: '', customerId: '' });
                              } else {
                                const found = customers.find((c) => c.id === val || c.name === val);
                                setNewCashTx({
                                  ...newCashTx,
                                  fromDetails: found ? found.name : val,
                                  customerId: found?.id || '',
                                });
                              }
                            }}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs font-medium"
                          >
                            <option value="">-- Select Customer --</option>
                            <option value="Walk-in Retail Customer">Walk-in Retail Customer</option>
                            {customers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.phone || 'No Phone'}) {Number(c.outstandingBalance || 0) > 0 ? `• Due: ${currency} ${Number(c.outstandingBalance || 0).toFixed(0)}` : ''}
                              </option>
                            ))}
                            <option value="__custom__">+ Enter Custom Customer Name...</option>
                          </select>
                          {newCashTx.fromDetails === '' ? (
                            <input
                              type="text"
                              placeholder="Type customer name..."
                              value={newCashTx.fromDetails || ''}
                              onChange={(e) => setNewCashTx({ ...newCashTx, fromDetails: e.target.value, customerId: '' })}
                              className="w-full px-2 py-1 bg-white border border-indigo-300 rounded text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500"
                              autoFocus
                            />
                          ) : null}
                        </div>
                      ) : newCashTx.fromType === 'supplier' ? (
                        <div className="space-y-1">
                          <select
                            value={
                              suppliers.some((s) => s.name === newCashTx.fromDetails || s.id === newCashTx.supplierId)
                                ? newCashTx.supplierId || newCashTx.fromDetails
                                : '__custom__'
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setNewCashTx({ ...newCashTx, fromDetails: '', supplierId: '' });
                              } else {
                                const found = suppliers.find((s) => s.id === val || s.name === val);
                                setNewCashTx({
                                  ...newCashTx,
                                  fromDetails: found ? found.name : val,
                                  supplierId: found?.id || '',
                                });
                              }
                            }}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs font-medium"
                          >
                            <option value="">-- Select Supplier --</option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} (Payable: {currency} {Number(s.outstandingPayable || 0).toFixed(0)})
                              </option>
                            ))}
                            <option value="__custom__">+ Enter Custom Supplier...</option>
                          </select>
                          {newCashTx.fromDetails === '' ? (
                            <input
                              type="text"
                              placeholder="Type supplier name..."
                              value={newCashTx.fromDetails || ''}
                              onChange={(e) => setNewCashTx({ ...newCashTx, fromDetails: e.target.value, supplierId: '' })}
                              className="w-full px-2 py-1 bg-white border border-indigo-300 rounded text-slate-900 text-xs"
                            />
                          ) : null}
                        </div>
                      ) : (
                        <input
                          type="text"
                          placeholder="Source details..."
                          value={newCashTx.fromDetails || ''}
                          onChange={(e) => setNewCashTx({ ...newCashTx, fromDetails: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* TO BOX */}
                <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1.5 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">TO (Destination):</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <select
                        value={newCashTx.toType}
                        onChange={(e) => {
                          const tType = e.target.value as CashTransactionPartyType;
                          let tDet = newCashTx.toDetails;
                          let bankId = newCashTx.bankAccountId;
                          let suppId = newCashTx.supplierId;
                          let custId = newCashTx.customerId;
                          if (tType === 'cash_drawer') tDet = 'POS Cash Drawer';
                          if (tType === 'bank') {
                            const firstB = bankAccounts[0];
                            tDet = firstB ? `${firstB.bankName} (${firstB.accountNumber || (firstB as any).accountNumberMasked || '****'})` : 'Deposit Account';
                            bankId = firstB?.id || '';
                          }
                          if (tType === 'expense') tDet = newCashTx.categoryOption || 'Store Overheads';
                          if (tType === 'supplier') {
                            const firstS = suppliers[0];
                            tDet = firstS ? firstS.name : 'Fabric Supplier';
                            suppId = firstS?.id || '';
                          }
                          if (tType === 'customer') {
                            const firstC = customers[0];
                            tDet = firstC ? firstC.name : 'Walk-in Retail Customer';
                            custId = firstC?.id || '';
                          }
                          setNewCashTx({
                            ...newCashTx,
                            toType: tType,
                            toDetails: tDet,
                            bankAccountId: bankId,
                            supplierId: suppId,
                            customerId: custId,
                          });
                        }}
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs font-semibold"
                      >
                        <option value="expense">Expense / Payee</option>
                        <option value="cash_drawer">Cash Drawer</option>
                        <option value="supplier">Supplier</option>
                        <option value="bank">Bank Account</option>
                        <option value="customer">Customer</option>
                        <option value="petty_cash">Petty Cash Box</option>
                      </select>
                    </div>

                    <div>
                      {newCashTx.toType === 'bank' ? (
                        <select
                          value={newCashTx.bankAccountId || ''}
                          onChange={(e) => {
                            const bId = e.target.value;
                            const b = bankAccounts.find((x) => x.id === bId);
                            setNewCashTx({
                              ...newCashTx,
                              bankAccountId: bId,
                              toDetails: b ? `${b.bankName} (${(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)})` : '',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
                        >
                          <option value="">Select Target Bank</option>
                          {bankAccounts.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.bankName} ({(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)}) - {currency} {Number(b.currentBalance ?? (b as any).balance ?? 0).toFixed(0)}
                            </option>
                          ))}
                        </select>
                      ) : newCashTx.toType === 'supplier' ? (
                        <div className="space-y-1">
                          <select
                            value={
                              suppliers.some((s) => s.name === newCashTx.toDetails || s.id === newCashTx.supplierId)
                                ? newCashTx.supplierId || newCashTx.toDetails
                                : '__custom__'
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setNewCashTx({ ...newCashTx, toDetails: '', supplierId: '' });
                              } else {
                                const found = suppliers.find((s) => s.id === val || s.name === val);
                                setNewCashTx({
                                  ...newCashTx,
                                  toDetails: found ? found.name : val,
                                  supplierId: found?.id || '',
                                });
                              }
                            }}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs font-medium"
                          >
                            <option value="">Select Supplier</option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} (Payable: {currency} {Number(s.outstandingPayable || 0).toFixed(0)})
                              </option>
                            ))}
                            <option value="__custom__">+ Enter Custom Supplier...</option>
                          </select>
                          {newCashTx.toDetails === '' ? (
                            <input
                              type="text"
                              placeholder="Type supplier name..."
                              value={newCashTx.toDetails || ''}
                              onChange={(e) => setNewCashTx({ ...newCashTx, toDetails: e.target.value, supplierId: '' })}
                              className="w-full px-2 py-1 bg-white border border-indigo-300 rounded text-slate-900 text-xs"
                            />
                          ) : null}
                        </div>
                      ) : newCashTx.toType === 'customer' ? (
                        <div className="space-y-1">
                          <select
                            value={
                              customers.some((c) => c.name === newCashTx.toDetails || c.id === newCashTx.customerId)
                                ? newCashTx.customerId || newCashTx.toDetails
                                : newCashTx.toDetails === 'Walk-in Retail Customer'
                                ? 'Walk-in Retail Customer'
                                : '__custom__'
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setNewCashTx({ ...newCashTx, toDetails: '', customerId: '' });
                              } else {
                                const found = customers.find((c) => c.id === val || c.name === val);
                                setNewCashTx({
                                  ...newCashTx,
                                  toDetails: found ? found.name : val,
                                  customerId: found?.id || '',
                                });
                              }
                            }}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs font-medium"
                          >
                            <option value="">-- Select Customer --</option>
                            <option value="Walk-in Retail Customer">Walk-in Retail Customer</option>
                            {customers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.phone || 'No Phone'}) {Number(c.outstandingBalance || 0) > 0 ? `• Due: ${currency} ${Number(c.outstandingBalance || 0).toFixed(0)}` : ''}
                              </option>
                            ))}
                            <option value="__custom__">+ Enter Custom Customer Name...</option>
                          </select>
                          {newCashTx.toDetails === '' ? (
                            <input
                              type="text"
                              placeholder="Type customer name..."
                              value={newCashTx.toDetails || ''}
                              onChange={(e) => setNewCashTx({ ...newCashTx, toDetails: e.target.value, customerId: '' })}
                              className="w-full px-2 py-1 bg-white border border-indigo-300 rounded text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500"
                              autoFocus
                            />
                          ) : null}
                        </div>
                      ) : (
                        <input
                          type="text"
                          placeholder={newCashTx.toType === 'expense' ? 'Vendor, Landlord, Utility provider, etc.' : 'Destination details...'}
                          value={newCashTx.toDetails || ''}
                          onChange={(e) => setNewCashTx({ ...newCashTx, toDetails: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs"
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Description & Handled By */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="text-slate-700 font-bold block mb-1">Description / Purpose *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Courier charges for linen samples, staff dinner, bank deposit"
                    value={newCashTx.description || ''}
                    onChange={(e) => setNewCashTx({ ...newCashTx, description: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="text-slate-700 font-bold block mb-1">Handled By</label>
                  <input
                    type="text"
                    placeholder="Cashier or supervisor"
                    value={newCashTx.handledBy || ''}
                    onChange={(e) => setNewCashTx({ ...newCashTx, handledBy: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:bg-white focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Double-Entry Ledger Preview Card */}
              {(() => {
                const preview = getAccountingLedgerPreview();
                return (
                  <div className="p-3 bg-slate-900 text-white rounded-lg space-y-2 border border-slate-800">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Double-Entry Ledger Impact (Preview)
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400 font-semibold">
                        Balanced Entry: {currency} {Number(preview.amount || 0).toFixed(2)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 bg-slate-800/80 rounded border border-slate-700/60">
                        <span className="text-emerald-400 font-bold block text-[10px] uppercase">DEBIT (+):</span>
                        <p className="font-semibold text-slate-100 truncate">{preview.debitAccount}</p>
                        <p className="text-[10px] text-slate-300 mt-0.5">{preview.debitImpact}</p>
                      </div>

                      <div className="p-2 bg-slate-800/80 rounded border border-slate-700/60">
                        <span className="text-rose-400 font-bold block text-[10px] uppercase">CREDIT (-):</span>
                        <p className="font-semibold text-slate-100 truncate">{preview.creditAccount}</p>
                        <p className="text-[10px] text-slate-300 mt-0.5">{preview.creditImpact}</p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Real-time Settlement Checkbox */}
              <div className="flex items-center gap-2 p-2 bg-indigo-50/60 border border-indigo-100 rounded-lg">
                <input
                  type="checkbox"
                  id="applyLedgerCalculation"
                  checked={newCashTx.applyLedgerCalculation}
                  onChange={(e) => setNewCashTx({ ...newCashTx, applyLedgerCalculation: e.target.checked })}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4 cursor-pointer"
                />
                <label htmlFor="applyLedgerCalculation" className="text-slate-800 font-semibold cursor-pointer select-none text-[11px]">
                  Real-time ledger settlement: Automatically update customer debt, vendor payable, and bank account balance
                </label>
              </div>

              {/* Footer Actions */}
              <div className="pt-2 flex items-center gap-2 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  disabled={isSubmittingCashTx}
                  onClick={() => setShowAddCashTxModal(false)}
                  className="flex-1 py-2 border border-slate-300 text-slate-700 font-bold rounded-lg text-xs hover:bg-slate-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCashTx}
                  aria-busy={isSubmittingCashTx}
                  className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <Check className="w-3.5 h-3.5" />
                  {isSubmittingCashTx
                    ? 'Posting...'
                    : `Post Cash Movement (${currency} ${Number(newCashTx.amount || 0).toLocaleString()})`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD HAND EXCHANGE ADVANCE */}
      {showAddHandExchangeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-4 shadow-lg border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="font-bold text-slate-900 text-sm">New Hand Exchange / Cash Advance</h3>
              <button onClick={() => setShowAddHandExchangeModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHandExchange} className="space-y-2.5 text-xs">
              {handExchangeError && (
                <div className="p-2 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{handExchangeError}</span>
                </div>
              )}
              {newHandEx.direction === 'given' && (
                <div className="text-[10px] font-mono px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                  Drawer Cash Available ({operationalLocation.name}): {currency} {Number(getRegisterBalance(operationalLocation.id) || 0).toFixed(2)}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewHandEx({ ...newHandEx, direction: 'given' })}
                  className={`py-1.5 rounded font-bold border transition-colors ${
                    newHandEx.direction === 'given' ? 'bg-purple-600 text-white border-purple-700' : 'bg-slate-50 text-slate-700'
                  }`}
                >
                  Cash Advance Given (Lent)
                </button>
                <button
                  type="button"
                  onClick={() => setNewHandEx({ ...newHandEx, direction: 'taken' })}
                  className={`py-1.5 rounded font-bold border transition-colors ${
                    newHandEx.direction === 'taken' ? 'bg-blue-600 text-white border-blue-700' : 'bg-slate-50 text-slate-700'
                  }`}
                >
                  Cash Float Taken (Borrowed)
                </button>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Party Name *</label>
                <input
                  type="text"
                  required
                  placeholder="Master Weaver Marcus / Dyeing Contractor David"
                  value={newHandEx.partyName || ''}
                  onChange={(e) => setNewHandEx({ ...newHandEx, partyName: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Amount ({currency}) *</label>
                  <input
                    type="number"
                    step="1"
                    min="10"
                    required
                    value={newHandEx.amount ?? 0}
                    onChange={(e) => setNewHandEx({ ...newHandEx, amount: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Expected Return Date</label>
                  <input
                    type="date"
                    value={newHandEx.expectedReturnDate || ''}
                    onChange={(e) => setNewHandEx({ ...newHandEx, expectedReturnDate: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Purpose / Hand Loan Reason *</label>
                <textarea
                  rows={2}
                  required
                  placeholder="e.g. Raw silk yarn procurement before weaving lot #BT-08"
                  value={newHandEx.purpose || ''}
                  onChange={(e) => setNewHandEx({ ...newHandEx, purpose: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddHandExchangeModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  Record Hand Advance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SETTLE HAND EXCHANGE */}
      {showSettleModal && selectedHandExchange && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-4 shadow-lg border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Settle Hand Exchange</h3>
                <p className="text-[11px] text-slate-500">Party: {selectedHandExchange.partyName}</p>
              </div>
              <button onClick={() => setShowSettleModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSettle} className="space-y-2.5 text-xs">
              {settleError && (
                <div className="p-2 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{settleError}</span>
                </div>
              )}
              {selectedHandExchange.direction === 'taken' && (
                <div className="text-[10px] font-mono px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                  Drawer Cash Available for Repayment ({operationalLocation.name}): {currency} {Number(getRegisterBalance(selectedHandExchange.locationId || operationalLocation.id) || 0).toFixed(2)}
                </div>
              )}
              <div className="bg-slate-50 p-2.5 rounded border border-slate-200 space-y-1 font-mono">
                <div className="flex justify-between">
                  <span>Total Advance Amount:</span>
                  <span className="font-bold">{currency} {Number(selectedHandExchange?.amount || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Already Settled:</span>
                  <span className="font-semibold text-emerald-700">{currency} {Number(selectedHandExchange?.settledAmount || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-rose-700 pt-1 border-t border-slate-200">
                  <span>Current Outstanding:</span>
                  <span>{currency} {(Number(selectedHandExchange?.amount || 0) - Number(selectedHandExchange?.settledAmount || 0)).toFixed(2)}</span>
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Repayment / Settlement Amount ({currency}) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={Math.max(0, Number(selectedHandExchange?.amount || 0) - Number(selectedHandExchange?.settledAmount || 0))}
                  required
                  value={settleAmount ?? 0}
                  onChange={(e) => setSettleAmount(parseFloat(e.target.value) || 0)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono"
                />
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Settlement Notes (e.g. Adjusted against woven lot)</label>
                <input
                  type="text"
                  placeholder="Deducted against delivery of 200m woven silk roll"
                  value={settleNotes || ''}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSettleModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  Confirm Settlement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RECEIVE CUSTOMER PAYMENT ON ACCOUNT (FROM -> TO ROUTING) */}
      {showReceivePaymentModal && selectedCustomerForPayment && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-3.5 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  <span>Receive Customer Payment (From ➔ To)</span>
                </h3>
                <p className="text-[11px] text-slate-500">Live Double-Entry Accounting Routing</p>
              </div>
              <button
                type="button"
                onClick={() => setShowReceivePaymentModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReceiveCustomerPayment} className="space-y-3 text-xs">
              {/* FROM (Source Customer Account) */}
              <div className="p-3 bg-rose-50 rounded-lg border border-rose-200 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold text-rose-800 uppercase tracking-wider">
                  <span className="flex items-center gap-1">
                    <Users className="w-3 h-3 text-rose-600" />
                    FROM (Customer Receivable):
                  </span>
                  <span className="bg-rose-100 text-rose-800 px-1.5 py-0.2 rounded font-mono">Asset (Cr)</span>
                </div>
                <div className="font-bold text-slate-900 text-sm">{selectedCustomerForPayment.name}</div>
                <div className="text-[11px] text-slate-500 font-mono">{selectedCustomerForPayment.phone || 'No phone recorded'}</div>
                <div className="flex items-center justify-between pt-1 border-t border-rose-200 text-rose-900 font-mono">
                  <span>Current Outstanding Due:</span>
                  <span className="font-bold text-sm">{currency} {Number(selectedCustomerForPayment.outstandingBalance || 0).toFixed(2)}</span>
                </div>
                {receivedPaymentAmount > 0 && (
                  <div className="flex items-center justify-between text-[10px] font-mono text-emerald-700">
                    <span>Balance After Payment:</span>
                    <span className="font-bold">
                      {currency} {Math.max(0, Number(selectedCustomerForPayment.outstandingBalance || 0) - receivedPaymentAmount).toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              {/* PAYMENT AMOUNT */}
              <div>
                <label className="text-slate-700 font-bold block mb-1">Payment Amount Received ({currency}) *</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={Number(selectedCustomerForPayment?.outstandingBalance || 0)}
                    required
                    value={receivedPaymentAmount ?? 0}
                    onChange={(e) => setReceivedPaymentAmount(parseFloat(e.target.value) || 0)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono focus:ring-1 focus:ring-emerald-500 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setReceivedPaymentAmount(Number(selectedCustomerForPayment.outstandingBalance || 0))}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-0.5 text-[10px] font-bold bg-slate-200 hover:bg-slate-300 text-slate-700 rounded cursor-pointer"
                  >
                    Clear Full Dues
                  </button>
                </div>
              </div>

              {/* PAYMENT METHOD */}
              <div>
                <label className="text-slate-700 font-bold block mb-1">Payment Method</label>
                <select
                  value={paymentMode || 'cash'}
                  onChange={(e) => {
                    const newMode = e.target.value as any;
                    setPaymentMode(newMode);
                    if (newMode === 'cash') {
                      setReceivePaymentDestination('cash_drawer');
                    } else {
                      setReceivePaymentDestination('bank_account');
                    }
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium"
                >
                  <option value="cash">Cash (Auto Cash Drawer Float Inflow)</option>
                  <option value="card">Card Terminal / POS Swipe</option>
                  <option value="cheque">Bank Cheque (Registers in Vault &amp; Updates Account)</option>
                  <option value="upi">Online Bank Transfer / UPI</option>
                </select>
              </div>

              {paymentMode === 'cheque' && (
                <div className="p-2.5 bg-indigo-50/70 rounded-lg border border-indigo-200 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-slate-700 font-bold block mb-0.5 text-[11px]">Cheque Number *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. CHQ-550192"
                        value={recChequeNumber}
                        onChange={(e) => setRecChequeNumber(e.target.value)}
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 font-bold block mb-0.5 text-[11px]">Due / Maturity Date</label>
                      <input
                        type="date"
                        value={recChequeDueDate}
                        onChange={(e) => setRecChequeDueDate(e.target.value)}
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded font-mono text-slate-900"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-slate-700 font-bold block mb-0.5 text-[11px]">Customer Issuing Bank</label>
                    <input
                      type="text"
                      placeholder="e.g. Commercial Bank / HNB"
                      value={recChequeBank}
                      onChange={(e) => setRecChequeBank(e.target.value)}
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900"
                    />
                  </div>
                  <label className="flex items-start gap-2 text-[11px] text-indigo-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recChequeDeductNow}
                      onChange={(e) => setRecChequeDeductNow(e.target.checked)}
                      className="mt-0.5 rounded text-indigo-600"
                    />
                    <span>
                      Deduct customer receivable immediately (provisional). If unchecked, deducts only when cheque passes/clears. Bouncing always recalculates automatically.
                    </span>
                  </label>
                </div>
              )}

              {/* TO (Destination Routing Selector) */}
              <div className="p-3 bg-emerald-50/70 rounded-lg border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                  <span className="flex items-center gap-1">
                    <ArrowRight className="w-3 h-3 text-emerald-600" />
                    TO (Destination Asset Account):
                  </span>
                  <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-mono">Asset (Dr)</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setReceivePaymentDestination('cash_drawer')}
                    className={`py-1.5 px-2 rounded-md font-bold text-xs flex items-center justify-center gap-1 border cursor-pointer transition-all ${
                      receivePaymentDestination === 'cash_drawer'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <DollarSign className="w-3.5 h-3.5" />
                    <span>Store Cash Drawer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReceivePaymentDestination('bank_account');
                      if (!receivePaymentBankId && bankAccounts.length > 0) {
                        setReceivePaymentBankId(bankAccounts[0].id);
                      }
                    }}
                    className={`py-1.5 px-2 rounded-md font-bold text-xs flex items-center justify-center gap-1 border cursor-pointer transition-all ${
                      receivePaymentDestination === 'bank_account'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Bank Account</span>
                  </button>
                </div>

                {receivePaymentDestination === 'bank_account' && (
                  <div className="pt-1">
                    <select
                      value={receivePaymentBankId || ''}
                      onChange={(e) => setReceivePaymentBankId(e.target.value)}
                      className="w-full px-2 py-1 bg-white border border-emerald-300 rounded text-xs font-semibold text-slate-900"
                    >
                      {bankAccounts.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bankName} - A/C ...{(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)} (Bal: {currency} {Number(b.currentBalance ?? (b as any).balance ?? 0).toFixed(2)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* DOUBLE-ENTRY IMPACT CARD */}
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-1 font-mono text-[11px]">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 uppercase">
                  <span>Double-Entry Impact:</span>
                  <span className="text-emerald-700 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Balanced Entry
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span className="text-emerald-700 font-bold">DEBIT (+):</span>
                  <span>
                    {receivePaymentDestination === 'bank_account'
                      ? `Bank (${bankAccounts.find((b) => b.id === receivePaymentBankId)?.bankName || 'Bank'})`
                      : 'Cash Drawer Float'}{' '}
                    <strong className="text-emerald-700">+{currency} {Number(receivedPaymentAmount || 0).toFixed(2)}</strong>
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span className="text-rose-700 font-bold">CREDIT (-):</span>
                  <span>
                    Receivable ({selectedCustomerForPayment.name}){' '}
                    <strong className="text-rose-700">-{currency} {Number(receivedPaymentAmount || 0).toFixed(2)}</strong>
                  </span>
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isReceivingCustomerPayment}
                  onClick={() => setShowReceivePaymentModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReceivingCustomerPayment}
                  className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isReceivingCustomerPayment ? 'Posting...' : 'Confirm Settlement'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RECORD MANUAL SALE */}
      {showAddSaleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-lg w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-indigo-600" />
                <h3 className="font-bold text-slate-900 text-sm">Record Manual Sale Entry</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddSaleModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManualSale} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Invoice / Receipt #</label>
                  <input
                    type="text"
                    required
                    value={newManualSale.invoiceNumber || ''}
                    placeholder="e.g. MFS261110001"
                    onChange={(e) => setNewManualSale({ ...newManualSale, invoiceNumber: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono font-bold text-slate-900"
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">Format: branchcodeyymmddxxx</span>
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Date & Time</label>
                  <input
                    type="text"
                    required
                    value={newManualSale.date || ''}
                    onChange={(e) => setNewManualSale({ ...newManualSale, date: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Customer Name</label>
                  <input
                    type="text"
                    required
                    value={newManualSale.customerName || ''}
                    onChange={(e) => setNewManualSale({ ...newManualSale, customerName: e.target.value })}
                    placeholder="Walk-in Retail Customer"
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Phone Number (Optional)</label>
                  <input
                    type="tel"
                    value={newManualSale.customerPhone || ''}
                    onChange={(e) => setNewManualSale({ ...newManualSale, customerPhone: e.target.value })}
                    placeholder="+91 / +1 ..."
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Branch Location</label>
                  <select
                    value={newManualSale.locationId || ''}
                    onChange={(e) => setNewManualSale({ ...newManualSale, locationId: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Grand Total ({currency}) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={newManualSale.grandTotal ?? 0}
                    onChange={(e) => setNewManualSale({ ...newManualSale, grandTotal: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono font-black text-slate-900 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Payment Status</label>
                  <select
                    value={newManualSale.paymentStatus || 'paid'}
                    onChange={(e) => setNewManualSale({ ...newManualSale, paymentStatus: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 capitalize font-medium"
                  >
                    <option value="paid">Paid Full (Settled)</option>
                    <option value="credit">Credit (Pending)</option>
                    <option value="partial">Partial Payment</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Payment Method</label>
                  <select
                    value={newManualSale.paymentMethod || 'cash'}
                    onChange={(e) => setNewManualSale({ ...newManualSale, paymentMethod: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 uppercase font-medium"
                  >
                    <option value="cash">Cash (Register Inflow)</option>
                    <option value="card">Card / POS Terminal</option>
                    <option value="upi">UPI / QR Code</option>
                    <option value="cheque">Bank Cheque</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Notes / Description</label>
                <input
                  type="text"
                  placeholder="e.g. 5m Raw Silk roll direct retail walk-in sale"
                  value={newManualSale.customNotes || ''}
                  onChange={(e) => setNewManualSale({ ...newManualSale, customNotes: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAddSaleModal(false)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  Save Sale Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT SALE DETAILS */}
      {editingSale && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <Edit className="w-4 h-4 text-amber-600" />
                <h3 className="font-bold text-slate-900 text-sm">Edit Invoice #{editingSale.invoiceNumber}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingSale(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditSale} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Invoice Number</label>
                  <input
                    type="text"
                    required
                    value={editSaleForm.invoiceNumber || ''}
                    onChange={(e) => setEditSaleForm({ ...editSaleForm, invoiceNumber: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Date</label>
                  <input
                    type="text"
                    required
                    value={editSaleForm.date || ''}
                    onChange={(e) => setEditSaleForm({ ...editSaleForm, date: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Customer Name</label>
                <input
                  type="text"
                  required
                  value={editSaleForm.customerName || ''}
                  onChange={(e) => setEditSaleForm({ ...editSaleForm, customerName: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Customer Phone</label>
                  <input
                    type="tel"
                    value={editSaleForm.customerPhone || ''}
                    onChange={(e) => setEditSaleForm({ ...editSaleForm, customerPhone: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-bold block mb-1">Grand Total ({currency})</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={editSaleForm.grandTotal ?? 0}
                    onChange={(e) => setEditSaleForm({ ...editSaleForm, grandTotal: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded font-mono font-bold text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Payment Status</label>
                <select
                  value={editSaleForm.paymentStatus || 'paid'}
                  onChange={(e) => setEditSaleForm({ ...editSaleForm, paymentStatus: e.target.value as any })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 capitalize font-medium"
                >
                  <option value="paid">Paid Full (Settled)</option>
                  <option value="credit">Credit (Pending)</option>
                  <option value="partial">Partial Payment</option>
                </select>
              </div>

              <div>
                <label className="text-slate-700 font-bold block mb-1">Notes / Remarks</label>
                <input
                  type="text"
                  value={editSaleForm.customNotes || ''}
                  onChange={(e) => setEditSaleForm({ ...editSaleForm, customNotes: e.target.value })}
                  placeholder="Additional order or receipt remarks"
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingSale(null)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VOID SALE CONFIRMATION */}
      {saleToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Void Sale Invoice?</h3>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to void Invoice{' '}
              <strong className="font-mono text-slate-900">#{saleToDelete.invoiceNumber}</strong> for{' '}
              <strong className="text-slate-900">{saleToDelete.customerName || 'Retail Customer'}</strong> ({currency} {Number(saleToDelete.grandTotal || 0).toFixed(2)})?
            </p>

            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-[11px] text-rose-800 space-y-1">
              <div>This posts an offsetting General Ledger reversal, removes the bill from active sales &amp; P&amp;L totals, and preserves an immutable VOIDED audit record.</div>
              <div className="text-emerald-800 font-bold flex items-center gap-1 pt-0.5">
                <span>✓ All sold fabric items ({saleToDelete.items?.length || 0} item{saleToDelete.items?.length === 1 ? '' : 's'}) will automatically restock into showroom inventory.</span>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                Void Reason (Audit Trail)
              </label>
              <input
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Duplicate entry or customer cancelled at counter"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs focus:ring-2 focus:ring-rose-400 focus:outline-hidden"
              />
            </div>

            {voidError && (
              <div className="p-2 bg-rose-100 border border-rose-300 rounded text-[11px] text-rose-900 font-semibold">
                {voidError}
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                disabled={isVoidingSale}
                onClick={() => {
                  setVoidError(null);
                  setSaleToDelete(null);
                }}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Keep Record
              </button>
              <button
                type="button"
                disabled={isVoidingSale}
                onClick={handleConfirmDeleteSale}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isVoidingSale ? 'Voiding...' : 'Confirm Void'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE SUPPLIER TRANSACTION CONFIRMATION */}
      {supplierTxToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Purchase Record?</h3>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete Voucher{' '}
              <strong className="font-mono text-slate-900">
                #{supplierTxToDelete.referenceNumber || supplierTxToDelete.id}
              </strong>{' '}
              from supplier <strong className="text-slate-900">{supplierTxToDelete.supplierName}</strong> ({currency}{' '}
              {Number(supplierTxToDelete.amount || 0).toFixed(2)})?
            </p>

            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-[11px] text-rose-800 space-y-1">
              <div>This record will be permanently deleted from Cloud Firestore database and ledger reports.</div>
            </div>

            {purchasesDeletionError && (
              <div className="p-2 bg-rose-100 border border-rose-300 rounded text-xs text-rose-900 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-700" />
                <span>{purchasesDeletionError}</span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                disabled={isDeletingSupplierTx}
                onClick={() => {
                  setPurchasesDeletionError(null);
                  setSupplierTxToDelete(null);
                }}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Keep Record
              </button>
              <button
                type="button"
                disabled={isDeletingSupplierTx}
                onClick={handleConfirmDeleteSupplierTx}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isDeletingSupplierTx && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isDeletingSupplierTx ? 'Deleting...' : 'Confirm Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE CASH / EXPENSE ENTRY CONFIRMATION */}
      {cashTxToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Cash / Expense Entry?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently delete <strong className="text-slate-900">{cashTxToDelete.description || cashTxToDelete.category}</strong> ({currency}{' '}
              {Number(cashTxToDelete.amount || 0).toFixed(2)}) dated <span className="font-mono">{cashTxToDelete.date}</span>?
            </p>
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-[11px] text-rose-800">
              This will remove the transaction from the Cash Flow Register, Expense Reports, and P&amp;L statements.
            </div>
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setCashTxToDelete(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer"
              >
                Keep Record
              </button>
              <button
                type="button"
                onClick={async () => {
                  const label = cashTxToDelete.description || cashTxToDelete.category;
                  await deleteCashTransaction(cashTxToDelete.id);
                  setCashTxToDelete(null);
                  setAccountingPrintToast(`Deleted cash/expense entry: ${label}`);
                  setTimeout(() => setAccountingPrintToast(null), 2500);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CLEAR ALL CASH LEDGER CONFIRMATION */}
      {showClearCashConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 border border-slate-200 space-y-3">
            <div className="flex items-center gap-2 text-rose-700 border-b border-slate-200 pb-2.5">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-semibold text-slate-900 text-sm">Clear Entire Cash Flow Ledger?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will delete all {cashTransactions.length} cash register transactions across local &amp; cloud storage and zero out active shift cash carryovers so Physical Cash Drawer balances read <strong className="font-mono tabular-nums text-slate-900">{currency} 0.00</strong>.
            </p>
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowClearCashConfirmModal(false)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded text-xs hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clearAllCashTransactions();
                  setShowClearCashConfirmModal(false);
                  setAccountingPrintToast('Cash Flow Ledger cleared and balances zeroed');
                  setTimeout(() => setAccountingPrintToast(null), 2500);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded text-xs cursor-pointer"
              >
                Confirm Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE CHEQUE CONFIRMATION */}
      {chequeToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Cheque Record?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently remove Cheque <strong className="font-mono text-slate-900">#{chequeToDelete.chequeNumber}</strong> ({chequeToDelete.partyName},{' '}
              {currency} {Number(chequeToDelete.amount || 0).toFixed(2)}) from the Cheque Registry?
            </p>
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setChequeToDelete(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer"
              >
                Keep Record
              </button>
              <button
                type="button"
                onClick={() => {
                  const num = chequeToDelete.chequeNumber;
                  deleteCheque(chequeToDelete.id);
                  setChequeToDelete(null);
                  setAccountingPrintToast(`Deleted cheque #${num}`);
                  setTimeout(() => setAccountingPrintToast(null), 2500);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE HAND EXCHANGE CONFIRMATION */}
      {handExchangeToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Hand Exchange Record?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently remove hand exchange with <strong className="text-slate-900">{handExchangeToDelete.partyName}</strong> ({currency}{' '}
              {Number(handExchangeToDelete.amount || 0).toFixed(2)})?
            </p>
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setHandExchangeToDelete(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer"
              >
                Keep Record
              </button>
              <button
                type="button"
                onClick={async () => {
                  const party = handExchangeToDelete.partyName;
                  await deleteHandExchange(handExchangeToDelete.id);
                  setHandExchangeToDelete(null);
                  setAccountingPrintToast(`Deleted hand exchange for ${party}`);
                  setTimeout(() => setAccountingPrintToast(null), 2500);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CLEAR ALL PURCHASES CONFIRMATION */}
      {showClearAllPurchasesConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Purge All Purchase Bills?</h3>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              This will permanently delete all <strong className="text-slate-900">{supplierTransactions.length}</strong>{' '}
              purchase vouchers and vendor bills from the Cloud Firestore database.
            </p>

            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-[11px] text-rose-800 space-y-1">
              <div>Action cannot be undone. All purchase histories and vendor ledger vouchers will be reset.</div>
            </div>

            {purchasesDeletionError && (
              <div className="p-2 bg-rose-100 border border-rose-300 rounded text-xs text-rose-900 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-700" />
                <span>{purchasesDeletionError}</span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                disabled={isClearingAllPurchases}
                onClick={() => {
                  setPurchasesDeletionError(null);
                  setShowClearAllPurchasesConfirm(false);
                }}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearingAllPurchases}
                onClick={handleConfirmClearAllPurchases}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isClearingAllPurchases && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isClearingAllPurchases ? 'Purging...' : 'Purge All Records'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedSaleForSlip && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-sm w-full shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in duration-150">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-indigo-400" />
                <span className="font-bold text-xs">Receipt Slip #{selectedSaleForSlip.invoiceNumber}</span>
              </div>
              <button
                onClick={() => setSelectedSaleForSlip(null)}
                className="text-slate-400 hover:text-white p-1 rounded transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Thermal Receipt Paper Look */}
            <div className="p-4 bg-slate-50 font-mono text-xs space-y-3 max-h-[70vh] overflow-y-auto">
              <div className="text-center border-b border-dashed border-slate-300 pb-2.5">
                <div
                  className="font-black text-sm uppercase text-slate-900 tracking-wider"
                  style={getOrgNameFontCssStyle(storeSettings)}
                >
                  {storeSettings.businessName || 'ROYAL SILK MILLS'}
                </div>
                <div className="text-[10px] text-slate-500">{currentLocation.address}</div>
                <div className="text-[10px] text-slate-500">Tax ID: {storeSettings.gstinTaxId || 'TX-9921-M1'}</div>
                <div className="text-[10px] text-slate-500">Ph: {currentLocation.phone}</div>
              </div>

              <div className="border-b border-dashed border-slate-300 pb-2 space-y-0.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Bill No:</span>
                  <span className="font-bold text-slate-900">#{selectedSaleForSlip.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Date:</span>
                  <span className="text-slate-700">{selectedSaleForSlip.date}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer:</span>
                  <span className="font-bold text-slate-900">{selectedSaleForSlip.customerName}</span>
                </div>
                {selectedSaleForSlip.customerPhone && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Phone:</span>
                    <span className="text-slate-700">{selectedSaleForSlip.customerPhone}</span>
                  </div>
                )}
                {selectedSaleForSlip.customNotes && (
                  <div className="pt-1 text-[10px] text-indigo-700 font-sans italic">
                    Note: {selectedSaleForSlip.customNotes}
                  </div>
                )}
              </div>

              {/* Items List */}
              <div className="space-y-1.5 border-b border-dashed border-slate-300 pb-2">
                <div className="flex justify-between text-[10px] font-bold text-slate-500 uppercase">
                  <span>Item</span>
                  <span>Total</span>
                </div>
                {(selectedSaleForSlip.items || []).map((it, idx) => {
                  const unitPrice = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
                  const itemTotal = (it as any).total ?? ((it.quantity || 1) * unitPrice);
                  return (
                    <div key={idx} className="flex justify-between text-[11px]">
                      <div className="flex-1 pr-2">
                        <div className="font-bold text-slate-800">{it.fabric?.name || 'Item'}</div>
                        <div className="text-[10px] text-slate-500">
                          {it.quantity || 1}m @ {currency} {Number(unitPrice || 0).toFixed(2)}/m
                        </div>
                      </div>
                      <div className="font-bold text-slate-900 whitespace-nowrap">
                        {currency} {Number(itemTotal || 0).toFixed(2)}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Total Calculation */}
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal:</span>
                  <span>{currency} {Number(selectedSaleForSlip.subtotal ?? 0).toFixed(2)}</span>
                </div>
                {(selectedSaleForSlip.taxTotal ?? 0) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Tax (GST/VAT):</span>
                    <span>{currency} {Number(selectedSaleForSlip.taxTotal ?? 0).toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-black text-sm text-slate-900 pt-1 border-t border-slate-400">
                  <span>GRAND TOTAL:</span>
                  <span>{currency} {Number(selectedSaleForSlip.grandTotal ?? 0).toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="p-3 bg-white border-t border-slate-200 flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleReprintReceipt(selectedSaleForSlip)}
                className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Receipt</span>
              </button>

              {selectedSaleForSlip.customerPhone && (
                <button
                  type="button"
                  onClick={() => {
                    sendWhatsAppNotification(
                      selectedSaleForSlip.customerPhone,
                      `Hello ${selectedSaleForSlip.customerName}, thank you for shopping with ${storeSettings.businessName}! Your receipt #${selectedSaleForSlip.invoiceNumber} for ${currency} ${Number(selectedSaleForSlip.grandTotal ?? 0).toFixed(2)} is ready.`
                    );
                  }}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  title="Share invoice on WhatsApp"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showEquityBreakdownModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-400" />
                <div>
                  <h3 className="font-bold text-sm">Net Owner Equity — Balance Sheet Breakdown</h3>
                  <p className="text-[10px] text-slate-300">Enterprise-wide Assets minus Liabilities across all branches</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEquityBreakdownModal(false)}
                className="text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Assets */}
                <div className="border border-emerald-200 rounded-lg bg-emerald-50/40 p-3 space-y-2">
                  <div className="flex items-center justify-between border-b border-emerald-200 pb-1.5">
                    <span className="font-extrabold text-emerald-900 uppercase text-[10px] tracking-wider">Total Assets (+)</span>
                    <span className="font-mono font-bold text-emerald-700">{currency} {Number(financialSummary.totalAssets || 0).toFixed(2)}</span>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-600">
                        {isGlobalLocation ? 'Physical Cash Drawers (All Branches)' : `Physical Cash Drawer (${operationalLocation.name})`}
                      </span>
                      <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.totalCashInAllRegisters || 0).toFixed(2)}</span>
                    </div>
                    {financialSummary.cashByLocation.length > 1 && (
                      <div className="pl-2.5 border-l-2 border-emerald-200 space-y-0.5 text-[10px] text-slate-500">
                        {financialSummary.cashByLocation.map((loc) => (
                          <div key={loc.locationId} className="flex justify-between">
                            <span>{loc.locationName}</span>
                            <span className="font-mono">{currency} {loc.balance.toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-600">Bank Accounts Liquidity</span>
                      <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.totalBankLiquidity || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Inventory Valuation (Cost Basis)</span>
                      <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.inventoryAssetValue || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Customer Credit Receivables</span>
                      <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.totalReceivables || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Cheques in Hand (Pending / Deposited)</span>
                      <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.totalChequesInHand || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Hand Advances Lent</span>
                      <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.handExchangeLentOutstanding || 0).toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                {/* Liabilities */}
                <div className="border border-rose-200 rounded-lg bg-rose-50/40 p-3 space-y-2 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between border-b border-rose-200 pb-1.5">
                      <span className="font-extrabold text-rose-900 uppercase text-[10px] tracking-wider">Total Liabilities (-)</span>
                      <span className="font-mono font-bold text-rose-700">{currency} {Number(financialSummary.totalLiabilities || 0).toFixed(2)}</span>
                    </div>
                    <div className="space-y-1.5 text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Supplier / Vendor Payables</span>
                        <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.totalSupplierPayables || 0).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Post-Dated Cheques Issued (Pending)</span>
                        <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.totalChequesIssued || 0).toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Hand Exchanges Borrowed</span>
                        <span className="font-mono font-semibold text-slate-900">{currency} {Number(financialSummary.handExchangeBorrowedOutstanding || 0).toFixed(2)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 p-2.5 rounded-lg bg-white border border-slate-200 text-[10px] text-slate-600 leading-relaxed">
                    <strong className="text-slate-800 block mb-0.5">Accounting Integrity Formula</strong>
                    Equity = (All-Branch Physical Cash + Bank Balances + Stock at Cost + Receivables + Cheques Receivable + Hand Advances) − (Supplier Payables + Issued Cheques + Hand Borrowings). Pure bank transfers never inflate physical drawer cash.
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">Computed Net Owner Equity</span>
                  <span className="text-[11px] font-mono text-slate-600">
                    {currency} {Number(financialSummary.totalAssets || 0).toFixed(2)} − {currency} {Number(financialSummary.totalLiabilities || 0).toFixed(2)}
                  </span>
                </div>
                <span className={`text-xl font-black font-mono ${financialSummary.netOwnerEquity >= 0 ? 'text-blue-900' : 'text-rose-700'}`}>
                  {currency} {Number(financialSummary.netOwnerEquity || 0).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setShowEquityBreakdownModal(false)}
                className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-xs cursor-pointer"
              >
                Close Breakdown
              </button>
            </div>
          </div>
        </div>
      )}

      {accountingPrintToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-slate-700 animate-in fade-in slide-in-from-bottom-2 duration-150">
          <Printer className="w-5 h-5 text-indigo-400 shrink-0" />
          <div>
            <div className="text-xs font-bold">{accountingPrintToast}</div>
            <div className="text-[10px] text-slate-300">Spooling to configured printer</div>
          </div>
        </div>
      )}
    </div>
  );
};
