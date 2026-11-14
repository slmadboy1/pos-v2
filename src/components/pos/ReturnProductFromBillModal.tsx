import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { SaleTransaction, FabricItem } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  RotateCcw,
  Search,
  CheckCircle2,
  X,
  FileText,
  Calendar,
  User,
  Phone,
  Tag,
  Minus,
  Plus,
  ArrowDownLeft,
  ChevronRight,
  AlertCircle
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
  const { sales, fabrics, addReturnItemToCart, storeSettings, locations, currentLocation } = useApp();
  const currency = getCurrencySymbol(storeSettings);

  const [searchQuery, setSearchQuery] = useState(prefillInvoiceNumber || '');
  const [selectedSale, setSelectedSale] = useState<SaleTransaction | null>(null);

  // Per-item return configuration within the selected sale: item index -> { qty: number, reason: string }
  const [returnConfigs, setReturnConfigs] = useState<Record<number, { qty: number; reason: string }>>({});

  // Filter sales based on user search query
  const filteredSales = useMemo(() => {
    if (!searchQuery.trim()) {
      // Show recent sales
      return [...sales]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 8);
    }
    const q = searchQuery.toLowerCase().trim().replace(/^#/, '');
    return sales.filter(
      (s) =>
        (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(q)) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.customerPhone && s.customerPhone.includes(q))
    );
  }, [sales, searchQuery]);

  // Select a bill
  const handleSelectSale = (sale: SaleTransaction) => {
    setSelectedSale(sale);
    const initialConfigs: Record<number, { qty: number; reason: string }> = {};
    (sale.items || []).forEach((it, idx) => {
      // Default to returning 1 unit (or max quantity if less than 1)
      const defaultQty = Math.min(it.quantity, 1);
      initialConfigs[idx] = {
        qty: defaultQty,
        reason: 'Customer Return / Changed Mind',
      };
    });
    setReturnConfigs(initialConfigs);
  };

  // Update return qty for a specific item
  const handleQtyChange = (idx: number, newQty: number, maxQty: number) => {
    const clamped = Math.max(0.25, Math.min(maxQty, parseFloat(newQty.toFixed(2))));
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

  // Calculate total deduction across all configured items in this bill
  const totalConfiguredDeduction = useMemo(() => {
    if (!selectedSale || !selectedSale.items) return 0;
    return selectedSale.items.reduce((sum, item, idx) => {
      const cfg = returnConfigs[idx];
      const qty = cfg ? cfg.qty : Math.min(item.quantity, 1);
      return sum + qty * item.unitPrice;
    }, 0);
  }, [selectedSale, returnConfigs]);

  // Add the single return item into POS receipt/cart
  const handleTakeItemToReceipt = (itemIndex: number) => {
    if (!selectedSale) return;
    const cartItem = selectedSale.items[itemIndex];
    if (!cartItem) return;

    const config = returnConfigs[itemIndex] || {
      qty: Math.min(cartItem.quantity, 1),
      reason: 'Customer Return',
    };

    // Locate matching fabric or build fallback
    const targetFabric: FabricItem =
      cartItem.fabric ||
      fabrics.find((f) => f.id === (cartItem as any).fabricId) || {
        id: (cartItem as any).fabricId || `ret_${Date.now()}`,
        name: (cartItem as any).name || (cartItem as any).fabric?.name || 'Returned Product',
        code: (cartItem as any).code || 'RET-01',
        category: 'Fabrics',
        unit: 'meters',
        costPrice: cartItem.unitPrice * 0.7,
        retailPrice: cartItem.unitPrice,
        stockByLocation: {},
        minStockAlert: 5,
        barcode: `RET-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };

    const unitPrice = cartItem.unitPrice;
    const deductedAmount = config.qty * unitPrice;

    const originLoc = locations.find((l) => l.id === selectedSale.locationId);
    const originLocName = originLoc?.name || selectedSale.locationId || 'Origin Branch';

    addReturnItemToCart(
      targetFabric,
      config.qty,
      unitPrice,
      selectedSale.invoiceNumber,
      config.reason,
      selectedSale.locationId,
      originLocName
    );

    onProductTakenToReceipt(
      targetFabric.name,
      config.qty,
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

  // Add all items in this bill into the POS receipt/cart
  const handleTakeAllItemsToReceipt = () => {
    if (!selectedSale || !selectedSale.items) return;
    let totalDeducted = 0;
    const originLoc = locations.find((l) => l.id === selectedSale.locationId);
    const originLocName = originLoc?.name || selectedSale.locationId || 'Origin Branch';

    selectedSale.items.forEach((cartItem, idx) => {
      const config = returnConfigs[idx] || {
        qty: Math.min(cartItem.quantity, 1),
        reason: 'Customer Return / Changed Mind',
      };
      const targetFabric: FabricItem =
        cartItem.fabric ||
        fabrics.find((f) => f.id === (cartItem as any).fabricId) || {
          id: (cartItem as any).fabricId || `ret_${Date.now()}_${idx}`,
          name: (cartItem as any).name || (cartItem as any).fabric?.name || 'Returned Product',
          code: (cartItem as any).code || 'RET-01',
          category: 'Fabrics',
          unit: 'meters',
          costPrice: cartItem.unitPrice * 0.7,
          retailPrice: cartItem.unitPrice,
          stockByLocation: {},
          minStockAlert: 5,
          barcode: `RET-${Date.now()}-${idx}`,
          createdAt: new Date().toISOString(),
        };
      const unitPrice = cartItem.unitPrice;
      const deductedAmount = config.qty * unitPrice;
      totalDeducted += deductedAmount;
      addReturnItemToCart(
        targetFabric,
        config.qty,
        unitPrice,
        selectedSale.invoiceNumber,
        config.reason,
        selectedSale.locationId,
        originLocName
      );
    });

    onProductTakenToReceipt(
      `All items from Bill #${selectedSale.invoiceNumber}`,
      selectedSale.items.length,
      totalDeducted,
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

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Return Product from Bill"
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
                <span>Return Product from Bill</span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-white/25 text-white">
                  Deduct from Receipt
                </span>
              </h2>
              <p className="text-xs text-amber-100">
                Select past invoice, pick product to return, and deduct its price directly on the current sale receipt.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/20 text-white transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {/* Bill Search Bar */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-slate-500" />
              <span>Search Past Bill / Invoice</span>
            </label>
            <div className="relative">
              <input
                type="text"
                value={searchQuery || ''}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Enter Bill # (e.g. 2623001), Customer Name, or Phone..."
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

          {/* Quick Recent Bills Picker if no bill is selected yet */}
          {!selectedSale && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>{searchQuery.trim() ? `Search Results (${filteredSales.length})` : 'Recent Invoices'}</span>
                <span className="text-[11px]">Click a bill to inspect items</span>
              </div>

              {filteredSales.length === 0 ? (
                <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-2xl">
                  <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-700">No invoices matched "{searchQuery}"</p>
                  <p className="text-xs text-slate-500 mt-0.5">Please check invoice number or customer telephone.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto p-1">
                  {filteredSales.map((sale) => {
                    const saleLoc = locations.find((l) => l.id === sale.locationId);
                    const isCrossBranch = sale.locationId && sale.locationId !== currentLocation.id;

                    return (
                      <button
                        key={sale.id}
                        type="button"
                        onClick={() => handleSelectSale(sale)}
                        className="p-3 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/50 transition-all text-left flex flex-col justify-between group cursor-pointer shadow-2xs"
                      >
                        <div className="flex items-center justify-between w-full">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-bold text-xs text-slate-900 group-hover:text-amber-700">
                              #{sale.invoiceNumber}
                            </span>
                            {(sale.paymentStatus === 'credit' || (sale.payments?.creditHandExchange || 0) > 0) && (
                              <span className="text-[9px] bg-indigo-100 text-indigo-800 font-bold px-1.5 py-0.2 rounded border border-indigo-200 uppercase">
                                Credit Bill
                              </span>
                            )}
                            {isCrossBranch && (
                              <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.2 rounded border border-amber-200">
                                🔄 Cross-Branch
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
                            <span>📍 {saleLoc?.name || 'Branch Showroom'}</span>
                            <span>{(sale.items || []).length} items</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Selected Bill Items View */}
          {selectedSale && (
            <div className="space-y-3">
              {/* Selected Bill Banner */}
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
                      {selectedSale.locationId && selectedSale.locationId !== currentLocation.id && (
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

              {/* Cross-Branch Alert Banner if purchased at another location */}
              {selectedSale.locationId && selectedSale.locationId !== currentLocation.id && (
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
                      Originally bought at <strong>{locations.find((l) => l.id === selectedSale.locationId)?.name || selectedSale.locationId}</strong>, now returning at <strong>{currentLocation.name}</strong>.
                    </p>
                    <p className="text-[10px] text-amber-700">
                      ✓ Returned products will be automatically added/restocked into <strong>{currentLocation.name}</strong> inventory.<br />
                      ✓ An automatic Inter-Branch Settlement Entry will be recorded so both branch accounts balance.
                    </p>
                  </div>
                </div>
              )}

              {/* Items List */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span>Products in this Bill:</span>
                    <span className="text-[10px] bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full font-bold">
                      Deducting: {currency} {totalConfiguredDeduction.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedSale.items.length > 1 && (
                      <button
                        type="button"
                        onClick={handleTakeAllItemsToReceipt}
                        className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95 transition-all"
                        title="Take all items from this bill into current receipt and deduct total"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Take All Items (-{currency} {totalConfiguredDeduction.toFixed(2)})</span>
                      </button>
                    )}
                    <span className="text-slate-400 font-normal text-[11px] hidden sm:inline">
                      Choose quantity &amp; click 'Take to Receipt'
                    </span>
                  </div>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {(selectedSale.items || []).map((item, idx) => {
                    const cfg = returnConfigs[idx] || {
                      qty: Math.min(item.quantity, 1),
                      reason: 'Customer Return / Changed Mind',
                    };
                    const unitPrice = item.unitPrice;
                    const deductedTotal = cfg.qty * unitPrice;

                    return (
                      <div
                        key={idx}
                        className="p-3 bg-white rounded-xl border border-slate-200 hover:border-amber-400 shadow-2xs space-y-2 transition-all"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-slate-900 truncate">
                              {item.fabric?.name || (item as any).name || 'Fabric Product'}
                            </h4>
                            <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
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
                              <span>Purchased: {item.quantity}m</span>
                              <span>•</span>
                              <span className="font-mono">Rate: {currency} {unitPrice.toFixed(2)}</span>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-xs font-bold text-rose-600 font-mono">
                              -{currency} {deductedTotal.toFixed(2)}
                            </div>
                            <span className="text-[10px] text-slate-400">deduction</span>
                          </div>
                        </div>

                        {/* Quantity & Return Reason Row */}
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-600 font-medium">Return Qty:</span>
                            <div className="inline-flex items-center border border-slate-300 rounded-lg bg-slate-50 overflow-hidden">
                              <button
                                type="button"
                                onClick={() => handleQtyChange(idx, cfg.qty - 0.5, item.quantity)}
                                className="px-2 py-1 text-slate-600 hover:bg-slate-200 transition-colors"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                step="0.25"
                                min="0.25"
                                max={item.quantity}
                                value={cfg?.qty ?? ''}
                                onChange={(e) =>
                                  handleQtyChange(
                                    idx,
                                    parseFloat(e.target.value) || 0.25,
                                    item.quantity
                                  )
                                }
                                className="w-14 text-center font-mono font-bold text-xs bg-white py-1 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleQtyChange(idx, (cfg?.qty || 1) + 0.5, item.quantity)}
                                className="px-2 py-1 text-slate-600 hover:bg-slate-200 transition-colors"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleQtyChange(idx, item.quantity, item.quantity)}
                              className="text-[10px] font-bold text-amber-700 hover:text-amber-900 underline"
                            >
                              Return All ({item.quantity}m)
                            </button>
                          </div>

                          {/* Reason Selector */}
                          <div className="flex-1 min-w-[140px]">
                            <select
                              value={cfg?.reason || 'Customer Return / Changed Mind'}
                              onChange={(e) => handleReasonChange(idx, e.target.value)}
                              className="w-full text-xs py-1 px-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-amber-500"
                            >
                              <option value="Customer Return / Changed Mind">Customer Return / Changed Mind</option>
                              <option value="Fabric Defect / Stain / Damage">Fabric Defect / Stain / Damage</option>
                              <option value="Color / Shade Mismatch">Color / Shade Mismatch</option>
                              <option value="Excess Material / Wrong Cut">Excess Material / Wrong Cut</option>
                            </select>
                          </div>

                          {/* Action Button */}
                          <button
                            type="button"
                            onClick={() => handleTakeItemToReceipt(idx)}
                            className="px-3 py-1.5 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-95"
                          >
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                            <span>Take to Current Bill (-{currency} {deductedTotal.toFixed(2)})</span>
                          </button>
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
            <span>Taking a returned item to receipt deducts its price from the current bill total automatically.</span>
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
