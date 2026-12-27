import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, BranchPhoneContact, HappyCustomerStory } from '../../types';
import { DEFAULT_WEB_CUSTOMIZER, INITIAL_HAPPY_CUSTOMERS } from '../../data/initialData';
import { getOrgNameFontCssStyle } from '../../utils/customFontManager';
import { detectDeviceType } from '../../utils/websiteAnalyticsUtils';
import { safeImageSrc } from '../../utils/imageUtils';
import {
  getFabricPriceSummary,
  groupItemsBySharedBarcode,
} from '../../utils/productInventoryUtils';
import {
  Search,
  Tag,
  Share2,
  Building2,
  X,
  CheckCircle2,
  Sparkles,
  LogIn,
  Phone,
  MapPin,
  ShieldCheck,
  Scissors,
  ArrowRight,
  Megaphone,
  ShoppingBag,
  ExternalLink,
  MessageSquare,
  LayoutDashboard,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Mail,
  Heart,
  Star,
  Quote,
  Camera,
  ZoomIn,
} from 'lucide-react';
import { WebsiteCashierChatWidget } from '../chat/WebsiteCashierChatWidget';

interface CustomerStorefrontProps {
  isLandingPage?: boolean;
  onNavigateToLogin?: () => void;
  onNavigateToTerminal?: () => void;
}

