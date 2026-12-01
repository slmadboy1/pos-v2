import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { SaleTransaction, FabricItem, CartItem, ReturnExchangeRecord, ReturnVoucher } from '../../types';
import {
  RotateCcw,
  Search,
  CheckCircle2,
  AlertCircle,
  X,
  DollarSign,
  ArrowRightLeft,
  Package,
  Trash2,
  Printer,
  Wallet,
  Building2,
  FileSearch,
  UserCheck,
  Tag,
  Barcode,
  Lock,
} from 'lucide-react';
import { executePrintReceipt, printHtmlDocument } from '../../utils/printReceipt';
import { generateReturnVoucherSlipHtml } from '../../utils/printDocumentGenerators';
import {
  computeSaleItemNetReturnPricing,
  computeSaleReturnStatus,
  parseBranchInvoiceNumber,
  validateBillReturnQuantities,
} from '../../utils/returnPriceUtils';
import { getFabricBranchStock } from '../../utils/productInventoryUtils';
import { formatUnitQuantity } from '../../utils/unitUtils';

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
    allSales,
    returns,
    allReturns,
    returnVouchers,
    fabrics,
    allFabrics,
    locations,
    customers,
    suppliers,
    customerCreditAccounts,
    operationalLocation,
    currentUser,
    processReturnOrExchange,
    issueReturnVoucher,
    getRegisterBalance,
    checkCashAvailability,
    storeSettings,
  } = useApp();

  const currentLocation = operationalLocation;
  const currency = storeSettings.currencySymbol || 'Rs';
  const crossBranchSales = allSales && allSales.length > 0 ? allSales : sales;
  const crossBranchReturns = allReturns && allReturns.length > 0 ? allReturns : returns;

  // Lookup tab: current branch bill list vs multi-branch bill verification vs manual no-bill return
  const [lookupMode, setLookupMode] = useState<'branch_bill' | 'multi_branch' | 'manual'>('branch_bill');

  // Step: 'search' | 'configure' | 'success'
  const [step, setStep] = useState<'search' | 'configure' | 'success'>('search');

  // Search state
  const [invoiceQuery, setInvoiceQuery] = useState(preselectedInvoiceNumber || '');
  const [selectedSale, setSelectedSale] = useState<SaleTransaction | null>(null);

  // Multi-branch bill verification state (zero pre-listing of other branches' bills)
  const [multiBranchBillInput, setMultiBranchBillInput] = useState('');
  const [multiBranchError, setMultiBranchError] = useState<string | null>(null);

  // Manual Return (No Bill) state
  const [isManualReturnMode, setIsManualReturnMode] = useState(false);
  const [manualProductQuery, setManualProductQuery] = useState('');
  const [manualCustomerQuery, setManualCustomerQuery] = useState('');
  const [manualSelectedCustomer, setManualSelectedCustomer] = useState<{
    id?: string;
    name: string;
    phone?: string;
  } | null>(null);
  const [manualCustomCustomerName, setManualCustomCustomerName] = useState('Walk-in Customer');
  const [manualCustomCustomerPhone, setManualCustomCustomerPhone] = useState('');
  const [manualReturnLines, setManualReturnLines] = useState<
    {
      fabricId: string;
      fabricName: string;
      fabricCode: string;
      unit: string;
      quantity: number;
      unitPrice: number;
      catalogPrice: number;
    }[]
  >([]);

  // Return Configuration
  const [mode, setMode] = useState<'cash_refund' | 'exchange' | 'credit_adjustment' | 'deferred_voucher'>('cash_refund');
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
  const [issuedVoucher, setIssuedVoucher] = useState<ReturnVoucher | null>(null);

  const searchableFabrics = allFabrics && allFabrics.length > 0 ? allFabrics : fabrics;
  const drawerCashAvailable = getRegisterBalance(currentLocation.id);

  // Current branch bills ONLY
  const filteredSales = useMemo(() => {
    const branchOnlySales = sales.filter((s) => s.locationId === currentLocation.id);
    if (!invoiceQuery.trim()) return branchOnlySales.slice(0, 10);
    const q = invoiceQuery.toLowerCase().trim().replace(/^#/, '');
    return branchOnlySales.filter(
      (s) =>
        (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(q)) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.customerPhone && s.customerPhone.includes(q))
    );
  }, [sales, invoiceQuery, currentLocation.id]);

  // Unified customer + Vendor(Customer-category) directory for Manual Return lookup
  const manualCustomerDirectory = useMemo(() => {
    const map = new Map<string, { id?: string; name: string; phone?: string; source: string; loyaltyPoints?: number }>();
    customers.forEach((c) => {
      const key = (c.phone || '').replace(/\D/g, '') || c.id;
      map.set(key, {
        id: c.id,
        name: c.name,
        phone: c.phone,
        source: 'Customer Loyalty',
        loyaltyPoints: c.loyaltyPoints,
      });
    });
    suppliers
      .filter((s) => s.category === 'Customer')
      .forEach((v) => {
        const key = (v.phone || '').replace(/\D/g, '') || v.id;
        if (!map.has(key)) {
          const linkedMatch = v.notes?.match(/Linked POS Customer ID:\s*([^\s]+)/);
          map.set(key, {
            id: linkedMatch?.[1],
            name: v.name,
            phone: v.phone,
            source: 'Vendor (Customer)',
          });
        }
      });
    const list = Array.from(map.values());
    const q = manualCustomerQuery.trim().toLowerCase();
    if (!q) return list.slice(0, 8);
    return list
      .filter(
        (c) =>
          (c.name && c.name.toLowerCase().includes(q)) ||
          (c.phone && c.phone.toLowerCase().includes(q))
      )
      .slice(0, 12);
  }, [customers, suppliers, manualCustomerQuery]);

  // Manual product search across barcode, code, name, color
  const manualMatchedProducts = useMemo(() => {
    const q = manualProductQuery.trim().toLowerCase();
    if (!q) return searchableFabrics.slice(0, 8);
    return searchableFabrics
      .filter(
        (f) =>
          (f.barcode && f.barcode.toLowerCase().includes(q)) ||
          (f.code && f.code.toLowerCase().includes(q)) ||
          (f.name && f.name.toLowerCase().includes(q)) ||
          (f.color && f.color.toLowerCase().includes(q))
      )
      .slice(0, 12);
  }, [searchableFabrics, manualProductQuery]);

  // Match customer & credit balance for selected sale OR manual customer
  const isCreditSale = useMemo(() => {
    if (isManualReturnMode || !selectedSale) return false;
    return (
      selectedSale.paymentStatus === 'credit' ||
      (selectedSale.payments?.creditHandExchange || 0) > 0
    );
  }, [selectedSale, isManualReturnMode]);

  const matchedCustomer = useMemo(() => {
    if (isManualReturnMode) {
      if (!manualSelectedCustomer) return null;
      return (
        customers.find((c) => manualSelectedCustomer.id && c.id === manualSelectedCustomer.id) ||
        customers.find(
          (c) =>
            (manualSelectedCustomer.phone && c.phone === manualSelectedCustomer.phone) ||
            c.name.toLowerCase() === manualSelectedCustomer.name.toLowerCase()
        ) ||
        null
      );
    }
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
  }, [isManualReturnMode, manualSelectedCustomer, selectedSale, customers]);

  const matchedCreditBalance = useMemo(() => {
    if (!matchedCustomer) return 0;
    const acc = customerCreditAccounts.find((a) => a.customerId === matchedCustomer.id);
    return Number(
      acc?.outstandingBalance !== undefined
        ? acc.outstandingBalance
        : matchedCustomer.outstandingBalance || 0
    );
  }, [matchedCustomer, customerCreditAccounts]);

  // Handle Multi-Branch lookup ONLY upon explicit submit
  const handleCheckMultiBranchBill = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseBranchInvoiceNumber(multiBranchBillInput, locations);
    if (!parsed.valid) {
      setMultiBranchError(parsed.error || 'Enter a valid bill number (branchcodeyymmddxxx).');
      return;
    }

    const foundSale = allSales.find(
      (s) => (s.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase() === parsed.normalized
    );

    if (!foundSale) {
      setMultiBranchError(
        `Bill #${parsed.normalized} was not found across branch records. Please double-check the exact invoice number.`
      );
      return;
    }

    setMultiBranchError(null);
    handleSelectSale(foundSale);
  };

  // Handle select sale
  const handleSelectSale = (sale: SaleTransaction) => {
    setIsManualReturnMode(false);
    setSelectedSale(sale);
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

  const handleAddManualReturnProduct = (fabric: FabricItem) => {
    setManualReturnLines((prev) => {
      const existing = prev.find((l) => l.fabricId === fabric.id);
      if (existing) {
        return prev.map((l) =>
          l.fabricId === fabric.id ? { ...l, quantity: parseFloat((l.quantity + 1).toFixed(2)) } : l
        );
      }
      const basePrice = Number(fabric.retailPrice || 0);
      return [
        ...prev,
        {
          fabricId: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code || '',
          unit: fabric.unit || 'meters',
          quantity: 1,
          unitPrice: basePrice,
          catalogPrice: basePrice,
        },
      ];
    });
    setManualProductQuery('');
  };

  const handleProceedManualToConfigure = () => {
    if (manualReturnLines.length === 0) {
      setFormError('Please add at least one product to return.');
      return;
    }
    setFormError(null);
    setIsManualReturnMode(true);
    setSelectedSale(null);
    setExchangeCart([]);
    if (matchedCustomer && matchedCreditBalance > 0) {
      setMode('credit_adjustment');
      setSettlementMethod('store_credit');
    } else {
      setMode('cash_refund');
      setSettlementMethod('cash');
    }
    setStep('configure');
  };

  const selectedSaleReturnStatus = useMemo(() => {
    if (isManualReturnMode || !selectedSale) return null;
    return computeSaleReturnStatus({
      sale: selectedSale,
      allSales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      locations,
    });
  }, [isManualReturnMode, selectedSale, crossBranchSales, crossBranchReturns, returnVouchers, locations]);

  // Discount-aware breakdown for every sold item on selectedSale
  const saleItemBreakdowns = useMemo(() => {
    if (!selectedSale || !Array.isArray(selectedSale.items)) return [];
    return selectedSale.items.map((item) => computeSaleItemNetReturnPricing(selectedSale, item));
  }, [selectedSale]);

  // Calculate return value (using post-discount netUnitPrice for bill returns, or editable custom rate for manual returns)
  const returnedItems = useMemo(() => {
    if (isManualReturnMode) {
      return manualReturnLines
        .filter((l) => l.quantity > 0)
        .map((l) => ({
          fabricId: l.fabricId,
          fabricName: l.fabricName,
          fabricCode: l.fabricCode,
          quantity: l.quantity,
          unitPrice: Number(l.unitPrice || 0),
          refundAmount: parseFloat((l.quantity * Number(l.unitPrice || 0)).toFixed(2)),
        }));
    }
    if (!selectedSale || !Array.isArray(selectedSale.items)) return [];
    return selectedSale.items
      .map((item, idx) => {
        const lineStat = selectedSaleReturnStatus?.lineStatuses[idx];
        const maxRem = lineStat ? lineStat.remainingReturnableQty : Number(item.quantity || 0);
        const qty = Math.min(maxRem, Math.max(0, returnQtys[idx] || 0));
        if (qty <= 0.001) return null;
        const pricing = saleItemBreakdowns[idx] || computeSaleItemNetReturnPricing(selectedSale, item);
        const unitPrice = pricing.netUnitPrice;
        const refundAmount = parseFloat((qty * unitPrice).toFixed(2));
        return {
          fabricId: item.fabric?.id || '',
          fabricName: item.fabric?.name || 'Fabric',
          fabricCode: item.fabric?.code || '',
          variantId: item.selectedVariantId,
          variantColor: item.selectedVariantColor,
          variantSize: item.selectedVariantSize,
          quantity: qty,
          unitPrice,
          refundAmount,
        };
      })
      .filter(Boolean) as {
      fabricId: string;
      fabricName: string;
      fabricCode: string;
      variantId?: string;
      variantColor?: string;
      variantSize?: string;
      quantity: number;
      unitPrice: number;
      refundAmount: number;
    }[];
  }, [isManualReturnMode, manualReturnLines, selectedSale, returnQtys, saleItemBreakdowns]);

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
  const handleExecuteReturn = async () => {
    if (!isManualReturnMode && !selectedSale) return;
    if (returnedItems.length === 0) {
      setFormError('Please select at least one item and quantity to return.');
      return;
    }
    if (!isManualReturnMode && selectedSale) {
      const returnValidation = validateBillReturnQuantities({
        sale: selectedSale,
        requestedItems: returnedItems,
        allSales: crossBranchSales,
        returns: crossBranchReturns,
        returnVouchers,
        locations,
      });
      if (!returnValidation.valid) {
        setFormError(returnValidation.error || 'This product has already been returned and cannot be returned again.');
        return;
      }
    }
    if (mode === 'exchange' && exchangeCart.length === 0) {
      setFormError('Please select at least one replacement item for product exchange.');
      return;
    }
    if (mode === 'credit_adjustment' && !matchedCustomer) {
      setFormError('No registered customer account matches this return. Use Cash Refund or Product Exchange instead.');
      return;
    }

    // Physical Cash Drawer availability check before mutating inventory or financial state
    let cashOutflowNeeded = 0;
    if (mode === 'cash_refund') {
      cashOutflowNeeded = totalRefundValue;
    } else if (
      mode === 'exchange' &&
      differenceAmount < 0 &&
      settlementMethod === 'cash'
    ) {
      cashOutflowNeeded = Math.abs(differenceAmount);
    } else if (mode === 'credit_adjustment') {
      cashOutflowNeeded = Math.max(0, Number((totalRefundValue - matchedCreditBalance).toFixed(2)));
    }

    if (cashOutflowNeeded > 0) {
      const cashCheck = checkCashAvailability(cashOutflowNeeded, currentLocation.id, 'cash_drawer', 'cash');
      if (!cashCheck.allowed) {
        setFormError(
          cashCheck.message ||
            `Insufficient physical cash in ${currentLocation.name} drawer (Available: ${currency} ${drawerCashAvailable.toFixed(2)}).`
        );
        return;
      }
    }

    setFormError(null);

    const custName = isManualReturnMode
      ? (manualSelectedCustomer?.name || manualCustomCustomerName.trim() || 'Walk-in Customer')
      : selectedSale!.customerName;
    const custPhone = isManualReturnMode
      ? (manualSelectedCustomer?.phone || manualCustomCustomerPhone.trim() || '')
      : selectedSale!.customerPhone;

    if (mode === 'deferred_voucher') {
      const voucherItems = returnedItems.map((ri) => {
        const fabMatch = searchableFabrics.find((f) => f.id === ri.fabricId);
        return {
          fabricId: ri.fabricId,
          fabricName: ri.fabricName,
          fabricCode: ri.fabricCode,
          quantity: ri.quantity,
          unit: fabMatch?.unit || 'meters',
          unitPrice: ri.unitPrice,
          refundSubtotal: ri.refundAmount,
          variantId: ri.variantId,
          variantColor: ri.variantColor,
          variantSize: ri.variantSize,
        };
      });
      const voucher = issueReturnVoucher({
        originalSaleId: isManualReturnMode ? undefined : selectedSale?.id,
        originalInvoiceNumber: isManualReturnMode ? 'MANUAL-NO-BILL' : selectedSale!.invoiceNumber,
        isManualReturn: isManualReturnMode,
        customerId: matchedCustomer?.id || (isManualReturnMode ? manualSelectedCustomer?.id : selectedSale?.customerId),
        customerName: custName,
        customerPhone: custPhone,
        reason: 'Deferred Store Credit (No Immediate Refund)',
        notes: isManualReturnMode ? `[Manual Return — No Bill] ${returnNotes}`.trim() : returnNotes,
        returnedItems: voucherItems,
        processedBy: currentUser?.name || 'Cashier',
      });

      if (!voucher) {
        setFormError('Could not issue Return Credit Voucher. Ensure valid returned items and value > 0.');
        return;
      }

      setCompletedRecord(null);
      setIssuedVoucher(voucher);
      setSlipPrinted(false);
      setStep('success');
      return;
    }

    try {
      const record = await processReturnOrExchange({
        isManualReturn: isManualReturnMode,
        originalInvoiceNumber: isManualReturnMode ? 'MANUAL-NO-BILL' : selectedSale!.invoiceNumber,
        originalSaleId: isManualReturnMode ? undefined : selectedSale!.id,
        locationId: currentLocation.id,
        customerId: matchedCustomer?.id || (isManualReturnMode ? manualSelectedCustomer?.id : selectedSale?.customerId),
        customerName: custName,
        customerPhone: custPhone,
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
        notes: isManualReturnMode ? `[Manual Return — No Bill] ${returnNotes}`.trim() : returnNotes,
        processedBy: currentUser?.name || 'Cashier',
      });

      if (!record) {
        setFormError(
          `Cannot complete return: Insufficient cash in ${currentLocation.name} drawer (${currency} ${drawerCashAvailable.toFixed(2)} available).`
        );
        return;
      }

      setIssuedVoucher(null);
      setCompletedRecord(record);
      setStep('success');
    } catch (err: any) {
      setFormError(err?.message || 'Return/exchange transaction failed. Please retry.');
    }
  };

  // Print Return / Exchange Voucher
  const [slipPrinted, setSlipPrinted] = useState(false);

  const handlePrintSlip = () => {
    if (!completedRecord) return;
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
        notes: `${completedRecord.isManualReturn ? 'Manual Return (No Bill)' : `Original Invoice: ${completedRecord.originalInvoiceNumber}`} • ${completedRecord.notes || 'Product Return/Exchange processed'}`,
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
              {/* 3-Mode Return Selector */}
              <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setLookupMode('branch_bill');
                    setMultiBranchError(null);
                    setFormError(null);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    lookupMode === 'branch_bill'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{currentLocation.name} Bills</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLookupMode('multi_branch');
                    setMultiBranchError(null);
                    setFormError(null);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    lookupMode === 'multi_branch'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileSearch className="w-3.5 h-3.5 text-amber-600" />
                  <span>Multi-Branch Return</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLookupMode('manual');
                    setMultiBranchError(null);
                    setFormError(null);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    lookupMode === 'manual'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Manual Return (No Bill)</span>
                </button>
              </div>

              {lookupMode === 'branch_bill' && (
                <>
                  <div className="flex items-center gap-3">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                      <input
                        type="text"
                        value={invoiceQuery || ''}
                        onChange={(e) => setInvoiceQuery(e.target.value)}
                        placeholder={`Search ${currentLocation.name} receipt #, customer name, or phone...`}
                        className="w-full pl-9 pr-4 py-2.5 border-2 border-slate-300 rounded-xl text-sm focus:border-sky-500 focus:outline-none"
                        autoFocus
                      />
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                      {currentLocation.name} Bills ({filteredSales.length} found)
                    </h3>

                    {filteredSales.length === 0 ? (
                      <div className="py-12 text-center text-slate-400">
                        <Package className="w-12 h-12 mx-auto stroke-1 text-slate-300 mb-2" />
                        <p className="text-sm">No {currentLocation.name} bills matched "{invoiceQuery}"</p>
                        <p className="text-xs text-slate-400 mt-1">
                          For another branch&apos;s bill, switch to <strong>Multi-Branch Return</strong> and enter the exact bill number.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-96 overflow-y-auto">
                        {filteredSales.map((sale) => {
                          const saleLoc = locations.find((l) => l.id === sale.locationId);
                          const billStatus = computeSaleReturnStatus({
                            sale,
                            allSales: crossBranchSales,
                            returns: crossBranchReturns,
                            returnVouchers,
                            locations,
                          });
                          return (
                            <div
                              key={sale.id}
                              onClick={() => handleSelectSale(sale)}
                              className={`p-3.5 cursor-pointer transition-colors flex items-center justify-between group ${
                                billStatus.isBillFullyReturned
                                  ? 'bg-slate-50/90 hover:bg-slate-100 opacity-85'
                                  : 'hover:bg-sky-50/70'
                              }`}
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
                                  {sale.customerPhone && (
                                    <span className="text-xs text-slate-500">({sale.customerPhone})</span>
                                  )}
                                  {billStatus.isBillFullyReturned ? (
                                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 inline-flex items-center gap-1">
                                      <Lock className="w-2.5 h-2.5" />
                                      Fully Returned
                                    </span>
                                  ) : billStatus.hasAnyReturn ? (
                                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                      Partial Return ({billStatus.totalAlreadyReturnedQty}/{billStatus.totalPurchasedQty})
                                    </span>
                                  ) : sale.returnStatus && sale.returnStatus !== 'none' ? (
                                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">
                                      {sale.returnStatus}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-xs text-slate-500">
                                  {sale.date} • 📍 {saleLoc?.name || currentLocation.name} • {sale.items.length} items (
                                  {sale.items.map((i) => `${i.quantity}${i.fabric?.unit === 'pieces' ? 'pcs' : 'm'} ${i.fabric.name}`).join(', ')})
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
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}

              {lookupMode === 'multi_branch' && (
                <form onSubmit={handleCheckMultiBranchBill} className="space-y-4">
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1.5">
                    <div className="font-bold text-sm flex items-center gap-2">
                      <FileSearch className="w-4 h-4 text-amber-700" />
                      <span>Cross-Branch Return Verification (Bill Number Required)</span>
                    </div>
                    <p className="text-amber-900">
                      Other branches&apos; invoices are hidden for branch isolation. Enter the customer&apos;s exact printed bill number in format{' '}
                      <strong className="font-mono bg-amber-100 px-1.5 py-0.5 rounded">branchcodeyymmddxxx</strong> (e.g.{' '}
                      <span className="font-mono">MFS261110001</span>) and click <strong>Check Bill</strong>.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={multiBranchBillInput}
                      onChange={(e) => {
                        setMultiBranchBillInput(e.target.value);
                        if (multiBranchError) setMultiBranchError(null);
                      }}
                      placeholder="Enter exact Bill # (branchcodeyymmddxxx, e.g. MFS261110001)"
                      className="flex-1 px-4 py-2.5 border-2 border-slate-300 rounded-xl text-sm font-mono uppercase focus:border-amber-500 focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-sm font-bold shadow-xs cursor-pointer"
                    >
                      Check Bill
                    </button>
                  </div>

                  {multiBranchError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs font-semibold text-rose-800">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{multiBranchError}</span>
                    </div>
                  )}
                </form>
              )}

              {lookupMode === 'manual' && (
                <div className="space-y-4">
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-950">
                    <strong>Manual Return (No Bill Required):</strong> Search product by barcode/name/SKU, attach the customer (including Quick Loyalty / Customer Vendors), and enter the exact{' '}
                    <strong>&ldquo;Price We Gave&rdquo;</strong> rate. Stock will be restocked into <strong>{currentLocation.name}</strong>.
                  </div>

                  {/* Customer Picker */}
                  <div className="p-3.5 border border-slate-200 rounded-xl bg-slate-50/70 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                        <UserCheck className="w-3.5 h-3.5 text-indigo-600" />
                        <span>1. Find Customer (or enter name / phone)</span>
                      </label>
                      {manualSelectedCustomer && (
                        <button
                          type="button"
                          onClick={() => setManualSelectedCustomer(null)}
                          className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Clear Selected
                        </button>
                      )}
                    </div>

                    {manualSelectedCustomer ? (
                      <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded-lg flex items-center justify-between text-xs">
                        <div>
                          <span className="font-bold text-indigo-950">{manualSelectedCustomer.name}</span>
                          {manualSelectedCustomer.phone && (
                            <span className="ml-2 font-mono text-indigo-700">{manualSelectedCustomer.phone}</span>
                          )}
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-600 text-white">
                          Linked Customer
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            value={manualCustomerQuery}
                            onChange={(e) => setManualCustomerQuery(e.target.value)}
                            placeholder="Search registered customers / Quick Loyalty phones..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        {manualCustomerDirectory.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                            {manualCustomerDirectory.map((c, cIdx) => (
                              <button
                                key={`${c.id || c.phone || cIdx}`}
                                type="button"
                                onClick={() =>
                                  setManualSelectedCustomer({
                                    id: c.id,
                                    name: c.name,
                                    phone: c.phone,
                                  })
                                }
                                className="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-lg text-[11px] text-left transition-colors cursor-pointer"
                              >
                                <span className="font-bold text-slate-900">{c.name}</span>
                                {c.phone && <span className="ml-1 font-mono text-slate-500">({c.phone})</span>}
                                <span className="ml-1 text-[9px] text-indigo-600 font-semibold">{c.source}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <input
                            type="text"
                            value={manualCustomCustomerName}
                            onChange={(e) => setManualCustomCustomerName(e.target.value)}
                            placeholder="Customer Name (if unlisted)"
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          />
                          <input
                            type="tel"
                            value={manualCustomCustomerPhone}
                            onChange={(e) => setManualCustomCustomerPhone(e.target.value)}
                            placeholder="Customer Phone (optional)"
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Product Barcode / Name Search */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                      2. Search Returned Product by Barcode, Name, or SKU
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={manualProductQuery}
                        onChange={(e) => setManualProductQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && manualMatchedProducts.length > 0) {
                            e.preventDefault();
                            handleAddManualReturnProduct(manualMatchedProducts[0]);
                          }
                        }}
                        placeholder="Scan barcode or type product name / SKU code..."
                        className="w-full pl-9 pr-4 py-2 border-2 border-slate-300 rounded-xl text-xs focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                      {manualMatchedProducts.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-400">
                          No catalog product matched "{manualProductQuery}"
                        </div>
                      ) : (
                        manualMatchedProducts.map((f) => (
                          <div
                            key={f.id}
                            onClick={() => handleAddManualReturnProduct(f)}
                            className="p-2 hover:bg-emerald-50 flex items-center justify-between text-xs cursor-pointer"
                          >
                            <div>
                              <span className="font-bold text-slate-900">{f.name}</span>
                              <span className="ml-2 font-mono text-[10px] text-slate-500">
                                SKU: {f.code} {f.barcode ? `• ${f.barcode}` : ''}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-slate-700 font-bold">
                                Catalog: {currency} {Number(f.retailPrice || 0).toFixed(2)}/{f.unit}
                              </span>
                              <span className="px-2 py-0.5 bg-emerald-600 text-white rounded font-bold">+ Add</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Added Manual Return Lines with Editable Price We Gave */}
                  {manualReturnLines.length > 0 && (
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                        3. Returned Items &amp; Agreed Price (&ldquo;Price We Gave&rdquo;)
                      </label>
                      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                        {manualReturnLines.map((line) => (
                          <div key={line.fabricId} className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-slate-900">{line.fabricName}</div>
                              <div className="text-[10px] text-slate-500 font-mono">
                                Catalog Rate: {currency} {line.catalogPrice.toFixed(2)}/{line.unit}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <div>
                                <span className="text-[10px] text-slate-500 block">Return Qty</span>
                                <input
                                  type="number"
                                  step={line.unit === 'pieces' ? 1 : 0.25}
                                  min={line.unit === 'pieces' ? 1 : 0.25}
                                  value={line.quantity}
                                  onChange={(e) => {
                                    const q = Math.max(0.1, parseFloat(e.target.value) || 1);
                                    setManualReturnLines((prev) =>
                                      prev.map((l) => (l.fabricId === line.fabricId ? { ...l, quantity: q } : l))
                                    );
                                  }}
                                  className="w-16 px-2 py-1 border border-slate-300 rounded-lg font-mono font-bold text-center"
                                />
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-500 block">Price We Gave ({currency})</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={line.unitPrice}
                                  onChange={(e) => {
                                    const up = Math.max(0, parseFloat(e.target.value) || 0);
                                    setManualReturnLines((prev) =>
                                      prev.map((l) => (l.fabricId === line.fabricId ? { ...l, unitPrice: up } : l))
                                    );
                                  }}
                                  className="w-24 px-2 py-1 border border-indigo-300 bg-indigo-50/40 rounded-lg font-mono font-bold text-right"
                                />
                              </div>
                              <div className="w-24 text-right font-mono font-bold text-slate-900">
                                {currency} {(line.quantity * line.unitPrice).toFixed(2)}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setManualReturnLines((prev) => prev.filter((l) => l.fabricId !== line.fabricId))
                                }
                                className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {formError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs font-semibold text-rose-800">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={manualReturnLines.length === 0}
                      onClick={handleProceedManualToConfigure}
                      className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Continue to Refund / Exchange Settlement ({currency} {manualReturnLines.reduce((s, l) => s + l.quantity * l.unitPrice, 0).toFixed(2)}) →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 'configure' && (selectedSale || isManualReturnMode) && (
            <div className="space-y-6">
              {/* Selected Bill or Manual Return Header Bar */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm bg-sky-100 text-sky-900 px-2 py-0.5 rounded">
                      {isManualReturnMode ? 'MANUAL RETURN (NO BILL)' : `Bill #${selectedSale!.invoiceNumber}`}
                    </span>
                    <span className="text-sm font-semibold text-slate-800">
                      {isManualReturnMode
                        ? manualSelectedCustomer?.name || manualCustomCustomerName || 'Walk-in Customer'
                        : selectedSale!.customerName || 'Walk-in'}
                    </span>
                    {isCreditSale && (
                      <span className="text-[10px] bg-indigo-100 text-indigo-800 border border-indigo-300 font-bold px-2 py-0.5 rounded uppercase">
                        Credit Bill
                      </span>
                    )}
                    {!isManualReturnMode && selectedSale && (
                      <span className="text-xs text-slate-500">{selectedSale.date}</span>
                    )}
                    {!isManualReturnMode && selectedSale?.locationId && selectedSale.locationId !== currentLocation.id && (
                      <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 font-bold px-2 py-0.5 rounded">
                        Sold at: {locations.find((l) => l.id === selectedSale.locationId)?.name || 'Other Branch'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isManualReturnMode ? (
                      <>Restocking into: <strong className="text-slate-800">{currentLocation.name}</strong></>
                    ) : (
                      <>
                        Original Net Total:{' '}
                        <strong className="text-slate-800">
                          {currency} {(selectedSale?.grandTotal ?? 0).toFixed(2)}
                        </strong>
                      </>
                    )}
                    <span className="ml-3 font-mono text-[11px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                      Drawer Cash ({currentLocation.name}): {currency} {drawerCashAvailable.toFixed(2)}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setStep('search')}
                  className="text-xs font-semibold text-sky-700 hover:text-sky-900 underline"
                >
                  {isManualReturnMode ? 'Edit Items / Customer' : 'Change Bill'}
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

              {/* Already Fully Returned Lock Banner */}
              {!isManualReturnMode && selectedSaleReturnStatus?.isBillFullyReturned && (
                <div className="p-3.5 bg-slate-100 border border-slate-300 rounded-xl flex items-start gap-3 text-xs text-slate-800">
                  <Lock className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-bold text-sm">All Items Already Returned — Bill Locked</div>
                    <p className="text-xs text-slate-600">
                      All purchased quantities on Bill #{selectedSale!.invoiceNumber} have already been returned across branch records. Duplicate returns on already-returned items are blocked.
                    </p>
                  </div>
                </div>
              )}

              {/* Cross-Branch Alert Banner */}
              {!isManualReturnMode && selectedSale?.locationId && selectedSale.locationId !== currentLocation.id && (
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

              {/* Mode Toggle: Cash Refund vs Product Exchange vs Credit Adjustment vs Deferred Voucher */}
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                  Choose Customer Preference
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
                      setMode('deferred_voucher');
                      setSettlementMethod('store_credit');
                      setFormError(null);
                    }}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      mode === 'deferred_voucher'
                        ? 'border-amber-500 bg-amber-50/60 text-amber-950 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-sm mb-1">
                      <Barcode className="w-4 h-4 text-amber-600" />
                      <span>Return Credit Voucher</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Take goods back now without cash refund or exchange. Issue a scannable barcode voucher usable at any branch.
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
                      Give customer cash back (checked against {currentLocation.name} drawer cash: {currency} {drawerCashAvailable.toFixed(2)}).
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
                      Customer selects replacement items from {currentLocation.name} stock. System calculates price difference.
                    </p>
                  </button>
                </div>
              </div>

              {/* Step 1: Returned Items Selection / Review */}
              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  {isManualReturnMode
                    ? '1. Manual Return Items & Agreed Refund Rates'
                    : '1. Select Items & Quantities to Return (Discount-Adjusted Pricing)'}
                </h4>
                {isManualReturnMode ? (
                  <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                    {manualReturnLines.map((line) => (
                      <div key={line.fabricId} className="p-3 flex items-center justify-between gap-3 bg-amber-50/40 text-xs">
                        <div className="flex-1">
                          <p className="text-sm font-bold text-slate-900">{line.fabricName}</p>
                          <p className="text-slate-500 font-mono">
                            SKU: {line.fabricCode || '-'} • Qty: {line.quantity} {line.unit} × {currency} {line.unitPrice.toFixed(2)}
                          </p>
                        </div>
                        <div className="text-right font-mono font-bold text-sm text-slate-900">
                          {currency} {(line.quantity * line.unitPrice).toFixed(2)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                    {(selectedSale?.items || []).map((item, idx) => {
                      const lineStat = selectedSaleReturnStatus?.lineStatuses[idx];
                      const alreadyReturnedQty = lineStat ? lineStat.alreadyReturnedQty : 0;
                      const maxReturnableQty = lineStat ? lineStat.remainingReturnableQty : Number(item.quantity || 0);
                      const isLocked = maxReturnableQty <= 0.001;
                      const unitLabel = item.fabric?.unit || 'm';
                      const stepVal = unitLabel === 'pieces' ? 1 : 0.5;
                      const returnQty = isLocked ? 0 : Math.min(maxReturnableQty, returnQtys[idx] || 0);
                      const isReturned = returnQty > 0;
                      const breakdown = saleItemBreakdowns[idx] || computeSaleItemNetReturnPricing(selectedSale!, item);
                      const hasDiscount = breakdown.totalDiscountApplied > 0.005;

                      return (
                        <div
                          key={idx}
                          className={`p-3 flex items-center justify-between gap-3 ${
                            isLocked
                              ? 'bg-slate-50 opacity-75'
                              : isReturned
                              ? 'bg-amber-50/40'
                              : 'bg-white'
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-bold text-slate-900">{item.fabric?.name || 'Fabric'}</p>
                              {(item.selectedVariantColor || item.selectedVariantSize) && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  {[item.selectedVariantColor, item.selectedVariantSize].filter(Boolean).join(' / ')}
                                </span>
                              )}
                              {isLocked && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700 uppercase inline-flex items-center gap-1">
                                  <Lock className="w-2.5 h-2.5" />
                                  Already Returned
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap mt-0.5">
                              <span className="tabular-nums">
                                Code: {item.fabric?.code || '-'} • Purchased: {item.quantity}{unitLabel}
                              </span>
                              {alreadyReturnedQty > 0 && (
                                <span className="font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200 tabular-nums">
                                  Returned: {alreadyReturnedQty}{unitLabel}
                                </span>
                              )}
                              <span className={`font-bold tabular-nums ${isLocked ? 'text-rose-700' : 'text-emerald-700'}`}>
                                Remaining: {maxReturnableQty}{unitLabel}
                              </span>
                              {hasDiscount ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="line-through text-slate-400">
                                    {currency} {breakdown.originalUnitPrice.toFixed(2)}
                                  </span>
                                  <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                    After Disc: {currency} {breakdown.netUnitPrice.toFixed(2)}/{unitLabel}
                                  </span>
                                </span>
                              ) : (
                                <span className="font-mono font-semibold text-slate-700">
                                  @ {currency} {breakdown.netUnitPrice.toFixed(2)}/{unitLabel}
                                </span>
                              )}
                            </div>
                            {lineStat && lineStat.historyRefs.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {lineStat.historyRefs.map((hr, hIdx) => (
                                  <span
                                    key={hIdx}
                                    className="text-[10px] font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200"
                                  >
                                    {hr.typeLabel} ({hr.quantity}{unitLabel} @ {hr.branchName})
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
                              <button
                                type="button"
                                disabled={isLocked}
                                onClick={() =>
                                  setReturnQtys((prev) => ({
                                    ...prev,
                                    [idx]: Math.max(0, parseFloat(((prev[idx] || 0) - stepVal).toFixed(2))),
                                  }))
                                }
                                className="px-2.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 font-bold"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                step={unitLabel === 'pieces' ? '1' : '0.1'}
                                min="0"
                                max={maxReturnableQty}
                                disabled={isLocked}
                                value={returnQty ?? 0}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  setReturnQtys((prev) => ({
                                    ...prev,
                                    [idx]: Math.min(maxReturnableQty, Math.max(0, val)),
                                  }));
                                }}
                                className="w-16 text-center font-bold text-sm border-x border-slate-200 py-1 focus:outline-none disabled:bg-slate-100 tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={isLocked}
                                onClick={() =>
                                  setReturnQtys((prev) => ({
                                    ...prev,
                                    [idx]: Math.min(
                                      maxReturnableQty,
                                      parseFloat(((prev[idx] || 0) + stepVal).toFixed(2))
                                    ),
                                  }))
                                }
                                className="px-2.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 font-bold"
                              >
                                +
                              </button>
                            </div>

                            <div className="w-24 text-right">
                              <span className="text-xs text-slate-400 block">Refund Val:</span>
                              <span className="text-sm font-bold text-slate-800 font-mono tabular-nums">
                                {currency} {(returnQty * breakdown.netUnitPrice).toFixed(2)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="mt-2 flex justify-between text-xs text-slate-600 font-medium px-1">
                  <span>Total Net Value of Returned Goods:</span>
                  <span className="font-bold text-sm text-slate-900">{currency} {totalRefundValue.toFixed(2)}</span>
                </div>
              </div>

              {/* Step 2: Product Exchange Selection (Only if Exchange chosen) */}
              {mode === 'exchange' && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    2. Select Replacement Items from {currentLocation.name} Stock
                  </h4>

                  {/* Add replacement fabric search */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={exchangeSearch}
                      onChange={(e) => setExchangeSearch(e.target.value)}
                      placeholder={`Search replacement items in stock at ${currentLocation.name}...`}
                      className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-xl text-sm focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  {exchangeSearch.trim() && (
                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white shadow-sm">
                      {fabrics
                        .filter((f) => {
                          const bStock = getFabricBranchStock(f, currentLocation.id);
                          if (bStock <= 0) return false;
                          const exQ = exchangeSearch.toLowerCase();
                          return (
                            (f.name && f.name.toLowerCase().includes(exQ)) ||
                            (f.code && f.code.toLowerCase().includes(exQ)) ||
                            (f.barcode && f.barcode.toLowerCase().includes(exQ))
                          );
                        })
                        .slice(0, 6)
                        .map((f) => {
                          const bStock = getFabricBranchStock(f, currentLocation.id);
                          return (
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
                                  ({f.code} • In Stock: {formatUnitQuantity(bStock, f.unit, { short: true })})
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-sky-800">{currency} {Number(f.retailPrice || 0).toFixed(2)}/{f.unit}</span>
                                <span className="px-2 py-0.5 bg-sky-600 text-white rounded font-bold">+ Add</span>
                              </div>
                            </div>
                          );
                        })}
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
                        Store Refunds Customer: -{currency} {Math.abs(differenceAmount).toFixed(2)} ({settlementMethod === 'store_credit' ? 'Credit Adjustment' : settlementMethod === 'card' ? 'via Card Refund' : settlementMethod === 'upi' ? 'via UPI Refund' : 'from Daily Cash'})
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
                    {mode === 'deferred_voucher'
                      ? `Issue Return Credit Voucher Barcode (${currency} ${totalRefundValue.toFixed(2)})`
                      : mode === 'credit_adjustment'
                      ? `Confirm Credit Note Adjustment (${currency} ${totalRefundValue.toFixed(2)})`
                      : mode === 'cash_refund'
                      ? `Confirm Cash Refund (${currency} ${totalRefundValue.toFixed(2)})`
                      : `Complete Product Exchange (${differenceAmount >= 0 ? '+' : ''}${currency} ${differenceAmount.toFixed(2)})`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {step === 'success' && issuedVoucher && (
            <div className="py-6 text-center space-y-4 max-w-lg mx-auto">
              <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-700 mx-auto flex items-center justify-center">
                <Barcode className="w-9 h-9" />
              </div>

              <div>
                <h3 className="text-xl font-bold text-slate-900">Return Credit Voucher Issued</h3>
                <p className="text-lg font-mono font-extrabold text-indigo-700 mt-1 tracking-wide">
                  {issuedVoucher.voucherNumber}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Returned items restocked at <strong>{issuedVoucher.originLocationName}</strong>. Cash drawer untouched.
                  Valid across all branches at any time.
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-left text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Origin Branch:</span>
                  <span className="font-semibold text-slate-900">{issuedVoucher.originLocationName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Original Invoice:</span>
                  <span className="font-mono font-bold text-slate-900">{issuedVoucher.originalInvoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer:</span>
                  <span className="font-semibold text-slate-900">{issuedVoucher.customerName}</span>
                </div>
                <div className="border-t border-slate-200/70 pt-2 space-y-1">
                  <span className="text-slate-500 font-semibold block">Returned Goods Recorded:</span>
                  {issuedVoucher.returnedItems.map((item, idx) => (
                    <div key={idx} className="flex justify-between text-slate-800">
                      <span>
                        {item.fabricName}
                        {item.variantColor || item.variantSize ? ` (${[item.variantColor, item.variantSize].filter(Boolean).join(' / ')})` : ''}
                        {' '}× {item.quantity}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {currency} {Number(item.refundSubtotal ?? (item as any).refundAmount ?? 0).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-sm text-indigo-900">
                  <span>Available Credit Value:</span>
                  <span className="font-mono tabular-nums">
                    {currency} {issuedVoucher.remainingBalance.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const html = generateReturnVoucherSlipHtml(issuedVoucher, storeSettings, currentLocation);
                    printHtmlDocument(html, `Return Voucher ${issuedVoucher.voucherNumber}`);
                    setSlipPrinted(true);
                  }}
                  className={`px-4 py-2 border rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    slipPrinted
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : 'border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800'
                  }`}
                >
                  <Printer className={`w-4 h-4 ${slipPrinted ? 'text-emerald-600' : 'text-indigo-700'}`} />
                  <span>{slipPrinted ? 'Voucher Dispatched to Printer!' : 'Print Return Barcode Slip'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Done &amp; Close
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
