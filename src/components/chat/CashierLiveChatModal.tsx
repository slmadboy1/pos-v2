import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { BranchChatInquiry, BranchChatMessage, FabricItem } from '../../types';
import { safeImageSrc } from '../../utils/imageUtils';
import {
  MessageSquare,
  X,
  Send,
  Building2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Phone,
  User,
  Trash2,
  CheckCheck,
  ShoppingBag,
  ExternalLink,
  Search,
  Filter,
  RefreshCw,
  Sparkles,
  ShieldAlert,
  ArrowRight,
  ArrowLeft,
  Flame,
} from 'lucide-react';

interface CashierLiveChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddFabricToCart?: (fabric: FabricItem) => void;
}

export const CashierLiveChatModal: React.FC<CashierLiveChatModalProps> = ({
  isOpen,
  onClose,
  onAddFabricToCart,
}) => {
  const {
    branchChats,
    branchChatSettings,
    sendCashierChatMessage,
    markChatReadByCashier,
    resolveBranchChat,
    deleteBranchChat,
    deleteBranchChatMessage,
    purgeExpiredBranchChats,
    clearAllBranchChats,
    currentLocation,
    currentShift,
    currentUser,
    fabrics,
    storeSettings,
  } = useApp();

  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'replied' | 'resolved'>('all');
  const [filterLocationOnly, setFilterLocationOnly] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const [replyText, setReplyText] = useState('');
  const [purgeAlert, setPurgeAlert] = useState<string | null>(null);
  const [chatToDelete, setChatToDelete] = useState<BranchChatInquiry | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const autoDeleteHours = branchChatSettings?.autoDeleteUnrepliedHours ?? 24;

  // Filter inquiries
  const filteredChats = useMemo(() => {
    return branchChats.filter((chat) => {
      // Location filter: if enabled, only show current branch showroom
      if (filterLocationOnly && currentLocation && chat.locationId !== currentLocation.id) {
        return false;
      }

      // Status filter
      if (filterStatus === 'pending' && (chat.hasCashierReplied || chat.status === 'resolved')) {
        return false;
      }
      if (filterStatus === 'replied' && (!chat.hasCashierReplied || chat.status === 'resolved')) {
        return false;
      }
      if (filterStatus === 'resolved' && chat.status !== 'resolved') {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = chat.customerName?.toLowerCase().includes(q);
        const matchesPhone = chat.customerPhone?.toLowerCase().includes(q);
        const matchesFabric = chat.fabricName?.toLowerCase().includes(q) || chat.fabricCode?.toLowerCase().includes(q);
        const matchesMsg = chat.messages.some((m) => m.text.toLowerCase().includes(q));
        if (!matchesName && !matchesPhone && !matchesFabric && !matchesMsg) {
          return false;
        }
      }

      return true;
    });
  }, [branchChats, filterLocationOnly, currentLocation, filterStatus, searchQuery]);

  // Select first chat if none selected
  useEffect(() => {
    if (!selectedChatId && filteredChats.length > 0) {
      setSelectedChatId(filteredChats[0].id);
    }
  }, [filteredChats, selectedChatId]);

  // When a chat is selected, mark it as read by cashier
  useEffect(() => {
    if (selectedChatId) {
      markChatReadByCashier(selectedChatId);
    }
  }, [selectedChatId]);

  // Selected chat object
  const activeChat = useMemo(() => {
    return branchChats.find((c) => c.id === selectedChatId);
  }, [branchChats, selectedChatId]);

  // Auto scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages?.length]);

  if (!isOpen) return null;

  // Calculate pending counts
  const totalPending = branchChats.filter((c) => !c.hasCashierReplied && c.status !== 'resolved').length;
  const currentBranchPending = branchChats.filter(
    (c) => c.locationId === currentLocation?.id && !c.hasCashierReplied && c.status !== 'resolved'
  ).length;

  // Formatter for countdown
  const getRemainingTimeStr = (chat: BranchChatInquiry) => {
    if (chat.hasCashierReplied) return 'Replied (Retained)';
    if (chat.status === 'resolved') return 'Resolved';

    const expiresMs = chat.expiresAt ? new Date(chat.expiresAt).getTime() : NaN;
    if (isNaN(expiresMs)) return 'Pending Reply';
    const diffMs = expiresMs - Date.now();
    if (diffMs <= 0) return 'Expired (Purging)';

    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m left`;
  };

  const handleSendReply = (customText?: string) => {
    const text = (customText || replyText).trim();
    if (!text || !activeChat) return;

    sendCashierChatMessage(activeChat.id, text);
    setReplyText('');
  };

  const handlePurgeNow = () => {
    const res = purgeExpiredBranchChats();
    setPurgeAlert(
      res.purgedCount > 0
        ? `Cleaned up ${res.purgedCount} expired unreplied chat(s) older than ${autoDeleteHours}h.`
        : `No unreplied chats exceeded the ${autoDeleteHours}h threshold.`
    );
    setTimeout(() => setPurgeAlert(null), 4000);
  };

  // Find linked fabric item for POS quick-add
  const matchedFabric = activeChat?.fabricId
    ? fabrics.find((f) => f.id === activeChat.fabricId)
    : activeChat?.fabricCode
    ? fabrics.find((f) => f.code === activeChat.fabricCode)
    : null;

  // Cashier quick reply suggestions
  const quickReplies = branchChatSettings?.quickReplies || [
    'Yes, this fabric is currently in stock at our counter!',
    'We can set aside this roll for you until 6 PM today.',
    'Currently low on stock at this branch, but we can transfer from another branch within 24h.',
    'Please visit our counter for a physical feel and free cutting swatch.',
    'How many meters would you like us to inspect and cut for you?',
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 md:p-6 bg-slate-950/70 backdrop-blur-xs font-sans">
      <div className="w-full h-full sm:h-[88vh] sm:max-h-[800px] sm:max-w-5xl bg-white rounded-none sm:rounded-2xl shadow-2xl border-0 sm:border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* TOP MODAL HEADER */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-4 sm:px-5 py-3 sm:py-3.5 flex items-center justify-between shrink-0 shadow-md">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-indigo-600/60 border border-indigo-400/40 flex items-center justify-center text-white shrink-0 shadow-inner">
              <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-200" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-black tracking-tight text-white truncate">
                  Website-to-Cashier Live Inquiries
                </h3>
                <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] sm:text-[10px] font-bold">
                  {currentLocation?.name || 'Main Branch'}
                </span>
                {currentShift && (
                  <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-500/30 text-[10px] font-semibold">
                    {currentShift.counterName || 'Counter 1'}
                  </span>
                )}
              </div>
              <p className="text-[10px] sm:text-xs text-indigo-200 truncate">
                Live customer questions from online store with automatic <strong>{autoDeleteHours}h non-reply deletion</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {branchChats.length > 0 && (
              <button
                type="button"
                onClick={() => setShowClearAllConfirm(true)}
                className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/30 text-[11px] sm:text-xs font-bold transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer"
                title="Permanently wipe all chats across cloud and devices"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-300" />
                <span className="hidden sm:inline">Clear All Inquiries</span>
                <span className="sm:hidden">Clear All</span>
              </button>
            )}

            <button
              onClick={handlePurgeNow}
              className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-[11px] sm:text-xs font-bold transition-colors flex items-center gap-1 sm:gap-1.5 border border-white/10 cursor-pointer"
              title="Run 24-hour auto-delete check and purge expired unreplied chats"
            >
              <RefreshCw className="w-3.5 h-3.5 text-indigo-300" />
              <span className="hidden sm:inline">Purge Expired ({autoDeleteHours}h)</span>
              <span className="sm:hidden">Purge</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/20 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PURGE ALERT BANNER */}
        {purgeAlert && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-bold text-amber-900 flex items-center justify-between animate-in fade-in">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <span>{purgeAlert}</span>
            </div>
            <button onClick={() => setPurgeAlert(null)} className="text-amber-700 hover:text-amber-900">
              ✕
            </button>
          </div>
        )}

        {/* MAIN BODY: RESPONSIVE 2-COLUMN / SINGLE-COLUMN MASTER-DETAIL */}
        <div className="flex-1 flex overflow-hidden">
          {/* LEFT COLUMN: INQUIRY LIST */}
          <div
            className={`${
              mobileView === 'chat' && activeChat ? 'hidden md:flex' : 'flex'
            } w-full md:w-80 lg:w-96 border-r border-slate-200 flex-col bg-slate-50/70 shrink-0`}
          >
            {/* SEARCH & FILTER CONTROLS */}
            <div className="p-3 border-b border-slate-200 bg-white space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search customer, phone, fabric..."
                  className="w-full pl-8 pr-3 py-1.5 text-base sm:text-xs border border-slate-300 rounded-lg focus:outline-indigo-600 bg-slate-50 focus:bg-white"
                />
              </div>

              {/* Status Tabs */}
              <div className="flex items-center gap-1 text-[11px] font-bold overflow-x-auto pb-0.5">
                <button
                  onClick={() => setFilterStatus('all')}
                  className={`px-2 py-1 rounded-md transition-colors shrink-0 ${
                    filterStatus === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  All ({branchChats.length})
                </button>
                <button
                  onClick={() => setFilterStatus('pending')}
                  className={`px-2 py-1 rounded-md transition-colors flex items-center gap-1 shrink-0 ${
                    filterStatus === 'pending'
                      ? 'bg-amber-600 text-white'
                      : 'text-amber-700 hover:bg-amber-50'
                  }`}
                >
                  <span>Pending</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-200 text-amber-900 text-[10px]">
                    {totalPending}
                  </span>
                </button>
                <button
                  onClick={() => setFilterStatus('replied')}
                  className={`px-2 py-1 rounded-md transition-colors shrink-0 ${
                    filterStatus === 'replied'
                      ? 'bg-indigo-600 text-white'
                      : 'text-indigo-700 hover:bg-indigo-50'
                  }`}
                >
                  Replied
                </button>
                <button
                  onClick={() => setFilterStatus('resolved')}
                  className={`px-2 py-1 rounded-md transition-colors shrink-0 ${
                    filterStatus === 'resolved'
                      ? 'bg-emerald-600 text-white'
                      : 'text-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  Resolved
                </button>
              </div>

              {/* Current Location Filter Toggle */}
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100">
                <label className="flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium select-none">
                  <input
                    type="checkbox"
                    checked={filterLocationOnly}
                    onChange={(e) => setFilterLocationOnly(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="truncate">This branch only ({currentLocation?.name})</span>
                </label>
                {currentBranchPending > 0 && (
                  <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded shrink-0">
                    {currentBranchPending} waiting
                  </span>
                )}
              </div>
            </div>

            {/* CHAT CARDS LIST */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
              {filteredChats.length === 0 && (
                <div className="p-8 text-center text-slate-400 space-y-2">
                  <MessageSquare className="w-8 h-8 mx-auto text-slate-300" />
                  <p className="text-xs font-semibold">No website inquiries matched filter</p>
                  <p className="text-[11px] text-slate-400">
                    New inquiries submitted by website shoppers will pop up here in real time.
                  </p>
                </div>
              )}

              {filteredChats.map((chat) => {
                const isSelected = chat.id === selectedChatId;
                const isPending = !chat.hasCashierReplied && chat.status !== 'resolved';
                const lastMsg = chat.messages[chat.messages.length - 1];
                const timeLeft = getRemainingTimeStr(chat);

                return (
                  <div
                    key={chat.id}
                    onClick={() => {
                      setSelectedChatId(chat.id);
                      setMobileView('chat');
                    }}
                    className={`p-3 transition-colors cursor-pointer text-xs relative ${
                      isSelected
                        ? 'bg-indigo-50/90 border-l-4 border-indigo-600'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1 mb-1">
                      <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                        <span>{chat.customerName}</span>
                        {chat.unreadByCashierCount > 0 && (
                          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {new Date(chat.lastActivityAt || chat.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {/* Product context badge */}
                    {chat.fabricName && (
                      <div className="flex items-center gap-1.5 mb-1.5 text-[11px] text-indigo-900 bg-indigo-100/60 rounded px-1.5 py-0.5 truncate">
                        {safeImageSrc(chat.fabricImageUrl) && (
                          <img
                            src={safeImageSrc(chat.fabricImageUrl)}
                            alt=""
                            className="w-4 h-4 rounded object-cover shrink-0"
                          />
                        )}
                        <span className="truncate font-semibold">{chat.fabricName}</span>
                      </div>
                    )}

                    {/* Last message snippet */}
                    <p className="text-slate-600 text-[11px] line-clamp-2 leading-relaxed mb-2">
                      {lastMsg ? lastMsg.text : 'New inquiry initiated'}
                    </p>

                    {/* Status & 24h Expiry Countdown Badge */}
                    <div className="flex items-center justify-between gap-1 text-[10px]">
                      <span className="text-slate-400 truncate max-w-[130px]">
                        📍 {chat.locationName}
                      </span>

                      {isPending ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
                          <Clock className="w-2.5 h-2.5 text-amber-600" />
                          <span>{timeLeft}</span>
                        </span>
                      ) : chat.status === 'resolved' ? (
                        <span className="inline-flex items-center gap-0.5 text-emerald-700 font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Resolved</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-indigo-700 font-semibold">
                          <CheckCheck className="w-3 h-3 text-indigo-500" />
                          <span>Replied</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT COLUMN: ACTIVE CHAT CONVERSATION */}
          {activeChat ? (
            <div
              className={`${
                mobileView === 'list' && activeChat ? 'hidden md:flex' : 'flex'
              } flex-1 flex-col bg-white overflow-hidden`}
            >
              {/* CHAT HEADER & CUSTOMER DETAILS */}
              <div className="p-3 sm:p-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0 flex items-center gap-2">
                  {/* Mobile Back to List Button */}
                  <button
                    type="button"
                    onClick={() => setMobileView('list')}
                    className="md:hidden p-1.5 -ml-1 text-slate-700 hover:text-slate-900 bg-slate-200/80 hover:bg-slate-300 rounded-lg flex items-center gap-1 text-xs font-bold shrink-0 cursor-pointer"
                    title="Back to inquiries list"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>List</span>
                  </button>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-xs sm:text-sm text-slate-900 truncate">
                        {activeChat.customerName}
                      </span>
                      {activeChat.customerPhone && (
                        <a
                          href={`tel:${activeChat.customerPhone}`}
                          className="inline-flex items-center gap-1 text-[11px] sm:text-xs text-indigo-600 hover:text-indigo-800 font-mono font-semibold"
                        >
                          <Phone className="w-3 h-3 text-indigo-500" />
                          <span>{activeChat.customerPhone}</span>
                        </a>
                      )}
                      <span className="text-[10px] text-slate-400 font-mono hidden sm:inline">
                        #{activeChat.id.slice(-6)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
                      <span>Target: <strong>{activeChat.locationName}</strong></span>
                      <span>•</span>
                      <span>Counter: <strong>{activeChat.counterName || 'Counter 1'}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {activeChat.status !== 'resolved' && (
                    <button
                      onClick={() => resolveBranchChat(activeChat.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                      title="Mark inquiry as resolved"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Mark Resolved</span>
                    </button>
                  )}

                  <button
                    onClick={() => setChatToDelete(activeChat)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    title="Delete Chat Session"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 24-HOUR TTL STATUS BANNER */}
              <div
                className={`px-4 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0 ${
                  !activeChat.hasCashierReplied
                    ? 'bg-amber-50/90 border-amber-200 text-amber-900'
                    : activeChat.status === 'resolved'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-indigo-50/80 border-indigo-100 text-indigo-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  {!activeChat.hasCashierReplied ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  ) : activeChat.status === 'resolved' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <CheckCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                  )}

                  <div>
                    {!activeChat.hasCashierReplied ? (
                      <span>
                        <strong>Pending Cashier Response:</strong> If not replied within{' '}
                        <span className="font-mono font-bold text-rose-700">
                          {getRemainingTimeStr(activeChat)}
                        </span>
                        , this session is automatically cleared. Replying stops auto-deletion!
                      </span>
                    ) : activeChat.status === 'resolved' ? (
                      <span>
                        <strong>Inquiry Resolved:</strong> Customer has been fully assisted.
                      </span>
                    ) : (
                      <span>
                        <strong>Active Discussion:</strong> Cashier has replied. 24h auto-deletion suspended.
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 font-mono shrink-0">
                  Created: {new Date(activeChat.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>

              {/* PRODUCT INQUIRY CARD & POS QUICK ADD */}
              {activeChat.fabricName && (
                <div className="p-3 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {safeImageSrc(activeChat.fabricImageUrl) && (
                      <img
                        src={safeImageSrc(activeChat.fabricImageUrl)}
                        alt=""
                        className="w-12 h-12 rounded-lg object-cover border border-slate-300 shrink-0 shadow-2xs"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {activeChat.fabricName}
                      </div>
                      <div className="text-[11px] text-slate-600 flex items-center gap-2">
                        <span className="font-mono font-bold text-indigo-700">
                          {activeChat.fabricCode}
                        </span>
                        <span>•</span>
                        <span className="font-bold text-emerald-700">
                          {storeSettings.currencySymbol}{activeChat.fabricPrice}/m
                        </span>
                        {matchedFabric && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-slate-200 text-slate-700">
                            Stock: {(matchedFabric.stockByLocation?.[currentLocation?.id || 'loc_main'] || 0).toFixed(1)}m
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {matchedFabric && onAddFabricToCart && (
                    <button
                      onClick={() => {
                        onAddFabricToCart(matchedFabric);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
                      title="Directly add this fabric to active POS sale receipt"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>Add to POS Bill</span>
                    </button>
                  )}
                </div>
              )}

              {/* MESSAGES STREAM */}
              <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-white text-xs">
                {activeChat.messages.map((msg: BranchChatMessage) => {
                  const isCashier = msg.senderType === 'cashier';
                  const isSystem = msg.senderType === 'system';

                  if (isSystem) {
                    return (
                      <div key={msg.id} className="text-center py-1">
                        <span className="inline-block px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium border border-slate-200">
                          ℹ️ {msg.text}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isCashier ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400 px-1 mb-0.5">
                        <span className="font-bold text-slate-700">
                          {isCashier ? msg.senderName : activeChat.customerName}
                        </span>
                        <span>•</span>
                        <span>
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div
                        className={`group/msg relative max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                          isCashier
                            ? 'bg-indigo-600 text-white rounded-br-xs font-normal'
                            : 'bg-slate-100 text-slate-900 border border-slate-200 rounded-bl-xs font-normal'
                        }`}
                      >
                        {msg.text}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteBranchChatMessage(activeChat.id, msg.id);
                          }}
                          className={`absolute -top-1.5 ${
                            isCashier ? '-left-2' : '-right-2'
                          } opacity-0 group-hover/msg:opacity-100 p-1 rounded-full bg-slate-900/80 hover:bg-rose-600 text-white transition-all shadow-xs cursor-pointer`}
                          title="Delete message"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* QUICK CANNED REPLIES TRAY */}
              <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 shrink-0">
                <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[11px]">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 shrink-0 mr-1">
                    Quick Replies:
                  </span>
                  {quickReplies.map((reply, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleSendReply(reply)}
                      className="px-2.5 py-1 rounded-full bg-white border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/70 text-slate-700 whitespace-nowrap transition-all shadow-2xs cursor-pointer font-medium"
                    >
                      {reply}
                    </button>
                  ))}
                </div>
              </div>

              {/* CASHIER MESSAGE INPUT */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendReply();
                }}
                className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
              >
                <div className="flex-1 relative">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply to ${activeChat.customerName} as ${currentShift?.operatorName || currentUser.name}...`}
                    className="w-full px-3.5 py-2.5 text-base sm:text-xs border border-slate-300 rounded-xl focus:outline-indigo-600 focus:border-indigo-600 bg-slate-50 focus:bg-white shadow-inner"
                  />
                  <div className="absolute right-2 top-2.5 text-[10px] text-slate-400 font-semibold pointer-events-none">
                    {currentShift?.counterName || 'Counter 1'}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!replyText.trim()}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs shadow-md transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Reply</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-slate-400 text-xs">
              Select an inquiry on the left to start responding
            </div>
          )}
        </div>
      </div>

      {/* IN-APP DELETE CHAT CONFIRMATION MODAL (Replaces window.confirm for iframe reliability) */}
      {chatToDelete && (
        <div className="fixed inset-0 z-60 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 shadow-2xl border border-slate-200 max-w-sm w-full text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Delete Website Chat Session?</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Permanently delete inquiry from <strong>{chatToDelete.customerName}</strong> (#{chatToDelete.id.slice(-6)}) and all message logs.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setChatToDelete(null)}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-300 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteBranchChat(chatToDelete.id);
                  if (selectedChatId === chatToDelete.id) {
                    setSelectedChatId(null);
                  }
                  setChatToDelete(null);
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer shadow-xs"
              >
                Delete Chat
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
              <h3 className="font-bold text-slate-900 text-sm">Clear All Website Inquiries?</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Permanently delete all {branchChats.length} website inquiry conversations across all branches, terminals, and cloud Firestore. This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowClearAllConfirm(false)}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-300 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clearAllBranchChats();
                  setSelectedChatId(null);
                  setShowClearAllConfirm(false);
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer shadow-xs"
              >
                Wipe All Chats
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
