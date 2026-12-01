import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { TailoringOrder, TailoringOrderStatus, TailoringMeasurement } from '../../types';
import { requestPrintPreview } from '../../utils/printReceipt';
import { generateTailoringJobCardHtml } from '../../utils/printDocumentGenerators';
import {
  Scissors,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Send,
  Printer,
  Calendar,
  User,
  Phone,
  Layers,
  ChevronRight,
  Sparkles,
  AlertCircle,
  FileText,
  Ban,
  XCircle,
} from 'lucide-react';

const GARMENT_TYPES = [
  'Bespoke Overcoat',
  'Tunic & Trousers',
  'Three-Piece Suit',
  'Formal Shirt',
  'Formal Trouser',
  'Designer Blouse',
  'Two-Piece Ensemble',
  'Safari Jacket',
  'Evening Gown',
  'Mandarin Collar Jacket',
];

const STATUS_FLOW: { key: TailoringOrderStatus; label: string; color: string }[] = [
  { key: 'order_placed', label: 'Order Placed', color: 'bg-slate-100 text-slate-700 border-slate-300' },
  { key: 'fabric_cut', label: 'Fabric Cut', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { key: 'stitching', label: 'Stitching in Progress', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  { key: 'trial_ready', label: 'Trial Ready', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  { key: 'finishing', label: 'Finishing & Pressing', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { key: 'ready_for_delivery', label: 'Ready for Delivery', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { key: 'delivered', label: 'Delivered', color: 'bg-emerald-600 text-white border-emerald-600' },
  { key: 'cancelled', label: 'Cancelled', color: 'bg-rose-50 text-rose-700 border-rose-200' },
];

export const TailoringManager: React.FC = () => {
  const {
    tailoringOrders,
    addTailoringOrder,
    updateTailoringOrderStatus,
    cancelTailoringOrder,
    sendWhatsAppNotification,
    storeSettings,
    currentLocation,
    fabrics,
    getBranchSkuStockSummary,
    checkModuleFeature,
  } = useApp();

  const canBookOrder = checkModuleFeature('tailoring', 'book_order');

  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [isNewOrderModalOpen, setIsNewOrderModalOpen] = useState(false);
  const [selectedOrderForJobCard, setSelectedOrderForJobCard] = useState<TailoringOrder | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Cancellation State
  const [orderToCancel, setOrderToCancel] = useState<TailoringOrder | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');
  const [notifyWhatsAppOnCancel, setNotifyWhatsAppOnCancel] = useState(true);

  // New Order State
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [garmentType, setGarmentType] = useState(GARMENT_TYPES[0]);
  const [masterTailor, setMasterTailor] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(
    new Date(Date.now() + (storeSettings.featureModules?.defaultTailoringDeliveryDays || 5) * 86400000)
      .toISOString()
      .slice(0, 10)
  );
  const [trialDate, setTrialDate] = useState(
    new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  );

  // Measurements
  const [measurements, setMeasurements] = useState<TailoringMeasurement>({
    chest: 0,
    waist: 0,
    hips: 0,
    length: 0,
    shoulder: 0,
    sleeve: 0,
    neck: 0,
    inseam: 0,
  });

  // Financials & Store Fabric Material Consumption
  const [linkedFabricId, setLinkedFabricId] = useState('');
  const [fabricMetersConsumed, setFabricMetersConsumed] = useState(0);
  const [fabricCharge, setFabricCharge] = useState(0);
  const [stitchingCharge, setStitchingCharge] = useState(0);
  const [liningCharge, setLiningCharge] = useState(0);
  const [advancePaid, setAdvancePaid] = useState(0);
  const [specialInstructions, setSpecialInstructions] = useState('');

  const selectedFabric = fabrics.find((f) => f.id === linkedFabricId);
  const selectedFabricStock = selectedFabric
    ? getBranchSkuStockSummary(selectedFabric.id, currentLocation.id)
    : null;
  const estimatedMaterialAvcoCost = selectedFabric
    ? Math.round((fabricMetersConsumed * (selectedFabricStock?.avgUnitCost || selectedFabric.costPrice || 0) + Number.EPSILON) * 100) / 100
    : 0;

  const filteredOrders = tailoringOrders.filter((o) => {
    const sQuery = searchQuery.toLowerCase();
    const matchesQuery =
      (o.customerName && o.customerName.toLowerCase().includes(sQuery)) ||
      (o.customerPhone && o.customerPhone.includes(searchQuery)) ||
      (o.orderNumber && o.orderNumber.toLowerCase().includes(sQuery));
    const matchesStatus = filterStatus === 'all' || o.status === filterStatus;
    return matchesQuery && matchesStatus;
  });

  const activeOrdersCount = tailoringOrders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length;
  const readyForTrialCount = tailoringOrders.filter((o) => o.status === 'trial_ready').length;
  const readyForDeliveryCount = tailoringOrders.filter((o) => o.status === 'ready_for_delivery').length;
  const cancelledOrdersCount = tailoringOrders.filter((o) => o.status === 'cancelled').length;

  const handleCreateOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const total = stitchingCharge + fabricCharge + liningCharge;
    const balance = Math.max(0, total - advancePaid);

    try {
      const newOrder = await addTailoringOrder({
        customerName,
        customerPhone,
        garmentType,
        status: 'order_placed',
        assignedTailorName: masterTailor,
        trialDate,
        deliveryDate,
        stitchingCharge,
        fabricCharge,
        liningCharge,
        totalAmount: total,
        advancePaid,
        balanceDue: balance,
        measurements,
        specialInstructions,
        linkedFabricId: linkedFabricId || undefined,
        storeFabricId: linkedFabricId || undefined,
        fabricMetersConsumed: linkedFabricId && fabricMetersConsumed > 0 ? fabricMetersConsumed : undefined,
        storeFabricMeters: linkedFabricId && fabricMetersConsumed > 0 ? fabricMetersConsumed : undefined,
        actualMaterialCost: linkedFabricId && fabricMetersConsumed > 0 ? estimatedMaterialAvcoCost : undefined,
      });

      setIsNewOrderModalOpen(false);
      setLinkedFabricId('');
      setFabricMetersConsumed(0);
      setFabricCharge(0);
      setActionSuccess(`Tailoring Order ${newOrder.orderNumber} successfully booked for ${customerName}!`);
      setTimeout(() => setActionSuccess(null), 4000);

      // Optional WhatsApp initial confirmation
      if (customerPhone) {
        const msg = `Dear ${customerName}, your tailoring order (${newOrder.orderNumber}) for ${garmentType} is confirmed at ${storeSettings.businessName || storeSettings.posHeading || 'our store'}. Trial: ${trialDate}, Delivery: ${deliveryDate}. Advance: ${storeSettings.currencySymbol}${advancePaid}, Balance: ${storeSettings.currencySymbol}${balance}. Thank you!`;
        sendWhatsAppNotification(customerName, customerPhone, 'receipt', msg, newOrder.orderNumber, false);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Unable to book tailoring order. Stock was not deducted.');
      setTimeout(() => setActionError(null), 7000);
    }
  };

  const handleSendWhatsAppNotification = (order: TailoringOrder) => {
    const msg =
      order.status === 'trial_ready'
        ? `Dear ${order.customerName}, your tailored ${order.garmentType} (${order.orderNumber}) is ready for trial fitting at ${currentLocation.name}. Kindly drop in!`
        : order.status === 'ready_for_delivery'
        ? `Dear ${order.customerName}, your tailored ${order.garmentType} (${order.orderNumber}) is ready for pickup! Balance due: ${storeSettings.currencySymbol}${order.balanceDue}. Visit ${storeSettings.businessName || storeSettings.posHeading || 'our store'}.`
        : `Dear ${order.customerName}, update on your tailoring order (${order.orderNumber}): Status is now "${order.status.replace('_', ' ').toUpperCase()}". Expected delivery: ${order.deliveryDate}.`;

    sendWhatsAppNotification(order.customerName, order.customerPhone, 'receipt', msg, order.orderNumber, true);
    setActionSuccess(`Opened WhatsApp update for ${order.customerName}!`);
    setTimeout(() => setActionSuccess(null), 3000);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-semibold text-xs tracking-wider uppercase">
            <Scissors className="w-4 h-4" />
            <span>Custom Tailoring & Stitching Module</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Tailoring Job-Work & Stitching Pipeline
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Book custom stitching orders, record anatomical measurements, track master-tailor progress, and send trial/delivery WhatsApp alerts.
          </p>
        </div>

        {canBookOrder && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsNewOrderModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium text-sm transition-all shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Book Tailoring Order</span>
            </button>
          </div>
        )}
      </div>

      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-3 text-emerald-800 text-sm animate-fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-3 text-rose-800 text-sm animate-fade-in">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Active In-Progress Orders</div>
          <div className="text-2xl font-bold text-indigo-600 mt-1.5 flex items-baseline gap-2">
            <span>{activeOrdersCount}</span>
            <span className="text-xs font-normal text-slate-500">garments</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">Under active cutting & stitching</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Trial Fitting Ready</div>
          <div className="text-2xl font-bold text-purple-600 mt-1.5 flex items-baseline gap-2">
            <span>{readyForTrialCount}</span>
            <span className="text-xs font-normal text-slate-500">awaiting client visit</span>
          </div>
          <div className="text-xs text-purple-600 mt-2 font-medium">Alerts sent via WhatsApp</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Finished & Ready for Pickup</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1.5 flex items-baseline gap-2">
            <span>{readyForDeliveryCount}</span>
            <span className="text-xs font-normal text-slate-500">ready to hand over</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">Balance collection upon delivery</div>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row gap-4 justify-between items-center">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by customer, phone, or order #..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto">
          <span className="text-xs font-medium text-slate-500 shrink-0">Stage:</span>
          {['all', 'order_placed', 'stitching', 'trial_ready', 'ready_for_delivery', 'delivered', 'cancelled'].map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1 rounded-lg text-xs font-medium capitalize whitespace-nowrap transition-all ${
                filterStatus === st
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st === 'all' ? 'All' : st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Orders List */}
      <div className="space-y-3">
        {filteredOrders.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-xl border border-slate-200 text-slate-400">
            <Scissors className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            <p className="font-medium text-slate-600">No tailoring orders found</p>
            <p className="text-xs text-slate-400 mt-1">Book a custom garment stitching order to begin.</p>
          </div>
        ) : (
          filteredOrders.map((order) => {
            const currentStatusObj = STATUS_FLOW.find((s) => s.key === order.status) || STATUS_FLOW[0];
            return (
              <div
                key={order.id}
                className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs hover:border-indigo-300 transition-all space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="font-mono text-sm font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded border border-indigo-200">
                      {order.orderNumber}
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900 text-base">{order.garmentType}</h3>
                      <div className="text-xs text-slate-500 flex items-center gap-2">
                        <span>Customer: <strong>{order.customerName}</strong></span>
                        <span>•</span>
                        <span className="font-mono">{order.customerPhone}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${currentStatusObj.color}`}>
                      {currentStatusObj.label}
                    </span>

                    <button
                      onClick={() => setSelectedOrderForJobCard(order)}
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
                      title="Print Job Card"
                    >
                      <Printer className="w-4 h-4" />
                    </button>

                    <button
                      onClick={() => handleSendWhatsAppNotification(order)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-md text-xs font-semibold transition-all"
                      title="Send WhatsApp Alert"
                    >
                      <Send className="w-3 h-3" />
                      <span>WhatsApp</span>
                    </button>

                    {order.status !== 'delivered' && order.status !== 'cancelled' && (
                      <button
                        onClick={() => {
                          setOrderToCancel(order);
                          setCancellationReason('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-md text-xs font-semibold transition-all border border-rose-200"
                        title="Cancel Tailoring Order"
                      >
                        <Ban className="w-3 h-3" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Body Details */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs text-slate-600">
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <div className="text-[10px] uppercase font-semibold text-slate-400">Master Tailor</div>
                    <div className="font-bold text-slate-800 text-sm mt-0.5">{order.assignedTailorName || 'In-House'}</div>
                    <div className="text-[11px] text-slate-500 mt-1">Booked: {order.bookingDate}</div>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <div className="text-[10px] uppercase font-semibold text-slate-400">Schedule</div>
                    <div className="mt-0.5">Trial: <strong className="text-slate-800">{order.trialDate || 'N/A'}</strong></div>
                    <div className="text-indigo-600 font-semibold mt-0.5">Delivery: {order.deliveryDate}</div>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <div className="text-[10px] uppercase font-semibold text-slate-400">Financials & Material</div>
                    <div className="font-bold text-slate-900 text-sm mt-0.5">
                      Total: {storeSettings.currencySymbol}{order.totalAmount}
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 mt-0.5">
                      <span>Adv: {storeSettings.currencySymbol}{order.advancePaid}</span>
                      <span className="font-bold text-rose-600">Due: {storeSettings.currencySymbol}{order.balanceDue}</span>
                    </div>
                    {(order.fabricMetersConsumed || order.storeFabricMeters || 0) > 0 && (
                      <div className="mt-1 pt-1 border-t border-slate-200 text-[10px] font-mono text-indigo-700">
                        Consumed: {(order.fabricMetersConsumed || order.storeFabricMeters || 0).toFixed(2)}m (WIP Cost: {storeSettings.currencySymbol}{Number(order.actualMaterialCost || 0).toFixed(2)})
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                    <div className="text-[10px] uppercase font-semibold text-slate-400">Key Measurements (in)</div>
                    <div className="grid grid-cols-3 gap-1 font-mono text-[11px] text-slate-700 mt-1">
                      <div>L: <strong>{order.measurements.length || '-'}</strong></div>
                      <div>C: <strong>{order.measurements.chest || '-'}</strong></div>
                      <div>W: <strong>{order.measurements.waist || '-'}</strong></div>
                      <div>H: <strong>{order.measurements.hips || '-'}</strong></div>
                      <div>S: <strong>{order.measurements.sleeve || '-'}</strong></div>
                      <div>Sh: <strong>{order.measurements.shoulder || '-'}</strong></div>
                    </div>
                  </div>
                </div>

                {/* Progress Step Selector or Cancelled Notice */}
                {order.status === 'cancelled' ? (
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs bg-rose-50/80 p-3 rounded-lg border border-rose-200 text-rose-800">
                    <div className="flex items-center gap-2">
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        <strong>Order Cancelled:</strong>{' '}
                        {order.specialInstructions?.includes('[CANCELLED]')
                          ? order.specialInstructions.replace(/^.*\[CANCELLED\]\s*/, '')
                          : 'Order was cancelled and job-work discontinued.'}
                      </span>
                    </div>
                    <span className="font-semibold text-rose-600 uppercase text-[10px] tracking-wider px-2 py-0.5 bg-rose-100 rounded border border-rose-200">
                      Discontinued
                    </span>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Update Workflow Stage:</span>
                    <div className="flex items-center gap-1 overflow-x-auto">
                      {STATUS_FLOW.filter((s) => s.key !== 'cancelled').map((step) => (
                        <button
                          key={step.key}
                          onClick={() => updateTailoringOrderStatus(order.id, step.key)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-all ${
                            order.status === step.key
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {step.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Book Tailoring Order Modal */}
      {isNewOrderModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3 shrink-0">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <Scissors className="w-5 h-5 text-indigo-600" />
                <span>Book Custom Stitching Order</span>
              </h3>
              <button
                onClick={() => setIsNewOrderModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateOrderSubmit} className="space-y-4 overflow-y-auto flex-1 pr-1">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Customer Name</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Customer Phone</label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Garment Type</label>
                  <select
                    value={garmentType}
                    onChange={(e) => setGarmentType(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    {GARMENT_TYPES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Master Tailor</label>
                  <input
                    type="text"
                    value={masterTailor}
                    onChange={(e) => setMasterTailor(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Trial Date</label>
                  <input
                    type="date"
                    value={trialDate}
                    onChange={(e) => setTrialDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Final Delivery Date</label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
              </div>

              {/* Measurements grid */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wide">
                  Anatomical Measurements (Inches)
                </label>
                <div className="grid grid-cols-4 gap-3">
                  {Object.entries(measurements).map(([key, val]) => (
                    <div key={key}>
                      <label className="block text-[10px] font-semibold text-slate-500 uppercase">{key}</label>
                      <input
                        type="number"
                        step="0.25"
                        value={val || ''}
                        onChange={(e) => {
                          const num = parseFloat(e.target.value) || 0;
                          setMeasurements((prev) => ({ ...prev, [key]: num }));
                        }}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Store Fabric Consumption & Inventory Allocation */}
              <div className="p-3.5 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-indigo-900 uppercase tracking-wide">
                    Store Fabric Allocation (Deducts Live Inventory & Posts WIP Cost)
                  </label>
                  {selectedFabric && (
                    <span className="text-[11px] font-mono text-indigo-700 font-semibold">
                      Avail: {(selectedFabricStock?.availableQty ?? 0).toFixed(2)}m | AVCO: {storeSettings.currencySymbol}{(selectedFabricStock?.avgUnitCost || selectedFabric.costPrice || 0).toFixed(2)}/m
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">
                      Store Fabric SKU (Optional — Leave blank if client brings own cloth)
                    </label>
                    <select
                      value={linkedFabricId}
                      onChange={(e) => {
                        const fid = e.target.value;
                        setLinkedFabricId(fid);
                        const fab = fabrics.find((f) => f.id === fid);
                        if (fab && fabricMetersConsumed > 0) {
                          setFabricCharge(Math.round(fabricMetersConsumed * fab.retailPrice * 100) / 100);
                        } else if (!fid) {
                          setFabricMetersConsumed(0);
                          setFabricCharge(0);
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
                    >
                      <option value="">-- Customer Own Material (No Stock Deducted) --</option>
                      {fabrics.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({f.code}) — {storeSettings.currencySymbol}{f.retailPrice}/m
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 uppercase mb-1">
                      Meters Cut / Consumed
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.25"
                      max={selectedFabricStock ? Math.max(0, selectedFabricStock.availableQty) : undefined}
                      disabled={!linkedFabricId}
                      value={fabricMetersConsumed || ''}
                      onChange={(e) => {
                        const m = parseFloat(e.target.value) || 0;
                        setFabricMetersConsumed(m);
                        if (selectedFabric) {
                          setFabricCharge(Math.round(m * selectedFabric.retailPrice * 100) / 100);
                        }
                      }}
                      placeholder="e.g. 2.5"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white disabled:bg-slate-100"
                    />
                  </div>
                </div>
                {linkedFabricId && fabricMetersConsumed > 0 && (
                  <div className="text-[11px] font-mono text-indigo-800 flex flex-wrap justify-between gap-2 pt-1 border-t border-indigo-200">
                    <span>Inventory Impact: <strong>-{fabricMetersConsumed.toFixed(2)}m</strong> ({selectedFabric?.name})</span>
                    <span>Material WIP Cost (AVCO): <strong>{storeSettings.currencySymbol}{estimatedMaterialAvcoCost.toFixed(2)}</strong></span>
                  </div>
                )}
              </div>

              {/* Financial charges */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Fabric Billing ({storeSettings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={fabricCharge}
                    onChange={(e) => setFabricCharge(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Stitching ({storeSettings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={stitchingCharge}
                    onChange={(e) => setStitchingCharge(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Lining/Addon ({storeSettings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={liningCharge}
                    onChange={(e) => setLiningCharge(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Advance Paid ({storeSettings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={advancePaid}
                    onChange={(e) => setAdvancePaid(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-emerald-300 rounded-lg text-sm font-bold text-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Special Cut Instructions</label>
                <input
                  type="text"
                  value={specialInstructions}
                  onChange={(e) => setSpecialInstructions(e.target.value)}
                  placeholder="e.g. Mandarin collar, double pocket, side vents"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t shrink-0">
                <button
                  type="button"
                  onClick={() => setIsNewOrderModalOpen(false)}
                  className="px-4 py-2 border rounded-lg text-sm text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold shadow-xs"
                >
                  Confirm & Issue Job Card
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Job Card Slip */}
      {selectedOrderForJobCard && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">Tailoring Job Card</h3>
              <button onClick={() => setSelectedOrderForJobCard(null)} className="text-slate-400 hover:text-slate-600">
                ✕
              </button>
            </div>

            <div className="p-4 border-2 border-slate-800 rounded-xl bg-slate-50 space-y-2 text-xs">
              <div className="text-center font-bold text-base text-slate-900">{storeSettings.businessName || storeSettings.posHeading || 'Store'}</div>
              <div className="text-center font-bold text-indigo-700 uppercase tracking-widest text-xs">
                MASTER TAILOR JOB-WORK SLIP ({selectedOrderForJobCard.orderNumber})
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-2">
                <span>Client: <strong>{selectedOrderForJobCard.customerName}</strong></span>
                <span>Phone: <strong>{selectedOrderForJobCard.customerPhone}</strong></span>
              </div>
              <div className="flex justify-between">
                <span>Garment: <strong>{selectedOrderForJobCard.garmentType}</strong></span>
                <span>Tailor: <strong>{selectedOrderForJobCard.assignedTailorName}</strong></span>
              </div>
              <div className="flex justify-between">
                <span>Trial Date: <strong>{selectedOrderForJobCard.trialDate || 'N/A'}</strong></span>
                <span>Delivery: <strong className="text-indigo-700">{selectedOrderForJobCard.deliveryDate}</strong></span>
              </div>

              {/* Measurements chart */}
              <div className="pt-2 border-t border-slate-300">
                <div className="font-bold text-[11px] uppercase mb-1">Recorded Measurements (Inches)</div>
                <div className="grid grid-cols-4 gap-1 font-mono text-[11px] bg-white p-2 border rounded">
                  {Object.entries(selectedOrderForJobCard.measurements).map(([k, v]) => (
                    <div key={k}>
                      {k.slice(0, 4).toUpperCase()}: <strong>{v}</strong>
                    </div>
                  ))}
                </div>
              </div>

              {selectedOrderForJobCard.specialInstructions && (
                <div className="text-[11px] italic text-slate-600">
                  Note: {selectedOrderForJobCard.specialInstructions}
                </div>
              )}

              <div className="flex justify-between border-t border-slate-300 pt-2 font-bold text-sm">
                <span>Total: {storeSettings.currencySymbol}{selectedOrderForJobCard.totalAmount}</span>
                <span className="text-rose-600">Due: {storeSettings.currencySymbol}{selectedOrderForJobCard.balanceDue}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setSelectedOrderForJobCard(null)}
                className="px-3 py-1.5 border rounded text-xs text-slate-600"
              >
                Close
              </button>
              <button
                onClick={() => {
                  const html = generateTailoringJobCardHtml(selectedOrderForJobCard, storeSettings);
                  requestPrintPreview({
                    html,
                    title: `JobCard_${selectedOrderForJobCard.orderNumber}`,
                    documentType: 'Tailoring Job Card',
                    paperSize: 'a4',
                  });
                }}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Card
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Tailoring Order Confirmation Modal */}
      {orderToCancel && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2 text-rose-600">
                <Ban className="w-5 h-5" />
                <h3 className="font-bold text-slate-900 text-base">Cancel Tailoring Order</h3>
              </div>
              <button
                onClick={() => setOrderToCancel(null)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="text-xs text-slate-600 space-y-2">
              <p>
                Are you sure you want to cancel order <strong className="text-slate-900">{orderToCancel.orderNumber}</strong> for{' '}
                <strong className="text-slate-900">{orderToCancel.customerName}</strong> ({orderToCancel.garmentType})?
              </p>
              <p className="text-slate-500">
                This will record the cancellation in the database and audit trail, halting further stitching work.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 uppercase">
                Cancellation Reason
              </label>
              <input
                type="text"
                value={cancellationReason}
                onChange={(e) => setCancellationReason(e.target.value)}
                placeholder="e.g. Customer change of mind, fabric shortage, measurement sizing dispute"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-rose-500 focus:outline-hidden"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  'Customer requested cancellation',
                  'Fabric damaged / shortage',
                  'Measurement sizing mismatch',
                  'Order replaced with readymade',
                ].map((quick) => (
                  <button
                    key={quick}
                    type="button"
                    onClick={() => setCancellationReason(quick)}
                    className="text-[10px] px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors"
                  >
                    {quick}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 flex items-center gap-2">
              <input
                type="checkbox"
                id="notifyCustomerWhatsApp"
                checked={notifyWhatsAppOnCancel}
                onChange={(e) => setNotifyWhatsAppOnCancel(e.target.checked)}
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <label htmlFor="notifyCustomerWhatsApp" className="text-xs text-slate-700">
                Send cancellation update to customer via WhatsApp
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                type="button"
                onClick={() => setOrderToCancel(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={() => {
                  const finalReason = cancellationReason.trim() || 'Order cancelled by store operator';
                  cancelTailoringOrder(orderToCancel.id, finalReason);

                  if (notifyWhatsAppOnCancel && orderToCancel.customerPhone) {
                    const msg = `Dear ${orderToCancel.customerName}, your tailoring order (${orderToCancel.orderNumber}) for ${orderToCancel.garmentType} has been cancelled. Reason: ${finalReason}. Please visit or call ${storeSettings.businessName || storeSettings.posHeading || 'our store'} for further assistance.`;
                    sendWhatsAppNotification(
                      orderToCancel.customerName,
                      orderToCancel.customerPhone,
                      'receipt',
                      msg,
                      orderToCancel.orderNumber,
                      false
                    );
                  }

                  setActionSuccess(`Tailoring Order ${orderToCancel.orderNumber} successfully cancelled.`);
                  setOrderToCancel(null);
                  setCancellationReason('');
                  setTimeout(() => setActionSuccess(null), 4000);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Confirm Cancellation</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
