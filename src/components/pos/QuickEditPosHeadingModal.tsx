import React, { useState } from 'react';
import { Sparkles, X, Check, RotateCcw, Type, Store } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getOrgNameFontCssStyle } from '../../utils/customFontManager';

interface QuickEditPosHeadingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const QuickEditPosHeadingModal: React.FC<QuickEditPosHeadingModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    storeSettings,
    updateStoreSettings,
    currentShift,
    updateCurrentShiftCounter,
    billingCounters,
    navigateTo,
  } = useApp();

  const [posHeading, setPosHeading] = useState(
    storeSettings.posHeading || storeSettings.businessName || 'Takkufy POS'
  );
  const [posSubheading, setPosSubheading] = useState(
    storeSettings.posSubheading || (currentShift?.counterName ? `Main Billing Terminal • ${currentShift.counterName}` : 'Main Billing Terminal • Counter 1')
  );
  const [posBadgeText, setPosBadgeText] = useState(
    storeSettings.posBadgeText || 'Live Counter'
  );
  const [posAnnouncement, setPosAnnouncement] = useState(
    storeSettings.posAnnouncement || ''
  );
  const [syncWithActiveShift, setSyncWithActiveShift] = useState(true);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSubheading = posSubheading.trim();
    updateStoreSettings({
      ...storeSettings,
      posHeading: posHeading.trim() || storeSettings.businessName || 'Takkufy POS',
      posSubheading: cleanSubheading,
      posBadgeText: posBadgeText.trim(),
      posAnnouncement: posAnnouncement.trim(),
    });

    if (syncWithActiveShift && currentShift && cleanSubheading) {
      // If user typed or picked a counter, match or use it
      const matched = billingCounters.find(
        (c) => cleanSubheading.toLowerCase().includes(c.toLowerCase())
      );
      if (matched) {
        updateCurrentShiftCounter(matched);
      } else {
        updateCurrentShiftCounter(cleanSubheading);
      }
    }

    onClose();
  };

  const handleReset = () => {
    setPosHeading(storeSettings.businessName || 'Takkufy POS');
    setPosSubheading('Main Billing Terminal • Counter 1');
    setPosBadgeText('Live Counter');
    setPosAnnouncement('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in duration-150">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center">
              <Type className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm tracking-tight">
                EDIT POS TERMINAL HEADING
              </h3>
              <p className="text-[11px] text-slate-500">
                Customize the title, counter name, and cashier notice on this terminal.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5 text-xs">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold text-slate-700">POS Screen Heading *</label>
              <button
                type="button"
                onClick={handleReset}
                className="text-[10px] text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Defaults
              </button>
            </div>
            <input
              type="text"
              required
              value={posHeading}
              onChange={(e) => setPosHeading(e.target.value)}
              placeholder="e.g. Royal Silk Mills POS, Takkufy POS"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              autoFocus
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold text-slate-700 block">
                Counter Subheading / Register Name
              </label>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigateTo('settings', { subTab: 'categories', filter: 'billing_counters' });
                }}
                className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold underline cursor-pointer"
              >
                Master Catalogue Settings &rarr;
              </button>
            </div>
            <input
              type="text"
              value={posSubheading}
              onChange={(e) => setPosSubheading(e.target.value)}
              placeholder="e.g. Counter 1, Express Billing, Ground Floor Showroom"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
            {/* Quick Suggestions from Master Billing Counters */}
            {billingCounters.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <span className="text-[10px] font-bold text-slate-400">Master Counters:</span>
                {billingCounters.slice(0, 5).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setPosSubheading(`Main Billing Terminal • ${c}`)}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-600 border border-slate-200 transition-colors cursor-pointer"
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
            {currentShift && (
              <label className="mt-2 flex items-center gap-2 cursor-pointer text-[11px] text-slate-600 font-medium">
                <input
                  type="checkbox"
                  checked={syncWithActiveShift}
                  onChange={(e) => setSyncWithActiveShift(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5"
                />
                <span>Also update current active shift ({currentShift.shiftNumber}) counter</span>
              </label>
            )}
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">
              POS Status Badge
            </label>
            <input
              type="text"
              value={posBadgeText}
              onChange={(e) => setPosBadgeText(e.target.value)}
              placeholder="e.g. Live Counter, Express Checkout"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">
              Cashier Notice / Promo Marquee (Optional)
            </label>
            <input
              type="text"
              value={posAnnouncement}
              onChange={(e) => setPosAnnouncement(e.target.value)}
              placeholder="e.g. Festival Loom Offer: Extra 10% on Pure Silk rolls today!"
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>

          {/* Live Preview */}
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Live Preview
            </span>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center font-black">
                <Sparkles className="w-4 h-4 text-emerald-600" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="text-sm font-black tracking-tight text-slate-900"
                    style={getOrgNameFontCssStyle(storeSettings, { includeSize: false })}
                  >
                    {posHeading || 'Takkufy POS'}
                  </span>
                  {posBadgeText && (
                    <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                      {posBadgeText}
                    </span>
                  )}
                </div>
                {posSubheading && (
                  <div className="text-[10px] text-slate-500">{posSubheading}</div>
                )}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-md shadow-emerald-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Save Heading</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
