import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { LoyaltySettings } from '../../types';
import { Award, Save, CheckCircle2, Gift, Phone, Percent, DollarSign, Sparkles, ShieldCheck } from 'lucide-react';
import { getCurrencySymbol } from '../../utils/currencyUtils';

export const LoyaltySettingsTab: React.FC = () => {
  const { storeSettings, updateStoreSettings } = useApp();

  const currentLoyalty: LoyaltySettings = storeSettings.loyaltySettings || {
    enabled: true,
    pointsPerSpend: 100, // 1 pt per 100 spent
    currencyPerPoint: 1.0, // 1 pt = 1 currency unit discount
    minPointsToRedeem: 50, // minimum 50 points to redeem
    maxDiscountPercentPerBill: 20, // max 20% of bill total
    walkInLoyaltyRequiresPhoneOnly: true, // walk-in customers only need phone
  };

  const [settings, setSettings] = useState<LoyaltySettings>(currentLoyalty);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Live calculator simulator state
  const [testSpend, setTestSpend] = useState<number>(500);
  const [testCustomerPoints, setTestCustomerPoints] = useState<number>(120);

  const pointsEarned = settings.pointsPerSpend > 0 ? Math.floor(testSpend / settings.pointsPerSpend) : 0;
  const potentialDiscount = testCustomerPoints * settings.currencyPerPoint;
  const maxAllowedDiscount = (testSpend * settings.maxDiscountPercentPerBill) / 100;
  const actualDiscountApplicable = Math.min(potentialDiscount, maxAllowedDiscount);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateStoreSettings({
      loyaltySettings: settings,
    });
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const currency = getCurrencySymbol(storeSettings);

  return (
    <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              Customer Loyalty & Rewards Setup
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-extrabold">
                POS Integrated
              </span>
            </h3>
            <p className="text-xs text-slate-500">
              Configure point accumulation rules, redemption cash discounts, and walk-in quick customer registration
            </p>
          </div>
        </div>

        {savedSuccess && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Settings Saved Successfully!</span>
          </div>
        )}
      </div>

      <form onSubmit={handleSave} className="space-y-6 text-xs">
        {/* Toggle Loyalty Program */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
          <div className="space-y-0.5">
            <label className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <span>Enable Customer Loyalty Points Program</span>
              {settings.enabled ? (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                  ACTIVE
                </span>
              ) : (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200 text-slate-600 font-bold">
                  DISABLED
                </span>
              )}
            </label>
            <p className="text-slate-500 text-xs">
              When enabled, customers accumulate points on every purchase and can redeem them for discounts at the POS terminal.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
          </label>
        </div>

        {/* Walk-in Customers Rule (Requirement 5) */}
        <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 flex items-center justify-between">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
              <Phone className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <label className="text-sm font-bold text-amber-950">
                Walk-in Customer Loyalty: Phone Number Mandatory, Name Optional
              </label>
              <p className="text-amber-800/90 text-xs">
                Allows cashiers at the POS terminal to enroll walk-in retail shoppers in the loyalty program instantly with just their phone number without slowing down the queue.
              </p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer ml-4">
            <input
              type="checkbox"
              checked={settings.walkInLoyaltyRequiresPhoneOnly ?? true}
              onChange={(e) =>
                setSettings({ ...settings, walkInLoyaltyRequiresPhoneOnly: e.target.checked })
              }
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
          </label>
        </div>

        {/* Rules Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Earning Rules */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 text-slate-800 font-bold">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Point Earning Ratio</span>
            </div>

            <div>
              <label className="text-slate-700 font-semibold block mb-1">
                Spend Amount to Earn 1 Loyalty Point ({currency})
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2 text-slate-400 font-mono font-bold">{currency}</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={settings.pointsPerSpend}
                  onChange={(e) =>
                    setSettings({ ...settings, pointsPerSpend: Math.max(1, parseInt(e.target.value) || 100) })
                  }
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">
                e.g. 100 means customer earns 1 point for every {currency}100 spent.
              </span>
            </div>
          </div>

          {/* Redemption Rules */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 text-slate-800 font-bold">
              <Gift className="w-4 h-4 text-emerald-600" />
              <span>Redemption Discount Value</span>
            </div>

            <div>
              <label className="text-slate-700 font-semibold block mb-1">
                Discount Value Per 1 Point ({currency})
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2 text-slate-400 font-mono font-bold">{currency}</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.05"
                  value={settings.currencyPerPoint}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      currencyPerPoint: Math.max(0.01, parseFloat(e.target.value) || 1),
                    })
                  }
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">
                e.g. 1.0 means each point is worth {currency}1.00 direct bill discount.
              </span>
            </div>
          </div>

          {/* Minimum Points to Redeem */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 text-slate-800 font-bold">
              <ShieldCheck className="w-4 h-4 text-indigo-600" />
              <span>Redemption Threshold</span>
            </div>

            <div>
              <label className="text-slate-700 font-semibold block mb-1">
                Minimum Points Required Before First Redemption
              </label>
              <input
                type="number"
                min="0"
                step="5"
                value={settings.minPointsToRedeem}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    minPointsToRedeem: Math.max(0, parseInt(e.target.value) || 0),
                  })
                }
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-indigo-500"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">
                Customers must have at least {settings.minPointsToRedeem} points before the POS redemption slider unlocks.
              </span>
            </div>
          </div>

          {/* Max Discount Cap per Bill */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 text-slate-800 font-bold">
              <Percent className="w-4 h-4 text-rose-600" />
              <span>Discount Cap per Invoice</span>
            </div>

            <div>
              <label className="text-slate-700 font-semibold block mb-1">
                Maximum Loyalty Discount Cap (% of Bill Total)
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  value={settings.maxDiscountPercentPerBill}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      maxDiscountPercentPerBill: Math.min(100, Math.max(1, parseInt(e.target.value) || 20)),
                    })
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-indigo-500"
                />
                <span className="absolute right-3 top-2 text-slate-400 font-mono font-bold">%</span>
              </div>
              <span className="text-[11px] text-slate-500 mt-1 block">
                Protects profit margins. A 20% cap means a {currency}1,000 bill can be discounted by at most {currency}200 using loyalty points.
              </span>
            </div>
          </div>
        </div>

        {/* Interactive Live Simulator */}
        <div className="p-4 rounded-xl bg-gradient-to-br from-indigo-50/70 to-slate-50 border border-indigo-100 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-bold text-indigo-950 flex items-center gap-1.5 text-xs">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Live Rule Verification & POS Simulation
            </span>
            <span className="text-[10px] text-indigo-700">Real-time formula calculation</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-slate-700 font-medium block mb-1">Test Bill Amount ({currency})</label>
              <input
                type="number"
                value={testSpend}
                onChange={(e) => setTestSpend(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-mono font-bold"
              />
            </div>
            <div>
              <label className="text-slate-700 font-medium block mb-1">Customer Existing Points</label>
              <input
                type="number"
                value={testCustomerPoints}
                onChange={(e) => setTestCustomerPoints(Math.max(0, parseInt(e.target.value) || 0))}
                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-mono font-bold"
              />
            </div>
          </div>

          <div className="p-3 bg-white rounded-lg border border-indigo-200/80 grid grid-cols-3 gap-2 text-center text-xs">
            <div>
              <span className="text-slate-500 text-[11px] block">Points Earned on Bill</span>
              <span className="font-mono font-bold text-amber-700 text-sm">+{pointsEarned} pts</span>
            </div>
            <div>
              <span className="text-slate-500 text-[11px] block">Max Bill Cap ({settings.maxDiscountPercentPerBill}%)</span>
              <span className="font-mono font-bold text-slate-800 text-sm">{currency}{maxAllowedDiscount.toFixed(2)}</span>
            </div>
            <div>
              <span className="text-slate-500 text-[11px] block">Max Redeemable Discount</span>
              <span className="font-mono font-bold text-emerald-700 text-sm">
                {testCustomerPoints < settings.minPointsToRedeem ? (
                  <span className="text-rose-600 text-[11px]">Below {settings.minPointsToRedeem} min</span>
                ) : (
                  `${currency}${actualDiscountApplicable.toFixed(2)}`
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-sm cursor-pointer transition-all active:scale-[0.99]"
          >
            <Save className="w-4 h-4" />
            <span>Save Loyalty Settings</span>
          </button>
        </div>
      </form>
    </div>
  );
};
