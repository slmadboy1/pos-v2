import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { SaleTransaction } from '../../types';
import {
  FileText,
  Search,
  Printer,
  RotateCcw,
  Clock,
  Plus,
  CheckCircle2,
  X,
  User,
  Phone,
  Calendar,
  Layers,
  MessageSquare,
  DollarSign,
  Edit3,
  ShieldCheck,
} from 'lucide-react';
import { executePrintReceipt } from '../../utils/printReceipt';
import { EditSaleModal } from './EditSaleModal';

interface BillTrackingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInitiateReturn?: (invoiceNumber: string) => void;
  initialSearchQuery?: string;
}

export const BillTrackingModal: React.FC<BillTrackingModalProps> = ({
  isOpen,
  onClose,
  onInitiateReturn,
  initialSearchQuery,
}) => {
  const { sales, addBillTrackingLog, storeSettings, currentLocation, checkModuleFeature } = useApp();
  const currency = storeSettings.currencySymbol || 'Rs';

  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');
  const [selectedInvoiceNumber, setSelectedInvoiceNumber] = useState<string | null>(null);
  const [newNote, setNewNote] = useState('');
  const [reprintedSaleId, setReprintedSaleId] = useState<string | null>(null);
  const [editingSale, setEditingSale] = useState<SaleTransaction | null>(null);

  useEffect(() => {
    if (isOpen && initialSearchQuery) {
      const q = initialSearchQuery.trim();
      setSearchQuery(q);
      const exactMatch = sales.find(
        (s) => s.invoiceNumber && s.invoiceNumber.toLowerCase() === q.toLowerCase()
      );
      setSelectedInvoiceNumber(exactMatch ? exactMatch.invoiceNumber : null);
    }
  }, [isOpen, initialSearchQuery, sales]);

  // Filter bills
  const filteredSales = useMemo(() => {
    if (!searchQuery.trim()) return sales.slice(0, 15);
    const q = searchQuery.toLowerCase().trim();
    return sales.filter(
      (s) =>
        (s.invoiceNumber && s.invoiceNumber.toLowerCase().includes(q)) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.customerPhone && s.customerPhone.includes(q)) ||
        (s.customNotes && s.customNotes.toLowerCase().includes(q))
    );
  }, [sales, searchQuery]);

  const activeSale = useMemo(() => {
    if (!selectedInvoiceNumber && filteredSales.length > 0) {
      return filteredSales[0];
    }
    return sales.find((s) => s.invoiceNumber === selectedInvoiceNumber) || null;
  }, [sales, selectedInvoiceNumber, filteredSales]);

  if (!isOpen) return null;

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSale || !newNote.trim()) return;
    addBillTrackingLog(activeSale.invoiceNumber, newNote.trim());
    setNewNote('');
  };

  const handleReprint = (sale: SaleTransaction) => {
    executePrintReceipt(
      {
        invoiceNumber: sale.invoiceNumber,
        date: sale.date,
        customerName: sale.customerName,
        customerPhone: sale.customerPhone,
        items: sale.items,
        subtotal: sale.subtotal,
        discountTotal: sale.discountTotal,
        itemDiscountsTotal: sale.discountTotal,
        additionalDiscount: sale.additionalDiscount,
        taxTotal: sale.taxTotal,
        grandTotal: sale.grandTotal,
        paymentMethod: sale.payments
          ? Object.keys(sale.payments)
              .filter(
                (k) =>
                  sale.payments[k as keyof typeof sale.payments] &&
                  Number(sale.payments[k as keyof typeof sale.payments]) > 0
              )
              .join(', ') || 'paid'
          : 'paid',
        notes: sale.customNotes || sale.notes,
      },
      storeSettings,
      currentLocation
    );
    setReprintedSaleId(sale.id);
    setTimeout(() => setReprintedSaleId(null), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden flex flex-col h-[88vh] animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center border border-sky-500/30">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Bill Tracking & Audit History</h2>
              <p className="text-xs text-slate-400">
                Track receipt lifecycle (format: <span className="font-mono text-sky-300">branchcodeyymmddxxx</span>), add notes, reprint, and verify returns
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

        {/* 2-Column Split: Bill Directory & Details */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Left Column: Search & Bill List */}
          <div className="w-full md:w-80 lg:w-96 border-r border-slate-200 flex flex-col bg-slate-50/50">
            <div className="p-3 border-b border-slate-200 bg-white">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Receipt # (e.g. MFS261110001), Name, Phone..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredSales.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No bills found matching search.
                </div>
              ) : (
                filteredSales.map((sale) => {
                  const isSelected = activeSale?.invoiceNumber === sale.invoiceNumber;
                  return (
                    <div
                      key={sale.id}
                      onClick={() => setSelectedInvoiceNumber(sale.invoiceNumber)}
                      className={`p-3 cursor-pointer transition-colors ${
                        isSelected ? 'bg-sky-100/70 border-l-4 border-sky-600' : 'hover:bg-slate-100/70 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-xs text-slate-900">
                          #{sale.invoiceNumber}
                        </span>
                        <span className="font-mono font-bold text-xs text-slate-800">
                          {currency} {(sale.grandTotal ?? 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 mt-1">
                        <span className="truncate max-w-[140px] font-medium">{sale.customerName || 'Walk-in'}</span>
                        <span className="text-slate-400">{sale.date ? sale.date.slice(5, 16) : ''}</span>
                      </div>
                      {sale.returnStatus && sale.returnStatus !== 'none' && (
                        <div className="mt-1">
                          <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800">
                            {sale.returnStatus.replace('_', ' ')}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Selected Bill Details & Timeline */}
          <div className="flex-1 flex flex-col overflow-y-auto bg-white p-4 sm:p-6 space-y-6">
            {activeSale ? (
              <>
                {/* Header Summary */}
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xl font-black font-mono tracking-tight text-slate-900">
                        Bill #{activeSale.invoiceNumber}
                      </span>
                      <span
                        className={`text-xs px-2.5 py-0.5 rounded-full font-bold uppercase ${
                          activeSale.paymentStatus === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : activeSale.paymentStatus === 'partial'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {activeSale.paymentStatus}
                      </span>
                      {activeSale.returnStatus && activeSale.returnStatus !== 'none' && (
                        <span className="text-xs px-2.5 py-0.5 rounded-full font-bold uppercase bg-amber-100 text-amber-900 border border-amber-300">
                          {activeSale.returnStatus.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 flex items-center gap-4">
                      <span>Date: {activeSale.date}</span>
                      <span>Cashier: {activeSale.cashierName || 'Terminal'}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleReprint(activeSale)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all ${
                        reprintedSaleId === activeSale.id
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'border-slate-300 hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <Printer className={`w-3.5 h-3.5 ${reprintedSaleId === activeSale.id ? 'text-emerald-600' : 'text-slate-600'}`} />
                      <span>{reprintedSaleId === activeSale.id ? 'Dispatched to Printer!' : 'Reprint Receipt'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditingSale(activeSale)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-300 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                      title="Edit sale details with Manager or Super Admin approval"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Sale</span>
                    </button>

                    {onInitiateReturn && checkModuleFeature('pos', 'returns') && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onInitiateReturn(activeSale.invoiceNumber);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Return / Exchange
                      </button>
                    )}
                  </div>
                </div>

                {/* Customer & Payment Meta */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-slate-400 uppercase font-bold block mb-1">Customer Information</span>
                    <p className="text-sm font-bold text-slate-800">{activeSale.customerName || 'Walk-in Retail'}</p>
                    {activeSale.customerPhone && (
                      <p className="text-slate-600 flex items-center gap-1 mt-0.5">
                        <Phone className="w-3 h-3 text-slate-400" />
                        {activeSale.customerPhone}
                      </p>
                    )}
                  </div>

                  <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="text-slate-400 uppercase font-bold block mb-1">Financial Settlement</span>
                    <p className="text-sm font-bold text-slate-800 font-mono">
                      Grand Total: {currency} {(activeSale.grandTotal ?? 0).toFixed(2)}
                    </p>
                    <p className="text-slate-600 mt-0.5">
                      Subtotal: {currency} {(activeSale.subtotal ?? 0).toFixed(2)} • Tax: {currency} {(activeSale.taxTotal ?? 0).toFixed(2)}
                    </p>
                  </div>
                </div>

                {/* Custom Bill Notes (if added at checkout) */}
                {activeSale.customNotes && (
                  <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl">
                    <span className="text-[11px] font-bold uppercase text-amber-800 block mb-0.5">
                      Customer / Cashier Custom Bill Note:
                    </span>
                    <p className="text-xs text-amber-950">{activeSale.customNotes}</p>
                  </div>
                )}

                {/* Items Purchased List */}
                <div>
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Items Billed ({(activeSale.items || []).length})
                  </h4>
                  <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 text-xs">
                    {(activeSale.items || []).map((it, idx) => {
                      const itemUnitPrice = it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0;
                      const itemTotal = (it as any).total ?? ((it.quantity || 1) * itemUnitPrice);
                      const fabricCode = it.fabric?.code || 'FAB';
                      const fabricName = it.fabric?.name || 'Fabric';
                      const unit = it.fabric?.unit || 'm';

                      return (
                        <div key={idx} className="p-2.5 flex items-center justify-between">
                          <div>
                            <span className="font-bold text-slate-900">{fabricName}</span>
                            <span className="text-slate-500 ml-2">
                              ({fabricCode} • {it.quantity}{unit} @ {currency} {itemUnitPrice.toFixed(2)}/{unit})
                            </span>
                          </div>
                          <span className="font-mono font-bold text-slate-800">{currency} {itemTotal.toFixed(2)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Bill Tracking Timeline */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Tracking Timeline & Notes History
                    </h4>
                    <span className="text-xs text-slate-400">
                      {activeSale.trackingLogs?.length || 1} logged events
                    </span>
                  </div>

                  <div className="space-y-2 border-l-2 border-slate-200 pl-4 ml-2">
                    {(activeSale.trackingLogs && activeSale.trackingLogs.length > 0
                      ? activeSale.trackingLogs
                      : [
                          {
                            timestamp: activeSale.date,
                            note: `Bill #${activeSale.invoiceNumber} created and issued to customer`,
                            operator: activeSale.cashierName || 'Cashier',
                          },
                        ]
                    ).map((log, index) => (
                      <div key={index} className="relative pb-2">
                        <div className="absolute -left-[21px] top-1 w-2.5 h-2.5 rounded-full bg-sky-600 border-2 border-white ring-2 ring-sky-100" />
                        <div className="text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-800">{log.operator || 'Staff'}</span>
                            <span className="text-slate-400 text-[11px]">{log.timestamp}</span>
                          </div>
                          <p className="text-slate-600 mt-0.5">{log.note}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Add New Tracking Note Form */}
                  <form onSubmit={handleAddNote} className="flex gap-2 pt-2">
                    <input
                      type="text"
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      placeholder="Add tracking note (e.g. Dispatched by courier #TRK123, Alteration requested, Customer contacted)..."
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      disabled={!newNote.trim()}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold disabled:opacity-50 flex items-center gap-1.5 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Note
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-center text-slate-400">
                <p>Select a bill from the left list to view tracking history.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Edit Sale Modal with Manager/Admin Approval */}
      <EditSaleModal
        sale={editingSale}
        isOpen={Boolean(editingSale)}
        onClose={() => setEditingSale(null)}
        onSuccess={(updated) => {
          setSelectedInvoiceNumber(updated.invoiceNumber);
        }}
      />
    </div>
  );
};
