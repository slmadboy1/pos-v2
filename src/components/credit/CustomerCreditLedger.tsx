import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { CustomerCreditAccount, CustomerCreditTransaction, Customer } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  CreditCard,
  Search,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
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
    recordCustomerCreditPayment,
    updateCustomerCreditLimit,
    addCustomer,
    sendWhatsAppNotification,
    storeSettings,
    currentUser,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'outstanding' | 'settled' | 'overdue'>('all');
  const [selectedCustomerForHistory, setSelectedCustomerForHistory] = useState<CustomerCreditAccount | null>(null);
  const [paymentModalAccount, setPaymentModalAccount] = useState<CustomerCreditAccount | null>(null);
  const [editTermsAccount, setEditTermsAccount] = useState<CustomerCreditAccount | null>(null);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);

  // Payment Form State
  const [paymentAmount, setPaymentAmount] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque'>('cash');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [sendWhatsAppReceipt, setSendWhatsAppReceipt] = useState(true);

  // Edit Terms Form State
  const [newCreditLimit, setNewCreditLimit] = useState<number>(15000);
  const [newCreditPeriodDays, setNewCreditPeriodDays] = useState<number>(30);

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

  // Build unified account list combining customers with their credit ledger info
  const allAccounts: CustomerCreditAccount[] = useMemo(() => {
    return customers.map((c) => {
      const existing = customerCreditAccounts.find((a) => a.customerId === c.id);
      if (existing) return existing;
      return {
        customerId: c.id,
        customerName: c.name,
        customerPhone: c.phone,
        creditLimit: storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
        creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
        totalCreditSales: 0,
        totalPaymentsReceived: 0,
        outstandingBalance: 0,
        isBlocked: false,
      };
    });
  }, [customers, customerCreditAccounts, storeSettings.featureModules]);

  // Determine aging / overdue status for accounts
  const accountsWithAging = useMemo(() => {
    const today = new Date().getTime();
    return allAccounts.map((acc) => {
      // Find oldest unsettled credit sale for this customer
      const custTxs = customerCreditTxs.filter(
        (t) => t.customerId === acc.customerId && t.type === 'sale_credit'
      );
      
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
      };
    });
  }, [allAccounts, customerCreditTxs, storeSettings.featureModules]);

  const filteredAccounts = accountsWithAging.filter((acc) => {
    const sQuery = searchQuery.toLowerCase();
    const matchesQuery =
      (acc.customerName && acc.customerName.toLowerCase().includes(sQuery)) ||
      (acc.customerPhone && acc.customerPhone.includes(searchQuery));
    
    if (filterType === 'outstanding') return matchesQuery && acc.outstandingBalance > 0;
    if (filterType === 'settled') return matchesQuery && acc.outstandingBalance === 0;
    if (filterType === 'overdue') return matchesQuery && acc.isOverdue && acc.outstandingBalance > 0;
    return matchesQuery;
  });

  const totalOutstanding = allAccounts.reduce((sum, a) => sum + a.outstandingBalance, 0);
  const customersWithDues = allAccounts.filter((a) => a.outstandingBalance > 0).length;
  const overdueCount = accountsWithAging.filter((a) => a.isOverdue && a.outstandingBalance > 0).length;
  const totalCollections = allAccounts.reduce((sum, a) => sum + a.totalPaymentsReceived, 0);

  // Open Payment Collection Modal
  const handleOpenPayment = (acc: CustomerCreditAccount) => {
    setPaymentModalAccount(acc);
    setPaymentAmount(acc.outstandingBalance);
    setPaymentMode('cash');
    setReceiptNumber(`REC-${Date.now().toString().slice(-5)}`);
    setPaymentNotes('Balance settlement');
  };

  // Submit Payment
  const handlePaymentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalAccount || paymentAmount <= 0) return;

    recordCustomerCreditPayment(
      paymentModalAccount.customerId,
      paymentAmount,
      paymentMode,
      receiptNumber,
      paymentNotes
    );

    if (sendWhatsAppReceipt && paymentModalAccount.customerPhone) {
      const remaining = Math.max(0, paymentModalAccount.outstandingBalance - paymentAmount);
      const msg = `*PAYMENT RECEIPT*\nDear ${paymentModalAccount.customerName},\nWe gratefully acknowledge payment of ${currency}${paymentAmount.toFixed(2)} via ${paymentMode.toUpperCase()} (Ref: ${receiptNumber}) for your account at ${(storeSettings.businessName || 'Store')}.\n*Remaining Balance:* ${currency}${remaining.toFixed(2)}\nThank you for your business!`;
      sendWhatsAppNotification(
        paymentModalAccount.customerName,
        paymentModalAccount.customerPhone,
        'receipt',
        msg,
        receiptNumber,
        false
      );
    }

    setActionSuccess(`Recorded ${currency}${paymentAmount.toFixed(2)} payment from ${paymentModalAccount.customerName}!`);
    setTimeout(() => setActionSuccess(null), 4000);
    setPaymentModalAccount(null);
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
    if (!newCustPhone.trim()) {
      alert('Phone number is required.');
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
    if (!acc.customerPhone) {
      alert('Customer does not have a phone number on file.');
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
      if (t.type === 'sale_credit') {
        running += t.amount;
      } else if (t.type === 'payment_received' || t.type === 'credit_note_return') {
        running = Math.max(0, running - t.amount);
      }
      return {
        ...t,
        computedRunningBalance: running,
      };
    }).reverse(); // Display newest first
  }, [selectedCustomerForHistory, customerCreditTxs]);

  // Print Statement of Account
  const handlePrintStatement = () => {
    if (!selectedCustomerForHistory) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Please allow popups to print statement of account.');
      return;
    }

    const rows = customerTxsWithRunningBalance.map((t) => `
      <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px;">
        <td style="padding: 6px 8px;">${t.date.slice(0, 10)}</td>
        <td style="padding: 6px 8px;">${t.receiptNumber || t.invoiceNumber || '-'}</td>
        <td style="padding: 6px 8px;">${t.type === 'payment_received' ? 'Payment Received' : 'Credit Sale'}</td>
        <td style="padding: 6px 8px; color: #555;">${t.notes || ''}</td>
        <td style="padding: 6px 8px; text-align: right; color: ${t.type === 'sale_credit' ? '#b91c1c' : '#555'}; font-weight: ${t.type === 'sale_credit' ? 'bold' : 'normal'};">
          ${t.type === 'sale_credit' ? `${currency}${t.amount.toFixed(2)}` : '-'}
        </td>
        <td style="padding: 6px 8px; text-align: right; color: ${t.type === 'payment_received' ? '#047857' : '#555'}; font-weight: ${t.type === 'payment_received' ? 'bold' : 'normal'};">
          ${t.type === 'payment_received' ? `${currency}${t.amount.toFixed(2)}` : '-'}
        </td>
        <td style="padding: 6px 8px; text-align: right; font-weight: bold;">${currency}${t.computedRunningBalance.toFixed(2)}</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Statement of Account - ${selectedCustomerForHistory.customerName}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 25px; color: #1e293b; }
            table { width: 100%; border-collapse: collapse; margin-top: 15px; }
            th { background: #f8fafc; text-align: left; padding: 8px; font-size: 11px; text-transform: uppercase; border-bottom: 2px solid #cbd5e1; }
            .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; }
            .totals { margin-top: 20px; display: flex; justify-content: flex-end; }
            .totals-box { width: 280px; background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0; font-size: 13px; }
            .totals-row { display: flex; justify-content: space-between; margin-bottom: 6px; }
            .signatures { margin-top: 50px; display: flex; justify-content: space-between; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1 style="margin: 0; font-size: 20px; font-weight: 800;">${storeSettings.businessName || 'TAKKUFY TEXTILES'}</h1>
              <div style="font-size: 12px; color: #64748b; margin-top: 3px;">${storeSettings.address || ''} | Ph: ${storeSettings.phone || ''}</div>
              <div style="font-size: 12px; color: #64748b;">STATEMENT OF CUSTOMER CREDIT ACCOUNT</div>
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
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 400);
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

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Total Receivables</div>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1.5 font-mono">
            {currency}{(totalOutstanding ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 flex items-center gap-1.5">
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
          {(['all', 'outstanding', 'overdue', 'settled'] as const).map((flt) => (
            <button
              key={flt}
              onClick={() => setFilterType(flt)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium capitalize transition-all cursor-pointer ${
                filterType === flt
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {flt === 'outstanding' ? 'Has Dues' : flt === 'overdue' ? `Overdue (${overdueCount})` : flt}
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
                      <div className="font-bold text-slate-900 dark:text-slate-100">{acc.customerName}</div>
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
                            <button
                              onClick={() => handleOpenPayment(acc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all cursor-pointer"
                              title="Collect cash, UPI, card, or cheque installment"
                            >
                              <DollarSign className="w-3 h-3" />
                              <span>Collect</span>
                            </button>

                            <button
                              onClick={() => handleSendReminder(acc)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-medium cursor-pointer"
                              title="Send WhatsApp payment reminder"
                            >
                              <MessageSquare className="w-3 h-3" />
                            </button>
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

      {/* Collect Payment Modal */}
      {paymentModalAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-5 animate-scale-in">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-base">
                <DollarSign className="w-5 h-5 text-emerald-600" />
                <span>Collect Customer Payment</span>
              </div>
              <button
                onClick={() => setPaymentModalAccount(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-lg font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="space-y-4">
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                <div className="text-xs text-slate-500 font-medium">Customer:</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 text-base">{paymentModalAccount.customerName}</div>
                <div className="text-xs text-slate-500 font-mono">{paymentModalAccount.customerPhone}</div>
                <div className="text-xs text-rose-600 dark:text-rose-400 font-bold mt-1.5 flex items-center justify-between">
                  <span>Current Outstanding Due:</span>
                  <span className="font-mono text-sm">{currency}{paymentModalAccount.outstandingBalance.toFixed(2)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Amount Received ({currency}) *
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={paymentModalAccount.outstandingBalance}
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-lg font-black text-emerald-600 dark:text-emerald-400 focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setPaymentAmount(paymentModalAccount.outstandingBalance)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-0.5 text-[10px] font-bold bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-600 dark:text-slate-300 rounded cursor-pointer"
                  >
                    Full Balance
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Payment Mode *
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 text-slate-800 dark:text-slate-100"
                >
                  <option value="cash">Cash in Register (Auto Drawer Inflow)</option>
                  <option value="upi">Instant UPI / QR / Digital Wallet</option>
                  <option value="card">Debit / Credit Card</option>
                  <option value="bank_transfer">Direct Bank Transfer / Wire</option>
                  <option value="cheque">Bank Cheque</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Receipt / Reference #
                </label>
                <input
                  type="text"
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm font-mono focus:ring-2 focus:ring-emerald-500 text-slate-800 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-1">
                  Payment Notes / Memo
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Optional settlement notes"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl text-sm text-slate-800 dark:text-slate-100"
                />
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
                  onClick={() => setPaymentModalAccount(null)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-xs cursor-pointer"
                >
                  Confirm & Update Ledger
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
                  value={newCreditLimit}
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
                  value={newCreditPeriodDays}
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
                  value={newCustName}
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
                  value={newCustPhone}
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
                    value={newCustCreditLimit}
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
                    value={newCustCreditDays}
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
                  value={newCustAddress}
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

            <div className="overflow-y-auto flex-1 divide-y divide-slate-100 dark:divide-slate-800 pr-1">
              {customerTxsWithRunningBalance.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  <History className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                  No recorded ledger transactions for this account yet.
                </div>
              ) : (
                customerTxsWithRunningBalance.map((tx) => (
                  <div key={tx.id} className="py-3 flex items-center justify-between text-xs hover:bg-slate-50/50 dark:hover:bg-slate-800/30 px-2 rounded-lg transition-colors">
                    <div className="flex items-start gap-3">
                      <div
                        className={`p-2 rounded-xl shrink-0 ${
                          tx.type === 'payment_received'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {tx.type === 'payment_received' ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div>
                        <div className="font-bold text-slate-800 dark:text-slate-200">
                          {tx.type === 'payment_received' ? 'Payment Received / Settlement' : 'POS Credit Sale Bill'}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {tx.date} | Ref: {tx.receiptNumber || tx.invoiceNumber || 'N/A'} {tx.paymentMode ? `(${tx.paymentMode.toUpperCase()})` : ''}
                        </div>
                        {tx.notes && <div className="text-[11px] text-slate-500 italic mt-0.5">{tx.notes}</div>}
                      </div>
                    </div>

                    <div className="text-right">
                      <div
                        className={`font-black font-mono text-sm ${
                          tx.type === 'payment_received' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {tx.type === 'payment_received' ? '-' : '+'}
                        {currency}{tx.amount.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        Bal: {currency}{tx.computedRunningBalance.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-400">By: {tx.handledBy}</div>
                    </div>
                  </div>
                ))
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
