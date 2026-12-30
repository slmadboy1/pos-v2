import React, { useState, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { Supplier, SupplierTransaction, BankAccount, VendorReturn, SupplierPaymentReminder } from '../../types';
import {
  Building2,
  Users,
  CreditCard,
  Plus,
  Search,
  CheckCircle2,
  AlertCircle,
  FileText,
  DollarSign,
  TrendingUp,
  X,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Landmark,
  Wallet,
  Receipt,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Filter,
  RotateCcw,
  Printer,
  PackageX,
  Share2,
  Bell,
  Clock,
  Repeat,
  Trash2,
  Edit,
  AlertTriangle,
  Download,
  FileCheck,
  ShieldCheck,
  ArrowRightLeft,
  Layers,
  List,
} from 'lucide-react';
import { VendorReturnModal } from './VendorReturnModal';
import { executePrintDebitNote, executePrintVendorLedger } from '../../utils/printReceipt';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  buildVendorDeletionImpact,
  exportVendorFullArchive,
  VendorBackupReceipt,
} from '../../utils/vendorBackupUtils';
import {
  groupSupplierLedgerTransactions,
  GroupedLedgerEntry,
  computeVendorLedgerStatement,
  resolveCustomerVendorData,
  computeCustomerVendorLedgerStatement,
  CustomerVendorResolvedData,
} from '../../utils/vendorLedgerUtils';
import {
  SupplierFormState,
  createEmptySupplierFormState,
  supplierToFormState,
  formStateToSupplierUpdates,
} from '../../utils/vendorProfileUtils';
import {
  computePartyPendingChequeTotals,
  isChequeAvailableForThirdPartyEndorsement,
} from '../../utils/chequeAccountingUtils';

