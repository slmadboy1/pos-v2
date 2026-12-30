import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { WholesaleOrder, PurchaseOrder, SaleTransaction, CartItem, PaymentBreakdown } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { getFabricBranchStock } from '../../utils/productInventoryUtils';
import {
  Truck,
  Plus,
  PackageCheck,
  CheckCircle2,
  Clock,
  Building2,
  Boxes,
  X,
  Share2,
  Search,
  Trash2,
  Pencil,
  Receipt,
  Printer,
  AlertCircle,
  Loader2,
} from 'lucide-react';

interface DraftLine {
  fabricId: string;
  quantity: number;
}

export const WholesaleManager: React.FC = () => {
  const {
    locations,
    operationalLocation,
    fabrics,
    customers,
    sales,
    completeSale,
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
    sendWhatsAppNotification,
    storeSettings,
    navigationTarget,
    clearNavigationTarget,
    currentShift,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const [activeTab, setActiveTab] = useState<'wholesale' | 'supply_chain'>('wholesale');
  const [poSearch, setPoSearch] = useState('');
  const [orderSearch, setOrderSearch] = useState('');

  useEffect(() => {
    if (navigationTarget?.tab === 'wholesale') {
      if (navigationTarget.subTab === 'supply_chain' || navigationTarget.billNumber) {
        setActiveTab('supply_chain');
      } else if (navigationTarget.subTab === 'wholesale') {
        setActiveTab('wholesale');
      }
      const token = (navigationTarget.billNumber || navigationTarget.filter || '').trim();
      if (token) {
        setPoSearch(token);
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, clearNavigationTarget]);

  // Match any WholesaleOrder to its authoritative SaleTransaction (works across MySQL & Firestore reloads)
  const linkedSaleByOrderId = useMemo(() => {
    const map = new Map<string, SaleTransaction>();
    for (const order of wholesaleOrders) {
      const matched =
        (order.saleId ? sales.find((s) => s.id === order.saleId) : undefined) ||
        (order.invoiceNumber ? sales.find((s) => s.invoiceNumber === order.invoiceNumber) : undefined) ||
        (order.orderNumber
          ? sales.find((s) => String(s.customNotes || '').includes(order.orderNumber) || String(s.notes || '').includes(order.orderNumber))
          : undefined);
      if (matched) map.set(order.id, matched);
    }
    return map;
  }, [wholesaleOrders, sales]);

  const filteredWholesaleOrders = useMemo(() => {
    const q = orderSearch.toLowerCase().trim();
    if (!q) return wholesaleOrders;
    return wholesaleOrders.filter((o) => {
      const linked = linkedSaleByOrderId.get(o.id);
      return (
        String(o.orderNumber || '').toLowerCase().includes(q) ||
        String(o.buyerName || '').toLowerCase().includes(q) ||
        String(o.companyName || '').toLowerCase().includes(q) ||
        String(o.phone || '').toLowerCase().includes(q) ||
        String(linked?.invoiceNumber || o.invoiceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [wholesaleOrders, orderSearch, linkedSaleByOrderId]);

  const filteredPurchaseOrders = useMemo(() => {
    const q = poSearch.toLowerCase().trim();
    if (!q) return purchaseOrders;
    return purchaseOrders.filter(
      (po) =>
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.millLocation.toLowerCase().includes(q) ||
        po.items.some((item) => item.fabricName.toLowerCase().includes(q))
    );
  }, [purchaseOrders, poSearch]);

  // Modals
  const [showNewWholesaleModal, setShowNewWholesaleModal] = useState(false);
  const [showNewPOModal, setShowNewPOModal] = useState(false);
  const [editingWholesaleOrderId, setEditingWholesaleOrderId] = useState<string | null>(null);
  const [editingPOId, setEditingPOId] = useState<string | null>(null);
  const [selectedOrderForDispatch, setSelectedOrderForDispatch] = useState<WholesaleOrder | null>(null);
  const [billingOrder, setBillingOrder] = useState<WholesaleOrder | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<WholesaleOrder | null>(null);

  // Dispatch Tracking State
  const [transporterName, setTransporterName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');

  // Billing Modal State
  const [billCustomerId, setBillCustomerId] = useState('');
  const [billPaymentMethod, setBillPaymentMethod] = useState<'cash' | 'card' | 'upi' | 'cheque' | 'credit'>('cash');
  const [billCreditDueDate, setBillCreditDueDate] = useState(
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [billChequeNumber, setBillChequeNumber] = useState('');
  const [billChequeBank, setBillChequeBank] = useState('');
  const [billNotes, setBillNotes] = useState('');
  const [isBilling, setIsBilling] = useState(false);
  const [billError, setBillError] = useState<string | null>(null);

  // Delete Confirmation Modal State
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'wholesale' | 'po'; id: string; label: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const res =
        deleteTarget.kind === 'wholesale'
          ? await deleteWholesaleOrder(deleteTarget.id)
          : await deletePurchaseOrder(deleteTarget.id);
      if (!res.success) {
        setDeleteError(res.error || 'Delete failed. Please try again.');
        return;
      }
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  // Helper: Resolve wholesale unit price matching server rule (saleSecurityEngine.ts)
  const getWholesaleUnitRate = (fabricId: string): { unitPrice: number; isWholesaleTier: boolean; retailPrice: number } => {
    const f = fabrics.find((x) => x.id === fabricId);
    if (!f) return { unitPrice: 0, isWholesaleTier: false, retailPrice: 0 };
    const retail = Number(f.retailPrice || 0);
    const ws = Number(f.wholesalePrice || 0);
    if (ws > 0 && ws < retail) {
      return { unitPrice: ws, isWholesaleTier: true, retailPrice: retail };
    }
    return { unitPrice: retail, isWholesaleTier: false, retailPrice: retail };
  };

  // New Wholesale Order Form (Multi-Item + Customer Link + Branch)
  const [newOrder, setNewOrder] = useState<{
    customerId: string;
    locationId: string;
    buyerName: string;
    companyName: string;
    phone: string;
    email: string;
    destinationCity: string;
    deliveryDueDate: string;
    baleCount: number;
    shippingCharges: number;
    notes: string;
  }>({
    customerId: '',
    locationId: operationalLocation?.id || locations[0]?.id || '',
    buyerName: '',
    companyName: '',
    phone: '',
    email: '',
    destinationCity: '',
    deliveryDueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    baleCount: 1,
    shippingCharges: 0,
    notes: '',
  });
  const [draftLines, setDraftLines] = useState<DraftLine[]>([
    { fabricId: fabrics[0]?.id || '', quantity: 10 },
  ]);

  // Keep default fabricId synced if fabrics hydrate after mount
  useEffect(() => {
    if (fabrics.length > 0 && draftLines.length === 1 && !draftLines[0].fabricId) {
      setDraftLines([{ fabricId: fabrics[0].id, quantity: 10 }]);
    }
  }, [fabrics]);

  // New PO Form
  const [newPO, setNewPO] = useState<{
    supplierName: string;
    millLocation: string;
    contactPerson: string;
    expectedDate: string;
    locationId: string;
    fabricId: string;
    quantity: number;
    costPrice: number;
  }>({
    supplierName: '',
    millLocation: '',
    contactPerson: '',
    expectedDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    locationId: locations[0]?.id || '',
    fabricId: fabrics[0]?.id || '',
    quantity: 50,
    costPrice: fabrics[0]?.costPrice || 0,
  });

  const draftTotals = useMemo(() => {
    let subtotal = 0;
    let taxAmount = 0;
    for (const line of draftLines) {
      const fab = fabrics.find((f) => f.id === line.fabricId);
      if (!fab) continue;
      const qty = Math.max(0, Number(line.quantity || 0));
      const { unitPrice } = getWholesaleUnitRate(fab.id);
      const lineSub = qty * unitPrice;
      const taxRate = storeSettings.isTaxEnabled === false ? 0 : Number(fab.taxRatePercent || 0);
      subtotal += lineSub;
      taxAmount += lineSub * (taxRate / 100);
    }
    const freight = Math.max(0, Number(newOrder.shippingCharges || 0));
    return {
      subtotal: Number(subtotal.toFixed(2)),
      taxAmount: Number(taxAmount.toFixed(2)),
      freight,
      grandTotal: Number((subtotal + taxAmount + freight).toFixed(2)),
    };
  }, [draftLines, fabrics, newOrder.shippingCharges, storeSettings.isTaxEnabled]);

  const handlePickCustomerForNewOrder = (custId: string) => {
    if (!custId) {
      setNewOrder((prev) => ({ ...prev, customerId: '' }));
      return;
    }
    const cust = customers.find((c) => c.id === custId);
    if (!cust) return;
    setNewOrder((prev) => ({
      ...prev,
      customerId: cust.id,
      buyerName: cust.name || prev.buyerName,
      companyName: prev.companyName || cust.name || '',
      phone: cust.phone || prev.phone,
      email: cust.email || prev.email,
      destinationCity: cust.city || prev.destinationCity,
    }));
  };

  // Save Multi-Item Wholesale Order
  const handleCreateWholesaleOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = draftLines
      .map((line) => {
        const fab = fabrics.find((f) => f.id === line.fabricId);
        const qty = Number(line.quantity || 0);
        if (!fab || qty <= 0) return null;
        const { unitPrice } = getWholesaleUnitRate(fab.id);
        return {
          fabricId: fab.id,
          fabricName: fab.name,
          fabricCode: fab.code,
          metersOrRolls: qty,
          unitPrice,
          total: Number((qty * unitPrice).toFixed(2)),
        };
      })
      .filter(Boolean) as WholesaleOrder['items'];

    if (validItems.length === 0) return;

    const orderPayload = {
      locationId: newOrder.locationId || operationalLocation?.id || locations[0]?.id,
      customerId: newOrder.customerId || undefined,
      buyerName: newOrder.buyerName.trim(),
      companyName: newOrder.companyName.trim() || newOrder.buyerName.trim(),
      phone: newOrder.phone.trim(),
      email: newOrder.email.trim() || `${(newOrder.buyerName || 'buyer').toLowerCase().replace(/\s+/g, '')}@buyer.com`,
      destinationCity: newOrder.destinationCity.trim() || operationalLocation?.name || '',
      deliveryDueDate: newOrder.deliveryDueDate,
      items: validItems,
      subtotal: draftTotals.subtotal,
      taxAmount: draftTotals.taxAmount,
      shippingCharges: draftTotals.freight,
      totalAmount: draftTotals.grandTotal,
      baleCount: newOrder.baleCount,
      notes: newOrder.notes.trim() || undefined,
    };

    if (editingWholesaleOrderId) {
      updateWholesaleOrder(editingWholesaleOrderId, orderPayload);
    } else {
      addWholesaleOrder({
        ...orderPayload,
        status: 'confirmed',
        paidAmount: 0,
        paymentStatus: 'unpaid',
      });
    }

    setShowNewWholesaleModal(false);
    setEditingWholesaleOrderId(null);
    setDraftLines([{ fabricId: fabrics[0]?.id || '', quantity: 10 }]);
    setNewOrder((prev) => ({
      ...prev,
      customerId: '',
      buyerName: '',
      companyName: '',
      phone: '',
      email: '',
      destinationCity: '',
      baleCount: 1,
      shippingCharges: 0,
      notes: '',
    }));
  };

  const openEditWholesaleOrder = (order: WholesaleOrder) => {
    setEditingWholesaleOrderId(order.id);
    setNewOrder({
      customerId: order.customerId || '',
      locationId: order.locationId || operationalLocation?.id || locations[0]?.id || '',
      buyerName: order.buyerName || '',
      companyName: order.companyName || '',
      phone: order.phone || '',
      email: order.email || '',
      destinationCity: order.destinationCity || '',
      deliveryDueDate: order.deliveryDueDate || new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      baleCount: Number(order.baleCount || 1),
      shippingCharges: Number(order.shippingCharges || 0),
      notes: order.notes || '',
    });
    setDraftLines(
      (order.items || []).length > 0
        ? order.items.map((it) => ({
            fabricId: it.fabricId,
            quantity: Number(it.metersOrRolls || 1),
          }))
        : [{ fabricId: fabrics[0]?.id || '', quantity: 10 }]
    );
    setShowNewWholesaleModal(true);
  };

  // Open Billing Modal for an unbilled WholesaleOrder
  const openBillingModal = (order: WholesaleOrder) => {
    setBillError(null);
    setBillingOrder(order);
    setBillCustomerId(order.customerId || '');
    setBillPaymentMethod('cash');
    setBillChequeNumber('');
    setBillChequeBank('');
    setBillNotes(order.notes || '');
  };

  // Bill Wholesale Order through the EXISTING authoritative ERP sales pipeline (MySQL + Firestore compatible)
  const handleBillWholesaleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!billingOrder) return;
    setBillError(null);

    if (!currentShift) {
      setBillError('Please open a cashier shift in POS before posting a sale invoice.');
      return;
    }

    const orderItems = Array.isArray(billingOrder.items) ? billingOrder.items : [];
    if (orderItems.length === 0) {
      setBillError('This wholesale order has no item details available to bill (create a new order or bill it via POS Wholesale mode).');
      return;
    }

    const selectedCust = billCustomerId ? customers.find((c) => c.id === billCustomerId) : undefined;
    if (billPaymentMethod === 'credit' && !selectedCust) {
      setBillError('Select a saved Customer to post a Credit wholesale invoice into the Customer Credit Ledger.');
      return;
    }

    const cartItems: CartItem[] = [];
    for (const oi of orderItems) {
      const fab = fabrics.find((f) => f.id === oi.fabricId);
      if (!fab) {
        setBillError(`Product "${oi.fabricName}" (${oi.fabricId}) was not found in the active catalog.`);
        return;
      }
      const { unitPrice, isWholesaleTier } = getWholesaleUnitRate(fab.id);
      cartItems.push({
        fabric: fab,
        quantity: Number(oi.metersOrRolls || 0),
        unitPrice,
        discountPercent: 0,
        discountType: 'percent',
        discountAmount: 0,
        taxRatePercent: storeSettings.isTaxEnabled === false ? 0 : Number(fab.taxRatePercent || 0),
        priceType: isWholesaleTier ? 'wholesale' : 'retail',
        pricingTierApplied: isWholesaleTier ? 'wholesale' : 'retail',
      });
    }

    const goodsSubtotal = Number(
      cartItems.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0).toFixed(2)
    );
    const taxGroups = new Map<number, { taxableAmount: number; taxAmount: number }>();
    let totalTax = 0;
    for (const it of cartItems) {
      const lineSub = it.quantity * it.unitPrice;
      const rate = storeSettings.isTaxEnabled === false ? 0 : Number(it.taxRatePercent || 0);
      const lineTax = lineSub * (rate / 100);
      totalTax += lineTax;
      if (rate > 0) {
        const prev = taxGroups.get(rate) || { taxableAmount: 0, taxAmount: 0 };
        taxGroups.set(rate, {
          taxableAmount: Number((prev.taxableAmount + lineSub).toFixed(2)),
          taxAmount: Number((prev.taxAmount + lineTax).toFixed(2)),
        });
      }
    }
    const finalTax = Number(totalTax.toFixed(2));
    const finalGrandTotal = Number((goodsSubtotal + finalTax).toFixed(2));
    const taxBreakdown = Array.from(taxGroups.entries()).map(([taxRate, vals]) => ({
      taxRate,
      taxableAmount: vals.taxableAmount,
      taxAmount: vals.taxAmount,
    }));

    const payments: PaymentBreakdown = {
      cash: billPaymentMethod === 'cash' ? finalGrandTotal : 0,
      card: billPaymentMethod === 'card' ? finalGrandTotal : 0,
      upiOnline: billPaymentMethod === 'upi' ? finalGrandTotal : 0,
      cheque: billPaymentMethod === 'cheque' ? finalGrandTotal : 0,
      chequeNumber: billPaymentMethod === 'cheque' ? billChequeNumber.trim() || undefined : undefined,
      chequeBank: billPaymentMethod === 'cheque' ? billChequeBank.trim() || undefined : undefined,
      chequeDueDate: billPaymentMethod === 'cheque' ? billCreditDueDate : undefined,
      creditHandExchange: billPaymentMethod === 'credit' ? finalGrandTotal : 0,
    };

    const customNotes = [
      `Wholesale Order #${billingOrder.orderNumber}`,
      billingOrder.companyName ? `Company: ${billingOrder.companyName}` : '',
      billingOrder.shippingCharges > 0 ? `Freight (off-invoice): ${currency}${Number(billingOrder.shippingCharges).toFixed(2)}` : '',
      billNotes.trim(),
    ]
      .filter(Boolean)
      .join(' | ');

    setIsBilling(true);
    try {
      const saleRecord = await completeSale({
        customerId: selectedCust?.id,
        customerName: selectedCust ? selectedCust.name : billingOrder.buyerName || billingOrder.companyName || 'Wholesale Buyer',
        customerPhone: selectedCust ? selectedCust.phone : billingOrder.phone || '',
        items: cartItems,
        saleChannel: 'WHOLESALE',
        subtotal: goodsSubtotal,
        discountTotal: 0,
        taxTotal: finalTax,
        isTaxEnabled: storeSettings.isTaxEnabled !== false && finalTax > 0,
        taxBreakdown,
        loyaltyPointsUsed: 0,
        loyaltyDiscount: 0,
        loyaltyPointsEarned: 0,
        grandTotal: finalGrandTotal,
        payments,
        paymentStatus: billPaymentMethod === 'credit' ? 'credit' : 'paid',
        totalPaidAmount: billPaymentMethod === 'credit' ? 0 : finalGrandTotal,
        balanceGiven: 0,
        creditDueDate: billPaymentMethod === 'credit' ? billCreditDueDate : undefined,
        notes: `Wholesale Invoice for Order #${billingOrder.orderNumber} (${billPaymentMethod.toUpperCase()})`,
        customNotes,
      });

      const updatedFields: Partial<WholesaleOrder> = {
        saleId: saleRecord.id,
        invoiceNumber: saleRecord.invoiceNumber,
        customerId: selectedCust?.id || billingOrder.customerId,
        paymentStatus: billPaymentMethod === 'credit' ? 'unpaid' : 'paid',
        paidAmount: billPaymentMethod === 'credit' ? 0 : finalGrandTotal,
      };
      updateWholesaleOrder(billingOrder.id, updatedFields);
      const nextInvoiceView: WholesaleOrder = { ...billingOrder, ...updatedFields };
      setBillingOrder(null);
      setInvoiceOrder(nextInvoiceView);
    } catch (err: any) {
      setBillError(err?.message || 'Failed to post wholesale invoice.');
    } finally {
      setIsBilling(false);
    }
  };

  // Save Purchase Order
  const handleCreatePO = (e: React.FormEvent) => {
    e.preventDefault();
    const fabric = fabrics.find((f) => f.id === newPO.fabricId);
    if (!fabric) return;

    const total = newPO.quantity * newPO.costPrice;

    const poPayload = {
      supplierName: newPO.supplierName,
      millLocation: newPO.millLocation,
      contactPerson: newPO.contactPerson,
      expectedDate: newPO.expectedDate,
      locationId: newPO.locationId,
      items: [
        {
          fabricId: fabric.id,
          fabricName: fabric.name,
          quantity: newPO.quantity,
          costPrice: newPO.costPrice,
          total,
        },
      ],
      totalAmount: total,
    };

    if (editingPOId) {
      updatePurchaseOrder(editingPOId, poPayload);
    } else {
      addPurchaseOrder({
        ...poPayload,
        status: 'ordered',
        paidAmount: 0,
      });
    }

    setNewPO({
      supplierName: '',
      millLocation: '',
      contactPerson: '',
      expectedDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      locationId: locations[0]?.id || '',
      fabricId: fabrics[0]?.id || '',
      quantity: 50,
      costPrice: fabrics[0]?.costPrice || 0,
    });
    setEditingPOId(null);
    setShowNewPOModal(false);
  };

  const openEditPO = (po: PurchaseOrder) => {
    const firstItem = po.items?.[0];
    setEditingPOId(po.id);
    setNewPO({
      supplierName: po.supplierName || '',
      millLocation: po.millLocation || '',
      contactPerson: po.contactPerson || '',
      expectedDate: po.expectedDate || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      locationId: po.locationId || locations[0]?.id || '',
      fabricId: firstItem?.fabricId || fabrics[0]?.id || '',
      quantity: Number(firstItem?.quantity || 50),
      costPrice: Number(firstItem?.costPrice ?? fabrics[0]?.costPrice ?? 0),
    });
    setShowNewPOModal(true);
  };

  // Dispatch Wholesale Order
  const handleConfirmDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderForDispatch) return;

    updateWholesaleStatus(
      selectedOrderForDispatch.id,
      'dispatched',
      trackingNumber.trim(),
      transporterName.trim()
    );

    setSelectedOrderForDispatch(null);
    setTransporterName('');
    setTrackingNumber('');
  };

  const billingSummary = useMemo(() => {
    if (!billingOrder) return { goodsSubtotal: 0, taxAmount: 0, goodsTotal: 0, freight: 0 };
    const items = Array.isArray(billingOrder.items) ? billingOrder.items : [];
    let goodsSubtotal = 0;
    let taxAmount = 0;
    for (const oi of items) {
      const fab = fabrics.find((f) => f.id === oi.fabricId);
      const qty = Number(oi.metersOrRolls || 0);
      const rate = fab ? getWholesaleUnitRate(fab.id).unitPrice : Number(oi.unitPrice || 0);
      const lineSub = qty * rate;
      const taxRate = storeSettings.isTaxEnabled === false ? 0 : Number(fab?.taxRatePercent || 0);
      goodsSubtotal += lineSub;
      taxAmount += lineSub * (taxRate / 100);
    }
    goodsSubtotal = Number(goodsSubtotal.toFixed(2));
    taxAmount = Number(taxAmount.toFixed(2));
    return {
      goodsSubtotal,
      taxAmount,
      goodsTotal: Number((goodsSubtotal + taxAmount).toFixed(2)),
      freight: Number(billingOrder.shippingCharges || 0),
    };
  }, [billingOrder, fabrics, storeSettings.isTaxEnabled]);

  const handlePrintInvoice = (order: WholesaleOrder) => {
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const linked = linkedSaleByOrderId.get(order.id);
    const branchName = locations.find((l) => l.id === (linked?.locationId || order.locationId))?.name || operationalLocation?.name || '';
    const invNo = linked?.invoiceNumber || order.invoiceNumber || `QUOTE-${order.orderNumber}`;
    const itemsHtml = (Array.isArray(order.items) ? order.items : [])
      .map(
        (it) =>
          `<tr>
            <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${esc(it.fabricName)} (${esc(it.fabricCode || '')})</td>
            <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${esc(it.metersOrRolls)}</td>
            <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${esc(currency)}${Number(it.unitPrice || 0).toFixed(2)}</td>
            <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-weight:700;">${esc(currency)}${Number(it.total || 0).toFixed(2)}</td>
          </tr>`
      )
      .join('');
    const html = `<!doctype html><html><head><title>Wholesale Invoice ${esc(invNo)}</title></head><body style="font-family:system-ui,sans-serif;max-width:780px;margin:24px auto;padding:20px;color:#0f172a;">
      <div style="display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px;">
        <div>
          <h1 style="margin:0;font-size:20px;">${esc(storeSettings.businessName || 'RAZT Textile ERP')}</h1>
          <div style="font-size:12px;color:#475569;">${esc(branchName)} ${storeSettings.phone ? '• ' + esc(storeSettings.phone) : ''}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-weight:800;font-size:14px;color:#3730a3;">${linked || order.invoiceNumber ? 'WHOLESALE INVOICE' : 'WHOLESALE ORDER'}</div>
          <div style="font-family:monospace;font-size:13px;">#${esc(invNo)}</div>
          <div style="font-size:11px;color:#64748b;">Order: ${esc(order.orderNumber)} • Date: ${esc(order.orderDate || '')}</div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;margin-bottom:16px;font-size:12px;">
        <div>
          <strong>Bill To:</strong><br/>
          ${esc(order.buyerName || linked?.customerName || 'Wholesale Buyer')}<br/>
          ${order.companyName ? esc(order.companyName) + '<br/>' : ''}
          ${esc(order.phone || linked?.customerPhone || '')}<br/>
          ${esc(order.destinationCity || '')}
        </div>
        <div style="text-align:right;">
          <div><strong>Status:</strong> ${esc((linked?.paymentStatus || order.paymentStatus || 'unpaid').toUpperCase())}</div>
          ${order.baleCount ? `<div><strong>Bales:</strong> ${esc(order.baleCount)}</div>` : ''}
          ${order.transporterName ? `<div><strong>Carrier:</strong> ${esc(order.transporterName)}</div>` : ''}
          ${order.trackingNumber ? `<div><strong>Tracking:</strong> ${esc(order.trackingNumber)}</div>` : ''}
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="padding:8px;text-align:left;">Item</th>
            <th style="padding:8px;text-align:right;">Qty</th>
            <th style="padding:8px;text-align:right;">WS Rate</th>
            <th style="padding:8px;text-align:right;">Line Total</th>
          </tr>
        </thead>
        <tbody>${itemsHtml}</tbody>
      </table>
      <div style="margin-left:auto;max-width:260px;font-size:12px;">
        <div style="display:flex;justify-content:space-between;padding:4px 0;"><span>Subtotal:</span><span style="font-family:monospace;">${esc(currency)}${Number(linked?.subtotal ?? order.subtotal ?? 0).toFixed(2)}</span></div>
        <div style="display:flex;justify-content:space-between;padding:4px 0;"><span>Tax:</span><span style="font-family:monospace;">${esc(currency)}${Number(linked?.taxTotal ?? order.taxAmount ?? 0).toFixed(2)}</span></div>
        ${Number(order.shippingCharges || 0) > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;"><span>Freight:</span><span style="font-family:monospace;">${esc(currency)}${Number(order.shippingCharges).toFixed(2)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;padding:8px 0;border-top:2px solid #0f172a;font-weight:800;font-size:14px;"><span>Total:</span><span style="font-family:monospace;">${esc(currency)}${Number(linked ? linked.grandTotal + Number(order.shippingCharges || 0) : order.totalAmount || 0).toFixed(2)}</span></div>
      </div>
    </body></html>`;
    const frame = document.createElement('iframe');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const doc = frame.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      frame.contentWindow?.focus();
      setTimeout(() => {
        frame.contentWindow?.print();
        setTimeout(() => document.body.removeChild(frame), 500);
      }, 150);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-4 py-3 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
        <div>
          <h1 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-1.5 uppercase">
            <Truck className="w-4 h-4 text-indigo-600" />
            <span>Wholesale Orders & Mill Supply Chain</span>
          </h1>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Multi-item bulk orders, wholesale invoicing with stock deduction, payment/credit posting, and transport dispatch.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setEditingPOId(null);
              setNewPO({
                supplierName: '',
                millLocation: '',
                contactPerson: '',
                expectedDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
                locationId: locations[0]?.id || '',
                fabricId: fabrics[0]?.id || '',
                quantity: 50,
                costPrice: fabrics[0]?.costPrice || 0,
              });
              setShowNewPOModal(true);
            }}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded text-xs flex items-center gap-1 shadow-xs transition-colors"
          >
            <Building2 className="w-3.5 h-3.5 text-amber-400" />
            <span>New Mill PO</span>
          </button>

          <button
            onClick={() => {
              setEditingWholesaleOrderId(null);
              setDraftLines([{ fabricId: fabrics[0]?.id || '', quantity: 10 }]);
              setNewOrder({
                customerId: '',
                locationId: operationalLocation?.id || locations[0]?.id || '',
                buyerName: '',
                companyName: '',
                phone: '',
                email: '',
                destinationCity: '',
                deliveryDueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
                baleCount: 1,
                shippingCharges: 0,
                notes: '',
              });
              setShowNewWholesaleModal(true);
            }}
            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs flex items-center gap-1 shadow-xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Wholesale Order</span>
          </button>
        </div>
      </div>

      {/* Sub tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 bg-white px-3 pt-2 rounded-t-lg">
        <button
          onClick={() => setActiveTab('wholesale')}
          className={`pb-2 px-3 text-xs font-bold transition-all border-b-2 ${
            activeTab === 'wholesale'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Wholesale Buyer Orders ({wholesaleOrders.length})
        </button>

        <button
          onClick={() => setActiveTab('supply_chain')}
          className={`pb-2 px-3 text-xs font-bold transition-all border-b-2 ${
            activeTab === 'supply_chain'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Mill Procurement & Receiving ({purchaseOrders.length})
        </button>
      </div>

      {/* 1. WHOLESALE BUYER ORDERS */}
      {activeTab === 'wholesale' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200 shadow-xs">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search by order #, invoice #, buyer, or phone..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {filteredWholesaleOrders.length === 0 ? (
              <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-xs text-slate-400">
                No wholesale orders yet. Click <strong>New Wholesale Order</strong> to create one.
              </div>
            ) : (
              filteredWholesaleOrders.map((order) => {
                const linkedSale = linkedSaleByOrderId.get(order.id);
                const isBilled = Boolean(linkedSale || order.invoiceNumber);
                const invoiceNum = linkedSale?.invoiceNumber || order.invoiceNumber;
                const payStatus = linkedSale?.paymentStatus || order.paymentStatus || 'unpaid';
                const orderItems = Array.isArray(order.items) ? order.items : [];
                const branchLabel = locations.find((l) => l.id === order.locationId)?.name;

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-lg border border-slate-200 p-3 shadow-xs hover:border-slate-300 transition-all space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 font-mono text-sm">{order.orderNumber}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                            {String(order.status || 'confirmed').replace('_', ' ')}
                          </span>
                          {isBilled ? (
                            <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase border ${
                              payStatus === 'paid'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}>
                              {payStatus === 'credit' ? 'CREDIT BILLED' : payStatus.toUpperCase()} {invoiceNum ? `• #${invoiceNum}` : ''}
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded font-bold uppercase bg-rose-50 text-rose-700 border border-rose-200">
                              UNBILLED
                            </span>
                          )}
                          {order.baleCount ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-bold border border-amber-200">
                              {order.baleCount} Bales
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Buyer: <strong className="text-slate-900">{order.buyerName || linkedSale?.customerName || 'Wholesale Buyer'}</strong>
                          {order.companyName ? ` (${order.companyName})` : ''}
                          {order.phone ? <> • Phone: <span className="font-mono">{order.phone}</span></> : null}
                          {order.destinationCity ? ` • Destination: ${order.destinationCity}` : ''}
                          {branchLabel ? ` • Branch: ${branchLabel}` : ''}
                        </p>
                      </div>

                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 uppercase tracking-wider block font-semibold">Total Wholesale Bill</span>
                        <span className="text-base font-bold font-mono text-slate-900">{currency}{Number(order.totalAmount || 0).toFixed(2)}</span>
                        {order.deliveryDueDate && (
                          <span className="text-[10px] text-slate-500 block font-mono">Due: {order.deliveryDueDate}</span>
                        )}
                      </div>
                    </div>

                    {/* Consignment Items */}
                    {orderItems.length > 0 && (
                      <div className="bg-slate-50 rounded p-2 border border-slate-200/80 text-xs">
                        <div className="font-bold text-slate-700 mb-1 text-[11px] uppercase tracking-wider">
                          Consignment Items ({orderItems.length}):
                        </div>
                        <div className="space-y-1">
                          {orderItems.map((item, idx) => (
                            <div key={idx} className="flex justify-between items-center text-slate-800 text-xs">
                              <span>
                                <strong className="font-mono">{item.metersOrRolls}</strong> • {item.fabricName} ({item.fabricCode}) @ <span className="font-mono">{currency}{Number(item.unitPrice || 0).toFixed(2)}</span>
                              </span>
                              <span className="font-bold font-mono">{currency}{Number(item.total || 0).toFixed(2)}</span>
                            </div>
                          ))}
                        </div>
                        {Number(order.shippingCharges || 0) > 0 && (
                          <div className="mt-1 pt-1 border-t border-slate-200 flex justify-between text-[11px] text-slate-600">
                            <span>Freight / Shipping</span>
                            <span className="font-mono">{currency}{Number(order.shippingCharges).toFixed(2)}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Actions & Logistics */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
                      <div>
                        {order.trackingNumber ? (
                          <div className="text-slate-600 text-xs">
                            Transporter: <strong className="text-slate-900">{order.transporterName}</strong> • Tracking #{' '}
                            <span className="font-mono font-bold text-indigo-600">{order.trackingNumber}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px] italic">No transport docket assigned yet</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isBilled && orderItems.length > 0 && (
                          <button
                            onClick={() => openBillingModal(order)}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 shadow-xs"
                          >
                            <Receipt className="w-3 h-3" />
                            Bill & Deduct Stock
                          </button>
                        )}

                        <button
                          onClick={() => setInvoiceOrder(order)}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold rounded text-xs transition-colors flex items-center gap-1"
                        >
                          <Printer className="w-3 h-3" />
                          {isBilled ? 'Print Invoice' : 'Print Order'}
                        </button>

                        {order.status === 'confirmed' && (
                          <button
                            onClick={() => updateWholesaleStatus(order.id, 'cutting_packing')}
                            className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold rounded text-xs transition-colors flex items-center gap-1 shadow-xs"
                          >
                            <Boxes className="w-3 h-3" />
                            Cutting & Packing
                          </button>
                        )}

                        {order.status === 'cutting_packing' && (
                          <button
                            onClick={() => {
                              setSelectedOrderForDispatch(order);
                              setTransporterName('BlueDart Express Lines');
                              setTrackingNumber(`AFF-${Math.floor(100000 + Math.random() * 900000)}`);
                            }}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 shadow-xs"
                          >
                            <Truck className="w-3 h-3" />
                            Dispatch Bales
                          </button>
                        )}

                        {order.status === 'dispatched' && (
                          <button
                            onClick={() => updateWholesaleStatus(order.id, 'delivered')}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 shadow-xs"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Mark Delivered
                          </button>
                        )}

                        <button
                          onClick={() => {
                            const msg = `Wholesale Order #${order.orderNumber} Status: [${String(order.status || 'confirmed').toUpperCase()}].${invoiceNum ? ` Invoice: #${invoiceNum}.` : ''} Total: ${currency}${Number(order.totalAmount || 0).toFixed(2)}. ${order.trackingNumber ? `Tracking: ${order.trackingNumber} via ${order.transporterName}` : ''}`;
                            sendWhatsAppNotification(
                              order.buyerName,
                              order.phone,
                              'wholesale_update',
                              msg,
                              order.orderNumber,
                              true
                            );
                          }}
                          className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold rounded text-xs transition-colors flex items-center gap-1 shadow-xs"
                        >
                          <Share2 className="w-3 h-3" />
                          WhatsApp
                        </button>

                        {!isBilled && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditWholesaleOrder(order)}
                              title="Edit unbilled wholesale order"
                              className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold rounded text-xs transition-colors flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget({
                                  kind: 'wholesale',
                                  id: order.id,
                                  label: `Wholesale Order #${order.orderNumber}`,
                                });
                              }}
                              title="Delete unbilled wholesale order"
                              className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded text-xs transition-colors flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 2. MILL PROCUREMENT & RECEIVING */}
      {activeTab === 'supply_chain' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200 shadow-xs">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={poSearch}
                onChange={(e) => setPoSearch(e.target.value)}
                placeholder="Filter by PO #, supplier mill, or fabric..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            {poSearch.trim() && (
              <button
                type="button"
                onClick={() => setPoSearch('')}
                className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded border border-indigo-200"
              >
                Clear Filter ({filteredPurchaseOrders.length}/{purchaseOrders.length})
              </button>
            )}
          </div>
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">PO #</th>
                    <th className="py-2.5 px-3">Supplier Mill & Cluster</th>
                    <th className="py-2.5 px-3">Destination Store</th>
                    <th className="py-2.5 px-3">Ordered Fabrics</th>
                    <th className="py-2.5 px-3">Total Cost</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredPurchaseOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        {poSearch.trim()
                          ? `No Mill Purchase Orders match "${poSearch}".`
                          : 'No Mill Purchase Orders recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    filteredPurchaseOrders.map((po) => {
                      const destLoc = locations.find((l) => l.id === po.locationId);

                      return (
                        <tr key={po.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2 px-3 font-bold font-mono text-slate-900">{po.poNumber}</td>
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900">{po.supplierName}</div>
                            <div className="text-[11px] text-slate-500">{po.millLocation} • {po.contactPerson}</div>
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-800">{destLoc?.name}</td>
                          <td className="py-2 px-3">
                            {po.items.map((item, idx) => (
                              <div key={idx} className="text-slate-800">
                                <strong className="font-mono">{item.quantity}m</strong> {item.fabricName} @ <span className="font-mono">{currency}{Number(item.costPrice || 0).toFixed(2)}/m</span>
                              </div>
                            ))}
                          </td>
                          <td className="py-2 px-3 font-bold font-mono text-slate-900">{currency}{Number(po.totalAmount || 0).toFixed(2)}</td>
                          <td className="py-2 px-3">
                            {po.status === 'received_full' ? (
                              <span className="px-2 py-0.5 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                <CheckCircle2 className="w-3 h-3" /> Received
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-amber-800 bg-amber-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                                <Clock className="w-3 h-3" /> Ordered
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {po.status !== 'received_full' && (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => receivePurchaseOrder(po.id)}
                                  className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 shadow-xs"
                                >
                                  <PackageCheck className="w-3 h-3" />
                                  Receive
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditPO(po)}
                                  title="Edit unreceived purchase order"
                                  className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold rounded text-xs transition-colors flex items-center gap-1"
                                >
                                  <Pencil className="w-3 h-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteError(null);
                                    setDeleteTarget({
                                      kind: 'po',
                                      id: po.id,
                                      label: `Purchase Order #${po.poNumber}`,
                                    });
                                  }}
                                  title="Delete unreceived purchase order"
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded text-xs transition-colors flex items-center gap-1"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Delete
                                </button>
                              </div>
                            )}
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

      {/* MODAL: CREATE MULTI-ITEM WHOLESALE ORDER */}
      {showNewWholesaleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-xl w-full p-4 shadow-xl border border-slate-200 space-y-3 my-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="font-bold text-slate-900 text-sm">
                {editingWholesaleOrderId ? 'Edit Wholesale Bulk Order' : 'New Wholesale Bulk Order'}
              </h3>
              <button
                onClick={() => {
                  setShowNewWholesaleModal(false);
                  setEditingWholesaleOrderId(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateWholesaleOrder} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Link Saved Customer (Optional)</label>
                  <select
                    value={newOrder.customerId}
                    onChange={(e) => handlePickCustomerForNewOrder(e.target.value)}
                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">-- New / Unlinked Buyer --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Fulfilling Branch *</label>
                  <select
                    value={newOrder.locationId}
                    onChange={(e) => setNewOrder({ ...newOrder, locationId: e.target.value })}
                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Buyer Contact Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Vikram Sethi"
                    value={newOrder.buyerName}
                    onChange={(e) => setNewOrder({ ...newOrder, buyerName: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Company / Shop *</label>
                  <input
                    type="text"
                    required
                    placeholder="Sethi Apparel Ltd."
                    value={newOrder.companyName}
                    onChange={(e) => setNewOrder({ ...newOrder, companyName: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">WhatsApp Phone *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+94 77 123 4567"
                    value={newOrder.phone}
                    onChange={(e) => setNewOrder({ ...newOrder, phone: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Destination City</label>
                  <input
                    type="text"
                    required
                    placeholder="Distribution Hub"
                    value={newOrder.destinationCity}
                    onChange={(e) => setNewOrder({ ...newOrder, destinationCity: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Multi-Item Builder */}
              <div className="space-y-1.5 border border-slate-200 rounded-lg p-2.5 bg-slate-50">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 text-[11px] uppercase">Order Line Items</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftLines((prev) => [...prev, { fabricId: fabrics[0]?.id || '', quantity: 10 }])
                    }
                    className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[11px] font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Item
                  </button>
                </div>

                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {draftLines.map((line, idx) => {
                    const fab = fabrics.find((f) => f.id === line.fabricId);
                    const rateInfo = getWholesaleUnitRate(line.fabricId);
                    const stockHere = fab ? getFabricBranchStock(fab, newOrder.locationId) : 0;
                    const lineTotal = Number((Math.max(0, Number(line.quantity || 0)) * rateInfo.unitPrice).toFixed(2));
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-white p-1.5 rounded border border-slate-200">
                        <div className="col-span-6">
                          <select
                            value={line.fabricId}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, fabricId: e.target.value } : it))
                              )
                            }
                            className="w-full px-1.5 py-1 bg-slate-50 border border-slate-300 rounded text-[11px]"
                          >
                            {fabrics.map((f) => {
                              const r = getWholesaleUnitRate(f.id);
                              return (
                                <option key={f.id} value={f.id}>
                                  {f.name} ({currency}{r.unitPrice.toFixed(2)}{r.isWholesaleTier ? ' WS' : ' Retail'})
                                </option>
                              );
                            })}
                          </select>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            Stock: {stockHere} • {rateInfo.isWholesaleTier ? 'Wholesale Rate' : 'No WS price (Retail used)'}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            required
                            value={line.quantity}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, quantity: Number(e.target.value) } : it))
                              )
                            }
                            className="w-full px-1.5 py-1 bg-slate-50 border border-slate-300 rounded font-mono font-bold text-[11px]"
                          />
                        </div>
                        <div className="col-span-3 text-right font-mono font-bold text-[11px] text-slate-900">
                          {currency}{lineTotal.toFixed(2)}
                        </div>
                        <div className="col-span-1 text-right">
                          {draftLines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                              aria-label="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Bales</label>
                  <input
                    type="number"
                    min="1"
                    value={newOrder.baleCount}
                    onChange={(e) => setNewOrder({ ...newOrder, baleCount: Number(e.target.value) })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Freight ({currency})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={newOrder.shippingCharges}
                    onChange={(e) => setNewOrder({ ...newOrder, shippingCharges: Number(e.target.value) })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Due Date</label>
                  <input
                    type="date"
                    value={newOrder.deliveryDueDate}
                    onChange={(e) => setNewOrder({ ...newOrder, deliveryDueDate: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span>Subtotal: <strong>{currency}{draftTotals.subtotal.toFixed(2)}</strong></span>
                <span>Tax: <strong>{currency}{draftTotals.taxAmount.toFixed(2)}</strong></span>
                <span>Freight: <strong>{currency}{draftTotals.freight.toFixed(2)}</strong></span>
                <span className="text-indigo-900 font-bold text-xs">Total: {currency}{draftTotals.grandTotal.toFixed(2)}</span>
              </div>

              <div className="pt-1 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewWholesaleModal(false);
                    setEditingWholesaleOrderId(null);
                  }}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  {editingWholesaleOrderId ? 'Update Order' : 'Save Wholesale Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BILL & DEDUCT STOCK (REUSES EXISTING AUTHORITATIVE ERP SALES PIPELINE) */}
      {billingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Bill Wholesale Order & Deduct Stock</h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  #{billingOrder.orderNumber} • {billingOrder.buyerName}
                </p>
              </div>
              <button onClick={() => setBillingOrder(null)} className="p-1 text-slate-400 hover:text-slate-600 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>

            {billError && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{billError}</span>
              </div>
            )}

            <form onSubmit={handleBillWholesaleOrder} className="space-y-3 text-xs">
              <div>
                <label className="text-slate-700 font-semibold block mb-1 text-[11px]">
                  Customer Account {billPaymentMethod === 'credit' ? '(Required for Credit) *' : '(Optional)'}
                </label>
                <select
                  value={billCustomerId}
                  onChange={(e) => setBillCustomerId(e.target.value)}
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="">-- Walk-in / Named Buyer ({billingOrder.buyerName}) --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-1 text-[11px]">Payment Method</label>
                <div className="grid grid-cols-5 gap-1">
                  {(['cash', 'card', 'upi', 'cheque', 'credit'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBillPaymentMethod(m)}
                      className={`py-1.5 rounded text-[11px] font-bold uppercase border transition-colors cursor-pointer ${
                        billPaymentMethod === m
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {(billPaymentMethod === 'credit' || billPaymentMethod === 'cheque') && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                      {billPaymentMethod === 'credit' ? 'Credit Due Date' : 'Cheque Date'}
                    </label>
                    <input
                      type="date"
                      value={billCreditDueDate}
                      onChange={(e) => setBillCreditDueDate(e.target.value)}
                      className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded font-mono text-xs"
                    />
                  </div>
                  {billPaymentMethod === 'cheque' && (
                    <>
                      <div>
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Cheque #</label>
                        <input
                          type="text"
                          required
                          value={billChequeNumber}
                          onChange={(e) => setBillChequeNumber(e.target.value)}
                          className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded font-mono text-xs"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Bank Name</label>
                        <input
                          type="text"
                          value={billChequeBank}
                          onChange={(e) => setBillChequeBank(e.target.value)}
                          className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs"
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Invoice Notes (Optional)</label>
                <input
                  type="text"
                  value={billNotes}
                  onChange={(e) => setBillNotes(e.target.value)}
                  placeholder="PO ref, dispatch note..."
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs"
                />
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-600">Goods Subtotal:</span>
                  <span>{currency}{billingSummary.goodsSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tax:</span>
                  <span>{currency}{billingSummary.taxAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1 text-xs">
                  <span>Invoice Total (Posted to ERP):</span>
                  <span>{currency}{billingSummary.goodsTotal.toFixed(2)}</span>
                </div>
                {billingSummary.freight > 0 && (
                  <div className="text-[10px] text-amber-800 pt-1">
                    Note: Freight ({currency}{billingSummary.freight.toFixed(2)}) is shown on the printed invoice and kept separate from catalog item pricing.
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBillingOrder(null)}
                  disabled={isBilling}
                  className="flex-1 py-2 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBilling}
                  className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded text-xs flex items-center justify-center gap-1.5"
                >
                  {isBilling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Receipt className="w-3.5 h-3.5" />}
                  <span>{isBilling ? 'Posting...' : 'Post Wholesale Invoice'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VIEW / PRINT WHOLESALE INVOICE */}
      {invoiceOrder && (() => {
        const linked = linkedSaleByOrderId.get(invoiceOrder.id);
        const invNo = linked?.invoiceNumber || invoiceOrder.invoiceNumber || `QUOTE-${invoiceOrder.orderNumber}`;
        const items = Array.isArray(invoiceOrder.items) ? invoiceOrder.items : [];
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
            <div className="bg-white rounded-xl max-w-lg w-full p-5 shadow-xl border border-slate-200 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-200 pb-3">
                <div>
                  <h3 className="font-bold text-slate-900 text-base">
                    {linked || invoiceOrder.invoiceNumber ? 'Wholesale Invoice' : 'Wholesale Order Quote'}
                  </h3>
                  <p className="text-xs font-mono text-slate-500">
                    #{invNo} • Order {invoiceOrder.orderNumber}
                  </p>
                </div>
                <button onClick={() => setInvoiceOrder(null)} className="p-1 text-slate-400 hover:text-slate-600 rounded">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-400">Buyer</div>
                  <div className="font-bold text-slate-900">{invoiceOrder.buyerName}</div>
                  {invoiceOrder.companyName && <div className="text-slate-600">{invoiceOrder.companyName}</div>}
                  <div className="font-mono text-slate-600">{invoiceOrder.phone}</div>
                  <div className="text-slate-600">{invoiceOrder.destinationCity}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Payment</div>
                  <div className="font-bold text-slate-900 uppercase">
                    {linked?.paymentStatus || invoiceOrder.paymentStatus || 'unpaid'}
                  </div>
                  {invoiceOrder.baleCount ? <div className="text-slate-600">Bales: {invoiceOrder.baleCount}</div> : null}
                  {invoiceOrder.trackingNumber && (
                    <div className="font-mono text-indigo-700">{invoiceOrder.trackingNumber}</div>
                  )}
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-600">
                    <tr>
                      <th className="py-2 px-3 text-left">Item</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Rate</th>
                      <th className="py-2 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-medium text-slate-800">{it.fabricName}</td>
                        <td className="py-2 px-3 text-right font-mono">{it.metersOrRolls}</td>
                        <td className="py-2 px-3 text-right font-mono">{currency}{Number(it.unitPrice || 0).toFixed(2)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">{currency}{Number(it.total || 0).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1 text-xs font-mono ml-auto max-w-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal:</span>
                  <span>{currency}{Number(linked?.subtotal ?? invoiceOrder.subtotal ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Tax:</span>
                  <span>{currency}{Number(linked?.taxTotal ?? invoiceOrder.taxAmount ?? 0).toFixed(2)}</span>
                </div>
                {Number(invoiceOrder.shippingCharges || 0) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Freight:</span>
                    <span>{currency}{Number(invoiceOrder.shippingCharges).toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-slate-900 border-t border-slate-300 pt-1.5 text-sm">
                  <span>Grand Total:</span>
                  <span>
                    {currency}
                    {Number(
                      linked
                        ? linked.grandTotal + Number(invoiceOrder.shippingCharges || 0)
                        : invoiceOrder.totalAmount || 0
                    ).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInvoiceOrder(null)}
                  className="flex-1 py-2 border border-slate-300 text-slate-700 font-bold rounded-lg text-xs hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintInvoice(invoiceOrder)}
                  className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Invoice</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: CREATE MILL PURCHASE ORDER */}
      {showNewPOModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-4 shadow-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="font-bold text-slate-900 text-sm">
                {editingPOId ? 'Edit Mill Purchase Order' : 'New Mill Raw Material PO'}
              </h3>
              <button
                onClick={() => {
                  setShowNewPOModal(false);
                  setEditingPOId(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePO} className="space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Mill / Supplier Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Supplier / Mill Name"
                    value={newPO.supplierName}
                    onChange={(e) => setNewPO({ ...newPO, supplierName: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Mill Location / Cluster</label>
                  <input
                    type="text"
                    placeholder="e.g. City / Industrial Zone"
                    value={newPO.millLocation}
                    onChange={(e) => setNewPO({ ...newPO, millLocation: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Select Fabric Line to Replenish</label>
                <select
                  value={newPO.fabricId}
                  onChange={(e) => {
                    const f = fabrics.find((fab) => fab.id === e.target.value);
                    setNewPO({
                      ...newPO,
                      fabricId: e.target.value,
                      costPrice: f?.costPrice || 20,
                    });
                  }}
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                >
                  {fabrics.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} (Cost: {currency}{Number(f.costPrice || 0).toFixed(2)}/m)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Meters Ordered</label>
                  <input
                    type="number"
                    min="50"
                    step="50"
                    required
                    value={newPO.quantity}
                    onChange={(e) => setNewPO({ ...newPO, quantity: Number(e.target.value) })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Cost ({currency}/m)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={newPO.costPrice}
                    onChange={(e) => setNewPO({ ...newPO, costPrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Branch</label>
                  <select
                    value={newPO.locationId}
                    onChange={(e) => setNewPO({ ...newPO, locationId: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewPOModal(false);
                    setEditingPOId(null);
                  }}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded text-xs shadow-xs"
                >
                  {editingPOId ? 'Update PO' : 'Issue PO'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DISPATCH BALES & ENTER LOGISTICS */}
      {selectedOrderForDispatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Dispatch Wholesale Consignment</h3>
                <p className="text-[11px] text-slate-500 font-mono">Order #{selectedOrderForDispatch.orderNumber}</p>
              </div>
              <button onClick={() => setSelectedOrderForDispatch(null)} className="p-1 text-slate-400 hover:text-slate-600 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDispatch} className="space-y-2.5 text-xs">
              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Transporter / Logistics Carrier *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Courier / Freight Carrier"
                  value={transporterName}
                  onChange={(e) => setTransporterName(e.target.value)}
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Airway Bill / Tracking # *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. TRK-00001"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono font-bold text-xs focus:bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="bg-amber-50 p-2 rounded border border-amber-200 text-amber-900 text-[11px]">
                WhatsApp tracking update will be dispatched to <strong>{selectedOrderForDispatch.buyerName}</strong> (<span className="font-mono">{selectedOrderForDispatch.phone}</span>).
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedOrderForDispatch(null)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  Confirm Dispatch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE CONFIRMATION */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-xl max-w-sm w-full p-4 shadow-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <Trash2 className="w-4 h-4 text-rose-600" />
                Delete {deleteTarget.kind === 'wholesale' ? 'Wholesale Order' : 'Purchase Order'}
              </h3>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Are you sure you want to permanently delete <strong>{deleteTarget.label}</strong>? This removes it from your active database ({storeSettings.databaseConfig?.activeProvider === 'mysql' ? 'MySQL' : 'Firestore'}).
            </p>
            {deleteError && (
              <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{deleteError}</span>
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="flex-1 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold rounded text-xs flex items-center justify-center gap-1"
              >
                {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
