import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Supplier,
  VendorReturn,
  VendorReturnItem,
  VendorReturnReason,
} from '../../types';
import {
  RotateCcw,
  X,
  Plus,
  Trash2,
  Printer,
  AlertCircle,
  Truck,
  Building2,
  FileText,
  DollarSign,
  PackageX,
  CheckCircle2,
} from 'lucide-react';
import { executePrintDebitNote } from '../../utils/printReceipt';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { getFabricBranchStock } from '../../utils/productInventoryUtils';

interface VendorReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  preSelectedSupplier?: Supplier | null;
  onSuccess?: (rtv: VendorReturn) => void;
}

const REASON_OPTIONS: { id: VendorReturnReason; label: string }[] = [
  { id: 'manufacturing_defect', label: 'Manufacturing Defect (Broken Warp/Weft/Weave)' },
  { id: 'color_bleeding', label: 'Color Bleeding / Dyeing Shading Inconsistency' },
  { id: 'damaged_in_transit', label: 'Damaged in Transit / Crushed Bolt' },
  { id: 'off_spec_gsm', label: 'Off-Spec GSM / Width Mismatch' },
  { id: 'excess_consignment_return', label: 'Excess Unsold Consignment / Buyback Return' },
  { id: 'wrong_item', label: 'Wrong SKU / Fabric Quality Supplied' },
  { id: 'other', label: 'Other Rejection / Inspection Failure' },
];

