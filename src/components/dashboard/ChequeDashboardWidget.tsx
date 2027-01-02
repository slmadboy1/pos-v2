import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowLeftRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileBarChart2,
  Users,
  Wallet,
} from 'lucide-react';
import { ChequeManagerSettings, ChequeRecord, DashboardVisibilitySettings } from '../../types';
import {
  computeChequeDashboardMetrics,
  formatMoney,
  loadChequeSettings,
} from '../../utils/chequeManagerUtils';

interface ChequeDashboardWidgetProps {
  cheques: ChequeRecord[];
  currency: string;
  onOpenChequeView: (filter: string) => void;
  visibility?: Partial<DashboardVisibilitySettings>;
  chequeSettings?: ChequeManagerSettings;
}

export const ChequeDashboardWidget: React.FC<ChequeDashboardWidgetProps> = ({
  cheques,
  currency,
  onOpenChequeView,
  visibility,
  chequeSettings,
}) => {
  const metrics = useMemo(() => {
    const settings = chequeSettings || loadChequeSettings();
    return computeChequeDashboardMetrics(cheques || [], settings);
  }, [cheques, chequeSettings]);

  const showDueToday = visibility?.chequeShowDueToday !== false;
  const showNeedAttention = visibility?.chequeShowNeedAttention !== false;
  const showActiveReminders = visibility?.chequeShowActiveReminders !== false;
  const showInHand = visibility?.chequeShowInHand !== false;
  const showWithParties = visibility?.chequeShowWithParties !== false;
  const showExpiringSoon = visibility?.chequeShowExpiringSoon !== false;
  const showQuickSummaryStrip = visibility?.chequeShowQuickSummaryStrip !== false;
  const showQuickNavLinks = visibility?.chequeShowQuickNavLinks !== false;

  const expiringTotalCount = metrics.expiry.expiringSoon.count + metrics.expiry.expired.count;
  const expiringTotalAmount = metrics.expiry.expiringSoon.total + metrics.expiry.expired.total;

  const allCards = [
    {
      id: 'due_today',
      visible: showDueToday,
      label: 'Due Today',
      count: metrics.today.dueToday.count,
      amount: metrics.today.dueToday.total,
      icon: CalendarClock,
      accent: metrics.today.dueToday.count > 0
        ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300'
        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300',
      iconColor: metrics.today.dueToday.count > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400',
    },
    {
      id: 'needing_attention',
      visible: showNeedAttention,
      label: 'Need Attention',
      count: metrics.today.needingAttention.count,
      amount: metrics.today.needingAttention.total,
      icon: Clock,
      accent: metrics.today.needingAttention.count > 0
        ? 'border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300',
      iconColor: metrics.today.needingAttention.count > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400',
    },
    {
      id: 'reminders',
      visible: showActiveReminders,
      label: 'Active Reminders',
      count: metrics.today.activeReminders.count,
      amount: null as number | null,
      sublabel: metrics.today.activeReminders.count > 0 ? 'Click to review alarms' : 'All caught up',
      icon: BellRing,
      accent: metrics.today.activeReminders.count > 0
        ? 'border-rose-200 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300',
      iconColor: metrics.today.activeReminders.count > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400',
    },
    {
      id: 'in_hand',
      visible: showInHand,
      label: 'In Hand',
      count: metrics.summary.inHand.count,
      amount: metrics.summary.inHand.total,
      icon: Wallet,
      accent: 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      id: 'with_parties',
      visible: showWithParties,
      label: 'With Parties',
      count: metrics.summary.withParties.count,
      amount: metrics.summary.withParties.total,
      icon: ArrowLeftRight,
      accent: 'border-sky-200 dark:border-sky-800/80 bg-sky-50/50 dark:bg-sky-950/25 text-sky-800 dark:text-sky-300',
      iconColor: 'text-sky-600 dark:text-sky-400',
    },
    {
      id: metrics.expiry.expired.count > 0 ? 'expired' : 'expiring_soon',
      visible: showExpiringSoon,
      label: metrics.expiry.expired.count > 0 ? 'Expired / Soon' : 'Expiring Soon',
      count: expiringTotalCount,
      amount: expiringTotalAmount,
      icon: AlertTriangle,
      accent: metrics.expiry.expired.count > 0
        ? 'border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/35 text-rose-800 dark:text-rose-300'
        : expiringTotalCount > 0
        ? 'border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300',
      iconColor: metrics.expiry.expired.count > 0 ? 'text-rose-600 dark:text-rose-400' : expiringTotalCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400',
    },
  ];

  const cards = allCards.filter((c) => c.visible);
  const gridColsClass =
    cards.length <= 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : cards.length === 3
      ? 'grid-cols-1 sm:grid-cols-3'
      : cards.length === 4
      ? 'grid-cols-2 lg:grid-cols-4'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
              Cheque Manager Overview
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Live snapshot across received, issued &amp; endorsed cheques — click any card to open its list.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenChequeView('dashboard')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white text-xs font-semibold transition-colors cursor-pointer"
        >
          <span>Open Cheque Dashboard</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-4 space-y-3">
        {cards.length > 0 && (
          <div className={`grid ${gridColsClass} gap-2.5`}>
            {cards.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onOpenChequeView(card.id)}
                  className={`text-left p-3 rounded-lg border transition-all hover:shadow-sm hover:-translate-y-0.5 cursor-pointer ${card.accent}`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1.5">
                    <span className="text-[11px] font-semibold leading-tight">{card.label}</span>
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${card.iconColor}`} />
                  </div>
                  <div className="text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white leading-none">
                    {card.count}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums opacity-80 mt-1.5 truncate">
                    {card.amount === null ? card.sublabel : formatMoney(card.amount, currency)}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {(showQuickSummaryStrip || showQuickNavLinks) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
            {showQuickSummaryStrip ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() => onOpenChequeView('upcoming_7')}
                  className="hover:text-indigo-600 dark:hover:text-indigo-400 font-medium cursor-pointer"
                >
                  Upcoming 7d: <strong className="font-mono text-slate-900 dark:text-white">{metrics.upcoming.next7Days.count}</strong>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChequeView('upcoming_30')}
                  className="hover:text-indigo-600 dark:hover:text-indigo-400 font-medium cursor-pointer"
                >
                  Upcoming 30d: <strong className="font-mono text-slate-900 dark:text-white">{metrics.upcoming.next30Days.count}</strong>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChequeView('bounced')}
                  className="hover:text-rose-600 dark:hover:text-rose-400 font-medium cursor-pointer"
                >
                  Bounced: <strong className={`font-mono ${metrics.summary.bouncedTotal.count > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>{metrics.summary.bouncedTotal.count}</strong>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChequeView('received')}
                  className="hover:text-indigo-600 dark:hover:text-indigo-400 font-medium cursor-pointer"
                >
                  Received: <strong className="font-mono text-slate-900 dark:text-white">{metrics.summary.receivedTotal.count}</strong>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChequeView('issued')}
                  className="hover:text-indigo-600 dark:hover:text-indigo-400 font-medium cursor-pointer"
                >
                  Issued: <strong className="font-mono text-slate-900 dark:text-white">{metrics.summary.issuedTotal.count}</strong>
                </button>
              </div>
            ) : <div />}
            {showQuickNavLinks && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenChequeView('parties')}
                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 font-semibold cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Parties</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChequeView('reports')}
                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 font-semibold cursor-pointer"
                >
                  <FileBarChart2 className="w-3.5 h-3.5" />
                  <span>Reports</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
