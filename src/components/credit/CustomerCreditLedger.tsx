import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { CustomerCreditAccount, CustomerCreditTransaction, Customer } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { getOrgNameFontInlineCssString } from '../../utils/customFontManager';
import { printHtmlDocument } from '../../utils/printReceipt';
import { buildAdaptiveDocumentCss, resolveDocumentPaperProfile } from '../../utils/documentPaperUtils';
import { computePartyPendingChequeTotals } from '../../utils/chequeAccountingUtils';
import { resolveSaleLineItems, resolveReturnLineItems } from '../../utils/vendorLedgerUtils';
import {
  ChevronDown,
  ChevronRight,
  CreditCard,
  Search,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Phone,
  FileText,
  User,
  DollarSign,
  Send,
  Calendar,
  X,
  History,
  ShieldAlert,
  ShieldCheck,
  Building2,
  Printer,
  Edit3,
  Sliders,
  ExternalLink,
  MessageSquare,
  TrendingUp,
} from 'lucide-react';

export const CustomerCreditLedger: React.FC = () => {
  const {
    customerCreditAccounts,
    customerCreditTxs,
    customers,
    bankAccounts,
    cheques = [],
    sales = [],
    returns = [],
    currentLocation,
    recordCustomerCreditPayment,
    addCheque,
    updateCustomerCreditLimit,
    addCustomer,
    sendWhatsAppNotification,
    storeSettings,
    currentUser,
    navigationTarget,
    clearNavigationTarget,
    checkModuleFeature,
  } = useApp();

  const canCollectRepayment = checkModuleFeature('credit_ledger', 'collect_repayment');
  const canSendReminders = checkModuleFeature('credit_ledger', 'send_reminders');

  const currency = getCurrencySymbol(storeSettings);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'outstanding' | 'settled' | 'overdue' | 'loyalty'>('all');

  useEffect(() => {
    if (navigationTarget?.tab === 'credit_ledger') {
      if (navigationTarget.subTab === 'overdue') {
        setFilterType('overdue');
      } else if (navigationTarget.subTab === 'outstanding' || navigationTarget.subTab === 'accounts') {
        setFilterType('outstanding');
      } else if (navigationTarget.subTab === 'settled') {
        setFilterType('settled');
      } else {
        setFilterType('all');
      }
      if (navigationTarget.filter) {
        setSearchQuery(navigationTarget.filter);
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, clearNavigationTarget]);
  const [selectedCustomerForHistory, setSelectedCustomerForHistory] = useState<CustomerCreditAccount | null>(null);
  const [expandedCreditTxIds, setExpandedCreditTxIds] = useState<Record<string, boolean>>({});
  const [historyModalView, setHistoryModalView] = useState<'ledger' | 'sales_bills'>('ledger');
  const [paymentModalAccount, setPaymentModalAccount] = useState<CustomerCreditAccount | null>(null);
  const [editTermsAccount, setEditTermsAccount] = useState<CustomerCreditAccount | null>(null);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);

  // Payment Form State with Accounting Destination (From -> To)
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque'>('cash');
  const [destinationType, setDestinationType] = useState<'cash_drawer' | 'bank_account'>('cash_drawer');
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [sendWhatsAppReceipt, setSendWhatsAppReceipt] = useState(true);
  const [payChequeNumber, setPayChequeNumber] = useState('');
  const [payChequeBank, setPayChequeBank] = useState('');
  const [payChequeDueDate, setPayChequeDueDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [payChequeDeductNow, setPayChequeDeductNow] = useState(false);

  const partyChequeTotals = useMemo(
    () => computePartyPendingChequeTotals(cheques || []),
    [cheques]
  );

  // Edit Terms Form State
  const [newCreditLimit, setNewCreditLimit] = useState<number>(
    storeSettings.featureModules?.defaultCustomerCreditLimit || 15000
  );
  const [newCreditPeriodDays, setNewCreditPeriodDays] = useState<number>(
    storeSettings.featureModules?.defaultCreditPeriodDays || 30
  );

  // Add Customer Form State
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustEmail, setNewCustEmail] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustCreditLimit, setNewCustCreditLimit] = useState<number>(
    storeSettings.featureModules?.defaultCustomerCreditLimit || 15000
  );
  const [newCustCreditDays, setNewCustCreditDays] = useState<number>(
    storeSettings.featureModules?.defaultCreditPeriodDays || 30
  );

  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const paymentSubmitLockRef = useRef(false);

  // Build unified account list combining customers with their credit ledger info
  const allAccounts: CustomerCreditAccount[] = useMemo(() => {
    const custIdSet = new Set<string>();
    const list: CustomerCreditAccount[] = customers.map((c) => {
      custIdSet.add(c.id);
      const existing = customerCreditAccounts.find((a) => a.customerId === c.id);
      const outstanding = Number(c.outstandingBalance !== undefined ? c.outstandingBalance : (existing?.outstandingBalance || 0));
      const payments = Number(existing?.totalPaymentsReceived || 0);
      const invoiced = Math.max(Number(existing?.totalCreditSales || 0), outstanding + payments);
      return {
        customerId: c.id,
        customerName: c.name,
        customerPhone: c.phone,
        creditLimit: c.creditLimit || existing?.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
        creditPeriodDays: existing?.creditPeriodDays || storeSettings.featureModules?.defaultCreditPeriodDays || 30,
        totalCreditSales: invoiced,
        totalPaymentsReceived: payments,
        outstandingBalance: outstanding,
        isBlocked: existing?.isBlocked || false,
        lastPaymentDate: existing?.lastPaymentDate,
        lastPaymentAmount: existing?.lastPaymentAmount,
      };
    });

    customerCreditAccounts.forEach((cca) => {
      if (!custIdSet.has(cca.customerId)) {
        const outstanding = Number(cca.outstandingBalance || 0);
        const payments = Number(cca.totalPaymentsReceived || 0);
        const invoiced = Math.max(Number(cca.totalCreditSales || 0), outstanding + payments);
        list.push({
          customerId: cca.customerId,
          customerName: cca.customerName,
          customerPhone: cca.customerPhone,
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

    return list;
  }, [customers, customerCreditAccounts, storeSettings.featureModules]);

  // Determine aging / overdue status and join Loyalty profile for each customer
  const accountsWithAging = useMemo(() => {
    const today = new Date().getTime();
    return allAccounts.map((acc) => {
      const custTxs = customerCreditTxs.filter(
        (t) => t.customerId === acc.customerId && t.type === 'sale_credit'
      );
      const customerRecord = customers.find((c) => c.id === acc.customerId);

      let isOverdue = false;
      let oldestSaleDays = 0;
      if (acc.outstandingBalance > 0 && custTxs.length > 0) {
        const oldestTxDate = new Date(custTxs[custTxs.length - 1].date).getTime();
        oldestSaleDays = Math.floor((today - oldestTxDate) / (1000 * 60 * 60 * 24));
        const period = acc.creditPeriodDays || storeSettings.featureModules?.defaultCreditPeriodDays || 30;
        if (oldestSaleDays > period) {
          isOverdue = true;
        }
      }

      return {
        ...acc,
        isOverdue,
        oldestSaleDays,
        loyaltyPoints: customerRecord?.loyaltyPoints ?? 0,
        loyaltyTier: customerRecord?.loyaltyTier || 'Silver',
        isLoyaltyMember: Boolean(customerRecord),
      };
    });
  }, [allAccounts, customerCreditTxs, customers, storeSettings.featureModules]);

  const filteredAccounts = accountsWithAging.filter((acc) => {
    const sQuery = searchQuery.toLowerCase();
    const matchesQuery =
      (acc.customerName && acc.customerName.toLowerCase().includes(sQuery)) ||
      (acc.customerPhone && acc.customerPhone.includes(searchQuery));

    if (filterType === 'outstanding') return matchesQuery && acc.outstandingBalance > 0;
    if (filterType === 'settled') return matchesQuery && acc.outstandingBalance === 0;
    if (filterType === 'overdue') return matchesQuery && acc.isOverdue && acc.outstandingBalance > 0;
    if (filterType === 'loyalty') return matchesQuery && acc.isLoyaltyMember;
    return matchesQuery;
  });

  const totalOutstanding = useMemo(
    () => allAccounts.reduce((sum, a) => sum + Number(a.outstandingBalance || 0), 0),
    [allAccounts]
  );
  const totalCreditInvoiced = useMemo(
    () => allAccounts.reduce((sum, a) => sum + Number(a.totalCreditSales || 0), 0),
    [allAccounts]
  );
  const totalCollections = useMemo(
    () => allAccounts.reduce((sum, a) => sum + Number(a.totalPaymentsReceived || 0), 0),
    [allAccounts]
  );
  const customersWithDues = useMemo(
    () => allAccounts.filter((a) => Number(a.outstandingBalance || 0) > 0).length,
    [allAccounts]
  );
  const overdueCount = useMemo(
    () => accountsWithAging.filter((a) => a.isOverdue && Number(a.outstandingBalance || 0) > 0).length,
    [accountsWithAging]
  );

  // Open Payment Collection Modal
  const handleOpenPayment = (acc: CustomerCreditAccount) => {
    setPaymentModalAccount(acc);
    setPaymentAmount(acc.outstandingBalance);
    setPaymentMode('cash');
    setDestinationType('cash_drawer');
    setSelectedBankId(bankAccounts[0]?.id || '');
    setReceiptNumber(`REC-${Date.now().toString().slice(-5)}`);
    setPaymentNotes('Balance settlement');
    setPayChequeNumber(`CHQ-${Math.floor(100000 + Math.random() * 900000)}`);
    setPayChequeBank('');
    setPayChequeDueDate(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    setPayChequeDeductNow(false);
    setActionError(null);
  };

  // Submit Payment
  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalAccount || paymentAmount <= 0 || paymentSubmitLockRef.current) return;
    setActionError(null);
    paymentSubmitLockRef.current = true;
    setIsSubmittingPayment(true);
    try {
      const selectedBank = bankAccounts.find((b) => b.id === selectedBankId);
      const fromDetails = `${paymentModalAccount.customerName} (${paymentModalAccount.customerPhone || 'Credit Account'})`;
      const toDetails =
        destinationType === 'bank_account' && selectedBank
          ? `${selectedBank.bankName} - A/C ...${(selectedBank.accountNumber || (selectedBank as any).accountNumberMasked || '****').slice(-4)}`
          : `POS Cash Drawer (${currentLocation?.name || 'Primary Store'})`;

    if (paymentMode === 'cheque') {
      if (!payChequeNumber.trim()) {
        setActionError('Please enter the Cheque Number.');
        return;
      }
      addCheque(
        {
          chequeNumber: payChequeNumber.trim(),
          type: 'received',
          partyType: 'customer',
          partyId: paymentModalAccount.customerId,
          partyName: paymentModalAccount.customerName,
          bankName: payChequeBank.trim() || selectedBank?.bankName || 'Customer Bank',
          bankAccountId: destinationType === 'bank_account' ? selectedBankId : undefined,
          amount: paymentAmount,
          issueDate: new Date().toISOString().slice(0, 10),
          dueDate: payChequeDueDate || new Date().toISOString().slice(0, 10),
          status: 'pending',
          relatedInvoiceOrPo: receiptNumber,
          notes: paymentNotes || 'Customer credit settlement cheque',
          reminderEnabled: true,
          reminderDaysBefore: 2,
          locationId: currentLocation?.id || 'loc-main',
        },
        { deductImmediately: payChequeDeductNow }
      );

      if (sendWhatsAppReceipt && paymentModalAccount.customerPhone) {
        const projectedRemaining = payChequeDeductNow
          ? Math.max(0, paymentModalAccount.outstandingBalance - paymentAmount)
          : paymentModalAccount.outstandingBalance;
        const msg = `*CHEQUE RECEIVED*\nDear ${paymentModalAccount.customerName},\nWe have received Cheque #${payChequeNumber.trim()} (${payChequeBank.trim() || 'Customer Bank'}) for ${currency}${paymentAmount.toFixed(2)} (Due: ${payChequeDueDate}) towards your account at ${(storeSettings.businessName || 'Store')}.\n${payChequeDeductNow ? `*Provisional Balance:* ${currency}${projectedRemaining.toFixed(2)} (subject to clearance)` : `*Current Balance:* ${currency}${projectedRemaining.toFixed(2)} (deducts upon clearance)`}\nThank you for your business!`;
        sendWhatsAppNotification(
          paymentModalAccount.customerName,
          paymentModalAccount.customerPhone,
          'receipt',
          msg,
          payChequeNumber.trim(),
          false
        );
      }

      setActionSuccess(
        payChequeDeductNow
          ? `Registered Cheque #${payChequeNumber.trim()} (${currency}${paymentAmount.toFixed(2)}) from ${paymentModalAccount.customerName} — provisionally deducted (auto-recalculates if bounced).`
          : `Registered Cheque #${payChequeNumber.trim()} (${currency}${paymentAmount.toFixed(2)}) from ${paymentModalAccount.customerName} — added to account, deducts when Passed/Cleared.`
      );
      setTimeout(() => setActionSuccess(null), 5000);
      setPaymentModalAccount(null);
      return;
    }

    const payRes = await recordCustomerCreditPayment(
      paymentModalAccount.customerId,
      paymentAmount,
      paymentMode,
      receiptNumber,
      paymentNotes,
      destinationType,
      destinationType === 'bank_account' ? selectedBankId : undefined,
      fromDetails,
      toDetails
    );

    if (!payRes.success) {
      setActionError(payRes.error || 'Unable to record customer credit payment.');
      return;
    }

    if (sendWhatsAppReceipt && paymentModalAccount.customerPhone) {
      const remaining = Math.max(0, paymentModalAccount.outstandingBalance - paymentAmount);
      const destLabel =
        destinationType === 'bank_account' && selectedBank
          ? `${selectedBank.bankName}`
          : 'Store Cash Register';
      const msg = `*PAYMENT RECEIPT*\nDear ${paymentModalAccount.customerName},\nWe gratefully acknowledge settlement of ${currency}${paymentAmount.toFixed(2)} via ${paymentMode.toUpperCase()} (${destLabel}, Ref: ${receiptNumber}) for your account at ${(storeSettings.businessName || 'Store')}.\n*Remaining Balance:* ${currency}${remaining.toFixed(2)}\nThank you for your business!`;
      sendWhatsAppNotification(
        paymentModalAccount.customerName,
        paymentModalAccount.customerPhone,
        'receipt',
        msg,
        receiptNumber,
        false
      );
    }

      setActionSuccess(
        `Recorded ${currency}${Number(paymentAmount || 0).toFixed(2)} payment from ${paymentModalAccount.customerName} (From: ${paymentModalAccount.customerName} ➔ To: ${destinationType === 'bank_account' ? selectedBank?.bankName || 'Bank' : 'Cash Drawer'})!`
      );
      setTimeout(() => setActionSuccess(null), 4000);
      setPaymentModalAccount(null);
    } finally {
      paymentSubmitLockRef.current = false;
      setIsSubmittingPayment(false);
    }
  };

  // Open Edit Terms Modal
  const handleOpenEditTerms = (acc: CustomerCreditAccount) => {
    setEditTermsAccount(acc);
    setNewCreditLimit(acc.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000);
    setNewCreditPeriodDays(acc.creditPeriodDays || storeSettings.featureModules?.defaultCreditPeriodDays || 30);
  };

  // Submit Edit Terms
  const handleSaveTerms = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTermsAccount) return;
    updateCustomerCreditLimit(editTermsAccount.customerId, newCreditLimit, newCreditPeriodDays);
    setActionSuccess(`Credit limit for ${editTermsAccount.customerName} updated to ${currency}${newCreditLimit} (${newCreditPeriodDays} days)!`);
    setTimeout(() => setActionSuccess(null), 4000);
    setEditTermsAccount(null);
  };

  // Submit Register New Customer
  const handleRegisterCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!newCustPhone.trim()) {
      setActionError('Phone number is required to register a credit customer.');
      return;
    }

    const createdCust = addCustomer({
      name: newCustName.trim() || 'Credit Client',
      phone: newCustPhone.trim(),
      email: newCustEmail.trim() || undefined,
      address: newCustAddress.trim() || undefined,
      creditLimit: newCustCreditLimit,
    });

    updateCustomerCreditLimit(createdCust.id, newCustCreditLimit, newCustCreditDays);

    setActionSuccess(`Registered credit customer "${createdCust.name}" with ${currency}${newCustCreditLimit} limit!`);
    setTimeout(() => setActionSuccess(null), 4000);
    setShowAddCustomerModal(false);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustEmail('');
    setNewCustAddress('');
  };

  // 1-Click WhatsApp Balance Reminder
  const handleSendReminder = (acc: CustomerCreditAccount) => {
    setActionError(null);
    if (!acc.customerPhone) {
      setActionError(`Customer "${acc.customerName}" does not have a phone number on file.`);
      return;
    }
    const daysTerm = acc.creditPeriodDays || 30;
    const msg = `*PAYMENT REMINDER*\nDear ${acc.customerName},\nThis is a friendly reminder regarding your outstanding balance of *${currency}${acc.outstandingBalance.toFixed(2)}* with ${(storeSettings.businessName || 'our store')}.\nCredit Term: ${daysTerm} Days.\nPlease arrange settlement at your earliest convenience. Thank you!`;
    sendWhatsAppNotification(
      acc.customerName,
      acc.customerPhone,
      'reminder',
      msg,
      `REM-${acc.customerId}`,
      true
    );
    setActionSuccess(`WhatsApp balance reminder prepared for ${acc.customerName}!`);
    setTimeout(() => setActionSuccess(null), 3000);
  };

  // Transactions with running balance for the history ledger
  const customerTxsWithRunningBalance = useMemo(() => {
    if (!selectedCustomerForHistory) return [];
    const txs = customerCreditTxs
      .filter((t) => t.customerId === selectedCustomerForHistory.customerId)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    let running = 0;
    return txs.map((t) => {
      const isBounceIncrease =
        t.type === 'adjustment' &&
        (Boolean(t.fromDetails?.includes('Dishonored Cheque')) ||
          Boolean(t.notes?.includes('Recalculated & added')));
      if (t.type === 'sale_credit' || isBounceIncrease) {
        running += t.amount;
      } else if (
        t.type === 'payment_received' ||
        t.type === 'credit_note_return' ||
        t.type === 'adjustment'
      ) {
        running = Math.max(0, running - t.amount);
      }
      return {
        ...t,
        isBounceIncrease,
        computedRunningBalance: running,
      };
    }).reverse(); // Display newest first
  }, [selectedCustomerForHistory, customerCreditTxs]);

  // Print Statement of Account
  const handlePrintStatement = () => {
    if (!selectedCustomerForHistory) return;
    setActionError(null);

    const rows = customerTxsWithRunningBalance.map((t) => {
      const isDebit = t.type === 'sale_credit' || Boolean(t.isBounceIncrease);
      const isCreditReduction =
        !isDebit && (t.type === 'payment_received' || t.type === 'credit_note_return' || (t.type === 'adjustment' && t.amount > 0));
      const typeLabel =
        t.type === 'payment_received'
          ? 'Payment Received'
          : t.type === 'credit_note_return'
          ? 'Credit Note (Return)'
          : t.isBounceIncrease
          ? 'Cheque Bounced (+Due)'
          : t.type === 'adjustment'
          ? t.amount === 0
            ? 'Cheque Pending Notice'
            : 'Balance Adjustment'
          : 'Credit Sale';
      const fromStr =
        t.fromDetails ||
        (isCreditReduction ? selectedCustomerForHistory.customerName : 'Store Sales');
      const toStr =
        t.toDetails ||
        (t.type === 'payment_received'
          ? t.paymentMode === 'cash'
            ? 'Cash Drawer'
            : 'Bank Account'
          : t.type === 'credit_note_return'
          ? 'Credit Ledger Adjustment'
          : selectedCustomerForHistory.customerName);
      const routingStr = `${fromStr} ➔ ${toStr}`;

      return `
      <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px;">
        <td style="padding: 6px 8px;">${t.date.slice(0, 10)}</td>
        <td style="padding: 6px 8px;">${t.receiptNumber || t.returnNumber || t.invoiceNumber || '-'}</td>
        <td style="padding: 6px 8px;">${typeLabel}</td>
        <td style="padding: 6px 8px; color: #334155; font-weight: 600;">${routingStr}</td>
        <td style="padding: 6px 8px; color: #555;">${t.notes || ''}</td>
        <td style="padding: 6px 8px; text-align: right; color: ${isDebit ? '#b91c1c' : '#555'}; font-weight: ${isDebit ? 'bold' : 'normal'};">
          ${isDebit ? `${currency}${t.amount.toFixed(2)}` : '-'}
        </td>
        <td style="padding: 6px 8px; text-align: right; color: ${isCreditReduction ? '#047857' : '#555'}; font-weight: ${isCreditReduction ? 'bold' : 'normal'};">
          ${isCreditReduction ? `${currency}${t.amount.toFixed(2)}` : '-'}
        </td>
        <td style="padding: 6px 8px; text-align: right; font-weight: bold;">${currency}${t.computedRunningBalance.toFixed(2)}</td>
      </tr>
      `;
    }).join('');

    const ledgerPaper = resolveDocumentPaperProfile(storeSettings, 'ledgers', currentLocation);
    const statementHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Statement of Account - ${selectedCustomerForHistory.customerName}</title>
          <style>
            @page { size: ${ledgerPaper.pageCssSize}; margin: ${ledgerPaper.pageMarginCss}; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 25px; color: #1e293b; }
            table { width: 100%; border-collapse: collapse; margin-top: 15px; }
            th { background: #f8fafc; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase; border-bottom: 2px solid #cbd5e1; }
            .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; }
            .totals { margin-top: 20px; display: flex; justify-content: flex-end; }
            .totals-box { width: 280px; background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0; font-size: 13px; }
            .totals-row { display: flex; justify-content: space-between; margin-bottom: 6px; }
            .signatures { margin-top: 50px; display: flex; justify-content: space-between; font-size: 12px; }
            ${buildAdaptiveDocumentCss(ledgerPaper)}
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1 style="margin: 0; font-size: 20px; ${getOrgNameFontInlineCssString(storeSettings)}">${storeSettings.businessName || 'TAKKUFY TEXTILES'}</h1>
              <div style="font-size: 12px; color: #64748b; margin-top: 3px;">${storeSettings.address || ''} | Ph: ${storeSettings.phone || ''}</div>
              <div style="font-size: 12px; color: #64748b;">STATEMENT OF CUSTOMER CREDIT ACCOUNT & AUDIT TRAIL</div>
            </div>
            <div style="text-align: right;">
              <div style="font-size: 11px; color: #64748b;">DATE: ${new Date().toLocaleDateString()}</div>
              <h3 style="margin: 5px 0 0 0; font-size: 15px;">${selectedCustomerForHistory.customerName}</h3>
              <div style="font-size: 12px; color: #64748b;">Phone: ${selectedCustomerForHistory.customerPhone}</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Ref #</th>
                <th>Type</th>
                <th>Routing (From ➔ To)</th>
                <th>Description</th>
                <th style="text-align: right;">Debit (+)</th>
                <th style="text-align: right;">Credit (-)</th>
                <th style="text-align: right;">Balance</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>

          <div class="totals">
            <div class="totals-box">
              <div class="totals-row">
                <span>Credit Limit:</span>
                <strong>${currency}${(selectedCustomerForHistory.creditLimit || 0).toLocaleString()}</strong>
              </div>
              <div class="totals-row">
                <span>Total Invoiced:</span>
                <span>${currency}${(selectedCustomerForHistory.totalCreditSales || 0).toFixed(2)}</span>
              </div>
              <div class="totals-row">
                <span>Total Received:</span>
                <span style="color: #047857;">${currency}${(selectedCustomerForHistory.totalPaymentsReceived || 0).toFixed(2)}</span>
              </div>
              <div class="totals-row" style="border-top: 1px solid #cbd5e1; padding-top: 6px; font-size: 14px; color: #b91c1c;">
                <strong>Balance Due:</strong>
                <strong>${currency}${selectedCustomerForHistory.outstandingBalance.toFixed(2)}</strong>
              </div>
            </div>
          </div>

          <div class="signatures">
            <div>
              <div style="width: 180px; border-bottom: 1px solid #94a3b8; height: 40px;"></div>
              <div style="margin-top: 4px;">Prepared by (Accountant)</div>
            </div>
            <div>
              <div style="width: 180px; border-bottom: 1px solid #94a3b8; height: 40px;"></div>
              <div style="margin-top: 4px;">Customer Acknowledgment</div>
            </div>
          </div>
        </body>
      </html>
    `;
    const printed = printHtmlDocument(
      statementHtml,
      `Statement_${selectedCustomerForHistory.customerName.replace(/[^a-zA-Z0-9_-]/g, '_')}`
    );
    if (!printed) {
      setActionError('Unable to initiate print dialog. Please check your browser print settings.');
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-semibold text-xs tracking-wider uppercase">
            <CreditCard className="w-4 h-4" />
            <span>Retail & Wholesale Credit System</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            Customer Credit Accounts & Aging Ledger
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Monitor customer credit limits, outstanding receivables, installment collections, and send automated balance reminders.
          </p>
        </div>

        <button
          onClick={() => setShowAddCustomerModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold shadow-xs cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Register Credit Customer</span>
        </button>
      </div>

      {actionSuccess && (
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-3 text-emerald-800 dark:text-emerald-300 text-sm animate-fade-in shadow-xs">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center justify-between gap-3 text-rose-800 dark:text-rose-300 text-sm animate-fade-in shadow-xs">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-700 hover:text-rose-900 font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Total Receivables</div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1.5 font-mono">
            {currency}{(totalOutstanding ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
            {currency}{(totalCreditInvoiced ?? 0).toFixed(2)} invoiced - {currency}{(totalCollections ?? 0).toFixed(2)} repaid
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-slate-400" />
            <span>{customersWithDues} accounts with active dues</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Total Collections Received</div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1.5 font-mono">
            {currency}{(totalCollections ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            <span>Recorded settlements & payments</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Overdue Accounts</div>
          <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1.5 font-mono">
            {overdueCount}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            <span>Exceeded credit period terms</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Standard Credit Policy</div>
          <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1.5 font-mono">
            {storeSettings.featureModules?.defaultCreditPeriodDays || 30} Days
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-indigo-500" />
            <span>Default Limit: {currency}{storeSettings.featureModules?.defaultCustomerCreditLimit || 15000}</span>
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row gap-4 justify-between items-center">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search client by name or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <span className="text-xs font-medium text-slate-500">Filter:</span>
          {(['all', 'outstanding', 'overdue', 'settled', 'loyalty'] as const).map((flt) => (
            <button
              key={flt}
              onClick={() => setFilterType(flt)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize transition-all cursor-pointer ${
                filterType === flt
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {flt === 'outstanding'
                ? 'Has Dues'
                : flt === 'overdue'
                ? `Overdue (${overdueCount})`
                : flt === 'loyalty'
                ? `Loyalty (${customers.length})`
                : flt}
            </button>
          ))}
        </div>
      </div>

      {/* Accounts Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600 dark:text-slate-300">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 text-xs font-semibold uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="px-5 py-3.5">Customer & Contact</th>
                <th className="px-5 py-3.5 text-center">Terms & Limit</th>
                <th className="px-5 py-3.5 text-right">Total Invoiced</th>
                <th className="px-5 py-3.5 text-right">Total Paid</th>
                <th className="px-5 py-3.5 text-right">Outstanding Due</th>
                <th className="px-5 py-3.5 text-center">Aging Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <User className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                    <p className="font-medium text-slate-600 dark:text-slate-300">No customer credit records matching criteria</p>
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => (
                  <tr key={acc.customerId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{acc.customerName}</span>
                        {acc.isLoyaltyMember && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                            {acc.loyaltyTier} • {acc.loyaltyPoints} pts
                          </span>
                        )}
                        {partyChequeTotals.customerPendingById[acc.customerId]?.count > 0 && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold font-mono"
                            title="Pending cheques in hand / clearing"
                          >
                            {partyChequeTotals.customerPendingById[acc.customerId].count} Chq ({currency}
                            {partyChequeTotals.customerPendingById[acc.customerId].total.toFixed(0)})
                          </span>
                        )}
                        {partyChequeTotals.customerPendingById[acc.customerId]?.bouncedCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                            {partyChequeTotals.customerPendingById[acc.customerId].bouncedCount} Bounced
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 flex items-center gap-1 font-mono mt-0.5">
                        <Phone className="w-3 h-3" />
                        <span>{acc.customerPhone}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      <div className="inline-flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg">
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-300 text-xs">
                          {currency}{(acc.creditLimit ?? 0).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-slate-400">({acc.creditPeriodDays || 30}d)</span>
                        <button
                          onClick={() => handleOpenEditTerms(acc)}
                          className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                          title="Edit credit limit & period"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-500 font-mono">
                      {currency}{(acc.totalCreditSales ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-3.5 text-right text-emerald-600 dark:text-emerald-400 font-mono font-medium">
                      {currency}{(acc.totalPaymentsReceived ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold font-mono">
                      <span className={(acc.outstandingBalance ?? 0) > 0 ? 'text-rose-600 dark:text-rose-400 text-base' : 'text-slate-400'}>
                        {currency}{(acc.outstandingBalance ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      {acc.outstandingBalance === 0 ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Settled</span>
                        </span>
                      ) : acc.isOverdue ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800" title={`Oldest dues approx ${acc.oldestSaleDays} days`}>
                          <AlertTriangle className="w-3 h-3" />
                          <span>Overdue ({acc.oldestSaleDays}d)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          <Clock className="w-3 h-3" />
                          <span>Current Due</span>
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {acc.outstandingBalance > 0 && (
                          <>
                            {canCollectRepayment && (
                              <button
                                onClick={() => handleOpenPayment(acc)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all cursor-pointer"
                                title="Collect cash, UPI, card, or cheque installment"
                              >
                                <DollarSign className="w-3 h-3" />
                                <span>Collect</span>
                              </button>
                            )}

                            {canSendReminders && (
                              <button
                                onClick={() => handleSendReminder(acc)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-medium cursor-pointer"
                                title="Send WhatsApp payment reminder"
                              >
                                <MessageSquare className="w-3 h-3" />
                              </button>
                            )}
                          </>
                        )}

                        <button
                          onClick={() => setSelectedCustomerForHistory(acc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium cursor-pointer"
                          title="View statement & transaction ledger"
                        >
                          <History className="w-3 h-3 text-slate-400" />
                          <span>Ledger</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Collect Payment Modal with FROM -> TO Destination Routing */}
      {paymentModalAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 animate-scale-in my-8">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-base">
                <DollarSign className="w-5 h-5 text-emerald-600" />
                <span>Customer Credit Settlement (From ➔ To Routing)</span>
              </div>
              <button
                onClick={() => setPaymentModalAccount(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="space-y-4">
              {/* FROM / SOURCE PARTY (Customer Debt Account) */}
              <div className="p-3.5 bg-rose-50/70 dark:bg-rose-950/30 rounded-xl border border-rose-200 dark:border-rose-900/60 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider flex items-center gap-1">
                    <User className="w-3.5 h-3.5" />
                    FROM (Payer / Customer Account):
                  </span>
                  <span className="text-[10px] font-bold text-rose-600 bg-rose-100 dark:bg-rose-900/60 px-2 py-0.5 rounded-full font-mono">
                    Receivable Asset
                  </span>
                </div>
                <div className="font-bold text-slate-900 dark:text-slate-100 text-base">
                  {paymentModalAccount.customerName}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center gap-2">
                  <span>{paymentModalAccount.customerPhone}</span>
                  <span>•</span>
                  <span>Credit Limit: {currency}{(paymentModalAccount.creditLimit || 0).toLocaleString()}</span>
                </div>
                <div className="pt-1.5 border-t border-rose-200/60 dark:border-rose-900/40 flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-600 dark:text-slate-400">Current Outstanding Due:</span>
                  <span className="font-bold text-rose-600 dark:text-rose-400 text-sm">
                    {currency}{Number(paymentModalAccount.outstandingBalance || 0).toFixed(2)}
                  </span>
                </div>
                {paymentAmount > 0 && (
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 pt-0.5">
                    <span>Balance After This Settlement:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {currency}{Math.max(0, Number(paymentModalAccount.outstandingBalance || 0) - Number(paymentAmount || 0)).toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              {/* SETTLEMENT AMOUNT */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Settlement Amount Received ({currency}) *
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={paymentModalAccount.outstandingBalance}
                    value={paymentAmount ?? ''}
                    onChange={(e) => setPaymentAmount(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-lg font-black text-emerald-600 dark:text-emerald-400 focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setPaymentAmount(paymentModalAccount.outstandingBalance)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 text-[10px] font-bold bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer transition-colors"
                  >
                    Clear Full Dues
                  </button>
                </div>
              </div>

              {/* PAYMENT MODE */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Payment Collection Mode *
                </label>
                <select
                  value={paymentMode || 'cash'}
                  onChange={(e) => {
                    const newMode = e.target.value as any;
                    setPaymentMode(newMode);
                    if (newMode === 'cash') {
                      setDestinationType('cash_drawer');
                    } else {
                      setDestinationType('bank_account');
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 text-slate-800 dark:text-slate-100 font-medium"
                >
                  <option value="cash">Cash in Register (Auto Cash Drawer Float)</option>
                  <option value="upi">Instant UPI / QR / Digital Wallet</option>
                  <option value="card">Debit / Credit Card POS Terminal</option>
                  <option value="bank_transfer">Direct Bank Transfer / NEFT / RTGS</option>
                  <option value="cheque">Bank Cheque (Register & Track Clearance)</option>
                </select>
              </div>

              {paymentMode === 'cheque' && (
                <div className="p-3.5 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-900/60 space-y-2.5 text-xs">
                  <div className="font-bold text-amber-900 dark:text-amber-300 uppercase tracking-wider text-[10px]">
                    Cheque Details & Clearance Policy
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">
                        Cheque # *
                      </label>
                      <input
                        type="text"
                        required
                        value={payChequeNumber}
                        onChange={(e) => setPayChequeNumber(e.target.value)}
                        placeholder="CHQ-123456"
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-lg font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">
                        Customer Issuing Bank
                      </label>
                      <input
                        type="text"
                        value={payChequeBank}
                        onChange={(e) => setPayChequeBank(e.target.value)}
                        placeholder="e.g. Commercial Bank"
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-lg text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">
                        Maturity / Due Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={payChequeDueDate}
                        onChange={(e) => setPayChequeDueDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-lg font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={payChequeDeductNow}
                      onChange={(e) => setPayChequeDeductNow(e.target.checked)}
                      className="mt-0.5 rounded border-amber-400 text-amber-600"
                    />
                    <span>
                      Deduct customer receivable immediately (provisional — auto-recalculates if bounced; leave unchecked to deduct only when Passed/Cleared)
                    </span>
                  </label>
                </div>
              )}

              {/* TO / DESTINATION ROUTING (Cash Drawer vs Bank Account) */}
              <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200 dark:border-emerald-900/60 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider flex items-center gap-1">
                    <ArrowRight className="w-3.5 h-3.5 text-emerald-600" />
                    TO (Settlement Destination Asset Account):
                  </span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 dark:bg-emerald-900/60 px-2 py-0.5 rounded-full font-mono">
                    Asset Debit Inflow
                  </span>
                </div>

                {/* Destination Toggle */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setDestinationType('cash_drawer')}
                    className={`p-2.5 rounded-xl border font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      destinationType === 'cash_drawer'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <DollarSign className="w-4 h-4" />
                    <span>Store Cash Drawer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDestinationType('bank_account');
                      if (!selectedBankId && bankAccounts.length > 0) {
                        setSelectedBankId(bankAccounts[0].id);
                      }
                    }}
                    className={`p-2.5 rounded-xl border font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      destinationType === 'bank_account'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                    <span>Bank Account ({bankAccounts.length})</span>
                  </button>
                </div>

                {/* Bank Account Selector when destination is bank */}
                {destinationType === 'bank_account' && (
                  <div className="pt-1 space-y-1">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Select Destination Bank Account:
                    </label>
                    {bankAccounts.length === 0 ? (
                      <div className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 p-2 rounded-lg border border-amber-200">
                        No bank accounts configured. Funds will route to primary cash register.
                      </div>
                    ) : (
                      <select
                        value={selectedBankId || ''}
                        onChange={(e) => setSelectedBankId(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 rounded-lg text-xs font-semibold text-slate-900 dark:text-slate-100"
                      >
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} - A/C ...{(b.accountNumber || (b as any).accountNumberMasked || '****').slice(-4)} (Bal: {currency}{Number(b.currentBalance ?? (b as any).balance ?? 0).toFixed(2)})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>

              {/* DOUBLE-ENTRY ACCOUNTING IMPACT PREVIEW CARD */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                    Double-Entry Ledger Impact (Preview)
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Balanced Entry
                  </span>
                </div>

                <div className="space-y-1.5 font-mono text-[11px]">
                  <div className="flex items-center justify-between p-1.5 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800">
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                      <Plus className="w-3 h-3" />
                      DEBIT (+Asset):
                    </span>
                    <span className="text-slate-700 dark:text-slate-300 text-right">
                      {destinationType === 'bank_account'
                        ? `Bank Asset (${bankAccounts.find((b) => b.id === selectedBankId)?.bankName || 'Bank'})`
                        : `Cash Float (${currentLocation?.name || 'Cash Drawer'})`}{' '}
                      <strong className="text-emerald-600">+{currency}{paymentAmount.toFixed(2)}</strong>
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-1.5 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800">
                    <span className="text-rose-700 dark:text-rose-400 font-bold flex items-center gap-1">
                      <X className="w-3 h-3" />
                      CREDIT (-Asset):
                    </span>
                    <span className="text-slate-700 dark:text-slate-300 text-right">
                      Accounts Receivable ({paymentModalAccount.customerName}){' '}
                      <strong className="text-rose-600">-{currency}{paymentAmount.toFixed(2)}</strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* RECEIPT NUMBER & NOTES */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Receipt / Voucher #
                  </label>
                  <input
                    type="text"
                    value={receiptNumber || ''}
                    onChange={(e) => setReceiptNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm font-mono focus:ring-2 focus:ring-emerald-500 text-slate-800 dark:text-slate-100"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Settlement Notes
                  </label>
                  <input
                    type="text"
                    value={paymentNotes || ''}
                    onChange={(e) => setPaymentNotes(e.target.value)}
                    placeholder="e.g. Account settlement"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="waReceipt"
                  checked={sendWhatsAppReceipt}
                  onChange={(e) => setSendWhatsAppReceipt(e.target.checked)}
                  className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                />
                <label htmlFor="waReceipt" className="text-xs text-slate-700 dark:text-slate-300 font-medium cursor-pointer">
                  Send Instant Payment Receipt to WhatsApp ({paymentModalAccount.customerPhone})
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSubmittingPayment}
                  onClick={() => setPaymentModalAccount(null)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-xs cursor-pointer flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSubmittingPayment ? 'Processing...' : 'Confirm Settlement & Route Funds'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Terms & Limit Modal */}
      {editTermsAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-5 animate-scale-in">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-400 font-bold text-base">
                <Sliders className="w-5 h-5 text-indigo-600" />
                <span>Edit Credit Terms & Limit</span>
              </div>
              <button
                onClick={() => setEditTermsAccount(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTerms} className="space-y-4">
              <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl">
                <div className="text-xs text-slate-500">Customer:</div>
                <div className="font-bold text-slate-900 dark:text-slate-100">{editTermsAccount.customerName}</div>
                <div className="text-xs text-slate-400">{editTermsAccount.customerPhone}</div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Credit Limit ({currency}) *
                </label>
                <input
                  type="number"
                  step="1000"
                  min="0"
                  value={newCreditLimit ?? 15000}
                  onChange={(e) => setNewCreditLimit(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-base font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500"
                  required
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Maximum allowable unpaid goods on account at POS checkout.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Credit Period (Days) *
                </label>
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={newCreditPeriodDays ?? 30}
                  onChange={(e) => setNewCreditPeriodDays(parseInt(e.target.value, 10) || 30)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-base font-bold text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500"
                  required
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Payment grace days before invoices trigger overdue alerts.
                </span>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditTermsAccount(null)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold shadow-xs cursor-pointer"
                >
                  Save Credit Terms
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Register New Credit Customer Modal */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-5 animate-scale-in">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-400 font-bold text-base">
                <User className="w-5 h-5 text-indigo-600" />
                <span>Register Credit Customer</span>
              </div>
              <button
                onClick={() => setShowAddCustomerModal(false)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleRegisterCustomer} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Full Customer / Business Name *
                </label>
                <input
                  type="text"
                  value={newCustName || ''}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="e.g. Ramesh Kumar Textiles"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Mobile / WhatsApp Number *
                </label>
                <input
                  type="text"
                  value={newCustPhone || ''}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm font-mono text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Credit Limit ({currency})
                  </label>
                  <input
                    type="number"
                    step="1000"
                    min="0"
                    value={newCustCreditLimit ?? 15000}
                    onChange={(e) => setNewCustCreditLimit(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                    Credit Period (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    value={newCustCreditDays ?? 30}
                    onChange={(e) => setNewCustCreditDays(parseInt(e.target.value, 10) || 30)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Billing Address (Optional)
                </label>
                <input
                  type="text"
                  value={newCustAddress || ''}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  placeholder="Street / City / Market location"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold shadow-xs cursor-pointer"
                >
                  Create Credit Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Ledger History & Statement Modal */}
      {selectedCustomerForHistory && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 max-h-[90vh] flex flex-col animate-scale-in">
            <div className="flex items-center justify-between border-b dark:border-slate-800 pb-3 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg">
                    Statement of Account: {selectedCustomerForHistory.customerName}
                  </h3>
                  {selectedCustomerForHistory.outstandingBalance > 0 && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                      Balance Due
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 font-mono mt-0.5">
                  Phone: {selectedCustomerForHistory.customerPhone} | Credit Limit: {currency}{(selectedCustomerForHistory.creditLimit || 0).toLocaleString()} ({selectedCustomerForHistory.creditPeriodDays || 30} Days)
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrintStatement}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold cursor-pointer"
                  title="Print formal statement of account"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Statement</span>
                </button>
                <button
                  onClick={() => setSelectedCustomerForHistory(null)}
                  className="text-slate-400 hover:text-slate-600 text-lg font-bold cursor-pointer ml-1"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Account Summary Strip */}
            <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0 text-xs">
              <div>
                <span className="text-slate-500 block">Total Credit Invoiced:</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200 text-sm">
                  {currency}{(selectedCustomerForHistory.totalCreditSales || 0).toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Total Payments Received:</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                  {currency}{(selectedCustomerForHistory.totalPaymentsReceived || 0).toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Current Balance Outstanding:</span>
                <span className="font-mono font-black text-rose-600 dark:text-rose-400 text-sm">
                  {currency}{selectedCustomerForHistory.outstandingBalance.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setHistoryModalView('ledger')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  historyModalView === 'ledger'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                Credit Ledger ({customerTxsWithRunningBalance.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryModalView('sales_bills')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  historyModalView === 'sales_bills'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                All Sales Bills (
                {sales.filter((s) => {
                  const custId = selectedCustomerForHistory.customerId;
                  const custPhone = String(selectedCustomerForHistory.customerPhone || '').replace(/\D/g, '').replace(/^0+/, '');
                  const salePhone = String(s.customerPhone || '').replace(/\D/g, '').replace(/^0+/, '');
                  if (custId && s.customerId === custId) return true;
                  if (custPhone.length >= 7 && salePhone.length >= 7 && (salePhone === custPhone || salePhone.endsWith(custPhone) || custPhone.endsWith(salePhone))) return true;
                  return false;
                }).length}
                )
              </button>
              <span className="text-[10px] text-slate-400 ml-auto hidden sm:inline">
                Click any bill row to view products
              </span>
            </div>

            <div className="overflow-y-auto flex-1 divide-y divide-slate-100 dark:divide-slate-800 pr-1">
              {historyModalView === 'sales_bills' ? (() => {
                const custId = selectedCustomerForHistory.customerId;
                const custPhone = String(selectedCustomerForHistory.customerPhone || '').replace(/\D/g, '').replace(/^0+/, '');
                const custSales = sales
                  .filter((s) => {
                    const salePhone = String(s.customerPhone || '').replace(/\D/g, '').replace(/^0+/, '');
                    if (custId && s.customerId === custId) return true;
                    if (custPhone.length >= 7 && salePhone.length >= 7 && (salePhone === custPhone || salePhone.endsWith(custPhone) || custPhone.endsWith(salePhone))) return true;
                    return false;
                  })
                  .slice()
                  .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

                if (custSales.length === 0) {
                  return (
                    <div className="text-center py-12 text-slate-400 text-xs">
                      <FileText className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                      No POS sales bills found for this customer yet.
                    </div>
                  );
                }
                return custSales.map((sale) => {
                  const key = `sb_${sale.id}`;
                  const isExpanded = !!expandedCreditTxIds[key];
                  const items = resolveSaleLineItems(sale);
                  const isVoided = sale.status === 'VOIDED' || sale.paymentStatus === 'VOIDED';
                  return (
                    <div key={sale.id} className={`py-2.5 px-2 rounded-lg transition-colors ${isVoided ? 'opacity-60' : ''}`}>
                      <div
                        onClick={() => setExpandedCreditTxIds((prev) => ({ ...prev, [key]: !prev[key] }))}
                        className="flex items-center justify-between text-xs cursor-pointer hover:bg-indigo-50/40 dark:hover:bg-slate-800/40 p-1 rounded"
                      >
                        <div className="flex items-center gap-2">
                          {isExpanded ? <ChevronDown className="w-3.5 h-3.5 text-indigo-600 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          <div>
                            <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono">#{sale.invoiceNumber}</span>
                              <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                {isVoided ? 'VOIDED' : sale.paymentStatus || 'PAID'}
                              </span>
                              <span className="text-[9px] font-sans font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {items.length} product{items.length === 1 ? '' : 's'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">{sale.date}</div>
                          </div>
                        </div>
                        <div className="font-black font-mono text-sm text-slate-900 dark:text-slate-100">
                          {currency}{Number(sale.grandTotal || 0).toFixed(2)}
                        </div>
                      </div>
                      {isExpanded && (
                        <div className="mt-2 ml-5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                          {items.length > 0 ? (
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase text-[9px]">
                                <tr>
                                  <th className="py-1.5 px-2">#</th>
                                  <th className="py-1.5 px-2">Product</th>
                                  <th className="py-1.5 px-2">Code</th>
                                  <th className="py-1.5 px-2 text-right">Qty</th>
                                  <th className="py-1.5 px-2 text-right">Price</th>
                                  <th className="py-1.5 px-2 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-700">
                                {items.map((li, idx) => (
                                  <tr key={`${sale.id}-it-${idx}`}>
                                    <td className="py-1 px-2 font-mono text-slate-400">{idx + 1}</td>
                                    <td className="py-1 px-2 font-semibold text-slate-900 dark:text-slate-100">{li.fabricName}</td>
                                    <td className="py-1 px-2 font-mono text-slate-500">{li.fabricCode || '-'}</td>
                                    <td className="py-1 px-2 text-right font-mono">{li.quantity} {li.unit || ''}</td>
                                    <td className="py-1 px-2 text-right font-mono">{currency}{Number(li.unitCost || 0).toFixed(2)}</td>
                                    <td className="py-1 px-2 text-right font-mono font-bold">{currency}{Number(li.totalCost || 0).toFixed(2)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <div className="p-2 text-[11px] text-slate-500 italic">No line items recorded on this bill.</div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                });
              })() : customerTxsWithRunningBalance.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  <History className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                  No recorded ledger transactions for this account yet.
                </div>
              ) : (
                customerTxsWithRunningBalance.map((tx) => {
                  const isCreditNote = tx.type === 'credit_note_return';
                  const isPayment = tx.type === 'payment_received';
                  const isBounceIncrease = Boolean(tx.isBounceIncrease);
                  const isPendingZeroNotice = tx.type === 'adjustment' && !isBounceIncrease && Number(tx.amount || 0) === 0;
                  const isAdjustmentReduction = tx.type === 'adjustment' && !isBounceIncrease && Number(tx.amount || 0) > 0;
                  const isCreditReduction = isCreditNote || isPayment || isAdjustmentReduction;
                  const matchedSale = sales.find(
                    (s) => (tx.saleId && s.id === tx.saleId) || (tx.invoiceNumber && s.invoiceNumber === tx.invoiceNumber)
                  );
                  const matchedReturn = returns.find(
                    (r) =>
                      (tx.returnNumber && r.returnNumber === tx.returnNumber) ||
                      (isCreditNote && tx.invoiceNumber && r.originalInvoiceNumber === tx.invoiceNumber)
                  );
                  const expandedItems = isCreditNote
                    ? resolveReturnLineItems(matchedReturn)
                    : resolveSaleLineItems(matchedSale);
                  const canExpand = !isPayment && (expandedItems.length > 0 || tx.type === 'sale_credit' || isCreditNote);
                  const isExpanded = !!expandedCreditTxIds[tx.id];

                  return (
                    <div key={tx.id} className="py-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 px-2 rounded-lg transition-colors">
                      <div
                        onClick={() => canExpand && setExpandedCreditTxIds((prev) => ({ ...prev, [tx.id]: !prev[tx.id] }))}
                        className={`flex items-center justify-between text-xs ${canExpand ? 'cursor-pointer' : ''}`}
                      >
                      <div className="flex items-start gap-3">
                        <div
                          className={`p-2 rounded-xl shrink-0 ${
                            isCreditNote
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : isPendingZeroNotice
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              : isPayment || isAdjustmentReduction
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {isCreditReduction ? (
                            <ArrowDownLeft className="w-4 h-4" />
                          ) : isPendingZeroNotice ? (
                            <Clock className="w-4 h-4" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4" />
                          )}
                        </div>
                        <div>
                          <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                            <span>
                              {isCreditNote
                                ? 'Credit Note Return (Goods Returned)'
                                : isPayment
                                ? 'Payment Received / Settlement'
                                : isBounceIncrease
                                ? 'Cheque Bounced (+Receivable Restored)'
                                : isPendingZeroNotice
                                ? 'Cheque Registered (Pending Clearing)'
                                : tx.type === 'adjustment'
                                ? 'Manual Balance Adjustment'
                                : 'POS Credit Sale Bill'}
                            </span>
                            {isCreditNote && (
                              <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300">
                                Credit Adjusted
                              </span>
                            )}
                            {isBounceIncrease && (
                              <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300">
                                Bounced Recalculation
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {tx.date} | Ref: {tx.receiptNumber || tx.returnNumber || tx.invoiceNumber || 'N/A'} {tx.paymentMode ? `(${tx.paymentMode.toUpperCase()})` : ''}
                            {isCreditNote && tx.invoiceNumber ? ` • Orig Bill: #${tx.invoiceNumber}` : ''}
                          </div>
                          {/* Routing (From ➔ To) Badges */}
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Route:</span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              <span className="text-slate-400 text-[9px]">FROM:</span>
                              <span>{tx.fromDetails || (isCreditReduction ? selectedCustomerForHistory.customerName : 'Store Goods')}</span>
                            </span>
                            <ArrowRight className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              isCreditNote
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                : isPendingZeroNotice
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                : isCreditReduction
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            }`}>
                              <span className="text-[9px] opacity-75">TO:</span>
                              <span>
                                {tx.toDetails ||
                                  (isPayment
                                    ? tx.paymentMode === 'cash'
                                      ? 'Cash Drawer'
                                      : 'Bank Account'
                                    : isCreditNote
                                    ? 'Credit Balance Adjustment'
                                    : selectedCustomerForHistory.customerName)}
                              </span>
                            </span>
                          </div>
                          {tx.notes && <div className="text-[11px] text-slate-500 italic mt-1">{tx.notes}</div>}
                        </div>
                      </div>

                      <div className="text-right">
                        <div
                          className={`font-black font-mono text-sm ${
                            isPendingZeroNotice
                              ? 'text-amber-600 dark:text-amber-400'
                              : isCreditReduction
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isPendingZeroNotice
                            ? `${currency}0.00`
                            : `${isCreditReduction ? '-' : '+'}${currency}${Number(tx.amount || 0).toFixed(2)}`}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          Bal: {currency}{Number(tx.computedRunningBalance || 0).toFixed(2)}
                        </div>
                        <div className="text-[10px] text-slate-400">By: {tx.handledBy}</div>
                        {canExpand && (
                          <div className="text-[9.5px] font-bold text-indigo-600 mt-0.5 flex items-center justify-end gap-0.5">
                            {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                            <span>{expandedItems.length > 0 ? `${expandedItems.length} item${expandedItems.length === 1 ? '' : 's'}` : 'Details'}</span>
                          </div>
                        )}
                      </div>
                      </div>
                      {isExpanded && canExpand && (
                        <div className="mt-2 ml-9 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                          {expandedItems.length > 0 ? (
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase text-[9px]">
                                <tr>
                                  <th className="py-1.5 px-2">#</th>
                                  <th className="py-1.5 px-2">Product</th>
                                  <th className="py-1.5 px-2">Code</th>
                                  <th className="py-1.5 px-2 text-right">Qty</th>
                                  <th className="py-1.5 px-2 text-right">Unit Price</th>
                                  <th className="py-1.5 px-2 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-700">
                                {expandedItems.map((li, idx) => (
                                  <tr key={`${tx.id}-eli-${idx}`}>
                                    <td className="py-1 px-2 font-mono text-slate-400">{idx + 1}</td>
                                    <td className="py-1 px-2 font-semibold text-slate-900 dark:text-slate-100">{li.fabricName}</td>
                                    <td className="py-1 px-2 font-mono text-slate-500">{li.fabricCode || '-'}</td>
                                    <td className="py-1 px-2 text-right font-mono">{li.quantity} {li.unit || ''}</td>
                                    <td className="py-1 px-2 text-right font-mono">{currency}{Number(li.unitCost || 0).toFixed(2)}</td>
                                    <td className="py-1 px-2 text-right font-mono font-bold">{currency}{Number(li.totalCost || 0).toFixed(2)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <div className="p-2 text-[11px] text-slate-500 italic">
                              {tx.notes || 'No individual product line items found for this bill.'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center shrink-0">
              {selectedCustomerForHistory.outstandingBalance > 0 ? (
                <button
                  onClick={() => {
                    handleOpenPayment(selectedCustomerForHistory);
                    setSelectedCustomerForHistory(null);
                  }}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  <DollarSign className="w-3.5 h-3.5" />
                  <span>Collect Payment Now</span>
                </button>
              ) : <div />}

              <button
                onClick={() => setSelectedCustomerForHistory(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Close Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
