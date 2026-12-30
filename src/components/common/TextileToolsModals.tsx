import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, Location, UserRole } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { safeImageSrc } from '../../utils/imageUtils';
import {
  Scissors,
  Building2,
  Lock,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  X,
  ArrowRight,
  TrendingDown,
  Layers,
  Calculator,
  ShieldCheck,
  Truck,
  RotateCcw,
} from 'lucide-react';

// ============================================================================
// 1. TEXTILE MEASUREMENT UNIT CONVERTER MODAL
// ============================================================================
interface UnitConverterModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialValue?: number;
  initialUnit?: 'meters' | 'yards' | 'inches' | 'pieces';
}

export const UnitConverterModal: React.FC<UnitConverterModalProps> = ({
  isOpen,
  onClose,
  initialValue = 10,
  initialUnit = 'meters',
}) => {
  const [value, setValue] = useState<number>(initialValue);
  const [unit, setUnit] = useState<'meters' | 'yards' | 'inches' | 'pieces'>(initialUnit);

  const conversions = useMemo(() => {
    const val = Number(value) || 0;
    let inMeters = 0;

    switch (unit) {
      case 'meters':
        inMeters = val;
        break;
      case 'yards':
        inMeters = val * 0.9144;
        break;
      case 'inches':
        inMeters = val * 0.0254;
        break;
      case 'pieces':
        inMeters = val * 2.5; // Standard estimated cut length per garment piece
        break;
    }

    return {
      meters: inMeters,
      yards: inMeters / 0.9144,
      inches: inMeters / 0.0254,
      feet: (inMeters / 0.0254) / 12,
      bolts100m: inMeters / 100,
      bolts50m: inMeters / 50,
    };
  }, [value, unit]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
      <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Calculator className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Textile Measurement Converter</h3>
              <p className="text-[11px] text-slate-500">Meters, Yards, Inches, Thaan & Bolt Calculator</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Input & Unit Selector */}
        <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Quantity</label>
            <input
              type="number"
              step="any"
              min="0"
              value={value || ''}
              onChange={(e) => setValue(parseFloat(e.target.value) || 0)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono font-bold text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase font-bold text-slate-500 block mb-1">Source Unit</label>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as any)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-bold text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="meters">Meters (m)</option>
              <option value="yards">Yards (yd)</option>
              <option value="inches">Inches (in)</option>
              <option value="pieces">Finished Pieces (~2.5m)</option>
            </select>
          </div>
        </div>

        {/* Real-time Conversion Matrix */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/80 space-y-0.5">
            <span className="text-[10px] font-bold text-indigo-700 uppercase">Meters</span>
            <div className="text-base font-black text-indigo-950 font-mono">
              {conversions.meters.toFixed(3)} m
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-0.5">
            <span className="text-[10px] font-bold text-emerald-700 uppercase">Yards</span>
            <div className="text-base font-black text-emerald-950 font-mono">
              {conversions.yards.toFixed(3)} yd
            </div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50/70 border border-purple-200/80 space-y-0.5">
            <span className="text-[10px] font-bold text-purple-700 uppercase">Inches</span>
            <div className="text-base font-black text-purple-950 font-mono">
              {conversions.inches.toFixed(1)} in
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
            <span className="text-[10px] font-bold text-slate-500 uppercase">Feet</span>
            <div className="text-sm font-bold text-slate-800 font-mono">
              {conversions.feet.toFixed(2)} ft
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
            <span className="text-[10px] font-bold text-slate-500 uppercase">50m Thaan Rolls</span>
            <div className="text-sm font-bold text-slate-800 font-mono">
              {conversions.bolts50m.toFixed(2)} rolls
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
            <span className="text-[10px] font-bold text-slate-500 uppercase">100m Master Bolts</span>
            <div className="text-sm font-bold text-slate-800 font-mono">
              {conversions.bolts100m.toFixed(2)} bolts
            </div>
          </div>
        </div>

        {/* Textile Cutting Cheat Sheet */}
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-500 block">
            Standard Garment Fabric Standards
          </span>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-700">
            <div>• Men Suit (2-pc): <strong>3.20m (3.5 yd)</strong></div>
            <div>• Formal Shirt: <strong>1.60m (1.75 yd)</strong></div>
            <div>• Trousers / Pants: <strong>1.25m (1.35 yd)</strong></div>
            <div>• Traditional Saree: <strong>5.50m (6.0 yd)</strong></div>
            <div>• Kurta / Tunic: <strong>2.25m (2.5 yd)</strong></div>
            <div>• Window Curtain (1 panel): <strong>2.50m (2.75 yd)</strong></div>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold cursor-pointer"
          >
            Close Converter
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. BOLT SETTLEMENT & CUTTING WASTAGE WRITE-OFF MODAL
// ============================================================================
interface BoltSettlementModalProps {
  fabric: FabricItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSettlementComplete: (fabricId: string, meters: number, reason: string, costValue: number) => void;
}

export const BoltSettlementModal: React.FC<BoltSettlementModalProps> = ({
  fabric,
  isOpen,
  onClose,
  onSettlementComplete,
}) => {
  const { storeSettings, currentLocation } = useApp();
  const currency = getCurrencySymbol(storeSettings);

  const [wastageMeters, setWastageMeters] = useState<number>(1.0);
  const [reason, setReason] = useState<string>('Cutting Wastage & Edge Trimming');
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !fabric) return null;

  const currentBranchStock = fabric.stockByLocation?.[currentLocation.id] || 0;
  const costPerMeter = fabric.costPrice || 0;
  const totalLossValue = Number((wastageMeters * costPerMeter).toFixed(2));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (wastageMeters <= 0) {
      setError('Wastage meters must be greater than 0.');
      return;
    }

    if (wastageMeters > currentBranchStock) {
      setError(`Cannot write off ${wastageMeters}m. Available stock at ${currentLocation.name} is only ${currentBranchStock}m.`);
      return;
    }

    onSettlementComplete(fabric.id, wastageMeters, reason + (notes ? ` (${notes})` : ''), totalLossValue);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Scissors className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Bolt Settlement & Shrinkage Loss</h3>
              <p className="text-[11px] text-slate-500">Record cutting loss, snips, or bolt closeout</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Fabric Item Summary Card */}
        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
          <div>
            <div className="font-bold text-slate-900">{fabric.name}</div>
            <div className="text-[10px] text-slate-500 font-mono">
              SKU: {fabric.code} • Roll: {fabric.rollId}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] uppercase font-bold text-slate-400">Available at {currentLocation.code}</div>
            <div className="font-black text-slate-900 font-mono text-sm">{currentBranchStock}m</div>
          </div>
        </div>

        {error && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Wastage / Shrinkage Meters to Write Off *
            </label>
            <input
              type="number"
              step="any"
              min="0.1"
              max={currentBranchStock}
              required
              value={wastageMeters || ''}
              onChange={(e) => setWastageMeters(parseFloat(e.target.value) || 0)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono font-bold text-sm focus:ring-2 focus:ring-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Reason for Settlement *</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-medium focus:ring-2 focus:ring-amber-500 focus:outline-none"
            >
              <option value="Cutting Wastage & Edge Trimming">Cutting Wastage & Edge Trimming</option>
              <option value="Fabric Moisture & Loom Shrinkage">Fabric Moisture & Loom Shrinkage</option>
              <option value="Slub Defect / Dye Stain Snip">Slub Defect / Dye Stain Snip</option>
              <option value="Sample Swatch Cut for Client">Sample Swatch Cut for Client</option>
              <option value="Bolt End Settlement (< 1m remaining)">Bolt End Settlement (&lt; 1m remaining)</option>
            </select>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Internal Notes (Optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Master cutter verified end-of-bolt loss"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
            />
          </div>

          {/* Cost Loss Valuation */}
          <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-amber-900 font-semibold">Cost Impact on P&L:</span>
              <span className="font-black text-amber-950 font-mono text-sm">
                {currency}{totalLossValue.toFixed(2)}
              </span>
            </div>
            <div className="text-[10px] text-amber-700">
              Stock at {currentLocation.name} will be reduced to{' '}
              <strong className="font-mono">{(currentBranchStock - wastageMeters).toFixed(2)}m</strong>.
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <TrendingDown className="w-3.5 h-3.5" />
              <span>Confirm Settlement</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 3. INTER-BRANCH STOCK LOOKUP & TRANSFER REQUEST MODAL
// ============================================================================
interface InterBranchStockModalProps {
  fabric: FabricItem | null;
  isOpen: boolean;
  onClose: () => void;
  onRequestTransfer: (fabric: FabricItem, fromLocationId: string, toLocationId: string, qty: number) => void;
}

export const InterBranchStockModal: React.FC<InterBranchStockModalProps> = ({
  fabric,
  isOpen,
  onClose,
  onRequestTransfer,
}) => {
  const { locations, currentLocation, storeSettings } = useApp();
  const currency = getCurrencySymbol(storeSettings);

  const [requestQty, setRequestQty] = useState<number>(10);
  const [selectedSourceLoc, setSelectedSourceLoc] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen || !fabric) return null;

  const totalNetworkStock = Object.values(fabric.stockByLocation || {}).reduce<number>(
    (a, b) => a + (Number(b) || 0),
    0
  );

  const handleSendRequest = (sourceLocId: string, maxAvailable: number) => {
    const qty = Math.min(requestQty, maxAvailable);
    if (qty <= 0) return;
    onRequestTransfer(fabric, sourceLocId, currentLocation.id, qty);
    setSuccessMsg(`Transfer request sent to dispatch ${qty}m to ${currentLocation.name}.`);
    setTimeout(() => {
      setSuccessMsg(null);
      onClose();
    }, 2000);
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
      <div className="bg-white rounded-2xl max-w-xl w-full p-5 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Inter-Branch Stock Availability</h3>
              <p className="text-[11px] text-slate-500">Live inventory across all showroom branches</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Fabric Header */}
        <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
          <div className="w-12 h-12 rounded-lg bg-slate-100 overflow-hidden border border-slate-200 shrink-0 flex items-center justify-center">
            {safeImageSrc(fabric.featuredImage) ? (
              <img
                src={safeImageSrc(fabric.featuredImage)}
                alt={fabric.name}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <Scissors className="w-5 h-5 text-slate-400" />
            )}
          </div>
          <div className="flex-1">
            <div className="font-bold text-slate-900 text-xs sm:text-sm">{fabric.name}</div>
            <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
              <span>SKU: <strong className="font-mono text-slate-700">{fabric.code}</strong></span>
              <span>•</span>
              <span>Retail: <strong className="font-mono text-emerald-600">{currency}{fabric.retailPrice.toFixed(2)}</strong></span>
              <span>•</span>
              <span>Network Stock: <strong className="font-mono text-indigo-600">{totalNetworkStock}m</strong></span>
            </div>
          </div>
        </div>

        {successMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-800 flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Location Availability List */}
        <div className="space-y-2">
          <span className="text-[10px] uppercase font-bold text-slate-400 block">
            Showrooms & Warehouses Stock Matrix
          </span>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
            {locations.map((loc) => {
              const stock = fabric.stockByLocation?.[loc.id] || 0;
              const isCurrent = loc.id === currentLocation.id;

              return (
                <div
                  key={loc.id}
                  className={`p-3 flex items-center justify-between gap-3 text-xs ${
                    isCurrent ? 'bg-indigo-50/40' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-slate-900">{loc.name}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 bg-slate-100 rounded text-slate-600 uppercase font-semibold">
                        {loc.code}
                      </span>
                      {isCurrent && (
                        <span className="text-[9px] px-1.5 py-0.2 bg-indigo-600 text-white rounded font-bold uppercase">
                          Current Location
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 capitalize">
                      {loc.type.replace('_', ' ')} • {loc.phone || 'In-network branch'}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className={`font-mono font-black text-sm ${stock > 0 ? 'text-slate-900' : 'text-rose-500'}`}>
                        {stock}m
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {stock > 10 ? 'Available' : stock > 0 ? 'Low Stock' : 'Depleted'}
                      </div>
                    </div>

                    {!isCurrent && stock > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSendRequest(loc.id, stock)}
                        className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                      >
                        <Truck className="w-3 h-3" />
                        <span>Request</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 4. MANAGER APPROVAL & OVERRIDE MODAL (DISCOUNT & VOID AUTHORIZATION)
// ============================================================================
interface ManagerApprovalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApproved: (approverName: string, reason?: string) => void;
  actionTitle: string;
  actionDescription: string;
}

export const ManagerApprovalModal: React.FC<ManagerApprovalModalProps> = ({
  isOpen,
  onClose,
  onApproved,
  actionTitle,
  actionDescription,
}) => {
  const { staffUsers, currentUser } = useApp();

  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const entered = pin.trim();
    if (!entered) {
      setError('Please enter Manager Security PIN.');
      return;
    }

    // Check if entered PIN matches any manager or super admin
    const manager = staffUsers.find(
      (u) =>
        (u.role === 'super_admin' || u.role === 'store_manager' || u.role === 'branch_admin') &&
        u.pin === entered &&
        u.active
    );

    // Check if entered PIN matches the active super administrator
    const isSuperAdminPin = currentUser.role === 'super_admin' && currentUser.pin && currentUser.pin === entered;

    if (manager) {
      onApproved(`${manager.name} (${manager.role.replace('_', ' ')})`, reason.trim());
      setPin('');
      setReason('');
      onClose();
    } else if (isSuperAdminPin) {
      onApproved(`${currentUser.name} (Super Administrator Override)`, reason.trim());
      setPin('');
      setReason('');
      onClose();
    } else {
      setError('Authorization Failed: Invalid Manager Security PIN.');
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
      <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Manager Authorization</h3>
              <p className="text-[11px] text-slate-500">Security approval required</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1 text-xs">
          <div className="font-bold text-amber-900">{actionTitle}</div>
          <p className="text-amber-800 text-[11px]">{actionDescription}</p>
        </div>

        {error && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800 flex items-center gap-2 animate-fadeIn">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleVerifyPin} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Store Manager / Admin Security PIN *
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="password"
                maxLength={6}
                required
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="Enter 4-6 digit PIN"
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg font-mono text-base tracking-widest text-slate-900 focus:ring-2 focus:ring-rose-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Approval Justification / Reason (Optional)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Approved seasonal client concession"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-rose-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Authorize Action</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
