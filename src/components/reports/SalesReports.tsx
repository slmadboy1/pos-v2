import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  DollarSign,
  TrendingUp,
  Receipt,
  Scissors,
  Building2,
  Calendar,
  Share2,
  Download,
  Filter,
  CheckCircle2,
  Tag,
  PieChart,
} from 'lucide-react';

export const SalesReports: React.FC = () => {
  const { sales, locations, fabrics, sendWhatsAppNotification, storeSettings, currentLocation, isGlobalLocation } = useApp();
  const currency = getCurrencySymbol(storeSettings);

  const [dateRange, setDateRange] = useState<'today' | 'week' | 'month' | '6months' | 'all'>('all');
  const [selectedLocationId, setSelectedLocationId] = useState<string>(isGlobalLocation ? 'all' : currentLocation.id);

  useEffect(() => {
    setSelectedLocationId(isGlobalLocation ? 'all' : currentLocation.id);
  }, [isGlobalLocation, currentLocation.id]);

  // Filter sales
  const filteredSales = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStart = todayStart - 7 * 24 * 60 * 60 * 1000;
    const monthStart = todayStart - 30 * 24 * 60 * 60 * 1000;
    const sixMonthsStart = todayStart - 180 * 24 * 60 * 60 * 1000;

    return sales.filter((s) => {
      if (selectedLocationId !== 'all' && s.locationId !== selectedLocationId) {
        return false;
      }
      if (dateRange !== 'all') {
        const sTime = new Date(s.date).getTime();
        if (isNaN(sTime)) return true;
        if (dateRange === 'today' && sTime < todayStart) return false;
        if (dateRange === 'week' && sTime < weekStart) return false;
        if (dateRange === 'month' && sTime < monthStart) return false;
        if (dateRange === '6months' && sTime < sixMonthsStart) return false;
      }
      return true;
    });
  }, [sales, selectedLocationId, dateRange]);

  // Aggregate stats
  const stats = useMemo(() => {
    let totalRevenue = 0;
    let totalTax = 0;
    let totalMetersSold = 0;
    let totalDiscounts = 0;
    let totalLoyaltyRedeemed = 0;

    const categoryRevenueMap: Record<string, number> = {};
    const fabricSalesMap: Record<string, { name: string; meters: number; revenue: number }> = {};
    const locationSalesMap: Record<string, number> = {};

    filteredSales.forEach((s) => {
      totalRevenue += Number(s.grandTotal) || 0;
      totalTax += Number(s.taxTotal) || 0;
      totalDiscounts += Number(s.discountTotal) || 0;
      totalLoyaltyRedeemed += Number(s.loyaltyDiscount) || 0;

      // By Location
      locationSalesMap[s.locationId] = (locationSalesMap[s.locationId] || 0) + (Number(s.grandTotal) || 0);

      // By Item
      const items = Array.isArray(s.items) ? s.items : [];
      items.forEach((item) => {
        const qty = Number(item.quantity) || 0;
        totalMetersSold += qty;

        const itPrice = Number(item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0);
        const discPct = Number(item.discountPercent) || 0;
        const itTotal = Number((item as any).total ?? (qty * itPrice * (1 - discPct / 100)));

        // Category breakdown
        const cat = item.fabric?.category || 'Other';
        categoryRevenueMap[cat] = (categoryRevenueMap[cat] || 0) + itTotal;

        // Fabric specific
        const fabricId = item.fabric?.id || (item as any).fabricId || 'unknown';
        if (!fabricSalesMap[fabricId]) {
          fabricSalesMap[fabricId] = {
            name: item.fabric?.name || 'Fabric',
            meters: 0,
            revenue: 0,
          };
        }
        fabricSalesMap[fabricId].meters += qty;
        fabricSalesMap[fabricId].revenue += itTotal;
      });
    });

    const averageOrderValue = filteredSales.length > 0 ? totalRevenue / filteredSales.length : 0;
    const topFabrics = Object.values(fabricSalesMap).sort((a, b) => b.revenue - a.revenue).slice(0, 5);

    return {
      totalRevenue,
      totalTax,
      totalMetersSold,
      totalDiscounts,
      totalLoyaltyRedeemed,
      averageOrderValue,
      categoryRevenueMap,
      locationSalesMap,
      topFabrics,
    };
  }, [filteredSales]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Real-Time Sales & Tax Intelligence</span>
          </h1>
          <p className="text-sm text-slate-500">
            Automated statutory tax returns, multi-location revenue distribution, and fabric cut metrics.
          </p>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-xs text-xs font-semibold text-slate-600">
            <Building2 className="w-3.5 h-3.5 text-slate-400 ml-2" />
            {isGlobalLocation ? (
              <select
                value={selectedLocationId}
                onChange={(e) => setSelectedLocationId(e.target.value)}
                className="bg-transparent border-none py-1 pr-2 focus:outline-none text-slate-900 font-bold"
              >
                <option value="all">All Locations Consolidated</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="py-1 px-2 text-slate-900 font-bold">{currentLocation.name} (Branch Only)</span>
            )}
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Consolidated Revenue</span>
            <DollarSign className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{currency}{stats.totalRevenue.toFixed(2)}</span>
            <span className="text-xs text-emerald-600 font-semibold">{filteredSales.length} Sales</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Fabric Meterage Sold</span>
            <Scissors className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{stats.totalMetersSold.toFixed(1)} m</span>
            <span className="text-xs text-amber-700 font-semibold">Total Cuts</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Automated Tax Accrued</span>
            <Receipt className="w-4 h-4 text-purple-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-purple-900">{currency}{stats.totalTax.toFixed(2)}</span>
            <span className="text-xs text-purple-600 font-semibold">CGST + SGST</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Average Order Value</span>
            <TrendingUp className="w-4 h-4 text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{currency}{stats.averageOrderValue.toFixed(2)}</span>
            <span className="text-xs text-blue-600 font-semibold">Per Customer</span>
          </div>
        </div>
      </div>

      {/* Row 2: Location Distribution & Category Revenue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Multi-Location Sales Distribution */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Storefront & Branch Performance</h3>
              <p className="text-xs text-slate-500">Live multi-location revenue contribution</p>
            </div>
            <Building2 className="w-4 h-4 text-slate-400" />
          </div>

          <div className="space-y-3">
            {locations.map((loc) => {
              const locRev = stats.locationSalesMap[loc.id] || 0;
              const percent = stats.totalRevenue > 0 ? (locRev / stats.totalRevenue) * 100 : 0;

              return (
                <div key={loc.id} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-bold text-slate-800">{loc.name}</span>
                    <span className="font-black text-slate-900">
                      ${locRev.toFixed(2)}{' '}
                      <span className="text-slate-400 font-normal">({percent.toFixed(0)}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full transition-all duration-500"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top Fabrics & Category Sales */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Top 5 Best-Selling Fabrics</h3>
              <p className="text-xs text-slate-500">Highest grossing textiles by linear meterage</p>
            </div>
            <Tag className="w-4 h-4 text-amber-500" />
          </div>

          <div className="space-y-2.5">
            {stats.topFabrics.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50/70 border border-slate-200/70 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-[10px]">
                    {idx + 1}
                  </span>
                  <div>
                    <div className="font-bold text-slate-900">{item.name}</div>
                    <div className="text-[10px] text-slate-500">{item.meters.toFixed(1)} meters dispatched</div>
                  </div>
                </div>
                <span className="font-black text-slate-900 text-sm">{currency}{item.revenue.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 3: Live Sales Transaction Registry */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden space-y-4">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-900 text-sm">Detailed Sales Transactions Register</h3>
            <p className="text-xs text-slate-500">Every retail cut with automated tax split & WhatsApp invoice history</p>
          </div>
          <span className="text-xs font-bold text-slate-500">{filteredSales.length} Total Records</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
              <tr>
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Items Cut</th>
                <th className="py-3 px-4">Subtotal</th>
                <th className="py-3 px-4">Tax Accrued</th>
                <th className="py-3 px-4">Total Paid</th>
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-4 text-right">Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredSales.map((sale) => {
                const saleDateDisplay = sale.date || (sale as any).timestamp || 'Recent';
                const itemsList = Array.isArray(sale.items) ? sale.items : [];
                
                // Format payment methods safely
                let paymentDisplay = (sale as any).paymentMethod;
                if (!paymentDisplay && sale.payments) {
                  const methods: string[] = [];
                  if (sale.payments.cash) methods.push('Cash');
                  if (sale.payments.card) methods.push('Card');
                  if (sale.payments.upi) methods.push('UPI');
                  if (sale.payments.bank_transfer) methods.push('Bank');
                  if (sale.payments.credit) methods.push('Credit');
                  if (sale.payments.cheque) methods.push('Cheque');
                  paymentDisplay = methods.length > 0 ? methods.join(', ') : 'Paid';
                }
                paymentDisplay = paymentDisplay || 'Paid';

                return (
                  <tr key={sale.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-bold text-slate-900">{sale.invoiceNumber}</td>
                    <td className="py-3 px-4 text-slate-600">{saleDateDisplay}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{sale.customerName || 'Walk-in Retail Buyer'}</div>
                      {sale.customerPhone && (
                        <div className="text-[10px] text-slate-500">{sale.customerPhone}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {itemsList.map((it, idx) => (
                        <div key={idx} className="line-clamp-1">
                          {Number(it.quantity) || 0}m • {it.fabric?.name || 'Fabric'}
                        </div>
                      ))}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700">{currency}{(Number(sale.subtotal) || 0).toFixed(2)}</td>
                    <td className="py-3 px-4 font-semibold text-purple-700">{currency}{(Number(sale.taxTotal) || 0).toFixed(2)}</td>
                    <td className="py-3 px-4 font-black text-slate-900">{currency}{(Number(sale.grandTotal) || 0).toFixed(2)}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-md font-bold uppercase text-[10px] bg-slate-100 text-slate-700">
                        {paymentDisplay}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => {
                          const itemsSummary = itemsList.map((i) => {
                            const q = Number(i.quantity) || 0;
                            const pr = Number(i.unitPrice ?? (i as any).price ?? i.fabric?.retailPrice ?? 0);
                            const disc = Number(i.discountPercent) || 0;
                            const tot = Number((i as any).total ?? (q * pr * (1 - disc / 100)));
                            return `• ${i.fabric?.name || 'Fabric'}: ${q}m = ${currency}${tot.toFixed(2)}`;
                          }).join('\n');

                          const msg = `🧾 *Official Tax Invoice*\nInvoice #${sale.invoiceNumber}\nItems:\n${itemsSummary}\nSubtotal: ${currency}${(Number(sale.subtotal) || 0).toFixed(2)}\nTax: ${currency}${(Number(sale.taxTotal) || 0).toFixed(2)}\nGrand Total: ${currency}${(Number(sale.grandTotal) || 0).toFixed(2)}\nPayment: ${paymentDisplay.toUpperCase()}\nThank you for your business!`;
                          sendWhatsAppNotification(
                            sale.customerName || 'Retail Customer',
                            sale.customerPhone || '+1 (555) 123-4567',
                            'invoice',
                            msg,
                            sale.invoiceNumber,
                            true
                          );
                        }}
                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold rounded-lg text-[11px] transition-colors inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Share2 className="w-3 h-3" />
                        WhatsApp Invoice
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
