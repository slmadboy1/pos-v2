import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { DEFAULT_WEB_CUSTOMIZER } from '../../data/initialData';
import { WebCustomizerSettings, FabricItem } from '../../types';
import { safeImageSrc } from '../../utils/imageUtils';
import {
  filterWebOfferProductsForTerminal,
  getFabricBranchStock,
  getFabricTotalStock,
} from '../../utils/productInventoryUtils';
import {
  Globe,
  Tag,
  Megaphone,
  Sparkles,
  Save,
  CheckCircle2,
  X,
  Search,
  Percent,
  Clock,
  ExternalLink,
  ShieldCheck,
  Building2,
  Eye,
} from 'lucide-react';

interface PosWebOffersModalProps {
  onClose: () => void;
  onSavedToast?: (msg: string) => void;
}

export const PosWebOffersModal: React.FC<PosWebOffersModalProps> = ({ onClose, onSavedToast }) => {
  const {
    storeSettings,
    updateStoreSettings,
    fabrics,
    updateFabric,
    currentUser,
    checkPermission,
    operationalLocation,
    isGlobalLocation,
    locations,
  } = useApp();

  const isAuthorized =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'branch_admin' ||
    checkPermission('canSetWebOffersFromPos');

  const [activeSubTab, setActiveSubTab] = useState<'offers' | 'announcement' | 'products'>('offers');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [productSearch, setProductSearch] = useState('');

  // Local state initialized with current webCustomizer
  const [webSettings, setWebSettings] = useState<WebCustomizerSettings>(() => {
    return storeSettings.webCustomizer
      ? { ...DEFAULT_WEB_CUSTOMIZER, ...storeSettings.webCustomizer }
      : { ...DEFAULT_WEB_CUSTOMIZER };
  });

  const currency = storeSettings.currencySymbol || 'Rs';

  const handleSave = () => {
    updateStoreSettings({
      webCustomizer: webSettings,
    });
    setSaveSuccess(true);
    if (onSavedToast) {
      onSavedToast('Web announcement & offers published to storefront!');
    }
    setTimeout(() => {
      setSaveSuccess(false);
    }, 2500);
  };

  const handleToggleProductOffer = (fabric: FabricItem) => {
    const nextState = !fabric.isOfferItem;
    updateFabric(fabric.id, {
      isOfferItem: nextState,
      offerDiscountPercent: nextState ? (fabric.offerDiscountPercent || 15) : 0,
    });
  };

  const handleUpdateProductDiscount = (fabric: FabricItem, pct: number) => {
    updateFabric(fabric.id, {
      isOfferItem: pct > 0,
      offerDiscountPercent: pct,
    });
  };

  const isGlobalSuperAdmin = currentUser.role === 'super_admin' && isGlobalLocation;

  const scopedFabrics = filterWebOfferProductsForTerminal({
    fabrics,
    operationalLocationId: operationalLocation.id,
    isGlobalLocation,
    userRole: currentUser.role,
  });

  const filteredFabrics = scopedFabrics.filter(
    (f) =>
      f.name.toLowerCase().includes(productSearch.toLowerCase()) ||
      f.code.toLowerCase().includes(productSearch.toLowerCase()) ||
      f.category.toLowerCase().includes(productSearch.toLowerCase()) ||
      (f.barcode || '').toLowerCase().includes(productSearch.toLowerCase())
  );

  const offerFabricsCount = scopedFabrics.filter((f) => f.isOfferItem).length;

  if (!isAuthorized) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl border border-slate-200 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 mx-auto flex items-center justify-center font-bold">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h2 className="text-base font-black text-slate-900">Access Restricted</h2>
          <p className="text-xs text-slate-500">
            Setting web offers and announcements from POS terminal requires <strong>Super Admin</strong>,{' '}
            <strong>Branch Admin / Manager</strong> permissions, or authorization under User Roles Control Settings.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-bold hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-3xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 my-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-cyan-600 text-white flex items-center justify-center shadow-md shadow-cyan-600/20">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-black text-slate-900">POS ➔ Web Storefront Controller</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-100 text-cyan-800 border border-cyan-200">
                  LIVE SYNC
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Instantly control flash deals, promo announcements, and web showcase items from this POS terminal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('offers')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
              activeSubTab === 'offers'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Flash Deals Banner</span>
            {webSettings.offersBannerEnabled && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('announcement')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
              activeSubTab === 'announcement'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Top Marquee Notice</span>
            {webSettings.announcementBarEnabled && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('products')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
              activeSubTab === 'products'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Web Offer Products ({offerFabricsCount})</span>
          </button>
        </div>

        {/* Tab 1: Flash Deals Banner */}
        {activeSubTab === 'offers' && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div>
                <span className="font-bold text-slate-900 block">Show Flash Deals Banner on Web Page</span>
                <span className="text-slate-500 text-[11px]">
                  When active, a promotional deal banner is prominently showcased above the product gallery
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={webSettings.offersBannerEnabled}
                  onChange={(e) => setWebSettings({ ...webSettings, offersBannerEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Deal Headline Title</label>
                <input
                  type="text"
                  value={webSettings.offersBannerTitle}
                  onChange={(e) => setWebSettings({ ...webSettings, offersBannerTitle: e.target.value })}
                  placeholder="e.g. Weekend Flash Sale • Direct Mill Discounts"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-rose-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Offer Tag / Discount Badge</label>
                <input
                  type="text"
                  value={webSettings.offersDiscountTag}
                  onChange={(e) => setWebSettings({ ...webSettings, offersDiscountTag: e.target.value })}
                  placeholder="e.g. UP TO 30% OFF"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-rose-500 font-bold"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 block mb-1">Deal Subtitle / Instructions</label>
                <input
                  type="text"
                  value={webSettings.offersBannerSubtitle}
                  onChange={(e) => setWebSettings({ ...webSettings, offersBannerSubtitle: e.target.value })}
                  placeholder="e.g. Special promotional rates on premium silk bolts and pure linen weaves while stocks last."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-rose-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Expiry / Countdown Note</label>
                <input
                  type="text"
                  value={webSettings.offersExpiryNote}
                  onChange={(e) => setWebSettings({ ...webSettings, offersExpiryNote: e.target.value })}
                  placeholder="e.g. Ends Sunday at midnight"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-rose-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Banner Accent Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={webSettings.offersBgColor}
                    onChange={(e) => setWebSettings({ ...webSettings, offersBgColor: e.target.value })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={webSettings.offersBgColor}
                    onChange={(e) => setWebSettings({ ...webSettings, offersBgColor: e.target.value })}
                    className="w-24 px-2 py-1.5 font-mono text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Live Mini Preview */}
            <div className="p-3 bg-slate-100 rounded-xl border border-slate-200 space-y-1.5">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Live Storefront Banner Preview
              </span>
              <div
                className="p-3 rounded-lg text-white flex items-center justify-between"
                style={{ backgroundColor: webSettings.offersBgColor }}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-black text-xs">{webSettings.offersBannerTitle || 'Deal Title'}</span>
                    <span className="px-1.5 py-0.2 bg-white text-rose-800 rounded font-black text-[10px]">
                      {webSettings.offersDiscountTag}
                    </span>
                  </div>
                  <p className="text-[10px] opacity-90">{webSettings.offersBannerSubtitle}</p>
                </div>
                <div className="text-[10px] font-mono opacity-80 shrink-0">
                  {webSettings.offersExpiryNote}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Top Marquee Notice */}
        {activeSubTab === 'announcement' && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div>
                <span className="font-bold text-slate-900 block">Enable Top Announcement Bar</span>
                <span className="text-slate-500 text-[11px]">
                  Displays at the very top of the web page for high-priority news, festive holiday hours, or coupon codes
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={webSettings.announcementBarEnabled}
                  onChange={(e) => setWebSettings({ ...webSettings, announcementBarEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="font-bold text-slate-700 block mb-1">Marquee Text Message</label>
                <input
                  type="text"
                  value={webSettings.announcementText}
                  onChange={(e) => setWebSettings({ ...webSettings, announcementText: e.target.value })}
                  placeholder="e.g. 📢 Festive Season Special: Free Stitching Consultations on all Silk Weaves!"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-amber-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Clickable Action Text</label>
                <input
                  type="text"
                  value={webSettings.announcementLinkText}
                  onChange={(e) => setWebSettings({ ...webSettings, announcementLinkText: e.target.value })}
                  placeholder="e.g. View Offers"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-amber-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Link Target / Anchor</label>
                <input
                  type="text"
                  value={webSettings.announcementLinkUrl}
                  onChange={(e) => setWebSettings({ ...webSettings, announcementLinkUrl: e.target.value })}
                  placeholder="e.g. #offers or #catalog"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:border-amber-500 font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Background Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={webSettings.announcementBgColor}
                    onChange={(e) => setWebSettings({ ...webSettings, announcementBgColor: e.target.value })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={webSettings.announcementBgColor}
                    onChange={(e) => setWebSettings({ ...webSettings, announcementBgColor: e.target.value })}
                    className="w-24 px-2 py-1.5 font-mono text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Text Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={webSettings.announcementTextColor}
                    onChange={(e) => setWebSettings({ ...webSettings, announcementTextColor: e.target.value })}
                    className="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={webSettings.announcementTextColor}
                    onChange={(e) => setWebSettings({ ...webSettings, announcementTextColor: e.target.value })}
                    className="w-24 px-2 py-1.5 font-mono text-xs bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Live Preview */}
            <div className="p-3 bg-slate-100 rounded-xl border border-slate-200 space-y-1.5">
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                Live Announcement Bar Preview
              </span>
              <div
                className="py-2 px-3 text-center text-xs font-semibold rounded-lg flex items-center justify-center gap-2 shadow-2xs"
                style={{
                  backgroundColor: webSettings.announcementBgColor,
                  color: webSettings.announcementTextColor,
                }}
              >
                <Megaphone className="w-3.5 h-3.5 shrink-0 opacity-90" />
                <span>{webSettings.announcementText || 'Your announcement message goes here'}</span>
                {webSettings.announcementLinkText && (
                  <span className="underline font-bold ml-1 cursor-pointer">
                    {webSettings.announcementLinkText} ➔
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Quick Offer Products Toggle */}
        {activeSubTab === 'products' && (
          <div className="space-y-3 text-xs">
            <div
              className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                isGlobalSuperAdmin
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
                  : 'bg-cyan-50 border-cyan-200 text-cyan-950'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {isGlobalSuperAdmin ? (
                  <Globe className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                ) : (
                  <Building2 className="w-3.5 h-3.5 text-cyan-700 shrink-0" />
                )}
                <span>
                  {isGlobalSuperAdmin
                    ? `Global Branch Mode: Showing all ${scopedFabrics.length} products across all branches`
                    : `Branch Isolated (${operationalLocation.name}): Showing only ${scopedFabrics.length} products in stock at this branch`}
                </span>
              </div>
              <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-white/80 border border-current/20 shrink-0">
                {isGlobalSuperAdmin ? 'ALL BRANCHES' : operationalLocation.name}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Filter branch products by name, code, barcode, or category..."
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:bg-white focus:outline-hidden focus:border-indigo-500"
                />
              </div>
              <span className="text-slate-500 font-semibold tabular-nums">
                {offerFabricsCount} active web offer items
              </span>
            </div>

            <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
              {filteredFabrics.length === 0 ? (
                <div className="p-6 text-center text-slate-500 text-xs">
                  {productSearch.trim()
                    ? `No stocked products matched "${productSearch}" in ${isGlobalSuperAdmin ? 'any branch' : operationalLocation.name}.`
                    : `No in-stock products found in ${operationalLocation.name}.`}
                </div>
              ) : (
                filteredFabrics.map((fabric) => {
                  const isOffer = Boolean(fabric.isOfferItem);
                  const discount = fabric.offerDiscountPercent || 0;
                  const discountedPrice =
                    isOffer && discount > 0 ? fabric.retailPrice * (1 - discount / 100) : fabric.retailPrice;
                  const displayStock = isGlobalSuperAdmin
                    ? getFabricTotalStock(fabric, locations)
                    : getFabricBranchStock(fabric, operationalLocation.id);

                return (
                  <div
                    key={fabric.id}
                    className={`p-2.5 flex items-center justify-between gap-3 transition-colors ${
                      isOffer ? 'bg-rose-50/50 hover:bg-rose-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {safeImageSrc(fabric.featuredImage) ? (
                        <img
                          src={safeImageSrc(fabric.featuredImage)}
                          alt={fabric.name}
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center text-[10px] font-bold text-slate-400">
                          {fabric.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900">{fabric.name}</span>
                          <span className="font-mono text-[10px] text-slate-500">{fabric.code}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center flex-wrap gap-2 mt-0.5">
                          <span>{fabric.category}</span>
                          <span>•</span>
                          <span className="font-mono font-semibold text-cyan-800 bg-cyan-50 px-1.5 py-0.5 rounded border border-cyan-200">
                            {isGlobalSuperAdmin ? 'All Stock' : `${operationalLocation.name} Stock`}: {displayStock} {fabric.unit}
                          </span>
                          <span>•</span>
                          <span>
                            Regular: {currency} {fabric.retailPrice.toFixed(2)}
                          </span>
                          {isOffer && discount > 0 && (
                            <span className="font-bold text-rose-700 font-mono">
                              Deal: {currency} {discountedPrice.toFixed(2)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isOffer && (
                        <div className="flex items-center gap-1 bg-white border border-rose-300 rounded-lg px-2 py-1">
                          <label className="text-[10px] font-bold text-slate-600">% OFF:</label>
                          <input
                            type="number"
                            min="1"
                            max="90"
                            value={discount || ''}
                            onChange={(e) => handleUpdateProductDiscount(fabric, parseFloat(e.target.value) || 0)}
                            className="w-12 text-center font-bold text-rose-700 focus:outline-hidden font-mono"
                          />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleToggleProductOffer(fabric)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          isOffer
                            ? 'bg-rose-600 text-white shadow-xs hover:bg-rose-700'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {isOffer ? '✓ Web Offer Active' : '+ Set as Offer'}
                      </button>
                    </div>
                  </div>
                );
              })
              )}
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-200 pt-3">
          <div className="flex items-center gap-2">
            {saveSuccess && (
              <span className="text-emerald-600 font-bold text-xs flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" />
                <span>Saved & Published to Storefront!</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 transition-colors"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Publish to Web Store</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
