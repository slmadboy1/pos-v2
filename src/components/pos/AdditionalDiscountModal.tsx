import React, { useState, useMemo, useEffect } from 'react';
import { Percent, DollarSign, Split, X, Check, Tag, Info, AlertCircle } from 'lucide-react';
import { CartItem, AdditionalDiscountConfig } from '../../types';
import { distributeAdditionalDiscount } from '../../utils/discountUtils';

interface AdditionalDiscountModalProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  currentDiscount: AdditionalDiscountConfig | null;
  onApplyDiscount: (config: AdditionalDiscountConfig | null) => void;
  currency: string;
}

export const AdditionalDiscountModal: React.FC<AdditionalDiscountModalProps> = ({
  isOpen,
  onClose,
  cart,
  currentDiscount,
  onApplyDiscount,
  currency,
}) => {
  // Calculate bill subtotal net before additional discount
  const { subtotalGross, itemDiscountsTotal, billNetBeforeAddl } = useMemo(() => {
    let gross = 0;
    let lineDiscs = 0;

    cart.forEach((item) => {
      const lineGross = item.quantity * item.unitPrice;
      let disc = 0;
      if (item.discountType === 'fixed') {
        disc = Math.min(lineGross, Math.max(0, item.discountAmount || 0));
      } else {
        const pct = Math.min(100, Math.max(0, item.discountPercent || 0));
        disc = lineGross * (pct / 100);
      }
      gross += lineGross;
      lineDiscs += disc;
    });

    return {
      subtotalGross: gross,
      itemDiscountsTotal: lineDiscs,
      billNetBeforeAddl: Math.max(0, gross - lineDiscs),
    };
  }, [cart]);

  const [type, setType] = useState<'percent' | 'fixed'>(currentDiscount?.type || 'fixed');
  const [value, setValue] = useState<number>(currentDiscount?.value ?? 0);
  const [method, setMethod] = useState<'equal' | 'proportional'>(
    currentDiscount?.distributionMethod || 'equal'
  );
  const [reason, setReason] = useState<string>(currentDiscount?.reason || '');

  useEffect(() => {
    if (isOpen) {
      setType(currentDiscount?.type || 'fixed');
      setValue(currentDiscount?.value ?? 0);
      setMethod(currentDiscount?.distributionMethod || 'equal');
      setReason(currentDiscount?.reason || '');
    }
  }, [isOpen, currentDiscount]);

  // Calculate exact target discount amount
  const calculatedDiscountAmount = useMemo(() => {
    if (value <= 0 || billNetBeforeAddl <= 0) return 0;
    if (type === 'percent') {
      const pct = Math.min(100, Math.max(0, value));
      return Math.min(billNetBeforeAddl, Number(((billNetBeforeAddl * pct) / 100).toFixed(2)));
    } else {
      return Math.min(billNetBeforeAddl, Math.max(0, value));
    }
  }, [type, value, billNetBeforeAddl]);

  // Preview cart with distributed discounts
  const previewCart = useMemo(() => {
    if (calculatedDiscountAmount <= 0) {
      return cart.map((item) => ({ ...item, allocatedAdditionalDiscount: 0 }));
    }
    const tempConfig: AdditionalDiscountConfig = {
      type,
      value,
      amount: calculatedDiscountAmount,
      distributionMethod: method,
      reason,
    };
    return distributeAdditionalDiscount(cart, tempConfig);
  }, [cart, calculatedDiscountAmount, method, type, value, reason]);

  if (!isOpen) return null;

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (calculatedDiscountAmount <= 0) {
      onApplyDiscount(null);
      onClose();
      return;
    }

    const config: AdditionalDiscountConfig = {
      type,
      value: Number(value),
      amount: calculatedDiscountAmount,
      distributionMethod: method,
      reason: reason.trim() || undefined,
    };
    onApplyDiscount(config);
    onClose();
  };

  const handleClear = () => {
    onApplyDiscount(null);
    onClose();
  };

  const quickPresets = type === 'percent' ? [5, 10, 15, 20, 25, 30] : [100, 250, 500, 1000, 2000];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-xl w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in duration-150">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center">
              <Tag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm tracking-tight">
                ADDITIONAL BILL-LEVEL DISCOUNT
              </h3>
              <p className="text-[11px] text-slate-500">
                Discount the bill and distribute calculation across all {cart.length} products.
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

        {/* Bill Summary Banner */}
        <div className="grid grid-cols-3 gap-2 p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs">
          <div>
            <span className="text-slate-400 text-[10px] uppercase font-semibold block">Gross Subtotal</span>
            <span className="font-mono font-bold text-slate-800">{currency}{(subtotalGross || 0).toFixed(2)}</span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase font-semibold block">Line Discounts</span>
            <span className="font-mono font-bold text-rose-600">-{currency}{(itemDiscountsTotal || 0).toFixed(2)}</span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase font-semibold block">Bill Net Before Addl</span>
            <span className="font-mono font-bold text-indigo-700">{currency}{(billNetBeforeAddl || 0).toFixed(2)}</span>
          </div>
        </div>

        <form onSubmit={handleApply} className="space-y-4 text-xs">
          {/* Discount Type Toggle */}
          <div>
            <label className="font-bold text-slate-700 block mb-1.5 uppercase text-[11px]">
              1. Choose Discount Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setType('fixed');
                  if (value > billNetBeforeAddl) setValue(Math.min(500, billNetBeforeAddl));
                }}
                className={`py-2 px-3 rounded-xl font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                  type === 'fixed'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <DollarSign className="w-4 h-4" />
                <span>Fixed Amount ({currency})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setType('percent');
                  if (value > 100) setValue(10);
                }}
                className={`py-2 px-3 rounded-xl font-bold flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                  type === 'percent'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                <Percent className="w-4 h-4" />
                <span>Percentage (%)</span>
              </button>
            </div>
          </div>

          {/* Value Input and Presets */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-bold text-slate-700 uppercase text-[11px]">
                2. Discount Value ({type === 'percent' ? '%' : currency})
              </label>
              {calculatedDiscountAmount > 0 && (
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  Total Bill Savings: {currency}{calculatedDiscountAmount.toFixed(2)}
                </span>
              )}
            </div>

            <div className="relative">
              <span className="absolute left-3 top-2.5 font-bold text-slate-400">
                {type === 'percent' ? '%' : currency}
              </span>
              <input
                type="number"
                step="any"
                min="0"
                max={type === 'percent' ? 100 : billNetBeforeAddl}
                value={value || ''}
                onChange={(e) => setValue(parseFloat(e.target.value) || 0)}
                placeholder={type === 'percent' ? 'e.g. 10 for 10%' : 'e.g. 500'}
                className="w-full pl-9 pr-4 py-2 border-2 border-emerald-500 rounded-xl text-slate-900 font-mono text-base font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                autoFocus
              />
            </div>

            {/* Quick Presets */}
            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
              <span className="text-[10px] text-slate-400 font-semibold">Quick Presets:</span>
              {quickPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setValue(preset)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                    value === preset
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                  }`}
                >
                  {type === 'percent' ? `${preset}%` : `${currency}${preset}`}
                </button>
              ))}
            </div>
          </div>

          {/* Distribution Method Selector */}
          <div>
            <label className="font-bold text-slate-700 block mb-1.5 uppercase text-[11px]">
              3. Product Division Method
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div
                onClick={() => setMethod('equal')}
                className={`p-3 rounded-xl border cursor-pointer transition-all ${
                  method === 'equal'
                    ? 'border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-600'
                    : 'border-slate-200 bg-slate-50 hover:bg-white'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Split className="w-4 h-4 text-emerald-600" />
                  <span className="font-bold text-slate-900 text-xs">Equal Division</span>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Divides discount equally among all {cart.length} products (e.g. {currency}500 ÷ {cart.length} = ~{currency}{(500 / Math.max(1, cart.length)).toFixed(2)} each).
                </p>
              </div>

              <div
                onClick={() => setMethod('proportional')}
                className={`p-3 rounded-xl border cursor-pointer transition-all ${
                  method === 'proportional'
                    ? 'border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-600'
                    : 'border-slate-200 bg-slate-50 hover:bg-white'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Percent className="w-4 h-4 text-emerald-600" />
                  <span className="font-bold text-slate-900 text-xs">Proportional Division</span>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Divides discount weighted by each item's price contribution to the bill total.
                </p>
              </div>
            </div>
          </div>

          {/* Live Product Allocation Breakdown */}
          {cart.length > 0 && calculatedDiscountAmount > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 uppercase">
                <span>Per-Product Allocation Breakdown ({previewCart.length} items)</span>
                <span className="text-emerald-700 font-mono">
                  Allocated: {currency}{previewCart.reduce((s, i) => s + (i.allocatedAdditionalDiscount || 0), 0).toFixed(2)}
                </span>
              </div>

              <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50 text-[11px]">
                {previewCart.map((item, idx) => {
                  const lineGross = item.quantity * item.unitPrice;
                  let lineDisc = 0;
                  if (item.discountType === 'fixed') {
                    lineDisc = Math.min(lineGross, Math.max(0, item.discountAmount || 0));
                  } else {
                    lineDisc = lineGross * (Math.min(100, Math.max(0, item.discountPercent || 0)) / 100);
                  }
                  const netAfterAddl = Math.max(
                    0,
                    lineGross - lineDisc - (item.allocatedAdditionalDiscount || 0)
                  );

                  return (
                    <div key={item.fabricId || idx} className="p-2 flex items-center justify-between">
                      <div className="truncate max-w-[200px]">
                        <span className="font-bold text-slate-800">{item.fabricName}</span>
                        <span className="text-[10px] text-slate-400 block font-mono">
                          {item.quantity}m @ {currency}{item.unitPrice}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 text-right">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Addl Discount</span>
                          <span className="font-bold font-mono text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            -{currency}{(item.allocatedAdditionalDiscount || 0).toFixed(2)}
                          </span>
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 block">Final Item Total</span>
                          <span className="font-bold font-mono text-slate-800">
                            {currency}{(netAfterAddl || 0).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reason / Note */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1 text-[11px]">
              Discount Reason / Authority (Optional)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. VIP Customer, Festival Loom Offer, Clearance"
              className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Actions */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
            <div>
              {currentDiscount && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="px-3 py-2 text-rose-600 hover:text-rose-800 font-bold hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                >
                  Remove Discount
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold rounded-xl shadow-md shadow-emerald-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Apply to Bill</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
