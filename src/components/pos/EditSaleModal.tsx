import React, { useState, useMemo } from 'react';
import {
  X,
  ShieldAlert,
  ShieldCheck,
  Lock,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Save,
  Printer,
  Calculator,
  User,
  Phone,
  Layers,
  ArrowRight,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { SaleTransaction, CartItem, FabricItem } from '../../types';
import { executePrintReceipt } from '../../utils/printReceipt';
import { getCurrencySymbol } from '../../utils/currencyUtils';

interface EditSaleModalProps {
  sale: SaleTransaction | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (updatedSale: SaleTransaction) => void;
}

export const EditSaleModal: React.FC<EditSaleModalProps> = ({
  sale,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const {
    staffUsers,
    currentUserId,
    fabrics,
    currentLocation,
    locations,
    storeSettings,
    updateSale,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const currentUser = useApp().currentUser;
  const isDirectlyAuthorized =
    currentUser?.role === 'store_manager' ||
    currentUser?.role === 'branch_admin' ||
    currentUser?.role === 'super_admin';

  // Authorization state
  const [authorizedBy, setAuthorizedBy] = useState<string>(
    isDirectlyAuthorized ? currentUser?.name || 'Manager' : ''
  );
  const [selectedApproverId, setSelectedApproverId] = useState<string>('');
  const [enteredPin, setEnteredPin] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [isUnlocked, setIsUnlocked] = useState<boolean>(isDirectlyAuthorized);

  // Editable fields
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [items, setItems] = useState<CartItem[]>([]);
  const [customNotes, setCustomNotes] = useState<string>('');
  const [editReason, setEditReason] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'upi' | 'credit'>('cash');
  const [selectedAddFabricId, setSelectedAddFabricId] = useState<string>('');
  const [isTaxEnabled, setIsTaxEnabled] = useState<boolean>(true);
  const [taxRate, setTaxRate] = useState<number>(storeSettings.defaultTaxRatePercent ?? 5);

  // Managers & Super Admins list
  const eligibleApprovers = useMemo(() => {
    return staffUsers.filter(
      (u) => u.role === 'store_manager' || u.role === 'branch_admin' || u.role === 'super_admin'
    );
  }, [staffUsers]);

  // Initialize state when sale changes
  React.useEffect(() => {
    if (sale) {
      setCustomerName(sale.customerName || '');
      setCustomerPhone(sale.customerPhone || '');
      // Deep clone items so modifications don't mutate original state directly
      setItems(
        sale.items.map((it) => ({
          ...it,
          fabric: { ...it.fabric },
        }))
      );
      setCustomNotes(sale.customNotes || sale.notes || '');
      setEditReason('');
      setAuthError('');
      setFormError('');
      const initialTaxActive = sale.isTaxEnabled !== undefined
        ? sale.isTaxEnabled
        : (sale.taxTotal || 0) > 0 && storeSettings.isTaxEnabled !== false;
      setIsTaxEnabled(initialTaxActive);
      const initialRate = sale.taxBreakdown?.[0]?.taxRate ?? (storeSettings.defaultTaxRatePercent ?? 5);
      setTaxRate(initialRate);

      if (isDirectlyAuthorized) {
        setIsUnlocked(true);
        setAuthorizedBy(currentUser?.name || 'Manager');
      } else {
        setIsUnlocked(false);
        setAuthorizedBy('');
      }

      // Default payment method
      if (sale.payments?.creditHandExchange && sale.payments.creditHandExchange > 0) setPaymentMethod('credit');
      else if (sale.payments?.card && sale.payments.card > 0) setPaymentMethod('card');
      else if (sale.payments?.upiOnline && sale.payments.upiOnline > 0) setPaymentMethod('upi');
      else setPaymentMethod('cash');
    }
  }, [sale, isDirectlyAuthorized, currentUser, storeSettings]);

  if (!isOpen || !sale) return null;

  // Authorization Handler
  const handleVerifyApproval = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const approver = eligibleApprovers.find((u) => u.id === selectedApproverId);
    if (!approver) {
      setAuthError('Please select an approving Manager or Super Admin.');
      return;
    }

    // Strictly validate against the selected approver's assigned PIN (no backdoor overrides)
    const validPin = approver.pin;
    if (!validPin || enteredPin.trim() !== validPin) {
      setAuthError('Incorrect Security PIN. Authorization denied.');
      return;
    }

    setIsUnlocked(true);
    setAuthorizedBy(`${approver.name} (${approver.role === 'super_admin' ? 'Super Admin' : 'Manager'})`);
  };

  // Recalculations
  const subtotal = items.reduce((sum, it) => sum + (it.unitPrice || 0) * (it.quantity || 0), 0);
  const discountTotal = items.reduce((sum, it) => {
    const gross = (it.unitPrice || 0) * (it.quantity || 0);
    if (it.discountType === 'fixed') {
      return sum + Math.min(gross, Math.max(0, it.discountAmount || 0));
    }
    const pct = Math.min(100, Math.max(0, it.discountPercent || 0));
    return sum + gross * (pct / 100);
  }, 0);
  const taxableSubtotal = Math.max(0, subtotal - discountTotal);
  const effectiveTaxRate = isTaxEnabled && storeSettings.isTaxEnabled !== false ? taxRate : 0;
  const taxTotal = Math.round(taxableSubtotal * (effectiveTaxRate / 100) * 100) / 100;
  const grandTotal = Math.max(0, taxableSubtotal + taxTotal);

  // Line Item Handlers
  const handleQuantityChange = (index: number, newQty: number) => {
    const val = Math.max(0.1, isNaN(newQty) ? 0.1 : newQty);
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? {
              ...item,
              quantity: Math.round(val * 100) / 100,
              totalPrice: Math.round(val * item.unitPrice * 100) / 100,
            }
          : item
      )
    );
  };

  const handleUnitPriceChange = (index: number, newPrice: number) => {
    const val = Math.max(0, isNaN(newPrice) ? 0 : newPrice);
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? {
              ...item,
              unitPrice: Math.round(val * 100) / 100,
              totalPrice: Math.round(val * item.quantity * 100) / 100,
            }
          : item
      )
    );
  };

  const handleRemoveItem = (index: number) => {
    if (items.length <= 1) {
      setFormError('A sale invoice must contain at least one item. If you wish to void the entire sale, please use Return/Refund or void actions.');
      return;
    }
    setFormError('');
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddItem = (fabricId: string) => {
    const fabric = fabrics.find((f) => f.id === fabricId);
    if (!fabric) return;

    const newItem: CartItem = {
      fabric,
      quantity: 1,
      unitPrice: fabric.retailPrice || 0,
      discountPercent: 0,
      taxRatePercent: fabric.taxRatePercent || 0,
    };

    setItems((prev) => [...prev, newItem]);
    setSelectedAddFabricId('');
  };

  // Save changes
  const handleSave = (shouldReprint = false) => {
    setFormError('');
    if (!isUnlocked) {
      setAuthError('Manager or Super Admin approval is strictly required to finalize changes.');
      return;
    }

    if (items.length === 0) {
      setFormError('Cannot save an invoice without items.');
      return;
    }

    if (!editReason.trim()) {
      setFormError('Please enter a brief reason for editing this sale (required for the audit log).');
      return;
    }

    const saleLocation = locations.find((l) => l.id === sale.locationId) || currentLocation;

    const updatedSaleData: Partial<SaleTransaction> = {
      customerName: customerName.trim() || 'Walk-in Retail',
      customerPhone: customerPhone.trim(),
      items,
      subtotal,
      discountTotal,
      taxTotal,
      isTaxEnabled: isTaxEnabled && storeSettings.isTaxEnabled !== false,
      taxBreakdown: [
        {
          taxRate: effectiveTaxRate,
          taxableAmount: taxableSubtotal,
          taxAmount: taxTotal,
        },
      ],
      grandTotal,
      customNotes: customNotes.trim(),
      payments: {
        cash: paymentMethod === 'cash' ? grandTotal : 0,
        card: paymentMethod === 'card' ? grandTotal : 0,
        cheque: 0,
        creditHandExchange: paymentMethod === 'credit' ? grandTotal : 0,
        upiOnline: paymentMethod === 'upi' ? grandTotal : 0,
      },
      paymentStatus: paymentMethod === 'credit' ? 'credit' : 'paid',
    };

    updateSale(sale.id, updatedSaleData, authorizedBy, editReason.trim());

    const updatedSaleFull: SaleTransaction = {
      ...sale,
      ...updatedSaleData,
    } as SaleTransaction;

    if (shouldReprint) {
      executePrintReceipt(
        {
          invoiceNumber: sale.invoiceNumber,
          date: sale.date,
          cashierName: sale.cashierName,
          customerName: updatedSaleData.customerName || 'Walk-in',
          customerPhone: updatedSaleData.customerPhone,
          items,
          subtotal,
          taxTotal,
          isTaxEnabled: updatedSaleData.isTaxEnabled,
          discountTotal,
          grandTotal,
          paymentMethod,
          notes: `[REVISED] ${customNotes.trim()}`,
        },
        storeSettings,
        saleLocation
      );
    }

    if (onSuccess) {
      onSuccess(updatedSaleFull);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold">Edit Sale Invoice</h2>
                <span className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-indigo-900/60 text-indigo-300 font-bold border border-indigo-700">
                  #{sale.invoiceNumber}
                </span>
                {isUnlocked ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Approval Granted
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    <Lock className="w-3.5 h-3.5" />
                    Approval Required
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Original Date: {sale.date} • Cashier: {sale.cashierName || 'Staff'} • Controlled revision with stock sync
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

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Manager / Super Admin Approval Gate */}
          {!isUnlocked ? (
            <div className="p-5 bg-amber-50 border border-amber-200 rounded-2xl shadow-xs">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <h3 className="text-sm font-bold text-amber-950">
                    Manager or Super Admin Authorization Required
                  </h3>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Modifying completed sales transactions alters financial records and inventory quantities. Please have an authorized Manager or Super Admin enter their PIN to unlock editing.
                  </p>

                  <form onSubmit={handleVerifyApproval} className="mt-4 flex flex-col sm:flex-row gap-3">
                    <div className="flex-1">
                      <label className="block text-[11px] font-bold text-amber-900 mb-1">
                        Select Authorizing Manager / Admin *
                      </label>
                      <select
                        value={selectedApproverId}
                        onChange={(e) => setSelectedApproverId(e.target.value)}
                        required
                        className="w-full px-3 py-2 bg-white border border-amber-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        <option value="">-- Select Manager or Super Admin --</option>
                        {eligibleApprovers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.role === 'super_admin' ? 'Super Admin' : 'Store Manager'})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="w-full sm:w-44">
                      <label className="block text-[11px] font-bold text-amber-900 mb-1">
                        Security PIN *
                      </label>
                      <div className="relative">
                        <KeyRound className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 top-2.5" />
                        <input
                          type="password"
                          placeholder="Enter PIN (e.g. 1234)"
                          value={enteredPin}
                          onChange={(e) => setEnteredPin(e.target.value)}
                          required
                          className="w-full pl-8 pr-3 py-2 bg-white border border-amber-300 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                      </div>
                    </div>

                    <div className="sm:self-end">
                      <button
                        type="submit"
                        className="w-full sm:w-auto px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>Authorize & Unlock</span>
                      </button>
                    </div>
                  </form>

                  {authError && (
                    <div className="mt-3 text-xs font-bold text-rose-600 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{authError}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>Authorized by:</strong> {authorizedBy}
                </span>
              </div>
              <span className="text-[11px] text-emerald-700 font-semibold">
                Stock changes will automatically adjust inventory upon saving.
              </span>
            </div>
          )}

          {/* Validation error banner */}
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs font-semibold text-rose-700">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{formError}</span>
            </div>
          )}

          {/* Customer Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-slate-500" />
                <span>Customer Name</span>
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Walk-in Customer"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold focus:outline-none focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-slate-500" />
                <span>Customer Phone</span>
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+94 77 123 4567"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono font-semibold focus:outline-none focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          {/* Line Items Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
            <div className="p-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-indigo-600" />
                <span>Billed Products & Quantities</span>
              </span>

              {isUnlocked && (
                <div className="flex items-center gap-2">
                  <select
                    value={selectedAddFabricId}
                    onChange={(e) => {
                      if (e.target.value) handleAddItem(e.target.value);
                    }}
                    className="px-2.5 py-1 text-xs border border-indigo-300 rounded-md bg-white text-indigo-900 font-semibold focus:outline-none"
                  >
                    <option value="">+ Add Product from Inventory...</option>
                    {fabrics.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.productType === 'ready_made' ? 'Ready-Made' : 'Yards'}) - {currency}{f.retailPrice}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Item Details</th>
                    <th className="py-2.5 px-3">Type / Unit</th>
                    <th className="py-2.5 px-3 text-center">Quantity</th>
                    <th className="py-2.5 px-3 text-right">Unit Price</th>
                    <th className="py-2.5 px-3 text-right">Line Total</th>
                    {isUnlocked && <th className="py-2.5 px-3 text-center w-12">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((it, idx) => {
                    const isReadyMade = it.fabric?.productType === 'ready_made';
                    const unitLabel = isReadyMade ? 'Pcs' : 'Yards';
                    const lineTotal = (it.unitPrice || 0) * (it.quantity || 0);

                    return (
                      <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{it.fabric?.name || 'Textile Item'}</div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            SKU: {it.fabric?.code} • Barcode: {it.fabric?.barcode || 'N/A'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                              isReadyMade
                                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                : 'bg-blue-100 text-blue-800 border border-blue-200'
                            }`}
                          >
                            {isReadyMade ? 'Ready-Made (Pcs)' : 'Continuous (Yards)'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {isUnlocked ? (
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                step={isReadyMade ? '1' : '0.25'}
                                min={isReadyMade ? '1' : '0.1'}
                                value={it.quantity}
                                onChange={(e) => handleQuantityChange(idx, parseFloat(e.target.value) || 0)}
                                className="w-20 px-2 py-1 border border-slate-300 rounded font-mono font-bold text-center text-xs focus:ring-1 focus:ring-indigo-500"
                              />
                              <span className="text-[10px] text-slate-500 font-medium">{unitLabel}</span>
                            </div>
                          ) : (
                            <span className="font-mono font-bold text-slate-800">
                              {it.quantity} {unitLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {isUnlocked ? (
                            <div className="inline-flex items-center gap-1 justify-end">
                              <span className="text-slate-400 font-mono">{currency}</span>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={it.unitPrice}
                                onChange={(e) => handleUnitPriceChange(idx, parseFloat(e.target.value) || 0)}
                                className="w-20 px-2 py-1 border border-slate-300 rounded font-mono font-bold text-right text-xs focus:ring-1 focus:ring-indigo-500"
                              />
                            </div>
                          ) : (
                            <span className="font-mono font-semibold text-slate-700">
                              {currency} {it.unitPrice.toFixed(2)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          {currency} {lineTotal.toFixed(2)}
                        </td>
                        {isUnlocked && (
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              title="Remove item from bill"
                              className="p-1 rounded text-rose-500 hover:bg-rose-50 hover:text-rose-700 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Financial Calculation & Payment */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <span className="text-xs font-bold text-slate-700 block mb-1">Financial Totals</span>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Items Subtotal:</span>
                <span className="font-mono font-bold text-slate-800">{currency} {subtotal.toFixed(2)}</span>
              </div>

              {/* Tax Toggle & Rate Selector */}
              <div className="p-2 rounded-lg bg-white border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Tax / GST:</span>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isTaxEnabled && storeSettings.isTaxEnabled !== false}
                      onChange={(e) => setIsTaxEnabled(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-7 h-4 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-indigo-600"></div>
                    <span className="ml-1.5 text-[11px] font-bold text-slate-600">
                      {isTaxEnabled && storeSettings.isTaxEnabled !== false ? 'Enabled' : 'Disabled'}
                    </span>
                  </label>
                </div>
                {isTaxEnabled && storeSettings.isTaxEnabled !== false ? (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <label className="text-[10px] text-slate-500 font-bold">Tax Slab:</label>
                    <select
                      value={taxRate}
                      onChange={(e) => setTaxRate(Number(e.target.value))}
                      className="text-xs py-0.5 px-2 border border-slate-300 rounded bg-white text-slate-800 font-mono font-bold"
                    >
                      {(storeSettings.customTaxSlabs || []).map((slab) => (
                        <option key={slab.id} value={slab.rate}>
                          {slab.name} ({slab.rate}%)
                        </option>
                      ))}
                      <option value={0}>0% Zero-Rated</option>
                      <option value={5}>5% Standard</option>
                      <option value={12}>12% Luxury</option>
                      <option value={18}>18% High</option>
                      <option value={28}>28% Couture</option>
                    </select>
                  </div>
                ) : null}
              </div>

              <div className="flex justify-between text-xs text-slate-600">
                <span>Tax Total:</span>
                <span className="font-mono font-bold text-slate-800">
                  {effectiveTaxRate > 0 ? `+${currency} ${taxTotal.toFixed(2)}` : `${currency} 0.00 (Exempt)`}
                </span>
              </div>
              {discountTotal > 0 && (
                <div className="flex justify-between text-xs text-amber-700">
                  <span>Discounts Applied:</span>
                  <span className="font-mono font-bold">-{currency} {discountTotal.toFixed(2)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-300 flex justify-between text-sm font-black text-indigo-950">
                <span>New Grand Total:</span>
                <span className="font-mono text-base text-indigo-600">{currency} {grandTotal.toFixed(2)}</span>
              </div>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <span className="text-xs font-bold text-slate-700 block mb-1">Payment Method</span>
              <div className="grid grid-cols-2 gap-2">
                {(['cash', 'card', 'upi', 'credit'] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    disabled={!isUnlocked}
                    onClick={() => setPaymentMethod(method)}
                    className={`py-2 px-3 rounded-lg text-xs font-bold capitalize transition-all border ${
                      paymentMethod === method
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 disabled:opacity-50'
                    }`}
                  >
                    {method === 'upi' ? 'UPI / Online' : method}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 pt-1">
                Amount settled will be recorded as <strong>{currency} {grandTotal.toFixed(2)}</strong> via {paymentMethod}.
              </p>
            </div>
          </div>

          {/* Revision Reason & Notes */}
          {isUnlocked && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Reason for Bill Revision * <span className="text-slate-500 font-normal">(Recorded in permanent audit trail)</span>
                </label>
                <input
                  type="text"
                  required
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="e.g. Customer requested length reduction by 0.5m, manager approved price match"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-indigo-500 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Additional Bill Notes / Memo <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Notes printed on customer receipt"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-indigo-500 bg-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {isUnlocked ? (
              <span className="text-emerald-700 font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Ready to commit edits with approval logging
              </span>
            ) : (
              <span className="text-amber-700 font-medium flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" />
                Enter manager credentials to unlock saving
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              Cancel
            </button>

            {isUnlocked && (
              <>
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="px-4 py-2 border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Save & Reprint</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