export const CustomerStorefront: React.FC<CustomerStorefrontProps> = ({
  isLandingPage = false,
  onNavigateToLogin,
  onNavigateToTerminal,
}) => {
  const {
    locations,
    fabrics,
    sendWhatsAppNotification,
    storeSettings,
    isAuthenticated,
    currentUser,
    startOrResumeStorefrontSession,
    updateStorefrontSessionDuration,
    trackStorefrontProductView,
    trackStorefrontFilterActivity,
    createStorefrontOrder,
  } = useApp();
  const web = storeSettings.webCustomizer || DEFAULT_WEB_CUSTOMIZER;
  const currency = storeSettings.currencySymbol || 'Rs';

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [onlyOffers, setOnlyOffers] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFabricForModal, setSelectedFabricForModal] = useState<FabricItem | null>(null);
  const [lightboxProduct, setLightboxProduct] = useState<FabricItem | null>(null);
  const [selectedCustomerForModal, setSelectedCustomerForModal] = useState<HappyCustomerStory | null>(null);
  const [chatFabric, setChatFabric] = useState<FabricItem | null>(null);
  const [showBranchPhonesDropdown, setShowBranchPhonesDropdown] = useState(false);
  const [activeSlideByGroupKey, setActiveSlideByGroupKey] = useState<Record<string, number>>({});

  // Storefront Online Order Checkout State
  const [showOrderCheckoutForm, setShowOrderCheckoutForm] = useState(false);
  const [orderCustName, setOrderCustName] = useState('');
  const [orderCustPhone, setOrderCustPhone] = useState('');
  const [orderCustAddress, setOrderCustAddress] = useState('');
  const [orderQty, setOrderQty] = useState<number>(2);
  const [orderBranchId, setOrderBranchId] = useState<string>('');
  const [orderPaymentMethod, setOrderPaymentMethod] = useState<'cash_on_delivery' | 'upi' | 'card'>('cash_on_delivery');
  const [orderFormError, setOrderFormError] = useState<string | null>(null);
  const [confirmedOrderRef, setConfirmedOrderRef] = useState<{ orderNumber: string; total: number } | null>(null);

  // Storefront Visitor Telemetry References
  const sessionIdRef = useRef<string | null>(null);
  const activeSecondsRef = useRef<number>(0);
  const lastFlushedSecondsRef = useRef<number>(0);
  const activeProductViewRef = useRef<{ fabric: FabricItem; startedAtMs: number } | null>(null);
  const lastTrackedSearchRef = useRef<string>('');

  // Initialize Visitor Session & Track Active Dwell Time
  useEffect(() => {
    let visitorId = '';
    let isReturningVisitor = false;
    let sessionId = '';
    let initialSeconds = 0;

    try {
      const existingVisitorId = localStorage.getItem('takkufy_visitor_id');
      const existingSessionId = sessionStorage.getItem('takkufy_active_session_id');
      const savedSec = Number(sessionStorage.getItem('takkufy_active_session_seconds') || '0');
      initialSeconds = Number.isFinite(savedSec) && savedSec > 0 ? Math.floor(savedSec) : 0;

      if (existingVisitorId) {
        visitorId = existingVisitorId;
        if (!existingSessionId) {
          isReturningVisitor = true;
        }
      } else {
        visitorId = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        localStorage.setItem('takkufy_visitor_id', visitorId);
      }

      if (existingSessionId) {
        sessionId = existingSessionId;
      } else {
        sessionId = `vs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        sessionStorage.setItem('takkufy_active_session_id', sessionId);
      }
    } catch {
      visitorId = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      sessionId = `vs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    }

    sessionIdRef.current = sessionId;
    activeSecondsRef.current = initialSeconds;
    lastFlushedSecondsRef.current = initialSeconds;

    startOrResumeStorefrontSession({
      sessionId,
      visitorId,
      isReturningVisitor,
      deviceType: detectDeviceType(),
      entryMode: isLandingPage ? 'landing_page' : 'embedded_tab',
      isStaffPreview: isAuthenticated,
    });

    const flushDuration = () => {
      if (!sessionIdRef.current) return;
      const secs = activeSecondsRef.current;
      if (secs > lastFlushedSecondsRef.current || secs === 0) {
        lastFlushedSecondsRef.current = secs;
        updateStorefrontSessionDuration(sessionIdRef.current, secs, isAuthenticated);
      }
      try {
        sessionStorage.setItem('takkufy_active_session_seconds', String(secs));
      } catch {}
    };

    const tickInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        activeSecondsRef.current += 1;
        if (activeSecondsRef.current - lastFlushedSecondsRef.current >= 5) {
          flushDuration();
        }
      }
    }, 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushDuration();
      }
    };

    const handlePageHide = () => {
      flushDuration();
      if (activeProductViewRef.current && sessionIdRef.current) {
        const { fabric, startedAtMs } = activeProductViewRef.current;
        const deltaSec = Math.max(1, Math.round((Date.now() - startedAtMs) / 1000));
        trackStorefrontProductView({
          sessionId: sessionIdRef.current,
          fabric,
          durationDeltaSec: deltaSec,
        });
        activeProductViewRef.current = null;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(tickInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      handlePageHide();
    };
  }, [isLandingPage]);

  // Flush search query telemetry immediately (e.g., on Enter or blur) or after typing pause
  const flushSearchTelemetry = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    const normalized = trimmed.toLowerCase();
    if (trimmed.length < 2 || !sessionIdRef.current) return;
    if (lastTrackedSearchRef.current === normalized) return;
    lastTrackedSearchRef.current = normalized;
    trackStorefrontFilterActivity({
      sessionId: sessionIdRef.current,
      searchQuery: trimmed,
    });
  };

  // Debounced Search Query Telemetry
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2 || !sessionIdRef.current) return;
    const timer = window.setTimeout(() => {
      flushSearchTelemetry(trimmed);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Close lightbox or modals via Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightboxProduct) {
        setLightboxProduct(null);
      } else if (selectedFabricForModal) {
        flushActiveProductView();
        setSelectedFabricForModal(null);
      } else if (selectedCustomerForModal) {
        setSelectedCustomerForModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxProduct, selectedFabricForModal, selectedCustomerForModal]);

  // Track Product Modal Open/Close Dwell Duration
  const flushActiveProductView = () => {
    if (activeProductViewRef.current && sessionIdRef.current) {
      const { fabric, startedAtMs } = activeProductViewRef.current;
      const deltaSec = Math.max(1, Math.round((Date.now() - startedAtMs) / 1000));
      trackStorefrontProductView({
        sessionId: sessionIdRef.current,
        fabric,
        durationDeltaSec: deltaSec,
      });
      activeProductViewRef.current = null;
    }
  };

  const openFabricModal = (fabric: FabricItem) => {
    flushActiveProductView();
    setSelectedFabricForModal(fabric);
    setShowOrderCheckoutForm(false);
    setOrderFormError(null);
    setConfirmedOrderRef(null);
    const defaultInStockLoc =
      locations.find((l) => (fabric.stockByLocation?.[l.id] || 0) > 0)?.id || locations[0]?.id || '';
    setOrderBranchId(defaultInStockLoc);
    setOrderQty(fabric.unit === 'pieces' ? 1 : 2);
    if (sessionIdRef.current) {
      activeProductViewRef.current = { fabric, startedAtMs: Date.now() };
      trackStorefrontProductView({
        sessionId: sessionIdRef.current,
        fabric,
        isNewView: true,
      });
    }
  };

  const closeFabricModal = () => {
    flushActiveProductView();
    setSelectedFabricForModal(null);
    setShowOrderCheckoutForm(false);
    setOrderFormError(null);
    setConfirmedOrderRef(null);
  };

  // Happy Customers Stories List
  const happyCustomersList: HappyCustomerStory[] = useMemo(() => {
    if (Array.isArray(web.happyCustomers)) {
      return web.happyCustomers;
    }
    return INITIAL_HAPPY_CUSTOMERS;
  }, [web.happyCustomers]);

  // Multi-Branch Phone Directory
  const phoneContacts: BranchPhoneContact[] = useMemo(() => {
    if (web.branchPhoneContacts && web.branchPhoneContacts.length > 0) {
      return web.branchPhoneContacts;
    }
    if (storeSettings.branchPhoneContacts && storeSettings.branchPhoneContacts.length > 0) {
      return storeSettings.branchPhoneContacts;
    }
    return locations.map((loc, idx) => ({
      id: `bpc_${loc.id}`,
      branchId: loc.id,
      branchName: loc.name,
      phoneNumber: loc.phone || storeSettings.phone || '',
      label: loc.type === 'warehouse' ? 'Warehouse & Logistics' : 'Showroom Counter',
      isWhatsApp: idx % 2 === 0,
      isPrimary: idx === 0,
    }));
  }, [web.branchPhoneContacts, storeSettings.branchPhoneContacts, locations, storeSettings.phone]);

  const primaryPhone = useMemo(() => {
    return phoneContacts.find((p) => p.isPrimary) || phoneContacts[0] || null;
  }, [phoneContacts]);

  const categories = useMemo(() => {
    const master = storeSettings.customCategories && storeSettings.customCategories.length > 0
      ? storeSettings.customCategories
      : ['Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Chiffon', 'Georgette', 'Denim', 'Velvet'];
    return ['All', ...master];
  }, [storeSettings.customCategories]);

  // Filter fabrics
  const filteredFabrics = useMemo(() => {
    return fabrics.filter((fabric) => {
      const matchesCategory = selectedCategory === 'All' || fabric.category === selectedCategory;
      const matchesOffer = !onlyOffers || fabric.isOfferItem;
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        (fabric.name && fabric.name.toLowerCase().includes(q)) ||
        (fabric.category && fabric.category.toLowerCase().includes(q)) ||
        (fabric.color && fabric.color.toLowerCase().includes(q)) ||
        (fabric.description && fabric.description.toLowerCase().includes(q)) ||
        (fabric.code && fabric.code.toLowerCase().includes(q));

      return matchesCategory && matchesOffer && matchesSearch;
    });
  }, [fabrics, selectedCategory, onlyOffers, searchQuery]);

  const groupedFilteredFabrics = useMemo(
    () => groupItemsBySharedBarcode(filteredFabrics),
    [filteredFabrics]
  );

  const modalBarcodeSiblings = useMemo(() => {
    if (!selectedFabricForModal) return [];
    const bar = (selectedFabricForModal.barcode || '').trim().toLowerCase();
    if (!bar) return [selectedFabricForModal];
    const matches = fabrics.filter(
      (f) => (f.barcode || '').trim().toLowerCase() === bar
    );
    return matches.length > 0 ? matches : [selectedFabricForModal];
  }, [fabrics, selectedFabricForModal]);

  return (
    <div className={`w-full ${isLandingPage ? 'bg-slate-50 min-h-screen flex flex-col font-sans' : 'max-w-7xl mx-auto px-2 sm:px-4 py-3 space-y-3'}`}>
      {/* TOP ANNOUNCEMENT MARQUEE BAR */}
      {web.announcementBarEnabled && (
        <div
          id="storefront-announcement-bar"
          className="py-2 px-4 text-center text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-2xs z-40"
          style={{ backgroundColor: web.announcementBgColor, color: web.announcementTextColor }}
        >
          <Megaphone className="w-3.5 h-3.5 shrink-0 opacity-90" />
          <span>{web.announcementText}</span>
          {web.announcementLinkText && (
            <a
              href={web.announcementLinkUrl || '#offers'}
              className="underline cursor-pointer opacity-95 hover:opacity-100 font-bold ml-1 inline-flex items-center gap-0.5"
            >
              <span>{web.announcementLinkText}</span>
              <ArrowRight className="w-3 h-3" />
            </a>
          )}
        </div>
      )}

      {/* ACTIVE SESSION STATUS BANNER IF LOGGED IN */}
      {isLandingPage && isAuthenticated && (
        <div className="bg-slate-900 text-slate-100 py-1.5 px-4 text-xs flex items-center justify-between border-b border-indigo-900/40">
          <div className="flex items-center gap-2 max-w-xl truncate">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
            <span className="text-[11px] text-slate-300">
              Terminal Session Active: <strong className="text-white font-semibold">{currentUser?.name}</strong>{' '}
              <span className="text-indigo-300 font-mono text-[10px]">({currentUser?.role?.replace('_', ' ')})</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (onNavigateToTerminal) {
                onNavigateToTerminal();
              } else {
                window.location.hash = '#/terminal';
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] transition-all cursor-pointer shadow-xs shrink-0"
          >
            <LayoutDashboard className="w-3 h-3 text-indigo-200" />
            <span>Open Terminal</span>
            <ArrowRight className="w-3 h-3 text-indigo-200" />
          </button>
        </div>
      )}

      {/* LANDING PAGE TOP NAVIGATION HEADER */}
      {isLandingPage && (
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-2xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              {(() => {
                const websiteLogo = safeImageSrc(web.websiteLogoUrl || storeSettings.websiteLogoUrl || storeSettings.dashboardLogoUrl);
                if (websiteLogo) {
                  return (
                    <div className="h-9 sm:h-10 max-w-[160px] flex items-center">
                      <img
                        src={websiteLogo}
                        alt="Website Logo"
                        className="max-h-9 sm:max-h-10 max-w-[160px] object-contain rounded"
                      />
                    </div>
                  );
                }
                return (
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-indigo-800 text-white flex items-center justify-center shadow-md shadow-indigo-600/20 font-black">
                    <Sparkles className="w-5 h-5 text-white" />
                  </div>
                );
              })()}
              <div>
                <span
                  className="text-lg sm:text-xl font-black tracking-tight text-slate-900 block leading-tight"
                  style={getOrgNameFontCssStyle(storeSettings, { includeSize: false })}
                >
                  {web.headerTitle || storeSettings.businessName || 'Takkufy Textiles'}
                </span>
                <span className="text-[11px] text-slate-500 font-medium">
                  {web.headerTagline || storeSettings.tagline || 'Curated Handloom Silk & Fine Mill Cottons'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {web.showContactPhone && phoneContacts.length > 0 && (
                <div className="relative">
                  {phoneContacts.length === 1 ? (
                    <a
                      href={`tel:${primaryPhone?.phoneNumber}`}
                      className="hidden md:flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-indigo-600 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 px-3 py-1.5 rounded-xl transition-all"
                      title={`Call ${primaryPhone?.branchName}`}
                    >
                      <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate max-w-[120px] text-slate-500 font-medium">{primaryPhone?.branchName}:</span>
                      <span className="font-semibold text-slate-900">{primaryPhone?.phoneNumber}</span>
                    </a>
                  ) : (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowBranchPhonesDropdown(!showBranchPhonesDropdown)}
                        className="hidden md:flex items-center gap-2 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 border border-slate-200 hover:border-indigo-300 px-3 py-1.5 rounded-xl transition-all cursor-pointer shadow-2xs"
                        title="Click to view phone numbers for each branch"
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="font-semibold text-slate-900">{primaryPhone?.phoneNumber}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 border border-indigo-200 flex items-center gap-0.5">
                          <span>{phoneContacts.length} Branches</span>
                          <ChevronDown className="w-2.5 h-2.5" />
                        </span>
                      </button>

                      {showBranchPhonesDropdown && (
                        <>
                          <div
                            className="fixed inset-0 z-40"
                            onClick={() => setShowBranchPhonesDropdown(false)}
                          />
                          <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-xl border border-slate-200 p-4 z-50 animate-fadeIn text-left">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
                              <div className="flex items-center gap-2">
                                <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                                  <Phone className="w-4 h-4" />
                                </div>
                                <div>
                                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                                    Showroom & Branch Helplines
                                  </h4>
                                  <p className="text-[10px] text-slate-500">
                                    Direct phone contact numbers for orders & customer queries
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setShowBranchPhonesDropdown(false)}
                                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                              {phoneContacts.map((contact) => (
                                <div
                                  key={contact.id}
                                  className={`p-2.5 rounded-xl border transition-all ${
                                    contact.isPrimary
                                      ? 'border-indigo-200 bg-indigo-50/50'
                                      : 'border-slate-100 bg-slate-50 hover:bg-slate-100/70'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-bold text-slate-900">
                                          {contact.branchName}
                                        </span>
                                        {contact.isPrimary && (
                                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-600 text-white">
                                            Primary
                                          </span>
                                        )}
                                        {contact.isWhatsApp && (
                                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-700 border border-emerald-200">
                                            WhatsApp
                                          </span>
                                        )}
                                      </div>
                                      {contact.label && (
                                        <div className="text-[10px] text-slate-500 mt-0.5">
                                          {contact.label}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="mt-2 flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60">
                                    <span className="text-xs font-mono font-bold text-slate-800">
                                      {contact.phoneNumber}
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <a
                                        href={`tel:${contact.phoneNumber}`}
                                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs"
                                      >
                                        <Phone className="w-3 h-3" />
                                        <span>Call</span>
                                      </a>
                                      {contact.isWhatsApp && (
                                        <a
                                          href={`https://wa.me/${contact.phoneNumber.replace(/[^0-9]/g, '')}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs"
                                        >
                                          <Share2 className="w-3 h-3" />
                                          <span>WhatsApp</span>
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {web.showLocationShowrooms && locations.length > 0 && (
                <span className="hidden lg:flex items-center gap-1 text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-1 rounded-md">
                  <MapPin className="w-3 h-3 text-indigo-500" />
                  <span>{locations.length} Showrooms</span>
                </span>
              )}

              {web.showStaffLoginButton && (
                isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (onNavigateToTerminal) {
                        onNavigateToTerminal();
                      } else {
                        window.location.hash = '#/terminal';
                      }
                    }}
                    className="px-3.5 py-2 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white text-xs font-bold rounded-xl shadow-md flex items-center gap-2 transition-all cursor-pointer hover:shadow-lg ring-2 ring-indigo-400/30"
                    title={`Open POS & ERP Terminal (${currentUser?.name} • ${currentUser?.role})`}
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <LayoutDashboard className="w-3.5 h-3.5 text-white" />
                    <span>Enter POS Terminal ({currentUser?.name})</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (onNavigateToLogin) {
                        onNavigateToLogin();
                      } else {
                        window.location.hash = '#/login';
                      }
                    }}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm flex items-center gap-1.5 transition-all cursor-pointer hover:shadow-md"
                    title="Sign in to POS & ERP Management System"
                  >
                    <LogIn className="w-3.5 h-3.5 text-white" />
                    <span>Staff Login / POS Access</span>
                  </button>
                )
              )}
            </div>
          </div>
        </header>
      )}

      {/* LANDING PAGE HERO BANNER */}
      {isLandingPage && web.heroEnabled && (
        <div
          id="storefront-hero"
          className="text-white py-8 sm:py-12 px-4 sm:px-6 relative overflow-hidden transition-colors"
          style={{
            background: `linear-gradient(135deg, ${web.heroBgGradientStart || '#0f172a'}, ${web.heroBgGradientEnd || '#312e81'})`,
          }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:20px_20px] opacity-10 pointer-events-none" />
          <div className="max-w-7xl mx-auto relative z-10 space-y-4 text-center sm:text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-indigo-200 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
              <span>{web.heroBadgeText}</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white max-w-2xl leading-tight">
              {web.heroHeadline}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl leading-relaxed">
              {web.heroSubheadline}
            </p>

            {/* Value Highlights (4 Badges) */}
            <div className="pt-2 grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-w-3xl text-left">
              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 backdrop-blur-xs flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-200">{web.badge1Text}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 backdrop-blur-xs flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-200">{web.badge2Text}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 backdrop-blur-xs flex items-center gap-2">
                <Scissors className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-200">{web.badge3Text}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 backdrop-blur-xs flex items-center gap-2">
                <Share2 className="w-4 h-4 text-sky-400 shrink-0" />
                <span className="text-xs font-semibold text-slate-200">{web.badge4Text}</span>
              </div>
            </div>

            <div className="pt-2">
              <a
                href={web.heroCtaLinkUrl || '#catalog'}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-md transition-all cursor-pointer"
              >
                <span>{web.heroCtaButtonText}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* OFFERS & FLASH DEALS BANNER */}
      {web.offersBannerEnabled && (
        <div
          id="offers"
          className="max-w-7xl mx-auto px-4 sm:px-6 w-full pt-4"
        >
          <div
            className="p-4 sm:p-5 rounded-2xl text-white flex flex-wrap items-center justify-between gap-4 shadow-sm"
            style={{ backgroundColor: web.offersBgColor }}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4" />
                <h2 className="text-base sm:text-lg font-black tracking-tight">{web.offersBannerTitle}</h2>
                <span className="px-2 py-0.5 bg-white text-rose-800 rounded-full font-black text-xs">
                  {web.offersDiscountTag}
                </span>
              </div>
              <p className="text-xs opacity-90 max-w-xl">{web.offersBannerSubtitle}</p>
              {web.offersExpiryNote && (
                <div className="text-[11px] font-mono opacity-80 pt-0.5">
                  ⏱️ {web.offersExpiryNote}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setOnlyOffers(true);
                if (sessionIdRef.current) {
                  trackStorefrontFilterActivity({ sessionId: sessionIdRef.current, offersOnly: true });
                }
              }}
              className="px-4 py-2 bg-white text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
            >
              <span>View Flash Offer Fabrics</span>
              <ArrowRight className="w-3.5 h-3.5 text-rose-600" />
            </button>
          </div>
        </div>
      )}

      <div id="catalog" className={isLandingPage ? 'max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-4 flex-1 w-full' : 'space-y-3'}>
      {/* Product Filter Header */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-slate-900 uppercase tracking-tight">
                {web.catalogTitle || 'Textile Gallery'}
              </h1>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold border border-slate-200 tabular-nums">
                {filteredFabrics.length} Available
                {groupedFilteredFabrics.length !== filteredFabrics.length
                  ? ` · ${groupedFilteredFabrics.length} Cards`
                  : ''}
              </span>
            </div>
            {web.catalogSubtitle && (
              <p className="text-[11px] text-slate-500 mt-0.5">{web.catalogSubtitle}</p>
            )}
          </div>

          {/* Search & Offers Only */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative min-w-[240px] sm:min-w-[300px]">
              <Search className="w-4 h-4 text-slate-600 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    flushSearchTelemetry(searchQuery);
                  }
                }}
                onBlur={() => flushSearchTelemetry(searchQuery)}
                placeholder="Search fabrics, colors, weaves, codes..."
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-600 bg-white border border-slate-300 rounded-xl shadow-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 focus:outline-hidden transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-800 p-0.5 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Clear search query"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              onClick={() => {
                const next = !onlyOffers;
                setOnlyOffers(next);
                if (next && sessionIdRef.current) {
                  trackStorefrontFilterActivity({ sessionId: sessionIdRef.current, offersOnly: true });
                }
              }}
              className={`px-2.5 py-1 rounded text-xs font-bold flex items-center gap-1 transition-colors border shadow-xs ${
                onlyOffers
                  ? 'bg-rose-600 text-white border-rose-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Tag className="w-3 h-3" />
              <span>Offers Only</span>
            </button>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-xs">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => {
                setSelectedCategory(cat);
                if (cat !== 'All' && sessionIdRef.current) {
                  trackStorefrontFilterActivity({ sessionId: sessionIdRef.current, category: cat });
                }
              }}
              className={`px-2.5 py-1 rounded font-bold transition-colors whitespace-nowrap text-xs ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Product Cards Grid (Shared Barcode items grouped with sliding options) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
        {groupedFilteredFabrics.map((group) => {
          const isMultiSlide = group.items.length > 1;
          const rawSlideIdx = activeSlideByGroupKey[group.key] ?? 0;
          const activeIdx = ((rawSlideIdx % group.items.length) + group.items.length) % group.items.length;
          const fabric = group.items[activeIdx] || group.items[0];
          const hasOffer = fabric.isOfferItem && fabric.offerDiscountPercent;
          const discountedPrice = hasOffer ? fabric.retailPrice * (1 - fabric.offerDiscountPercent! / 100) : fabric.retailPrice;
          const priceSummary = getFabricPriceSummary(fabric);
          const totalVariantCount = (fabric.variants?.length || 0) + (fabric.barcodePriceVariants?.length || 0);

          // Calculate total stock across all branches (or fall back to public inStock flag)
          const hasBranchStockMap = Boolean(fabric.stockByLocation && typeof fabric.stockByLocation === 'object');
          const totalStock = hasBranchStockMap
            ? (Object.values(fabric.stockByLocation) as number[]).reduce(
                (acc, val) => acc + Number(val || 0),
                0
              )
            : (fabric as any).inStock
            ? 1
            : 0;

          const stepSlide = (delta: number, e: React.MouseEvent) => {
            e.stopPropagation();
            setActiveSlideByGroupKey((prev) => ({
              ...prev,
              [group.key]: (activeIdx + delta + group.items.length) % group.items.length,
            }));
          };

          return (
            <div
              key={group.key}
              className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs hover:border-slate-300 hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div
                onClick={() => openFabricModal(fabric)}
                className="relative h-44 w-full bg-slate-100 overflow-hidden cursor-pointer group"
              >
                {safeImageSrc(fabric.featuredImage) ? (
                  <img
                    src={safeImageSrc(fabric.featuredImage)}
                    alt={fabric.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400">
                    <Sparkles className="w-8 h-8 opacity-40" />
                  </div>
                )}

                {/* Offer / Slide Counter Badges */}
                <div className="absolute top-2 left-2 flex items-center gap-1.5 flex-wrap">
                  {hasOffer && web.showDiscountBadges && (
                    <div className="px-1.5 py-0.5 bg-rose-600 text-white text-[10px] font-black rounded shadow-xs flex items-center gap-1">
                      <Tag className="w-2.5 h-2.5" />
                      {fabric.offerDiscountPercent}% OFF
                    </div>
                  )}
                  {isMultiSlide && (
                    <div className="px-1.5 py-0.5 bg-slate-950/80 backdrop-blur-xs text-white text-[10px] font-mono font-bold rounded tabular-nums">
                      {activeIdx + 1} / {group.items.length} Options
                    </div>
                  )}
                </div>

                <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-bold rounded">
                  {fabric.category}
                </div>

                {isMultiSlide && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => stepSlide(-1, e)}
                      aria-label="Previous option"
                      className="absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow-md flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => stepSlide(1, e)}
                      aria-label="Next option"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow-md flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}

                <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between text-white text-[11px] bg-slate-950/75 backdrop-blur-xs px-2 py-0.5 rounded">
                  <div className="flex items-center gap-1.5 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white shrink-0"
                      style={{ backgroundColor: fabric.colorHex }}
                    />
                    <span className="truncate text-[10px] font-medium">{fabric.color}</span>
                  </div>
                  <span className="text-[10px] text-slate-300 font-mono shrink-0">
                    {fabric.size ? `${fabric.size}` : `${fabric.widthInches}" Width`}
                  </span>
                </div>
              </div>

              {/* Sliding Options Bar when multiple products share the same barcode */}
              {isMultiSlide && (
                <div className="px-2.5 pt-2 pb-1 bg-slate-50 border-b border-slate-100 flex items-center gap-1 overflow-x-auto">
                  {group.items.map((slideItem, sIdx) => {
                    const isSelectedSlide = sIdx === activeIdx;
                    return (
                      <button
                        key={slideItem.id}
                        type="button"
                        onClick={() =>
                          setActiveSlideByGroupKey((prev) => ({
                            ...prev,
                            [group.key]: sIdx,
                          }))
                        }
                        title={`${slideItem.name} · ${slideItem.color}`}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border shrink-0 cursor-pointer transition-colors ${
                          isSelectedSlide
                            ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full border border-white/70 shrink-0"
                          style={{ backgroundColor: slideItem.colorHex }}
                        />
                        <span className="max-w-[76px] truncate">
                          {slideItem.color || slideItem.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between text-xs">
                <div onClick={() => openFabricModal(fabric)} className="cursor-pointer">
                  <div className="flex items-baseline justify-between gap-1">
                    <h3 className="font-bold text-slate-900 text-xs line-clamp-1 hover:text-indigo-700 transition-colors">
                      {fabric.name}
                    </h3>
                    <span className="text-[10px] text-slate-400 font-mono shrink-0">{fabric.code}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                    {fabric.description}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  {web.showPricePerMeter && (
                    <div className="flex items-baseline justify-between gap-1">
                      <div className="tabular-nums">
                        <span className="text-sm font-bold font-mono text-slate-900">
                          {currency}{' '}
                          {!hasOffer && priceSummary.hasMultiplePrices && priceSummary.maxRetail > priceSummary.minRetail
                            ? `${priceSummary.minRetail.toFixed(0)}–${priceSummary.maxRetail.toFixed(0)}`
                            : (discountedPrice || 0).toFixed(2)}
                        </span>
                        <span className="text-[10px] text-slate-500">/{fabric.unit ? fabric.unit.slice(0, -1) : 'm'}</span>
                        {hasOffer && (
                          <span className="text-[10px] font-mono text-slate-400 line-through ml-1">
                            {currency} {Number(fabric.retailPrice || 0).toFixed(2)}
                          </span>
                        )}
                      </div>
                      {totalVariantCount > 0 ? (
                        <span className="text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded font-semibold shrink-0">
                          {totalVariantCount} Specs
                        </span>
                      ) : (
                        <span className="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-bold shrink-0">
                          GSM {fabric.gsm}
                        </span>
                      )}
                    </div>
                  )}

                  {web.showStockBadges && (
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Total Stock:</span>
                      <span className={`font-mono font-bold tabular-nums ${totalStock > 0 ? 'text-emerald-700' : 'text-rose-500'}`}>
                        {totalStock > 0
                          ? fabric.unit === 'pieces'
                            ? `${Math.round(totalStock)} ${Math.round(totalStock) === 1 ? 'piece' : 'pieces'} in stock`
                            : `${(totalStock || 0).toFixed(0)}m in stock`
                          : 'Out of stock'}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => openFabricModal(fabric)}
                      className="flex-1 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded text-xs transition-colors flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Building2 className="w-3 h-3 text-slate-500" />
                      <span>Stores</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setChatFabric(fabric);
                        if (sessionIdRef.current) {
                          trackStorefrontProductView({
                            sessionId: sessionIdRef.current,
                            fabric,
                            isNewView: true,
                            isInquiry: true,
                          });
                        }
                      }}
                      className="p-1.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors flex items-center justify-center cursor-pointer"
                      title="Chat directly with Branch Cashier about this fabric"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>

                    {web.enableWhatsAppInquiries && (
                      <button
                        onClick={() => {
                          if (sessionIdRef.current) {
                            trackStorefrontProductView({
                              sessionId: sessionIdRef.current,
                              fabric,
                              isNewView: true,
                              isInquiry: true,
                            });
                          }
                          const contactNum = primaryPhone?.phoneNumber || web.socialWhatsAppNumber || storeSettings.phone || '';
                          const text = `Hello! I would like to inquire about this product:\n🧵 *${fabric.name}* (Code: ${fabric.code})\nColor: ${fabric.color}\nPrice: ${currency} ${(discountedPrice || 0).toFixed(2)}/meter\nIs this available for delivery or pickup?`;
                          sendWhatsAppNotification(
                            'Website Customer',
                            contactNum,
                            'quote_inquiry',
                            text,
                            fabric.code,
                            true
                          );
                        }}
                        className="flex-1 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                        title="Order / Inquire on WhatsApp"
                      >
                        <Share2 className="w-3 h-3" />
                        <span>{web.whatsAppButtonText || 'Inquire'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* MODAL: PRODUCT IMAGE PREVIEW & STORE AVAILABILITY */}
      {selectedFabricForModal && (() => {
        const previewImageSrc = safeImageSrc(selectedFabricForModal.featuredImage);
        const modalHasOffer = Boolean(selectedFabricForModal.isOfferItem && selectedFabricForModal.offerDiscountPercent);
        const modalEffectivePrice = modalHasOffer
          ? selectedFabricForModal.retailPrice * (1 - selectedFabricForModal.offerDiscountPercent! / 100)
          : selectedFabricForModal.retailPrice;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
            onClick={closeFabricModal}
          >
            <div
              className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Product Image Preview Hero */}
              <div
                className={`relative h-64 sm:h-72 w-full bg-slate-100 overflow-hidden shrink-0 ${previewImageSrc ? 'cursor-zoom-in group' : ''}`}
                onClick={() => {
                  if (previewImageSrc) {
                    setLightboxProduct(selectedFabricForModal);
                  }
                }}
              >
                {previewImageSrc ? (
                  <img
                    src={previewImageSrc}
                    alt={selectedFabricForModal.name}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400 gap-2">
                    <Sparkles className="w-10 h-10 opacity-40" />
                    <span className="text-xs font-medium text-slate-500">No photo uploaded for this fabric</span>
                  </div>
                )}

                <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/70 via-slate-950/20 to-transparent pointer-events-none" />

                {/* Top Left Badges */}
                <div className="absolute top-3 left-3 flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 bg-slate-900/80 backdrop-blur-xs text-white text-[11px] font-bold rounded-md">
                    {selectedFabricForModal.category}
                  </span>
                  {modalHasOffer && web.showDiscountBadges && (
                    <span className="px-2 py-0.5 bg-rose-600 text-white text-[11px] font-black rounded-md shadow-xs flex items-center gap-1">
                      <Tag className="w-3 h-3" />
                      {selectedFabricForModal.offerDiscountPercent}% OFF
                    </span>
                  )}
                </div>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeFabricModal();
                  }}
                  aria-label="Close product preview"
                  className="absolute top-3 right-3 w-8 h-8 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white flex items-center justify-center transition-colors cursor-pointer shadow-sm"
                >
                  <X className="w-4 h-4" />
                </button>

                {/* Bottom Bar: Specs & Full-Screen Zoom Button */}
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 text-white">
                  <div className="flex items-center gap-2 bg-slate-950/75 backdrop-blur-xs px-2.5 py-1 rounded-lg text-[11px]">
                    <span
                      className="w-3 h-3 rounded-full border border-white shrink-0"
                      style={{ backgroundColor: selectedFabricForModal.colorHex }}
                    />
                    <span className="font-semibold">{selectedFabricForModal.color}</span>
                    <span className="text-slate-300 font-mono">· {selectedFabricForModal.widthInches}" Width</span>
                    <span className="text-slate-300 font-mono">· GSM {selectedFabricForModal.gsm}</span>
                  </div>

                  {previewImageSrc && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLightboxProduct(selectedFabricForModal);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/95 hover:bg-white text-slate-900 text-[11px] font-bold flex items-center gap-1 shadow-md transition-all cursor-pointer shrink-0"
                    >
                      <ZoomIn className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Zoom</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable Details & Branch Availability */}
              <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
                {modalBarcodeSiblings.length > 1 && (
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      Products Under Same Barcode ({modalBarcodeSiblings.length})
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      {modalBarcodeSiblings.map((sib) => {
                        const isActiveSib = sib.id === selectedFabricForModal.id;
                        return (
                          <button
                            key={sib.id}
                            type="button"
                            onClick={() => openFabricModal(sib)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs shrink-0 cursor-pointer transition-colors ${
                              isActiveSib
                                ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                                : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
                              style={{ backgroundColor: sib.colorHex }}
                            />
                            <span>{sib.name}</span>
                            <span className={`font-mono text-[10px] ${isActiveSib ? 'text-slate-300' : 'text-slate-500'}`}>
                              · {currency}{Number(sib.retailPrice || 0).toFixed(0)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-black text-slate-900 text-base leading-snug">
                        {selectedFabricForModal.name}
                      </h3>
                      <span className="text-[11px] font-mono font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                        {selectedFabricForModal.code}
                      </span>
                    </div>
                    {selectedFabricForModal.description && (
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {selectedFabricForModal.description}
                      </p>
                    )}
                  </div>

                  {web.showPricePerMeter && (
                    <div className="text-right shrink-0">
                      <div className="text-base font-black font-mono text-slate-900 tabular-nums">
                        {currency} {(modalEffectivePrice || 0).toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        per {selectedFabricForModal.unit ? selectedFabricForModal.unit.slice(0, -1) : 'meter'}
                      </div>
                      {modalHasOffer && (
                        <div className="text-[11px] font-mono text-slate-400 line-through tabular-nums">
                          {currency} {Number(selectedFabricForModal.retailPrice || 0).toFixed(2)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {((selectedFabricForModal.variants && selectedFabricForModal.variants.length > 0) ||
                  (selectedFabricForModal.barcodePriceVariants && selectedFabricForModal.barcodePriceVariants.length > 0)) && (
                  <div className="space-y-2 border-b border-slate-100 pb-3">
                    {selectedFabricForModal.barcodePriceVariants &&
                      selectedFabricForModal.barcodePriceVariants.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Available Price Options
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {selectedFabricForModal.barcodePriceVariants.map((bp) => (
                              <span
                                key={bp.id}
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono tabular-nums"
                              >
                                <span className="font-sans font-semibold text-slate-700">{bp.label}:</span>
                                <span className="font-bold text-slate-900">
                                  {currency}{Number(bp.retailPrice || 0).toFixed(2)}
                                </span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    {selectedFabricForModal.variants && selectedFabricForModal.variants.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Color &amp; Size Options ({selectedFabricForModal.variants.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedFabricForModal.variants.map((v) => (
                            <span
                              key={v.id}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                style={{ backgroundColor: v.colorHex || selectedFabricForModal.colorHex }}
                              />
                              <span className="font-semibold text-slate-800">{v.color}</span>
                              <span className="font-mono text-[10.5px] text-slate-500">{v.size}</span>
                              {web.showPricePerMeter && (
                                <span className="font-mono font-bold text-slate-900 tabular-nums">
                                  {currency}{Number(v.retailPrice ?? selectedFabricForModal.retailPrice ?? 0).toFixed(0)}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Store &amp; Showroom Availability
                  </div>
                  {locations.map((loc) => {
                    const stock = selectedFabricForModal.stockByLocation?.[loc.id] || 0;
                    const inStock = selectedFabricForModal.stockByLocation
                      ? stock > 0
                      : Boolean((selectedFabricForModal as any).inStock);

                    return (
                      <div
                        key={loc.id}
                        className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900 text-xs">{loc.name}</div>
                          <div className="text-[10px] text-slate-500 truncate max-w-[200px]">{loc.address}</div>
                        </div>

                        <div className="text-right">
                          <span className={`font-bold font-mono text-xs ${inStock ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {selectedFabricForModal.unit === 'pieces'
                              ? `${Math.round(stock || 0)} pcs`
                              : `${(stock || 0).toFixed(1)}m`}
                          </span>
                          <span className={`text-[10px] block font-bold ${inStock ? 'text-emerald-600' : 'text-rose-500'}`}>
                            {inStock ? 'In Stock' : 'Out of Stock'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-1 space-y-2">
                  {/* Direct Storefront Checkout / Reservation */}
                  {confirmedOrderRef ? (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Order Confirmed: {confirmedOrderRef.orderNumber}</span>
                      </div>
                      <p className="text-[11px] text-emerald-800">
                        Total: <span className="font-mono font-bold">{currency} {confirmedOrderRef.total.toFixed(2)}</span> — Stock reserved for pickup/dispatch at branch.
                      </p>
                    </div>
                  ) : showOrderCheckoutForm ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!orderCustName.trim() || !orderCustPhone.trim()) {
                          setOrderFormError('Please enter your name and phone number.');
                          return;
                        }
                        if (!orderQty || orderQty <= 0) {
                          setOrderFormError('Quantity must be greater than zero.');
                          return;
                        }
                        const branchId = orderBranchId || locations[0]?.id || 'loc_main';
                        const order = createStorefrontOrder({
                          customerName: orderCustName.trim(),
                          customerPhone: orderCustPhone.trim(),
                          deliveryAddress: orderCustAddress.trim() || undefined,
                          branchId,
                          paymentMethod: orderPaymentMethod,
                          items: [
                            {
                              fabric: selectedFabricForModal,
                              quantity: orderQty,
                              unitPrice: modalEffectivePrice,
                            },
                          ],
                        });
                        setConfirmedOrderRef({ orderNumber: order.orderNumber, total: order.grandTotal });
                        setShowOrderCheckoutForm(false);
                        setOrderFormError(null);
                      }}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 flex items-center gap-1.5">
                          <ShoppingBag className="w-3.5 h-3.5 text-indigo-600" />
                          Express Storefront Order
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowOrderCheckoutForm(false)}
                          className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      {orderFormError && (
                        <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 px-2 py-1 rounded">
                          {orderFormError}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          placeholder="Full Name *"
                          value={orderCustName}
                          onChange={(e) => setOrderCustName(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs focus:outline-none focus:border-indigo-500"
                        />
                        <input
                          type="tel"
                          required
                          placeholder="Phone / WhatsApp *"
                          value={orderCustPhone}
                          onChange={(e) => setOrderCustPhone(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                            Qty ({selectedFabricForModal.unit === 'pieces' ? 'pcs' : 'm'})
                          </label>
                          <input
                            type="number"
                            min={selectedFabricForModal.unit === 'pieces' ? '1' : '0.5'}
                            step={selectedFabricForModal.unit === 'pieces' ? '1' : '0.5'}
                            value={orderQty}
                            onChange={(e) => setOrderQty(parseFloat(e.target.value) || 0)}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Branch</label>
                          <select
                            value={orderBranchId}
                            onChange={(e) => setOrderBranchId(e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                          >
                            {locations.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Payment</label>
                          <select
                            value={orderPaymentMethod}
                            onChange={(e) => setOrderPaymentMethod(e.target.value as 'cash_on_delivery' | 'upi' | 'card')}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                          >
                            <option value="cash_on_delivery">COD / Pickup</option>
                            <option value="upi">UPI / QR</option>
                            <option value="card">Card</option>
                          </select>
                        </div>
                      </div>
                      <input
                        type="text"
                        placeholder="Delivery Address (optional for store pickup)"
                        value={orderCustAddress}
                        onChange={(e) => setOrderCustAddress(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="submit"
                        className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>
                          Place Order ({currency} {(Number(modalEffectivePrice || 0) * Math.max(0, orderQty)).toFixed(2)})
                        </span>
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowOrderCheckoutForm(true)}
                      className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Order Online / Reserve Branch Stock</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const current = selectedFabricForModal;
                      if (sessionIdRef.current) {
                        trackStorefrontProductView({
                          sessionId: sessionIdRef.current,
                          fabric: current,
                          isInquiry: true,
                        });
                      }
                      setChatFabric(current);
                      closeFabricModal();
                    }}
                    className="w-full py-2.5 bg-gradient-to-r from-indigo-600 via-indigo-700 to-indigo-800 hover:from-indigo-700 hover:to-indigo-900 text-white font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-indigo-200" />
                    <span>Chat with Branch Cashier (Live Stock & Cutting)</span>
                  </button>

                  {web.enableWhatsAppInquiries && (
                    <button
                      type="button"
                      onClick={() => {
                        if (sessionIdRef.current) {
                          trackStorefrontProductView({
                            sessionId: sessionIdRef.current,
                            fabric: selectedFabricForModal,
                            isInquiry: true,
                          });
                        }
                        const contactNum = primaryPhone?.phoneNumber || web.socialWhatsAppNumber || storeSettings.phone || '';
                        const text = `Hello! I would like to inquire about store availability for:\n🧵 *${selectedFabricForModal.name}* (${selectedFabricForModal.code})\nCould you check stock at the branch? Thank you!`;
                        sendWhatsAppNotification(
                          'Website Customer',
                          contactNum,
                          'quote_inquiry',
                          text,
                          selectedFabricForModal.code,
                          true
                        );
                      }}
                      className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Contact via WhatsApp</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* FULL-SCREEN PRODUCT IMAGE LIGHTBOX */}
      {lightboxProduct && safeImageSrc(lightboxProduct.featuredImage) && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fadeIn"
          onClick={() => setLightboxProduct(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxProduct(null)}
            aria-label="Close image zoom"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div
            className="max-w-4xl w-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={safeImageSrc(lightboxProduct.featuredImage)}
              alt={lightboxProduct.name}
              className="max-h-[80vh] max-w-full w-auto object-contain rounded-xl shadow-2xl border border-white/10 bg-slate-900"
              referrerPolicy="no-referrer"
            />
            <div className="bg-slate-900/90 border border-white/10 text-white px-4 py-2 rounded-xl flex items-center justify-between gap-4 max-w-2xl w-full text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-3 h-3 rounded-full border border-white shrink-0"
                  style={{ backgroundColor: lightboxProduct.colorHex }}
                />
                <span className="font-bold truncate">{lightboxProduct.name}</span>
                <span className="text-slate-400 font-mono shrink-0">({lightboxProduct.code})</span>
              </div>
              {web.showPricePerMeter && (
                <span className="font-mono font-bold text-emerald-400 shrink-0">
                  {currency}{' '}
                  {(
                    lightboxProduct.isOfferItem && lightboxProduct.offerDiscountPercent
                      ? lightboxProduct.retailPrice * (1 - lightboxProduct.offerDiscountPercent / 100)
                      : lightboxProduct.retailPrice
                  ).toFixed(2)}
                  /{lightboxProduct.unit ? lightboxProduct.unit.slice(0, -1) : 'm'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
      </div>

      {/* HAPPY CUSTOMERS SHOWCASE */}
      {isLandingPage && web.happyCustomersEnabled !== false && happyCustomersList.length > 0 && (
        <section
          id="happy-customers"
          className="py-12 px-4 sm:px-6 border-t border-slate-200/80 bg-gradient-to-b from-slate-50/60 via-white to-slate-50/40 relative overflow-hidden transition-colors"
        >
          {/* Subtle decorative background pattern */}
          <div className="absolute inset-0 bg-[radial-gradient(#6366f1_1px,transparent_1px)] [background-size:24px_24px] opacity-5 pointer-events-none" />

          <div className="max-w-7xl mx-auto relative z-10 space-y-8">
            {/* Section Header */}
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/60 text-xs font-bold shadow-2xs">
                <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                <span>{web.happyCustomersBadgeText || 'Real Patron Stories'}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                {web.happyCustomersTitle || 'Our Happy Customers'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                {web.happyCustomersSubtitle || 'From bespoke bridal sarees to tailored kurtas and festive lehengas, see how our patrons wear our handlooms.'}
              </p>
            </div>

            {/* Customers Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {happyCustomersList.map((story) => (
                <div
                  key={story.id}
                  onClick={() => setSelectedCustomerForModal(story)}
                  className="group bg-white rounded-2xl overflow-hidden border border-slate-200/80 hover:border-indigo-300 shadow-xs hover:shadow-xl transition-all duration-300 flex flex-col cursor-pointer"
                >
                  {/* Photo Container */}
                  <div className="relative aspect-4/3 w-full bg-slate-100 overflow-hidden">
                    {safeImageSrc(story.imageUrl) ? (
                      <img
                        src={safeImageSrc(story.imageUrl)}
                        alt={story.customerName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-slate-200 text-slate-400">
                        <Camera className="w-8 h-8 opacity-50" />
                      </div>
                    )}
                    
                    {/* Dark gradient vignette at bottom of photo */}
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition-opacity" />

                    {/* Top Badges */}
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                      {story.isFeatured ? (
                        <span className="px-2.5 py-1 rounded-full bg-rose-600/90 backdrop-blur-xs text-white text-[10px] font-bold shadow-xs flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-amber-300" />
                          <span>Featured Look</span>
                        </span>
                      ) : (
                        <span />
                      )}
                      {story.outfitType && (
                        <span className="px-2.5 py-1 rounded-full bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-semibold shadow-xs">
                          {story.outfitType}
                        </span>
                      )}
                    </div>

                    {/* Hover Click Hint */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-slate-950/30 backdrop-blur-2xs">
                      <span className="px-3.5 py-1.5 rounded-full bg-white text-slate-900 text-xs font-bold shadow-lg flex items-center gap-1.5 transform translate-y-2 group-hover:translate-y-0 transition-transform">
                        <Camera className="w-3.5 h-3.5 text-indigo-600" />
                        <span>View Photo & Story</span>
                      </span>
                    </div>

                    {/* Bottom overlay: Name and Branch */}
                    <div className="absolute bottom-2.5 left-3 right-3 text-white pointer-events-none">
                      <div className="font-bold text-sm drop-shadow-sm flex items-center justify-between">
                        <span>{story.customerName}</span>
                        {web.happyCustomersShowBranch !== false && story.branchOrCity && (
                          <span className="text-[10px] font-medium opacity-90 flex items-center gap-1 bg-black/40 px-2 py-0.5 rounded-md backdrop-blur-xs">
                            <MapPin className="w-2.5 h-2.5 text-rose-300" />
                            <span>{story.branchOrCity}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Body: Ratings & Quote */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      {/* Star Rating */}
                      {web.happyCustomersShowRating !== false && (
                        <div className="flex items-center gap-1 mb-2">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-3.5 h-3.5 ${
                                star <= story.rating
                                  ? 'text-amber-400 fill-amber-400'
                                  : 'text-slate-200 fill-slate-200'
                              }`}
                            />
                          ))}
                          <span className="text-[11px] font-bold text-slate-700 ml-1">
                            {story.rating}.0
                          </span>
                          {story.date && (
                            <span className="text-[10px] text-slate-400 ml-auto font-mono">
                              {story.date}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Testimonial Quote */}
                      <p className="text-xs text-slate-600 italic leading-relaxed line-clamp-3">
                        <Quote className="w-3.5 h-3.5 text-indigo-400 inline mr-1 opacity-70" />
                        {story.quote}
                      </p>
                    </div>

                    {/* Card Footer Actions */}
                    {web.happyCustomersEnableWhatsAppShare !== false && (
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-indigo-600 group-hover:text-indigo-700 flex items-center gap-1">
                          <span>See look details</span>
                          <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const contactNum = primaryPhone?.phoneNumber || web.socialWhatsAppNumber || storeSettings.phone || '';
                            const text = `Hello! I loved the look of *${story.customerName}* wearing *${story.outfitType}* (${story.branchOrCity || 'Showroom'}) on your website Happy Customers gallery. Do you have similar fabrics or colors available in stock? Thank you!`;
                            sendWhatsAppNotification('Website Visitor', contactNum, 'quote_inquiry', text, undefined, true);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold border border-emerald-200 flex items-center gap-1 transition-colors cursor-pointer"
                          title="Ask showroom about fabrics for this look"
                        >
                          <Share2 className="w-3 h-3 text-emerald-600" />
                          <span>Inquire</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* "Wearing our fabric? Share your picture" Banner */}
            <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white rounded-2xl p-5 sm:p-6 shadow-md border border-indigo-800/40 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4 text-center sm:text-left">
                <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
                  <Camera className="w-6 h-6 text-indigo-300" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center justify-center sm:justify-start gap-1.5">
                    <span>Wearing our fabric or wedding weave?</span>
                    <Sparkles className="w-4 h-4 text-amber-300" />
                  </h3>
                  <p className="text-xs text-indigo-200/80 mt-0.5 max-w-xl">
                    Share your outfit picture with our showroom team on WhatsApp to get featured in our official Happy Customers gallery!
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const contactNum = primaryPhone?.phoneNumber || web.socialWhatsAppNumber || storeSettings.phone || '';
                  const text = `Hello! I would love to share my photo wearing your fabric to be featured in your Happy Customers gallery!\n\nCustomer Name: \nOutfit / Fabric: \nShowroom Branch: \nMy Review / Occasion: `;
                  sendWhatsAppNotification('Happy Customer', contactNum, 'quote_inquiry', text, undefined, true);
                }}
                className="w-full sm:w-auto px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer hover:shadow-emerald-500/20"
              >
                <Share2 className="w-4 h-4" />
                <span>Share Your Look via WhatsApp</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* HAPPY CUSTOMER LIGHTBOX & STORY MODAL */}
      {selectedCustomerForModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs animate-fadeIn"
          onClick={() => setSelectedCustomerForModal(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200 animate-scaleUp relative flex flex-col md:flex-row max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={() => setSelectedCustomerForModal(null)}
              className="absolute top-3 right-3 z-20 w-8 h-8 rounded-full bg-slate-900/60 hover:bg-slate-900 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Left Photo */}
            <div className="md:w-1/2 bg-slate-950 relative flex items-center justify-center overflow-hidden min-h-[260px] md:min-h-[420px]">
              {safeImageSrc(selectedCustomerForModal.imageUrl) ? (
                <img
                  src={safeImageSrc(selectedCustomerForModal.imageUrl)}
                  alt={selectedCustomerForModal.customerName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-500">
                  <Camera className="w-10 h-10 opacity-40" />
                </div>
              )}
              {selectedCustomerForModal.isFeatured && (
                <div className="absolute top-3 left-3">
                  <span className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[10px] font-bold shadow-md flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    <span>Featured Look</span>
                  </span>
                </div>
              )}
            </div>

            {/* Right Story & Details */}
            <div className="md:w-1/2 p-6 flex flex-col justify-between overflow-y-auto space-y-4">
              <div className="space-y-3">
                <div className="space-y-1">
                  <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 inline-block">
                    {selectedCustomerForModal.outfitType}
                  </span>
                  <h3 className="text-xl font-black text-slate-900">
                    {selectedCustomerForModal.customerName}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    {selectedCustomerForModal.branchOrCity && (
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{selectedCustomerForModal.branchOrCity}</span>
                      </span>
                    )}
                    {selectedCustomerForModal.date && (
                      <>
                        <span>•</span>
                        <span>{selectedCustomerForModal.date}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Rating */}
                {web.happyCustomersShowRating !== false && (
                  <div className="flex items-center gap-1 py-1 border-y border-slate-100">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-4 h-4 ${
                          s <= selectedCustomerForModal.rating
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-200 fill-slate-200'
                        }`}
                      />
                    ))}
                    <span className="text-xs font-bold text-slate-700 ml-1">
                      {selectedCustomerForModal.rating}.0 / 5.0
                    </span>
                  </div>
                )}

                {/* Quote */}
                <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-100">
                  <Quote className="w-5 h-5 text-indigo-400 mb-1 opacity-70" />
                  <p className="text-xs text-slate-700 leading-relaxed italic">
                    "{selectedCustomerForModal.quote}"
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    const contactNum = primaryPhone?.phoneNumber || web.socialWhatsAppNumber || storeSettings.phone || '';
                    const text = `Hello! I am inquiring about *${selectedCustomerForModal.customerName}*'s outfit style:\n👗 *${selectedCustomerForModal.outfitType}* (${selectedCustomerForModal.branchOrCity || 'Showroom'}).\nCan you recommend matching fabrics, silks, or unstitched sets currently in stock? Thank you!`;
                    sendWhatsAppNotification('Website Visitor', contactNum, 'quote_inquiry', text, undefined, true);
                  }}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Inquire for Similar Fabrics on WhatsApp</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedCustomerForModal(null)}
                  className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LANDING PAGE FOOTER */}
      {isLandingPage && (
        <footer
          className="border-t border-slate-200 mt-12 text-slate-600 text-xs transition-colors"
          style={{
            backgroundColor: web.footerBgColor || '#ffffff',
            color: web.footerTextColor || undefined,
          }}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Column 1: Brand Info, About & Direct Contact */}
            <div className="space-y-3">
              <span
                className="font-bold text-slate-900 text-sm block"
                style={getOrgNameFontCssStyle(storeSettings, { includeSize: false })}
              >
                {web.footerBrandTitle || web.headerTitle || storeSettings.businessName || 'Takkufy Textiles'}
              </span>
              <p className="text-slate-500 text-[11px] leading-relaxed">
                {web.footerAboutText || storeSettings.tagline || 'Wholesale & retail textiles, pure weaves, silks, linens and bespoke tailoring.'}
              </p>
              
              <div className="space-y-1.5 text-[11px] text-slate-500 pt-1">
                {(web.footerAddress || storeSettings.address) && (
                  <div className="flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                    <span>{web.footerAddress || storeSettings.address}</span>
                  </div>
                )}
                {(web.footerPhone || storeSettings.phone) && (
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <a href={`tel:${web.footerPhone || storeSettings.phone}`} className="font-mono font-bold hover:underline">
                      {web.footerPhone || storeSettings.phone}
                    </a>
                  </div>
                )}
                {(web.footerEmail || storeSettings.email) && (
                  <div className="flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <a href={`mailto:${web.footerEmail || storeSettings.email}`} className="hover:underline">
                      {web.footerEmail || storeSettings.email}
                    </a>
                  </div>
                )}
                <div className="text-[10px] text-slate-400">
                  {web.footerTaxRegistrationNote || `Tax ID / Business Reg: ${storeSettings.taxNumber || storeSettings.gstinTaxId || 'Available upon request'}`}
                </div>
              </div>

              {/* Social & WhatsApp Direct Links */}
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                {(web.socialWhatsAppNumber || primaryPhone?.phoneNumber) && (
                  <a
                    href={`https://wa.me/${(web.socialWhatsAppNumber || primaryPhone?.phoneNumber || '').replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-bold transition-colors"
                  >
                    <Share2 className="w-3 h-3" />
                    <span>WhatsApp</span>
                  </a>
                )}
                {web.socialInstagramUrl && (
                  <a
                    href={web.socialInstagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-50 text-pink-700 hover:bg-pink-100 border border-pink-200 text-[11px] font-bold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Instagram</span>
                  </a>
                )}
                {web.socialFacebookUrl && (
                  <a
                    href={web.socialFacebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Facebook</span>
                  </a>
                )}
                {web.socialTwitterUrl && (
                  <a
                    href={web.socialTwitterUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>X / Twitter</span>
                  </a>
                )}
                {web.socialYoutubeUrl && (
                  <a
                    href={web.socialYoutubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 text-[11px] font-bold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>YouTube</span>
                  </a>
                )}
              </div>
            </div>

            {/* Column 2: Showroom Branches & Helplines (Customizable title and display) */}
            {web.footerShowBranches !== false ? (
              <div className="space-y-2">
                <span className="font-bold text-slate-900 text-xs block uppercase tracking-wider">
                  {web.footerBranchesTitle || 'Showroom Branches & Helplines'}
                </span>
                <ul className="space-y-2 text-[11px] text-slate-600">
                  {locations.map((loc) => {
                    const branchContacts = phoneContacts.filter(
                      (p) => p.branchId === loc.id || p.branchName.toLowerCase() === loc.name.toLowerCase()
                    );
                    const phoneToShow = branchContacts[0]?.phoneNumber || loc.phone;
                    return (
                      <li key={loc.id} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                          <div className="w-full">
                            <strong className="text-slate-900">{loc.name}</strong>
                            <div className="text-slate-500 text-[10px]">{loc.address}</div>
                            {phoneToShow && (
                              <div className="mt-1 flex items-center gap-2 text-[10px] flex-wrap">
                                <a
                                  href={`tel:${phoneToShow}`}
                                  className="font-mono font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                                >
                                  <Phone className="w-2.5 h-2.5 text-emerald-600" />
                                  <span>{phoneToShow}</span>
                                </a>
                                {branchContacts[0]?.label && (
                                  <span className="text-slate-400">({branchContacts[0].label})</span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="space-y-2">
                <span className="font-bold text-slate-900 text-xs block uppercase tracking-wider">
                  {web.footerBranchesTitle || 'Customer Support & Inquiries'}
                </span>
                <p className="text-slate-500 text-[11px] leading-relaxed">
                  {web.footerAboutText || 'Visit any of our authorized showrooms or call our central customer desk for personalized fabric consultations.'}
                </p>
              </div>
            )}

            {/* Column 3: Staff Login or Working Hours Desk */}
            {web.showStaffLoginButton && web.showFooterStaffLogin !== false ? (
              <div className="space-y-2">
                <span className="font-bold text-slate-900 text-xs block uppercase tracking-wider">
                  {web.footerStaffLoginTitle || 'Employee & System Access'}
                </span>
                <p className="text-slate-500 text-[11px]">
                  {web.footerStaffLoginSubtitle || 'Are you a cashier, accountant, or inventory manager?'}
                </p>
                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (onNavigateToTerminal) {
                        onNavigateToTerminal();
                      } else {
                        window.location.hash = "#/terminal";
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition-all cursor-pointer text-xs shadow-md"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    <span>Open POS & ERP Terminal</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (onNavigateToLogin) {
                        onNavigateToLogin();
                      } else {
                        window.location.hash = "#/login";
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-200 transition-colors cursor-pointer text-xs"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Go to Staff Login (/login)</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {web.footerWorkingHours && (
                  <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                    <span className="font-semibold block text-slate-700">{web.footerWorkingHoursTitle || 'Showroom Hours'}:</span>
                    <span className="whitespace-pre-line text-[10px]">{web.footerWorkingHours}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <span className="font-bold text-slate-900 text-xs block uppercase tracking-wider">
                  {web.footerWorkingHoursTitle || 'Customer Desk & Working Hours'}
                </span>
                <p className="text-slate-500 text-[11px] leading-relaxed whitespace-pre-line">
                  {web.footerWorkingHours || 'Monday – Saturday: 9:30 AM – 8:30 PM\nSunday: 10:00 AM – 7:00 PM'}
                </p>
                <div className="text-[11px] text-slate-500 flex items-center gap-1.5 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{web.footerServicesNote || 'Wholesale bulk cutting & custom tailoring available on site.'}</span>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 py-3 px-4 text-center text-slate-400 text-[10px] flex flex-col sm:flex-row items-center justify-between max-w-7xl mx-auto gap-2">
            <span>
              {web.footerCopyrightText || `© ${new Date().getFullYear()} ${web.headerTitle || storeSettings.businessName || 'Takkufy Textiles'}. All rights reserved.`}
            </span>
            {web.footerBottomNote && (
              <span className="text-slate-500 font-medium">{web.footerBottomNote}</span>
            )}
          </div>
        </footer>
      )}

      {/* Floating Website-to-Branch-Cashier Chat Widget */}
      <WebsiteCashierChatWidget
        initialFabric={chatFabric}
        onClearInitialFabric={() => setChatFabric(null)}
      />
    </div>
  );
};
