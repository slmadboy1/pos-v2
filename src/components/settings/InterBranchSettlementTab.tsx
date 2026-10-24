import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { InterBranchSettlementEntry } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  ArrowRightLeft,
  Search,
  CheckCircle2,
  Clock,
  Printer,
  FileSpreadsheet,
  Building2,
  Calendar,
  User,
  Phone,
  AlertCircle,
  Check,
  X,
  CreditCard,
  DollarSign,
  TrendingUp,
  Tag,
  RefreshCw,
} from 'lucide-react';
import { printHtmlDocument } from '../../utils/printReceipt';
import { escapeHtml } from '../../utils/securityUtils';

interface InterBranchSettlementTabProps {
  onNotify?: (msg: string) => void;
}

export const InterBranchSettlementTab: React.FC<InterBranchSettlementTabProps> = ({ onNotify }) => {
  const {
    interBranchSettlements,
    settleInterBranchEntry,
    locations,
    storeSettings,
    currentUser,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState('all');
  const [returningFilter, setReturningFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'settled'>('all');

  // Settle entry modal state
  const [settlingEntry, setSettlingEntry] = useState<InterBranchSettlementEntry | null>(null);
  const [settlementMethod, setSettlementMethod] = useState<'internal_bank_transfer' | 'cash_settlement' | 'inter_company_journal' | 'netted_balance'>('internal_bank_transfer');
  const [refNumber, setRefNumber] = useState('');
  const [settlementNotes, setSettlementNotes] = useState('');

  // Filtered entries
  const filteredEntries = useMemo(() => {
    return interBranchSettlements.filter((item) => {
      if (originFilter !== 'all' && item.originLocationId !== originFilter) return false;
      if (returningFilter !== 'all' && item.returningLocationId !== returningFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesInv = item.invoiceNumber && item.invoiceNumber.toLowerCase().includes(q);
        const matchesRet = item.returnNumber && item.returnNumber.toLowerCase().includes(q);
        const matchesCust = item.customerName && item.customerName.toLowerCase().includes(q);
        const matchesItem = item.itemSummary && item.itemSummary.toLowerCase().includes(q);
        if (!matchesInv && !matchesRet && !matchesCust && !matchesItem) return false;
      }
      return true;
    });
  }, [interBranchSettlements, originFilter, returningFilter, statusFilter, searchQuery]);

  // Aggregate Statistics
  const stats = useMemo(() => {
    let pendingCount = 0;
    let pendingVal = 0;
    let settledCount = 0;
    let settledVal = 0;

    interBranchSettlements.forEach((item) => {
      if (item.status === 'pending') {
        pendingCount++;
        pendingVal += item.amount;
      } else {
        settledCount++;
        settledVal += item.amount;
      }
    });

    return {
      totalCount: interBranchSettlements.length,
      pendingCount,
      pendingVal,
      settledCount,
      settledVal,
    };
  }, [interBranchSettlements]);

  // Net Inter-Branch Balance Matrix (who owes whom)
  const branchNetBalances = useMemo(() => {
    // Key: "fromId->toId"
    const pairs: Record<string, { fromId: string; fromName: string; toId: string; toName: string; netAmount: number; count: number }> = {};

    interBranchSettlements.forEach((item) => {
      if (item.status === 'pending') {
        const key = `${item.originLocationId}->${item.returningLocationId}`;
        if (!pairs[key]) {
          pairs[key] = {
            fromId: item.originLocationId,
            fromName: item.originLocationName,
            toId: item.returningLocationId,
            toName: item.returningLocationName,
            netAmount: 0,
            count: 0,
          };
        }
        pairs[key].netAmount += item.amount;
        pairs[key].count += 1;
      }
    });

    return Object.values(pairs).filter((p) => p.netAmount > 0);
  }, [interBranchSettlements]);

  const handleOpenSettleModal = (entry: InterBranchSettlementEntry) => {
    setSettlingEntry(entry);
    setRefNumber(`IBS-TX-${Date.now().toString().slice(-6)}`);
    setSettlementNotes(`Cleared inter-branch return for Invoice #${entry.invoiceNumber}`);
    setSettlementMethod('internal_bank_transfer');
  };

  const handleConfirmSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingEntry) return;

    settleInterBranchEntry(
      settlingEntry.id,
      currentUser.name || 'Branch Manager',
      settlementNotes,
      settlementMethod,
      refNumber
    );

    if (onNotify) {
      onNotify(`Inter-branch entry for Bill #${settlingEntry.invoiceNumber} successfully cleared.`);
    }

    setSettlingEntry(null);
  };

  const handlePrintReconciliation = () => {
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Inter-Branch Settlement Statement</title>
        <style>
          body { font-family: monospace, sans-serif; padding: 24px; color: #111; }
          h2 { margin: 0 0 4px 0; text-transform: uppercase; }
          .header { border-bottom: 2px solid #000; padding-bottom: 12px; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 11px; }
          th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; }
          th { background: #f0f0f0; }
          .amount { text-align: right; }
          .badge { padding: 2px 6px; font-size: 9px; border-radius: 3px; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="header">
          <h2>${escapeHtml(storeSettings.businessName || 'Textile Management System')}</h2>
          <div><strong>INTER-BRANCH CROSS-RETURN RECONCILIATION STATEMENT</strong></div>
          <div>Generated Date: ${escapeHtml(new Date().toLocaleString())} | Operator: ${escapeHtml(currentUser.name)}</div>
          <div>Pending Clearance Balance: ${escapeHtml(currency)} ${stats.pendingVal.toFixed(2)} (${stats.pendingCount} records)</div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Bill #</th>
              <th>Origin Branch (Owes)</th>
              <th>Returning Branch (Receives)</th>
              <th>Item Summary</th>
              <th class="amount">Amount (${escapeHtml(currency)})</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${filteredEntries
              .map(
                (e) => `
              <tr>
                <td>${escapeHtml(e.date)}</td>
                <td>${escapeHtml(e.type === 'cross_branch_exchange' ? 'Exchange' : 'Return')}</td>
                <td>${escapeHtml(e.invoiceNumber)}</td>
                <td>${escapeHtml(e.originLocationName)}</td>
                <td>${escapeHtml(e.returningLocationName)}</td>
                <td>${escapeHtml(e.itemSummary)}</td>
                <td class="amount">${escapeHtml(currency)} ${e.amount.toFixed(2)}</td>
                <td><strong>${escapeHtml(e.status.toUpperCase())}</strong></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </body>
      </html>
    `;

    printHtmlDocument(html, 'Inter_Branch_Settlements');
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="p-4 bg-gradient-to-r from-amber-950 via-slate-900 to-amber-950 rounded-xl text-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/30 text-amber-200 border border-amber-400/30">
                Inter-Branch Clearing Accounts
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/30 text-emerald-200 border border-emerald-400/30">
                Cross-Branch Returns & Exchanges
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold">
              Inter-Branch Settlements & Clearing Ledger
            </h2>
            <p className="text-xs text-slate-300">
              When a customer purchases fabric at Branch A and returns/exchanges it at Branch B, the system restocks the product to Branch B and tracks inter-branch clearing liabilities.
            </p>
          </div>

          <button
            type="button"
            onClick={handlePrintReconciliation}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Reconciliation Statement</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-slate-500 text-[11px] font-semibold">Total Cross-Branch Events</span>
          <div className="text-xl font-black text-slate-900 mt-1 font-mono">{stats.totalCount}</div>
          <span className="text-[10px] text-slate-400">Across all retail branches</span>
        </div>

        <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-amber-800 text-[11px] font-bold">Pending Clearance</span>
            <span className="text-[10px] bg-amber-200 text-amber-900 font-bold px-1.5 py-0.2 rounded font-mono">
              {stats.pendingCount} bills
            </span>
          </div>
          <div className="text-xl font-black text-amber-950 mt-1 font-mono">
            {currency} {stats.pendingVal.toFixed(2)}
          </div>
          <span className="text-[10px] text-amber-700">Requires inter-branch settlement</span>
        </div>

        <div className="bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-emerald-800 text-[11px] font-bold">Cleared & Settled</span>
            <span className="text-[10px] bg-emerald-200 text-emerald-900 font-bold px-1.5 py-0.2 rounded font-mono">
              {stats.settledCount} bills
            </span>
          </div>
          <div className="text-xl font-black text-emerald-950 mt-1 font-mono">
            {currency} {stats.settledVal.toFixed(2)}
          </div>
          <span className="text-[10px] text-emerald-700">Reconciled between branches</span>
        </div>

        <div className="bg-indigo-50/70 p-3.5 rounded-xl border border-indigo-200 shadow-2xs">
          <span className="text-indigo-800 text-[11px] font-bold">Active Debt Pairs</span>
          <div className="text-xl font-black text-indigo-950 mt-1 font-mono">
            {branchNetBalances.length}
          </div>
          <span className="text-[10px] text-indigo-700">Branch-to-branch balances</span>
        </div>
      </div>

      {/* Net Balance Matrix (Who Owes Whom) */}
      {branchNetBalances.length > 0 && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 text-xs uppercase tracking-wide">
              <TrendingUp className="w-4 h-4 text-amber-600" />
              <span>Outstanding Branch-to-Branch Liabilities Matrix</span>
            </div>
            <span className="text-[11px] text-slate-500">Origin Branch owes Returning Branch</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {branchNetBalances.map((b) => (
              <div
                key={`${b.fromId}-${b.toId}`}
                className="p-3 rounded-lg border border-amber-300 bg-amber-50/50 flex items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="text-[11px] font-bold text-slate-800">
                    <span className="text-rose-700">{b.fromName}</span>
                    <span className="text-slate-400 mx-1.5">➔ owes ➔</span>
                    <span className="text-emerald-700">{b.toName}</span>
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {b.count} cross-branch return/exchange item(s)
                  </div>
                </div>

                <div className="text-right">
                  <span className="font-mono font-black text-xs text-amber-950 block">
                    {currency} {b.netAmount.toFixed(2)}
                  </span>
                  <span className="text-[9px] uppercase font-bold text-amber-700 bg-amber-100 px-1 py-0.2 rounded">
                    Pending
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative w-full">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Invoice #, Return Voucher #, Customer Name..."
              className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-800 font-semibold focus:outline-none"
          >
            <option value="all">Origin: All Branches</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                Origin: {loc.name}
              </option>
            ))}
          </select>

          <select
            value={returningFilter}
            onChange={(e) => setReturningFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-800 font-semibold focus:outline-none"
          >
            <option value="all">Returning: All Branches</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                Restocked: {loc.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-slate-800 font-semibold focus:outline-none"
          >
            <option value="all">Status: All</option>
            <option value="pending">Pending Settlement</option>
            <option value="settled">Settled / Cleared</option>
          </select>
        </div>
      </div>

      {/* Settlements Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden text-xs">
        {filteredEntries.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-2">
            <ArrowRightLeft className="w-10 h-10 mx-auto text-slate-300 stroke-1" />
            <p className="font-semibold text-slate-700">No Inter-Branch Settlements Found</p>
            <p className="text-xs text-slate-400">
              When a customer brings an item bought at one branch to another branch for return or exchange, transactions will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 text-[11px] uppercase font-bold tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Date & Type</th>
                  <th className="py-2.5 px-3">Bill & Voucher Ref</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Origin Store (Owes)</th>
                  <th className="py-2.5 px-3">Returning Store (Stocked)</th>
                  <th className="py-2.5 px-3">Returned Goods</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-normal">
                {filteredEntries.map((entry) => {
                  const isPending = entry.status === 'pending';

                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{entry.date}</div>
                        <span
                          className={`text-[9px] uppercase font-bold px-1.5 py-0.2 rounded inline-block mt-0.5 ${
                            entry.type === 'cross_branch_exchange'
                              ? 'bg-sky-100 text-sky-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {entry.type === 'cross_branch_exchange' ? 'Exchange' : 'Return'}
                        </span>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-mono font-bold text-indigo-700">#{entry.invoiceNumber}</div>
                        {entry.returnNumber && (
                          <div className="text-[10px] text-slate-500 font-mono">Ref: {entry.returnNumber}</div>
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800">{entry.customerName || 'Walk-in'}</div>
                        {entry.customerPhone && (
                          <div className="text-[10px] text-slate-400 font-mono">{entry.customerPhone}</div>
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900 flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-rose-500 shrink-0" />
                          <span>{entry.originLocationName}</span>
                        </div>
                        <span className="text-[10px] text-slate-400">Sold & collected cash</span>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900 flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-emerald-500 shrink-0" />
                          <span>{entry.returningLocationName}</span>
                        </div>
                        <span className="text-[10px] text-emerald-700 font-semibold">Restocked here</span>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="max-w-[200px] truncate text-slate-700" title={entry.itemSummary}>
                          {entry.itemSummary}
                        </div>
                        {entry.notes && (
                          <div className="text-[10px] text-slate-400 truncate max-w-[200px]" title={entry.notes}>
                            {entry.notes}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <div className="font-mono font-black text-slate-900">
                          {currency} {entry.amount.toFixed(2)}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        {isPending ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                            Pending Clearance
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 inline-block">
                              Settled
                            </span>
                            {entry.settledAt && (
                              <div className="text-[9px] text-slate-400">{entry.settledAt.slice(0, 10)}</div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        {isPending ? (
                          <button
                            type="button"
                            onClick={() => handleOpenSettleModal(entry)}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs transition-colors shadow-2xs cursor-pointer"
                          >
                            Settle Entry
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400 italic">Cleared</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Settle Entry Modal */}
      {settlingEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  RECONCILE & SETTLE INTER-BRANCH BALANCE
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSettlingEntry(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSettle} className="space-y-3">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Original Invoice:</span>
                  <span className="font-mono font-bold text-slate-900">#{settlingEntry.invoiceNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Debtor (Owes):</span>
                  <span className="font-bold text-rose-700">{settlingEntry.originLocationName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Creditor (Receives):</span>
                  <span className="font-bold text-emerald-700">{settlingEntry.returningLocationName}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1 font-bold">
                  <span className="text-slate-700">Settlement Amount:</span>
                  <span className="font-mono text-indigo-700 text-sm">
                    {currency} {settlingEntry.amount.toFixed(2)}
                  </span>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Settlement Clearing Mode *</label>
                <select
                  value={settlementMethod}
                  onChange={(e) => setSettlementMethod(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500 font-semibold"
                >
                  <option value="internal_bank_transfer">Internal Bank Transfer (HQ Clearing)</option>
                  <option value="cash_settlement">Direct Cash Reimbursement</option>
                  <option value="inter_company_journal">Inter-Branch Journal Entry (End of Month Netting)</option>
                  <option value="netted_balance">Bilateral Counter-Exchange Offset</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Reference / UTR / Voucher Number *</label>
                <input
                  type="text"
                  required
                  value={refNumber}
                  onChange={(e) => setRefNumber(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 font-mono uppercase focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Clearing Notes / Audit Memo</label>
                <textarea
                  rows={2}
                  value={settlementNotes}
                  onChange={(e) => setSettlementNotes(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSettlingEntry(null)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs shadow-xs transition-colors"
                >
                  Confirm Settlement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
