import React, { useEffect, useState } from 'react';
import { X, ChevronRight, ArrowUpRight, ChevronLeft, AlertCircle, Download } from 'lucide-react';
import {
  AnalyticsChannelFilter,
  DrilldownType,
  fetchIntelligenceDrilldown,
  IntelligenceDrilldownResponse,
} from '../../../services/intelligenceService';
import { buildCsvRow, downloadCsvFile } from '../../../utils/csvHelpers';
import type { ActiveTab } from '../../../types';

export interface DrilldownContext {
  title: string;
  subtitle?: string;
  breadcrumbs: string[];
  type: DrilldownType;
  fromDate: string;
  toDate: string;
  branchId?: string;
  channel?: AnalyticsChannelFilter;
  productId?: string;
  variantId?: string;
  targetTab?: ActiveTab;
}

interface IntelligenceDrilldownDrawerProps {
  context: DrilldownContext | null;
  currency: string;
  onClose: () => void;
  onOpenModule: (tab: ActiveTab) => void;
}

const PAGE_SIZE = 20;

export const IntelligenceDrilldownDrawer: React.FC<IntelligenceDrilldownDrawerProps> = ({
  context,
  currency,
  onClose,
  onOpenModule,
}) => {
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<IntelligenceDrilldownResponse | null>(null);

  useEffect(() => {
    setOffset(0);
  }, [
    context?.type,
    context?.fromDate,
    context?.toDate,
    context?.branchId,
    context?.channel,
    context?.productId,
    context?.variantId,
  ]);

  useEffect(() => {
    if (!context) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchIntelligenceDrilldown({
      type: context.type,
      fromDate: context.fromDate,
      toDate: context.toDate,
      branchId: context.branchId,
      channel: context.channel,
      productId: context.productId,
      variantId: context.variantId,
      limit: PAGE_SIZE,
      offset,
    }).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.ok && res.data) {
        setData(res.data);
      } else {
        setData(null);
        setError(res.error || 'Could not load records.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [context, offset]);

  if (!context) return null;

  const fmtMoney = (v: unknown) => {
    const n = Number(v || 0);
    return `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const rows = data?.rows || [];
  const total = data?.total || 0;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + rows.length, total);

  const handleExportDrilldownCsv = () => {
    if (rows.length === 0) return;
    let header: string[] = [];
    let body: string[] = [];

    if (context.type === 'sales') {
      const hasProfit = rows.some((r) => typeof r.grossProfit === 'number');
      header = ['Invoice', 'Date', 'Channel', 'Customer', 'Total', ...(hasProfit ? ['Gross Profit'] : [])];
      body = rows.map((r) =>
        buildCsvRow([
          r.invoiceNumber || r.id,
          String(r.date || '').slice(0, 10),
          r.saleChannel === 'UNKNOWN' ? 'Unclassified' : r.saleChannel,
          r.customerName || 'Walk-in',
          Number(r.grandTotal || 0).toFixed(2),
          ...(hasProfit ? [Number(r.grossProfit || 0).toFixed(2)] : []),
        ])
      );
    } else if (context.type === 'returns') {
      header = ['Return #', 'Original Invoice', 'Date', 'Channel', 'Refund Value'];
      body = rows.map((r) =>
        buildCsvRow([
          r.returnNumber || r.id,
          r.originalInvoiceNumber || '',
          String(r.date || '').slice(0, 10),
          r.saleChannel === 'UNKNOWN' ? 'Unclassified' : r.saleChannel,
          Number(r.totalRefundValue || 0).toFixed(2),
        ])
      );
    } else if (context.type === 'inventory') {
      const hasVal = rows.some((r) => typeof r.stockValue === 'number');
      header = ['Product', 'Code', 'Category', 'Stock Qty', ...(hasVal ? ['Stock Value'] : [])];
      body = rows.map((r) =>
        buildCsvRow([
          r.name,
          r.code,
          r.category,
          Number(r.stockQty || 0),
          ...(hasVal ? [Number(r.stockValue || 0).toFixed(2)] : []),
        ])
      );
    } else if (context.type === 'customers') {
      const hasCredit = rows.some((r) => typeof r.outstandingBalance === 'number');
      header = ['Customer', 'Phone', 'Type', 'Total Spent', ...(hasCredit ? ['Outstanding'] : [])];
      body = rows.map((r) =>
        buildCsvRow([
          r.name,
          r.phone || '',
          r.type || '',
          Number(r.totalSpent || 0).toFixed(2),
          ...(hasCredit ? [Number(r.outstandingBalance || 0).toFixed(2)] : []),
        ])
      );
    } else if (context.type === 'suppliers') {
      header = ['Supplier', 'Purchases', 'Paid', 'Outstanding Payable'];
      body = rows.map((r) =>
        buildCsvRow([
          r.companyName || r.name,
          Number(r.totalPurchases || 0).toFixed(2),
          Number(r.paidAmount || 0).toFixed(2),
          Number(r.outstandingPayable || 0).toFixed(2),
        ])
      );
    } else if (context.type === 'journal') {
      header = ['Entry #', 'Date', 'Source Module', 'Channel', 'Total Debit'];
      body = rows.map((r) =>
        buildCsvRow([
          r.entryNumber || r.id,
          String(r.postingDate || '').slice(0, 10),
          r.sourceModule || '',
          r.saleChannel === 'UNKNOWN' ? 'Unclassified' : r.saleChannel,
          Number(r.totalDebit || 0).toFixed(2),
        ])
      );
    } else {
      header = ['Date', 'Type', 'Description', 'Amount'];
      body = rows.map((r) =>
        buildCsvRow([
          String(r.date || '').slice(0, 10),
          r.type || '',
          r.description || r.category || '',
          Number(r.amount || 0).toFixed(2),
        ])
      );
    }

    downloadCsvFile(
      `Intelligence_${context.type}_${context.fromDate}_to_${context.toDate}.csv`,
      [buildCsvRow(header), ...body]
    );
  };

  const renderRows = () => {
    if (context.type === 'sales') {
      const hasProfit = rows.some((r) => typeof r.grossProfit === 'number');
      return (
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2.5 pr-3 font-medium">Invoice</th>
              <th className="py-2.5 pr-3 font-medium">Date</th>
              <th className="py-2.5 pr-3 font-medium">Channel</th>
              <th className="py-2.5 pr-3 font-medium">Customer</th>
              <th className="py-2.5 pr-3 font-medium text-right">Total</th>
              {hasProfit && <th className="py-2.5 font-medium text-right">Gross Profit</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {rows.map((r) => (
              <tr key={String(r.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-2.5 pr-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {r.invoiceNumber || r.id}
                </td>
                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap font-mono">
                  {String(r.date || '').slice(0, 10)}
                </td>
                <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {r.saleChannel === 'UNKNOWN' ? 'Unclassified' : r.saleChannel}
                </td>
                <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 truncate max-w-[140px]">
                  {r.customerName || 'Walk-in'}
                </td>
                <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {fmtMoney(r.grandTotal)}
                </td>
                {hasProfit && (
                  <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {fmtMoney(r.grossProfit)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (context.type === 'returns') {
      return (
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2.5 pr-3 font-medium">Return #</th>
              <th className="py-2.5 pr-3 font-medium">Invoice</th>
              <th className="py-2.5 pr-3 font-medium">Date</th>
              <th className="py-2.5 pr-3 font-medium">Channel</th>
              <th className="py-2.5 font-medium text-right">Refund</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {rows.map((r) => (
              <tr key={String(r.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-2.5 pr-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {r.returnNumber || r.id}
                </td>
                <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {r.originalInvoiceNumber || '—'}
                </td>
                <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {String(r.date || '').slice(0, 10)}
                </td>
                <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                  {r.saleChannel === 'UNKNOWN' ? 'Unclassified' : r.saleChannel}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400 whitespace-nowrap">
                  {fmtMoney(r.totalRefundValue)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (context.type === 'inventory') {
      const hasVal = rows.some((r) => typeof r.stockValue === 'number');
      return (
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2.5 pr-3 font-medium">Product</th>
              <th className="py-2.5 pr-3 font-medium">Code</th>
              <th className="py-2.5 pr-3 font-medium">Category</th>
              <th className="py-2.5 pr-3 font-medium text-right">Stock</th>
              {hasVal && <th className="py-2.5 font-medium text-right">Stock Value</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {rows.map((r) => (
              <tr key={String(r.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                  <div>{r.name}</div>
                  {Array.isArray(r.variants) && r.variants.length > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {r.variants.slice(0, 4).map((v: any) => `${v.color}/${v.size}: ${v.stockQty}`).join(' · ')}
                      {r.variants.length > 4 ? ` · +${r.variants.length - 4} more` : ''}
                    </div>
                  )}
                </td>
                <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">{r.code}</td>
                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400">{r.category}</td>
                <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {Number(r.stockQty || 0).toLocaleString()}
                </td>
                {hasVal && (
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {fmtMoney(r.stockValue)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (context.type === 'customers') {
      const hasCredit = rows.some((r) => typeof r.outstandingBalance === 'number');
      return (
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2.5 pr-3 font-medium">Customer</th>
              <th className="py-2.5 pr-3 font-medium">Type</th>
              <th className="py-2.5 pr-3 font-medium text-right">Total Spent</th>
              {hasCredit && <th className="py-2.5 font-medium text-right">Outstanding</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {rows.map((r) => (
              <tr key={String(r.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                  <div>{r.name}</div>
                  {r.phone && <div className="text-[11px] font-mono text-slate-500">{r.phone}</div>}
                </td>
                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400">{r.type}</td>
                <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {fmtMoney(r.totalSpent)}
                </td>
                {hasCredit && (
                  <td className="py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                    {fmtMoney(r.outstandingBalance || 0)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (context.type === 'suppliers') {
      return (
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2.5 pr-3 font-medium">Supplier</th>
              <th className="py-2.5 pr-3 font-medium text-right">Purchases</th>
              <th className="py-2.5 pr-3 font-medium text-right">Paid</th>
              <th className="py-2.5 font-medium text-right">Payable</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {rows.map((r) => (
              <tr key={String(r.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                  {r.companyName || r.name}
                </td>
                <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {fmtMoney(r.totalPurchases)}
                </td>
                <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {fmtMoney(r.paidAmount)}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                  {fmtMoney(r.outstandingPayable)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (context.type === 'journal') {
      return (
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2.5 pr-3 font-medium">Entry</th>
              <th className="py-2.5 pr-3 font-medium">Date</th>
              <th className="py-2.5 pr-3 font-medium">Source</th>
              <th className="py-2.5 pr-3 font-medium">Channel</th>
              <th className="py-2.5 font-medium text-right">Debit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {rows.map((r) => (
              <tr key={String(r.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-2.5 pr-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {r.entryNumber || r.id}
                </td>
                <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {String(r.postingDate || '').slice(0, 10)}
                </td>
                <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">{r.sourceModule}</td>
                <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400">
                  {r.saleChannel === 'UNKNOWN' ? 'Unclassified' : r.saleChannel}
                </td>
                <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {fmtMoney(r.totalDebit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    return (
      <table className="w-full text-left text-xs border-collapse">
        <thead>
          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <th className="py-2.5 pr-3 font-medium">Date</th>
            <th className="py-2.5 pr-3 font-medium">Type</th>
            <th className="py-2.5 pr-3 font-medium">Description</th>
            <th className="py-2.5 font-medium text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {rows.map((r) => (
            <tr key={String(r.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
              <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                {String(r.date || '').slice(0, 10)}
              </td>
              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">{r.type}</td>
              <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300 truncate max-w-[200px]">
                {r.description || r.category}
              </td>
              <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {fmtMoney(r.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col h-full">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {context.breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb}-${idx}`}>
                  {idx > 0 && <ChevronRight className="w-3 h-3 shrink-0" />}
                  <span className={idx === context.breadcrumbs.length - 1 ? 'text-slate-800 dark:text-slate-200 font-medium' : ''}>
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
              {context.title}
            </h3>
            {context.subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{context.subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {rows.length > 0 && (
              <button
                type="button"
                onClick={handleExportDrilldownCsv}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            )}
            {context.targetTab && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenModule(context.targetTab!);
                }}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                Open Module
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drill-down"
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto px-5 py-4 space-y-3">
          {data && data.isComplete === false && (
            <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-lg text-[11px] text-amber-900 dark:text-amber-200">
              Data incomplete — results exceed the maximum safe processing range. Narrow the date range or branch filter for complete totals.
            </div>
          )}
          {data?.summary && Object.keys(data.summary).length > 0 && !loading && !error && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px]">
              {Object.entries(data.summary).map(([k, v]) => (
                <div key={k}>
                  <div className="text-slate-500 dark:text-slate-400 capitalize">
                    {k.replace(/([A-Z])/g, ' $1').trim()}
                  </div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {k.toLowerCase().includes('percent')
                      ? `${Number(v).toFixed(1)}%`
                      : k.toLowerCase().includes('units')
                      ? Number(v).toLocaleString()
                      : fmtMoney(v)}
                  </div>
                </div>
              ))}
            </div>
          )}
          {loading ? (
            <div className="space-y-3 py-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-8 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="py-10 text-center space-y-2">
              <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{error}</p>
              <p className="text-xs text-slate-500">Access restrictions and branch scope remain strictly enforced.</p>
            </div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching records found for this period and filter scope.
            </div>
          ) : (
            renderRows()
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          <span className="tabular-nums">
            Showing {pageStart}–{pageEnd} of {total.toLocaleString()}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={offset === 0 || loading}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={!data?.hasMore || loading}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
