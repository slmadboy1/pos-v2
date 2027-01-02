import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Eye,
  FileBarChart2,
  FileSpreadsheet,
  LayoutDashboard,
  ListFilter,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  AlertTriangle,
  Clock,
  CheckSquare,
  Square,
  Paperclip,
} from 'lucide-react';
import {
  BankAccount,
  ChequeBackupSnapshot,
  ChequeManagerSettings,
  ChequeRecord,
  ChequeStatus,
  Customer,
  Supplier,
} from '../../types';
import {
  buildChequeReport,
  buildChequeReportHtml,
  buildDepositSlipHtml,
  CHEQUE_REPORT_TYPES,
  CHEQUE_STATUS_META,
  ChequeFilterState,
  ChequeQuickScope,
  ChequeReportType,
  computeChequeDashboardMetrics,
  createChequeBackupSnapshot,
  downloadChequeBackupJson,
  downloadChequeExcelExport,
  downloadChequeReportExcel,
  filterAndSortCheques,
  formatMoney,
  getChequeExpiryInfo,
  getChequeStatusMeta,
  getEffectiveReminderConfig,
  isChequeInHand,
  isChequeWithParties,
  isReminderDue,
  isReminderMissed,
  normalizePartyKey,
  parseChequeBackupJson,
  printHtmlInHiddenIframe,
  pruneChequeBackups,
} from '../../utils/chequeManagerUtils';
import { isChequeAvailableForThirdPartyEndorsement } from '../../utils/chequeAccountingUtils';

export type ManagerSubTab = 'dashboard' | 'register' | 'reminders' | 'parties' | 'reports' | 'safety';

export interface ChequeExternalNav {
  subTab?: ManagerSubTab;
  scope?: ChequeQuickScope;
  type?: 'all' | 'received' | 'issued';
  status?: ChequeStatus | 'all';
  search?: string;
  nonce: number;
}

interface ChequeManagerPanelProps {
  cheques: ChequeRecord[];
  customers: Customer[];
  suppliers: Supplier[];
  bankAccounts: BankAccount[];
  currencySymbol: string;
  businessName: string;
  actorName: string;
  settings: ChequeManagerSettings;
  backups: ChequeBackupSnapshot[];
  onUpdateSettings: (next: ChequeManagerSettings) => void;
  onRefreshBackups: () => void;
  onOpenAddCheque: () => void;
  onOpenChequeDetail: (cheque: ChequeRecord) => void;
  onOpenEndorse: (cheque: ChequeRecord) => void;
  onReturnToHand: (cheque: ChequeRecord) => void;
  onStatusAction: (cheque: ChequeRecord, status: ChequeStatus) => void;
  onOpenReminder: (cheque: ChequeRecord) => void;
  onBulkStatus: (chequeIds: string[], status: 'deposited' | 'presented' | 'on_hold' | 'pending') => Promise<void>;
  onBulkClear: (chequeIds: string[], bankAccountId?: string) => Promise<void>;
  onUpdateCheque: (id: string, updates: Partial<ChequeRecord>) => void;
  onArchiveToggle: (cheque: ChequeRecord, archive: boolean) => void;
  onDeleteRequest: (cheque: ChequeRecord) => void;
  onRestoreBackup: (cheques: ChequeRecord[]) => void;
  onQuickDoneReminder: (cheque: ChequeRecord) => void;
  onQuickSnoozeReminder: (cheque: ChequeRecord) => void;
  externalNav?: ChequeExternalNav | null;
}

const DEFAULT_FILTER: ChequeFilterState = {
  scope: 'all',
  search: '',
  type: 'all',
  status: 'all',
  bank: '',
  party: '',
  dateFrom: '',
  dateTo: '',
  sortBy: 'due_asc',
};

