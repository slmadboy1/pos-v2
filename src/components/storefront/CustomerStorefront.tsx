import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, BranchPhoneContact } from '../../types';
import { DEFAULT_WEB_CUSTOMIZER } from '../../data/initialData';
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
  Mail,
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
  const { locations, fabrics, sendWhatsAppNotification, storeSettings, isAuthenticated, currentUser } = useApp();
  const web = storeSettings.webCustomizer || DEFAULT_WEB_CUSTOMIZER;
  const currency = storeSettings.currencySymbol || 'Rs';

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [onlyOffers, setOnlyOffers] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFabricForModal, setSelectedFabricForModal] = useState<FabricItem | null>(null);
  const [chatFabric, setChatFabric] = useState<FabricItem | null>(null);
  const [showBranchPhonesDropdown, setShowBranchPhonesDropdown] = useState(false);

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

  const categories = ['All', 'Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Georgette', 'Velvet', 'Denim'];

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
                const websiteLogo = web.websiteLogoUrl || storeSettings.websiteLogoUrl || storeSettings.dashboardLogoUrl;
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
                <span className="text-lg sm:text-xl font-black tracking-tight text-slate-900 block leading-tight">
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
              onClick={() => setOnlyOffers(true)}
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
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold border border-slate-200">
                {filteredFabrics.length} Available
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
              onClick={() => setOnlyOffers(!onlyOffers)}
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
              onClick={() => setSelectedCategory(cat)}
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

      {/* Product Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
        {filteredFabrics.map((fabric) => {
          const hasOffer = fabric.isOfferItem && fabric.offerDiscountPercent;
          const discountedPrice = hasOffer ? fabric.retailPrice * (1 - fabric.offerDiscountPercent! / 100) : fabric.retailPrice;

          // Calculate total stock across all branches
          const totalStock = (Object.values(fabric.stockByLocation) as number[]).reduce(
            (acc, val) => acc + Number(val || 0),
            0
          );

          return (
            <div
              key={fabric.id}
              className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs hover:border-slate-300 hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div className="relative h-44 w-full bg-slate-100 overflow-hidden">
                <img
                  src={fabric.featuredImage}
                  alt={fabric.name}
                  className="w-full h-full object-cover hover:scale-105 transition-transform duration-300"
                  referrerPolicy="no-referrer"
                />

                {/* Offer Tag */}
                {hasOffer && web.showDiscountBadges && (
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 bg-rose-600 text-white text-[10px] font-black rounded shadow-xs flex items-center gap-1">
                    <Tag className="w-2.5 h-2.5" />
                    {fabric.offerDiscountPercent}% OFF
                  </div>
                )}

                <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-bold rounded">
                  {fabric.category}
                </div>

                <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between text-white text-[11px] bg-slate-950/75 backdrop-blur-xs px-2 py-0.5 rounded">
                  <div className="flex items-center gap-1.5 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white shrink-0"
                      style={{ backgroundColor: fabric.colorHex }}
                    />
                    <span className="truncate text-[10px] font-medium">{fabric.color}</span>
                  </div>
                  <span className="text-[10px] text-slate-300 font-mono shrink-0">{fabric.widthInches}" Width</span>
                </div>
              </div>

              <div className="p-2.5 space-y-2 flex-1 flex flex-col justify-between text-xs">
                <div>
                  <div className="flex items-baseline justify-between gap-1">
                    <h3 className="font-bold text-slate-900 text-xs line-clamp-1">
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
                    <div className="flex items-baseline justify-between">
                      <div>
                        <span className="text-sm font-bold font-mono text-slate-900">
                          {currency} {(discountedPrice || 0).toFixed(2)}
                        </span>
                        <span className="text-[10px] text-slate-500">/{fabric.unit ? fabric.unit.slice(0, -1) : 'm'}</span>
                        {hasOffer && (
                          <span className="text-[10px] font-mono text-slate-400 line-through ml-1">
                            {currency} {Number(fabric.retailPrice || 0).toFixed(2)}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-bold">
                        GSM {fabric.gsm}
                      </span>
                    </div>
                  )}

                  {web.showStockBadges && (
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Total Stock:</span>
                      <span className={`font-mono font-bold ${totalStock > 0 ? 'text-emerald-700' : 'text-rose-500'}`}>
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
                      onClick={() => setSelectedFabricForModal(fabric)}
                      className="flex-1 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded text-xs transition-colors flex items-center justify-center gap-1"
                    >
                      <Building2 className="w-3 h-3 text-slate-500" />
                      <span>Stores</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setChatFabric(fabric)}
                      className="p-1.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors flex items-center justify-center cursor-pointer"
                      title="Chat directly with Branch Cashier about this fabric"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>

                    {web.enableWhatsAppInquiries && (
                      <button
                        onClick={() => {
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
                        className="flex-1 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center justify-center gap-1 shadow-xs"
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

      {/* MODAL: BRANCH STORE AVAILABILITY */}
      {selectedFabricForModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-sm w-full p-4 shadow-lg border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">{selectedFabricForModal.name}</h3>
                <p className="text-[11px] text-slate-500">Store Availability</p>
              </div>
              <button
                onClick={() => setSelectedFabricForModal(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1.5">
              {locations.map((loc) => {
                const stock = selectedFabricForModal.stockByLocation[loc.id] || 0;
                const inStock = stock > 0;

                return (
                  <div
                    key={loc.id}
                    className="p-2 rounded border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900 text-xs">{loc.name}</div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[160px]">{loc.address}</div>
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

            <div className="pt-1 space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setChatFabric(selectedFabricForModal);
                  setSelectedFabricForModal(null);
                }}
                className="w-full py-2 bg-gradient-to-r from-indigo-600 via-indigo-700 to-indigo-800 hover:from-indigo-700 hover:to-indigo-900 text-white font-bold rounded text-xs transition-all flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-indigo-200" />
                <span>Chat with Branch Cashier (Live Stock & Cutting)</span>
              </button>

              <button
                onClick={() => {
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
                className="w-full py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Contact via WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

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
              <span className="font-bold text-slate-900 text-sm block">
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
