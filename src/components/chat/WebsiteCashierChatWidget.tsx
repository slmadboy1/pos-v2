import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, BranchChatInquiry, BranchChatMessage } from '../../types';
import { safeImageSrc } from '../../utils/imageUtils';
import {
  MessageSquare,
  X,
  Send,
  Building2,
  Clock,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Phone,
  User,
  ShieldAlert,
  ChevronDown,
  ExternalLink,
  Minimize2,
  Maximize2,
  RotateCcw,
  Trash2,
} from 'lucide-react';

interface WebsiteCashierChatWidgetProps {
  initialFabric?: FabricItem | null;
  onClearInitialFabric?: () => void;
  defaultOpen?: boolean;
}

export const WebsiteCashierChatWidget: React.FC<WebsiteCashierChatWidgetProps> = ({
  initialFabric,
  onClearInitialFabric,
  defaultOpen = false,
}) => {
  const {
    locations,
    storeSettings,
    branchChats,
    branchChatSettings,
    sendCustomerChatMessage,
    deleteBranchChat,
    deleteBranchChatMessage,
  } = useApp();

  // If chat feature is disabled in settings, do not render
  if (branchChatSettings?.enabled === false) {
    return null;
  }

  const [isOpen, setIsOpen] = useState(defaultOpen || !!initialFabric);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [selectedLocationId, setSelectedLocationId] = useState<string>(locations[0]?.id || 'loc_main');
  const [customerName, setCustomerName] = useState<string>(() => {
    return localStorage.getItem('textile_web_cust_name') || '';
  });
  const [customerPhone, setCustomerPhone] = useState<string>(() => {
    return localStorage.getItem('textile_web_cust_phone') || '';
  });
  const [messageText, setMessageText] = useState('');
  const [activeInquiryId, setActiveInquiryId] = useState<string | null>(() => {
    const saved = localStorage.getItem('textile_web_active_inquiry_id');
    if (saved === 'chat_sample_1' || saved === 'chat_sample_2') {
      localStorage.removeItem('textile_web_active_inquiry_id');
      return null;
    }
    return saved || null;
  });
  const [attachedFabric, setAttachedFabric] = useState<FabricItem | null>(initialFabric || null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // When initialFabric prop changes, open widget and attach
  useEffect(() => {
    if (initialFabric) {
      setAttachedFabric(initialFabric);
      setIsOpen(true);
    }
  }, [initialFabric]);

  // Find the active inquiry if one exists
  const activeInquiry: BranchChatInquiry | undefined = useMemo(() => {
    if (!activeInquiryId) return undefined;
    return branchChats.find((c) => c.id === activeInquiryId);
  }, [branchChats, activeInquiryId]);

  // If active inquiry was deleted or purged (e.g. 24h TTL auto-delete), reset local pointer
  useEffect(() => {
    if (activeInquiryId && !activeInquiry) {
      // Chat was expired or deleted!
      localStorage.removeItem('textile_web_active_inquiry_id');
      setActiveInquiryId(null);
    }
  }, [activeInquiryId, activeInquiry]);

  // Auto-scroll chat to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [isOpen, activeInquiry?.messages?.length]);

  // Calculate unread messages count for this customer
  const unreadCount = activeInquiry?.unreadByCustomerCount || 0;

  // Selected location details
  const selectedLocation = locations.find((l) => l.id === selectedLocationId) || locations[0];

  // Quick inquiry preset suggestions
  const quickPrompts = [
    'Is this fabric currently in stock at the counter?',
    'Can you hold 10 meters for me for in-store pickup today?',
    'Do you provide free color swatch cuts at this branch?',
    'What is the wholesale bolt rate for 50+ meters?',
  ];

  const [nowTime, setNowTime] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTime(Date.now()), 20000);
    return () => clearInterval(timer);
  }, []);

  // Calculate remaining time before 24-hour auto-deletion
  const timeRemaining = useMemo(() => {
    if (!activeInquiry || activeInquiry.hasCashierReplied) return null;
    const expiresMs = activeInquiry.expiresAt ? new Date(activeInquiry.expiresAt).getTime() : NaN;
    if (isNaN(expiresMs)) return null;
    const diffMs = expiresMs - nowTime;
    if (diffMs <= 0) return 'Expired';
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m left`;
  }, [activeInquiry, nowTime]);

  const handleSendMessage = (textToSend?: string) => {
    const text = (textToSend || messageText).trim();
    if (!text) return;

    const trimmedName = customerName.trim() || 'Online Shopper';
    const trimmedPhone = customerPhone.trim();

    // Persist customer contact details for subsequent messages
    localStorage.setItem('textile_web_cust_name', trimmedName);
    if (trimmedPhone) {
      localStorage.setItem('textile_web_cust_phone', trimmedPhone);
    }

    const inqId = sendCustomerChatMessage({
      inquiryId: activeInquiryId || undefined,
      customerName: trimmedName,
      customerPhone: trimmedPhone,
      locationId: selectedLocationId,
      counterName: selectedLocation?.name ? `${selectedLocation.name} Counter` : undefined,
      fabricId: attachedFabric?.id,
      fabricName: attachedFabric?.name,
      fabricCode: attachedFabric?.code,
      fabricPrice: attachedFabric?.retailPrice,
      fabricImageUrl: attachedFabric?.featuredImage,
      text,
    });

    if (inqId) {
      setActiveInquiryId(inqId);
      localStorage.setItem('textile_web_active_inquiry_id', inqId);
    }

    setMessageText('');
  };

  const handleStartNewChat = () => {
    setActiveInquiryId(null);
    localStorage.removeItem('textile_web_active_inquiry_id');
    setAttachedFabric(null);
    if (onClearInitialFabric) onClearInitialFabric();
  };

  const handleDeleteActiveChat = () => {
    if (activeInquiry) {
      deleteBranchChat(activeInquiry.id);
    }
    localStorage.removeItem('textile_web_active_inquiry_id');
    setActiveInquiryId(null);
    setAttachedFabric(null);
    if (onClearInitialFabric) onClearInitialFabric();
    setShowDeleteConfirm(false);
    setFeedbackToast('Chat conversation permanently deleted');
    setTimeout(() => setFeedbackToast(null), 3500);
  };

  const autoDeleteHours = branchChatSettings?.autoDeleteUnrepliedHours ?? 24;

  return (
    <div
      className={`fixed z-50 font-sans print:hidden transition-all duration-200 ${
        isOpen && isFullScreen
          ? 'inset-0 p-0 sm:p-4 sm:inset-auto sm:bottom-4 sm:right-4'
          : 'bottom-3 right-3 left-3 sm:left-auto sm:bottom-4 sm:right-4'
      }`}
    >
      {/* FLOATING TRIGGER BUTTON (when closed) */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="group ml-auto relative flex items-center gap-2.5 px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-full bg-gradient-to-r from-indigo-600 via-indigo-700 to-indigo-800 text-white font-bold text-xs shadow-xl shadow-indigo-600/30 hover:shadow-2xl hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer border border-indigo-400/40"
          title="Chat directly with product branch cashier"
        >
          <div className="relative">
            <MessageSquare className="w-5 h-5 text-white" />
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-full ring-2 ring-indigo-900 animate-pulse" />
          </div>

          <div className="flex flex-col text-left">
            <span className="text-[10px] sm:text-[11px] leading-tight font-extrabold uppercase tracking-wider text-indigo-100 flex items-center gap-1">
              <span>Branch Cashier</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            </span>
            <span className="text-[11px] sm:text-xs font-bold text-white">Live In-Store Chat</span>
          </div>

          {unreadCount > 0 && (
            <span className="ml-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] sm:text-[11px] font-black shadow-md animate-bounce">
              {unreadCount}
            </span>
          )}
        </button>
      )}

      {/* EXPANDED CHAT WINDOW */}
      {isOpen && (
        <div
          className={`${
            isFullScreen
              ? 'w-full h-full rounded-none sm:rounded-2xl sm:w-[400px] sm:h-[600px]'
              : 'w-full sm:w-[380px] h-[82vh] sm:h-[540px] max-h-[92vh] sm:max-h-[85vh] rounded-2xl'
          } bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden relative animate-in fade-in slide-in-from-bottom-5 duration-200`}
        >
          {/* IN-WIDGET DELETE CHAT CONFIRMATION MODAL */}
          {showDeleteConfirm && (
            <div className="absolute inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
              <div className="bg-white rounded-2xl p-4 shadow-2xl border border-slate-200 text-center space-y-3 max-w-[280px]">
                <div className="w-11 h-11 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Delete Chat Session?</h4>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    This will permanently delete this conversation and all inquiry messages with the branch counter.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(false)}
                    className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-300 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteActiveChat}
                    className="flex-1 px-3 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer shadow-xs"
                  >
                    Delete Chat
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TEMPORARY FEEDBACK TOAST */}
          {feedbackToast && (
            <div className="absolute top-14 left-3 right-3 z-40 bg-emerald-600 text-white text-xs font-semibold py-1.5 px-3 rounded-lg shadow-md flex items-center justify-between animate-in fade-in slide-in-from-top-2">
              <span>{feedbackToast}</span>
              <button
                type="button"
                onClick={() => setFeedbackToast(null)}
                className="text-white/80 hover:text-white ml-2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* TOP HEADER */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-3 sm:p-3.5 flex items-center justify-between shrink-0 shadow-md">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-600/50 border border-indigo-400/30 flex items-center justify-center text-white shrink-0 shadow-inner">
                <Building2 className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-200" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-black text-xs sm:text-sm tracking-tight text-white truncate">
                    Branch Cashier Chat
                  </span>
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Online
                  </span>
                </div>
                <p className="text-[10px] text-indigo-200 truncate">
                  Direct inquiry to showroom billing counter
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 text-slate-300 shrink-0">
              {activeInquiry && (
                <>
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    title="Delete this chat session"
                    className="p-1.5 rounded-lg hover:bg-rose-500/30 text-rose-300 hover:text-rose-100 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={handleStartNewChat}
                    title="Start New Inquiry Session"
                    className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              {/* Mobile / Desktop Fullscreen Toggle */}
              <button
                onClick={() => setIsFullScreen((prev) => !prev)}
                className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                title={isFullScreen ? 'Exit Full Screen' : 'Expand Full Screen'}
              >
                {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
              {/* Close Button */}
              <button
                onClick={() => {
                  setIsOpen(false);
                  setIsFullScreen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-rose-500/20 hover:text-rose-200 transition-colors cursor-pointer"
                title="Close Chat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 24-HOUR TEMPORARY POLICY & BRANCH SELECTOR */}
          <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 space-y-1.5 text-xs shrink-0">
            {/* 24h Expiry SLA notice */}
            <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 bg-amber-50/70 border border-amber-200/80 rounded-md px-2 py-1">
              <div className="flex items-center gap-1.5 truncate">
                <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                <span className="truncate">
                  Temporary Chat: Auto-deleted after <strong>{autoDeleteHours}h</strong> if unreplied
                </span>
              </div>
              {timeRemaining && (
                <span className="font-mono font-bold text-amber-700 shrink-0 bg-amber-100/90 px-1 rounded">
                  {timeRemaining}
                </span>
              )}
            </div>

            {/* Target Branch Showroom Picker */}
            {!activeInquiry && (
              <div className="flex items-center gap-1.5">
                <label className="text-[10px] font-bold text-slate-600 uppercase tracking-wider shrink-0">
                  Target Branch:
                </label>
                <select
                  value={selectedLocationId}
                  onChange={(e) => setSelectedLocationId(e.target.value)}
                  className="flex-1 bg-white border border-slate-300 rounded px-2 py-0.5 text-[11px] font-semibold text-slate-800 focus:outline-indigo-600"
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.address?.split(',')[0] || 'Showroom'})
                    </option>
                  ))}
                </select>
              </div>
            )}
            {activeInquiry && (
              <div className="flex items-center justify-between text-[11px] text-slate-600 font-medium">
                <span>Branch: <strong>{activeInquiry.locationName}</strong></span>
                <span className="text-[10px] text-slate-400 font-mono">#{activeInquiry.id.slice(-6)}</span>
              </div>
            )}
          </div>

          {/* ATTACHED PRODUCT CARD (if asking about a specific fabric) */}
          {attachedFabric && (
            <div className="bg-indigo-50/80 border-b border-indigo-100 p-2.5 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {safeImageSrc(attachedFabric.featuredImage) && (
                  <img
                    src={safeImageSrc(attachedFabric.featuredImage)}
                    alt={attachedFabric.name}
                    className="w-10 h-10 rounded-lg object-cover border border-indigo-200 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-slate-900 truncate">
                    {attachedFabric.name}
                  </div>
                  <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-indigo-700">{attachedFabric.code}</span>
                    <span>•</span>
                    <span className="font-bold text-emerald-700">
                      {storeSettings.currencySymbol}{attachedFabric.retailPrice}/m
                    </span>
                  </div>
                </div>
              </div>

              {!activeInquiry && (
                <button
                  onClick={() => {
                    setAttachedFabric(null);
                    if (onClearInitialFabric) onClearInitialFabric();
                  }}
                  className="text-slate-400 hover:text-slate-600 p-1"
                  title="Remove fabric from inquiry"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* MESSAGES CONTAINER */}
          <div className="flex-1 p-3 overflow-y-auto space-y-2.5 bg-slate-50/50 text-xs">
            {/* Fallback welcome message if starting clean */}
            {(!activeInquiry || activeInquiry.messages.length === 0) && (
              <div className="space-y-2 text-center py-4">
                <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 mx-auto flex items-center justify-center">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h4 className="font-bold text-slate-800 text-xs">
                  Ask {selectedLocation.name} Cashier
                </h4>
                <p className="text-[11px] text-slate-500 max-w-[280px] mx-auto leading-relaxed">
                  Have questions about fabric rolls, cutting length, color swatches, or in-store pickup? Send a message directly to our on-duty branch cashier!
                </p>

                {/* Pre-made quick questions */}
                <div className="pt-2 text-left space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block text-center">
                    Quick Suggestions
                  </span>
                  <div className="flex flex-col gap-1">
                    {quickPrompts.map((prompt, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleSendMessage(prompt)}
                        className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50 text-slate-700 font-medium transition-all cursor-pointer shadow-2xs"
                      >
                        💬 {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Live Message History */}
            {activeInquiry &&
              activeInquiry.messages.map((msg: BranchChatMessage) => {
                const isCustomer = msg.senderType === 'customer';
                const isSystem = msg.senderType === 'system';

                if (isSystem) {
                  return (
                    <div key={msg.id} className="text-center py-1">
                      <span className="inline-block px-2.5 py-1 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-medium max-w-[90%] leading-relaxed">
                        ℹ️ {msg.text}
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1 text-[9px] text-slate-400 px-1 mb-0.5">
                      {!isCustomer && (
                        <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 rounded">
                          {msg.operatorName || 'Cashier'} • {msg.counterName || 'Counter'}
                        </span>
                      )}
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    <div
                      className={`group/msg relative max-w-[85%] rounded-2xl px-3 py-2 text-[12px] leading-relaxed shadow-2xs ${
                        isCustomer
                          ? 'bg-indigo-600 text-white rounded-br-xs font-normal'
                          : 'bg-white text-slate-800 border border-slate-200 rounded-bl-xs font-normal'
                      }`}
                    >
                      {msg.text}
                      {activeInquiry && (
                        <button
                          type="button"
                          onClick={() => {
                            deleteBranchChatMessage(activeInquiry.id, msg.id);
                            setFeedbackToast('Message removed');
                            setTimeout(() => setFeedbackToast(null), 2500);
                          }}
                          className={`absolute -top-1.5 ${
                            isCustomer ? '-left-2' : '-right-2'
                          } opacity-0 group-hover/msg:opacity-100 p-1 rounded-full bg-slate-900/80 hover:bg-rose-600 text-white transition-all shadow-xs cursor-pointer`}
                          title="Delete message"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

            {/* Waiting for Cashier reply banner */}
            {activeInquiry && !activeInquiry.hasCashierReplied && (
              <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-2 text-center text-[10px] text-amber-800 space-y-0.5 animate-pulse">
                <div className="font-bold flex items-center justify-center gap-1">
                  <Clock className="w-3 h-3 text-amber-600" />
                  <span>Waiting for cashier response...</span>
                </div>
                <p className="text-amber-700 text-[9px]">
                  Our cashier is assisting customers at the counter and will reply shortly.
                </p>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* CUSTOMER CONTACT FIELDS (shown on initial message or expandable) */}
          <div className="border-t border-slate-200 bg-white p-2.5 space-y-2 shrink-0">
            {(!customerName || !activeInquiry) && (
              <div className="grid grid-cols-2 gap-1.5">
                <div className="relative">
                  <User className="w-3 h-3 text-slate-400 absolute left-2 top-2" />
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Your Name (e.g. Sara)"
                    className="w-full pl-6 pr-2 py-1.5 text-base sm:text-xs border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-indigo-500"
                  />
                </div>
                <div className="relative">
                  <Phone className="w-3 h-3 text-slate-400 absolute left-2 top-2.5" />
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Phone (optional)"
                    className="w-full pl-6 pr-2 py-1.5 text-base sm:text-xs border border-slate-200 rounded-md bg-slate-50 focus:bg-white focus:outline-indigo-500"
                  />
                </div>
              </div>
            )}

            {/* INPUT & SEND BUTTON */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder={activeInquiry ? 'Type your reply...' : 'Ask cashier about this fabric / stock...'}
                className="flex-1 px-3 py-2.5 sm:py-2 text-base sm:text-xs border border-slate-300 rounded-xl focus:outline-indigo-600 focus:border-indigo-600 bg-slate-50 focus:bg-white transition-all shadow-inner"
              />
              <button
                type="submit"
                disabled={!messageText.trim()}
                className="min-w-[42px] min-h-[42px] sm:min-w-0 sm:min-h-0 p-2 sm:p-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white shadow-md transition-all active:scale-95 cursor-pointer shrink-0 flex items-center justify-center"
                title="Send Message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
