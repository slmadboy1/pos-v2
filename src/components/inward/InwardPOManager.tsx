import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { InwardPurchaseOrder, GoodsReceivedNote, GoodsReceivedNoteItem } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { requestPrintPreview } from '../../utils/printReceipt';
import { generateGrnHtml } from '../../utils/printDocumentGenerators';
import {
  FileCheck,
  Plus,
  Search,
  Truck,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Calendar,
  Layers,
  ChevronRight,
  Printer,
  ShieldCheck,
  Building2,
  ArrowDownToLine,
  ExternalLink,
} from 'lucide-react';

export const InwardPOManager: React.FC = () => {
  const {
    inwardPurchaseOrders,
    addInwardPurchaseOrder,
    updateInwardPurchaseOrderStatus,
    goodsReceivedNotes,
    createGoodsReceivedNote,
    suppliers,
    fabrics,
    currentLocation,
    storeSettings,
    currentUser,
    navigationTarget,
    clearNavigationTarget,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const [activeSection, setActiveSection] = useState<'po' | 'grn'>('po');
  const [searchQuery, setSearchQuery] = useState('');

  // Handle incoming navigation from audit modal or external deep-links
  React.useEffect(() => {
    if (navigationTarget?.tab === 'purchase_orders') {
      const targetToken = (navigationTarget.billNumber || navigationTarget.filter || '').trim();
      const normToken = targetToken.toUpperCase();
      const matchesGrn =
        Boolean(normToken) &&
        goodsReceivedNotes.some((g) =>
          [g.grnNumber, g.vendorInvoiceNumber, g.supplierInvoiceNumber, g.id]
            .filter(Boolean)
            .some((v) => String(v).trim().toUpperCase() === normToken)
        );
      if (navigationTarget.subTab === 'grn' || matchesGrn || normToken.startsWith('GRN-')) {
        setActiveSection('grn');
      } else {
        setActiveSection('po');
      }
      if (targetToken) {
        setSearchQuery(targetToken);
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, goodsReceivedNotes, clearNavigationTarget]);

  const filteredInwardPOs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return inwardPurchaseOrders;
    return inwardPurchaseOrders.filter(
      (po) =>
        (po.poNumber || '').toLowerCase().includes(q) ||
        (po.supplierName || '').toLowerCase().includes(q) ||
        (po.notes || '').toLowerCase().includes(q) ||
        (po.items || []).some(
          (i) =>
            (i.fabricName || '').toLowerCase().includes(q) ||
            (i.fabricCode || '').toLowerCase().includes(q)
        )
    );
  }, [inwardPurchaseOrders, searchQuery]);

  const filteredGrns = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return goodsReceivedNotes;
    return goodsReceivedNotes.filter(
      (grn) =>
        (grn.grnNumber || '').toLowerCase().includes(q) ||
        (grn.poNumber || '').toLowerCase().includes(q) ||
        (grn.vendorInvoiceNumber || '').toLowerCase().includes(q) ||
        (grn.supplierInvoiceNumber || '').toLowerCase().includes(q) ||
        (grn.supplierName || '').toLowerCase().includes(q) ||
        (grn.items || []).some(
          (i) =>
            (i.fabricName || '').toLowerCase().includes(q) ||
            (i.fabricCode || '').toLowerCase().includes(q)
        )
    );
  }, [goodsReceivedNotes, searchQuery]);
  const [isCreatePoOpen, setIsCreatePoOpen] = useState(false);
  const [isCreateGrnOpen, setIsCreateGrnOpen] = useState(false);
  const [selectedGrnForPrint, setSelectedGrnForPrint] = useState<GoodsReceivedNote | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // New PO State
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id || '');
  const [poExpectedDate, setPoExpectedDate] = useState(
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [poNotes, setPoNotes] = useState('');
  const [poItems, setPoItems] = useState<
    Array<{ fabricId: string; fabricName: string; fabricCode: string; orderedMeters: number; unitCostRate: number }>
  >([]);

  // New GRN State
  const [grnSupplierId, setGrnSupplierId] = useState(suppliers[0]?.id || '');
  const [grnPoNumber, setGrnPoNumber] = useState('');
  const [grnVendorInvoice, setGrnVendorInvoice] = useState('');
  const [grnTransporter, setGrnTransporter] = useState('');
  const [grnLrNumber, setGrnLrNumber] = useState('');
  const [grnItems, setGrnItems] = useState<GoodsReceivedNoteItem[]>([]);

  // PO creation helpers
  const handleAddPoItem = () => {
    const defaultFab = fabrics[0];
    setPoItems((prev) => [
      ...prev,
      {
        fabricId: defaultFab?.id || '',
        fabricName: defaultFab?.name || 'Fabric',
        fabricCode: defaultFab?.code || '',
        orderedMeters: 25,
        unitCostRate: defaultFab?.costPrice || 300,
      },
    ]);
  };

  const handleCreatePoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === poSupplierId);
    if (!sup) return;

    const totalMeters = poItems.reduce((s, i) => s + i.orderedMeters, 0);
    const totalEst = poItems.reduce((s, i) => s + i.orderedMeters * i.unitCostRate, 0);

    const newPo = addInwardPurchaseOrder({
      supplierId: sup.id,
      supplierName: sup.name,
      locationId: currentLocation.id,
      expectedDeliveryDate: poExpectedDate,
      status: 'issued',
      items: poItems.map((item, idx) => ({
        id: `poi_${idx}`,
        fabricId: item.fabricId,
        fabricName: item.fabricName,
        fabricCode: item.fabricCode,
        orderedMeters: item.orderedMeters,
        receivedMeters: 0,
        unitCostRate: item.unitCostRate,
        totalCost: item.orderedMeters * item.unitCostRate,
      })),
      totalOrderedMeters: totalMeters,
      totalEstimatedCost: totalEst,
      notes: poNotes,
      createdBy: currentUser.name,
    });

    setIsCreatePoOpen(false);
    setActionSuccess(`Purchase Order ${newPo.poNumber} issued to ${sup.name}!`);
    setTimeout(() => setActionSuccess(null), 4000);
  };

  const handleCreateGrnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === grnSupplierId);
    if (!sup) return;

    const totalBilled = grnItems.reduce((s, i) => s + i.billedMeters, 0);
    const totalRec = grnItems.reduce((s, i) => s + i.actualMetersReceived, 0);
    const totalShort = grnItems.reduce((s, i) => s + i.shortageMeters, 0);
    const totalAccepted = grnItems.reduce((s, i) => s + i.acceptedMeters, 0);
    const totalDiscrepancy = grnItems.reduce((s, i) => s + i.shortageDebitAmount, 0);

    const createdGrn = createGoodsReceivedNote({
      supplierId: sup.id,
      supplierName: sup.name,
      locationId: currentLocation.id,
      purchaseOrderId: grnPoNumber ? inwardPurchaseOrders.find((p) => p.poNumber === grnPoNumber)?.id : undefined,
      poNumber: grnPoNumber || undefined,
      vendorInvoiceNumber: grnVendorInvoice,
      vendorInvoiceDate: new Date().toISOString().slice(0, 10),
      transporterName: grnTransporter,
      lrNumber: grnLrNumber,
      items: grnItems,
      totalBilledMeters: totalBilled,
      totalReceivedMeters: totalRec,
      totalShortageMeters: totalShort,
      totalAcceptedMeters: totalAccepted,
      totalDiscrepancyValue: totalDiscrepancy,
      qualityInspectionStatus: totalShort > 0 ? 'accepted_with_shortage' : 'verified_passed',
      inspectedBy: currentUser.name,
      remarks: `Inward inspection at ${currentLocation.name}. Stock credited.`,
    });

    setIsCreateGrnOpen(false);
    setActionSuccess(
      `Goods Received Note ${createdGrn.grnNumber} generated! ${totalAccepted}m added to stock.${
        createdGrn.generatedRtvId ? ' Auto-generated Debit Note for short delivery!' : ''
      }`
    );
    setTimeout(() => setActionSuccess(null), 5000);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-semibold text-xs tracking-wider uppercase">
            <FileCheck className="w-4 h-4" />
            <span>Procurement & Inward Quality Assurance</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Inward Purchase Orders & Goods Received Notes (GRN)
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Compare mill-billed meters vs physically unrolled meters to catch short deliveries, auto-debit supplier accounts, and update inventory.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {activeSection === 'po' ? (
            <button
              onClick={() => setIsCreatePoOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium text-sm transition-all shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Issue Purchase Order</span>
            </button>
          ) : (
            <button
              onClick={() => setIsCreateGrnOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium text-sm transition-all shadow-xs"
            >
              <ArrowDownToLine className="w-4 h-4" />
              <span>Inward GRN Inspection</span>
            </button>
          )}
        </div>
      </div>

      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-3 text-emerald-800 text-sm animate-fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Navigation Sub-Tabs */}
      <div className="flex border-b border-slate-200 gap-6 text-sm font-semibold">
        <button
          onClick={() => setActiveSection('po')}
          className={`pb-3 flex items-center gap-2 transition-colors border-b-2 ${
            activeSection === 'po'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Purchase Orders (PO)</span>
          <span className="px-2 py-0.5 bg-slate-100 rounded-full text-xs font-mono text-slate-600">
            {inwardPurchaseOrders.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSection('grn')}
          className={`pb-3 flex items-center gap-2 transition-colors border-b-2 ${
            activeSection === 'grn'
              ? 'border-emerald-600 text-emerald-600'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Goods Received Notes (GRN) & Shortage Audits</span>
          <span className="px-2 py-0.5 bg-slate-100 rounded-full text-xs font-mono text-slate-600">
            {goodsReceivedNotes.length}
          </span>
        </button>
      </div>

      {/* Search & Deep-Link Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by PO #, GRN #, vendor bill #, supplier, or fabric..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-indigo-500 text-slate-900"
          />
        </div>
        {searchQuery.trim() && (
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-1 rounded">
              Filter: {searchQuery}
            </span>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-md cursor-pointer"
            >
              Clear Filter
            </button>
          </div>
        )}
      </div>

      {/* PO Tab Content */}
      {activeSection === 'po' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-slate-700 text-xs font-semibold uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3.5">PO Number</th>
                  <th className="px-5 py-3.5">Supplier</th>
                  <th className="px-5 py-3.5">Date Issued</th>
                  <th className="px-5 py-3.5">Expected Date</th>
                  <th className="px-5 py-3.5 text-right">Total Meters</th>
                  <th className="px-5 py-3.5 text-right">Est. Cost</th>
                  <th className="px-5 py-3.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInwardPOs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-12 text-slate-400">
                      {searchQuery.trim()
                        ? `No inward purchase orders matching "${searchQuery}".`
                        : 'No purchase orders recorded yet.'}
                    </td>
                  </tr>
                ) : (
                  filteredInwardPOs.map((po) => (
                    <tr key={po.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 font-mono text-xs font-bold text-indigo-700">
                        {po.poNumber}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{po.supplierName}</div>
                        <div className="text-xs text-slate-400">{po.items.length} fabric items</div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">{po.date}</td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">{po.expectedDeliveryDate || 'N/A'}</td>
                      <td className="px-5 py-3.5 text-right font-semibold text-slate-900">
                        {po.totalOrderedMeters ?? po.items?.reduce((s, i) => s + (i.orderedMeters || 0), 0) ?? 0} m
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold text-slate-900 font-mono">
                        {currency}
                        {(po.totalEstimatedCost ?? po.grandTotal ?? po.subtotal ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            po.status === 'fully_received'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : po.status === 'partially_received'
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                          }`}
                        >
                          {po.status.replace('_', ' ').toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* GRN Tab Content */}
      {activeSection === 'grn' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-slate-700 text-xs font-semibold uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3.5">GRN Number</th>
                  <th className="px-5 py-3.5">Supplier & Bill No</th>
                  <th className="px-5 py-3.5">Date</th>
                  <th className="px-5 py-3.5 text-right">Billed Meters</th>
                  <th className="px-5 py-3.5 text-right">Physical Meters</th>
                  <th className="px-5 py-3.5 text-right">Shortage</th>
                  <th className="px-5 py-3.5 text-center">Quality Audit</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredGrns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-slate-400">
                      {searchQuery.trim()
                        ? `No Goods Received Notes matching "${searchQuery}".`
                        : 'No Goods Received Notes generated yet.'}
                    </td>
                  </tr>
                ) : (
                  filteredGrns.map((grn) => (
                    <tr key={grn.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 font-mono text-xs font-bold text-emerald-700">
                        {grn.grnNumber}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{grn.supplierName}</div>
                        <div className="text-xs text-slate-400">Bill: {grn.vendorInvoiceNumber}</div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">{grn.date}</td>
                      <td className="px-5 py-3.5 text-right text-slate-500 font-mono">
                        {(grn.totalBilledMeters ?? grn.items?.reduce((s, i) => s + (i.billedMeters || 0), 0) ?? 0).toFixed(2)} m
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-slate-900 font-mono">
                        {(grn.totalReceivedMeters ?? grn.items?.reduce((s, i) => s + (i.actualMetersReceived || 0), 0) ?? 0).toFixed(2)} m
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold font-mono">
                        {(grn.totalShortageMeters ?? 0) > 0 ? (
                          <span className="text-rose-600">
                            -{(grn.totalShortageMeters ?? 0).toFixed(2)} m
                            <div className="text-[10px] text-rose-500">
                              (-{currency}{(grn.totalDiscrepancyValue ?? ((grn.totalShortageMeters ?? 0) * (grn.items[0]?.unitCostRate || 0))).toFixed(2)})
                            </div>
                          </span>
                        ) : (
                          <span className="text-emerald-600">0.00 m</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            grn.totalShortageMeters > 0
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {grn.totalShortageMeters > 0 ? (
                            <>
                              <AlertTriangle className="w-3 h-3" />
                              <span>Shortage Debit Issued</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Passed Inspection</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          onClick={() => setSelectedGrnForPrint(grn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md text-xs font-medium"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-400" />
                          <span>GRN Slip</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Issue PO Modal */}
      {isCreatePoOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3 shrink-0">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                <span>Issue Inward Purchase Order</span>
              </h3>
              <button
                onClick={() => setIsCreatePoOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreatePoSubmit} className="space-y-4 overflow-y-auto flex-1 pr-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Supplier / Mill</label>
                <select
                  value={poSupplierId}
                  onChange={(e) => setPoSupplierId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-indigo-500"
                  required
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.companyName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Expected Delivery Date</label>
                <input
                  type="date"
                  value={poExpectedDate}
                  onChange={(e) => setPoExpectedDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>

              {/* Items */}
              <div className="space-y-3 pt-2">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-semibold text-slate-700 uppercase">Fabric Line Items</label>
                  <button
                    type="button"
                    onClick={handleAddPoItem}
                    className="text-xs text-indigo-600 hover:text-indigo-800 font-semibold"
                  >
                    + Add Fabric
                  </button>
                </div>

                {poItems.map((item, idx) => (
                  <div key={idx} className="p-3 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-12 gap-3 items-center">
                    <div className="col-span-6">
                      <label className="block text-[10px] text-slate-500 uppercase">Fabric</label>
                      <select
                        value={item.fabricId}
                        onChange={(e) => {
                          const fab = fabrics.find((f) => f.id === e.target.value);
                          if (fab) {
                            setPoItems((prev) =>
                              prev.map((it, i) =>
                                i === idx
                                  ? {
                                      ...it,
                                      fabricId: fab.id,
                                      fabricName: fab.name,
                                      fabricCode: fab.code,
                                      unitCostRate: fab.costPrice,
                                    }
                                  : it
                              )
                            );
                          }
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                      >
                        {fabrics.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name} ({f.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-3">
                      <label className="block text-[10px] text-slate-500 uppercase">Meters</label>
                      <input
                        type="number"
                        min="1"
                        value={item.orderedMeters}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setPoItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, orderedMeters: val } : it))
                          );
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs"
                      />
                    </div>

                    <div className="col-span-3">
                      <label className="block text-[10px] text-slate-500 uppercase">Rate/m</label>
                      <input
                        type="number"
                        min="1"
                        value={item.unitCostRate}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setPoItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, unitCostRate: val } : it))
                          );
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Notes / Terms</label>
                <input
                  type="text"
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCreatePoOpen(false)}
                  className="px-4 py-2 border rounded-lg text-sm text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold shadow-xs"
                >
                  Confirm & Generate PO
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inward GRN Physical Inspection Modal */}
      {isCreateGrnOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3 shrink-0">
              <div>
                <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <ArrowDownToLine className="w-5 h-5 text-emerald-600" />
                  <span>Goods Received Note (Physical Inspection Audit)</span>
                </h3>
                <div className="text-xs text-slate-500">Record measured physical length vs vendor billed length</div>
              </div>
              <button
                onClick={() => setIsCreateGrnOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateGrnSubmit} className="space-y-4 overflow-y-auto flex-1 pr-1">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Supplier</label>
                  <select
                    value={grnSupplierId}
                    onChange={(e) => setGrnSupplierId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Vendor Invoice / Bill No</label>
                  <input
                    type="text"
                    value={grnVendorInvoice}
                    onChange={(e) => setGrnVendorInvoice(e.target.value)}
                    placeholder="e.g. MILL-INV-9921"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Transporter</label>
                  <input
                    type="text"
                    value={grnTransporter}
                    onChange={(e) => setGrnTransporter(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">LR / Bilty Number</label>
                  <input
                    type="text"
                    value={grnLrNumber}
                    onChange={(e) => setGrnLrNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              {/* GRN Item Inspection Row */}
              <div className="space-y-3 pt-2">
                <label className="text-xs font-semibold text-slate-700 uppercase">Roll Physical Measurement</label>
                {grnItems.map((item, idx) => (
                  <div key={idx} className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                    <div className="grid grid-cols-12 gap-3 items-center">
                      <div className="col-span-6">
                        <label className="block text-[10px] text-slate-500 uppercase">Fabric Target</label>
                        <select
                          value={item.fabricIdTarget}
                          onChange={(e) => {
                            const fab = fabrics.find((f) => f.id === e.target.value);
                            if (fab) {
                              setGrnItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        fabricIdTarget: fab.id,
                                        fabricName: fab.name,
                                        unitCostRate: fab.costPrice,
                                      }
                                    : it
                                )
                              );
                            }
                          }}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                        >
                          {fabrics.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({f.code})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-3">
                        <label className="block text-[10px] text-slate-500 uppercase">Billed Meters</label>
                        <input
                          type="number"
                          step="0.1"
                          value={item.billedMeters}
                          onChange={(e) => {
                            const billed = parseFloat(e.target.value) || 0;
                            const shortage = Math.max(0, billed - item.actualMetersReceived);
                            setGrnItems((prev) =>
                              prev.map((it, i) =>
                                i === idx
                                  ? {
                                      ...it,
                                      billedMeters: billed,
                                      shortageMeters: shortage,
                                      acceptedMeters: item.actualMetersReceived,
                                      shortageDebitAmount: shortage * it.unitCostRate,
                                    }
                                  : it
                              )
                            );
                          }}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs"
                        />
                      </div>

                      <div className="col-span-3">
                        <label className="block text-[10px] text-slate-500 uppercase font-semibold text-emerald-700">
                          Physical Meters
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={item.actualMetersReceived}
                          onChange={(e) => {
                            const measured = parseFloat(e.target.value) || 0;
                            const shortage = Math.max(0, item.billedMeters - measured);
                            setGrnItems((prev) =>
                              prev.map((it, i) =>
                                i === idx
                                  ? {
                                      ...it,
                                      actualMetersReceived: measured,
                                      acceptedMeters: measured,
                                      shortageMeters: shortage,
                                      shortageDebitAmount: shortage * it.unitCostRate,
                                    }
                                  : it
                              )
                            );
                          }}
                          className="w-full px-2 py-1.5 border border-emerald-300 bg-emerald-50 rounded text-xs font-bold"
                        />
                      </div>
                    </div>

                    {/* Discrepancy indicator */}
                    {item.shortageMeters > 0 && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between text-xs text-rose-700">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="w-4 h-4 text-rose-600" />
                          <span>Shortage Detected: {item.shortageMeters.toFixed(2)} meters</span>
                        </div>
                        <span className="font-bold">
                          Debit Note: {currency}{item.shortageDebitAmount.toFixed(2)}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {storeSettings.featureModules?.autoGenerateRtvOnShortage && (
                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-700 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    Auto-Debit Enabled: Shortage debit note will be automatically booked against supplier account.
                  </span>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCreateGrnOpen(false)}
                  className="px-4 py-2 border rounded-lg text-sm text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold shadow-xs"
                >
                  Confirm Inward & Update Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable GRN Slip Modal */}
      {selectedGrnForPrint && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">Goods Received Note Slip</h3>
              <button onClick={() => setSelectedGrnForPrint(null)} className="text-slate-400 hover:text-slate-600">
                ✕
              </button>
            </div>

            <div className="p-4 border rounded-xl bg-slate-50 space-y-2 text-xs">
              <div className="text-center font-bold text-base text-slate-900">{storeSettings.businessName || storeSettings.posHeading || 'Store'}</div>
              <div className="text-center font-semibold text-emerald-700 uppercase tracking-wider">
                GOODS RECEIVED NOTE ({selectedGrnForPrint.grnNumber})
              </div>
              <div className="flex justify-between text-slate-500 pt-2 border-t">
                <span>Supplier: <strong>{selectedGrnForPrint.supplierName}</strong></span>
                <span>Date: <strong>{selectedGrnForPrint.date}</strong></span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Invoice: <strong>{selectedGrnForPrint.vendorInvoiceNumber}</strong></span>
                <span>LR: <strong>{selectedGrnForPrint.lrNumber || 'N/A'}</strong></span>
              </div>

              <div className="pt-2 border-t space-y-1">
                {selectedGrnForPrint.items.map((it, i) => (
                  <div key={i} className="flex justify-between py-1 border-b border-slate-200">
                    <div>
                      <div className="font-medium text-slate-800">{it.fabricName}</div>
                      <div className="text-[10px] text-slate-400">
                        Billed: {it.billedMeters}m | Received: {it.actualMetersReceived}m
                      </div>
                    </div>
                    <div className="text-right">
                      {it.shortageMeters > 0 ? (
                        <div className="text-rose-600 font-bold">Short: {it.shortageMeters}m</div>
                      ) : (
                        <div className="text-emerald-600 font-bold">Accepted: {it.acceptedMeters}m</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex justify-between font-bold text-sm">
                <span>Total Accepted Length:</span>
                <span className="text-emerald-600">{selectedGrnForPrint.totalAcceptedMeters.toFixed(2)} Meters</span>
              </div>
              {selectedGrnForPrint.totalShortageMeters > 0 && (
                <div className="flex justify-between font-bold text-xs text-rose-600">
                  <span>Discrepancy Debit:</span>
                  <span>{currency}{selectedGrnForPrint.totalDiscrepancyValue.toFixed(2)}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setSelectedGrnForPrint(null)}
                className="px-3 py-1.5 border rounded text-xs text-slate-600"
              >
                Close
              </button>
              <button
                onClick={() => {
                  const html = generateGrnHtml(selectedGrnForPrint, storeSettings, currency);
                  requestPrintPreview({
                    html,
                    title: `GRN_${selectedGrnForPrint.grnNumber}`,
                    documentType: 'Goods Received Note (GRN)',
                    paperSize: 'a4',
                  });
                }}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print GRN
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
