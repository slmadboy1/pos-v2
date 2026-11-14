import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { SaleTransaction, FabricItem, CartItem, ReturnExchangeRecord } from '../../types';
import {
  RotateCcw,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertCircle,
  X,
  DollarSign,
  ArrowRightLeft,
  Package,
  Layers,
  Plus,
  Minus,
  Trash2,
  Printer,
  Wallet,
} from 'lucide-react';
import { executePrintReceipt } from '../../utils/printReceipt';

interface ReturnExchangeModalProps {
  isOpen: boolean;
  onClose: () => void;
  preselectedInvoiceNumber?: string;
}

export const ReturnExchangeModal: React.FC<ReturnExchangeModalProps> = ({
  isOpen,
  onClose,
  preselectedInvoiceNumber,
}) => {
  const {
    sales,
    fabrics,
    locations,
    customers,
    customerCreditAccounts,
    currentLocation,
    currentUser,
    processReturnOrExchange,
    storeSettings,
  } = useApp();

  const currency = storeSettings.currencySymbol || 'Rs';

  // Step: 'search' | 'configure' | 'success'
  const [step, setStep] = useState<'search' | 'configure' | 'success'>('search');

  // Search state
  const [invoiceQuery, setInvoiceQuery] = useState(preselectedInvoiceNumber || '');
  const [selectedSale, setSelectedSale] = useState<SaleTransaction | null>(null);

  // Return Configuration
  const [mode, setMode] = useState<'cash_refund' | 'exchange' | 'credit_adjustment'>('cash_refund');
  // Map of itemIndex -> returned quantity
  const [returnQtys, setReturnQtys] = useState<Record<number, number>>({});

  // Exchange items (chosen replacement items)
  const [exchangeCart, setExchangeCart] = useState<CartItem[]>([]);
  const [exchangeSearch, setExchangeSearch] = useState('');

  // Settlement method when customer owes or store owes
  const [settlementMethod, setSettlementMethod] = useState<'cash' | 'card' | 'store_credit' | 'upi'>('cash');
  const [returnNotes, setReturnNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Success summary
  const [completedRecord, setCompletedRecord] = useState<ReturnExchangeRecord | null>(null);

  // Filter sales for search
  const filteredSales = useMemo(() => {
    if (!invoiceQuery.trim()) return sales.slice(0, 10);
    const q = invoiceQuery.toLowerCase().trim();
    return sales.filter(
      (s) =>
        (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(q)) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.customerPhone && s.customerPhone.includes(q))
    );
  }, [sales, invoiceQuery]);

  // Match customer & credit balance for selected sale
  const isCreditSale = useMemo(() => {
    if (!selectedSale) return false;
    return (
      selectedSale.paymentStatus === 'credit' ||
      (selectedSale.payments?.creditHandExchange || 0) > 0
    );
  }, [selectedSale]);

  const matchedCustomer = useMemo(() => {
    if (!selectedSale) return null;
    return (
      customers.find((c) => selectedSale.customerId && c.id === selectedSale.customerId) ||
      customers.find(
        (c) =>
          (selectedSale.customerPhone && c.phone === selectedSale.customerPhone) ||
          (selectedSale.customerName && c.name.toLowerCase() === selectedSale.customerName.toLowerCase())
      ) ||
      null
    );
  }, [selectedSale, customers]);

  const matchedCreditBalance = useMemo(() => {
    if (!matchedCustomer) return 0;
    const acc = customerCreditAccounts.find((a) => a.customerId === matchedCustomer.id);
    return Number(
      acc?.outstandingBalance !== undefined
        ? acc.outstandingBalance
        : matchedCustomer.outstandingBalance || 0
    );
  }, [matchedCustomer, customerCreditAccounts]);

  // Handle select sale
  const handleSelectSale = (sale: SaleTransaction) => {
    setSelectedSale(sale);
    // Initialize return quantities
    const initQtys: Record<number, number> = {};
    sale.items.forEach((_, idx) => {
      initQtys[idx] = 0;
    });
    setReturnQtys(initQtys);
    setExchangeCart([]);
    setFormError(null);

    const saleIsCredit =
      sale.paymentStatus === 'credit' ||
      (sale.payments?.creditHandExchange || 0) > 0;
    const cust =
      customers.find((c) => sale.customerId && c.id === sale.customerId) ||
      customers.find(
        (c) =>
          (sale.customerPhone && c.phone === sale.customerPhone) ||
          (sale.customerName && c.name.toLowerCase() === sale.customerName.toLowerCase())
      );
    const custAcc = cust ? customerCreditAccounts.find((a) => a.customerId === cust.id) : null;
    const custBal = Number(
      custAcc?.outstandingBalance !== undefined
        ? custAcc.outstandingBalance
        : cust?.outstandingBalance || 0
    );

    if (saleIsCredit || (cust && custBal > 0)) {
      setMode('credit_adjustment');
      setSettlementMethod('store_credit');
    } else {
      setMode('cash_refund');
      setSettlementMethod('cash');
    }
    setStep('configure');
  };

  // Calculate return value
  const returnedItems = useMemo(() => {
    if (!selectedSale || !Array.isArray(selectedSale.items)) return [];
    return selectedSale.items
      .map((item, idx) => {
        const qty = returnQtys[idx] || 0;
        if (qty <= 0) return null;
        const unitPrice = Number(item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0);
        const refundAmount = parseFloat((qty * unitPrice).toFixed(2));
        return {
          fabricId: item.fabric?.id || '',
          fabricName: item.fabric?.name || 'Fabric',
          fabricCode: item.fabric?.code || '',
          quantity: qty,
          unitPrice,
          refundAmount,
        };
      })
      .filter(Boolean) as {
      fabricId: string;
      fabricName: string;
      fabricCode: string;
      quantity: number;
      unitPrice: number;
      refundAmount: number;
    }[];
  }, [selectedSale, returnQtys]);

  const totalRefundValue = useMemo(() => {
    return returnedItems.reduce((sum, item) => sum + item.refundAmount, 0);
  }, [returnedItems]);

  const exchangeItemsTotal = useMemo(() => {
    return exchangeCart.reduce((sum, item) => sum + item.total, 0);
  }, [exchangeCart]);

  // Difference:
  // >0: Replacement costs more -> Customer pays difference
  // <0: Replacement costs less -> Store refunds difference (cash back to customer)
  // =0: Even exchange
  const differenceAmount = useMemo(() => {
    if (mode === 'cash_refund' || mode === 'credit_adjustment') {
      return -totalRefundValue;
    }
    return parseFloat((exchangeItemsTotal - totalRefundValue).toFixed(2));
  }, [mode, exchangeItemsTotal, totalRefundValue]);

  // Add item to exchange cart
  const handleAddExchangeItem = (fabric: FabricItem) => {
    setExchangeCart((prev) => {
      const existing = prev.find((i) => i.fabric.id === fabric.id);
      if (existing) {
        return prev.map((i) =>
          i.fabric.id === fabric.id
            ? {
                ...i,
                quantity: i.quantity + 1,
                subtotal: (i.quantity + 1) * i.price,
                total: (i.quantity + 1) * i.price,
              }
            : i
        );
      }
      return [
        ...prev,
        {
          fabric,
          quantity: 1,
          cutLengthMeters: 1,
          price: fabric.retailPrice,
          unitPrice: fabric.retailPrice,
          subtotal: fabric.retailPrice,
          discountAmount: 0,
          discountPercent: 0,
          taxRatePercent: fabric.taxRatePercent || 0,
          taxAmount: 0,
          total: fabric.retailPrice,
        },
      ];
    });
  };

  const handleUpdateExchangeQty = (fabricId: string, delta: number) => {
    setExchangeCart((prev) =>
      prev
        .map((i) => {
          if (i.fabric.id === fabricId) {
            const newQty = Math.max(0.25, parseFloat((i.quantity + delta).toFixed(2)));
            return {
              ...i,
              quantity: newQty,
              subtotal: parseFloat((newQty * i.price).toFixed(2)),
              total: parseFloat((newQty * i.price).toFixed(2)),
            };
          }
          return i;
        })
        .filter((i) => i.quantity > 0)
    );
  };

  const handleRemoveExchangeItem = (fabricId: string) => {
    setExchangeCart((prev) => prev.filter((i) => i.fabric.id !== fabricId));
  };

  // Submit Process Return or Exchange
  const handleExecuteReturn = () => {
    if (!selectedSale) return;
    if (returnedItems.length === 0) {
      setFormError('Please select at least one item and quantity to return.');
      return;
    }
    if (mode === 'exchange' && exchangeCart.length === 0) {
      setFormError('Please select at least one replacement item for product exchange.');
      return;
    }
    if (mode === 'credit_adjustment' && !matchedCustomer) {
      setFormError('No registered customer account matches this bill. Use Cash Refund or Product Exchange instead.');
      return;
    }
    setFormError(null);

    const record = processReturnOrExchange({
      originalInvoiceNumber: selectedSale.invoiceNumber,
      originalSaleId: selectedSale.id,
      locationId: currentLocation.id,
      customerId: matchedCustomer?.id || selectedSale.customerId,
      customerName: selectedSale.customerName,
      customerPhone: selectedSale.customerPhone,
      type: mode,
      returnedItems,
      totalRefundValue,
      exchangeItems: mode === 'exchange' ? exchangeCart : undefined,
      exchangeItemsTotal: mode === 'exchange' ? exchangeItemsTotal : undefined,
      differenceAmount,
      settlementMethod:
        mode === 'credit_adjustment'
          ? 'store_credit'
          : mode === 'cash_refund'
          ? 'cash'
          : settlementMethod,
      notes: returnNotes,
      processedBy: currentUser?.name || 'Cashier',
    });

    setCompletedRecord(record);
    setStep('success');
  };

  // Print Return / Exchange Voucher
  const [slipPrinted, setSlipPrinted] = useState(false);

  const handlePrintSlip = () => {
    if (!completedRecord || !selectedSale) return;
    const isReturnOnly =
      completedRecord.type === 'cash_refund' || completedRecord.type === 'credit_adjustment';
    const voucherTitle =
      completedRecord.type === 'credit_adjustment'
        ? 'CREDIT NOTE VOUCHER'
        : completedRecord.type === 'cash_refund'
        ? 'RETURN VOUCHER'
        : 'EXCHANGE VOUCHER';

    executePrintReceipt(
      {
        invoiceNumber: completedRecord.returnNumber,
        date: completedRecord.date,
        customerName: `${completedRecord.customerName} (${voucherTitle})`,
        customerPhone: completedRecord.customerPhone,
        items: isReturnOnly
          ? completedRecord.returnedItems.map((ri) => ({
              fabric: {
                id: ri.fabricId,
                code: ri.fabricCode,
                name: `[RETURNED] ${ri.fabricName}`,
                unit: 'meters',
                retailPrice: ri.unitPrice,
                taxRatePercent: 0,
              } as any,
              quantity: ri.quantity,
              price: ri.unitPrice,
              unitPrice: ri.unitPrice,
              subtotal: ri.refundAmount,
              discountAmount: 0,
              discountPercent: 0,
              taxRatePercent: 0,
              taxAmount: 0,
              total: ri.refundAmount,
            }))
          : (completedRecord.exchangeItems || []),
        subtotal: isReturnOnly ? completedRecord.totalRefundValue : (completedRecord.exchangeItemsTotal || 0),
        taxTotal: 0,
        grandTotal: Math.abs(completedRecord.differenceAmount),
        paymentMethod: completedRecord.settlementMethod,
        returnedInvoiceRef: completedRecord.originalInvoiceNumber,
        notes: `Original Invoice: ${completedRecord.originalInvoiceNumber} • ${completedRecord.notes || 'Product Return/Exchange processed'}`,
      },
      storeSettings,
      currentLocation
    );
    setSlipPrinted(true);
    setTimeout(() => setSlipPrinted(false), 2500);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Product Return & Exchange Terminal</h2>
              <p className="text-xs text-slate-400">
                Cash Refund (deducted from daily accounts) or Product Exchange (calculated price difference)
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {step === 'search' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={invoiceQuery || ''}
                    onChange={(e) => setInvoiceQuery(e.target.value)}
                    placeholder="Search by Receipt Number (e.g. 2608001), Customer Name, or Phone..."
                    className="w-full pl-9 pr-4 py-2.5 border-2 border-slate-300 rounded-xl text-sm focus:border-sky-500 focus:outline-none"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Select Original Bill to Return / Exchange ({filteredSales.length} found)
                </h3>

                {filteredSales.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <Package className="w-12 h-12 mx-auto stroke-1 text-slate-300 mb-2" />
                    <p className="text-sm">No sales found matching query "{invoiceQuery}"</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-96 overflow-y-auto">
                    {filteredSales.map((sale) => {
                      const saleLoc = locations.find((l) => l.id === sale.locationId);
                      const isCrossBranch = sale.locationId && sale.locationId !== currentLocation.id;

                      return (
                      <div
                        key={sale.id}
                        onClick={() => handleSelectSale(sale)}
                        className="p-3.5 hover:bg-sky-50/70 cursor-pointer transition-colors flex items-center justify-between group"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-sky-900 bg-sky-100 px-2 py-0.5 rounded">
                              #{sale.invoiceNumber}
                            </span>
                            <span className="text-xs font-semibold text-slate-800">
                              {sale.customerName || 'Walk-in Retail'}
                            </span>
                            {(sale.paymentStatus === 'credit' || (sale.payments?.creditHandExchange || 0) > 0) && (
                              <span className="text-[10px] bg-indigo-100 text-indigo-800 font-bold px-1.5 py-0.5 rounded border border-indigo-300 uppercase">
                                Credit Bill
                              </span>
                            )}
                            {isCrossBranch && (
                              <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.5 rounded border border-amber-300">
                                🔄 From: {saleLoc?.name || 'Other Branch'}
                              </span>
                            )}
                            {sale.customerPhone && (
                              <span className="text-xs text-slate-500">({sale.customerPhone})</span>
                            )}
                            {sale.returnStatus && sale.returnStatus !== 'none' && (
                              <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">
                                {sale.returnStatus}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            {sale.date} • 📍 {saleLoc?.name || 'Branch'} • {sale.items.length} items ({sale.items.map((i) => `${i.quantity}m ${i.fabric.name}`).join(', ')})
                          </p>
                          {sale.customNotes && (
                            <p className="text-[11px] text-amber-700 italic">Note: {sale.customNotes}</p>
                          )}
                        </div>

                        <div className="text-right">
                          <span className="text-sm font-bold text-slate-900 block font-mono">
                            {currency} {(sale.grandTotal ?? 0).toFixed(2)}
                          </span>
                          <span className="text-xs text-sky-600 font-semibold group-hover:underline">
                            Select Bill →
                          </span>
                        </div>
                      </div>
                    );})}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 'configure' && selectedSale && (
            <div className="space-y-6">
              {/* Selected Bill Header Bar */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm bg-sky-100 text-sky-900 px-2 py-0.5 rounded">
                      Bill #{selectedSale.invoiceNumber}
                    </span>
                    <span className="text-sm font-semibold text-slate-800">
                      {selectedSale.customerName || 'Walk-in'}
                    </span>
                    {isCreditSale && (
                      <span className="text-[10px] bg-indigo-100 text-indigo-800 border border-indigo-300 font-bold px-2 py-0.5 rounded uppercase">
                        Credit Bill
                      </span>
                    )}
                    <span className="text-xs text-slate-500">{selectedSale.date}</span>
                    {selectedSale.locationId && selectedSale.locationId !== currentLocation.id && (
                      <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 font-bold px-2 py-0.5 rounded">
                        Sold at: {locations.find((l) => l.id === selectedSale.locationId)?.name || 'Other Branch'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Original Total: <strong className="text-slate-800">{currency} {(selectedSale.grandTotal ?? 0).toFixed(2)}</strong>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setStep('search')}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-900 underline"
                >
                  Change Bill
                </button>
              </div>

              {/* Linked Credit Customer Info Banner */}
              {(isCreditSale || matchedCreditBalance > 0) && matchedCustomer && (
                <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl flex items-start gap-3 text-xs text-indigo-950">
                  <Wallet className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="flex-1 space-y-1">
                    <div className="font-bold text-sm flex items-center justify-between flex-wrap gap-2">
                      <span>Credit Customer Account Linked: {matchedCustomer.name}</span>
                      <span className="font-mono text-xs bg-indigo-100 text-indigo-900 px-2 py-0.5 rounded font-bold border border-indigo-200">
                        Current Credit Due: {currency} {matchedCreditBalance.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-xs text-indigo-800">
                      Since this customer has an active credit ledger account{isCreditSale ? ' (and this bill was on credit)' : ''}, returning goods via <strong>Credit Balance Adjustment</strong> deducts the return value directly from their balance without taking cash from the drawer.
                    </p>
                  </div>
                </div>
              )}

              {/* Cross-Branch Alert Banner */}
              {selectedSale.locationId && selectedSale.locationId !== currentLocation.id && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-3 text-xs text-amber-900">
                  <RotateCcw className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 space-y-1">
                    <div className="font-bold text-sm flex items-center gap-2">
                      <span>Cross-Branch Return / Exchange Active</span>
                      <span className="text-[10px] bg-amber-200 text-amber-900 font-mono px-2 py-0.5 rounded font-bold">
                        Automatic Inter-Branch Clearing
                      </span>
                    </div>
                    <p className="text-xs text-amber-800">
                      Original purchase was made at <strong>{locations.find((l) => l.id === selectedSale.locationId)?.name || selectedSale.locationId}</strong>. Customer is now returning / exchanging at current branch <strong>{currentLocation.name}</strong>.
                    </p>
                    <div className="text-[11px] text-amber-700 bg-amber-100/60 p-2 rounded-lg space-y-0.5">
                      <div>✓ <strong>Inventory Restock:</strong> Returned goods will be physically accepted and restored into <strong>{currentLocation.name}</strong> stock.</div>
                      <div>✓ <strong>Financial Clearing:</strong> An automatic Inter-Branch Settlement Entry will be created to balance accounts between {locations.find((l) => l.id === selectedSale.locationId)?.name || 'Origin Branch'} and {currentLocation.name}.</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Mode Toggle: Cash Refund vs Product Exchange vs Credit Adjustment */}
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                  Choose Customer Preference
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('credit_adjustment');
                      setSettlementMethod('store_credit');
                      setFormError(null);
                    }}
                    disabled={!matchedCustomer}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all relative ${
                      mode === 'credit_adjustment'
                        ? 'border-indigo-500 bg-indigo-50/60 text-indigo-950 shadow-xs'
                        : !matchedCustomer
                        ? 'border-slate-200 bg-slate-50 text-slate-400 opacity-60 cursor-not-allowed'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    {(isCreditSale || matchedCreditBalance > 0) && matchedCustomer && (
                      <span className="absolute top-2 right-2 text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                        Recommended
                      </span>
                    )}
                    <div className="flex items-center gap-2 font-bold text-sm mb-1">
                      <Wallet className="w-4 h-4 text-indigo-600" />
                      <span>Credit Adjustment</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Deduct return value from customer's Credit Balance & issue a Credit Note (Cash drawer untouched).
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMode('cash_refund');
                      setSettlementMethod('cash');
                      setFormError(null);
                    }}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      mode === 'cash_refund'
                        ? 'border-rose-500 bg-rose-50/50 text-rose-950 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-sm mb-1">
                      <DollarSign className="w-4 h-4 text-rose-600" />
                      <span>Cash Refund</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Give customer cash back. Cash is deducted from daily accounts & items returned to inventory.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMode('exchange');
                      setFormError(null);
                    }}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all ${
                      mode === 'exchange'
                        ? 'border-sky-500 bg-sky-50/50 text-sky-950 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-sm mb-1">
                      <ArrowRightLeft className="w-4 h-4 text-sky-600" />
                      <span>Product Exchange</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Customer selects replacement items. System calculates if replacement costs higher or lower.
                    </p>
                  </button>
                </div>
              </div>

              {/* Step 1: Returned Items Selection */}
              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  1. Select Items & Quantities to Return
                </h4>
                <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                  {selectedSale.items.map((item, idx) => {
                    const returnQty = returnQtys[idx] || 0;
                    const isReturned = returnQty > 0;
                    return (
                      <div
                        key={idx}
                        className={`p-3 flex items-center justify-between gap-3 ${
                          isReturned ? 'bg-amber-50/40' : 'bg-white'
                        }`}
                      >
                        <div className="flex-1">
                          <p className="text-sm font-bold text-slate-900">{item.fabric?.name || 'Fabric'}</p>
                          <p className="text-xs text-slate-500">
                            Code: {item.fabric?.code || '-'} • Purchased: {item.quantity}{item.fabric?.unit || 'm'} @ {currency} {(Number(item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0)).toFixed(2)}/{item.fabric?.unit || 'm'}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
                            <button
                              type="button"
                              onClick={() =>
                                setReturnQtys((prev) => ({
                                  ...prev,
                                  [idx]: Math.max(0, parseFloat(((prev[idx] || 0) - 0.5).toFixed(2))),
                                }))
                              }
                              className="px-2.5 py-1 text-slate-600 hover:bg-slate-100 font-bold"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              max={item.quantity}
                              value={returnQty ?? 0}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                setReturnQtys((prev) => ({
                                  ...prev,
                                  [idx]: Math.min(item.quantity, Math.max(0, val)),
                                }));
                              }}
                              className="w-16 text-center font-bold text-sm border-x border-slate-200 py-1 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setReturnQtys((prev) => ({
                                  ...prev,
                                  [idx]: Math.min(
                                    item.quantity,
                                    parseFloat(((prev[idx] || 0) + 0.5).toFixed(2))
                                  ),
                                }))
                              }
                              className="px-2.5 py-1 text-slate-600 hover:bg-slate-100 font-bold"
                            >
                              +
                            </button>
                          </div>

                          <div className="w-24 text-right">
                            <span className="text-xs text-slate-400 block">Refund Val:</span>
                            <span className="text-sm font-bold text-slate-800 font-mono">
                              {currency} {(returnQty * Number(item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0)).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex justify-between text-xs text-slate-600 font-medium px-1">
                  <span>Total Value of Returned Goods:</span>
                  <span className="font-bold text-sm text-slate-900">{currency} {totalRefundValue.toFixed(2)}</span>
                </div>
              </div>

              {/* Step 2: Product Exchange Selection (Only if Exchange chosen) */}
              {mode === 'exchange' && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    2. Select Replacement Items for Exchange
                  </h4>

                  {/* Add replacement fabric search */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={exchangeSearch}
                      onChange={(e) => setExchangeSearch(e.target.value)}
                      placeholder="Search replacement fabrics in store..."
                      className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-sm focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  {exchangeSearch.trim() && (
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white shadow-sm">
                      {fabrics
                        .filter((f) => {
                          const exQ = exchangeSearch.toLowerCase();
                          return (
                            (f.name && f.name.toLowerCase().includes(exQ)) ||
                            (f.code && f.code.toLowerCase().includes(exQ))
                          );
                        })
                        .slice(0, 6)
                        .map((f) => (
                          <div
                            key={f.id}
                            className="p-2.5 hover:bg-sky-50 flex items-center justify-between text-xs cursor-pointer"
                            onClick={() => {
                              handleAddExchangeItem(f);
                              setExchangeSearch('');
                            }}
                          >
                            <div>
                              <span className="font-bold text-slate-900">{f.name}</span>
                              <span className="text-slate-500 ml-2">
                                ({f.code} • In Stock: {f.stockByLocation[currentLocation.id] || 0}{f.unit})
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sky-800">{currency} {Number(f.retailPrice || 0).toFixed(2)}/{f.unit}</span>
                              <span className="px-2 py-0.5 bg-sky-600 text-white rounded font-bold">+ Add</span>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}

                  {/* Replacement Cart List */}
                  {exchangeCart.length === 0 ? (
                    <div className="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-center text-xs text-slate-500">
                      No replacement items selected yet. Search above to add items.
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                      {exchangeCart.map((it) => (
                        <div key={it.fabric.id} className="p-2.5 flex items-center justify-between text-xs bg-white">
                          <div className="flex-1">
                            <span className="font-bold text-slate-900">{it.fabric.name}</span>
                            <span className="text-slate-500 block">
                              {currency} {(it.unitPrice ?? (it as any).price ?? it.fabric.retailPrice ?? 0).toFixed(2)}/{it.fabric.unit}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdateExchangeQty(it.fabric.id, -0.5)}
                              className="px-2 py-0.5 border border-slate-300 rounded hover:bg-slate-100"
                            >
                              -
                            </button>
                            <span className="font-mono font-bold w-12 text-center">
                              {it.quantity} {it.fabric.unit}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateExchangeQty(it.fabric.id, 0.5)}
                              className="px-2 py-0.5 border border-slate-300 rounded hover:bg-slate-100"
                            >
                              +
                            </button>
                            <span className="font-mono font-bold w-16 text-right">
                              {currency} {((it as any).total ?? ((it.quantity || 1) * (it.unitPrice ?? (it as any).price ?? it.fabric.retailPrice ?? 0))).toFixed(2)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveExchangeItem(it.fabric.id)}
                              className="text-rose-500 hover:text-rose-700 ml-1 p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-between text-xs text-slate-600 font-medium px-1">
                    <span>Total Value of Replacement Goods:</span>
                    <span className="font-bold text-sm text-slate-900">{currency} {exchangeItemsTotal.toFixed(2)}</span>
                  </div>
                </div>
              )}

              {/* Settlement Difference Box */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Financial Settlement Calculation
                </h4>

                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Returned Items Value:</span>
                    <span className="font-semibold font-mono">{currency} {totalRefundValue.toFixed(2)}</span>
                  </div>
                  {mode === 'exchange' && (
                    <div className="flex justify-between text-slate-600">
                      <span>Replacement Items Value:</span>
                      <span className="font-semibold font-mono">{currency} {exchangeItemsTotal.toFixed(2)}</span>
                    </div>
                  )}
                  {mode === 'credit_adjustment' && matchedCustomer && (
                    <>
                      <div className="flex justify-between text-indigo-700">
                        <span>Current Credit Balance:</span>
                        <span className="font-semibold font-mono">{currency} {matchedCreditBalance.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700">
                        <span>Deducted from Credit Balance:</span>
                        <span className="font-bold font-mono">
                          -{currency} {Math.min(totalRefundValue, matchedCreditBalance).toFixed(2)}
                        </span>
                      </div>
                      {totalRefundValue > matchedCreditBalance && (
                        <div className="flex justify-between text-rose-700">
                          <span>Excess Refund Paid via Cash:</span>
                          <span className="font-bold font-mono">
                            {currency} {(totalRefundValue - matchedCreditBalance).toFixed(2)}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="pt-2 border-t border-slate-200 flex justify-between items-center font-bold text-base">
                    <span>Net Balance:</span>
                    {mode === 'credit_adjustment' ? (
                      <span className="text-indigo-800 bg-indigo-100 px-3 py-1 rounded-lg">
                        New Credit Due: {currency} {Math.max(0, matchedCreditBalance - totalRefundValue).toFixed(2)}
                      </span>
                    ) : differenceAmount > 0 ? (
                      <span className="text-amber-800 bg-amber-100 px-3 py-1 rounded-lg">
                        Customer Pays Store: +{currency} {differenceAmount.toFixed(2)}
                      </span>
                    ) : differenceAmount < 0 ? (
                      <span className="text-rose-800 bg-rose-100 px-3 py-1 rounded-lg">
                        Store Refunds Customer: -{currency} {Math.abs(differenceAmount).toFixed(2)} ({settlementMethod === 'store_credit' ? 'Credit Adjustment' : 'from Daily Cash'})
                      </span>
                    ) : (
                      <span className="text-emerald-800 bg-emerald-100 px-3 py-1 rounded-lg">
                        Even Exchange ({currency} 0.00 Difference)
                      </span>
                    )}
                  </div>
                </div>

                {differenceAmount !== 0 && mode !== 'credit_adjustment' && (
                  <div className="pt-2 flex items-center justify-between text-xs">
                    <span className="text-slate-600 font-semibold">Payment / Refund Method:</span>
                    <div className="flex gap-2">
                      {(['cash', 'card', 'upi', 'store_credit'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSettlementMethod(m)}
                          className={`px-2.5 py-1 rounded-lg uppercase font-bold text-[11px] ${
                            settlementMethod === m
                              ? 'bg-slate-900 text-white'
                              : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {m === 'store_credit' ? 'credit balance' : m.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <input
                    type="text"
                    value={returnNotes || ''}
                    onChange={(e) => setReturnNotes(e.target.value)}
                    placeholder="Notes: e.g. Customer changed mind on shade, fabric in original uncut condition"
                    className="w-full p-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs font-semibold text-rose-800">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep('search')}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-sm font-semibold"
                >
                  ← Back to Bill Search
                </button>
                <button
                  type="button"
                  onClick={handleExecuteReturn}
                  disabled={returnedItems.length === 0}
                  className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-bold shadow-md disabled:opacity-50 flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>
                    {mode === 'credit_adjustment'
                      ? `Confirm Credit Note Adjustment (${currency} ${totalRefundValue.toFixed(2)})`
                      : mode === 'cash_refund'
                      ? `Confirm Cash Refund (${currency} ${totalRefundValue.toFixed(2)})`
                      : `Complete Product Exchange (${differenceAmount >= 0 ? '+' : ''}${currency} ${differenceAmount.toFixed(2)})`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {step === 'success' && completedRecord && (
            <div className="py-8 text-center space-y-4 max-w-md mx-auto">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-10 h-10" />
              </div>

              <div>
                <h3 className="text-xl font-bold text-slate-900">
                  {completedRecord.type === 'credit_adjustment'
                    ? 'Credit Note Adjustment Recorded'
                    : completedRecord.type === 'cash_refund'
                    ? 'Return Processed Successfully'
                    : 'Exchange Completed'}
                </h3>
                <p className="text-sm font-mono font-bold text-sky-700 mt-1">
                  Voucher #{completedRecord.returnNumber}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Items replenished back to inventory stock at {currentLocation.name}.{' '}
                  {completedRecord.type === 'credit_adjustment' || completedRecord.settlementMethod === 'store_credit'
                    ? `Adjusted ${currency} ${(completedRecord.creditAdjustedAmount ?? completedRecord.totalRefundValue).toFixed(2)} against customer's Credit Account Balance.`
                    : completedRecord.type === 'cash_refund' || completedRecord.differenceAmount < 0
                    ? `Deducted ${currency} ${Math.abs(completedRecord.differenceAmount || completedRecord.totalRefundValue).toFixed(2)} from daily cash account.`
                    : ''}
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-left text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Original Invoice:</span>
                  <span className="font-mono font-bold">{completedRecord.originalInvoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer:</span>
                  <span className="font-semibold">{completedRecord.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Items Returned:</span>
                  <span className="font-semibold">
                    {completedRecord.returnedItems.map((r) => `${r.quantity}m ${r.fabricName}`).join(', ')}
                  </span>
                </div>
                {completedRecord.exchangeItems && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Exchange Replacement:</span>
                    <span className="font-semibold">
                      {completedRecord.exchangeItems.map((e) => `${e.quantity}m ${e.fabric.name}`).join(', ')}
                    </span>
                  </div>
                )}
                {completedRecord.creditAdjustedAmount !== undefined && completedRecord.creditAdjustedAmount > 0 && (
                  <div className="flex justify-between text-indigo-700 font-bold">
                    <span>Credit Balance Deducted:</span>
                    <span>-{currency} {completedRecord.creditAdjustedAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200/60 pt-1 font-bold">
                  <span>Settlement:</span>
                  <span>
                    {completedRecord.differenceAmount >= 0 ? '+' : ''}{currency} {completedRecord.differenceAmount.toFixed(2)} (
                    {completedRecord.settlementMethod === 'store_credit' ? 'credit adjustment' : completedRecord.settlementMethod})
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handlePrintSlip}
                  className={`px-4 py-2 border rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                    slipPrinted
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : 'border-slate-300 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <Printer className={`w-4 h-4 ${slipPrinted ? 'text-emerald-600' : 'text-slate-600'}`} />
                  <span>{slipPrinted ? 'Dispatched to Printer!' : 'Print Slip'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold"
                >
                  Done & Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
