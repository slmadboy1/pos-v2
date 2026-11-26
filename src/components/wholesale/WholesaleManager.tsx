import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { WholesaleOrder, PurchaseOrder } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  Truck,
  Plus,
  PackageCheck,
  CheckCircle2,
  Clock,
  Send,
  Building2,
  ArrowRight,
  Boxes,
  X,
  Share2,
  Search,
} from 'lucide-react';

export const WholesaleManager: React.FC = () => {
  const {
    locations,
    fabrics,
    wholesaleOrders,
    addWholesaleOrder,
    updateWholesaleStatus,
    purchaseOrders,
    addPurchaseOrder,
    receivePurchaseOrder,
    sendWhatsAppNotification,
    storeSettings,
    navigationTarget,
    clearNavigationTarget,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const [activeTab, setActiveTab] = useState<'wholesale' | 'supply_chain'>('wholesale');
  const [poSearch, setPoSearch] = useState('');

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
  const [selectedOrderForDispatch, setSelectedOrderForDispatch] = useState<WholesaleOrder | null>(null);

  // Dispatch Tracking State
  const [transporterName, setTransporterName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');

  // New Wholesale Order Form
  const [newOrder, setNewOrder] = useState<{
    buyerName: string;
    companyName: string;
    phone: string;
    email: string;
    destinationCity: string;
    deliveryDueDate: string;
    fabricId: string;
    metersOrRolls: number;
    baleCount: number;
    shippingCharges: number;
  }>({
    buyerName: '',
    companyName: '',
    phone: '',
    email: '',
    destinationCity: '',
    deliveryDueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    fabricId: fabrics[0]?.id || '',
    metersOrRolls: 50,
    baleCount: 2,
    shippingCharges: 100,
  });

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

  // Save Wholesale Order
  const handleCreateWholesaleOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const fabric = fabrics.find((f) => f.id === newOrder.fabricId);
    if (!fabric) return;

    const unitPrice = fabric.wholesalePrice;
    const subtotal = newOrder.metersOrRolls * unitPrice;
    const taxRate = storeSettings.isTaxEnabled === false ? 0 : (fabric.taxRatePercent || 0);
    const taxAmount = subtotal * (taxRate / 100);
    const totalAmount = subtotal + taxAmount + newOrder.shippingCharges;

    addWholesaleOrder({
      buyerName: newOrder.buyerName,
      companyName: newOrder.companyName,
      phone: newOrder.phone,
      email: newOrder.email || `${(newOrder.buyerName || 'buyer').toLowerCase().replace(/\s+/g, '')}@buyer.com`,
      destinationCity: newOrder.destinationCity,
      deliveryDueDate: newOrder.deliveryDueDate,
      status: 'confirmed',
      items: [
        {
          fabricId: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code,
          metersOrRolls: newOrder.metersOrRolls,
          unitPrice,
          total: subtotal,
        },
      ],
      subtotal,
      taxAmount,
      shippingCharges: newOrder.shippingCharges,
      totalAmount,
      paidAmount: 0,
      paymentStatus: 'unpaid',
      baleCount: newOrder.baleCount,
    });

    setShowNewWholesaleModal(false);
  };

  // Save Purchase Order
  const handleCreatePO = (e: React.FormEvent) => {
    e.preventDefault();
    const fabric = fabrics.find((f) => f.id === newPO.fabricId);
    if (!fabric) return;

    const total = newPO.quantity * newPO.costPrice;

    addPurchaseOrder({
      supplierName: newPO.supplierName,
      millLocation: newPO.millLocation,
      contactPerson: newPO.contactPerson,
      expectedDate: newPO.expectedDate,
      status: 'ordered',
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
      paidAmount: 0,
    });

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
    setShowNewPOModal(false);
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
            Bulk orders with wholesale tiers, bale packing, transport dispatch, and raw mill procurement.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowNewPOModal(true)}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded text-xs flex items-center gap-1 shadow-xs transition-colors"
          >
            <Building2 className="w-3.5 h-3.5 text-amber-400" />
            <span>New Mill PO</span>
          </button>

          <button
            onClick={() => setShowNewWholesaleModal(true)}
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
          <div className="grid grid-cols-1 gap-2.5">
            {wholesaleOrders.map((order) => (
              <div
                key={order.id}
                className="bg-white rounded-lg border border-slate-200 p-3 shadow-xs hover:border-slate-300 transition-all space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 font-mono text-sm">{order.orderNumber}</span>
                      <span className="text-[10px] px-2 py-0.2 rounded-full font-bold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                        {order.status.replace('_', ' ')}
                      </span>
                      {order.baleCount && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 font-bold border border-amber-200">
                          {order.baleCount} Packed Bales
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Buyer: <strong className="text-slate-900">{order.buyerName}</strong> ({order.companyName}) • Phone: <span className="font-mono">{order.phone}</span> • Destination: {order.destinationCity}
                    </p>
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 uppercase tracking-wider block font-semibold">Total Wholesale Bill</span>
                    <span className="text-base font-bold font-mono text-slate-900">{currency}{(order.totalAmount || 0).toFixed(2)}</span>
                    <span className="text-[10px] text-slate-500 block font-mono">Due: {order.deliveryDueDate}</span>
                  </div>
                </div>

                {/* Fabric Items Table inside order */}
                <div className="bg-slate-50 rounded p-2 border border-slate-200/80 text-xs">
                  <div className="font-bold text-slate-700 mb-1 text-[11px] uppercase tracking-wider">Consignment Items:</div>
                  <div className="space-y-1">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between items-center text-slate-800 text-xs">
                        <span>
                          <strong className="font-mono">{item.metersOrRolls}m</strong> • {item.fabricName} ({item.fabricCode}) @ <span className="font-mono">{currency}{(item.unitPrice || 0).toFixed(2)}/m</span> wholesale
                        </span>
                        <span className="font-bold font-mono">{currency}{(item.total || 0).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Logistics & Dispatch info */}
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

                  <div className="flex items-center gap-1.5">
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

                    {/* WhatsApp Update button */}
                    <button
                      onClick={() => {
                        const msg = `📦 Wholesale Order #${order.orderNumber} Status: [${order.status.toUpperCase()}]. Total: ${currency}${(order.totalAmount || 0).toFixed(2)}. ${order.trackingNumber ? `Tracking: ${order.trackingNumber} via ${order.transporterName}` : ''}`;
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
                  </div>
                </div>
              </div>
            ))}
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
                              <strong className="font-mono">{item.quantity}m</strong> {item.fabricName} @ <span className="font-mono">{currency}{(item.costPrice || 0).toFixed(2)}/m</span>
                            </div>
                          ))}
                        </td>
                        <td className="py-2 px-3 font-bold font-mono text-slate-900">{currency}{(po.totalAmount || 0).toFixed(2)}</td>
                        <td className="py-2 px-3">
                          {po.status === 'received_full' ? (
                            <span className="px-2 py-0.2 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                              <CheckCircle2 className="w-3 h-3" /> Received
                            </span>
                          ) : (
                            <span className="px-2 py-0.2 rounded-full text-amber-800 bg-amber-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                              <Clock className="w-3 h-3" /> Ordered
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {po.status !== 'received_full' && (
                            <button
                              onClick={() => receivePurchaseOrder(po.id)}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 ml-auto shadow-xs"
                            >
                              <PackageCheck className="w-3 h-3" />
                              Receive
                            </button>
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

      {/* MODAL: CREATE WHOLESALE ORDER */}
      {showNewWholesaleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-4 shadow-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="font-bold text-slate-900 text-sm">New Wholesale Bulk Order</h3>
              <button onClick={() => setShowNewWholesaleModal(false)} className="p-1 text-slate-400 hover:text-slate-600 rounded">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateWholesaleOrder} className="space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Buyer Contact Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Vikram Sethi"
                    value={newOrder.buyerName}
                    onChange={(e) => setNewOrder({ ...newOrder, buyerName: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Company / Apparel House *</label>
                  <input
                    type="text"
                    required
                    placeholder="Sethi Apparel Ltd."
                    value={newOrder.companyName}
                    onChange={(e) => setNewOrder({ ...newOrder, companyName: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">WhatsApp Phone *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+1 (555) 789-0123"
                    value={newOrder.phone}
                    onChange={(e) => setNewOrder({ ...newOrder, phone: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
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
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Select Fabric for Bulk Booking</label>
                <select
                  value={newOrder.fabricId}
                  onChange={(e) => setNewOrder({ ...newOrder, fabricId: e.target.value })}
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                >
                  {fabrics.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} (Wholesale: {currency}{Number(f.wholesalePrice || 0).toFixed(2)}/m • Min: {f.minWholesaleQty}m)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Meters *</label>
                  <input
                    type="number"
                    min="20"
                    step="5"
                    required
                    value={newOrder.metersOrRolls}
                    onChange={(e) => setNewOrder({ ...newOrder, metersOrRolls: Number(e.target.value) })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Bales</label>
                  <input
                    type="number"
                    min="1"
                    value={newOrder.baleCount}
                    onChange={(e) => setNewOrder({ ...newOrder, baleCount: Number(e.target.value) })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Freight ({currency})</label>
                  <input
                    type="number"
                    value={newOrder.shippingCharges}
                    onChange={(e) => setNewOrder({ ...newOrder, shippingCharges: Number(e.target.value) })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewWholesaleModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs shadow-xs"
                >
                  Confirm Bulk Order
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE MILL PURCHASE ORDER */}
      {showNewPOModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-4 shadow-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="font-bold text-slate-900 text-sm">New Mill Raw Material PO</h3>
              <button onClick={() => setShowNewPOModal(false)} className="p-1 text-slate-400 hover:text-slate-600 rounded">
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
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Mill Location / Cluster</label>
                  <input
                    type="text"
                    placeholder="e.g. City / Industrial Zone"
                    value={newPO.millLocation}
                    onChange={(e) => setNewPO({ ...newPO, millLocation: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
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
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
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
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Cost ({currency}/m)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={newPO.costPrice}
                    onChange={(e) => setNewPO({ ...newPO, costPrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Branch</label>
                  <select
                    value={newPO.locationId}
                    onChange={(e) => setNewPO({ ...newPO, locationId: e.target.value })}
                    className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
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
                  onClick={() => setShowNewPOModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-bold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded text-xs shadow-xs"
                >
                  Issue PO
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
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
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
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono font-bold text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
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
    </div>
  );
};