export const VendorManager: React.FC = () => {
  const {
    storeSettings,
    suppliers,
    addSupplierAuthoritative,
    updateSupplierAuthoritative,
    addVendorCategory,
    deleteSupplier,
    supplierTransactions,
    supplierInvoices = [],
    deleteSupplierTransaction,
    recordSupplierPayment,
    bankAccounts,
    addBankAccount,
    updateBankAccountBalance,
    deleteBankAccount,
    vendorReturns,
    updateVendorReturnStatus,
    deleteVendorReturn,
    currentLocation,
    operationalLocation,
    getRegisterBalance,
    sendWhatsAppNotification,
    supplierPaymentReminders = [],
    addSupplierPaymentReminder,
    updateSupplierPaymentReminder,
    deleteSupplierPaymentReminder,
    navigationTarget,
    clearNavigationTarget,
    inwardPurchaseOrders = [],
    purchaseOrders = [],
    goodsReceivedNotes = [],
    fabrics = [],
    cheques = [],
    customers = [],
    customerCreditAccounts = [],
    customerCreditTxs = [],
    sales = [],
    returns = [],
    recordCustomerCreditPayment,
    navigateTo,
    currentUser,
    checkModuleFeature,
  } = useApp();

  const canManageVendors = checkModuleFeature('vendors', 'manage_vendors');
  const canVendorPayments = checkModuleFeature('vendors', 'vendor_payments');
  const canDebitNotes = checkModuleFeature('vendors', 'debit_notes');
  const canDeleteVendor = checkModuleFeature('vendors', 'delete_vendor');

  const activeBranch = operationalLocation || currentLocation;
  const currency = getCurrencySymbol(storeSettings);

  const [activeTab, setActiveTab] = useState<'suppliers' | 'ledger' | 'reminders' | 'returns' | 'banks'>('suppliers');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [vendorViewMode, setVendorViewMode] = useState<'by_category' | 'flat'>('by_category');
  const [showNewCategoryInline, setShowNewCategoryInline] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryError, setNewCategoryError] = useState<string | null>(null);
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [supplierSaveError, setSupplierSaveError] = useState<string | null>(null);
  const [isSavingEditSupplier, setIsSavingEditSupplier] = useState(false);
  const [editSupplierSaveError, setEditSupplierSaveError] = useState<string | null>(null);

  // Handle incoming deep link navigation target
  React.useEffect(() => {
    if (navigationTarget?.tab === 'vendors') {
      const targetToken = navigationTarget.billNumber || navigationTarget.filter || '';
      if (navigationTarget.subTab === 'returns') {
        setActiveTab('returns');
        setRtvStatusFilter('All');
        if (targetToken) {
          setRtvSearchQuery(targetToken);
        }
      } else if (navigationTarget.subTab === 'ledger') {
        setActiveTab('ledger');
        setLedgerTypeFilter('all');
        setLedgerPage(1);
        if (targetToken) {
          setLedgerSearchQuery(targetToken);
        }
      } else if (navigationTarget.subTab === 'reminders') {
        setActiveTab('reminders');
        setReminderFilterStatus('active');
        setReminderFilterType('all');
        setReminderSearch(targetToken);
      } else {
        setActiveTab('suppliers');
        setCategoryFilter('All');
        if (targetToken) {
          setSearchQuery(targetToken);
        }
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, clearNavigationTarget]);

  // Supplier Payment Reminders Filtering & Modal
  const [reminderFilterStatus, setReminderFilterStatus] = useState<'all' | 'active' | 'completed'>('active');
  const [reminderFilterType, setReminderFilterType] = useState<'all' | 'specific_date' | 'recurrent'>('all');
  const [reminderSearch, setReminderSearch] = useState('');
  const [showAddReminderModal, setShowAddReminderModal] = useState(false);
  const [newReminderData, setNewReminderData] = useState<{
    supplierId: string;
    amount: number;
    reminderType: 'specific_date' | 'recurrent';
    specificDate: string;
    recurringFrequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly';
    nextDueDate: string;
    notes: string;
  }>({
    supplierId: '',
    amount: 500,
    reminderType: 'specific_date',
    specificDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    recurringFrequency: 'monthly',
    nextDueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    notes: '',
  });

  const today = new Date().toISOString().slice(0, 10);
  const dueOrOverdueReminders = useMemo(() => {
    return supplierPaymentReminders.filter((r) => r.status === 'active' && r.nextDueDate <= today);
  }, [supplierPaymentReminders, today]);

  // Vendor Returns & Debit Notes Filtering
  const [rtvSearchQuery, setRtvSearchQuery] = useState('');
  const [rtvStatusFilter, setRtvStatusFilter] = useState<string>('All');
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [selectedRtvForView, setSelectedRtvForView] = useState<VendorReturn | null>(null);

  // Modals
  const [showAddSupplierModal, setShowAddSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const paymentSubmitLockRef = useRef(false);
  const [collectCustomerModal, setCollectCustomerModal] = useState<{
    supplier: Supplier;
    customerId: string;
    customerName: string;
    customerPhone: string;
    outstandingBalance: number;
  } | null>(null);
  const [collectAmount, setCollectAmount] = useState<number>(0);
  const [collectMode, setCollectMode] = useState<'cash' | 'upi' | 'card' | 'bank_transfer'>('cash');
  const [collectBankId, setCollectBankId] = useState<string>('');
  const [collectRef, setCollectRef] = useState<string>('');
  const [collectNotes, setCollectNotes] = useState<string>('');
  const [collectError, setCollectError] = useState<string | null>(null);
  const [isCollectingPayment, setIsCollectingPayment] = useState(false);
  const collectSubmitLockRef = useRef(false);
  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [showPrintLedgerModal, setShowPrintLedgerModal] = useState(false);
  const [printLedgerSupplier, setPrintLedgerSupplier] = useState<Supplier | null>(null);
  const [ledgerPrintFromDate, setLedgerPrintFromDate] = useState<string>(() =>
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
  );
  const [ledgerPrintToDate, setLedgerPrintToDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [ledgerPrintError, setLedgerPrintError] = useState<string | null>(null);
  const [showAddBankModal, setShowAddBankModal] = useState(false);

  // Selected for modals
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [editSupplierForm, setEditSupplierForm] = useState<SupplierFormState>(() =>
    createEmptySupplierFormState()
  );

  // Deletion & Notification States
  const [supplierToDelete, setSupplierToDelete] = useState<Supplier | null>(null);
  const [vendorBackupReceipt, setVendorBackupReceipt] = useState<VendorBackupReceipt | null>(null);
  const [ackVendorCascade, setAckVendorCascade] = useState(false);
  const [supplierTxToDelete, setSupplierTxToDelete] = useState<GroupedLedgerEntry | null>(null);
  const [bankToDelete, setBankToDelete] = useState<BankAccount | null>(null);
  const [bankAdjustState, setBankAdjustState] = useState<{ account: BankAccount; mode: 'deposit' | 'withdraw' } | null>(null);
  const [bankAdjustAmount, setBankAdjustAmount] = useState<string>('1000');
  const [bankAdjustError, setBankAdjustError] = useState<string | null>(null);
  const [rtvToDelete, setRtvToDelete] = useState<VendorReturn | null>(null);
  const [vendorToast, setVendorToast] = useState<string | null>(null);

  // Bill-wise Ledger Filtering & Click-to-Expand Product Details
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<
    'all' | 'purchase_bill' | 'payment_made' | 'debit_note' | 'cheque_bounce_reversal'
  >('all');
  const [ledgerSearchQuery, setLedgerSearchQuery] = useState<string>('');
  const [ledgerPage, setLedgerPage] = useState<number>(1);
  const LEDGER_PAGE_SIZE = 50;
  const [expandedTxIds, setExpandedTxIds] = useState<Record<string, boolean>>({});
  const [expandedItemPageMap, setExpandedItemPageMap] = useState<Record<string, number>>({});
  const EXPANDED_ITEMS_PAGE_SIZE = 25;
  const toggleExpandTx = (txId: string) => {
    setExpandedTxIds((prev) => ({ ...prev, [txId]: !prev[txId] }));
  };
  const setExpandedItemPage = (txKey: string, nextPage: number) => {
    setExpandedItemPageMap((prev) => ({ ...prev, [txKey]: Math.max(1, nextPage) }));
  };

  React.useEffect(() => {
    setVendorBackupReceipt(null);
    setAckVendorCascade(false);
  }, [supplierToDelete?.id]);

  const supplierDeletionImpact = useMemo(() => {
    if (!supplierToDelete) return null;
    return buildVendorDeletionImpact(supplierToDelete, {
      supplierTransactions,
      inwardPurchaseOrders,
      purchaseOrders,
      goodsReceivedNotes,
      vendorReturns,
      supplierPaymentReminders,
      fabrics,
    });
  }, [
    supplierToDelete,
    supplierTransactions,
    inwardPurchaseOrders,
    purchaseOrders,
    goodsReceivedNotes,
    vendorReturns,
    supplierPaymentReminders,
    fabrics,
  ]);

  const showVendorToast = (msg: string) => {
    setVendorToast(msg);
    setTimeout(() => setVendorToast(null), 3000);
  };

  // Payment Form State
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<'cash' | 'bank_transfer' | 'cheque'>('bank_transfer');
  const [selectedBankId, setSelectedBankId] = useState<string>(bankAccounts[0]?.id || '');
  const [payRefNumber, setPayRefNumber] = useState<string>('');
  const [payNotes, setPayNotes] = useState<string>('');
  const [payChequeSource, setPayChequeSource] = useState<'own' | 'third_party'>('own');
  const [payChequeDueDate, setPayChequeDueDate] = useState<string>(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [paySelectedThirdPartyChequeId, setPaySelectedThirdPartyChequeId] = useState<string>('');
  const [payChequeDeductNow, setPayChequeDeductNow] = useState<boolean>(true);

  const availableThirdPartyCheques = useMemo(
    () => (cheques || []).filter(isChequeAvailableForThirdPartyEndorsement),
    [cheques]
  );

  const partyChequeTotals = useMemo(
    () => computePartyPendingChequeTotals(cheques || []),
    [cheques]
  );

  // New Supplier Form State
  const [newSupplier, setNewSupplier] = useState<SupplierFormState>(() =>
    createEmptySupplierFormState()
  );

  // New Bank Form State
  const [newBank, setNewBank] = useState<{
    bankName: string;
    accountNumber: string;
    accountType: BankAccount['accountType'];
    branch: string;
    currentBalance: number;
  }>({
    bankName: '',
    accountNumber: '',
    accountType: 'Current Account',
    branch: '',
    currentBalance: 10000,
  });

  // Calculate high-level KPIs
  const totalPayable = useMemo(() => {
    return suppliers.reduce((sum, s) => sum + (s.outstandingPayable || 0), 0);
  }, [suppliers]);

  const totalPurchases = useMemo(() => {
    return suppliers.reduce((sum, s) => sum + (s.totalPurchases || 0), 0);
  }, [suppliers]);

  const totalPaid = useMemo(() => {
    return suppliers.reduce((sum, s) => sum + Number(s.paidAmount || 0), 0);
  }, [suppliers]);

  const totalBankLiquidity = useMemo(() => {
    return bankAccounts.reduce((sum, b) => sum + Number(b.currentBalance ?? (b as any).balance ?? 0), 0);
  }, [bankAccounts]);

  // Filtered suppliers
  const filteredSuppliers = useMemo(() => {
    return suppliers.filter((s) => {
      const matchCat = categoryFilter === 'All' || s.category === categoryFilter;
      const q = searchQuery.toLowerCase();
      const matchSearch =
        (s.name && s.name.toLowerCase().includes(q)) ||
        (s.companyName && s.companyName.toLowerCase().includes(q)) ||
        (s.contactPerson && s.contactPerson.toLowerCase().includes(q)) ||
        (s.city && s.city.toLowerCase().includes(q)) ||
        (s.phone && s.phone.includes(q));
      return matchCat && matchSearch;
    });
  }, [suppliers, categoryFilter, searchQuery]);

  // Handle opening payment modal for a supplier
  const handleOpenPaymentModal = (supplier: Supplier) => {
    setSelectedSupplier(supplier);
    setPayAmount((supplier.outstandingPayable || 0) > 0 ? supplier.outstandingPayable : 500);
    setPayMethod('bank_transfer');
    setPayRefNumber(`TXN-BNK-${Math.floor(100000 + Math.random() * 900000)}`);
    setPayNotes(`Disbursement for supplier bill clearance`);
    setPayChequeSource('own');
    setPayChequeDueDate(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    setPaySelectedThirdPartyChequeId('');
    setPayChequeDeductNow(true);
    setPaymentError(null);
    setShowPaymentModal(true);
  };

  // Handle opening ledger modal
  const handleOpenLedgerModal = (supplier: Supplier) => {
    setSelectedSupplier(supplier);
    setShowLedgerModal(true);
  };

  // Handle opening Print Statement (Summary Ledger) modal
  const handleOpenPrintLedgerModal = (supplier: Supplier) => {
    const endStr = new Date().toISOString().slice(0, 10);
    const startStr = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    setPrintLedgerSupplier(supplier);
    setLedgerPrintFromDate(startStr);
    setLedgerPrintToDate(endStr);
    setLedgerPrintError(null);
    setShowPrintLedgerModal(true);
  };

  // Submit payment (with cash drawer availability guard for physical cash & 3rd-party cheque endorsement)
  const handleExecutePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier || paymentSubmitLockRef.current) return;
    setPaymentError(null);

    if (payMethod === 'cheque' && payChequeSource === 'third_party') {
      if (!paySelectedThirdPartyChequeId) {
        setPaymentError('Please select a received customer cheque to endorse to this supplier.');
        return;
      }
    } else if (payAmount <= 0) {
      setPaymentError('Please enter a valid payment amount (> 0).');
      return;
    }

    paymentSubmitLockRef.current = true;
    setIsSubmittingPayment(true);
    try {
      const selectedBank = bankAccounts.find((b) => b.id === selectedBankId);
      const res = await recordSupplierPayment(
        selectedSupplier.id,
        payAmount,
        payMethod,
        payRefNumber,
        payNotes,
        payMethod === 'cheque' && payChequeSource === 'third_party' ? undefined : selectedBankId,
        payMethod === 'cheque'
          ? {
              chequeDueDate: payChequeDueDate,
              bankName: selectedBank?.bankName,
              thirdPartyChequeId:
                payChequeSource === 'third_party' ? paySelectedThirdPartyChequeId : undefined,
              deductImmediately: payChequeDeductNow,
            }
          : undefined
      );

      if (!res.success) {
        setPaymentError(res.error || 'Unable to process payment. Please check drawer/bank/cheque availability.');
        return;
      }

      setShowPaymentModal(false);
      if (payMethod === 'cheque' && !payChequeDeductNow) {
        showVendorToast(
          `Registered cheque #${payRefNumber || 'CHQ'} (${currency} ${Number(payAmount || 0).toFixed(2)}) for "${selectedSupplier.name}" — deducts when passed`
        );
      } else {
        showVendorToast(`Settled ${currency} ${Number(payAmount || 0).toFixed(2)} for "${selectedSupplier.name}"`);
      }
    } finally {
      paymentSubmitLockRef.current = false;
      setIsSubmittingPayment(false);
    }
  };

  // Create a new vendor category directly inside Vendors & Mills
  const handleCreateVendorCategory = (e?: React.FormEvent, selectInModal = false) => {
    if (e) e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setNewCategoryError('Please enter a category name.');
      return;
    }
    if (vendorCategoryOptions.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setNewCategoryError(`Category "${trimmed}" already exists.`);
      return;
    }
    addVendorCategory(trimmed);
    setNewCategoryName('');
    setNewCategoryError(null);
    setShowNewCategoryInline(false);
    if (selectInModal) {
      setNewSupplier((prev) => ({ ...prev, category: trimmed as Supplier['category'] }));
    } else {
      setVendorViewMode('by_category');
      setCategoryFilter('All');
    }
    showVendorToast(`Created vendor category "${trimmed}"`);
  };

  // Submit new supplier (waits strictly for authoritative DB commit before showing success)
  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingSupplier) return;
    if (!newSupplier.name.trim()) {
      setSupplierSaveError('Please enter a vendor / supplier name.');
      showVendorToast('Please enter a vendor / supplier name');
      return;
    }

    setSupplierSaveError(null);
    setIsSavingSupplier(true);
    try {
      const createdPayload = formStateToSupplierUpdates(newSupplier);
      const res = await addSupplierAuthoritative({
        name: createdPayload.name || newSupplier.name.trim(),
        companyName: createdPayload.companyName || newSupplier.name.trim(),
        category: createdPayload.category || vendorCategoryOptions[0] || 'Weaving Mill',
        contactPerson: createdPayload.contactPerson || '',
        phone: createdPayload.phone || '',
        email: createdPayload.email || '',
        city: createdPayload.city || '',
        address: createdPayload.address || '',
        taxNumber: createdPayload.taxNumber || '',
        bankDetails: createdPayload.bankDetails,
        paymentTermsDays: createdPayload.paymentTermsDays,
        notes: createdPayload.notes || '',
      });

      if (!res.success) {
        const msg = res.error || 'Could not save vendor to database. Please retry.';
        setSupplierSaveError(msg);
        showVendorToast(`Failed to add vendor: ${msg}`);
        return;
      }

      setShowAddSupplierModal(false);
      setNewSupplier(createEmptySupplierFormState());
      setSupplierSaveError(null);
      showVendorToast(`Added vendor "${res.supplier?.name || createdPayload.name}"`);
    } finally {
      setIsSavingSupplier(false);
    }
  };

  // Open Edit Supplier modal
  const handleOpenEditSupplierModal = (supplier: Supplier) => {
    setEditSupplierSaveError(null);
    setEditingSupplier(supplier);
    setEditSupplierForm(supplierToFormState(supplier));
  };

  // Submit edited supplier (waits strictly for authoritative DB commit before showing success)
  const handleSaveEditedSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupplier || isSavingEditSupplier) return;
    if (!editSupplierForm.name.trim()) {
      setEditSupplierSaveError('Vendor / Mill Name is required.');
      showVendorToast('Vendor / Mill Name is required');
      return;
    }

    setEditSupplierSaveError(null);
    setIsSavingEditSupplier(true);
    try {
      const updates = formStateToSupplierUpdates(editSupplierForm, editingSupplier.name);
      const res = await updateSupplierAuthoritative(editingSupplier.id, updates);
      if (!res.success) {
        const msg = res.error || 'Could not update vendor in database. Please retry.';
        setEditSupplierSaveError(msg);
        showVendorToast(`Failed to update vendor: ${msg}`);
        return;
      }

      const committed = res.supplier || { ...editingSupplier, ...updates };
      setSelectedSupplier((prev) =>
        prev && prev.id === editingSupplier.id ? { ...prev, ...committed } : prev
      );
      showVendorToast(`Updated vendor "${committed.name || updates.name}"`);
      setEditingSupplier(null);
      setEditSupplierSaveError(null);
    } finally {
      setIsSavingEditSupplier(false);
    }
  };

  // Submit new bank account
  const handleCreateBank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBank.bankName.trim() || !newBank.accountNumber.trim()) {
      showVendorToast('Please enter bank name and account number.');
      return;
    }

    addBankAccount({
      bankName: newBank.bankName.trim(),
      accountNumber: newBank.accountNumber.trim(),
      accountType: newBank.accountType,
      branch: newBank.branch.trim(),
      currentBalance: Number(newBank.currentBalance) || 0,
      currency: 'USD',
    });

    setShowAddBankModal(false);
  };

  // Grouped Bill-Wise Ledger Entries (Purchases, Payments, Returns / Debit Notes)
  const groupedLedgerEntries = useMemo(() => {
    return groupSupplierLedgerTransactions(supplierTransactions, vendorReturns, currency, {
      suppliers,
      supplierInvoices,
      inwardPurchaseOrders,
      fabrics,
    });
  }, [supplierTransactions, vendorReturns, currency, suppliers, supplierInvoices, inwardPurchaseOrders, fabrics]);

  const filteredGroupedLedgerEntries = useMemo(() => {
    const q = ledgerSearchQuery.trim().toLowerCase();
    return groupedLedgerEntries.filter((entry) => {
      const matchesType = ledgerTypeFilter === 'all' || entry.type === ledgerTypeFilter;
      if (!matchesType) return false;
      if (!q) return true;
      return (
        (entry.supplierName || '').toLowerCase().includes(q) ||
        (entry.referenceNumber || '').toLowerCase().includes(q) ||
        (entry.itemsSummary || '').toLowerCase().includes(q) ||
        (entry.notes || '').toLowerCase().includes(q) ||
        entry.resolvedLineItems.some(
          (li) =>
            (li.fabricName || '').toLowerCase().includes(q) ||
            (li.fabricCode || '').toLowerCase().includes(q)
        )
      );
    });
  }, [groupedLedgerEntries, ledgerTypeFilter, ledgerSearchQuery]);

  React.useEffect(() => {
    setLedgerPage(1);
  }, [ledgerTypeFilter, ledgerSearchQuery]);

  const totalLedgerPages = Math.max(1, Math.ceil(filteredGroupedLedgerEntries.length / LEDGER_PAGE_SIZE));
  const safeLedgerPage = Math.min(ledgerPage, totalLedgerPages);
  const paginatedLedgerEntries = useMemo(() => {
    const start = (safeLedgerPage - 1) * LEDGER_PAGE_SIZE;
    return filteredGroupedLedgerEntries.slice(start, start + LEDGER_PAGE_SIZE);
  }, [filteredGroupedLedgerEntries, safeLedgerPage]);

  // Consolidated Transactions for selected supplier modal
  const supplierTransactionsList = useMemo(() => {
    if (!selectedSupplier) return [];
    return groupedLedgerEntries.filter((tx) => tx.supplierId === selectedSupplier.id);
  }, [groupedLedgerEntries, selectedSupplier]);

  // Synced Customer-Vendor resolved balances & unified statements (e.g. POS customers listed under category 'Customer')
  const customerVendorDataById = useMemo(() => {
    const map = new Map<string, CustomerVendorResolvedData>();
    suppliers.forEach((s) => {
      map.set(
        s.id,
        resolveCustomerVendorData(s, {
          customers,
          customerCreditAccounts,
          customerCreditTxs,
          sales,
          returns,
          supplierEntries: groupedLedgerEntries,
        })
      );
    });
    return map;
  }, [suppliers, customers, customerCreditAccounts, customerCreditTxs, sales, returns, groupedLedgerEntries]);

  const handleOpenCollectCustomerModal = (supplier: Supplier, cv: CustomerVendorResolvedData) => {
    const custId = cv.match?.customerId;
    if (!custId) {
      showVendorToast(`No linked POS customer account found for "${supplier.name}".`);
      return;
    }
    setCollectCustomerModal({
      supplier,
      customerId: custId,
      customerName: cv.match?.customerName || supplier.name,
      customerPhone: cv.match?.customerPhone || supplier.phone || '',
      outstandingBalance: cv.outstandingReceivable,
    });
    setCollectAmount(cv.outstandingReceivable > 0 ? cv.outstandingReceivable : 0);
    setCollectMode('cash');
    setCollectBankId(bankAccounts[0]?.id || '');
    setCollectRef(`REC-${Date.now().toString().slice(-5)}`);
    setCollectNotes(`Customer payment via Vendors tab (${supplier.name})`);
    setCollectError(null);
  };

  const handleExecuteCollectCustomerPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectCustomerModal || collectSubmitLockRef.current) return;
    if (collectAmount <= 0) {
      setCollectError('Please enter a valid collection amount (> 0).');
      return;
    }
    setCollectError(null);
    collectSubmitLockRef.current = true;
    setIsCollectingPayment(true);
    try {
      const destType = collectMode === 'cash' ? 'cash_drawer' : 'bank_account';
      const selectedBank = bankAccounts.find((b) => b.id === collectBankId);
      const res = await recordCustomerCreditPayment(
        collectCustomerModal.customerId,
        collectAmount,
        collectMode,
        collectRef.trim() || `REC-${Date.now().toString().slice(-5)}`,
        collectNotes.trim() || 'Balance settlement',
        destType,
        destType === 'bank_account' ? collectBankId : undefined,
        `${collectCustomerModal.customerName} (${collectCustomerModal.customerPhone || 'Customer'})`,
        destType === 'bank_account' && selectedBank
          ? `${selectedBank.bankName} - A/C ...${(selectedBank.accountNumber || (selectedBank as any).accountNumberMasked || '****').slice(-4)}`
          : `POS Cash Drawer (${activeBranch?.name || 'Store'})`
      );
      if (!res.success) {
        setCollectError(res.error || 'Unable to collect customer payment.');
        return;
      }
      setCollectCustomerModal(null);
      showVendorToast(
        `Collected ${currency} ${Number(collectAmount || 0).toFixed(2)} from "${collectCustomerModal.customerName}"`
      );
    } finally {
      collectSubmitLockRef.current = false;
      setIsCollectingPayment(false);
    }
  };

  const vendorCategoryOptions = useMemo(() => {
    const base = storeSettings?.vendorCategories || [
      'Weaving Mill',
      'Yarn Supplier',
      'Dyeing & Printing',
      'Handloom Cluster',
      'Imported Fabrics',
      'Wholesaler',
      'Accessories',
      'Customer',
    ];
    return base.includes('Customer') ? base : [...base, 'Customer'];
  }, [storeSettings?.vendorCategories]);

  const categories = useMemo(() => {
    return ['All', ...vendorCategoryOptions];
  }, [vendorCategoryOptions]);

  const drawerAvailableBalance = useMemo(() => {
    return getRegisterBalance(activeBranch.id);
  }, [getRegisterBalance, activeBranch.id]);

  const liveLedgerStatement = useMemo(() => {
    if (!showPrintLedgerModal || !printLedgerSupplier) return null;
    const effectiveFrom = ledgerPrintFromDate || '1970-01-01';
    const effectiveTo = ledgerPrintToDate || new Date().toISOString().slice(0, 10);
    const cv = customerVendorDataById.get(printLedgerSupplier.id);
    if (cv?.isCustomerVendor && cv.supplierPurchases === 0 && cv.supplierPayable === 0) {
      return computeCustomerVendorLedgerStatement(
        printLedgerSupplier,
        cv,
        effectiveFrom,
        effectiveTo
      );
    }
    return computeVendorLedgerStatement(
      printLedgerSupplier,
      supplierTransactions,
      effectiveFrom,
      effectiveTo
    );
  }, [
    showPrintLedgerModal,
    printLedgerSupplier,
    supplierTransactions,
    customerVendorDataById,
    ledgerPrintFromDate,
    ledgerPrintToDate,
  ]);

  return (
    <div className="w-full bg-[#f8fafc] min-h-screen text-slate-800 p-3 sm:p-5 font-sans space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                VENDOR & SUPPLIER MANAGEMENT
              </h1>
              <p className="text-xs text-slate-500">
                Textile mills, weavers, accounts payable, bank liquidity, and supplier purchase ledgers
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canDebitNotes && (
            <button
              id="btn-return-goods-rtv"
              onClick={() => {
                setSelectedSupplier(null);
                setShowReturnModal(true);
              }}
              className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Return Goods to Vendor (RTV)</span>
            </button>
          )}
          {canManageVendors && (
            <button
              id="btn-register-vendor"
              onClick={() => {
                setSupplierSaveError(null);
                setShowAddSupplierModal(true);
              }}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register New Vendor</span>
            </button>
          )}
          <button
            id="btn-add-bank-acc"
            onClick={() => setShowAddBankModal(true)}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs flex items-center gap-1.5 border border-slate-200 transition-colors"
          >
            <Landmark className="w-3.5 h-3.5 text-indigo-600" />
            <span>Add Bank Account</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold mb-1">
            <span>OUTSTANDING PAYABLES</span>
            <AlertCircle className={`w-3.5 h-3.5 ${totalPayable > 0 ? 'text-amber-500' : 'text-slate-400'}`} />
          </div>
          <div className="text-lg sm:text-xl font-black font-mono text-rose-700">
            {currency} {totalPayable.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Owed to textile suppliers & mills</div>
        </div>

        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold mb-1">
            <span>REGISTERED VENDORS</span>
            <Users className="w-3.5 h-3.5 text-indigo-500" />
          </div>
          <div className="text-lg sm:text-xl font-black font-mono text-slate-900">
            {suppliers.length} Active Mills
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            {suppliers.filter((s) => (s.outstandingPayable || 0) > 0).length} with active credit balance
          </div>
        </div>

        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold mb-1">
            <span>TOTAL PURCHASES YTD</span>
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div className="text-lg sm:text-xl font-black font-mono text-slate-900">
            {currency} {totalPurchases.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            Paid: {currency} {totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[11px] font-semibold mb-1">
            <span>BANK LIQUIDITY</span>
            <Landmark className="w-3.5 h-3.5 text-blue-500" />
          </div>
          <div className="text-lg sm:text-xl font-black font-mono text-blue-700">
            {currency} {totalBankLiquidity.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">Across {bankAccounts.length} operational accounts</div>
        </div>
      </div>

      {/* Reminders Alert Banner */}
      {dueOrOverdueReminders.length > 0 && (
        <div className="bg-amber-50 border-l-4 border-amber-500 p-3 rounded-lg flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="text-xs text-amber-900 font-bold">
              {dueOrOverdueReminders.length} supplier payment reminder(s) due or scheduled for payment!
            </span>
          </div>
          <button
            onClick={() => setActiveTab('reminders')}
            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded font-bold text-xs shadow-xs"
          >
            Review Reminders
          </button>
        </div>
      )}

      {/* Tabs Navigation */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 pt-2 rounded-t-xl">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setActiveTab('suppliers')}
            className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'suppliers'
                ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50 rounded-t'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Suppliers & Accounts ({suppliers.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('ledger')}
            className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'ledger'
                ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50 rounded-t'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Purchase & Payment Ledger ({supplierTransactions.length})</span>
          </button>
          <button
            id="tab-supplier-reminders"
            onClick={() => setActiveTab('reminders')}
            className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'reminders'
                ? 'border-amber-600 text-amber-700 bg-amber-50/50 rounded-t'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Payment Reminders ({supplierPaymentReminders.filter((r) => r.status === 'active').length})</span>
            {dueOrOverdueReminders.length > 0 && (
              <span className="w-2 h-2 rounded-full bg-amber-500 inline-block animate-pulse"></span>
            )}
          </button>
          <button
            id="tab-vendor-returns"
            onClick={() => setActiveTab('returns')}
            className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'returns'
                ? 'border-rose-600 text-rose-700 bg-rose-50/50 rounded-t'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Vendor Returns & Debit Notes ({vendorReturns?.length || 0})</span>
          </button>
          <button
            onClick={() => setActiveTab('banks')}
            className={`px-3 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'banks'
                ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50 rounded-t'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>Bank Accounts & Liquidity ({bankAccounts.length})</span>
          </button>
        </div>
      </div>

      {/* TAB 1: SUPPLIERS DIRECTORY & ACCOUNTS */}
      {activeTab === 'suppliers' && (() => {
        const allCategoriesForGrouping = Array.from(
          new Set([
            ...vendorCategoryOptions,
            ...suppliers.map((s) => s.category || 'Uncategorized'),
          ])
        );
        const visibleCategoryGroups =
          categoryFilter === 'All'
            ? allCategoriesForGrouping
            : allCategoriesForGrouping.filter((cat) => cat === categoryFilter);

        const renderSupplierRows = (list: Supplier[], showCategoryCol: boolean) =>
          list.map((supplier) => {
            const cv = customerVendorDataById.get(supplier.id);
            const isCustomerLinked = Boolean(cv?.isCustomerVendor);
            const hasPayable = Number(supplier.outstandingPayable || 0) > 0;
            const hasReceivable = isCustomerLinked && Number(cv?.outstandingReceivable || 0) > 0;
            const custChequeStats =
              isCustomerLinked && cv?.match?.customerId
                ? partyChequeTotals.customerPendingById[cv.match.customerId]
                : undefined;
            const supChequeStats = partyChequeTotals.supplierPendingById[supplier.id];
            const showCollectButton =
              isCustomerLinked && Boolean(cv?.match?.customerId) && (hasReceivable || !hasPayable);
            return (
              <tr key={supplier.id} className="hover:bg-slate-50/70 transition-colors">
                <td className="py-2.5 px-3">
                  <div className="font-bold text-slate-900 text-xs">{supplier.name}</div>
                  {supplier.taxNumber && (
                    <span className="text-[10px] font-mono text-slate-400 block">
                      GST: {supplier.taxNumber}
                    </span>
                  )}
                  {typeof supplier.paymentTermsDays === 'number' && (
                    <span className="text-[10px] text-slate-500">
                      {isCustomerLinked && cv?.match?.creditAccount
                        ? `Credit Term: ${cv.match.creditAccount.creditPeriodDays || 30} Days`
                        : supplier.paymentTermsDays === 0
                        ? 'Terms: Cash / Advance'
                        : `Terms: ${supplier.paymentTermsDays} Days Credit`}
                    </span>
                  )}
                </td>

                {showCategoryCol && (
                  <td className="py-2.5 px-3">
                    <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {supplier.category}
                    </span>
                  </td>
                )}

                <td className="py-2.5 px-3">
                  <div className="text-slate-800 font-medium">{supplier.contactPerson || 'Direct'}</div>
                  <div className="text-[10px] text-slate-500 flex items-center gap-2 mt-0.5">
                    <span className="flex items-center gap-0.5 font-mono">
                      <Phone className="w-2.5 h-2.5 text-slate-400" />
                      {supplier.phone || '—'}
                    </span>
                    <span className="flex items-center gap-0.5">
                      <MapPin className="w-2.5 h-2.5 text-slate-400" />
                      {supplier.city || '—'}
                    </span>
                  </div>
                </td>

                <td className="py-2.5 px-3">
                  {supplier.bankDetails ? (
                    <div className="text-[11px]">
                      <span className="font-semibold text-slate-800 block">{supplier.bankDetails.bankName}</span>
                      <span className="font-mono text-[10px] text-slate-500 block">
                        A/C: {supplier.bankDetails.accountNumber}
                      </span>
                      <span className="text-[9px] text-slate-400 font-mono">
                        {supplier.bankDetails.ifscOrBranch}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[10px] text-slate-400 italic">No bank recorded</span>
                  )}
                </td>

                <td className="py-2.5 px-3 text-right font-mono">
                  {isCustomerLinked ? (
                    <>
                      <div className="font-bold text-slate-900">
                        Sales: {currency} {Number(cv?.totalSalesBilled || 0).toFixed(2)}
                      </div>
                      <div className="text-[10px] text-emerald-600">
                        Paid: {currency} {Number(cv?.totalCollected || 0).toFixed(2)}
                      </div>
                      {Number(supplier.totalPurchases || 0) > 0 && (
                        <div className="text-[9.5px] text-slate-500">
                          Supp Bill: {currency} {Number(supplier.totalPurchases || 0).toFixed(2)}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="font-bold text-slate-900">
                        {currency} {Number(supplier.totalPurchases || 0).toFixed(2)}
                      </div>
                      <div className="text-[10px] text-emerald-600">
                        Paid: {currency} {Number(supplier.paidAmount || 0).toFixed(2)}
                      </div>
                    </>
                  )}
                </td>

                <td className="py-2.5 px-3 text-right font-mono">
                  {isCustomerLinked ? (
                    <>
                      <div
                        className={`font-black text-xs ${
                          hasReceivable ? 'text-rose-600' : hasPayable ? 'text-amber-700' : 'text-slate-500'
                        }`}
                      >
                        {currency}{' '}
                        {hasReceivable
                          ? Number(cv?.outstandingReceivable || 0).toFixed(2)
                          : Number(supplier.outstandingPayable || 0).toFixed(2)}
                      </div>
                      <div className="flex flex-col items-end gap-0.5 mt-0.5">
                        {hasReceivable ? (
                          <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-rose-50 text-rose-700 border border-rose-200">
                            Receivable Due
                          </span>
                        ) : null}
                        {hasPayable ? (
                          <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">
                            Payable: {currency} {Number(supplier.outstandingPayable || 0).toFixed(2)}
                          </span>
                        ) : null}
                        {!hasReceivable && !hasPayable && (
                          <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Settled
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div
                        className={`font-black text-xs ${
                          hasPayable ? 'text-rose-600' : 'text-slate-500'
                        }`}
                      >
                        {currency} {Number(supplier.outstandingPayable || 0).toFixed(2)}
                      </div>
                      <div className="flex flex-col items-end gap-0.5 mt-0.5">
                        {hasPayable ? (
                          <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-rose-50 text-rose-700 border border-rose-200">
                            Due
                          </span>
                        ) : (
                          <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Settled
                          </span>
                        )}
                      </div>
                    </>
                  )}
                  <div className="flex flex-col items-end gap-0.5 mt-0.5">
                    {(supChequeStats?.totalPending || 0) > 0 && (
                      <span
                        className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200"
                        title={`Pending cheques: ${supChequeStats.ownCount} own, ${supChequeStats.thirdPartyCount} 3rd-party`}
                      >
                        Chq Pend: {currency} {supChequeStats.totalPending.toFixed(0)}
                      </span>
                    )}
                    {(supChequeStats?.bouncedCount || 0) > 0 && (
                      <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-rose-100 text-rose-800 border border-rose-300">
                        {supChequeStats.bouncedCount} Bounced Chq
                      </span>
                    )}
                    {(custChequeStats?.totalPending || 0) > 0 && (
                      <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">
                        Cust Chq: {currency} {custChequeStats!.totalPending.toFixed(0)}
                      </span>
                    )}
                    {(custChequeStats?.bouncedCount || 0) > 0 && (
                      <span className="inline-block px-1.5 py-0.2 text-[9px] font-bold rounded bg-rose-100 text-rose-800 border border-rose-300">
                        {custChequeStats!.bouncedCount} Bounced Cust Chq
                      </span>
                    )}
                  </div>
                </td>

                <td className="py-2.5 px-3 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    {canDebitNotes && (
                      <button
                        id={`btn-rtv-${supplier.id}`}
                        onClick={() => {
                          if (isCustomerLinked && !hasPayable && Number(supplier.totalPurchases || 0) === 0) {
                            navigateTo('pos', {
                              filter: cv?.match?.customerPhone || supplier.phone || supplier.name,
                            });
                            return;
                          }
                          setSelectedSupplier(supplier);
                          setShowReturnModal(true);
                        }}
                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold rounded text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                        title={
                          isCustomerLinked && !hasPayable && Number(supplier.totalPurchases || 0) === 0
                            ? 'Open POS for Customer Return / Exchange'
                            : 'Return Goods & Issue Debit Note'
                        }
                      >
                        <RotateCcw className="w-3 h-3 text-rose-600" />
                        <span>
                          {isCustomerLinked && !hasPayable && Number(supplier.totalPurchases || 0) === 0
                            ? 'Return'
                            : 'Return (RTV)'}
                        </span>
                      </button>
                    )}
                    <button
                      id={`btn-ledger-${supplier.id}`}
                      onClick={() => handleOpenLedgerModal(supplier)}
                      className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                      title="View Statement & Product Details"
                    >
                      <FileText className="w-3 h-3 text-slate-500" />
                      <span>Ledger</span>
                    </button>
                    <button
                      id={`btn-print-ledger-${supplier.id}`}
                      type="button"
                      onClick={() => handleOpenPrintLedgerModal(supplier)}
                      className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold rounded text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                      title="Print Date-Range Summary Statement"
                    >
                      <Printer className="w-3 h-3 text-emerald-600" />
                      <span>Print</span>
                    </button>
                    {canVendorPayments && (
                      <button
                        id={`btn-remind-${supplier.id}`}
                        onClick={() => {
                          if (isCustomerLinked && hasReceivable && (cv?.match?.customerPhone || supplier.phone)) {
                            const phone = cv?.match?.customerPhone || supplier.phone || '';
                            const due = Number(cv?.outstandingReceivable || 0);
                            sendWhatsAppNotification(
                              supplier.name,
                              phone,
                              'reminder',
                              `*PAYMENT REMINDER*\nDear ${supplier.name},\nFriendly reminder regarding your outstanding balance of *${currency} ${due.toFixed(2)}* with ${storeSettings.businessName || 'our store'}.\nThank you!`,
                              `REM-${cv?.match?.customerId || supplier.id}`,
                              true
                            );
                            showVendorToast(`WhatsApp payment reminder prepared for "${supplier.name}" (${currency} ${due.toFixed(2)})`);
                            return;
                          }
                          const remindAmt = isCustomerLinked
                            ? Number(cv?.outstandingReceivable || supplier.outstandingPayable || 0)
                            : Number(supplier.outstandingPayable || 0);
                          setNewReminderData({
                            supplierId: supplier.id,
                            amount: remindAmt > 0 ? remindAmt : 500,
                            reminderType: 'specific_date',
                            specificDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                            recurringFrequency: 'monthly',
                            nextDueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                            notes: `Payment for ${supplier.name}`,
                          });
                          setShowAddReminderModal(true);
                        }}
                        className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold rounded text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                        title={
                          isCustomerLinked && hasReceivable
                            ? 'Send WhatsApp Balance Reminder to Customer'
                            : 'Set Payment Reminder'
                        }
                      >
                        <Bell className="w-3 h-3 text-amber-600" />
                        <span>Remind</span>
                      </button>
                    )}
                    {canVendorPayments && (
                      showCollectButton ? (
                        <button
                          id={`btn-collect-${supplier.id}`}
                          onClick={() => cv && handleOpenCollectCustomerModal(supplier, cv)}
                          className={`px-2 py-1 font-bold rounded text-[11px] flex items-center gap-1 shadow-xs transition-colors cursor-pointer ${
                            hasReceivable
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                          }`}
                          title="Collect Customer Payment (synced to Customer Credit Ledger)"
                        >
                          <DollarSign className="w-3 h-3" />
                          <span>Collect Pay</span>
                        </button>
                      ) : (
                        <button
                          id={`btn-pay-${supplier.id}`}
                          onClick={() => handleOpenPaymentModal(supplier)}
                          className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-[11px] flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                          title="Disburse Payment"
                        >
                          <DollarSign className="w-3 h-3" />
                          <span>Disburse Pay</span>
                        </button>
                      )
                    )}
                    {canManageVendors && (
                      <button
                        id={`btn-edit-supplier-${supplier.id}`}
                        type="button"
                        onClick={() => handleOpenEditSupplierModal(supplier)}
                        className="p-1.5 text-indigo-600 hover:bg-indigo-50 border border-indigo-200 rounded transition-colors cursor-pointer"
                        title="Edit Vendor / Supplier Details"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canDeleteVendor && (
                      <button
                        id={`btn-delete-supplier-${supplier.id}`}
                        type="button"
                        onClick={() => setSupplierToDelete(supplier)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded transition-colors cursor-pointer"
                        title="Delete Vendor / Supplier"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          });

        return (
          <div className="space-y-3 bg-white p-3 sm:p-4 rounded-b-xl border border-t-0 border-slate-200 shadow-xs">
            {/* Search, View Toggle & New Category Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by vendor name, contact person, city, or phone..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white text-slate-900"
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setVendorViewMode('by_category')}
                    className={`px-2 py-1 rounded-md flex items-center gap-1 transition-colors cursor-pointer ${
                      vendorViewMode === 'by_category'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers className="w-3 h-3" />
                    <span>By Category</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVendorViewMode('flat')}
                    className={`px-2 py-1 rounded-md flex items-center gap-1 transition-colors cursor-pointer ${
                      vendorViewMode === 'flat'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <List className="w-3 h-3" />
                    <span>All Vendors</span>
                  </button>
                </div>

                {canManageVendors && (
                  <button
                    type="button"
                    id="btn-new-vendor-category"
                    onClick={() => {
                      setNewCategoryError(null);
                      setShowNewCategoryInline((prev) => !prev);
                    }}
                    className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>New Category</span>
                  </button>
                )}
              </div>
            </div>

            {showNewCategoryInline && canManageVendors && (
              <form
                onSubmit={(e) => handleCreateVendorCategory(e, false)}
                className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-lg bg-indigo-50/60 border border-indigo-200"
              >
                <div className="flex-1">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => {
                      setNewCategoryName(e.target.value);
                      if (newCategoryError) setNewCategoryError(null);
                    }}
                    placeholder="New vendor category name (e.g. Embroidery Unit, Packaging)..."
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-indigo-300 rounded-lg text-slate-900 focus:outline-none"
                    autoFocus
                  />
                  {newCategoryError && (
                    <p className="text-[11px] text-rose-600 font-medium mt-1">{newCategoryError}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="submit"
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs cursor-pointer"
                  >
                    Create Category Table
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewCategoryInline(false);
                      setNewCategoryError(null);
                    }}
                    className="px-2.5 py-1.5 border border-slate-300 bg-white text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <Filter className="w-3 h-3 text-slate-400 shrink-0" />
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {vendorViewMode === 'by_category' ? (
              <div className="space-y-4">
                {visibleCategoryGroups.map((catName) => {
                  const catSuppliers = filteredSuppliers.filter(
                    (s) => (s.category || 'Uncategorized') === catName
                  );
                  if (searchQuery.trim() && catSuppliers.length === 0) return null;
                  const isCustomerCat = catName === 'Customer';
                  const catPurchases = catSuppliers.reduce(
                    (sum, s) => sum + Number(s.totalPurchases || 0),
                    0
                  );
                  const catPayable = catSuppliers.reduce(
                    (sum, s) => sum + Number(s.outstandingPayable || 0),
                    0
                  );
                  const catCustSales = isCustomerCat
                    ? catSuppliers.reduce(
                        (sum, s) => sum + Number(customerVendorDataById.get(s.id)?.totalSalesBilled || 0),
                        0
                      )
                    : 0;
                  const catCustReceivable = isCustomerCat
                    ? catSuppliers.reduce(
                        (sum, s) => sum + Number(customerVendorDataById.get(s.id)?.outstandingReceivable || 0),
                        0
                      )
                    : 0;
                  return (
                    <div
                      key={catName}
                      className="rounded-lg border border-slate-200 overflow-hidden bg-white"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-xs">{catName}</span>
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-800">
                            {catSuppliers.length} {catSuppliers.length === 1 ? 'vendor' : 'vendors'}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {isCustomerCat
                              ? `Sales: ${currency} ${catCustSales.toFixed(2)} • Receivable Due: ${currency} ${catCustReceivable.toFixed(2)}`
                              : `Purchases: ${currency} ${catPurchases.toFixed(2)} • Payable: ${currency} ${catPayable.toFixed(2)}`}
                          </span>
                        </div>
                        {canManageVendors && (
                          <button
                            type="button"
                            onClick={() => {
                              setSupplierSaveError(null);
                              setNewSupplier({
                                ...createEmptySupplierFormState(),
                                category: catName as Supplier['category'],
                              });
                              setShowAddSupplierModal(true);
                            }}
                            className="px-2 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded text-[10px] font-bold flex items-center gap-1 self-start sm:self-auto cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add to {catName}</span>
                          </button>
                        )}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-white text-slate-500 font-bold border-b border-slate-200 uppercase text-[10px]">
                            <tr>
                              <th className="py-2 px-3">Supplier / Mill</th>
                              <th className="py-2 px-3">Contact & Location</th>
                              <th className="py-2 px-3">Bank Details</th>
                              <th className="py-2 px-3 text-right">Purchases</th>
                              <th className="py-2 px-3 text-right">Balance Payable</th>
                              <th className="py-2 px-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {catSuppliers.length > 0 ? (
                              renderSupplierRows(catSuppliers, false)
                            ) : (
                              <tr>
                                <td
                                  colSpan={6}
                                  className="py-4 px-3 text-center text-[11px] text-slate-400 italic"
                                >
                                  No vendors in "{catName}" yet.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Supplier / Mill</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Contact & Location</th>
                      <th className="py-2.5 px-3">Bank Details</th>
                      <th className="py-2.5 px-3 text-right">Purchases</th>
                      <th className="py-2.5 px-3 text-right">Balance Payable</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredSuppliers.length > 0 ? (
                      renderSupplierRows(filteredSuppliers, true)
                    ) : (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-6 px-3 text-center text-xs text-slate-400 italic"
                        >
                          No matching vendors found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* TAB 2: VENDOR PURCHASE, PAYMENT & RETURN LEDGER (BILL-WISE EXPANDABLE) */}
      {activeTab === 'ledger' && (() => {
        const purchasesTotal = groupedLedgerEntries
          .filter((e) => e.type === 'purchase_bill')
          .reduce((s, e) => s + Number(e.amount || 0), 0);
        const paymentsTotal = Math.max(
          0,
          groupedLedgerEntries
            .filter((e) => e.type === 'payment_made')
            .reduce((s, e) => s + Number(e.amount || 0), 0) -
            groupedLedgerEntries
              .filter((e) => e.type === 'cheque_bounce_reversal')
              .reduce((s, e) => s + Number(e.amount || 0), 0)
        );
        const returnsTotal = groupedLedgerEntries
          .filter((e) => e.type === 'debit_note')
          .reduce((s, e) => s + Number(e.amount || 0), 0);

        return (
          <div className="space-y-3 bg-white p-3 sm:p-4 rounded-b-xl border border-t-0 border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Consolidated Supplier Accounts Ledger (Bill-Wise)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Purchases, payments settled, and vendor returns / debit notes grouped by bill. Click any row to expand line-item products.
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded">
                {filteredGroupedLedgerEntries.length} Bills / Vouchers
              </span>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200">
                <span className="text-[10px] font-bold uppercase text-amber-700 block">Total Purchases</span>
                <span className="font-mono font-black text-slate-900 text-sm">{currency} {purchasesTotal.toFixed(2)}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200">
                <span className="text-[10px] font-bold uppercase text-emerald-700 block">Total Payments Settled</span>
                <span className="font-mono font-black text-emerald-700 text-sm">{currency} {paymentsTotal.toFixed(2)}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-purple-50/70 border border-purple-200">
                <span className="text-[10px] font-bold uppercase text-purple-700 block">Total Returns / Debit Notes</span>
                <span className="font-mono font-black text-purple-700 text-sm">{currency} {returnsTotal.toFixed(2)}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-200">
                <span className="text-[10px] font-bold uppercase text-rose-700 block">Total Balance Payable</span>
                <span className="font-mono font-black text-rose-700 text-sm">
                  {currency} {suppliers.reduce((sum, s) => sum + Number(s.outstandingPayable || 0), 0).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Filter Pills & Search */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: 'All Activity' },
                  { id: 'purchase_bill', label: 'Purchases' },
                  { id: 'payment_made', label: 'Payments' },
                  { id: 'debit_note', label: 'Returns / Debit Notes' },
                  { id: 'cheque_bounce_reversal', label: 'Cheque Bounces' },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setLedgerTypeFilter(pill.id as any)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      ledgerTypeFilter === pill.id
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={ledgerSearchQuery}
                  onChange={(e) => setLedgerSearchQuery(e.target.value)}
                  placeholder="Search bill #, supplier, or product..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-2 w-7"></th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Voucher / Bill #</th>
                    <th className="py-2.5 px-3">Supplier Name</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Payment Method</th>
                    <th className="py-2.5 px-3">Particulars / Bill Summary</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-right">Balance</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono">
                  {paginatedLedgerEntries.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400 italic font-sans">
                        No ledger transactions match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedLedgerEntries.map((tx) => {
                      const isBill = tx.type === 'purchase_bill';
                      const isReturn = tx.type === 'debit_note';
                      const isBounce = tx.type === 'cheque_bounce_reversal';
                      const isExpanded = !!expandedTxIds[tx.id];
                      const hasDetails = isBill || isReturn || isBounce || tx.resolvedLineItems.length > 0 || Boolean(tx.linkedReturn) || Boolean(tx.linkedInvoice) || Boolean(tx.notes);
                      const subTotalPages = Math.max(1, Math.ceil(tx.resolvedLineItems.length / EXPANDED_ITEMS_PAGE_SIZE));
                      const subPage = Math.min(expandedItemPageMap[tx.id] || 1, subTotalPages);
                      const visibleSubItems = tx.resolvedLineItems.slice(
                        (subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE,
                        subPage * EXPANDED_ITEMS_PAGE_SIZE
                      );
                      return (
                        <React.Fragment key={tx.id}>
                          <tr
                            onClick={() => hasDetails && toggleExpandTx(tx.id)}
                            className={`transition-colors font-sans ${
                              hasDetails ? 'cursor-pointer hover:bg-indigo-50/40' : 'hover:bg-slate-50/70'
                            } ${isExpanded ? 'bg-indigo-50/50' : ''}`}
                          >
                            <td className="py-2 px-2 text-center text-slate-400">
                              {hasDetails ? (
                                isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-indigo-600 inline" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 inline" />
                                )
                              ) : null}
                            </td>
                            <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">{tx.date}</td>
                            <td className="py-2 px-3 font-mono font-bold text-slate-900">
                              {tx.referenceNumber || tx.id}
                              {tx.resolvedLineItems.length > 0 && (
                                <span className="ml-1.5 text-[9.5px] font-sans font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                  {tx.resolvedLineItems.length} item{tx.resolvedLineItems.length === 1 ? '' : 's'}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 font-semibold text-slate-800">{tx.supplierName}</td>
                            <td className="py-2 px-3">
                              {isBill ? (
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  Purchase Bill
                                </span>
                              ) : isReturn ? (
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-800 border border-purple-200">
                                  Return / Debit Note
                                </span>
                              ) : isBounce ? (
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                                  Cheque Bounced (+Payable)
                                </span>
                              ) : (
                                <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  {Number(tx.amount || 0) === 0 && tx.paymentMethod === 'cheque'
                                    ? 'Cheque Pending'
                                    : 'Payment Settled'}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 uppercase text-[10px] font-bold text-slate-600">
                              {tx.paymentMethod || (isReturn ? 'Debit Note' : 'Credit')}
                            </td>
                            <td className="py-2 px-3 text-[11px] text-slate-600 max-w-xs truncate">
                              {tx.itemsSummary || tx.notes}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-bold text-xs ${
                                isBill
                                  ? 'text-slate-900'
                                  : isBounce
                                  ? 'text-rose-700'
                                  : isReturn
                                  ? 'text-purple-700'
                                  : 'text-emerald-600'
                              }`}
                            >
                              {isBill || isBounce
                                ? `+ ${currency} ${Number(tx.amount || 0).toFixed(2)}`
                                : `- ${currency} ${Number(tx.amount || 0).toFixed(2)}`}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-bold text-xs ${
                                Number(tx.runningBalance ?? 0) > 0 ? 'text-rose-700' : 'text-emerald-700'
                              }`}
                            >
                              {currency} {Number(tx.runningBalance ?? 0).toFixed(2)}
                            </td>
                            <td className="py-2 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => setSupplierTxToDelete(tx)}
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                title="Delete Ledger Entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>

                          {/* Expanded Product Breakdown Sub-Table */}
                          {isExpanded && hasDetails && (
                            <tr className="bg-slate-50/90 font-sans">
                              <td colSpan={10} className="p-3 border-t border-slate-200">
                                <div className="bg-white rounded-lg border border-slate-200 p-2.5 space-y-2 shadow-2xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                    <span className="font-bold text-slate-800">
                                      Detailed Breakdown — Voucher #{tx.referenceNumber || tx.id}
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {tx.linkedInvoice && (
                                        <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold">
                                          Invoice: {tx.linkedInvoice.status?.replace(/_/g, ' ').toUpperCase()} • Due: {currency} {Number(tx.linkedInvoice.balanceDue || 0).toFixed(2)}
                                          {tx.linkedInvoice.dueDate ? ` (${tx.linkedInvoice.dueDate})` : ''}
                                        </span>
                                      )}
                                      {tx.linkedReturn && (
                                        <span className="text-[10px] px-2 py-0.5 rounded bg-purple-100 text-purple-900 font-bold">
                                          RTV Settlement: {String(tx.linkedReturn.settlementType || '').replace(/_/g, ' ') || 'N/A'} • Status: {tx.linkedReturn.status}
                                        </span>
                                      )}
                                      <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold">
                                        Balance After: {currency} {Number(tx.runningBalance ?? 0).toFixed(2)}
                                      </span>
                                    </div>
                                  </div>

                                  {tx.resolvedLineItems.length > 0 ? (
                                    <div className="overflow-x-auto rounded border border-slate-200">
                                      <table className="w-full text-left text-[11px]">
                                        <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[9.5px]">
                                          <tr>
                                            <th className="py-1.5 px-2">#</th>
                                            <th className="py-1.5 px-2">Product</th>
                                            <th className="py-1.5 px-2">Code / SKU</th>
                                            <th className="py-1.5 px-2 text-right">Qty / Units</th>
                                            <th className="py-1.5 px-2 text-right">Unit Cost</th>
                                            <th className="py-1.5 px-2 text-right">Total Cost</th>
                                            <th className="py-1.5 px-2">Reason / Notes</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {visibleSubItems.map((li, idx) => (
                                            <tr key={`${tx.id}-li-${(subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE + idx}`}>
                                              <td className="py-1 px-2 font-mono text-slate-400">
                                                {(subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE + idx + 1}
                                              </td>
                                              <td className="py-1 px-2 font-semibold text-slate-900">{li.fabricName}</td>
                                              <td className="py-1 px-2 font-mono text-slate-500">{li.fabricCode || '-'}</td>
                                              <td className="py-1 px-2 text-right font-mono font-bold text-slate-700">
                                                {Number(li.quantity || 0)} {li.unit || ''}
                                              </td>
                                              <td className="py-1 px-2 text-right font-mono text-slate-600">
                                                {currency} {Number(li.unitCost || 0).toFixed(2)}
                                              </td>
                                              <td className="py-1 px-2 text-right font-mono font-bold text-slate-900">
                                                {currency} {Number(li.totalCost || 0).toFixed(2)}
                                              </td>
                                              <td className="py-1 px-2 text-slate-500 text-[10px]">{li.reason || '-'}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                      {tx.resolvedLineItems.length > EXPANDED_ITEMS_PAGE_SIZE && (
                                        <div className="px-2.5 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                                          <span>
                                            Items {(subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE + 1}–{Math.min(subPage * EXPANDED_ITEMS_PAGE_SIZE, tx.resolvedLineItems.length)} of {tx.resolvedLineItems.length}
                                          </span>
                                          <div className="flex items-center gap-1">
                                            <button
                                              type="button"
                                              disabled={subPage <= 1}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setExpandedItemPage(tx.id, subPage - 1);
                                              }}
                                              className="px-2 py-0.5 bg-white border border-slate-300 rounded font-semibold disabled:opacity-40 cursor-pointer"
                                            >
                                              Prev
                                            </button>
                                            <span className="font-mono font-bold px-1">{subPage}/{subTotalPages}</span>
                                            <button
                                              type="button"
                                              disabled={subPage >= subTotalPages}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setExpandedItemPage(tx.id, subPage + 1);
                                              }}
                                              className="px-2 py-0.5 bg-white border border-slate-300 rounded font-semibold disabled:opacity-40 cursor-pointer"
                                            >
                                              Next
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-slate-600 space-y-1">
                                      <p className="italic">{tx.notes || tx.itemsSummary || 'No individual product line items recorded for this voucher.'}</p>
                                      <div className="flex flex-wrap gap-3 text-[10.5px] font-mono text-slate-500 pt-1">
                                        <span>Supplier: <strong className="text-slate-800 font-sans">{tx.supplierName || '—'}</strong></span>
                                        <span>Method: <strong className="text-slate-800 uppercase">{tx.paymentMethod || (isReturn ? 'Debit Note' : 'Credit')}</strong></span>
                                        <span>Amount: <strong className="text-slate-800">{currency} {Number(tx.amount || 0).toFixed(2)}</strong></span>
                                      </div>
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
              {filteredGroupedLedgerEntries.length > LEDGER_PAGE_SIZE && (
                <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Showing <strong className="font-mono text-slate-900">{(safeLedgerPage - 1) * LEDGER_PAGE_SIZE + 1}–{Math.min(safeLedgerPage * LEDGER_PAGE_SIZE, filteredGroupedLedgerEntries.length)}</strong> of <strong className="font-mono text-slate-900">{filteredGroupedLedgerEntries.length}</strong> bills
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeLedgerPage <= 1}
                      onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded font-semibold text-[11px] disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <span className="font-mono text-[11px] font-bold text-slate-800 px-1.5">
                      Page {safeLedgerPage} / {totalLedgerPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeLedgerPage >= totalLedgerPages}
                      onClick={() => setLedgerPage((p) => Math.min(totalLedgerPages, p + 1))}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded font-semibold text-[11px] disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB: SUPPLIER PAYMENT REMINDERS (SPECIFIC DATE OR RECURRENT) */}
      {activeTab === 'reminders' && (
        <div className="space-y-4 bg-white p-3 sm:p-4 rounded-b-xl border border-t-0 border-slate-200 shadow-xs">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-amber-600" />
                Supplier Payment Reminders & Due Schedules
              </h3>
              <p className="text-[11px] text-slate-500">
                Track single-date payment reminders or recurrent payment schedules (weekly, bi-weekly, monthly, quarterly) for textile mills & suppliers
              </p>
            </div>
            <button
              onClick={() => {
                setNewReminderData({
                  supplierId: suppliers[0]?.id || '',
                  amount: 500,
                  reminderType: 'specific_date',
                  specificDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                  recurringFrequency: 'monthly',
                  nextDueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                  notes: '',
                });
                setShowAddReminderModal(true);
              }}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Schedule Payment Reminder</span>
            </button>
          </div>

          {/* KPI Stat Cards */}
          {(() => {
            const allReminders = supplierPaymentReminders || [];
            const activeReminders = allReminders.filter((r) => r.status === 'active');
            const totalScheduledAmount = activeReminders.reduce((sum, r) => sum + r.amount, 0);
            const dueCount = activeReminders.filter((r) => r.nextDueDate <= today).length;
            const recurrentCount = activeReminders.filter((r) => r.reminderType === 'recurrent').length;

            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Active Reminders</div>
                  <div className="text-xl font-black font-mono text-slate-900 mt-0.5">{activeReminders.length}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{allReminders.length} total created</div>
                </div>

                <div className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-xl">
                  <div className="text-[10px] font-bold text-indigo-700 uppercase">Scheduled Due Amount</div>
                  <div className="text-xl font-black font-mono text-indigo-900 mt-0.5">{currency} {(totalScheduledAmount || 0).toFixed(2)}</div>
                  <div className="text-[10px] text-indigo-500 mt-0.5">Committed supplier payables</div>
                </div>

                <div className={`p-3 rounded-xl border ${dueCount > 0 ? 'bg-amber-50/80 border-amber-300' : 'bg-slate-50 border-slate-200'}`}>
                  <div className={`text-[10px] font-bold uppercase ${dueCount > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
                    Due Today / Overdue
                  </div>
                  <div className={`text-xl font-black font-mono mt-0.5 ${dueCount > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
                    {dueCount}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Require settlement</div>
                </div>

                <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-xl">
                  <div className="text-[10px] font-bold text-purple-700 uppercase">Recurrent Schedules</div>
                  <div className="text-xl font-black font-mono text-purple-900 mt-0.5">{recurrentCount}</div>
                  <div className="text-[10px] text-purple-500 mt-0.5">Weekly / monthly recurring</div>
                </div>
              </div>
            );
          })()}

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 py-2.5">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-[11px] font-bold text-slate-600">Status:</span>
              <button
                onClick={() => setReminderFilterStatus('active')}
                className={`px-2.5 py-1 rounded text-xs font-semibold ${
                  reminderFilterStatus === 'active' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Active
              </button>
              <button
                onClick={() => setReminderFilterStatus('completed')}
                className={`px-2.5 py-1 rounded text-xs font-semibold ${
                  reminderFilterStatus === 'completed' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Completed
              </button>
              <button
                onClick={() => setReminderFilterStatus('all')}
                className={`px-2.5 py-1 rounded text-xs font-semibold ${
                  reminderFilterStatus === 'all' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={reminderSearch}
                  onChange={(e) => setReminderSearch(e.target.value)}
                  placeholder="Search supplier, ref, or notes..."
                  className="pl-7 pr-6 py-1 text-xs border border-slate-300 rounded bg-white w-52 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                {reminderSearch && (
                  <button
                    type="button"
                    onClick={() => setReminderSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <span className="text-[11px] font-bold text-slate-600">Type:</span>
              <select
                value={reminderFilterType}
                onChange={(e) => setReminderFilterType(e.target.value as any)}
                className="px-2 py-1 text-xs border border-slate-300 rounded bg-white font-medium"
              >
                <option value="all">All Types</option>
                <option value="specific_date">Specific Date</option>
                <option value="recurrent">Recurrent</option>
              </select>
            </div>
          </div>

          {/* Reminders Table / List */}
          {(() => {
            const q = reminderSearch.trim().toLowerCase();
            const filtered = (supplierPaymentReminders || []).filter((r) => {
              if (reminderFilterStatus !== 'all' && r.status !== reminderFilterStatus) return false;
              if (reminderFilterType !== 'all' && r.reminderType !== reminderFilterType) return false;
              if (q) {
                const hay = `${r.supplierName || ''} ${r.notes || ''} ${r.invoiceOrPoRef || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            });

            if (filtered.length === 0) {
              return (
                <div className="py-12 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                  <Bell className="w-8 h-8 text-slate-400 mx-auto mb-2 opacity-50" />
                  <p className="text-xs font-medium">No supplier payment reminders found for selected filters.</p>
                  <button
                    onClick={() => {
                      setNewReminderData({
                        supplierId: suppliers[0]?.id || '',
                        amount: 500,
                        reminderType: 'specific_date',
                        specificDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                        recurringFrequency: 'monthly',
                        nextDueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                        notes: '',
                      });
                      setShowAddReminderModal(true);
                    }}
                    className="mt-3 px-3 py-1.5 bg-amber-600 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1 shadow-xs hover:bg-amber-700 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create New Reminder</span>
                  </button>
                </div>
              );
            }

            return (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Supplier / Mill</th>
                      <th className="py-2.5 px-3">Reminder Type</th>
                      <th className="py-2.5 px-3">Next Due Date</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Notes</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filtered.map((r) => {
                      const sup = suppliers.find((s) => s.id === r.supplierId);
                      const isOverdue = r.status === 'active' && r.nextDueDate < today;
                      const isToday = r.status === 'active' && r.nextDueDate === today;

                      return (
                        <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900 text-xs">{r.supplierName || sup?.name || 'Supplier'}</div>
                            {sup && (
                              <div className="text-[10px] text-slate-500 flex items-center gap-1">
                                <span>{sup.category}</span>
                                {(sup.outstandingPayable || 0) > 0 && (
                                  <span className="text-rose-600 font-mono">
                                    • Bal: {currency} {Number(sup.outstandingPayable || 0).toFixed(2)}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {r.reminderType === 'recurrent' ? (
                              <span className="px-2 py-0.5 rounded-full text-purple-800 bg-purple-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                <Repeat className="w-3 h-3" />
                                <span className="capitalize">Recurrent ({r.recurringFrequency || 'monthly'})</span>
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-blue-800 bg-blue-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                <Calendar className="w-3 h-3" />
                                <span>Specific Date</span>
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            <div className="font-semibold text-slate-800">{r.nextDueDate}</div>
                            {isOverdue && (
                              <span className="text-[10px] text-rose-600 font-bold block">Overdue!</span>
                            )}
                            {isToday && (
                              <span className="text-[10px] text-amber-600 font-bold block">Due Today!</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            {currency} {Number(r.amount || 0).toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 text-[11px] max-w-[200px] truncate">
                            {r.notes || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {r.status === 'active' ? (
                              <span className="px-2 py-0.5 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px]">
                                Active
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-slate-600 bg-slate-100 font-bold text-[10px]">
                                Completed
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {r.status === 'active' && sup && (
                                <button
                                  onClick={() => {
                                    handleOpenPaymentModal(sup);
                                    setPayAmount(r.amount);
                                    setPayNotes(`Scheduled reminder payout (${r.reminderType === 'recurrent' ? r.recurringFrequency : r.nextDueDate}): ${r.notes || ''}`);
                                  }}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-[10px] flex items-center gap-0.5 shadow-xs cursor-pointer"
                                  title="Disburse Payment Now"
                                >
                                  <DollarSign className="w-3 h-3" />
                                  <span>Pay Now</span>
                                </button>
                              )}
                              {r.status === 'active' && (
                                <button
                                  onClick={() => {
                                    if (r.reminderType === 'recurrent') {
                                      const d = new Date(r.nextDueDate);
                                      if (r.recurringFrequency === 'weekly') d.setDate(d.getDate() + 7);
                                      else if (r.recurringFrequency === 'biweekly') d.setDate(d.getDate() + 14);
                                      else if (r.recurringFrequency === 'quarterly') d.setMonth(d.getMonth() + 3);
                                      else d.setMonth(d.getMonth() + 1);
                                      const nextDate = d.toISOString().slice(0, 10);
                                      updateSupplierPaymentReminder(r.id, { nextDueDate: nextDate });
                                    } else {
                                      updateSupplierPaymentReminder(r.id, { status: 'completed' });
                                    }
                                  }}
                                  className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded text-[10px] flex items-center gap-0.5 cursor-pointer"
                                  title={r.reminderType === 'recurrent' ? 'Advance to next cycle' : 'Mark as Completed'}
                                >
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  <span>{r.reminderType === 'recurrent' ? 'Next Cycle' : 'Done'}</span>
                                </button>
                              )}
                              <button
                                onClick={() => deleteSupplierPaymentReminder(r.id)}
                                className="p-1 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                title="Delete Reminder"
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
            );
          })()}
        </div>
      )}

      {/* TAB: VENDOR RETURNS & DEBIT NOTES (RTV) */}
      {activeTab === 'returns' && (
        <div className="space-y-4 bg-white p-3 sm:p-4 rounded-b-xl border border-t-0 border-slate-200 shadow-xs">
          {/* RTV KPI Stat Row */}
          {(() => {
            const list = vendorReturns || [];
            const totalRtvCount = list.length;
            const totalMetersReturned = list.reduce((sum, r) => sum + Number(r.totalMeters || 0), 0);
            const totalDebitIssued = list.reduce((sum, r) => sum + Number(r.totalDebitAmount || 0), 0);
            const settledDebit = list
              .filter((r) => r.status === 'settled')
              .reduce((sum, r) => sum + Number(r.totalDebitAmount || 0), 0);

            return (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                <div className="p-3 bg-rose-50/60 border border-rose-200 rounded-xl">
                  <div className="flex items-center justify-between text-[11px] font-bold text-rose-800 mb-0.5">
                    <span>DEBIT NOTES ISSUED</span>
                    <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                  </div>
                  <div className="text-base sm:text-lg font-black font-mono text-rose-700">
                    {currency} {(totalDebitIssued || 0).toFixed(2)}
                  </div>
                  <div className="text-[10px] text-rose-600/80 mt-0.5">
                    {totalRtvCount} Outward Return Orders
                  </div>
                </div>

                <div className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-xl">
                  <div className="flex items-center justify-between text-[11px] font-bold text-indigo-800 mb-0.5">
                    <span>FABRIC METERS RETURNED</span>
                    <PackageX className="w-3.5 h-3.5 text-indigo-600" />
                  </div>
                  <div className="text-base sm:text-lg font-black font-mono text-indigo-900">
                    {(totalMetersReturned || 0).toFixed(1)}m
                  </div>
                  <div className="text-[10px] text-indigo-600/80 mt-0.5">
                    Defective & Off-Spec Textile Lots
                  </div>
                </div>

                <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl">
                  <div className="flex items-center justify-between text-[11px] font-bold text-emerald-800 mb-0.5">
                    <span>SETTLED DEBIT CREDITS</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  </div>
                  <div className="text-base sm:text-lg font-black font-mono text-emerald-700">
                    {currency} {(settledDebit || 0).toFixed(2)}
                  </div>
                  <div className="text-[10px] text-emerald-600/80 mt-0.5">
                    Adjusted against mill balances
                  </div>
                </div>

                <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl">
                  <div className="flex items-center justify-between text-[11px] font-bold text-amber-800 mb-0.5">
                    <span>IN TRANSIT / PENDING</span>
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  </div>
                  <div className="text-base sm:text-lg font-black font-mono text-amber-800">
                    {list.filter((r) => r.status === 'dispatched' || r.status === 'draft').length}
                  </div>
                  <div className="text-[10px] text-amber-700/80 mt-0.5">
                    Awaiting mill confirmation
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Search, Filter & Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by Return #, Debit Note #, supplier, or fabric..."
                  value={rtvSearchQuery}
                  onChange={(e) => setRtvSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white text-slate-900"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0 text-xs">
                <Filter className="w-3 h-3 text-slate-400 shrink-0" />
                {['All', 'dispatched', 'acknowledged', 'settled', 'draft', 'rejected'].map((st) => (
                  <button
                    key={st}
                    onClick={() => setRtvStatusFilter(st)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors capitalize ${
                      rtvStatusFilter === st
                        ? 'bg-rose-700 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {st === 'All' ? 'All Statuses' : st}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={() => {
                setSelectedSupplier(null);
                setShowReturnModal(true);
              }}
              className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Return to Vendor (RTV)</span>
            </button>
          </div>

          {/* RTV Table */}
          {(() => {
            const filtered = (vendorReturns || []).filter((rtv) => {
              const rtvQ = rtvSearchQuery.toLowerCase();
              const matchesSearch =
                rtvSearchQuery === '' ||
                (rtv.returnNumber && rtv.returnNumber.toLowerCase().includes(rtvQ)) ||
                (rtv.debitNoteNumber && rtv.debitNoteNumber.toLowerCase().includes(rtvQ)) ||
                (rtv.supplierName && rtv.supplierName.toLowerCase().includes(rtvQ)) ||
                (rtv.items && rtv.items.some((i) => i.fabricName && i.fabricName.toLowerCase().includes(rtvQ)));

              const matchesStatus =
                rtvStatusFilter === 'All' || rtv.status === rtvStatusFilter;

              return matchesSearch && matchesStatus;
            });

            if (filtered.length === 0) {
              return (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-slate-500 space-y-2">
                  <PackageX className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="font-bold text-slate-700 text-xs">No Vendor Returns found</div>
                  <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
                    When defective fabric rolls, off-spec GSM, or excess consignment goods are sent back to weavers, log them here to deduct from payables.
                  </p>
                  <button
                    onClick={() => setShowReturnModal(true)}
                    className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded-lg text-xs inline-flex items-center gap-1.5 mt-2"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create First Vendor Return</span>
                  </button>
                </div>
              );
            }

            return (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Return & Debit Note #</th>
                      <th className="py-2.5 px-3">Date & Origin</th>
                      <th className="py-2.5 px-3">Supplier / Mill</th>
                      <th className="py-2.5 px-3">Returned Fabric Lots</th>
                      <th className="py-2.5 px-3 text-right">Debit Claim</th>
                      <th className="py-2.5 px-3">Settlement</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((rtv) => {
                      return (
                        <tr key={rtv.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 px-3">
                            <div className="font-mono font-bold text-rose-700 text-xs">
                              {rtv.debitNoteNumber}
                            </div>
                            <span className="font-mono text-[10px] text-slate-500 block">
                              Ref: {rtv.returnNumber}
                            </span>
                            {rtv.purchaseOrderId && (
                              <span className="text-[9px] text-slate-400 font-mono">
                                PO: {rtv.purchaseOrderId}
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="font-mono text-slate-800 text-[11px]">{rtv.date}</div>
                            <div className="text-[10px] text-slate-500">{rtv.locationName}</div>
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{rtv.supplierName}</div>
                            {rtv.supplierPhone && (
                              <span className="text-[10px] text-slate-400 font-mono block">
                                {rtv.supplierPhone}
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            <div className="text-slate-800 font-medium text-[11px]">
                              {rtv.items.length} item{rtv.items.length > 1 ? 's' : ''} ({Number(rtv.totalMeters || 0).toFixed(1)}m)
                            </div>
                            <div className="text-[10px] text-slate-500 truncate max-w-xs">
                              {rtv.items.map((i) => i.fabricName).join(', ')}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono">
                            <div className="font-bold text-rose-700 text-xs">
                              {currency} {Number(rtv.totalDebitAmount || 0).toFixed(2)}
                            </div>
                          </td>

                          <td className="py-2.5 px-3">
                            <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                              {rtv.settlementType === 'debit_note_payable_deduction'
                                ? 'Payable Deduction'
                                : rtv.settlementType === 'bank_refund'
                                ? 'Bank Refund'
                                : 'Replacement'}
                            </span>
                          </td>

                          <td className="py-2.5 px-3">
                            <select
                              value={rtv.status}
                              onChange={(e) =>
                                updateVendorReturnStatus(rtv.id, e.target.value as VendorReturn['status'])
                              }
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border focus:outline-none cursor-pointer ${
                                rtv.status === 'settled'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : rtv.status === 'acknowledged'
                                  ? 'bg-blue-50 text-blue-800 border-blue-300'
                                  : rtv.status === 'dispatched'
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : rtv.status === 'rejected'
                                  ? 'bg-rose-100 text-rose-900 border-rose-300'
                                  : 'bg-slate-100 text-slate-700 border-slate-300'
                              }`}
                            >
                              <option value="draft">Draft</option>
                              <option value="dispatched">Dispatched</option>
                              <option value="acknowledged">Acknowledged</option>
                              <option value="settled">Settled</option>
                              <option value="rejected">Rejected</option>
                            </select>
                          </td>

                          <td className="py-2.5 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setSelectedRtvForView(rtv)}
                                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                                title="View Details"
                              >
                                <FileText className="w-3 h-3 text-slate-500" />
                                <span>Details</span>
                              </button>
                              <button
                                onClick={() =>
                                  executePrintDebitNote(rtv, storeSettings, activeBranch)
                                }
                                className="px-2 py-1 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded text-[11px] flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                                title="Print Official Debit Note"
                              >
                                <Printer className="w-3 h-3" />
                                <span>Debit Note</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setRtvToDelete(rtv)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded transition-colors cursor-pointer"
                                title="Delete Vendor Return"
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
            );
          })()}
        </div>
      )}

      {/* TAB 3: BANK ACCOUNTS & LIQUIDITY */}
      {activeTab === 'banks' && (
        <div className="space-y-3 bg-white p-3 sm:p-4 rounded-b-xl border border-t-0 border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Corporate Bank Accounts & Cash Working Capital
              </h3>
              <p className="text-[11px] text-slate-500">
                Manage bank checking balances used for vendor payments and supplier transfers
              </p>
            </div>
            <button
              onClick={() => setShowAddBankModal(true)}
              className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs flex items-center gap-1 shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Link Account</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {bankAccounts.map((acc) => (
              <div
                key={acc.id}
                className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5 hover:border-indigo-300 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold">
                      <Landmark className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-900 text-xs leading-tight">{acc.bankName}</h4>
                      <span className="text-[10px] text-slate-500 font-mono">{acc.accountType}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-emerald-100 text-emerald-800">
                      Active
                    </span>
                    <button
                      type="button"
                      onClick={() => setBankToDelete(acc)}
                      className="p-1 text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                      title="Delete Bank Account"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-2 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Account #:</span>
                    <span className="font-mono font-bold text-slate-800">{acc.accountNumber || (acc as any).accountNumberMasked || '****'}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Branch:</span>
                    <span className="text-slate-700 text-[11px] truncate max-w-[150px]">{acc.branch}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-200">
                    <span className="text-xs font-semibold text-slate-700">Available Balance:</span>
                    <span className="text-sm font-black font-mono text-indigo-700">
                      {currency} {Number(acc.currentBalance ?? (acc as any).balance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setBankAdjustState({ account: acc, mode: 'deposit' });
                      setBankAdjustAmount('1000');
                      setBankAdjustError(null);
                    }}
                    className="flex-1 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[11px] rounded cursor-pointer"
                  >
                    + Deposit Funds
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBankAdjustState({ account: acc, mode: 'withdraw' });
                      setBankAdjustAmount('500');
                      setBankAdjustError(null);
                    }}
                    className="flex-1 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-rose-700 font-bold text-[11px] rounded cursor-pointer"
                  >
                    - Withdraw Funds
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL: DISBURSE PAYMENT TO VENDOR */}
      {showPaymentModal && selectedSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">DISBURSE VENDOR PAYMENT</h3>
                <p className="text-[11px] text-slate-500">
                  Pay {selectedSupplier.name} ({selectedSupplier.category})
                </p>
              </div>
              <button
                onClick={() => setShowPaymentModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Balance Overview Banner */}
            <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 flex items-center justify-between text-xs">
              <div>
                <span className="text-slate-500 block text-[10px]">CURRENT OUTSTANDING PAYABLE</span>
                <span className="font-extrabold font-mono text-sm text-rose-600">
                  {currency} {Number(selectedSupplier.outstandingPayable || 0).toFixed(2)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-slate-500 block text-[10px]">SUPPLIER BANK</span>
                <span className="font-semibold text-slate-800 text-[11px]">
                  {selectedSupplier.bankDetails?.bankName || 'Direct Cash Settlement'}
                </span>
              </div>
            </div>

            <form onSubmit={handleExecutePayment} className="space-y-2.5 text-xs">
              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Payment Amount ({currency}) *</label>
                <input
                  type="number"
                  required
                  step="0.01"
                  min="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(parseFloat(e.target.value) || 0)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono font-bold text-sm focus:outline-none focus:bg-white"
                />
              </div>

              {paymentError && (
                <div className="p-2.5 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-800 font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{paymentError}</span>
                </div>
              )}

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Payment Method</label>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPayMethod('bank_transfer');
                      setPaymentError(null);
                    }}
                    className={`py-1.5 px-2 rounded-lg font-bold text-xs border text-center transition-colors ${
                      payMethod === 'bank_transfer'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Bank Wire / NEFT
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPayMethod('cash');
                      setPaymentError(null);
                    }}
                    className={`py-1.5 px-2 rounded-lg font-bold text-xs border text-center transition-colors ${
                      payMethod === 'cash'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Cash Drawer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPayMethod('cheque');
                      setPaymentError(null);
                      if (payRefNumber.startsWith('TXN-BNK-')) {
                        setPayRefNumber(`CHQ-${Math.floor(100000 + Math.random() * 900000)}`);
                      }
                    }}
                    className={`py-1.5 px-2 rounded-lg font-bold text-xs border text-center transition-colors ${
                      payMethod === 'cheque'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Cheque Payment
                  </button>
                </div>
              </div>

              {payMethod === 'cash' && (
                <div
                  className={`p-2 rounded-lg border text-[11px] flex items-center justify-between ${
                    payAmount > drawerAvailableBalance
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  <span className="font-semibold">
                    Drawer Cash ({activeBranch.name}):
                  </span>
                  <span className="font-mono font-black">
                    {currency} {drawerAvailableBalance.toFixed(2)}
                  </span>
                </div>
              )}

              {payMethod === 'bank_transfer' && (
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">From Bank Account</label>
                  <select
                    value={selectedBankId}
                    onChange={(e) => setSelectedBankId(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} - Avail: {currency} {Number(b.currentBalance ?? (b as any).balance ?? 0).toFixed(2)} ({b.accountNumber || (b as any).accountNumberMasked || '****'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {payMethod === 'cheque' && (
                <div className="p-2.5 rounded-lg border border-indigo-200 bg-indigo-50/50 space-y-2.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPayChequeSource('own');
                        setPaySelectedThirdPartyChequeId('');
                        setPaymentError(null);
                      }}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-bold border transition-colors ${
                        payChequeSource === 'own'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Company Cheque (Own)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPayChequeSource('third_party');
                        setPaymentError(null);
                      }}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-bold border flex items-center justify-center gap-1 transition-colors ${
                        payChequeSource === 'third_party'
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <ArrowRightLeft className="w-3 h-3" />
                      <span>Customer Cheque ({availableThirdPartyCheques.length})</span>
                    </button>
                  </div>

                  {payChequeSource === 'own' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[10px]">
                          Issuing Bank Account
                        </label>
                        <select
                          value={selectedBankId}
                          onChange={(e) => setSelectedBankId(e.target.value)}
                          className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-md text-[11px] text-slate-900"
                        >
                          {bankAccounts.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.bankName} ({currency} {Number(b.currentBalance ?? (b as any).balance ?? 0).toFixed(0)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[10px]">
                          Cheque Due Date
                        </label>
                        <input
                          type="date"
                          value={payChequeDueDate}
                          onChange={(e) => setPayChequeDueDate(e.target.value)}
                          className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-md text-[11px] font-mono text-slate-900"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="text-purple-900 font-semibold block text-[10px]">
                        Select Received Customer Cheque to Endorse (3rd-Party):
                      </label>
                      {availableThirdPartyCheques.length === 0 ? (
                        <div className="p-2 rounded bg-white border border-purple-200 text-[11px] text-slate-500">
                          No un-cleared received customer cheques are currently available in hand.
                        </div>
                      ) : (
                        <select
                          value={paySelectedThirdPartyChequeId}
                          onChange={(e) => {
                            const cid = e.target.value;
                            setPaySelectedThirdPartyChequeId(cid);
                            const chq = availableThirdPartyCheques.find((c) => c.id === cid);
                            if (chq) {
                              setPayAmount(chq.amount);
                              setPayRefNumber(chq.chequeNumber);
                              setPayNotes(
                                `3rd-Party Customer Cheque #${chq.chequeNumber} from ${chq.partyName} endorsed to ${selectedSupplier.name}`
                              );
                            }
                          }}
                          className="w-full px-2 py-1.5 bg-white border border-purple-300 rounded-md text-[11px] text-slate-900 font-semibold"
                        >
                          <option value="">-- Choose Customer Cheque --</option>
                          {availableThirdPartyCheques.map((c) => (
                            <option key={c.id} value={c.id}>
                              #{c.chequeNumber} • {c.partyName} • {currency} {Number(c.amount || 0).toFixed(2)} • Due {c.dueDate}
                            </option>
                          ))}
                        </select>
                      )}
                      {paySelectedThirdPartyChequeId && (
                        <div className="text-[10px] text-purple-800 bg-purple-100/70 px-2 py-1 rounded border border-purple-200">
                          Transfers directly from Customer to Supplier. Zero impact on company bank accounts. If it bounces, both accounts recalculate automatically.
                        </div>
                      )}
                    </div>
                  )}

                  <label className="flex items-start gap-1.5 text-[10.5px] text-slate-700 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={payChequeDeductNow}
                      onChange={(e) => setPayChequeDeductNow(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-indigo-600"
                    />
                    <span>
                      Deduct supplier payable immediately (provisional — auto-recalculates if cheque bounces; uncheck to deduct only when Passed/Cleared)
                    </span>
                  </label>
                </div>
              )}

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                  {payMethod === 'cheque' ? 'Cheque Number #' : 'Reference / Cheque / UTR #'}
                </label>
                <input
                  type="text"
                  placeholder={payMethod === 'cheque' ? 'e.g. CHQ-09921' : 'e.g. TXN-BNK-881920 or CHQ-09921'}
                  value={payRefNumber}
                  onChange={(e) => setPayRefNumber(e.target.value)}
                  readOnly={payMethod === 'cheque' && payChequeSource === 'third_party' && !!paySelectedThirdPartyChequeId}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:bg-white"
                />
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Remarks / Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Cleared bill for 200m Pure Silk rolls"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmittingPayment}
                  onClick={() => setShowPaymentModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmittingPayment
                    ? 'Processing...'
                    : payMethod === 'cheque' && !payChequeDeductNow
                    ? `Register Cheque ${currency} ${Number(payAmount || 0).toFixed(2)}`
                    : `Confirm & Settle ${currency} ${Number(payAmount || 0).toFixed(2)}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SUPPLIER / CUSTOMER-VENDOR LEDGER STATEMENT */}
      {showLedgerModal && selectedSupplier && (() => {
        const selectedCv = customerVendorDataById.get(selectedSupplier.id);
        const isCustModal = Boolean(selectedCv?.isCustomerVendor);
        const unifiedRows = selectedCv?.unifiedEntries || [];
        return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-3xl w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {isCustModal ? 'CUSTOMER / VENDOR STATEMENT OF ACCOUNT' : 'STATEMENT OF ACCOUNT'}: {selectedSupplier.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {selectedSupplier.category} • {selectedSupplier.city || 'No city'} • Contact: {selectedSupplier.contactPerson || 'Direct'} ({selectedSupplier.phone || 'N/A'})
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleOpenEditSupplierModal(selectedSupplier)}
                  className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold rounded text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <Edit className="w-3 h-3" />
                  <span>Edit Vendor</span>
                </button>
                <button
                  onClick={() => setShowLedgerModal(false)}
                  className="p-1 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Summary metrics header */}
            {isCustModal && selectedCv ? (
              <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-xs">
                <div>
                  <span className="text-[10px] text-slate-500 block">TOTAL SALES BILLED</span>
                  <span className="font-bold font-mono text-slate-900 text-sm">
                    {currency} {Number(selectedCv.totalSalesBilled || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">AMOUNT COLLECTED</span>
                  <span className="font-bold font-mono text-emerald-600 text-sm">
                    {currency} {Number(selectedCv.totalCollected || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">RECEIVABLE BALANCE</span>
                  <span className="font-black font-mono text-rose-600 text-sm">
                    {currency} {Number(selectedCv.outstandingReceivable || 0).toFixed(2)}
                  </span>
                  {selectedCv.supplierPayable > 0 && (
                    <span className="text-[9.5px] font-mono text-amber-700 block">
                      Supplier Payable: {currency} {selectedCv.supplierPayable.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-xs">
                <div>
                  <span className="text-[10px] text-slate-500 block">TOTAL PURCHASES</span>
                  <span className="font-bold font-mono text-slate-900 text-sm">
                    {currency} {Number(selectedSupplier.totalPurchases || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">AMOUNT CLEARED</span>
                  <span className="font-bold font-mono text-emerald-600 text-sm">
                    {currency} {Number(selectedSupplier.paidAmount || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">OUTSTANDING BALANCE</span>
                  <span className="font-black font-mono text-rose-600 text-sm">
                    {currency} {Number(selectedSupplier.outstandingPayable || 0).toFixed(2)}
                  </span>
                </div>
              </div>
            )}

            {/* Transaction List (Bill-Wise Expandable) */}
            <div className="overflow-y-auto flex-1 rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px]">
                  <tr>
                    <th className="py-2 px-2 w-6"></th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Ref / Voucher #</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3">Description</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {isCustModal ? (
                    unifiedRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-slate-400 italic">
                          No sales bills, payments, or transactions recorded for this customer/vendor yet.
                        </td>
                      </tr>
                    ) : (
                      unifiedRows.map((entry) => {
                        const modalKey = `cmodal_${entry.id}`;
                        const isExpanded = !!expandedTxIds[modalKey];
                        const hasDetails =
                          entry.lineItems.length > 0 ||
                          Boolean(entry.notes) ||
                          entry.kind === 'sale_bill' ||
                          entry.kind === 'sale_credit' ||
                          entry.kind === 'purchase_bill' ||
                          entry.kind === 'customer_return' ||
                          entry.kind === 'debit_note';
                        const isPositive = entry.signedDelta > 0 || entry.kind === 'sale_bill' || entry.kind === 'purchase_bill';
                        const isPayment = entry.kind === 'payment_received' || entry.kind === 'payment_made';
                        const isRet = entry.kind === 'customer_return' || entry.kind === 'debit_note';
                        return (
                          <React.Fragment key={entry.id}>
                            <tr
                              onClick={() => hasDetails && toggleExpandTx(modalKey)}
                              className={`transition-colors ${hasDetails ? 'cursor-pointer hover:bg-indigo-50/40' : 'hover:bg-slate-50'} ${entry.isVoided ? 'opacity-60' : ''}`}
                            >
                              <td className="py-2 px-2 text-center">
                                {hasDetails && (
                                  isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-indigo-600 inline" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 inline" />
                                  )
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-600 text-[11px]">{entry.date}</td>
                              <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                                {entry.referenceNumber}
                                {entry.lineItems.length > 0 && (
                                  <span className="ml-1 text-[9px] font-sans px-1 py-0.5 rounded bg-slate-100 text-slate-600">
                                    {entry.lineItems.length} item{entry.lineItems.length === 1 ? '' : 's'}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                    isRet
                                      ? 'bg-purple-100 text-purple-800'
                                      : isPayment
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : entry.kind === 'sale_bill' || entry.kind === 'sale_credit'
                                      ? 'bg-indigo-100 text-indigo-800'
                                      : entry.kind === 'purchase_bill'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {entry.label}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-slate-700 text-[11px]">{entry.description || entry.notes || '—'}</td>
                              <td
                                className={`py-2 px-3 text-right font-mono font-bold text-xs ${
                                  isPayment
                                    ? 'text-emerald-600'
                                    : isRet
                                    ? 'text-purple-700'
                                    : 'text-slate-900'
                                }`}
                              >
                                {isPayment || isRet ? '- ' : isPositive ? '+ ' : ''}
                                {currency} {Number(entry.amount || 0).toFixed(2)}
                              </td>
                              <td
                                className={`py-2 px-3 text-right font-mono font-bold text-xs ${
                                  Number(entry.runningBalance || 0) > 0 ? 'text-rose-700' : 'text-emerald-700'
                                }`}
                              >
                                {currency} {Number(entry.runningBalance || 0).toFixed(2)}
                              </td>
                            </tr>
                            {isExpanded && hasDetails && (
                              <tr className="bg-slate-50">
                                <td colSpan={7} className="p-2.5 border-t border-slate-200">
                                  {entry.lineItems.length > 0 ? (
                                    <div className="bg-white rounded border border-slate-200 overflow-hidden">
                                      <table className="w-full text-left text-[10.5px]">
                                        <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[9px]">
                                          <tr>
                                            <th className="py-1 px-2">#</th>
                                            <th className="py-1 px-2">Product</th>
                                            <th className="py-1 px-2">Code</th>
                                            <th className="py-1 px-2 text-right">Qty</th>
                                            <th className="py-1 px-2 text-right">
                                              {entry.source === 'customer' ? 'Unit Price' : 'Unit Cost'}
                                            </th>
                                            <th className="py-1 px-2 text-right">Total</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {entry.lineItems.map((li, idx) => (
                                            <tr key={`${entry.id}-li-${idx}`}>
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
                                    <span className="text-[11px] text-slate-600 italic">
                                      {entry.notes || entry.description || 'No individual product line items recorded for this voucher.'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )
                  ) : supplierTransactionsList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400 italic">
                        No transactions recorded for this supplier yet.
                      </td>
                    </tr>
                  ) : (
                    supplierTransactionsList.map((tx) => {
                      const isBill = tx.type === 'purchase_bill';
                      const isReturn = tx.type === 'debit_note';
                      const isBounce = tx.type === 'cheque_bounce_reversal';
                      const modalKey = `modal_${tx.id}`;
                      const isExpanded = !!expandedTxIds[modalKey];
                      const hasDetails = isBill || isReturn || isBounce || tx.resolvedLineItems.length > 0 || Boolean(tx.linkedReturn) || Boolean(tx.linkedInvoice) || Boolean(tx.notes);
                      const subTotalPages = Math.max(1, Math.ceil(tx.resolvedLineItems.length / EXPANDED_ITEMS_PAGE_SIZE));
                      const subPage = Math.min(expandedItemPageMap[modalKey] || 1, subTotalPages);
                      const visibleSubItems = tx.resolvedLineItems.slice(
                        (subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE,
                        subPage * EXPANDED_ITEMS_PAGE_SIZE
                      );
                      return (
                        <React.Fragment key={tx.id}>
                          <tr
                            onClick={() => hasDetails && toggleExpandTx(modalKey)}
                            className={`transition-colors ${hasDetails ? 'cursor-pointer hover:bg-indigo-50/40' : 'hover:bg-slate-50'}`}
                          >
                            <td className="py-2 px-2 text-center">
                              {hasDetails && (
                                isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-indigo-600 inline" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 inline" />
                                )
                              )}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-600 text-[11px]">{tx.date}</td>
                            <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                              {tx.referenceNumber || tx.id}
                              {tx.resolvedLineItems.length > 0 && (
                                <span className="ml-1 text-[9px] font-sans px-1 py-0.5 rounded bg-slate-100 text-slate-600">
                                  {tx.resolvedLineItems.length} items
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <span
                                className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                  isBill
                                    ? 'bg-amber-100 text-amber-800'
                                    : isReturn
                                    ? 'bg-purple-100 text-purple-800'
                                    : isBounce
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {isBill
                                  ? 'Purchase Bill'
                                  : isReturn
                                  ? 'Return / Debit Note'
                                  : isBounce
                                  ? 'Cheque Bounced (+Payable)'
                                  : Number(tx.amount || 0) === 0 && tx.paymentMethod === 'cheque'
                                  ? 'Cheque Pending'
                                  : 'Disbursed'}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-slate-700 text-[11px]">
                              {tx.itemsSummary || tx.notes}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-bold text-xs ${
                                isBill
                                  ? 'text-slate-900'
                                  : isBounce
                                  ? 'text-rose-700'
                                  : isReturn
                                  ? 'text-purple-700'
                                  : 'text-emerald-600'
                              }`}
                            >
                              {isBill || isBounce
                                ? `+ ${currency} ${Number(tx.amount || 0).toFixed(2)}`
                                : `- ${currency} ${Number(tx.amount || 0).toFixed(2)}`}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-bold text-xs ${
                                Number(tx.runningBalance ?? 0) > 0 ? 'text-rose-700' : 'text-emerald-700'
                              }`}
                            >
                              {currency} {Number(tx.runningBalance ?? 0).toFixed(2)}
                            </td>
                          </tr>
                          {isExpanded && hasDetails && (
                            <tr className="bg-slate-50">
                              <td colSpan={7} className="p-2.5 border-t border-slate-200">
                                {tx.linkedInvoice && (
                                  <div className="mb-2 flex flex-wrap items-center gap-2 text-[10px]">
                                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold">
                                      Invoice: {tx.linkedInvoice.status?.replace(/_/g, ' ').toUpperCase()} • Due: {currency} {Number(tx.linkedInvoice.balanceDue || 0).toFixed(2)}
                                      {tx.linkedInvoice.dueDate ? ` (${tx.linkedInvoice.dueDate})` : ''}
                                    </span>
                                  </div>
                                )}
                                {tx.resolvedLineItems.length > 0 ? (
                                  <div className="bg-white rounded border border-slate-200 overflow-hidden">
                                    <table className="w-full text-left text-[10.5px]">
                                      <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[9px]">
                                        <tr>
                                          <th className="py-1 px-2">#</th>
                                          <th className="py-1 px-2">Product</th>
                                          <th className="py-1 px-2">Code</th>
                                          <th className="py-1 px-2 text-right">Qty</th>
                                          <th className="py-1 px-2 text-right">Unit Cost</th>
                                          <th className="py-1 px-2 text-right">Total</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {visibleSubItems.map((li, idx) => (
                                          <tr key={`${tx.id}-mli-${(subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE + idx}`}>
                                            <td className="py-1 px-2 font-mono text-slate-400">
                                              {(subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE + idx + 1}
                                            </td>
                                            <td className="py-1 px-2 font-semibold text-slate-900">{li.fabricName}</td>
                                            <td className="py-1 px-2 font-mono text-slate-500">{li.fabricCode || '-'}</td>
                                            <td className="py-1 px-2 text-right font-mono">{li.quantity} {li.unit || ''}</td>
                                            <td className="py-1 px-2 text-right font-mono">{currency} {Number(li.unitCost || 0).toFixed(2)}</td>
                                            <td className="py-1 px-2 text-right font-mono font-bold">{currency} {Number(li.totalCost || 0).toFixed(2)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                    {tx.resolvedLineItems.length > EXPANDED_ITEMS_PAGE_SIZE && (
                                      <div className="px-2 py-1 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-600">
                                        <span>
                                          {(subPage - 1) * EXPANDED_ITEMS_PAGE_SIZE + 1}–{Math.min(subPage * EXPANDED_ITEMS_PAGE_SIZE, tx.resolvedLineItems.length)} of {tx.resolvedLineItems.length} items
                                        </span>
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={subPage <= 1}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setExpandedItemPage(modalKey, subPage - 1);
                                            }}
                                            className="px-1.5 py-0.5 bg-white border border-slate-300 rounded font-semibold disabled:opacity-40 cursor-pointer"
                                          >
                                            Prev
                                          </button>
                                          <span className="font-mono font-bold">{subPage}/{subTotalPages}</span>
                                          <button
                                            type="button"
                                            disabled={subPage >= subTotalPages}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setExpandedItemPage(modalKey, subPage + 1);
                                            }}
                                            className="px-1.5 py-0.5 bg-white border border-slate-300 rounded font-semibold disabled:opacity-40 cursor-pointer"
                                          >
                                            Next
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-600 italic">
                                    {tx.notes || tx.itemsSummary || 'No individual product line items recorded for this voucher.'}
                                  </span>
                                )}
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

            {/* Footer with actions */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    if (selectedSupplier.phone) {
                      const summaryText =
                        isCustModal && selectedCv
                          ? `Statement Summary for ${selectedSupplier.name}: Total Sales: ${currency} ${selectedCv.totalSalesBilled.toFixed(2)}, Amount Collected: ${currency} ${selectedCv.totalCollected.toFixed(2)}, Current Balance Due: ${currency} ${selectedCv.outstandingReceivable.toFixed(2)}.`
                          : `Statement Summary for ${selectedSupplier.name}: Total Purchases: ${currency} ${Number(selectedSupplier.totalPurchases || 0).toFixed(2)}, Amount Paid: ${currency} ${Number(selectedSupplier.paidAmount || 0).toFixed(2)}, Current Outstanding Balance: ${currency} ${Number(selectedSupplier.outstandingPayable || 0).toFixed(2)}.`;
                      sendWhatsAppNotification(
                        selectedSupplier.contactPerson || selectedSupplier.name,
                        selectedSupplier.phone,
                        'invoice',
                        summaryText,
                        selectedSupplier.id,
                        true
                      );
                    } else {
                      showVendorToast('No phone number on record for this account.');
                    }
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Send WhatsApp Statement</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPrintLedgerModal(selectedSupplier)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Statement</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowLedgerModal(false)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                {isCustModal && selectedCv?.match?.customerId && (selectedCv.outstandingReceivable > 0 || selectedCv.supplierPayable <= 0) ? (
                  <button
                    onClick={() => {
                      setShowLedgerModal(false);
                      handleOpenCollectCustomerModal(selectedSupplier, selectedCv);
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <DollarSign className="w-3.5 h-3.5" />
                    <span>Collect Payment</span>
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setShowLedgerModal(false);
                      handleOpenPaymentModal(selectedSupplier);
                    }}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <DollarSign className="w-3.5 h-3.5" />
                    <span>Disburse Payment</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* MODAL: PRINT VENDOR LEDGER SUMMARY (DATE-RANGE STATEMENT) */}
      {showPrintLedgerModal && printLedgerSupplier && liveLedgerStatement && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-3xl w-full p-4 shadow-2xl border border-slate-200 space-y-3 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 shrink-0">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                  <Printer className="w-4 h-4 text-emerald-600" />
                  <span>PRINT VENDOR STATEMENT OF ACCOUNT (SUMMARY)</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  {printLedgerSupplier.name} ({printLedgerSupplier.category}) • Concise date-range statement from Opening Balance to Current Balance (no product details)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPrintLedgerModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600 cursor-pointer print:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Date Range Filter Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs shrink-0">
              <div>
                <label className="text-[10.5px] font-bold uppercase text-slate-600 block mb-0.5">
                  From Date (Opening Balance Date)
                </label>
                <input
                  id="input-ledger-print-from"
                  type="date"
                  value={ledgerPrintFromDate}
                  onChange={(e) => {
                    setLedgerPrintFromDate(e.target.value);
                    setLedgerPrintError(null);
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-bold uppercase text-slate-600 block mb-0.5">
                  To Date (Period End)
                </label>
                <input
                  id="input-ledger-print-to"
                  type="date"
                  value={ledgerPrintToDate}
                  onChange={(e) => {
                    setLedgerPrintToDate(e.target.value);
                    setLedgerPrintError(null);
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs text-slate-900"
                />
              </div>
              <div className="flex items-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const end = new Date().toISOString().slice(0, 10);
                    const start = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
                    setLedgerPrintFromDate(start);
                    setLedgerPrintToDate(end);
                    setLedgerPrintError(null);
                  }}
                  className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  Last 30 Days
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
                    const end = now.toISOString().slice(0, 10);
                    setLedgerPrintFromDate(start);
                    setLedgerPrintToDate(end);
                    setLedgerPrintError(null);
                  }}
                  className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  This Month
                </button>
              </div>
            </div>

            {ledgerPrintError && (
              <div className="p-2 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-800 font-semibold flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{ledgerPrintError}</span>
              </div>
            )}

            {/* Statement KPIs: Opening Balance -> Closing Balance -> Current Balance */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs shrink-0">
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[9.5px] uppercase font-bold text-slate-500 block">
                  Opening ({liveLedgerStatement.fromDate})
                </span>
                <span className="font-mono font-black text-slate-900">
                  {currency} {liveLedgerStatement.openingBalance.toFixed(2)}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-amber-50/70 border border-amber-200">
                <span className="text-[9.5px] uppercase font-bold text-amber-700 block">
                  Period Purchases (+)
                </span>
                <span className="font-mono font-black text-slate-900">
                  {currency} {liveLedgerStatement.periodPurchases.toFixed(2)}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200">
                <span className="text-[9.5px] uppercase font-bold text-emerald-700 block">
                  Paid / Returns (-)
                </span>
                <span className="font-mono font-black text-emerald-700">
                  {currency} {(liveLedgerStatement.periodPayments + liveLedgerStatement.periodReturns).toFixed(2)}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-slate-100 border border-slate-300">
                <span className="text-[9.5px] uppercase font-bold text-slate-600 block">
                  Closing ({liveLedgerStatement.toDate})
                </span>
                <span className="font-mono font-black text-slate-900">
                  {currency} {liveLedgerStatement.closingBalance.toFixed(2)}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200">
                <span className="text-[9.5px] uppercase font-bold text-indigo-700 block">
                  Current Balance
                </span>
                <span className={`font-mono font-black ${liveLedgerStatement.currentBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {currency} {liveLedgerStatement.currentBalance.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Summary Preview Table */}
            <div className="overflow-y-auto flex-1 rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="py-2 px-2.5">Date</th>
                    <th className="py-2 px-2.5">Voucher / Ref</th>
                    <th className="py-2 px-2.5">Type</th>
                    <th className="py-2 px-2.5">Mode / Particulars</th>
                    <th className="py-2 px-2.5 text-right">Purchases (+)</th>
                    <th className="py-2 px-2.5 text-right">Paid / Cr (-)</th>
                    <th className="py-2 px-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr className="bg-slate-50 font-bold">
                    <td className="py-2 px-2.5 font-mono text-[11px]">{liveLedgerStatement.fromDate}</td>
                    <td className="py-2 px-2.5 font-mono">OPENING B/F</td>
                    <td className="py-2 px-2.5">Balance B/F</td>
                    <td className="py-2 px-2.5 text-slate-600">Opening Balance as on {liveLedgerStatement.fromDate}</td>
                    <td className="py-2 px-2.5 text-right font-mono">-</td>
                    <td className="py-2 px-2.5 text-right font-mono">-</td>
                    <td className="py-2 px-2.5 text-right font-mono text-slate-900">
                      {currency} {liveLedgerStatement.openingBalance.toFixed(2)}
                    </td>
                  </tr>
                  {liveLedgerStatement.rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400 italic">
                        No vouchers recorded between {liveLedgerStatement.fromDate} and {liveLedgerStatement.toDate}.
                      </td>
                    </tr>
                  ) : (
                    liveLedgerStatement.rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600">{r.date}</td>
                        <td className="py-1.5 px-2.5 font-mono font-bold text-slate-900">{r.referenceNumber}</td>
                        <td className="py-1.5 px-2.5 text-[11px]">{r.typeLabel}</td>
                        <td className="py-1.5 px-2.5 text-[11px] text-slate-600 max-w-[200px] truncate">
                          {r.paymentMethodLabel}{r.particulars ? ` — ${r.particulars}` : ''}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono">
                          {r.purchaseAmount > 0 ? `${currency} ${r.purchaseAmount.toFixed(2)}` : '-'}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono text-emerald-700">
                          {r.creditOrPaidAmount > 0 ? `${currency} ${r.creditOrPaidAmount.toFixed(2)}` : '-'}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900">
                          {currency} {r.runningBalance.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-slate-100 font-black border-t-2 border-slate-300">
                    <td className="py-2 px-2.5 font-mono text-[11px]">{liveLedgerStatement.toDate}</td>
                    <td className="py-2 px-2.5 font-mono">CLOSING C/F</td>
                    <td className="py-2 px-2.5">Period Total</td>
                    <td className="py-2 px-2.5 text-[11px]">
                      Current Balance: {currency} {liveLedgerStatement.currentBalance.toFixed(2)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono">
                      {currency} {liveLedgerStatement.periodPurchases.toFixed(2)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono text-emerald-700">
                      {currency} {(liveLedgerStatement.periodPayments + liveLedgerStatement.periodReturns).toFixed(2)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono text-slate-900">
                      {currency} {liveLedgerStatement.closingBalance.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="pt-2 flex items-center justify-between border-t border-slate-200 shrink-0 print:hidden">
              <span className="text-[11px] text-slate-500">
                Statement prints summary voucher totals only (no line-item fabric breakdowns).
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPrintLedgerModal(false)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                <button
                  id="btn-execute-print-vendor-ledger"
                  type="button"
                  onClick={() => {
                    if (ledgerPrintFromDate && ledgerPrintToDate && ledgerPrintFromDate > ledgerPrintToDate) {
                      setLedgerPrintError('From Date cannot be after To Date.');
                      return;
                    }
                    const ok = executePrintVendorLedger(
                      liveLedgerStatement,
                      storeSettings,
                      activeBranch
                    );
                    if (!ok) {
                      setLedgerPrintError('Unable to initiate statement print. Please check browser print settings.');
                      return;
                    }
                    showVendorToast(`Sent summary statement for "${printLedgerSupplier.name}" to printer`);
                  }}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Statement</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REGISTER NEW VENDOR */}
      {showAddSupplierModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-lg w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">REGISTER NEW TEXTILE VENDOR</h3>
                <p className="text-[11px] text-slate-500">Record supplier profile, bank account, and credit terms</p>
              </div>
              <button
                onClick={() => setShowAddSupplierModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSupplier} className="space-y-2.5 text-xs">
              {supplierSaveError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{supplierSaveError}</span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                    Vendor / Mill Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Sample Supplier"
                    value={newSupplier.name}
                    onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Vendor Category</label>
                  <select
                    value={newSupplier.category}
                    onChange={(e) => setNewSupplier({ ...newSupplier, category: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  >
                    {vendorCategoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Contact Person</label>
                  <input
                    type="text"
                    placeholder="e.g. David Miller"
                    value={newSupplier.contactPerson}
                    onChange={(e) => setNewSupplier({ ...newSupplier, contactPerson: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Phone / Contact</label>
                  <input
                    type="text"
                    placeholder="+1 555 249 0182"
                    value={newSupplier.phone}
                    onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">City / State</label>
                  <input
                    type="text"
                    placeholder="New York, NY"
                    value={newSupplier.city}
                    onChange={(e) => setNewSupplier({ ...newSupplier, city: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Tax ID / Reg Number</label>
                  <input
                    type="text"
                    placeholder="TAX-991283-A"
                    value={newSupplier.taxNumber}
                    onChange={(e) => setNewSupplier({ ...newSupplier, taxNumber: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono uppercase focus:outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Email Address</label>
                  <input
                    type="email"
                    placeholder="accounts@prestigemills.com"
                    value={newSupplier.email}
                    onChange={(e) => setNewSupplier({ ...newSupplier, email: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Credit Terms (Days)</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={newSupplier.paymentTermsDays}
                    onChange={(e) =>
                      setNewSupplier({
                        ...newSupplier,
                        paymentTermsDays: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Registered Address</label>
                <input
                  type="text"
                  placeholder="12 Textile Park Road, Industrial Zone"
                  value={newSupplier.address}
                  onChange={(e) => setNewSupplier({ ...newSupplier, address: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                />
              </div>

              {/* Vendor Bank Details */}
              <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                <span className="text-[11px] font-bold text-slate-800 block">Supplier Bank Account (for Disbursements)</span>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-600 block mb-0.5 text-[10px]">Bank Name</label>
                    <input
                      type="text"
                      placeholder="Commercial Bank"
                      value={newSupplier.bankName}
                      onChange={(e) => setNewSupplier({ ...newSupplier, bankName: e.target.value })}
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 block mb-0.5 text-[10px]">Account Number</label>
                    <input
                      type="text"
                      placeholder="50200088192019"
                      value={newSupplier.accountNumber}
                      onChange={(e) => setNewSupplier({ ...newSupplier, accountNumber: e.target.value })}
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs font-mono focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-600 block mb-0.5 text-[10px]">Account Holder</label>
                    <input
                      type="text"
                      placeholder="e.g. Account Holder Name"
                      value={newSupplier.accountHolder}
                      onChange={(e) => setNewSupplier({ ...newSupplier, accountHolder: e.target.value })}
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 block mb-0.5 text-[10px]">Routing / Swift / Branch</label>
                    <input
                      type="text"
                      placeholder="CMBNUS33 - Downtown"
                      value={newSupplier.ifscOrBranch}
                      onChange={(e) => setNewSupplier({ ...newSupplier, ifscOrBranch: e.target.value })}
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs font-mono focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSavingSupplier}
                  onClick={() => {
                    setSupplierSaveError(null);
                    setShowAddSupplierModal(false);
                  }}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSupplier}
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors disabled:opacity-60"
                >
                  {isSavingSupplier ? 'Saving...' : 'Save Vendor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT VENDOR / SUPPLIER DETAILS */}
      {editingSupplier && (() => {
        const baseCategories = vendorCategoryOptions;
        const categoryOptions = baseCategories.includes(editSupplierForm.category)
          ? baseCategories
          : [editSupplierForm.category, ...baseCategories];

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
            <div className="bg-white rounded-xl max-w-lg w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                    <Edit className="w-4 h-4 text-indigo-600" />
                    <span>EDIT VENDOR DETAILS</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Update profile, contact details, tax ID, credit terms, and bank account for{' '}
                    <strong className="text-slate-800">{editingSupplier.name}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingSupplier(null)}
                  className="p-1 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2 rounded-lg border border-slate-200 text-[11px]">
                <div>
                  <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Total Purchases</span>
                  <span className="font-mono font-bold text-slate-900">
                    {currency} {Number(editingSupplier.totalPurchases || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Paid Amount</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {currency} {Number(editingSupplier.paidAmount || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Payable Balance</span>
                  <span className="font-mono font-bold text-rose-700">
                    {currency} {Number(editingSupplier.outstandingPayable || 0).toFixed(2)}
                  </span>
                </div>
              </div>

              <form onSubmit={handleSaveEditedSupplier} className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                      Vendor / Mill Name *
                    </label>
                    <input
                      id="edit-supplier-name"
                      type="text"
                      required
                      maxLength={150}
                      placeholder="e.g. Sample Supplier"
                      value={editSupplierForm.name}
                      onChange={(e) => setEditSupplierForm({ ...editSupplierForm, name: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                      Company / Legal Name
                    </label>
                    <input
                      id="edit-supplier-company"
                      type="text"
                      maxLength={150}
                      placeholder="Registered company name"
                      value={editSupplierForm.companyName}
                      onChange={(e) => setEditSupplierForm({ ...editSupplierForm, companyName: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Vendor Category</label>
                    <select
                      id="edit-supplier-category"
                      value={editSupplierForm.category}
                      onChange={(e) =>
                        setEditSupplierForm({ ...editSupplierForm, category: e.target.value as Supplier['category'] })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                    >
                      {categoryOptions.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Contact Person</label>
                    <input
                      id="edit-supplier-contact"
                      type="text"
                      placeholder="e.g. David Miller"
                      value={editSupplierForm.contactPerson}
                      onChange={(e) => setEditSupplierForm({ ...editSupplierForm, contactPerson: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Phone / Contact</label>
                    <input
                      id="edit-supplier-phone"
                      type="text"
                      placeholder="+94 77 123 4567"
                      value={editSupplierForm.phone}
                      onChange={(e) => setEditSupplierForm({ ...editSupplierForm, phone: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Email Address</label>
                    <input
                      id="edit-supplier-email"
                      type="email"
                      placeholder="accounts@vendor.com"
                      value={editSupplierForm.email}
                      onChange={(e) => setEditSupplierForm({ ...editSupplierForm, email: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">City / State</label>
                    <input
                      id="edit-supplier-city"
                      type="text"
                      placeholder="Colombo"
                      value={editSupplierForm.city}
                      onChange={(e) => setEditSupplierForm({ ...editSupplierForm, city: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Tax ID / GSTIN</label>
                    <input
                      id="edit-supplier-tax"
                      type="text"
                      placeholder="TAX-991283-A"
                      value={editSupplierForm.taxNumber}
                      onChange={(e) => setEditSupplierForm({ ...editSupplierForm, taxNumber: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono uppercase focus:outline-none focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Credit Terms (Days)</label>
                    <input
                      id="edit-supplier-terms"
                      type="number"
                      min={0}
                      max={365}
                      value={editSupplierForm.paymentTermsDays}
                      onChange={(e) =>
                        setEditSupplierForm({
                          ...editSupplierForm,
                          paymentTermsDays: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Full Street Address</label>
                  <input
                    id="edit-supplier-address"
                    type="text"
                    placeholder="Street, Textile Market / Industrial Zone"
                    value={editSupplierForm.address}
                    onChange={(e) => setEditSupplierForm({ ...editSupplierForm, address: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>

                {/* Vendor Bank Details */}
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                  <span className="text-[11px] font-bold text-slate-800 block">
                    Supplier Bank Account (for Disbursements)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-slate-600 block mb-0.5 text-[10px]">Bank Name</label>
                      <input
                        id="edit-supplier-bank-name"
                        type="text"
                        placeholder="Commercial Bank"
                        value={editSupplierForm.bankName}
                        onChange={(e) => setEditSupplierForm({ ...editSupplierForm, bankName: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 block mb-0.5 text-[10px]">Account Number</label>
                      <input
                        id="edit-supplier-bank-account"
                        type="text"
                        placeholder="50200088192019"
                        value={editSupplierForm.accountNumber}
                        onChange={(e) => setEditSupplierForm({ ...editSupplierForm, accountNumber: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-slate-600 block mb-0.5 text-[10px]">Account Holder</label>
                      <input
                        id="edit-supplier-bank-holder"
                        type="text"
                        placeholder="Account holder name"
                        value={editSupplierForm.accountHolder}
                        onChange={(e) => setEditSupplierForm({ ...editSupplierForm, accountHolder: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 block mb-0.5 text-[10px]">Routing / Swift / Branch</label>
                      <input
                        id="edit-supplier-bank-branch"
                        type="text"
                        placeholder="Branch / IFSC / SWIFT"
                        value={editSupplierForm.ifscOrBranch}
                        onChange={(e) => setEditSupplierForm({ ...editSupplierForm, ifscOrBranch: e.target.value })}
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-slate-900 text-xs font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Internal Notes</label>
                  <textarea
                    id="edit-supplier-notes"
                    rows={2}
                    placeholder="Lead times, dyeing quality notes, special credit arrangements..."
                    value={editSupplierForm.notes}
                    onChange={(e) => setEditSupplierForm({ ...editSupplierForm, notes: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white resize-none"
                  />
                </div>

                {editSupplierSaveError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{editSupplierSaveError}</span>
                  </div>
                )}

                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingEditSupplier}
                    onClick={() => {
                      setEditSupplierSaveError(null);
                      setEditingSupplier(null);
                    }}
                    className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    id="btn-save-edit-supplier"
                    type="submit"
                    disabled={isSavingEditSupplier}
                    className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isSavingEditSupplier ? 'Saving...' : 'Save Vendor Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* MODAL: ADD BANK ACCOUNT */}
      {showAddBankModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">LINK COMPANY BANK ACCOUNT</h3>
                <p className="text-[11px] text-slate-500">Add operational checking or CC account for payments</p>
              </div>
              <button
                onClick={() => setShowAddBankModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateBank} className="space-y-2.5 text-xs">
              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Bank Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. First Commercial Merchant Bank"
                  value={newBank.bankName}
                  onChange={(e) => setNewBank({ ...newBank, bankName: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Account Type</label>
                  <select
                    value={newBank.accountType}
                    onChange={(e) => setNewBank({ ...newBank, accountType: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  >
                    <option value="Current Account">Current Account</option>
                    <option value="Savings Account">Savings Account</option>
                    <option value="Cash Credit / Overdraft">Cash Credit / Overdraft</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Account Number *</label>
                  <input
                    type="text"
                    required
                    placeholder="0921-4481-9920"
                    value={newBank.accountNumber}
                    onChange={(e) => setNewBank({ ...newBank, accountNumber: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Branch Location</label>
                  <input
                    type="text"
                    placeholder="Downtown Financial District"
                    value={newBank.branch}
                    onChange={(e) => setNewBank({ ...newBank, branch: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Opening Balance ($)</label>
                  <input
                    type="number"
                    step="1"
                    value={newBank.currentBalance}
                    onChange={(e) => setNewBank({ ...newBank, currentBalance: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddBankModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors"
                >
                  Save Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RETURN GOODS TO VENDOR (RTV) & DEBIT NOTE */}
      <VendorReturnModal
        isOpen={showReturnModal}
        onClose={() => {
          setShowReturnModal(false);
          setSelectedSupplier(null);
        }}
        preSelectedSupplier={selectedSupplier}
        onSuccess={(rtv) => {
          // Keep list updated
        }}
      />

      {/* MODAL: RTV & DEBIT NOTE DETAIL INSPECTION */}
      {selectedRtvForView && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm tracking-wide">
                    Vendor Return Details: {selectedRtvForView.returnNumber}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/30 text-rose-200 text-[10px] font-mono font-bold">
                    {selectedRtvForView.debitNoteNumber}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Issued to {selectedRtvForView.supplierName} on {selectedRtvForView.date}
                </p>
              </div>
              <button
                onClick={() => setSelectedRtvForView(null)}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs text-slate-700">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 text-[10px] block">Branch Location:</span>
                  <span className="font-semibold text-slate-800">{selectedRtvForView.locationName}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">Debit Claim Total:</span>
                  <span className="font-bold font-mono text-rose-700 text-sm">
                    {currency} {Number(selectedRtvForView.totalDebitAmount || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">Returned Quantity:</span>
                  <span className="font-semibold text-slate-800">
                    {Number(selectedRtvForView.totalMeters || 0).toFixed(1)} meters
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">Current Status:</span>
                  <span className="font-bold uppercase text-indigo-700 text-[11px]">
                    {selectedRtvForView.status}
                  </span>
                </div>
              </div>

              {/* Items Breakdown */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3 py-1.5 font-bold text-slate-700 text-[11px]">
                  Returned Fabric Items ({selectedRtvForView.items.length})
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Fabric</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-2 text-right">Cost</th>
                      <th className="py-2 px-2 text-right">Line Total</th>
                      <th className="py-2 px-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {selectedRtvForView.items.map((item, idx) => (
                      <tr key={item.id || idx}>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900">{item.fabricName}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{item.fabricSku}</div>
                          {item.defectNotes && (
                            <div className="text-[10px] text-rose-700 italic mt-0.5">
                              {item.defectNotes}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-semibold text-slate-800">
                          {item.metersOrUnits} {item.unit}
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-slate-600">
                          {currency} {Number(item.unitCostPrice || 0).toFixed(2)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-rose-700">
                          {currency} {Number(item.totalDebitAmount || 0).toFixed(2)}
                        </td>
                        <td className="py-2 px-2 text-[10px] text-slate-600 capitalize">
                          {String(item.returnReason || '').replace(/_/g, ' ') || 'N/A'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Transporter & Settlement info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-[11px]">
                <div>
                  <span className="font-bold text-slate-700 block mb-0.5">Settlement Method:</span>
                  <p className="text-slate-600">
                    {selectedRtvForView.settlementType === 'debit_note_payable_deduction'
                      ? 'Deducted directly from supplier account payable ledger.'
                      : selectedRtvForView.settlementType === 'bank_refund'
                      ? 'Demanded bank refund from supplier.'
                      : 'Replacement fabric lot will be shipped by vendor.'}
                  </p>
                  {selectedRtvForView.notes && (
                    <p className="text-slate-500 mt-1 italic">
                      Remarks: "{selectedRtvForView.notes}"
                    </p>
                  )}
                </div>
                <div>
                  <span className="font-bold text-slate-700 block mb-0.5">Dispatch & Logistics:</span>
                  <p className="text-slate-600">
                    Carrier: <strong>{selectedRtvForView.transporterName || 'Self / In-house dispatch'}</strong>
                  </p>
                  {selectedRtvForView.lrDocketNumber && (
                    <p className="text-slate-600 font-mono">
                      LR / Docket: <strong>{selectedRtvForView.lrDocketNumber}</strong>
                    </p>
                  )}
                  {selectedRtvForView.approvedBy && (
                    <p className="text-slate-400 text-[10px] mt-1">
                      Authorized by: {selectedRtvForView.approvedBy}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-slate-50 border-t border-slate-200 p-3 flex justify-between items-center">
              <button
                onClick={() => setSelectedRtvForView(null)}
                className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={() =>
                  executePrintDebitNote(selectedRtvForView, storeSettings, activeBranch)
                }
                className="px-4 py-1.5 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Debit Note / Return Slip</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD/SCHEDULE SUPPLIER PAYMENT REMINDER MODAL */}
      {showAddReminderModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-4 py-3 bg-gradient-to-r from-amber-600 to-amber-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4" />
                <h3 className="font-bold text-sm">Schedule Supplier Payment Reminder</h3>
              </div>
              <button
                onClick={() => setShowAddReminderModal(false)}
                className="text-amber-100 hover:text-white p-1 rounded transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const sup = suppliers.find((s) => s.id === newReminderData.supplierId) || suppliers[0];
                if (!sup) return;

                const dueDate = newReminderData.reminderType === 'specific_date' 
                  ? newReminderData.specificDate 
                  : newReminderData.nextDueDate;

                addSupplierPaymentReminder({
                  supplierId: sup.id,
                  supplierName: sup.name,
                  amount: Number(newReminderData.amount) || 0,
                  reminderType: newReminderData.reminderType,
                  specificDate: newReminderData.reminderType === 'specific_date' ? newReminderData.specificDate : undefined,
                  recurringFrequency: newReminderData.reminderType === 'recurrent' ? newReminderData.recurringFrequency : undefined,
                  nextDueDate: dueDate,
                  notes: newReminderData.notes,
                  status: 'active',
                });

                setShowAddReminderModal(false);
              }}
              className="p-4 space-y-3.5 text-xs"
            >
              {/* Supplier Select */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Textile Supplier / Mill *
                </label>
                <select
                  value={newReminderData.supplierId}
                  onChange={(e) => {
                    const sup = suppliers.find((s) => s.id === e.target.value);
                    setNewReminderData((prev) => ({
                      ...prev,
                      supplierId: e.target.value,
                      amount: sup && sup.outstandingPayable > 0 ? sup.outstandingPayable : prev.amount,
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white"
                  required
                >
                  <option value="">Select Mill or Vendor...</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.category}) {Number(s.outstandingPayable || 0) > 0 ? `— Bal: ${currency} ${Number(s.outstandingPayable || 0).toFixed(2)}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Amount */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Reminder Payout Amount ({currency}) *
                </label>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold">{currency}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={newReminderData.amount}
                    onChange={(e) =>
                      setNewReminderData((prev) => ({ ...prev, amount: parseFloat(e.target.value) || 0 }))
                    }
                    className="w-full pl-6 pr-3 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 text-xs"
                    required
                  />
                </div>
              </div>

              {/* Reminder Type: Specific Date or Recurrent */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                  Schedule Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${
                      newReminderData.reminderType === 'specific_date'
                        ? 'border-amber-600 bg-amber-50/70 text-amber-950 font-bold'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="reminderType"
                      checked={newReminderData.reminderType === 'specific_date'}
                      onChange={() =>
                        setNewReminderData((prev) => ({ ...prev, reminderType: 'specific_date' }))
                      }
                      className="text-amber-600"
                    />
                    <div className="text-[11px]">
                      <div>Specific Date</div>
                      <span className="text-[10px] text-slate-500 font-normal">One-time invoice due date</span>
                    </div>
                  </label>

                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${
                      newReminderData.reminderType === 'recurrent'
                        ? 'border-purple-600 bg-purple-50/70 text-purple-950 font-bold'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="reminderType"
                      checked={newReminderData.reminderType === 'recurrent'}
                      onChange={() =>
                        setNewReminderData((prev) => ({ ...prev, reminderType: 'recurrent' }))
                      }
                      className="text-purple-600"
                    />
                    <div className="text-[11px]">
                      <div>Recurrent</div>
                      <span className="text-[10px] text-slate-500 font-normal">Regular cycles (monthly, etc.)</span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Specific Date Picker */}
              {newReminderData.reminderType === 'specific_date' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Due Date *
                  </label>
                  <input
                    type="date"
                    value={newReminderData.specificDate}
                    onChange={(e) =>
                      setNewReminderData((prev) => ({
                        ...prev,
                        specificDate: e.target.value,
                        nextDueDate: e.target.value,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-medium text-slate-900"
                    required
                  />
                </div>
              )}

              {/* Recurrent Frequency & Next Due Date */}
              {newReminderData.reminderType === 'recurrent' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Cycle Frequency *
                    </label>
                    <select
                      value={newReminderData.recurringFrequency}
                      onChange={(e) =>
                        setNewReminderData((prev) => ({
                          ...prev,
                          recurringFrequency: e.target.value as any,
                        }))
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-900 bg-white"
                    >
                      <option value="weekly">Weekly</option>
                      <option value="biweekly">Bi-weekly (Fortnightly)</option>
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly (3 Months)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      First / Next Due Date *
                    </label>
                    <input
                      type="date"
                      value={newReminderData.nextDueDate}
                      onChange={(e) =>
                        setNewReminderData((prev) => ({ ...prev, nextDueDate: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-medium text-slate-900"
                      required
                    />
                  </div>
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Payment Purpose / Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g., Raw silk batch #440 balance or Monthly weaving unit maintenance retainer..."
                  value={newReminderData.notes}
                  onChange={(e) => setNewReminderData((prev) => ({ ...prev, notes: e.target.value }))}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAddReminderModal(false)}
                  className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors cursor-pointer"
                >
                  Save Reminder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE SUPPLIER CONFIRMATION (MANDATORY BACKUP + CASCADE PURGE) */}
      {supplierToDelete && supplierDeletionImpact && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-2xl border border-rose-200 overflow-hidden">
            <div className="p-4 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Delete Vendor & Cascade Account Data?</h3>
                  <p className="text-[11px] text-rose-700 font-medium">
                    {supplierToDelete.name} ({supplierToDelete.category})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSupplierToDelete(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-xs max-h-[75vh] overflow-y-auto">
              {/* Impact Audit */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-800 uppercase text-[10px] tracking-wider">
                    Account Deletion Impact Audit
                  </span>
                  <span className="font-mono font-bold text-rose-700 text-[11px]">
                    Outstanding Payable: {currency} {Number(supplierDeletionImpact.outstandingPayable || 0).toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                  <div className="bg-white px-2 py-1.5 rounded border border-slate-200 flex justify-between">
                    <span className="text-slate-500">Ledger Entries</span>
                    <span className="font-mono font-bold text-slate-900">{supplierDeletionImpact.transactions.length}</span>
                  </div>
                  <div className="bg-white px-2 py-1.5 rounded border border-slate-200 flex justify-between">
                    <span className="text-slate-500">Purchase Orders</span>
                    <span className="font-mono font-bold text-slate-900">
                      {supplierDeletionImpact.inwardPOs.length + supplierDeletionImpact.purchaseOrders.length}
                    </span>
                  </div>
                  <div className="bg-white px-2 py-1.5 rounded border border-slate-200 flex justify-between">
                    <span className="text-slate-500">GRN Receipts</span>
                    <span className="font-mono font-bold text-slate-900">{supplierDeletionImpact.grns.length}</span>
                  </div>
                  <div className="bg-white px-2 py-1.5 rounded border border-slate-200 flex justify-between">
                    <span className="text-slate-500">Vendor Returns</span>
                    <span className="font-mono font-bold text-slate-900">{supplierDeletionImpact.vendorReturns.length}</span>
                  </div>
                  <div className="bg-white px-2 py-1.5 rounded border border-slate-200 flex justify-between">
                    <span className="text-slate-500">Reminders</span>
                    <span className="font-mono font-bold text-slate-900">{supplierDeletionImpact.reminders.length}</span>
                  </div>
                  <div className="bg-white px-2 py-1.5 rounded border border-slate-200 flex justify-between" title="Physical fabric stock remains intact; supplier reference is unlinked">
                    <span className="text-slate-500">Fabrics Unlinked</span>
                    <span className="font-mono font-bold text-indigo-700">{supplierDeletionImpact.linkedFabrics.length}</span>
                  </div>
                </div>
                <p className="text-[10.5px] text-slate-600 leading-relaxed">
                  All {supplierDeletionImpact.totalLinkedRecords} linked vendor bills, payments, POs, GRNs, debit notes, and payment reminders will be permanently deleted alongside this supplier. Physical fabric stock in inventory will stay intact with the vendor link cleared.
                </p>
              </div>

              {/* Step 1: Mandatory Pre-Deletion Archive Download */}
              <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-indigo-950 flex items-center gap-1.5 text-xs">
                    <Download className="w-4 h-4 text-indigo-600" />
                    <span>Step 1: Mandatory Account Backup Download</span>
                  </span>
                  <span className="px-1.5 py-0.5 bg-indigo-200/80 text-indigo-900 text-[9.5px] font-black uppercase rounded">
                    Required First
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Download a complete archive (<span className="font-mono font-semibold">.JSON</span> full structured backup + <span className="font-mono font-semibold">.CSV</span> statement) containing all bills, POs, GRNs, returns, and linked catalog references before deletion is unlocked.
                </p>

                {vendorBackupReceipt ? (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-lg flex items-center justify-between gap-2 text-emerald-900">
                    <div className="flex items-start gap-2 min-w-0">
                      <FileCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="font-extrabold block text-[11px]">
                          Backup Archived ({vendorBackupReceipt.totalRecordsArchived} records)
                        </span>
                        <span className="font-mono text-[10px] text-emerald-700 block truncate">
                          {vendorBackupReceipt.jsonFilename} &bull; {vendorBackupReceipt.csvFilename}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const receipt = exportVendorFullArchive(
                          supplierToDelete,
                          {
                            supplierTransactions,
                            inwardPurchaseOrders,
                            purchaseOrders,
                            goodsReceivedNotes,
                            vendorReturns,
                            supplierPaymentReminders,
                            fabrics,
                          },
                          currentUser?.name || 'Admin'
                        );
                        setVendorBackupReceipt(receipt);
                      }}
                      className="px-2 py-1 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded text-[10px] font-bold shrink-0 cursor-pointer"
                    >
                      Re-download
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const receipt = exportVendorFullArchive(
                        supplierToDelete,
                        {
                          supplierTransactions,
                          inwardPurchaseOrders,
                          purchaseOrders,
                          goodsReceivedNotes,
                          vendorReturns,
                          supplierPaymentReminders,
                          fabrics,
                        },
                        currentUser?.name || 'Admin'
                      );
                      setVendorBackupReceipt(receipt);
                      showVendorToast(`Downloaded backup archive for "${supplierToDelete.name}"`);
                    }}
                    className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Vendor Account Backup (.JSON + Ledger CSV)</span>
                  </button>
                )}
              </div>

              {/* Step 2: Explicit Confirmation */}
              <label className={`flex items-start gap-2 p-2.5 rounded-lg border text-[11px] cursor-pointer ${
                vendorBackupReceipt ? 'bg-white border-rose-200 text-slate-700' : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
              }`}>
                <input
                  type="checkbox"
                  disabled={!vendorBackupReceipt}
                  checked={ackVendorCascade}
                  onChange={(e) => setAckVendorCascade(e.target.checked)}
                  className="w-4 h-4 rounded text-rose-600 focus:ring-rose-500 mt-0.5 cursor-pointer disabled:cursor-not-allowed"
                />
                <span className="font-semibold leading-snug">
                  I confirm the vendor account backup has been saved and authorize permanent removal of <strong className="text-slate-900">{supplierToDelete.name}</strong> and all {supplierDeletionImpact.totalLinkedRecords} linked records.
                </span>
              </label>
            </div>

            <div className="p-3 bg-slate-50 flex items-center justify-between gap-2 border-t border-slate-200">
              <div className="flex items-center gap-1 text-[10px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                <span>Audit trail &amp; approval rules enforced</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSupplierToDelete(null)}
                  className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 font-bold rounded text-xs hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!vendorBackupReceipt || !ackVendorCascade}
                  onClick={async () => {
                    const name = supplierToDelete.name;
                    await deleteSupplier(supplierToDelete.id, vendorBackupReceipt || undefined);
                    setSupplierToDelete(null);
                    showVendorToast(`Deleted supplier "${name}" & all linked records`);
                  }}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-bold rounded text-xs shadow-xs cursor-pointer"
                >
                  Confirm Permanent Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE SUPPLIER TRANSACTION CONFIRMATION */}
      {supplierTxToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Ledger Entry?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently delete voucher <strong className="font-mono text-slate-900">#{supplierTxToDelete.referenceNumber || supplierTxToDelete.id}</strong> for{' '}
              <strong className="text-slate-900">{supplierTxToDelete.supplierName}</strong> ({currency} {Number(supplierTxToDelete.amount || 0).toFixed(2)})?
            </p>
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setSupplierTxToDelete(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer"
              >
                Keep Record
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ref = supplierTxToDelete.referenceNumber || supplierTxToDelete.id;
                  const ids = supplierTxToDelete.sourceTransactionIds?.length
                    ? supplierTxToDelete.sourceTransactionIds
                    : [supplierTxToDelete.id];
                  for (const txId of ids) {
                    await deleteSupplierTransaction(txId);
                  }
                  setSupplierTxToDelete(null);
                  showVendorToast(`Deleted ledger voucher #${ref}`);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE VENDOR RETURN (RTV) CONFIRMATION */}
      {rtvToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Vendor Return (RTV)?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Remove Debit Note <strong className="font-mono text-slate-900">{rtvToDelete.debitNoteNumber}</strong> ({rtvToDelete.supplierName}, {currency}{' '}
              {Number(rtvToDelete.totalDebitAmount || 0).toFixed(2)})?
            </p>
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRtvToDelete(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const dn = rtvToDelete.debitNoteNumber;
                  deleteVendorReturn(rtvToDelete.id);
                  setRtvToDelete(null);
                  showVendorToast(`Deleted vendor return ${dn}`);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DELETE BANK ACCOUNT CONFIRMATION */}
      {bankToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-4 shadow-xl border border-rose-200 space-y-3">
            <div className="flex items-center gap-2 text-rose-600 border-b border-rose-100 pb-2.5">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-bold text-slate-900 text-sm">Remove Bank Account?</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently remove <strong className="text-slate-900">{bankToDelete.bankName}</strong> (A/C:{' '}
              <span className="font-mono">{bankToDelete.accountNumber || (bankToDelete as any).accountNumberMasked || '****'}</span>)?
            </p>
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setBankToDelete(null)}
                className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const bname = bankToDelete.bankName;
                  await deleteBankAccount(bankToDelete.id);
                  setBankToDelete(null);
                  showVendorToast(`Removed bank account "${bname}"`);
                }}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs shadow-xs cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {bankAdjustState && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-sm w-full p-4 shadow-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <h3 className="font-bold text-slate-900 text-sm">
                {bankAdjustState.mode === 'deposit' ? 'Deposit Funds to Bank Account' : 'Withdraw Funds from Bank Account'}
              </h3>
              <button
                type="button"
                onClick={() => setBankAdjustState(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Account: <strong className="text-slate-900">{bankAdjustState.account.bankName}</strong> ({bankAdjustState.account.accountNumber || (bankAdjustState.account as any).accountNumberMasked || '****'})
            </p>
            {bankAdjustError && (
              <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {bankAdjustError}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const amt = parseFloat(bankAdjustAmount);
                if (!Number.isFinite(amt) || amt <= 0) {
                  setBankAdjustError('Please enter a valid positive amount.');
                  return;
                }
                const delta = bankAdjustState.mode === 'deposit' ? amt : -amt;
                updateBankAccountBalance(bankAdjustState.account.id, delta);
                showVendorToast(
                  `${bankAdjustState.mode === 'deposit' ? 'Deposited' : 'Withdrew'} ${currency}${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${bankAdjustState.mode === 'deposit' ? 'to' : 'from'} ${bankAdjustState.account.bankName}`
                );
                setBankAdjustState(null);
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Amount ({currency}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={bankAdjustAmount}
                  onChange={(e) => {
                    setBankAdjustAmount(e.target.value);
                    setBankAdjustError(null);
                  }}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setBankAdjustState(null)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-4 py-1.5 text-white font-bold rounded text-xs shadow-xs cursor-pointer ${
                    bankAdjustState.mode === 'deposit'
                      ? 'bg-indigo-600 hover:bg-indigo-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {bankAdjustState.mode === 'deposit' ? 'Confirm Deposit' : 'Confirm Withdrawal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {collectCustomerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Collect Customer Payment
                </h3>
                <p className="text-[11px] text-slate-500">
                  {collectCustomerModal.customerName} ({collectCustomerModal.customerPhone || 'No phone'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectCustomerModal(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-rose-800">Current Receivable Due:</span>
              <span className="font-mono font-black text-rose-700 text-sm">
                {currency} {Number(collectCustomerModal.outstandingBalance || 0).toFixed(2)}
              </span>
            </div>

            {collectError && (
              <div className="p-2 rounded bg-rose-100 border border-rose-300 text-rose-800 text-xs font-semibold">
                {collectError}
              </div>
            )}

            <form onSubmit={handleExecuteCollectCustomerPayment} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Amount Received ({currency}) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={collectAmount}
                  onChange={(e) => setCollectAmount(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={collectMode}
                    onChange={(e) => setCollectMode(e.target.value as any)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-semibold text-slate-800 bg-white"
                  >
                    <option value="cash">Cash Drawer</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="upi">UPI / Online</option>
                    <option value="card">Card</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Receipt Ref #</label>
                  <input
                    type="text"
                    value={collectRef}
                    onChange={(e) => setCollectRef(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-mono text-slate-900"
                  />
                </div>
              </div>

              {collectMode !== 'cash' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Destination Bank Account</label>
                  <select
                    value={collectBankId}
                    onChange={(e) => setCollectBankId(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg font-semibold text-slate-800 bg-white"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} (...{(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCollectCustomerModal(null)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 font-bold rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCollectingPayment}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded-lg shadow-xs cursor-pointer"
                >
                  {isCollectingPayment ? 'Recording...' : 'Confirm Collection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {vendorToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-2xl border border-slate-700 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{vendorToast}</span>
        </div>
      )}
    </div>
  );
};