export const ChequeManagerPanel: React.FC<ChequeManagerPanelProps> = ({
  cheques,
  customers,
  suppliers,
  bankAccounts,
  currencySymbol,
  businessName,
  actorName,
  settings,
  backups,
  onUpdateSettings,
  onRefreshBackups,
  onOpenAddCheque,
  onOpenChequeDetail,
  onOpenEndorse,
  onReturnToHand,
  onStatusAction,
  onOpenReminder,
  onBulkStatus,
  onBulkClear,
  onArchiveToggle,
  onDeleteRequest,
  onRestoreBackup,
  onQuickDoneReminder,
  onQuickSnoozeReminder,
  externalNav,
}) => {
  const [subTab, setSubTab] = useState<ManagerSubTab>('dashboard');
  const [filter, setFilter] = useState<ChequeFilterState>(DEFAULT_FILTER);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBankId, setBulkBankId] = useState<string>(bankAccounts[0]?.id || '');
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    if (!externalNav) return;
    if (externalNav.subTab) setSubTab(externalNav.subTab);
    if (externalNav.subTab === 'register' || externalNav.scope || externalNav.type || externalNav.status || externalNav.search !== undefined) {
      setFilter({
        ...DEFAULT_FILTER,
        scope: externalNav.scope || 'all',
        type: externalNav.type || 'all',
        status: externalNav.status || 'all',
        search: externalNav.search || '',
      });
      setSelectedIds([]);
    }
  }, [externalNav?.nonce]);

  // Reports state
  const [reportType, setReportType] = useState<ChequeReportType>('pending');
  const [reportFrom, setReportFrom] = useState<string>('');
  const [reportTo, setReportTo] = useState<string>('');

  // Safety / Backup state
  const [safetyMessage, setSafetyMessage] = useState<string | null>(null);
  const [pendingRestoreList, setPendingRestoreList] = useState<{ label: string; cheques: ChequeRecord[] } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  // Parties search
  const [partySearch, setPartySearch] = useState('');

  const metrics = useMemo(
    () => computeChequeDashboardMetrics(cheques, settings),
    [cheques, settings]
  );

  const filteredCheques = useMemo(
    () => filterAndSortCheques(cheques, filter, settings),
    [cheques, filter, settings]
  );

  const archivedCheques = useMemo(
    () => cheques.filter((c) => Boolean(c.isArchived)),
    [cheques]
  );

  const uniqueBanks = useMemo(() => {
    const s = new Set<string>();
    cheques.forEach((c) => {
      if (c.bankName) s.add(c.bankName.trim());
    });
    return Array.from(s).sort();
  }, [cheques]);

  const reminderLists = useMemo(() => {
    const active = cheques.filter((c) => !c.isArchived);
    const due: ChequeRecord[] = [];
    const missed: ChequeRecord[] = [];
    const snoozed: ChequeRecord[] = [];
    const scheduled: ChequeRecord[] = [];
    const now = new Date();
    for (const c of active) {
      const cfg = getEffectiveReminderConfig(c);
      if (!cfg || !cfg.enabled || cfg.completedAt) continue;
      if (isReminderDue(c, now)) due.push(c);
      else if (isReminderMissed(c, now)) missed.push(c);
      else if (cfg.snoozedUntil && Date.parse(cfg.snoozedUntil) > now.getTime()) snoozed.push(c);
      else scheduled.push(c);
    }
    return { due, missed, snoozed, scheduled };
  }, [cheques]);

  const reportResult = useMemo(
    () =>
      buildChequeReport({
        type: reportType,
        cheques,
        dateFrom: reportFrom || undefined,
        dateTo: reportTo || undefined,
        currencySymbol,
        settings,
      }),
    [reportType, cheques, reportFrom, reportTo, currencySymbol, settings]
  );

  const partyDirectory = useMemo(() => {
    const stats = new Map<string, { openCount: number; openTotal: number; bounced: number }>();
    for (const c of cheques) {
      if (c.isArchived) continue;
      const key = normalizePartyKey(c.partyName);
      if (!key) continue;
      const st = stats.get(key) || { openCount: 0, openTotal: 0, bounced: 0 };
      if (CHEQUE_STATUS_META[c.status]?.isOpen) {
        st.openCount += 1;
        st.openTotal += Number(c.amount || 0);
      }
      if (c.status === 'bounced') st.bounced += 1;
      stats.set(key, st);
    }
    const items: Array<{
      key: string;
      name: string;
      role: 'Customer' | 'Supplier';
      phone: string;
      defaultBank: string;
      openCount: number;
      openTotal: number;
      bounced: number;
    }> = [];
    for (const c of customers) {
      const key = normalizePartyKey(c.name);
      const st = stats.get(key) || { openCount: 0, openTotal: 0, bounced: 0 };
      items.push({
        key: `cust_${c.id}`,
        name: c.name,
        role: 'Customer',
        phone: c.phone || '-',
        defaultBank: settings.defaultBanksByPartyKey[key] || '',
        ...st,
      });
    }
    for (const s of suppliers) {
      const key = normalizePartyKey(s.name);
      const st = stats.get(key) || { openCount: 0, openTotal: 0, bounced: 0 };
      items.push({
        key: `sup_${s.id}`,
        name: s.name,
        role: 'Supplier',
        phone: s.phone || '-',
        defaultBank: settings.defaultBanksByPartyKey[key] || s.bankDetails || '',
        ...st,
      });
    }
    const q = partySearch.trim().toLowerCase();
    return q
      ? items.filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.phone.toLowerCase().includes(q) ||
            i.defaultBank.toLowerCase().includes(q)
        )
      : items;
  }, [cheques, customers, suppliers, settings.defaultBanksByPartyKey, partySearch]);

  const jumpToScope = (scope: ChequeQuickScope) => {
    setFilter({ ...DEFAULT_FILTER, scope });
    setSelectedIds([]);
    setSubTab('register');
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredCheques.map((c) => c.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : visibleIds);
  };

  const selectedCheques = useMemo(
    () => cheques.filter((c) => selectedIds.includes(c.id)),
    [cheques, selectedIds]
  );

  const handleBulkPrintDepositSlip = () => {
    if (selectedCheques.length === 0) return;
    const bankObj = bankAccounts.find((b) => b.id === bulkBankId);
    const html = buildDepositSlipHtml({
      cheques: selectedCheques,
      bankAccountLabel: bankObj ? `${bankObj.bankName} — ${bankObj.accountNumber}` : 'Deposit Bank Account',
      businessName,
      currencySymbol,
    });
    printHtmlInHiddenIframe(html);
  };

  const handleBulkArchive = () => {
    for (const c of selectedCheques) {
      if (!c.isArchived) onArchiveToggle(c, true);
    }
    setSelectedIds([]);
  };

  const handleBulkActionStatus = async (status: 'deposited' | 'presented' | 'on_hold' | 'pending') => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkStatus(selectedIds, status);
      setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkClearClick = async () => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkClear(selectedIds, bulkBankId || undefined);
      setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleCreateManualBackup = () => {
    const snap = createChequeBackupSnapshot(cheques, 'manual', settings.backupRetentionDays);
    onRefreshBackups();
    setSafetyMessage(`Manual backup created (${snap.chequeCount} cheques saved).`);
  };

  const handleBackupUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseChequeBackupJson(String(reader.result || ''));
      if (!parsed) {
        setSafetyMessage('Invalid backup file. Please upload a valid Cheque Manager JSON backup.');
        return;
      }
      setPendingRestoreList({ label: `${file.name} (${parsed.length} cheques)`, cheques: parsed });
    };
    reader.readAsText(file);
  };

  const subTabs: Array<{ id: ManagerSubTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'register', label: 'Register', icon: <ListFilter className="w-4 h-4" />, badge: metrics.summary.totalOpen.count },
    { id: 'reminders', label: 'Reminders', icon: <BellRing className="w-4 h-4" />, badge: reminderLists.due.length + reminderLists.missed.length },
    { id: 'parties', label: 'Parties', icon: <Users className="w-4 h-4" /> },
    { id: 'reports', label: 'Reports', icon: <FileBarChart2 className="w-4 h-4" /> },
    { id: 'safety', label: 'Safety & Backups', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  const renderMetricCard = (
    title: string,
    count: number,
    total: number,
    accent: string,
    scope: ChequeQuickScope
  ) => (
    <button
      key={`${title}_${scope}`}
      type="button"
      onClick={() => jumpToScope(scope)}
      className={`text-left rounded-xl p-3.5 border transition-all hover:shadow-md hover:-translate-y-0.5 ${accent}`}
    >
      <div className="text-[11px] font-bold uppercase tracking-wide opacity-80">{title}</div>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-extrabold">{count}</span>
        <span className="text-xs font-bold truncate">{formatMoney(total, currencySymbol)}</span>
      </div>
    </button>
  );

  return (
    <div className="space-y-4">
      {/* Header + Sub-nav */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Cheque Manager</h2>
            <p className="text-xs text-slate-500">
              Own &amp; 3rd-party cheques, recurring alarms, bulk deposit slips, attachments, reports &amp; backup safety
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadChequeExcelExport(filteredCheques)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              Export Excel
            </button>
            <button
              type="button"
              onClick={onOpenAddCheque}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Add Cheque
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
          {subTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                subTab === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.icon}
              {tab.label}
              {tab.badge !== undefined && tab.badge > 0 && (
                <span
                  className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    subTab === tab.id ? 'bg-amber-400 text-slate-900' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* DASHBOARD TAB */}
      {subTab === 'dashboard' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600" /> Today — Action Required
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              {renderMetricCard('Needing Attention', metrics.today.needingAttention.count, metrics.today.needingAttention.total, 'bg-red-50 border-red-200 text-red-900', 'needing_attention')}
              {renderMetricCard('Due Today', metrics.today.dueToday.count, metrics.today.dueToday.total, 'bg-amber-50 border-amber-200 text-amber-900', 'due_today')}
              {renderMetricCard('Needing Deposit', metrics.today.needingDeposit.count, metrics.today.needingDeposit.total, 'bg-blue-50 border-blue-200 text-blue-900', 'needing_deposit')}
              {renderMetricCard('Follow-Ups', metrics.today.followUps.count, metrics.today.followUps.total, 'bg-indigo-50 border-indigo-200 text-indigo-900', 'follow_ups')}
              {renderMetricCard('Active Reminders', metrics.today.activeReminders.count, metrics.today.activeReminders.total, 'bg-purple-50 border-purple-200 text-purple-900', 'active_reminders')}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-600" /> Upcoming Maturities
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {renderMetricCard('Next 7 Days', metrics.upcoming.next7Days.count, metrics.upcoming.next7Days.total, 'bg-sky-50 border-sky-200 text-sky-900', 'upcoming_7')}
                {renderMetricCard('Next 30 Days', metrics.upcoming.next30Days.count, metrics.upcoming.next30Days.total, 'bg-cyan-50 border-cyan-200 text-cyan-900', 'upcoming_30')}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-orange-600" /> Validity Expiry ({settings.validityDays}d validity)
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {renderMetricCard(`Expiring Soon (${settings.expiryWarningDays}d)`, metrics.expiry.expiringSoon.count, metrics.expiry.expiringSoon.total, 'bg-orange-50 border-orange-200 text-orange-900', 'expiring_soon')}
                {renderMetricCard('Expired Open', metrics.expiry.expired.count, metrics.expiry.expired.total, 'bg-rose-50 border-rose-200 text-rose-900', 'expired')}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Summary Counts &amp; Totals
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {renderMetricCard('In Hand (Received)', metrics.summary.inHand.count, metrics.summary.inHand.total, 'bg-emerald-50 border-emerald-200 text-emerald-900', 'in_hand')}
              {renderMetricCard('With Parties (Endorsed)', metrics.summary.withParties.count, metrics.summary.withParties.total, 'bg-purple-50 border-purple-200 text-purple-900', 'with_parties')}
              {renderMetricCard('All Pending Open', metrics.summary.totalOpen.count, metrics.summary.totalOpen.total, 'bg-slate-50 border-slate-200 text-slate-900', 'pending')}
              {renderMetricCard('Cleared Total', metrics.summary.clearedTotal.count, metrics.summary.clearedTotal.total, 'bg-teal-50 border-teal-200 text-teal-900', 'cleared')}
              {renderMetricCard('Received All', metrics.summary.receivedTotal.count, metrics.summary.receivedTotal.total, 'bg-green-50 border-green-200 text-green-900', 'received')}
              {renderMetricCard('Issued All', metrics.summary.issuedTotal.count, metrics.summary.issuedTotal.total, 'bg-blue-50 border-blue-200 text-blue-900', 'issued')}
              {renderMetricCard('Bounced Total', metrics.summary.bouncedTotal.count, metrics.summary.bouncedTotal.total, 'bg-red-50 border-red-200 text-red-900', 'bounced')}
              {renderMetricCard('Archived', metrics.summary.archivedCount, 0, 'bg-slate-100 border-slate-300 text-slate-700', 'archived')}
            </div>
          </div>
        </div>
      )}

      {/* REGISTER TAB */}
      {subTab === 'register' && (
        <div className="space-y-3">
          {/* Scope Pills & Search */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All Active'],
                  ['in_hand', 'In Hand'],
                  ['with_parties', 'With Parties'],
                  ['pending', 'Pending'],
                  ['expiring_soon', 'Expiring Soon'],
                  ['expired', 'Expired'],
                  ['archived', `Archived (${archivedCheques.length})`],
                ] as Array<[ChequeQuickScope, string]>
              ).map(([sc, lbl]) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => {
                    setFilter((f) => ({ ...f, scope: sc }));
                    setSelectedIds([]);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors ${
                    filter.scope === sc
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="relative lg:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={filter.search}
                  onChange={(e) => setFilter((f) => ({ ...f, search: e.target.value }))}
                  placeholder="Search cheque #, party, bank, owner, ref..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <select
                value={filter.type}
                onChange={(e) => setFilter((f) => ({ ...f, type: e.target.value as any }))}
                className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="all">All Types</option>
                <option value="received">Received</option>
                <option value="issued">Issued</option>
              </select>
              <select
                value={filter.status}
                onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as any }))}
                className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="all">All Statuses</option>
                {Object.entries(CHEQUE_STATUS_META).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                value={filter.bank}
                onChange={(e) => setFilter((f) => ({ ...f, bank: e.target.value }))}
                className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="">All Banks</option>
                {uniqueBanks.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <select
                value={filter.sortBy}
                onChange={(e) => setFilter((f) => ({ ...f, sortBy: e.target.value as any }))}
                className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="due_asc">Due Date (Soonest)</option>
                <option value="due_desc">Due Date (Latest)</option>
                <option value="amount_desc">Amount (High → Low)</option>
                <option value="amount_asc">Amount (Low → High)</option>
                <option value="issue_desc">Cheque Date (Newest)</option>
                <option value="party_asc">Party (A → Z)</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="text"
                value={filter.party}
                onChange={(e) => setFilter((f) => ({ ...f, party: e.target.value }))}
                placeholder="Filter by party / owner"
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs w-44"
              />
              <span className="text-slate-500">From:</span>
              <input
                type="date"
                value={filter.dateFrom}
                onChange={(e) => setFilter((f) => ({ ...f, dateFrom: e.target.value }))}
                className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
              />
              <span className="text-slate-500">To:</span>
              <input
                type="date"
                value={filter.dateTo}
                onChange={(e) => setFilter((f) => ({ ...f, dateTo: e.target.value }))}
                className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
              />
              <button
                type="button"
                onClick={() => setFilter(DEFAULT_FILTER)}
                className="text-xs font-semibold text-blue-700 hover:underline ml-auto"
              >
                Reset filters
              </button>
            </div>
          </div>

          {/* Bulk Actions Bar */}
          {selectedIds.length > 0 && (
            <div className="bg-slate-900 text-white rounded-xl px-4 py-3 flex flex-wrap items-center gap-2 shadow-lg">
              <span className="text-xs font-bold mr-2">
                {selectedIds.length} selected ({formatMoney(selectedCheques.reduce((s, c) => s + Number(c.amount || 0), 0), currencySymbol)})
              </span>
              <select
                value={bulkBankId}
                onChange={(e) => setBulkBankId(e.target.value)}
                className="px-2 py-1 rounded text-xs bg-slate-800 border border-slate-600 text-white"
              >
                <option value="">Default Bank</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} (...{String(b.accountNumber || '').slice(-4)})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleBulkPrintDepositSlip}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" /> Deposit Slip
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => handleBulkActionStatus('deposited')}
                className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-bold disabled:opacity-50"
              >
                Mark Deposited
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => handleBulkActionStatus('on_hold')}
                className="px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-xs font-bold disabled:opacity-50"
              >
                On Hold
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleBulkClearClick}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold disabled:opacity-50"
              >
                Mark Cleared
              </button>
              <button
                type="button"
                onClick={() => downloadChequeExcelExport(selectedCheques)}
                className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-bold"
              >
                Export Excel
              </button>
              <button
                type="button"
                onClick={handleBulkArchive}
                className="px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-semibold"
              >
                Archive
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="ml-auto text-xs text-slate-300 hover:text-white"
              >
                Clear
              </button>
            </div>
          )}

          {/* Register Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-3 py-3 w-8">
                      <button type="button" onClick={toggleSelectAllVisible} className="text-slate-600">
                        {filteredCheques.length > 0 && filteredCheques.every((c) => selectedIds.includes(c.id)) ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-left">Cheque #</th>
                    <th className="px-3 py-3 text-left">Party &amp; Ownership</th>
                    <th className="px-3 py-3 text-left">Bank / Branch</th>
                    <th className="px-3 py-3 text-left">Dates &amp; Expiry</th>
                    <th className="px-3 py-3 text-right">Amount</th>
                    <th className="px-3 py-3 text-left">Status</th>
                    <th className="px-3 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCheques.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                        No cheques match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredCheques.map((chq) => {
                      const meta = getChequeStatusMeta(chq.status);
                      const expiry = getChequeExpiryInfo(chq, settings);
                      const checked = selectedIds.includes(chq.id);
                      const canEndorse = isChequeAvailableForThirdPartyEndorsement(chq) && !chq.isArchived;
                      const withParty = isChequeWithParties(chq);
                      const inHand = isChequeInHand(chq);
                      const remCfg = getEffectiveReminderConfig(chq);
                      const attCount = Array.isArray(chq.attachments) ? chq.attachments.length : 0;

                      return (
                        <tr
                          key={chq.id}
                          className={`hover:bg-slate-50 transition-colors ${checked ? 'bg-blue-50/40' : ''}`}
                        >
                          <td className="px-3 py-3">
                            <button type="button" onClick={() => toggleSelect(chq.id)} className="text-slate-500">
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-blue-600" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              onClick={() => onOpenChequeDetail(chq)}
                              className="font-extrabold text-slate-900 hover:text-blue-700 hover:underline flex items-center gap-1"
                            >
                              #{chq.chequeNumber}
                              {attCount > 0 && (
                                <span title={`${attCount} attachment(s)`} className="text-slate-400">
                                  <Paperclip className="w-3 h-3" />
                                </span>
                              )}
                            </button>
                            <div className="flex items-center gap-1 mt-0.5">
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                  chq.type === 'received'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-sky-50 text-sky-700'
                                }`}
                              >
                                {chq.type === 'received' ? 'RCV' : 'ISS'}
                              </span>
                              {inHand && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">
                                  In Hand
                                </span>
                              )}
                              {withParty && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700">
                                  With Party
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-bold text-slate-800">{chq.partyName}</div>
                            {chq.isOwnCheque === false && (
                              <div className="text-[10px] text-amber-700 font-medium">
                                3rd-Party: {chq.originalOwnerName || 'Other'}
                              </div>
                            )}
                            {chq.endorsedToSupplierName && (
                              <div className="text-[10px] text-purple-700 font-semibold">
                                → {chq.endorsedToSupplierName}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-medium text-slate-800">{chq.bankName || '-'}</div>
                            {chq.branchName && (
                              <div className="text-[10px] text-slate-500">{chq.branchName}</div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="text-slate-800">
                              <span className="font-semibold">Due:</span> {chq.dueDate || '-'}
                            </div>
                            <div className="text-[10px] text-slate-500">Cheque: {chq.issueDate || '-'}</div>
                            {expiry.state === 'expired' && (
                              <span className="text-[10px] font-bold text-red-600">Expired</span>
                            )}
                            {expiry.state === 'expiring_soon' && (
                              <span className="text-[10px] font-bold text-orange-600">
                                Exp. in {expiry.daysUntilExpiry}d
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-extrabold text-slate-900 whitespace-nowrap">
                            {formatMoney(chq.amount, currencySymbol)}
                          </td>
                          <td className="px-3 py-3">
                            <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${meta.badgeClass}`}>
                              {meta.shortLabel}
                            </span>
                            {remCfg?.enabled && !remCfg.completedAt && (
                              <div className="text-[10px] text-amber-700 flex items-center gap-0.5 mt-0.5">
                                <BellRing className="w-3 h-3" /> Alarm
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => onOpenChequeDetail(chq)}
                                title="View Details / Attachments / Print"
                                className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {canEndorse && (
                                <button
                                  type="button"
                                  onClick={() => onOpenEndorse(chq)}
                                  title="Pass On / Endorse"
                                  className="p-1.5 rounded-lg hover:bg-purple-100 text-purple-700"
                                >
                                  <ArrowLeftRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {withParty && (
                                <button
                                  type="button"
                                  onClick={() => onReturnToHand(chq)}
                                  title="Return to Hand"
                                  className="p-1.5 rounded-lg hover:bg-amber-100 text-amber-700"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {meta.isOpen && !chq.isArchived && (
                                <button
                                  type="button"
                                  onClick={() => onStatusAction(chq, 'cleared')}
                                  title="Mark Cleared"
                                  className="p-1.5 rounded-lg hover:bg-emerald-100 text-emerald-700"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenReminder(chq)}
                                title="Alarm Reminder"
                                className="p-1.5 rounded-lg hover:bg-amber-100 text-amber-700"
                              >
                                <BellRing className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>Showing {filteredCheques.length} cheque(s)</span>
              <span className="font-bold text-slate-900">
                Total: {formatMoney(filteredCheques.reduce((s, c) => s + Number(c.amount || 0), 0), currencySymbol)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* REMINDERS TAB */}
      {subTab === 'reminders' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">Validity Expiry Auto-Reminder Rules</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cheque Validity (days)</label>
                <input
                  type="number"
                  min={15}
                  max={730}
                  value={settings.validityDays}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, validityDays: Math.max(15, Number(e.target.value) || 180) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Expiry Warning Window (days)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={settings.expiryWarningDays}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, expiryWarningDays: Math.max(1, Number(e.target.value) || 15) })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoExpiryReminders}
                    onChange={(e) => onUpdateSettings({ ...settings, autoExpiryReminders: e.target.checked })}
                    className="rounded border-slate-300"
                  />
                  Auto-schedule daily expiry reminders
                </label>
              </div>
            </div>
          </div>

          {(
            [
              ['Due Now — Active Alarms', reminderLists.due, 'border-amber-300 bg-amber-50/40'],
              ['Missed Reminders (24h+ Overdue)', reminderLists.missed, 'border-red-300 bg-red-50/40'],
              ['Snoozed', reminderLists.snoozed, 'border-blue-200 bg-blue-50/30'],
              ['Upcoming Scheduled', reminderLists.scheduled, 'border-slate-200 bg-white'],
            ] as Array<[string, ChequeRecord[], string]>
          ).map(([title, list, cardCls]) => (
            <div key={title} className={`rounded-2xl border p-4 space-y-2.5 ${cardCls}`}>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                {title} ({list.length})
              </h4>
              {list.length === 0 ? (
                <p className="text-xs text-slate-400 italic">None right now.</p>
              ) : (
                <div className="space-y-2">
                  {list.map((c) => {
                    const cfg = getEffectiveReminderConfig(c);
                    return (
                      <div
                        key={c.id}
                        className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onOpenChequeDetail(c)}
                            className="font-bold text-slate-900 hover:text-blue-700 hover:underline"
                          >
                            #{c.chequeNumber} — {c.partyName}
                          </button>
                          <div className="text-slate-500">
                            {formatMoney(c.amount, currencySymbol)} • Due {c.dueDate}
                            {cfg?.repeatMode && cfg.repeatMode !== 'none' ? ` • Repeats ${cfg.repeatMode}` : ''}
                            {cfg?.snoozedUntil ? ` • Snoozed until ${new Date(cfg.snoozedUntil).toLocaleString()}` : ''}
                          </div>
                          {cfg?.notes && <div className="text-[11px] text-slate-600 italic">{cfg.notes}</div>}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onQuickSnoozeReminder(c)}
                            className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold border border-blue-200"
                          >
                            Snooze 1h
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickDoneReminder(c)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                          >
                            Done
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenReminder(c)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold"
                          >
                            Manage
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* PARTIES DIRECTORY TAB */}
      {subTab === 'parties' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Saved Parties Directory</h3>
              <p className="text-xs text-slate-500">
                Customers &amp; suppliers with saved phones and default banks for quick form autocomplete
              </p>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={partySearch}
                onChange={(e) => setPartySearch(e.target.value)}
                placeholder="Search party, phone, bank..."
                className="pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs w-64"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2.5 text-left">Party Name</th>
                  <th className="px-3 py-2.5 text-left">Role</th>
                  <th className="px-3 py-2.5 text-left">Phone</th>
                  <th className="px-3 py-2.5 text-left">Default Bank (Autocomplete)</th>
                  <th className="px-3 py-2.5 text-right">Open Cheques</th>
                  <th className="px-3 py-2.5 text-right">Bounced</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {partyDirectory.map((p) => (
                  <tr key={p.key} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-bold text-slate-900">{p.name}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          p.role === 'Customer'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {p.role}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{p.phone}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <input
                          type="text"
                          value={settings.defaultBanksByPartyKey[normalizePartyKey(p.name)] ?? p.defaultBank}
                          onChange={(e) => {
                            const norm = normalizePartyKey(p.name);
                            onUpdateSettings({
                              ...settings,
                              defaultBanksByPartyKey: {
                                ...settings.defaultBanksByPartyKey,
                                [norm]: e.target.value,
                              },
                            });
                          }}
                          placeholder="Set default bank..."
                          className="px-2 py-1 rounded border border-slate-200 text-xs w-44 focus:border-slate-500"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold">
                      {p.openCount} ({formatMoney(p.openTotal, currencySymbol)})
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {p.bounced > 0 ? (
                        <span className="font-bold text-red-600">{p.bounced}</span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REPORTS TAB (12 Non-Accounting Reports) */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Non-Accounting Cheque Reports (12)</h3>
                <p className="text-xs text-slate-500">View, print/PDF, or export Excel spreadsheets</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    printHtmlInHiddenIframe(buildChequeReportHtml(reportResult, businessName, currencySymbol))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
                <button
                  type="button"
                  onClick={() => downloadChequeReportExcel(reportResult)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {CHEQUE_REPORT_TYPES.map((rt) => (
                <button
                  key={rt.id}
                  type="button"
                  onClick={() => setReportType(rt.id)}
                  className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                    reportType === rt.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="font-bold">{rt.label}</div>
                  <div className={`text-[10px] truncate ${reportType === rt.id ? 'text-slate-300' : 'text-slate-500'}`}>
                    {rt.description}
                  </div>
                </button>
              ))}
            </div>

            {reportType === 'date_range' && (
              <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
                <span className="font-bold text-slate-700">From:</span>
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300"
                />
                <span className="font-bold text-slate-700">To:</span>
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300"
                />
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-extrabold text-slate-900">{reportResult.title}</span>
              <span className="font-bold text-slate-700">
                {reportResult.summary.totalCount} cheque(s) • {formatMoney(reportResult.summary.totalAmount, currencySymbol)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-600 border-b border-slate-200">
                  <tr>
                    {reportResult.columns.map((c) => (
                      <th key={c} className="px-3 py-2.5 text-left">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reportResult.rows.length === 0 ? (
                    <tr>
                      <td colSpan={reportResult.columns.length} className="px-4 py-8 text-center text-slate-400">
                        No records match this report.
                      </td>
                    </tr>
                  ) : (
                    reportResult.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 text-slate-800 whitespace-nowrap">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SAFETY & BACKUPS TAB */}
      {subTab === 'safety' && (
        <div className="space-y-4">
          {safetyMessage && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-800 font-semibold flex items-center justify-between">
              <span>{safetyMessage}</span>
              <button type="button" onClick={() => setSafetyMessage(null)} className="text-emerald-700 hover:underline">
                Close
              </button>
            </div>
          )}

          {pendingRestoreList && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 space-y-2 text-xs">
              <div className="font-bold text-amber-900">
                Confirm Restore: {pendingRestoreList.label}
              </div>
              <p className="text-amber-800">
                A pre-restore safety backup will be created automatically before restoring non-financial metadata and missing cheques.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    createChequeBackupSnapshot(cheques, 'pre_restore', settings.backupRetentionDays);
                    onRestoreBackup(pendingRestoreList.cheques);
                    onRefreshBackups();
                    setSafetyMessage(`Restored ${pendingRestoreList.cheques.length} cheques (pre-restore backup saved).`);
                    setPendingRestoreList(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold"
                >
                  Confirm Restore
                </button>
                <button
                  type="button"
                  onClick={() => setPendingRestoreList(null)}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-900 font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <DatabaseBackup className="w-4 h-4 text-blue-600" /> Backup &amp; Retention Settings
                </h3>
                <p className="text-xs text-slate-500">
                  Automatic daily backups and manual JSON snapshots with configurable retention
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCreateManualBackup}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" /> Backup Now
                </button>
                <button
                  type="button"
                  onClick={() => backupFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                >
                  <Upload className="w-3.5 h-3.5" /> Restore JSON
                </button>
                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleBackupUpload}
                  className="hidden"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Retention Window (days)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={settings.backupRetentionDays}
                  onChange={(e) => {
                    const days = Math.max(1, Number(e.target.value) || 30);
                    onUpdateSettings({ ...settings, backupRetentionDays: days });
                    pruneChequeBackups(backups, days);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoDailyBackup}
                    onChange={(e) => onUpdateSettings({ ...settings, autoDailyBackup: e.target.checked })}
                    className="rounded border-slate-300"
                  />
                  Enable automatic daily backups
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-700">Saved Snapshots ({backups.length})</h4>
              {backups.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No backups saved yet. Click "Backup Now" to create one.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {backups.map((snap) => (
                    <div
                      key={snap.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">
                          {new Date(snap.createdAt).toLocaleString()}
                        </span>
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold uppercase">
                          {snap.source.replace('_', ' ')}
                        </span>
                        <div className="text-slate-500">
                          {snap.chequeCount} cheque(s) • {snap.archivedCount} archived
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => downloadChequeBackupJson(snap)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold"
                        >
                          <Download className="w-3 h-3" /> JSON
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingRestoreList({
                              label: `Snapshot ${new Date(snap.createdAt).toLocaleString()} (${snap.chequeCount} cheques)`,
                              cheques: snap.cheques,
                            })
                          }
                          className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-bold"
                        >
                          Restore
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Archive className="w-4 h-4 text-slate-600" /> Archive Safety ({archivedCheques.length})
            </h3>
            <p className="text-xs text-slate-500">
              Archive cheques safely before permanently deleting them so audit history remains intact.
            </p>
            {archivedCheques.length === 0 ? (
              <p className="text-xs text-slate-400 italic">Archive is empty.</p>
            ) : (
              <div className="space-y-2">
                {archivedCheques.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">#{c.chequeNumber} — {c.partyName}</span>
                      <div className="text-slate-500">
                        {formatMoney(c.amount, currencySymbol)} • Archived {c.archivedAt ? new Date(c.archivedAt).toLocaleDateString() : '-'}
                        {c.archivedBy ? ` by ${c.archivedBy}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onArchiveToggle(c, false)}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRequest(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-semibold"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