export const VendorReturnModal: React.FC<VendorReturnModalProps> = ({
  isOpen,
  onClose,
  preSelectedSupplier,
  onSuccess,
}) => {
  const {
    suppliers,
    locations,
    currentLocation,
    fabrics,
    storeSettings,
    createVendorReturn,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(
    preSelectedSupplier?.id || (suppliers[0]?.id ?? '')
  );
  const [selectedLocationId, setSelectedLocationId] = useState<string>(
    currentLocation?.id || (locations[0]?.id ?? '')
  );
  const [purchaseOrderId, setPurchaseOrderId] = useState<string>('');
  const [settlementType, setSettlementType] = useState<VendorReturn['settlementType']>(
    'debit_note_payable_deduction'
  );
  const [transporterName, setTransporterName] = useState<string>('');
  const [lrDocketNumber, setLrDocketNumber] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Items to return
  const [items, setItems] = useState<VendorReturnItem[]>([]);

  // Item form state
  const [fabricSearch, setFabricSearch] = useState<string>('');
  const [selectedFabricId, setSelectedFabricId] = useState<string>('');
  const [itemQty, setItemQty] = useState<number>(5);
  const [itemCostPrice, setItemCostPrice] = useState<number>(0);
  const [itemReason, setItemReason] = useState<VendorReturnReason>('manufacturing_defect');
  const [itemDefectNote, setItemDefectNote] = useState<string>('');

  // Created RTV for printing
  const [createdRtv, setCreatedRtv] = useState<VendorReturn | null>(null);
  const [rtvError, setRtvError] = useState<string | null>(null);

  // Available fabrics for current location (filtered by search when catalog is large)
  const availableFabrics = useMemo(() => {
    const q = fabricSearch.trim().toLowerCase();
    const mapped = fabrics.map((f) => ({
      ...f,
      stockAtLocation: getFabricBranchStock(f, selectedLocationId),
    }));
    const filtered = q
      ? mapped.filter(
          (f) =>
            (f.name || '').toLowerCase().includes(q) ||
            (f.code || '').toLowerCase().includes(q) ||
            (f.barcode || '').toLowerCase().includes(q)
        )
      : mapped;
    return filtered.slice(0, 150);
  }, [fabrics, selectedLocationId, fabricSearch]);

  // Handle fabric selection in item builder
  const handleSelectFabric = (fabId: string) => {
    setSelectedFabricId(fabId);
    const found = fabrics.find((f) => f.id === fabId);
    if (found) {
      setItemCostPrice(found.costPrice || 0);
      const stock = getFabricBranchStock(found, selectedLocationId);
      if (stock > 0 && itemQty > stock) {
        setItemQty(Math.min(stock, 10));
      }
    }
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    setRtvError(null);
    if (!selectedFabricId) {
      setRtvError('Please select a fabric to return');
      return;
    }

    const fabric = fabrics.find((f) => f.id === selectedFabricId);
    if (!fabric) return;

    if (itemQty <= 0) {
      setRtvError('Return quantity must be greater than 0');
      return;
    }

    const lineTotal = Number((itemQty * itemCostPrice).toFixed(2));
    const newItem: VendorReturnItem = {
      id: `ritem_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      fabricId: fabric.id,
      fabricName: fabric.name,
      fabricCode: fabric.code || '',
      fabricSku: fabric.code || '',
      metersOrUnits: Number(itemQty),
      unit: fabric.unit || 'meters',
      unitCostPrice: Number(itemCostPrice),
      totalDebitAmount: lineTotal,
      returnReason: itemReason,
      defectNotes: itemDefectNote.trim() || undefined,
    };

    setItems((prev) => [...prev, newItem]);

    // Reset item form
    setSelectedFabricId('');
    setItemQty(5);
    setItemCostPrice(0);
    setItemDefectNote('');
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Calculations
  const totalMeters = useMemo(() => {
    return items.reduce((acc, item) => acc + item.metersOrUnits, 0);
  }, [items]);

  const totalDebitAmount = useMemo(() => {
    return Number(items.reduce((acc, item) => acc + item.totalDebitAmount, 0).toFixed(2));
  }, [items]);

  const activeSupplier = useMemo(() => {
    return suppliers.find((s) => s.id === selectedSupplierId) || suppliers[0];
  }, [suppliers, selectedSupplierId]);

  const activeLocation = useMemo(() => {
    return locations.find((l) => l.id === selectedLocationId) || locations[0];
  }, [locations, selectedLocationId]);

  const handleSubmitReturn = () => {
    setRtvError(null);
    if (!activeSupplier) {
      setRtvError('Please select a supplier');
      return;
    }
    if (items.length === 0) {
      setRtvError('Please add at least one fabric item to return to vendor');
      return;
    }

    const newRtv = createVendorReturn({
      supplierId: activeSupplier.id,
      supplierName: activeSupplier.name,
      supplierGstin: activeSupplier.taxNumber,
      supplierAddress: activeSupplier.address,
      supplierPhone: activeSupplier.phone,
      locationId: activeLocation.id,
      locationName: activeLocation.name,
      purchaseOrderId: purchaseOrderId.trim() || undefined,
      status: 'dispatched',
      settlementType,
      items,
      totalMeters,
      totalDebitAmount,
      transporterName: transporterName.trim() || undefined,
      lrDocketNumber: lrDocketNumber.trim() || undefined,
      notes: notes.trim() || undefined,
      approvedBy: 'Store Inventory Manager',
    });

    setCreatedRtv(newRtv);
    if (onSuccess) onSuccess(newRtv);
  };

  const handlePrint = () => {
    if (createdRtv) {
      executePrintDebitNote(createdRtv, storeSettings, activeLocation);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden my-6 flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-rose-900 via-rose-800 to-indigo-900 text-white p-4 sm:p-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center border border-white/20 shadow-inner">
              <RotateCcw className="w-5 h-5 text-rose-200" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black tracking-wide">
                  Return Goods to Vendor (RTV) & Debit Note
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-rose-500/30 text-rose-200 text-[10px] font-bold border border-rose-300/30">
                  Outward Rejection
                </span>
              </div>
              <p className="text-xs text-rose-100/80">
                Issue debit note, deduct payable balance, and release rejection stock back to weaver/supplier.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 text-xs text-slate-700">
          {rtvError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-rose-800">
              <div className="flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{rtvError}</span>
              </div>
              <button
                type="button"
                onClick={() => setRtvError(null)}
                className="text-rose-700 hover:text-rose-900 font-bold ml-2 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}
          {createdRtv ? (
            /* Success & Print Confirmation View */
            <div className="space-y-4 py-3 text-center">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-700 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900">
                  Return to Vendor Dispatched & Debit Note Generated!
                </h4>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Debit Note <strong>#{createdRtv.debitNoteNumber}</strong> (RTV #{createdRtv.returnNumber}) was recorded. Stock has been deducted and {currency} {Number(createdRtv.totalDebitAmount || 0).toFixed(2)} adjusted against supplier ledger.
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl max-w-md mx-auto text-left space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Supplier:</span>
                  <span className="font-bold text-slate-900">{createdRtv.supplierName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Debit Note Number:</span>
                  <span className="font-mono font-bold text-rose-700">{createdRtv.debitNoteNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Returned Quantity:</span>
                  <span className="font-bold text-slate-900">{createdRtv.totalMeters}m ({createdRtv.items.length} items)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Debit Claim:</span>
                  <span className="font-mono font-black text-rose-700 text-sm">
                    {currency} {Number(createdRtv.totalDebitAmount || 0).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Settlement Method:</span>
                  <span className="font-bold text-indigo-700">
                    {createdRtv.settlementType === 'debit_note_payable_deduction'
                      ? 'Deducted from Account Payable'
                      : createdRtv.settlementType === 'bank_refund'
                      ? 'Bank Remittance Refund'
                      : 'Replacement Stock'}
                  </span>
                </div>
              </div>

              <div className="flex justify-center gap-3 pt-3">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="px-4 py-2.5 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded-xl flex items-center gap-2 shadow-md cursor-pointer transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Official Debit Note / Return Slip</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl cursor-pointer transition-colors"
                >
                  Close & Done
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Top Row: Supplier & Location Origin */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Select Vendor / Textile Mill <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold text-slate-900 focus:ring-2 focus:ring-rose-500 focus:outline-none"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} (Payable: {currency} {(s.outstandingPayable || 0).toFixed(2)})
                      </option>
                    ))}
                  </select>
                  {activeSupplier && (
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      Current Owed: <strong className="text-rose-600">{currency} {(activeSupplier.outstandingPayable || 0).toFixed(2)}</strong> • Terms: {activeSupplier.paymentTermsDays || 0}d
                    </span>
                  )}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Dispatching Branch / Warehouse <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={selectedLocationId}
                    onChange={(e) => setSelectedLocationId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-semibold text-slate-900 focus:ring-2 focus:ring-rose-500 focus:outline-none"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.type})
                      </option>
                    ))}
                  </select>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Stock will be deducted from this location inventory.
                  </span>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Original PO or Purchase Bill #
                  </label>
                  <input
                    type="text"
                    value={purchaseOrderId}
                    onChange={(e) => setPurchaseOrderId(e.target.value)}
                    placeholder="e.g. PO-2026-089 or PB-4421"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-rose-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-1 block">
                    Optional reference for vendor matching.
                  </span>
                </div>
              </div>

              {/* Settlement Type Row */}
              <div className="p-3 bg-rose-50/50 border border-rose-200 rounded-xl">
                <label className="font-bold text-slate-800 block mb-1.5">
                  Settlement & Credit Accounting Preference
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'debit_note_payable_deduction',
                      title: 'Issue Debit Note (Deduct Balance)',
                      desc: 'Reduces outstanding payable on ledger instantly.',
                    },
                    {
                      id: 'bank_refund',
                      title: 'Bank Remittance / Cash Refund',
                      desc: 'Vendor sends money back to store account.',
                    },
                    {
                      id: 'replacement_stock',
                      title: 'Replacement Goods Lot',
                      desc: 'Vendor will ship replacement fabric.',
                    },
                  ].map((st) => (
                    <label
                      key={st.id}
                      className={`p-2.5 rounded-lg border cursor-pointer transition-all ${
                        settlementType === st.id
                          ? 'bg-white border-rose-600 ring-2 ring-rose-200 text-rose-950 font-semibold shadow-xs'
                          : 'bg-white/60 border-slate-200 text-slate-600 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="settlementType"
                          value={st.id}
                          checked={settlementType === st.id}
                          onChange={() => setSettlementType(st.id as any)}
                          className="w-3.5 h-3.5 text-rose-600"
                        />
                        <span className="font-bold text-xs">{st.title}</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1 pl-5">{st.desc}</p>
                    </label>
                  ))}
                </div>
              </div>

              {/* Item Builder Form */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <PackageX className="w-4 h-4 text-rose-600" />
                    <span>Add Rejected / Return Fabric Items</span>
                  </div>
                  <span className="text-[10px] text-slate-500">
                    Location: <strong>{activeLocation?.name}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-4 space-y-1">
                    <label className="font-semibold text-slate-700 block">
                      Fabric / SKU Selection
                    </label>
                    <input
                      type="text"
                      value={fabricSearch}
                      onChange={(e) => setFabricSearch(e.target.value)}
                      placeholder="Filter product name, SKU, barcode..."
                      className="w-full px-2.5 py-1 border border-slate-300 rounded-lg text-[11px] bg-white text-slate-900 focus:ring-2 focus:ring-rose-500 focus:outline-none"
                    />
                    <select
                      value={selectedFabricId}
                      onChange={(e) => handleSelectFabric(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-rose-500 focus:outline-none"
                    >
                      <option value="">-- Choose Fabric to Return ({availableFabrics.length}{fabrics.length > 150 && !fabricSearch ? '+' : ''}) --</option>
                      {availableFabrics.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.code}) - {f.unit === 'pieces' ? `${Math.round(f.stockAtLocation)} pcs` : `${f.stockAtLocation}m`} in stock
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="font-semibold text-slate-700 block mb-1">
                      Return Qty (Meters)
                    </label>
                    <input
                      type="number"
                      min={0.1}
                      step={0.1}
                      value={itemQty}
                      onChange={(e) => setItemQty(parseFloat(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-bold focus:ring-2 focus:ring-rose-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="font-semibold text-slate-700 block mb-1">
                      Unit Cost ({currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      value={itemCostPrice}
                      onChange={(e) => setItemCostPrice(parseFloat(e.target.value) || 0)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-bold focus:ring-2 focus:ring-rose-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="font-semibold text-slate-700 block mb-1">
                      Return Reason / Defect
                    </label>
                    <select
                      value={itemReason}
                      onChange={(e) => setItemReason(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-rose-500 focus:outline-none"
                    >
                      {REASON_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-9">
                    <input
                      type="text"
                      value={itemDefectNote}
                      onChange={(e) => setItemDefectNote(e.target.value)}
                      placeholder="Inspection remarks (e.g. warp snag at 12th meter, dye bleeding across border)..."
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-900 text-[11px] focus:ring-2 focus:ring-rose-500 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleAddItem}
                      disabled={!selectedFabricId}
                      className="w-full py-1.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white font-bold rounded-lg flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Item to RTV</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Items Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3 py-2 font-bold text-slate-700 flex justify-between items-center text-[11px]">
                  <span>Items Scheduled for Return ({items.length})</span>
                  <span>
                    Total: <strong>{totalMeters.toFixed(1)}m</strong> | Debit Claim: <strong className="text-rose-700 font-mono">{currency} {totalDebitAmount.toFixed(2)}</strong>
                  </span>
                </div>

                {items.length === 0 ? (
                  <div className="p-6 text-center text-slate-400">
                    <AlertCircle className="w-6 h-6 mx-auto mb-1 text-slate-300" />
                    <p>No return items added yet. Choose a fabric above to append.</p>
                  </div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] text-slate-500 font-bold uppercase">
                      <tr>
                        <th className="py-1.5 px-3">Fabric Item</th>
                        <th className="py-1.5 px-2 text-right">Return Qty</th>
                        <th className="py-1.5 px-2 text-right">Unit Cost</th>
                        <th className="py-1.5 px-2 text-right">Debit Total</th>
                        <th className="py-1.5 px-2">Reason</th>
                        <th className="py-1.5 px-2 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-[11px]">
                      {items.map((item, idx) => (
                        <tr key={item.id || idx} className="hover:bg-slate-50/60">
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900">{item.fabricName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{item.fabricSku}</div>
                            {item.defectNotes && (
                              <div className="text-[9px] text-rose-700 italic mt-0.5">
                                Note: {item.defectNotes}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-right font-bold text-slate-900">
                            {item.metersOrUnits} {item.unit}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-600 font-mono">
                            {currency} {Number(item.unitCostPrice || 0).toFixed(2)}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold text-rose-700">
                            {currency} {Number(item.totalDebitAmount || 0).toFixed(2)}
                          </td>
                          <td className="py-2 px-2">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px]">
                              {REASON_OPTIONS.find((r) => r.id === item.returnReason)?.label || item.returnReason}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="text-slate-400 hover:text-rose-600 p-1 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Logistics & Transporter Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Transporter / Freight Carrier
                  </label>
                  <input
                    type="text"
                    value={transporterName}
                    onChange={(e) => setTransporterName(e.target.value)}
                    placeholder="e.g. VRL Logistics / BlueDart Cargo"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-rose-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    LR / Bilty / Docket Number
                  </label>
                  <input
                    type="text"
                    value={lrDocketNumber}
                    onChange={(e) => setLrDocketNumber(e.target.value)}
                    placeholder="e.g. VRL-BLR-99882"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-rose-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Internal Return Notes / Remarks
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Mill agreed to credit note via phone"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-rose-500 focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer */}
        {!createdRtv && (
          <div className="bg-slate-50 border-t border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 text-xs">Total Debit Value:</span>
              <span className="text-base font-black font-mono text-rose-700">
                {currency} {totalDebitAmount.toFixed(2)}
              </span>
              <span className="text-[10px] text-slate-400">({totalMeters.toFixed(1)} meters)</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 font-semibold rounded-lg border border-slate-300 cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitReturn}
                disabled={items.length === 0}
                className="px-4 py-2 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white font-bold rounded-lg flex items-center gap-1.5 shadow-md cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Confirm Return & Issue Debit Note</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
