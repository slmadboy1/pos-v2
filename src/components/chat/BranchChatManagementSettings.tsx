import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { BranchChatSettings, BranchChatInquiry, BranchChatMessage } from '../../types';
import {
  MessageSquare,
  Clock,
  Settings,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Download,
  Plus,
  Edit2,
  Eye,
  Building2,
  Phone,
  Search,
  CheckCheck,
  Volume2,
  Bell,
  Sparkles,
  X,
  FileSpreadsheet,
} from 'lucide-react';
import { sanitizeCsvField } from '../../utils/securityUtils';
import { safeImageSrc } from '../../utils/imageUtils';

export const BranchChatManagementSettings: React.FC = () => {
  const {
    branchChats,
    branchChatSettings,
    updateBranchChatSettings,
    purgeExpiredBranchChats,
    clearAllBranchChats,
    deleteBranchChat,
    resolveBranchChat,
    sendCashierChatMessage,
    locations,
    storeSettings,
    currentUser,
    currentShift,
  } = useApp();

  // Settings local state
  const [localSettings, setLocalSettings] = useState<BranchChatSettings>(() => ({
    ...branchChatSettings,
    autoDeleteUnrepliedHours: branchChatSettings?.autoDeleteUnrepliedHours ?? 24,
    quickReplies: branchChatSettings?.quickReplies || [
      'Yes, this fabric is currently in stock at our counter!',
      'We can set aside this roll for you until 6 PM today.',
      'Currently low on stock at this branch, but we can transfer from another branch within 24h.',
      'Please visit our counter for a physical feel and free cutting swatch.',
      'How many meters would you like us to inspect and cut for you?',
    ],
  }));

  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [purgeFeedback, setPurgeFeedback] = useState<string | null>(null);
  const [newQuickReply, setNewQuickReply] = useState('');

  // Management table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'replied' | 'resolved'>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [activeTranscriptChatId, setActiveTranscriptChatId] = useState<string | null>(null);
  const [replyInput, setReplyInput] = useState('');
  const [chatToDelete, setChatToDelete] = useState<BranchChatInquiry | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [isDeletingChat, setIsDeletingChat] = useState(false);
  const [isClearingAllChats, setIsClearingAllChats] = useState(false);
  const [chatActionError, setChatActionError] = useState<string | null>(null);

  const activeTranscriptChat = useMemo(() => {
    return branchChats.find((c) => c.id === activeTranscriptChatId) || null;
  }, [branchChats, activeTranscriptChatId]);

  const autoDeleteHours = localSettings.autoDeleteUnrepliedHours ?? 24;

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updateBranchChatSettings(localSettings);
    setSaveSuccessMsg('Website-to-Cashier Chat settings and 24-hour auto-delete SLA updated successfully!');
    setTimeout(() => setSaveSuccessMsg(null), 3500);
  };

  const handleManualPurge = () => {
    const res = purgeExpiredBranchChats();
    setPurgeFeedback(
      res.purgedCount > 0
        ? `Cleaned up ${res.purgedCount} expired unreplied chat(s) exceeding ${autoDeleteHours}h SLA.`
        : `All website chats are within the ${autoDeleteHours}h SLA or have already been replied to.`
    );
    setTimeout(() => setPurgeFeedback(null), 4000);
  };

  const handleAddQuickReply = () => {
    const trimmed = newQuickReply.trim();
    if (!trimmed) return;
    if (localSettings.quickReplies.includes(trimmed)) return;
    const updated = [...localSettings.quickReplies, trimmed];
    setLocalSettings((prev) => ({ ...prev, quickReplies: updated }));
    setNewQuickReply('');
  };

  const handleRemoveQuickReply = (indexToRemove: number) => {
    const updated = localSettings.quickReplies.filter((_, idx) => idx !== indexToRemove);
    setLocalSettings((prev) => ({ ...prev, quickReplies: updated }));
  };

  // Filtered chats list
  const filteredChats = useMemo(() => {
    return branchChats.filter((chat) => {
      if (statusFilter === 'pending' && (chat.hasCashierReplied || chat.status === 'resolved')) {
        return false;
      }
      if (statusFilter === 'replied' && (!chat.hasCashierReplied || chat.status === 'resolved')) {
        return false;
      }
      if (statusFilter === 'resolved' && chat.status !== 'resolved') {
        return false;
      }
      if (locationFilter !== 'all' && chat.locationId !== locationFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = chat.customerName?.toLowerCase().includes(q);
        const matchesPhone = chat.customerPhone?.toLowerCase().includes(q);
        const matchesFabric = chat.fabricName?.toLowerCase().includes(q) || chat.fabricCode?.toLowerCase().includes(q);
        const matchesLocation = chat.locationName?.toLowerCase().includes(q);
        if (!matchesName && !matchesPhone && !matchesFabric && !matchesLocation) {
          return false;
        }
      }
      return true;
    });
  }, [branchChats, statusFilter, locationFilter, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const total = branchChats.length;
    const pending = branchChats.filter((c) => !c.hasCashierReplied && c.status !== 'resolved').length;
    const replied = branchChats.filter((c) => c.hasCashierReplied && c.status !== 'resolved').length;
    const resolved = branchChats.filter((c) => c.status === 'resolved').length;
    return { total, pending, replied, resolved };
  }, [branchChats]);

  // Export CSV
  const handleExportCSV = () => {
    if (branchChats.length === 0) return;
    const headers = ['ID', 'Customer Name', 'Phone', 'Location', 'Counter', 'Fabric', 'Status', 'Has Replied', 'Created At', 'Expires At', 'Messages Count'];
    const rows = branchChats.map((c) => [
      sanitizeCsvField(c.id),
      sanitizeCsvField(c.customerName),
      sanitizeCsvField(c.customerPhone || ''),
      sanitizeCsvField(c.locationName),
      sanitizeCsvField(c.counterName || ''),
      sanitizeCsvField(c.fabricName || 'General Inquiry'),
      sanitizeCsvField(c.status),
      sanitizeCsvField(c.hasCashierReplied ? 'Yes' : 'No'),
      sanitizeCsvField(c.createdAt),
      sanitizeCsvField(c.expiresAt || ''),
      sanitizeCsvField(c.messages.length),
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `website_branch_chats_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const getRemainingTime = (chat: BranchChatInquiry) => {
    if (chat.hasCashierReplied) return 'Cashier Replied (Protected)';
    if (chat.status === 'resolved') return 'Resolved';

    const expiresMs = chat.expiresAt ? new Date(chat.expiresAt).getTime() : NaN;
    if (isNaN(expiresMs)) return 'Pending Reply';
    const diffMs = expiresMs - Date.now();
    if (diffMs <= 0) return 'Expired (Pending Purge)';

    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m left`;
  };

  const handleSendTranscriptReply = () => {
    if (!replyInput.trim() || !activeTranscriptChat) return;
    sendCashierChatMessage(activeTranscriptChat.id, replyInput.trim());
    setReplyInput('');
  };

  return (
    <div className="space-y-6">
      {/* HEADER SECTION */}
      <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-700">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900 tracking-tight">
                Website-to-Branch-Cashier Temporary Chat
              </h2>
              <p className="text-xs text-slate-500">
                Configure auto-deletion rules, POS cashier notifications, canned replies, and audit live visitor inquiries.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {branchChats.length > 0 && (
            <button
              type="button"
              onClick={() => setShowClearAllConfirm(true)}
              className="px-3 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Permanently delete all chats across cloud and devices"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
              <span>Clear All Inquiries</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleManualPurge}
            className="px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="Scan and delete all unreplied chats older than threshold"
          >
            <Clock className="w-3.5 h-3.5 text-amber-700" />
            <span>Run {autoDeleteHours}h Expiry Purge Now</span>
          </button>

          <button
            type="button"
            onClick={handleExportCSV}
            disabled={branchChats.length === 0}
            className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* FEEDBACK BANNERS */}
      {saveSuccessMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{saveSuccessMsg}</span>
        </div>
      )}

      {purgeFeedback && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <Clock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{purgeFeedback}</span>
        </div>
      )}

      {/* KPI STATS CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
            Total Inquiries
          </span>
          <div className="text-2xl font-black text-slate-900">{stats.total}</div>
          <span className="text-[10px] text-slate-500">All customer sessions</span>
        </div>

        <div className="bg-amber-50/70 rounded-xl p-4 border border-amber-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 block mb-1 flex items-center gap-1">
            <span>Pending Cashier</span>
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
          </span>
          <div className="text-2xl font-black text-amber-900">{stats.pending}</div>
          <span className="text-[10px] text-amber-700 font-semibold">
            Auto-deletes in {autoDeleteHours}h if unreplied
          </span>
        </div>

        <div className="bg-indigo-50/70 rounded-xl p-4 border border-indigo-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 block mb-1">
            Replied / In Discussion
          </span>
          <div className="text-2xl font-black text-indigo-900">{stats.replied}</div>
          <span className="text-[10px] text-indigo-700">Protected from 24h purge</span>
        </div>

        <div className="bg-emerald-50/70 rounded-xl p-4 border border-emerald-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block mb-1">
            Resolved Chats
          </span>
          <div className="text-2xl font-black text-emerald-900">{stats.resolved}</div>
          <span className="text-[10px] text-emerald-700">Customer assisted</span>
        </div>
      </div>

      {/* CONFIGURATION & SETTINGS FORM */}
      <form onSubmit={handleSaveSettings} className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="bg-slate-50 px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-indigo-600" />
            <span className="font-extrabold text-sm text-slate-900">
              Chat Engine & Auto-Delete Settings
            </span>
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
          >
            Save Settings
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs">
          {/* Main feature toggle & Auto-delete TTL slider */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Enable feature toggle */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-900 block text-xs">
                    Enable Website-to-Cashier Chat Widget
                  </span>
                  <p className="text-[11px] text-slate-500">
                    Display floating chat trigger on online store for visitors to message showroom cashiers.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={localSettings.enabled}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({ ...prev, enabled: e.target.checked }))
                    }
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              {/* POS notification toggles */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <label className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={localSettings.notifyCashierOnPos}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({ ...prev, notifyCashierOnPos: e.target.checked }))
                    }
                    className="rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Show Live Unread Badge & Alerts on Cashier POS Terminal</span>
                </label>

                <label className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={localSettings.playSoundAlert}
                    onChange={(e) =>
                      setLocalSettings((prev) => ({ ...prev, playSoundAlert: e.target.checked }))
                    }
                    className="rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Play Subtle Audio Chime Alert when Customer Sends Message</span>
                </label>
              </div>
            </div>

            {/* 24-Hour Auto-Delete SLA setting */}
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-black text-amber-950 block text-xs flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-600" />
                    <span>Auto-Delete Unreplied Inquiries Threshold</span>
                  </span>
                  <p className="text-[11px] text-amber-800">
                    If branch cashier does not reply within this duration, the chat is automatically wiped clean.
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-xl font-black font-mono text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-lg">
                    {localSettings.autoDeleteUnrepliedHours} Hours
                  </span>
                </div>
              </div>

              <div className="pt-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>1 Hour (Strict)</span>
                  <span className="font-bold text-amber-900">24 Hours (Standard Default)</span>
                  <span>72 Hours (Relaxed)</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="72"
                  step="1"
                  value={localSettings.autoDeleteUnrepliedHours}
                  onChange={(e) =>
                    setLocalSettings((prev) => ({
                      ...prev,
                      autoDeleteUnrepliedHours: parseInt(e.target.value, 10) || 24,
                    }))
                  }
                  className="w-full accent-amber-600 cursor-pointer"
                />
                <div className="flex gap-1.5 pt-1">
                  {[6, 12, 24, 48].map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() =>
                        setLocalSettings((prev) => ({ ...prev, autoDeleteUnrepliedHours: h }))
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                        localSettings.autoDeleteUnrepliedHours === h
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      {h}h SLA
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Welcome greeting */}
          <div>
            <label className="font-bold text-slate-800 block text-xs mb-1">
              Storefront Cashier Welcome Greeting
            </label>
            <input
              type="text"
              value={localSettings.welcomeMessage}
              onChange={(e) =>
                setLocalSettings((prev) => ({ ...prev, welcomeMessage: e.target.value }))
              }
              placeholder="e.g. Hello! Welcome to our showroom. Ask our branch cashier about stock availability, roll cuts, or in-store pickup."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-indigo-600 bg-slate-50 focus:bg-white"
            />
          </div>

          {/* Canned Quick Replies Manager */}
          <div className="space-y-2">
            <label className="font-bold text-slate-800 block text-xs">
              Cashier Canned Quick Replies (1-Click Responses)
            </label>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newQuickReply}
                onChange={(e) => setNewQuickReply(e.target.value)}
                placeholder="Add new quick reply (e.g. 'Fabric is ready for pickup at Counter 1')..."
                className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-indigo-600"
              />
              <button
                type="button"
                onClick={handleAddQuickReply}
                disabled={!newQuickReply.trim()}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold text-xs transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Reply</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {localSettings.quickReplies.map((reply, idx) => (
                <div
                  key={idx}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-xs flex items-center gap-2 font-medium"
                >
                  <span>{reply}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveQuickReply(idx)}
                    className="text-slate-400 hover:text-rose-600"
                    title="Remove canned reply"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </form>

      {/* ALL INQUIRIES AUDIT & MANAGEMENT TABLE */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Table header & filters */}
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-extrabold text-sm text-slate-900">
              Live Inquiries Audit & Chat Sessions ({filteredChats.length})
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap text-xs">
            {/* Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search inquiries..."
                className="pl-8 pr-3 py-1 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>

            {/* Branch filter */}
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              <option value="all">All Branches</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>

            {/* Status filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending Cashier</option>
              <option value="replied">Replied</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4">Branch & Counter</th>
                <th className="py-2.5 px-4">Inquiry Subject / Fabric</th>
                <th className="py-2.5 px-4">Status & 24h SLA</th>
                <th className="py-2.5 px-4">Last Activity</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredChats.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No website chat sessions found matching current filter.
                  </td>
                </tr>
              )}

              {filteredChats.map((chat) => {
                const isPending = !chat.hasCashierReplied && chat.status !== 'resolved';
                const remaining = getRemainingTime(chat);

                return (
                  <tr key={chat.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{chat.customerName}</div>
                      {chat.customerPhone && (
                        <div className="text-[11px] font-mono text-slate-500">
                          {chat.customerPhone}
                        </div>
                      )}
                      <div className="text-[9px] font-mono text-slate-400">#{chat.id.slice(-6)}</div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800">{chat.locationName}</div>
                      <div className="text-[11px] text-slate-500">
                        {chat.counterName || 'Counter 1'}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      {chat.fabricName ? (
                        <div className="flex items-center gap-2 max-w-[200px]">
                          {safeImageSrc(chat.fabricImageUrl) && (
                            <img
                              src={safeImageSrc(chat.fabricImageUrl)}
                              alt=""
                              className="w-7 h-7 rounded object-cover border border-slate-200 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 truncate block">
                              {chat.fabricName}
                            </span>
                            <span className="text-[10px] text-indigo-700 font-mono font-bold">
                              {chat.fabricCode}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500 italic">General Showroom Inquiry</span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      {isPending ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-mono text-[10px] font-bold">
                          <Clock className="w-3 h-3 text-amber-600" />
                          <span>Expires in {remaining}</span>
                        </span>
                      ) : chat.status === 'resolved' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Resolved</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-indigo-700 font-bold text-[11px]">
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>Replied (Active)</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-slate-500 text-[11px]">
                      {new Date(chat.lastActivityAt || chat.createdAt).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>

                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveTranscriptChatId(chat.id)}
                          className="px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] transition-colors cursor-pointer"
                          title="View transcript & reply"
                        >
                          View Transcript
                        </button>

                        {chat.status !== 'resolved' && (
                          <button
                            type="button"
                            onClick={() => resolveBranchChat(chat.id)}
                            className="p-1 rounded text-emerald-600 hover:bg-emerald-50"
                            title="Mark as resolved"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setChatToDelete(chat)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete inquiry"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* TRANSCRIPT MODAL */}
      {activeTranscriptChat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-sm">
                    Inquiry Transcript: {activeTranscriptChat.customerName}
                  </h3>
                  <span className="text-xs text-indigo-300 font-mono">
                    #{activeTranscriptChat.id.slice(-6)}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Target: {activeTranscriptChat.locationName} • {activeTranscriptChat.counterName || 'Counter 1'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const toDel = activeTranscriptChat;
                    setActiveTranscriptChatId(null);
                    setChatToDelete(toDel);
                  }}
                  className="px-2.5 py-1 rounded bg-rose-600/30 hover:bg-rose-600 text-rose-200 hover:text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                  title="Delete this chat session"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
                <button
                  onClick={() => setActiveTranscriptChatId(null)}
                  className="p-1 rounded hover:bg-white/20 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Messages body */}
            <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50 text-xs">
              {activeTranscriptChat.messages.map((m: BranchChatMessage) => {
                const isCashier = m.senderType === 'cashier';
                const isSystem = m.senderType === 'system';

                if (isSystem) {
                  return (
                    <div key={m.id} className="text-center py-1">
                      <span className="inline-block px-3 py-1 rounded-full bg-slate-200 text-slate-700 text-[10px] font-medium">
                        ℹ️ {m.text}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isCashier ? 'items-end' : 'items-start'}`}
                  >
                    <div className="text-[10px] text-slate-400 mb-0.5">
                      {isCashier ? m.senderName : activeTranscriptChat.customerName} •{' '}
                      {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                    <div
                      className={`max-w-[80%] rounded-xl px-3 py-2 text-xs ${
                        isCashier
                          ? 'bg-indigo-600 text-white font-normal'
                          : 'bg-white border border-slate-200 text-slate-800 font-normal'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Reply bar */}
            <div className="p-3 bg-white border-t border-slate-200 flex items-center gap-2">
              <input
                type="text"
                value={replyInput}
                onChange={(e) => setReplyInput(e.target.value)}
                placeholder="Type response as cashier..."
                className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-indigo-600"
              />
              <button
                type="button"
                onClick={handleSendTranscriptReply}
                disabled={!replyInput.trim()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold text-xs rounded-lg transition-colors cursor-pointer"
              >
                Reply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IN-APP DELETE CHAT CONFIRMATION MODAL */}
      {chatToDelete && (
        <div className="fixed inset-0 z-60 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 shadow-2xl border border-slate-200 max-w-sm w-full text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Delete Chat Inquiry?</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Permanently delete website inquiry for <strong>{chatToDelete.customerName}</strong> (#{chatToDelete.id.slice(-6)}) and all messages.
              </p>
            </div>

            {chatActionError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 text-left flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{chatActionError}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                disabled={isDeletingChat}
                onClick={() => {
                  setChatActionError(null);
                  setChatToDelete(null);
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingChat}
                onClick={async () => {
                  setIsDeletingChat(true);
                  setChatActionError(null);
                  try {
                    await deleteBranchChat(chatToDelete.id);
                    if (activeTranscriptChatId === chatToDelete.id) {
                      setActiveTranscriptChatId(null);
                    }
                    const deletedId = chatToDelete.id;
                    setChatToDelete(null);
                    setSaveSuccessMsg(`Deleted website chat inquiry #${deletedId.slice(-6)} successfully!`);
                    setTimeout(() => setSaveSuccessMsg(null), 3500);
                  } catch (err: any) {
                    const msg = err?.message || 'Failed to delete chat inquiry. Cloud Firestore connection timeout.';
                    setChatActionError(msg);
                  } finally {
                    setIsDeletingChat(false);
                  }
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isDeletingChat && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isDeletingChat ? 'Deleting...' : 'Delete Chat'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLEAR ALL CHATS CONFIRMATION MODAL */}
      {showClearAllConfirm && (
        <div className="fixed inset-0 z-60 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 shadow-2xl border border-slate-200 max-w-sm w-full text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Wipe All Website Inquiries?</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Permanently delete all {branchChats.length} website inquiry conversations across all branches and cloud Firestore.
              </p>
            </div>

            {chatActionError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 text-left flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{chatActionError}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                disabled={isClearingAllChats}
                onClick={() => {
                  setChatActionError(null);
                  setShowClearAllConfirm(false);
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearingAllChats}
                onClick={async () => {
                  setIsClearingAllChats(true);
                  setChatActionError(null);
                  try {
                    await clearAllBranchChats();
                    setActiveTranscriptChatId(null);
                    setShowClearAllConfirm(false);
                    setSaveSuccessMsg('All website chat inquiries have been permanently wiped across all devices and cloud database.');
                    setTimeout(() => setSaveSuccessMsg(null), 3500);
                  } catch (err: any) {
                    const msg = err?.message || 'Failed to clear chat inquiries. Cloud Firestore connection timeout.';
                    setChatActionError(msg);
                  } finally {
                    setIsClearingAllChats(false);
                  }
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isClearingAllChats && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isClearingAllChats ? 'Wiping...' : 'Wipe All Chats'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
