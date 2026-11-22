import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { SaleTransaction, FabricItem, ReturnVoucher, ReturnVoucherItem } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  computeSaleItemNetReturnPricing,
  computeSaleReturnStatus,
  parseBranchInvoiceNumber,
  validateBillReturnQuantities,
  validateManualReturnEligibility,
} from '../../utils/returnPriceUtils';
import { generateReturnVoucherSlipHtml } from '../../utils/printDocumentGenerators';
import { printHtmlDocument } from '../../utils/printReceipt';
import {
  RotateCcw,
  Search,
  X,
  FileText,
  User,
  Minus,
  Plus,
  ArrowDownLeft,
  AlertCircle,
  Tag,
  Building2,
  UserCheck,
  Barcode,
  Printer,
  CheckCircle2,
  Lock,
} from 'lucide-react';

interface ReturnProductFromBillModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProductTakenToReceipt: (
    fabricName: string,
    qty: number,
    deductedAmount: number,
    invoiceNum: string,
    saleInfo?: {
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      isCreditSale: boolean;
    }
  ) => void;
  prefillInvoiceNumber?: string;
}

export const ReturnProductFromBillModal: React.FC<ReturnProductFromBillModalProps> = ({
  isOpen,
  onClose,
  onProductTakenToReceipt,
  prefillInvoiceNumber,
}) => {
  const {
    sales,
    allSales,
    returns,
    allReturns,
    returnVouchers,
    vendorReturns,
    inwardPurchaseOrders,
    goodsReceivedNotes,
    purchaseOrders,
    supplierTransactions,
    cart,
    fabrics,
    allFabrics,
    customers,
    suppliers,
    addReturnItemToCart,
    storeSettings,
    locations,
    currentLocation,
    operationalLocation,
    issueReturnVoucher,
    currentUser,
    currentUserId,
    addActivityLog,
  } = useApp();

  const activeBranch = operationalLocation || currentLocation;
  const currency = getCurrencySymbol(storeSettings);
  const crossBranchSales = allSales && allSales.length > 0 ? allSales : sales;
  const crossBranchReturns = allReturns && allReturns.length > 0 ? allReturns : returns;

  const [issuedVoucher, setIssuedVoucher] = useState<ReturnVoucher | null>(null);
  const [voucherPrinted, setVoucherPrinted] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [lookupMode, setLookupMode] = useState<'branch_bill' | 'manual' | 'multi_branch'>('branch_bill');
  const [searchQuery, setSearchQuery] = useState(prefillInvoiceNumber || '');
  const [selectedSale, setSelectedSale] = useState<SaleTransaction | null>(null);

  // Multi-branch bill verification state
  const [multiBranchBillInput, setMultiBranchBillInput] = useState('');
  const [multiBranchError, setMultiBranchError] = useState<string | null>(null);

  // Manual Return (No Bill) state
  const [manualProductQuery, setManualProductQuery] = useState('');
  const [manualCustomerQuery, setManualCustomerQuery] = useState('');
  const [manualSelectedCustomer, setManualSelectedCustomer] = useState<{
    id?: string;
    name: string;
    phone?: string;
  } | null>(null);
  const [manualCustomQtys, setManualCustomQtys] = useState<Record<string, number>>({});
  const [manualCustomPrices, setManualCustomPrices] = useState<Record<string, number>>({});
  const [manualCustomReasons, setManualCustomReasons] = useState<Record<string, string>>({});

  // Per-item return configuration within the selected sale: item index -> { qty: number, reason: string }
  const [returnConfigs, setReturnConfigs] = useState<Record<number, { qty: number; reason: string }>>({});

  const searchableFabrics = allFabrics && allFabrics.length > 0 ? allFabrics : fabrics;

  // Branch-isolated past bills for quick return from POS receipt
  const branchSales = useMemo(() => {
    return sales.filter((s) => !s.locationId || s.locationId === activeBranch.id);
  }, [sales, activeBranch.id]);

  // Filter sales based on user search query
  const filteredSales = useMemo(() => {
    if (!searchQuery.trim()) {
      return [...branchSales]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 8);
    }
    const q = searchQuery.toLowerCase().trim().replace(/^#/, '');
    return branchSales.filter(
      (s) =>
        (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(q)) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.customerPhone && s.customerPhone.includes(q))
    );
  }, [branchSales, searchQuery]);

  // Manual product search across barcode, code, name, color
  const manualMatchedProducts = useMemo(() => {
    const q = manualProductQuery.trim().toLowerCase();
    if (!q) return searchableFabrics.slice(0, 10);
    return searchableFabrics
      .filter(
        (f) =>
          (f.barcode && f.barcode.toLowerCase().includes(q)) ||
          (f.code && f.code.toLowerCase().includes(q)) ||
          (f.name && f.name.toLowerCase().includes(q)) ||
          (f.color && f.color.toLowerCase().includes(q))
      )
      .slice(0, 16);
  }, [searchableFabrics, manualProductQuery]);

  // Unified customer + Vendor(Customer-category) directory for Manual Return lookup
  const manualCustomerDirectory = useMemo(() => {
    const map = new Map<string, { id?: string; name: string; phone?: string; source: string }>();
    customers.forEach((c) => {
      const key = (c.phone || '').replace(/\D/g, '') || c.id;
      map.set(key, {
        id: c.id,
        name: c.name,
        phone: c.phone,
        source: 'Customer Loyalty',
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
            source: 'Vendor Customer',
          });
        }
      });
    const list = Array.from(map.values());
    const q = manualCustomerQuery.trim().toLowerCase();
    if (!q) return [];
    return list
      .filter(
        (c) =>
          (c.name && c.name.toLowerCase().includes(q)) ||
          (c.phone && c.phone.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [customers, suppliers, manualCustomerQuery]);

  const selectedSaleReturnStatus = useMemo(() => {
    if (!selectedSale) return null;
    return computeSaleReturnStatus({
      sale: selectedSale,
      allSales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      locations,
      pendingCartItems: cart,
    });
  }, [selectedSale, crossBranchSales, crossBranchReturns, returnVouchers, locations, cart]);

  // Select a bill
  const handleSelectSale = (sale: SaleTransaction) => {
    setSelectedSale(sale);
    setActionError(null);
    const statusSummary = computeSaleReturnStatus({
      sale,
      allSales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      locations,
      pendingCartItems: cart,
    });
    const initialConfigs: Record<number, { qty: number; reason: string }> = {};
    (sale.items || []).forEach((it, idx) => {
      const lineStat = statusSummary.lineStatuses[idx];
      const remaining = lineStat ? lineStat.effectiveRemainingQty : Math.max(0, Number(it.quantity || 0));
      const defaultQty = remaining > 0.001 ? Math.min(remaining, 1) : 0;
      initialConfigs[idx] = {
        qty: defaultQty,
        reason: 'Customer Return / Changed Mind',
      };
    });
    setReturnConfigs(initialConfigs);
  };

  // Explicit multi-branch verification by exact bill number (branchcodeyymmddxxx)
  const handleVerifyMultiBranchBill = (e: React.FormEvent) => {
    e.preventDefault();
    setMultiBranchError(null);
    const parsed = parseBranchInvoiceNumber(multiBranchBillInput, locations);
    if (!parsed.valid || !parsed.normalized) {
      setMultiBranchError(
        parsed.error ||
          'Enter the full branch bill number in format branchcodeyymmddxxx (e.g. CMB261113001).'
      );
      return;
    }

    const pool = allSales && allSales.length > 0 ? allSales : sales;
    const matched = pool.find(
      (s) => (s.invoiceNumber || '').trim().toUpperCase() === parsed.normalized
    );

    if (!matched) {
      setMultiBranchError(
        `Bill #${parsed.normalized} was not found across branches. Please verify the exact invoice number.`
      );
      return;
    }

    handleSelectSale(matched);
  };

  // Update return qty for a specific item (clamped to remaining returnable quantity)
  const handleQtyChange = (idx: number, newQty: number, maxQty: number) => {
    setActionError(null);
    if (maxQty <= 0.001) {
      setReturnConfigs((prev) => ({
        ...prev,
        [idx]: {
          ...prev[idx],
          qty: 0,
        },
      }));
      return;
    }
    const minFloor = Math.min(0.25, maxQty);
    const clamped = Math.max(minFloor, Math.min(maxQty, parseFloat(newQty.toFixed(2))));
    setReturnConfigs((prev) => ({
      ...prev,
      [idx]: {
        ...prev[idx],
        qty: clamped,
      },
    }));
  };

  // Update return reason
  const handleReasonChange = (idx: number, reason: string) => {
    setReturnConfigs((prev) => ({
      ...prev,
      [idx]: {
        ...prev[idx],
        reason,
      },
    }));
  };

  // Calculate total deduction across all returnable configured items in this bill (after all discounts)
  const totalConfiguredDeduction = useMemo(() => {
    if (!selectedSale || !selectedSale.items) return 0;
    return Number(
      selectedSale.items
        .reduce((sum, item, idx) => {
          const lineStat = selectedSaleReturnStatus?.lineStatuses[idx];
          const remaining = lineStat ? lineStat.effectiveRemainingQty : Number(item.quantity || 0);
          if (remaining <= 0.001) return sum;
          const cfg = returnConfigs[idx];
          const rawQty = cfg ? cfg.qty : Math.min(remaining, 1);
          const qty = Math.max(0, Math.min(remaining, rawQty));
          const pricing = computeSaleItemNetReturnPricing(selectedSale, item);
          return sum + qty * pricing.netUnitPrice;
        }, 0)
        .toFixed(2)
    );
  }, [selectedSale, selectedSaleReturnStatus, returnConfigs]);

  // Add the single return item into POS receipt/cart using net paid rate after discounts
  const handleTakeItemToReceipt = (itemIndex: number) => {
    if (!selectedSale) return;
    const cartItem = selectedSale.items[itemIndex];
    if (!cartItem) return;

    const lineStat = selectedSaleReturnStatus?.lineStatuses[itemIndex];
    const effectiveRemaining = lineStat ? lineStat.effectiveRemainingQty : Number(cartItem.quantity || 0);
    if (effectiveRemaining <= 0.001) {
      setActionError(
        `"${cartItem.fabric?.name || 'Product'}" on Bill #${selectedSale.invoiceNumber} has already been returned (or is already in your active cart).`
      );
      return;
    }

    const rawConfig = returnConfigs[itemIndex] || {
      qty: Math.min(effectiveRemaining, 1),
      reason: 'Customer Return',
    };
    const safeQty = Math.min(effectiveRemaining, Math.max(0, Number(rawConfig.qty || 0)));
    if (safeQty <= 0) {
      setActionError('Please enter a return quantity greater than 0.');
      return;
    }

    const validation = validateBillReturnQuantities({
      sale: selectedSale,
      requestedItems: [
        {
          fabricId: cartItem.fabric?.id || (cartItem as any).fabricId || '',
          fabricCode: cartItem.fabric?.code || (cartItem as any).code || '',
          fabricName: cartItem.fabric?.name || (cartItem as any).name || '',
          variantId: cartItem.selectedVariantId,
          quantity: safeQty,
        },
      ],
      allSales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      locations,
    });
    if (!validation.valid) {
      setActionError(validation.error || 'Duplicate return blocked.');
      return;
    }

    const pricing = computeSaleItemNetReturnPricing(selectedSale, cartItem);
    const netUnitPrice = pricing.netUnitPrice;

    const targetFabric: FabricItem =
      cartItem.fabric ||
      searchableFabrics.find(
        (f) =>
          f.id === (cartItem as any).fabricId ||
          ((cartItem as any).code && f.code === (cartItem as any).code)
      ) || {
        id: (cartItem as any).fabricId || `ret_${Date.now()}`,
        name: (cartItem as any).name || (cartItem as any).fabric?.name || 'Returned Product',
        code: (cartItem as any).code || 'RET-01',
        category: 'Fabrics',
        unit: 'meters',
        costPrice: netUnitPrice * 0.7,
        retailPrice: netUnitPrice,
        stockByLocation: {},
        minStockAlert: 5,
        barcode: `RET-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };

    const deductedAmount = Number((safeQty * netUnitPrice).toFixed(2));
    const originLoc = locations.find((l) => l.id === selectedSale.locationId);
    const originLocName = originLoc?.name || selectedSale.locationId || 'Origin Branch';

    addReturnItemToCart(
      targetFabric,
      safeQty,
      netUnitPrice,
      selectedSale.invoiceNumber,
      rawConfig.reason,
      selectedSale.locationId,
      originLocName,
      cartItem.selectedVariantId
        ? {
            id: cartItem.selectedVariantId,
            color: cartItem.selectedVariantColor,
            size: cartItem.selectedVariantSize,
          }
        : undefined
    );

    onProductTakenToReceipt(
      targetFabric.name,
      safeQty,
      deductedAmount,
      selectedSale.invoiceNumber,
      {
        customerId: selectedSale.customerId,
        customerName: selectedSale.customerName,
        customerPhone: selectedSale.customerPhone,
        isCreditSale:
          selectedSale.paymentStatus === 'credit' ||
          (selectedSale.payments?.creditHandExchange || 0) > 0,
      }
    );

    onClose();
  };

  // Add all remaining returnable items in this bill into the POS receipt/cart using post-discount net paid rates
  const handleTakeAllItemsToReceipt = () => {
    if (!selectedSale || !selectedSale.items) return;
    let totalDeducted = 0;
    let addedLinesCount = 0;
    const originLoc = locations.find((l) => l.id === selectedSale.locationId);
    const originLocName = originLoc?.name || selectedSale.locationId || 'Origin Branch';

    const itemsToReturn: Array<{
      cartItem: typeof selectedSale.items[number];
      safeQty: number;
      reason: string;
    }> = [];

    selectedSale.items.forEach((cartItem, idx) => {
      const lineStat = selectedSaleReturnStatus?.lineStatuses[idx];
      const effectiveRemaining = lineStat ? lineStat.effectiveRemainingQty : Number(cartItem.quantity || 0);
      if (effectiveRemaining <= 0.001) return;
      const cfg = returnConfigs[idx] || {
        qty: Math.min(effectiveRemaining, 1),
        reason: 'Customer Return / Changed Mind',
      };
      const safeQty = Math.min(effectiveRemaining, Math.max(0, Number(cfg.qty || 0)));
      if (safeQty <= 0.001) return;
      itemsToReturn.push({ cartItem, safeQty, reason: cfg.reason });
    });

    if (itemsToReturn.length === 0) {
      setActionError('No remaining unreturned items left on this bill.');
      return;
    }

    const validation = validateBillReturnQuantities({
      sale: selectedSale,
      requestedItems: itemsToReturn.map(({ cartItem, safeQty }) => ({
        fabricId: cartItem.fabric?.id || (cartItem as any).fabricId || '',
        fabricCode: cartItem.fabric?.code || (cartItem as any).code || '',
        fabricName: cartItem.fabric?.name || (cartItem as any).name || '',
        variantId: cartItem.selectedVariantId,
        quantity: safeQty,
      })),
      allSales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      locations,
    });
    if (!validation.valid) {
      setActionError(validation.error || 'Duplicate return blocked.');
      return;
    }

    itemsToReturn.forEach(({ cartItem, safeQty, reason }, idx) => {
      const pricing = computeSaleItemNetReturnPricing(selectedSale, cartItem);
      const netUnitPrice = pricing.netUnitPrice;
      const targetFabric: FabricItem =
        cartItem.fabric ||
        searchableFabrics.find(
          (f) =>
            f.id === (cartItem as any).fabricId ||
            ((cartItem as any).code && f.code === (cartItem as any).code)
        ) || {
          id: (cartItem as any).fabricId || `ret_${Date.now()}_${idx}`,
          name: (cartItem as any).name || (cartItem as any).fabric?.name || 'Returned Product',
          code: (cartItem as any).code || 'RET-01',
          category: 'Fabrics',
          unit: 'meters',
          costPrice: netUnitPrice * 0.7,
          retailPrice: netUnitPrice,
          stockByLocation: {},
          minStockAlert: 5,
          barcode: `RET-${Date.now()}-${idx}`,
          createdAt: new Date().toISOString(),
        };
      const deductedAmount = Number((safeQty * netUnitPrice).toFixed(2));
      totalDeducted += deductedAmount;
      addedLinesCount += 1;
      addReturnItemToCart(
        targetFabric,
        safeQty,
        netUnitPrice,
        selectedSale.invoiceNumber,
        reason,
        selectedSale.locationId,
        originLocName,
        cartItem.selectedVariantId
          ? {
              id: cartItem.selectedVariantId,
              color: cartItem.selectedVariantColor,
              size: cartItem.selectedVariantSize,
            }
          : undefined
      );
    });

    onProductTakenToReceipt(
      `${addedLinesCount} item(s) from Bill #${selectedSale.invoiceNumber}`,
      addedLinesCount,
      Number(totalDeducted.toFixed(2)),
      selectedSale.invoiceNumber,
      {
        customerId: selectedSale.customerId,
        customerName: selectedSale.customerName,
        customerPhone: selectedSale.customerPhone,
        isCreditSale:
          selectedSale.paymentStatus === 'credit' ||
          (selectedSale.payments?.creditHandExchange || 0) > 0,
      }
    );
    onClose();
  };

  // Manual (No Bill) Return: Add searched product with shopkeeper-verified unit price straight onto POS receipt
  const handleTakeManualProductToReceipt = (fabric: FabricItem) => {
    setActionError(null);
    const qty = Math.max(0.25, Number(manualCustomQtys[fabric.id] ?? 1));
    const unitRate = Math.max(
      0,
      Number(manualCustomPrices[fabric.id] ?? fabric.retailPrice ?? 0)
    );
    const reason =
      manualCustomReasons[fabric.id] || 'Manual Return (Lost Bill / Price Verified)';

    const validation = validateManualReturnEligibility({
      fabric,
      requestedQuantity: qty,
      fabrics: searchableFabrics,
      sales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      vendorReturns,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      purchaseOrders,
      supplierTransactions,
      pendingCartItems: cart,
      locations,
    });

    if (!validation.valid) {
      const msg =
        validation.error ||
        `Blocked false manual return for "${fabric.name}" (${qty} requested).`;
      setActionError(msg);
      addActivityLog({
        actionType: 'false_return_attempt',
        summary: `Blocked manual return: ${fabric.name} (${qty} ${fabric.unit || 'u'})`.slice(0, 190),
        details: msg,
        referenceId: fabric.barcode || fabric.code || fabric.id,
        operatorId: currentUserId || 'staff',
        operatorName: currentUser?.name || 'Cashier',
        locationId: activeBranch.id,
        severity: 'critical',
        alertCategory: 'false_return',
        metadata: {
          fabricId: fabric.id,
          fabricCode: fabric.code,
          barcode: fabric.barcode,
          requestedQty: qty,
          totalSoldQty: validation.stats.totalSoldQty,
          effectiveTotalArrivedQty: validation.stats.effectiveTotalArrivedQty,
          currentTotalStock: validation.stats.currentTotalStock,
          totalAlreadyReturnedQty: validation.stats.totalAlreadyReturnedQty,
          anomalyReason: validation.anomalyReason,
          source: 'manual_return_receipt',
        },
      });
      return;
    }

    const manualRef = `MANUAL-${Date.now().toString().slice(-6)}`;
    const deductedAmount = Number((qty * unitRate).toFixed(2));

    addReturnItemToCart(
      fabric,
      qty,
      unitRate,
      manualRef,
      reason,
      activeBranch.id,
      activeBranch.name
    );

    onProductTakenToReceipt(
      fabric.name,
      qty,
      deductedAmount,
      manualRef,
      manualSelectedCustomer
        ? {
            customerId: manualSelectedCustomer.id,
            customerName: manualSelectedCustomer.name,
            customerPhone: manualSelectedCustomer.phone,
            isCreditSale: false,
          }
        : undefined
    );

    onClose();
  };

  // Issue Return Credit Voucher directly (takes returned stock back now, gives customer scannable voucher barcode instead of refund)
  const handleIssueVoucherForBillItems = (singleItemIdx?: number) => {
    if (!selectedSale || !selectedSale.items) return;
    setActionError(null);
    const indices =
      singleItemIdx !== undefined
        ? [singleItemIdx]
        : selectedSale.items.map((_, idx) => idx);

    const voucherItems: ReturnVoucherItem[] = [];
    const reasons: string[] = [];

    indices.forEach((idx) => {
      const cartItem = selectedSale.items[idx];
      if (!cartItem) return;
      const lineStat = selectedSaleReturnStatus?.lineStatuses[idx];
      const remaining = lineStat ? lineStat.effectiveRemainingQty : Number(cartItem.quantity || 0);
      if (remaining <= 0.001) return;

      const cfg = returnConfigs[idx] || {
        qty: Math.min(remaining, 1),
        reason: 'Customer Return / Deferred Credit Voucher',
      };
      const qty = Math.min(remaining, Math.max(0, Number(cfg.qty || 0)));
      if (qty <= 0.001) return;

      const pricing = computeSaleItemNetReturnPricing(selectedSale, cartItem);
      const netUnitPrice = pricing.netUnitPrice;
      const matchedFab =
        cartItem.fabric ||
        searchableFabrics.find(
          (f) =>
            f.id === (cartItem as any).fabricId ||
            ((cartItem as any).code && f.code === (cartItem as any).code)
        );
      const subtotal = Number((qty * netUnitPrice).toFixed(2));
      if (subtotal <= 0) return;

      reasons.push(cfg.reason);
      voucherItems.push({
        fabricId: matchedFab?.id || (cartItem as any).fabricId || `ret_${Date.now()}_${idx}`,
        fabricName: matchedFab?.name || (cartItem as any).name || 'Returned Product',
        fabricCode: matchedFab?.code || (cartItem as any).code || 'RET',
        quantity: qty,
        unit: matchedFab?.unit || 'meters',
        unitPrice: netUnitPrice,
        refundSubtotal: subtotal,
        variantId: cartItem.selectedVariantId,
        variantColor: cartItem.selectedVariantColor,
        variantSize: cartItem.selectedVariantSize,
      });
    });

    if (voucherItems.length === 0) {
      setActionError('No remaining returnable items selected to issue a voucher.');
      return;
    }

    const validation = validateBillReturnQuantities({
      sale: selectedSale,
      requestedItems: voucherItems.map((vi) => ({
        fabricId: vi.fabricId,
        fabricCode: vi.fabricCode,
        fabricName: vi.fabricName,
        variantId: vi.variantId,
        quantity: vi.quantity,
      })),
      allSales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      locations,
    });
    if (!validation.valid) {
      setActionError(validation.error || 'Duplicate return blocked for this invoice.');
      return;
    }

    const voucher = issueReturnVoucher({
      originalSaleId: selectedSale.id,
      originalInvoiceNumber: selectedSale.invoiceNumber,
      isManualReturn: false,
      customerId: selectedSale.customerId,
      customerName: selectedSale.customerName || 'Walk-in Customer',
      customerPhone: selectedSale.customerPhone,
      reason: reasons[0] || 'Deferred Store Credit Voucher',
      returnedItems: voucherItems,
      processedBy: currentUser?.name || 'Cashier',
    });

    if (!voucher) {
      setActionError('This item or quantity has already been returned across branch records.');
      return;
    }

    setVoucherPrinted(false);
    setIssuedVoucher(voucher);
  };

  const handleIssueVoucherForManualProduct = (fabric: FabricItem) => {
    setActionError(null);
    const qty = Math.max(0.25, Number(manualCustomQtys[fabric.id] ?? 1));
    const unitRate = Math.max(0, Number(manualCustomPrices[fabric.id] ?? fabric.retailPrice ?? 0));
    const reason = manualCustomReasons[fabric.id] || 'Manual Return (Lost Bill / Credit Voucher)';
    const subtotal = Number((qty * unitRate).toFixed(2));
    if (subtotal <= 0) return;

    const validation = validateManualReturnEligibility({
      fabric,
      requestedQuantity: qty,
      fabrics: searchableFabrics,
      sales: crossBranchSales,
      returns: crossBranchReturns,
      returnVouchers,
      vendorReturns,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      purchaseOrders,
      supplierTransactions,
      pendingCartItems: cart,
      locations,
    });

    if (!validation.valid) {
      const msg =
        validation.error ||
        `Blocked false manual return voucher for "${fabric.name}" (${qty} requested).`;
      setActionError(msg);
      addActivityLog({
        actionType: 'false_return_attempt',
        summary: `Blocked manual voucher: ${fabric.name} (${qty} ${fabric.unit || 'u'})`.slice(0, 190),
        details: msg,
        referenceId: fabric.barcode || fabric.code || fabric.id,
        operatorId: currentUserId || 'staff',
        operatorName: currentUser?.name || 'Cashier',
        locationId: activeBranch.id,
        severity: 'critical',
        alertCategory: 'false_return',
        metadata: {
          fabricId: fabric.id,
          fabricCode: fabric.code,
          barcode: fabric.barcode,
          requestedQty: qty,
          totalSoldQty: validation.stats.totalSoldQty,
          effectiveTotalArrivedQty: validation.stats.effectiveTotalArrivedQty,
          currentTotalStock: validation.stats.currentTotalStock,
          totalAlreadyReturnedQty: validation.stats.totalAlreadyReturnedQty,
          anomalyReason: validation.anomalyReason,
          source: 'manual_return_voucher',
        },
      });
      return;
    }

    const voucher = issueReturnVoucher({
      isManualReturn: true,
      originalInvoiceNumber: 'MANUAL-NO-BILL',
      customerId: manualSelectedCustomer?.id,
      customerName: manualSelectedCustomer?.name || 'Walk-in Customer',
      customerPhone: manualSelectedCustomer?.phone,
      reason,
      returnedItems: [
        {
          fabricId: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code || '',
          quantity: qty,
          unit: fabric.unit || 'meters',
          unitPrice: unitRate,
          refundSubtotal: subtotal,
        },
      ],
      processedBy: currentUser?.name || 'Cashier',
    });

    if (!voucher) {
      setActionError('Unable to issue return voucher. Verify return eligibility and value > 0.');
      return;
    }

    setVoucherPrinted(false);
    setIssuedVoucher(voucher);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Return Product from Bill or Manual Return"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-amber-600 via-amber-500 to-orange-500 p-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center text-white">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <span>Return Product</span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-white/25 text-white">
                  Deduct from Receipt
                </span>
              </h2>
              <p className="text-xs text-amber-100">
                Return via branch bill, manual search (when bill is lost), or multi-branch bill number.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              setIssuedVoucher(null);
              onClose();
            }}
            className="p-1.5 rounded-lg hover:bg-white/20 text-white transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher Bar (hidden while viewing issued voucher slip) */}
        {!issuedVoucher && (
        <div className="px-4 pt-3 pb-2 bg-slate-50 border-b border-slate-200 grid grid-cols-3 gap-2 shrink-0 text-xs">
          <button
            type="button"
            onClick={() => {
              setLookupMode('branch_bill');
              setSelectedSale(null);
            }}
            className={`py-2 px-2.5 rounded-xl font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
              lookupMode === 'branch_bill'
                ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>From Branch Bill</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLookupMode('manual');
              setSelectedSale(null);
            }}
            className={`py-2 px-2.5 rounded-xl font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
              lookupMode === 'manual'
                ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Manual Return (No Bill)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLookupMode('multi_branch');
              setSelectedSale(null);
              setMultiBranchError(null);
            }}
            className={`py-2 px-2.5 rounded-xl font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
              lookupMode === 'multi_branch'
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Multi-Branch Bill</span>
          </button>
        </div>
        )}

        {/* Content Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {/* ISSUED RETURN CREDIT VOUCHER CONFIRMATION VIEW */}
          {issuedVoucher && (
            <div className="py-4 text-center space-y-4 max-w-lg mx-auto">
              <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-700 mx-auto flex items-center justify-center">
                <Barcode className="w-8 h-8" />
              </div>

              <div>
                <div className="inline-flex items-center gap-1.5 text-emerald-700 font-bold text-xs mb-1">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Goods Restocked at {issuedVoucher.originLocationName}</span>
                </div>
                <h3 className="text-xl font-bold text-slate-900">Return Credit Voucher Issued</h3>
                <p className="text-lg font-mono font-extrabold text-indigo-700 mt-1 tracking-wide">
                  {issuedVoucher.voucherNumber}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Cash drawer untouched. Customer can scan this barcode at any branch for future purchases.
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-left text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer:</span>
                  <span className="font-semibold text-slate-900">{issuedVoucher.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Original Invoice:</span>
                  <span className="font-mono font-bold text-slate-900">{issuedVoucher.originalInvoiceNumber || 'MANUAL'}</span>
                </div>
                <div className="border-t border-slate-200 pt-2 space-y-1">
                  {issuedVoucher.returnedItems.map((it, idx) => (
                    <div key={idx} className="flex justify-between text-slate-800">
                      <span>{it.fabricName} × {it.quantity} {it.unit}</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {currency} {it.refundSubtotal.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-sm text-indigo-900">
                  <span>Credit Balance Available:</span>
                  <span className="font-mono tabular-nums">
                    {currency} {issuedVoucher.remainingBalance.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const html = generateReturnVoucherSlipHtml(issuedVoucher, storeSettings, activeBranch);
                    printHtmlDocument(html, `Return Voucher ${issuedVoucher.voucherNumber}`);
                    setVoucherPrinted(true);
                  }}
                  className={`px-4 py-2 border rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                    voucherPrinted
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-300'
                  }`}
                >
                  <Printer className="w-4 h-4" />
                  <span>{voucherPrinted ? 'Voucher Slip Printed!' : 'Print Return Barcode Slip'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIssuedVoucher(null);
                    setSelectedSale(null);
                    onClose();
                  }}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Done &amp; Close
                </button>
              </div>
            </div>
          )}

          {/* TAB 1: BRANCH BILL SEARCH */}
          {!issuedVoucher && lookupMode === 'branch_bill' && !selectedSale && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 text-slate-500" />
                  <span>Search Past Bill / Invoice ({activeBranch.name})</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={searchQuery || ''}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Enter Bill #, Customer Name, or Phone..."
                    className="w-full pl-9 pr-4 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-amber-500 font-medium"
                    autoFocus
                  />
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs font-bold"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                  <span>{searchQuery.trim() ? `Search Results (${filteredSales.length})` : `Recent ${activeBranch.name} Invoices`}</span>
                  <span className="text-[11px]">Click a bill to inspect items</span>
                </div>

                {filteredSales.length === 0 ? (
                  <div className="p-6 text-center border-2 border-dashed border-slate-200 rounded-2xl space-y-2">
                    <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-sm font-semibold text-slate-700">
                      {searchQuery.trim()
                        ? `No ${activeBranch.name} invoices matched "${searchQuery}"`
                        : `No invoices found for ${activeBranch.name}`}
                    </p>
                    <p className="text-xs text-slate-500">
                      Customer lost the bill? Switch to <strong>Manual Return (No Bill)</strong> above.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-1">
                    {filteredSales.map((sale) => {
                      const saleLoc = locations.find((l) => l.id === sale.locationId);
                      const billStatus = computeSaleReturnStatus({
                        sale,
                        allSales: crossBranchSales,
                        returns: crossBranchReturns,
                        returnVouchers,
                        locations,
                        pendingCartItems: cart,
                      });
                      return (
                        <button
                          key={sale.id}
                          type="button"
                          onClick={() => handleSelectSale(sale)}
                          className={`p-3 rounded-xl border transition-all text-left flex flex-col justify-between group cursor-pointer shadow-2xs ${
                            billStatus.isBillFullyReturned
                              ? 'border-slate-200 bg-slate-50/80 opacity-85 hover:border-slate-300'
                              : 'border-slate-200 hover:border-amber-400 hover:bg-amber-50/50'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-bold text-xs text-slate-900 group-hover:text-amber-700">
                                #{sale.invoiceNumber}
                              </span>
                              {billStatus.isBillFullyReturned ? (
                                <span className="text-[9px] bg-slate-200 text-slate-700 font-bold px-1.5 py-0.2 rounded border border-slate-300 uppercase inline-flex items-center gap-0.5">
                                  <Lock className="w-2.5 h-2.5" />
                                  Fully Returned
                                </span>
                              ) : billStatus.hasAnyReturn ? (
                                <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.2 rounded border border-amber-300 uppercase">
                                  Partial Return
                                </span>
                              ) : null}
                              {(sale.paymentStatus === 'credit' || (sale.payments?.creditHandExchange || 0) > 0) && (
                                <span className="text-[9px] bg-indigo-100 text-indigo-800 font-bold px-1.5 py-0.2 rounded border border-indigo-200 uppercase">
                                  Credit Bill
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-bold text-emerald-700 font-mono">
                              {currency} {(sale.grandTotal ?? 0).toFixed(2)}
                            </span>
                          </div>
                          <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-500">
                            <div className="flex items-center gap-1 font-medium text-slate-700 truncate">
                              <User className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{sale.customerName || 'Walk-in Customer'}</span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-slate-400">
                              <span>{saleLoc?.name || activeBranch.name}</span>
                              <span>{(sale.items || []).length} items</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: MANUAL RETURN (NO BILL — SEARCH BY BARCODE / PRODUCT NAME) */}
          {!issuedVoucher && lookupMode === 'manual' && (
            <div className="space-y-3">
              {actionError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{actionError}</span>
                </div>
              )}

              {/* Optional Lost-Bill Customer Finder (Loyalty + Vendors) */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Customer Lookup (Optional — Loyalty &amp; Vendor Directory)</span>
                  </label>
                  {manualSelectedCustomer && (
                    <button
                      type="button"
                      onClick={() => setManualSelectedCustomer(null)}
                      className="text-[10px] text-rose-600 font-bold hover:underline"
                    >
                      Clear Customer
                    </button>
                  )}
                </div>

                {manualSelectedCustomer ? (
                  <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center justify-between">
                    <span>
                      <strong>{manualSelectedCustomer.name}</strong>
                      {manualSelectedCustomer.phone ? ` (${manualSelectedCustomer.phone})` : ''}
                    </span>
                    <span className="text-[10px] font-bold uppercase text-emerald-700">Attached to Bill</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={manualCustomerQuery}
                      onChange={(e) => setManualCustomerQuery(e.target.value)}
                      placeholder="Search returning customer by phone number or name..."
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-500"
                    />
                    {manualCustomerDirectory.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {manualCustomerDirectory.map((c, i) => (
                          <button
                            key={`${c.name}_${i}`}
                            type="button"
                            onClick={() => {
                              setManualSelectedCustomer(c);
                              setManualCustomerQuery('');
                            }}
                            className="p-2 text-left bg-white border border-slate-200 hover:border-emerald-400 rounded-lg text-xs flex items-center justify-between cursor-pointer"
                          >
                            <span className="font-bold text-slate-800 truncate">{c.name}</span>
                            <span className="text-[10px] text-slate-500 font-mono shrink-0 ml-1">
                              {c.phone || c.source}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Product Barcode / Name / SKU Search */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Search Product by Barcode, SKU or Name</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={manualProductQuery}
                    onChange={(e) => setManualProductQuery(e.target.value)}
                    placeholder="Scan barcode or type product name / code / color..."
                    className="w-full pl-9 pr-4 py-2 text-sm border border-emerald-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 font-medium"
                    autoFocus
                  />
                  <Search className="w-4 h-4 text-emerald-600 absolute left-3 top-3" />
                  {manualProductQuery && (
                    <button
                      type="button"
                      onClick={() => setManualProductQuery('')}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs font-bold"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Product Results List */}
              {manualMatchedProducts.length === 0 ? (
                <div className="p-6 text-center border-2 border-dashed border-slate-200 rounded-2xl text-xs text-slate-500">
                  No products matched &quot;{manualProductQuery}&quot;. Try barcode, SKU, or product name.
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {manualMatchedProducts.map((fab) => {
                    const qty = manualCustomQtys[fab.id] ?? 1;
                    const price = manualCustomPrices[fab.id] ?? fab.retailPrice ?? 0;
                    const reason =
                      manualCustomReasons[fab.id] ?? 'Manual Return (Lost Bill / Price Verified)';
                    const deductedTotal = Number((qty * price).toFixed(2));
                    const eligibility = validateManualReturnEligibility({
                      fabric: fab,
                      requestedQuantity: qty,
                      fabrics: searchableFabrics,
                      sales: crossBranchSales,
                      returns: crossBranchReturns,
                      returnVouchers,
                      vendorReturns,
                      inwardPurchaseOrders,
                      goodsReceivedNotes,
                      purchaseOrders,
                      supplierTransactions,
                      pendingCartItems: cart,
                      locations,
                    });
                    const st = eligibility.stats;

                    return (
                      <div
                        key={fab.id}
                        className={`p-3 rounded-xl border space-y-2 transition-all shadow-2xs ${
                          eligibility.valid
                            ? 'bg-white border-slate-200 hover:border-emerald-400'
                            : 'bg-rose-50/40 border-rose-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
                              <span>{fab.name}</span>
                              {!eligibility.valid && (
                                <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[9px] font-bold uppercase shrink-0">
                                  {st.totalSoldQty <= 0 ? 'Unsold / Blocked' : 'Limit Exceeded'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono flex flex-wrap items-center gap-1.5">
                              <span>{fab.code}</span>
                              {fab.barcode && <span>• Barcode: {fab.barcode}</span>}
                              {fab.color && <span>• {fab.color}</span>}
                              <span>• Catalog: {currency} {(fab.retailPrice ?? 0).toFixed(2)}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                Arrived: <strong>{st.effectiveTotalArrivedQty}</strong>
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                                Sold: <strong>{st.totalSoldQty}</strong>
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                Returned: <strong>{st.totalAlreadyReturnedQty}</strong>
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                Stock: <strong>{st.currentTotalStock}</strong>
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded border font-bold ${
                                  st.maxAllowedManualReturnQty > 0
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-rose-100 text-rose-800 border-rose-300'
                                }`}
                              >
                                Max Returnable: {st.maxAllowedManualReturnQty}
                              </span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-bold text-rose-600 font-mono">
                              -{currency} {deductedTotal.toFixed(2)}
                            </div>
                            <span className="text-[10px] text-slate-400">deduction</span>
                          </div>
                        </div>

                        {!eligibility.valid && (
                          <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 font-semibold flex items-start gap-1.5">
                            <Lock className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                            <span>{eligibility.error}</span>
                          </div>
                        )}

                        <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                          <div className="sm:col-span-3">
                            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                              Return Qty ({fab.unit || 'm'})
                            </label>
                            <input
                              type="number"
                              step="0.25"
                              min="0.25"
                              value={qty}
                              onChange={(e) => {
                                setActionError(null);
                                setManualCustomQtys((prev) => ({
                                  ...prev,
                                  [fab.id]: Math.max(0.25, parseFloat(e.target.value) || 0.25),
                                }));
                              }}
                              className="w-full px-2 py-1 text-xs font-mono font-bold border border-slate-300 rounded-lg bg-white text-center"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="text-[10px] font-bold text-emerald-700 block mb-0.5">
                              Price We Gave ({currency}/u)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={price}
                              onChange={(e) =>
                                setManualCustomPrices((prev) => ({
                                  ...prev,
                                  [fab.id]: Math.max(0, parseFloat(e.target.value) || 0),
                                }))
                              }
                              className="w-full px-2 py-1 text-xs font-mono font-bold border border-emerald-300 rounded-lg bg-emerald-50/40 text-right text-emerald-900"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                              Reason
                            </label>
                            <select
                              value={reason}
                              onChange={(e) =>
                                setManualCustomReasons((prev) => ({
                                  ...prev,
                                  [fab.id]: e.target.value,
                                }))
                              }
                              className="w-full px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                            >
                              <option value="Manual Return (Lost Bill / Price Verified)">
                                Lost Bill / Price Verified
                              </option>
                              <option value="Customer Return / Changed Mind">Changed Mind</option>
                              <option value="Fabric Defect / Stain / Damage">Defect / Damage</option>
                              <option value="Color / Shade Mismatch">Shade Mismatch</option>
                            </select>
                          </div>

                          <div className="sm:col-span-3 flex flex-col gap-1">
                            <button
                              type="button"
                              onClick={() => handleTakeManualProductToReceipt(fab)}
                              className={`w-full py-1.5 px-2.5 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 shadow-xs cursor-pointer ${
                                eligibility.valid
                                  ? 'bg-emerald-600 hover:bg-emerald-700'
                                  : 'bg-rose-600 hover:bg-rose-700'
                              }`}
                            >
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              <span>{eligibility.valid ? 'Add Return' : 'Verify & Add'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleIssueVoucherForManualProduct(fab)}
                              className="w-full py-1 px-2 border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                              title="Take back goods and give customer a Return Credit Voucher Barcode instead of refunding"
                            >
                              <Barcode className="w-3.5 h-3.5 text-amber-700" />
                              <span>Issue Voucher</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MULTI-BRANCH BILL VERIFICATION */}
          {!issuedVoucher && lookupMode === 'multi_branch' && !selectedSale && (
            <form onSubmit={handleVerifyMultiBranchBill} className="space-y-3">
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  <span>Cross-Branch Return Verification</span>
                </div>
                <p className="text-[11px] text-indigo-800">
                  Other branch bills are not pre-listed for data isolation. Enter the exact invoice number printed on the customer&apos;s receipt (format: <strong>branchcodeyymmddxxx</strong>).
                </p>
              </div>

              {multiBranchError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{multiBranchError}</span>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={multiBranchBillInput}
                  onChange={(e) => {
                    setMultiBranchBillInput(e.target.value.toUpperCase());
                    setMultiBranchError(null);
                  }}
                  placeholder="Enter full bill # (e.g. CMB261113001)"
                  className="flex-1 px-3 py-2 text-sm font-mono font-bold uppercase border border-indigo-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                  autoFocus
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  Verify Bill
                </button>
              </div>
            </form>
          )}

          {/* SELECTED BILL ITEMS VIEW (SHARED BY BRANCH BILL & MULTI-BRANCH BILL) */}
          {!issuedVoucher && selectedSale && (
            <div className="space-y-3">
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-200 text-amber-900 flex items-center justify-center font-bold text-xs">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-sm text-slate-900">
                        Bill #{selectedSale.invoiceNumber}
                      </span>
                      {(selectedSale.paymentStatus === 'credit' || (selectedSale.payments?.creditHandExchange || 0) > 0) && (
                        <span className="text-[10px] bg-indigo-100 text-indigo-800 border border-indigo-300 px-1.5 py-0.5 rounded font-bold uppercase">
                          Credit Sale
                        </span>
                      )}
                      <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded font-semibold">
                        {selectedSale.date ? selectedSale.date.slice(0, 16) : ''}
                      </span>
                      {selectedSale.locationId && selectedSale.locationId !== activeBranch.id && (
                        <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.2 rounded font-bold">
                          From: {locations.find((l) => l.id === selectedSale.locationId)?.name || 'Other Branch'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Customer: <strong className="text-slate-800">{selectedSale.customerName}</strong> ({selectedSale.customerPhone || 'N/A'})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSale(null)}
                  className="text-xs text-amber-800 hover:text-amber-950 font-bold px-2 py-1 rounded-lg hover:bg-amber-100"
                >
                  Change Bill
                </button>
              </div>

              {selectedSale.locationId && selectedSale.locationId !== activeBranch.id && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
                  <RotateCcw className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 space-y-0.5">
                    <div className="font-bold flex items-center gap-2">
                      <span>Cross-Branch Return / Exchange Detected</span>
                      <span className="text-[10px] bg-amber-200 text-amber-900 font-mono px-1.5 py-0.2 rounded font-bold">
                        Inter-Branch Clearing
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800">
                      Originally bought at <strong>{locations.find((l) => l.id === selectedSale.locationId)?.name || selectedSale.locationId}</strong>, now returning at <strong>{activeBranch.name}</strong>.
                    </p>
                    <p className="text-[10px] text-amber-700">
                      ✓ Returned products will be automatically restocked into <strong>{activeBranch.name}</strong> inventory.<br />
                      ✓ An automatic Inter-Branch Settlement Entry will be recorded so both branch accounts balance.
                    </p>
                  </div>
                </div>
              )}

              {actionError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              {selectedSaleReturnStatus?.isBillFullyReturned && (
                <div className="p-3 bg-slate-100 border border-slate-300 rounded-xl flex items-start gap-2.5 text-xs text-slate-800">
                  <Lock className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">All Products Already Returned — Bill Locked</div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Every item on Bill #{selectedSale.invoiceNumber} has already been returned or refunded across branch records. Duplicate returns are blocked.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span>Products in this Bill:</span>
                    <span className="text-[10px] bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full font-bold">
                      Deducting: {currency} {totalConfiguredDeduction.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleIssueVoucherForBillItems()}
                      disabled={totalConfiguredDeduction <= 0 || Boolean(selectedSaleReturnStatus?.isBillFullyReturned)}
                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-2xs cursor-pointer"
                      title="Issue a Return Credit Voucher Barcode for all configured items instead of refunding"
                    >
                      <Barcode className="w-3.5 h-3.5" />
                      <span>Issue Return Voucher ({currency} {totalConfiguredDeduction.toFixed(2)})</span>
                    </button>
                    {selectedSale.items.length > 1 && (
                      <button
                        type="button"
                        onClick={handleTakeAllItemsToReceipt}
                        disabled={totalConfiguredDeduction <= 0 || Boolean(selectedSaleReturnStatus?.isBillFullyReturned)}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95 transition-all"
                        title="Take all remaining returnable items from this bill into current receipt"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Take All Remaining (-{currency} {totalConfiguredDeduction.toFixed(2)})</span>
                      </button>
                    )}
                    <span className="text-slate-400 font-normal text-[11px] hidden sm:inline">
                      Choose quantity &amp; action
                    </span>
                  </div>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {(selectedSale.items || []).map((item, idx) => {
                    const lineStat = selectedSaleReturnStatus?.lineStatuses[idx];
                    const alreadyReturnedQty = lineStat ? lineStat.alreadyReturnedQty : 0;
                    const pendingInCartQty = lineStat ? lineStat.pendingInCartQty : 0;
                    const effectiveRemaining = lineStat ? lineStat.effectiveRemainingQty : Number(item.quantity || 0);
                    const isLineLocked = effectiveRemaining <= 0.001;
                    const unitLabel = item.fabric?.unit || 'm';
                    const stepSize = unitLabel === 'pieces' ? 1 : 0.25;

                    const cfg = returnConfigs[idx] || {
                      qty: isLineLocked ? 0 : Math.min(effectiveRemaining, 1),
                      reason: 'Customer Return / Changed Mind',
                    };
                    const safeQty = isLineLocked ? 0 : Math.min(effectiveRemaining, Math.max(0, Number(cfg.qty || 0)));
                    const pricing = computeSaleItemNetReturnPricing(selectedSale, item);
                    const unitPrice = pricing.netUnitPrice;
                    const hasDiscount = pricing.totalDiscountApplied > 0.005;
                    const deductedTotal = Number((safeQty * unitPrice).toFixed(2));

                    return (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl border shadow-2xs space-y-2 transition-all ${
                          isLineLocked
                            ? 'bg-slate-50 border-slate-200 opacity-75'
                            : 'bg-white border-slate-200 hover:border-amber-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-bold text-slate-900 truncate">
                                {item.fabric?.name || (item as any).name || 'Fabric Product'}
                              </h4>
                              {(item.selectedVariantColor || item.selectedVariantSize) && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                  {[item.selectedVariantColor, item.selectedVariantSize].filter(Boolean).join(' / ')}
                                </span>
                              )}
                              {isLineLocked && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700 uppercase inline-flex items-center gap-1">
                                  <Lock className="w-2.5 h-2.5" />
                                  {pendingInCartQty > 0 && lineStat?.remainingReturnableQty ? 'In Active Cart' : 'Already Returned'}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 flex items-center flex-wrap gap-1.5 mt-0.5">
                              {item.fabric?.color && (
                                <>
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: item.fabric.colorHex }}
                                  />
                                  <span>{item.fabric.color}</span>
                                  <span>•</span>
                                </>
                              )}
                              <span className="tabular-nums">Purchased: {item.quantity}{unitLabel}</span>
                              {alreadyReturnedQty > 0 && (
                                <span className="font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200 tabular-nums">
                                  Returned: {alreadyReturnedQty}{unitLabel}
                                </span>
                              )}
                              <span className={`font-bold tabular-nums ${isLineLocked ? 'text-rose-700' : 'text-emerald-700'}`}>
                                Remaining: {effectiveRemaining}{unitLabel}
                              </span>
                              <span>•</span>
                              {hasDiscount ? (
                                <span className="font-mono flex items-center gap-1">
                                  <span className="line-through text-slate-400">
                                    {currency} {pricing.originalUnitPrice.toFixed(2)}
                                  </span>
                                  <span className="font-bold text-emerald-700">
                                    After Disc: {currency} {unitPrice.toFixed(2)}/u
                                  </span>
                                </span>
                              ) : (
                                <span className="font-mono">Rate: {currency} {unitPrice.toFixed(2)}</span>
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

                          <div className="text-right shrink-0">
                            <div className="text-xs font-bold text-rose-600 font-mono tabular-nums">
                              -{currency} {deductedTotal.toFixed(2)}
                            </div>
                            <span className="text-[10px] text-slate-400">deduction</span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-600 font-medium">Return Qty:</span>
                            <div className="inline-flex items-center border border-slate-300 rounded-lg bg-slate-50 overflow-hidden">
                              <button
                                type="button"
                                disabled={isLineLocked}
                                onClick={() => handleQtyChange(idx, safeQty - stepSize, effectiveRemaining)}
                                className="px-2 py-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40 transition-colors"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                step={stepSize}
                                min={isLineLocked ? 0 : Math.min(stepSize, effectiveRemaining)}
                                max={effectiveRemaining}
                                disabled={isLineLocked}
                                value={isLineLocked ? 0 : (cfg?.qty ?? '')}
                                onChange={(e) =>
                                  handleQtyChange(
                                    idx,
                                    parseFloat(e.target.value) || 0,
                                    effectiveRemaining
                                  )
                                }
                                className="w-14 text-center font-mono font-bold text-xs bg-white py-1 focus:outline-none disabled:bg-slate-100"
                              />
                              <button
                                type="button"
                                disabled={isLineLocked}
                                onClick={() => handleQtyChange(idx, safeQty + stepSize, effectiveRemaining)}
                                className="px-2 py-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40 transition-colors"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={isLineLocked}
                              onClick={() => handleQtyChange(idx, effectiveRemaining, effectiveRemaining)}
                              className="text-[10px] font-bold text-amber-700 hover:text-amber-900 disabled:text-slate-400 disabled:no-underline underline"
                            >
                              Return Rem ({effectiveRemaining}{unitLabel})
                            </button>
                          </div>

                          <div className="flex-1 min-w-[140px]">
                            <select
                              disabled={isLineLocked}
                              value={cfg?.reason || 'Customer Return / Changed Mind'}
                              onChange={(e) => handleReasonChange(idx, e.target.value)}
                              className="w-full text-xs py-1 px-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-amber-500 disabled:bg-slate-100"
                            >
                              <option value="Customer Return / Changed Mind">Customer Return / Changed Mind</option>
                              <option value="Fabric Defect / Stain / Damage">Fabric Defect / Stain / Damage</option>
                              <option value="Color / Shade Mismatch">Color / Shade Mismatch</option>
                              <option value="Excess Material / Wrong Cut">Excess Material / Wrong Cut</option>
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isLineLocked || safeQty <= 0}
                              onClick={() => handleTakeItemToReceipt(idx)}
                              className="px-3 py-1.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-95"
                            >
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                              <span>Take to Current Bill (-{currency} {deductedTotal.toFixed(2)})</span>
                            </button>
                            <button
                              type="button"
                              disabled={isLineLocked || safeQty <= 0}
                              onClick={() => handleIssueVoucherForBillItems(idx)}
                              className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40 disabled:cursor-not-allowed text-indigo-900 border border-indigo-300 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                              title="Issue Return Credit Voucher Barcode instead of refunding"
                            >
                              <Barcode className="w-3.5 h-3.5 text-indigo-700" />
                              <span>Issue Voucher</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div className="flex items-center gap-1.5 text-[11px]">
            <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Taking a returned item deducts its net paid price from the current POS receipt automatically.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 border border-slate-300 rounded-xl hover:bg-slate-100 font-semibold text-slate-700"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
