import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Clock,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  X,
  Play,
  Square,
  History,
  Calculator,
  User,
  MapPin,
  TrendingDown,
  TrendingUp,
  Plus,
  Edit3,
  Store,
  RotateCcw,
  ShieldAlert,
  Monitor,
  Check,
  Trash2,
} from 'lucide-react';

interface ShiftModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({ isOpen, onClose }) => {
  const {
    currentLocation,
    currentShift,
    shifts,
    startShift,
    endShift,
    clearAllShifts,
    getSuggestedOpeningFloat,
    getPreviousShiftForCounter,
    getRegisterBalance,
    currentUser,
    storeSettings,
    setActiveTab,
    navigateTo,
    posTerminals,
    updateCurrentShiftCounter,
  } = useApp();

  const currency = storeSettings.currencySymbol || 'Rs';

  // Master authorized terminals from Settings only
  const activeTerminals = useMemo(() => {
    if (posTerminals && posTerminals.length > 0) {
      const branchMatches = posTerminals.filter(
        (t) => t.isActive && (t.locationId === 'all' || !t.locationId || t.locationId === currentLocation.id)
      );
      if (branchMatches.length > 0) return branchMatches;
      const anyActive = posTerminals.filter((t) => t.isActive);
      if (anyActive.length > 0) return anyActive;
    }
    return [
      { id: 'term_1', name: 'Counter 1 (Main Entrance)', code: 'POS-01', isActive: true },
      { id: 'term_2', name: 'Counter 2 (Fabrics & Sarees)', code: 'POS-02', isActive: true },
      { id: 'term_3', name: 'Counter 3 (Billing & Accounts)', code: 'POS-03', isActive: true },
      { id: 'term_4', name: 'Counter 4 (Express Checkout)', code: 'POS-04', isActive: true },
      { id: 'term_5', name: 'VIP / Wholesale Desk', code: 'POS-05', isActive: true },
    ];
  }, [posTerminals, currentLocation.id]);

  const availableCounters = useMemo(() => activeTerminals.map((t) => t.name), [activeTerminals]);

  const [mode, setMode] = useState<'action' | 'history'>('action');
  const suggestedFloat = getSuggestedOpeningFloat(currentLocation.id);

  // Shift Start State
  const [selectedCounter, setSelectedCounter] = useState<string>(() => {
    return activeTerminals[0]?.name || 'Counter 1 (Main Entrance)';
  });

  // Query previous closed shift for this selected counter and location
  const previousShiftForCounter = useMemo(() => {
    return getPreviousShiftForCounter(selectedCounter, currentLocation.id);
  }, [selectedCounter, currentLocation.id, shifts, getPreviousShiftForCounter]);

  const previousClosingFloat = useMemo(() => {
    if (previousShiftForCounter) {
      return previousShiftForCounter.actualCashAtClose !== undefined
        ? previousShiftForCounter.actualCashAtClose
        : (previousShiftForCounter.expectedCashAtClose || 0);
    }
    return 0;
  }, [previousShiftForCounter]);

  // Float source: 'carried_from_previous' vs 'new_float'
  const [floatSource, setFloatSource] = useState<'carried_from_previous' | 'new_float'>(() => {
    return previousClosingFloat > 0 ? 'carried_from_previous' : 'new_float';
  });

  const [openingFloat, setOpeningFloat] = useState<number>(() => {
    return previousClosingFloat > 0 ? previousClosingFloat : (suggestedFloat > 0 ? suggestedFloat : 0);
  });

  // Auto-sync float when counter or previous closing cash changes
  React.useEffect(() => {
    if (previousClosingFloat > 0) {
      setFloatSource('carried_from_previous');
      setOpeningFloat(previousClosingFloat);
    } else {
      setFloatSource('new_float');
      setOpeningFloat(suggestedFloat > 0 ? suggestedFloat : 0);
    }
  }, [selectedCounter, previousClosingFloat]);

  const [showEditActiveShiftCounter, setShowEditActiveShiftCounter] = useState(false);
  const [newActiveCounterName, setNewActiveCounterName] = useState(currentShift?.counterName || '');
  const [startNotes, setStartNotes] = useState<string>('');
  const [showClearHistoryConfirm, setShowClearHistoryConfirm] = useState(false);
  const [isClearingShifts, setIsClearingShifts] = useState(false);

  // Shift End State
  const calculatedExpectedCash = currentShift
    ? parseFloat(
        (
          (currentShift.openingFloat || 0) +
          (currentShift.cashSales || 0) +
          (currentShift.nonSaleCashIn || 0) -
          (currentShift.cashRefunds || 0) -
          (currentShift.cashExpenses || 0)
        ).toFixed(2)
      )
    : 0;

  const [actualCashAtClose, setActualCashAtClose] = useState<number>(
    calculatedExpectedCash
  );

  React.useEffect(() => {
    if (currentShift) {
      const exp = parseFloat(
        (
          (currentShift.openingFloat || 0) +
          (currentShift.cashSales || 0) +
          (currentShift.nonSaleCashIn || 0) -
          (currentShift.cashRefunds || 0) -
          (currentShift.cashExpenses || 0)
        ).toFixed(2)
      );
      setActualCashAtClose(exp);
    }
  }, [currentShift]);
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [showDenominations, setShowDenominations] = useState<boolean>(false);
  const [denominations, setDenominations] = useState<Record<string, number>>({
    '5000': 0,
    '2000': 0,
    '1000': 0,
    '500': 0,
    '200': 0,
    '100': 0,
    '50': 0,
    '20': 0,
    '10': 0,
    'coins': 0,
  });

  const countedDenominationTotal = Object.entries(denominations).reduce<number>(
    (sum, [denom, count]) => {
      const cnt = Number(count) || 0;
      if (denom === 'coins') return sum + cnt;
      return sum + (parseFloat(denom) || 0) * cnt;
    },
    0
  );

  const applyDenominationCount = () => {
    setActualCashAtClose(parseFloat(countedDenominationTotal.toFixed(2)));
    setShowDenominations(false);
  };

  // Feedback
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  if (!isOpen) return null;

  const handleStartShiftSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const numFloat = parseFloat(Number(openingFloat).toFixed(2));
      if (isNaN(numFloat) || numFloat < 0) {
        setStatusMessage({ type: 'error', text: 'Please enter a valid positive opening float amount.' });
        return;
      }

      // Check if counter is already in use by another cashier
      const openOnCounter = shifts.find(
        (s) => s.status === 'open' && s.counterName === selectedCounter && s.operatorId !== currentUser?.id
      );
      if (openOnCounter) {
        setStatusMessage({
          type: 'error',
          text: `Cannot start shift: "${selectedCounter}" is currently open by ${openOnCounter.operatorName} (Shift #${openOnCounter.shiftNumber}). Please select an available terminal.`,
        });
        return;
      }

      const newShift = startShift(numFloat, startNotes, selectedCounter, floatSource, previousClosingFloat);

      if (previousClosingFloat > 0 && floatSource === 'new_float') {
        setStatusMessage({
          type: 'success',
          text: `Shift ${newShift.shiftNumber} started with New Float! Security alert dispatched to Super Admin & Store Manager dashboards to audit leftover drawer cash.`,
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: `Shift ${newShift.shiftNumber} started at ${newShift.counterName} with ${currency} ${numFloat.toFixed(2)} opening float (${
            floatSource === 'carried_from_previous' ? 'Carried from previous shift' : 'New float'
          })!`,
        });
      }

      setTimeout(() => {
        setStatusMessage(null);
        onClose();
      }, 1500);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Failed to start shift' });
    }
  };

  const handleEndShiftSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const numCash = parseFloat(Number(actualCashAtClose).toFixed(2));
      if (isNaN(numCash) || numCash < 0) {
        setStatusMessage({ type: 'error', text: 'Please enter the counted cash in drawer.' });
        return;
      }
      const closed = endShift(numCash, closingNotes);
      setStatusMessage({
        type: 'success',
        text: `Shift ${closed.shiftNumber} closed! Cash discrepancy: ${
          (closed.cashDiscrepancy ?? 0) >= 0 ? '+' : ''
        }${currency} ${(closed.cashDiscrepancy ?? 0).toFixed(2)}`,
      });
      setTimeout(() => {
        setStatusMessage(null);
        onClose();
      }, 1500);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Failed to close shift' });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center border border-sky-500/30">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Cashier Shift & Drawer Control</h2>
              <p className="text-xs text-slate-400">
                Location: <span className="text-slate-200 font-semibold">{currentLocation.name}</span> • Cashier:{' '}
                <span className="text-sky-300 font-semibold">{currentUser?.name || 'Active Cashier'}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setMode(mode === 'action' ? 'history' : 'action')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 border border-slate-700 flex items-center gap-1.5 transition-colors"
            >
              <History className="w-3.5 h-3.5" />
              {mode === 'action' ? 'Shift Logs' : 'Active Shift'}
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Message Banner */}
        {statusMessage && (
          <div
            className={`px-6 py-3 text-sm flex items-center gap-2 ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-b border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-b border-rose-200'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{statusMessage.text}</span>
          </div>
        )}

        <div className="p-6 overflow-y-auto flex-1">
          {mode === 'history' ? (
            /* Shift History List */
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">Recent POS Shifts</h3>
                  <span className="text-xs text-slate-500">{shifts.length} shift{shifts.length === 1 ? '' : 's'} recorded</span>
                </div>
                {shifts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowClearHistoryConfirm(true)}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Shift History</span>
                  </button>
                )}
              </div>

              {/* Inline Confirmation for Clearing Shift History */}
              {showClearHistoryConfirm && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-950 space-y-2 animate-in fade-in duration-150">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-bold text-xs">Permanently Clear All Shift Data?</h4>
                      <p className="text-[11px] text-rose-800 mt-0.5 leading-relaxed">
                        This will permanently delete all {shifts.length} shift logs and any float discrepancy audit alerts from Cloud Firestore and local storage. Cash drawer history will reset to zero.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isClearingShifts}
                      onClick={() => setShowClearHistoryConfirm(false)}
                      className="px-3 py-1 bg-white hover:bg-slate-100 border border-rose-300 text-rose-900 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isClearingShifts}
                      onClick={async () => {
                        setIsClearingShifts(true);
                        try {
                          await clearAllShifts();
                          setShowClearHistoryConfirm(false);
                          setStatusMessage({
                            type: 'success',
                            text: 'All cashier shift records and drawer balance history have been cleared.',
                          });
                        } catch {
                          setStatusMessage({
                            type: 'error',
                            text: 'Failed to clear shifts from database. Please check connection.',
                          });
                        } finally {
                          setIsClearingShifts(false);
                        }
                      }}
                      className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 shadow-xs cursor-pointer"
                    >
                      {isClearingShifts ? (
                        <span>Clearing...</span>
                      ) : (
                        <>
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Yes, Delete All</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {shifts.length === 0 ? (
                <div className="py-12 text-center text-slate-400">
                  <Clock className="w-12 h-12 mx-auto stroke-1 text-slate-300 mb-2" />
                  <p className="text-sm">No shifts recorded yet.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {shifts.map((s) => (
                    <div
                      key={s.id}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs bg-slate-200 text-slate-800 px-2 py-0.5 rounded">
                            {s.shiftNumber}
                          </span>
                          <span
                            className={`text-xs px-2 py-0.5 rounded-full font-bold uppercase ${
                              s.status === 'open'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {s.status}
                          </span>
                        </div>
                        <span className="text-xs text-slate-500 font-medium">
                          {s.startTime} {s.endTime ? `→ ${s.endTime}` : '(Ongoing)'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs py-2 border-t border-slate-200/60 mt-2">
                        <div>
                          <span className="text-slate-500 block">Cashier:</span>
                          <span className="font-semibold text-slate-800">{s.operatorName}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Opening Float:</span>
                          <span className="font-semibold text-slate-800">{currency} {(s.openingFloat || 0).toFixed(2)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Cash Sales:</span>
                          <span className="font-semibold text-emerald-700">+{currency} {(s.cashSales || 0).toFixed(2)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Expenses/Refunds:</span>
                          <span className="font-semibold text-rose-700">
                            -{currency} {((s.cashExpenses || 0) + (s.cashRefunds || 0)).toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200/60 font-medium text-slate-600">
                        <span>Expected: {currency} {(s.expectedCashAtClose || 0).toFixed(2)}</span>
                        {s.actualCashAtClose !== undefined && (
                          <span
                            className={
                              (s.cashDiscrepancy ?? 0) >= 0 ? 'text-emerald-700 font-bold' : 'text-rose-700 font-bold'
                            }
                          >
                            Counted: {currency} {(s.actualCashAtClose || 0).toFixed(2)} (Diff:{' '}
                            {(s.cashDiscrepancy ?? 0) >= 0 ? '+' : ''}{currency} {(s.cashDiscrepancy ?? 0).toFixed(2)})
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : currentShift ? (
            /* Active Shift: Close Shift Form */
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 flex items-start gap-3">
                <div className="p-2 rounded-lg bg-sky-600 text-white mt-0.5">
                  <Play className="w-4 h-4 fill-white" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sky-950 text-sm">
                      Shift in Progress: {currentShift.shiftNumber}
                    </h3>
                    <span className="text-xs bg-sky-200 text-sky-900 px-2 py-0.5 rounded font-semibold">
                      Started {currentShift.startTime}
                    </span>
                  </div>
                  <p className="text-xs text-sky-800 mt-1">
                    Cashier: <span className="font-semibold">{currentShift.operatorName}</span> • Bills Processed:{' '}
                    <span className="font-bold">{currentShift.totalBillsProcessed}</span>
                  </p>

                  {/* Active Shift Counter Indicator & Edit Controls */}
                  <div className="mt-2.5 pt-2 border-t border-sky-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-sky-950 font-bold">
                      <Store className="w-3.5 h-3.5 text-sky-700" />
                      <span>Assigned Counter:</span>
                      <span className="px-2 py-0.5 bg-white border border-sky-300 rounded font-black text-sky-900 shadow-2xs">
                        {currentShift.counterName || 'Counter 1'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setNewActiveCounterName(currentShift.counterName || availableCounters[0] || 'Counter 1');
                          setShowEditActiveShiftCounter(!showEditActiveShiftCounter);
                        }}
                        className="px-2.5 py-1 bg-white hover:bg-sky-100 text-sky-900 border border-sky-300 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                        title="Edit or switch assigned counter for this active shift"
                      >
                        <Edit3 className="w-3 h-3 text-sky-700" />
                        <span>{showEditActiveShiftCounter ? 'Cancel' : 'Edit Counter'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigateTo('settings', { subTab: 'pos_terminals' });
                        }}
                        className="text-xs text-sky-800 hover:text-sky-950 underline font-semibold cursor-pointer"
                        title="Open POS Terminals Settings to manage all authorized counters"
                      >
                        POS Terminals Settings &rarr;
                      </button>
                    </div>
                  </div>

                  {/* Inline Active Counter Edit Panel */}
                  {showEditActiveShiftCounter && (
                    <div className="mt-2 p-3 bg-white border border-sky-300 rounded-xl space-y-2 animate-in fade-in duration-100">
                      <span className="text-[11px] font-bold text-sky-950 block">
                        Update Billing Counter for Active Shift ({currentShift.shiftNumber}):
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={newActiveCounterName}
                          onChange={(e) => setNewActiveCounterName(e.target.value)}
                          className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                        >
                          {availableCounters.map((ctr) => (
                            <option key={ctr} value={ctr}>
                              {ctr}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={newActiveCounterName}
                          onChange={(e) => setNewActiveCounterName(e.target.value)}
                          placeholder="Or type custom counter..."
                          className="flex-1 min-w-[140px] px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const trimmed = newActiveCounterName.trim();
                            if (!trimmed) return;
                            updateCurrentShiftCounter(trimmed);
                            setStatusMessage({
                              type: 'success',
                              text: `Shift counter updated to "${trimmed}"!`,
                            });
                            setShowEditActiveShiftCounter(false);
                            setTimeout(() => setStatusMessage(null), 2500);
                          }}
                          disabled={!newActiveCounterName.trim()}
                          className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition-colors cursor-pointer shadow-2xs"
                        >
                          Save Counter
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Cash Reconciliation Calculation Breakdown */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between mb-1">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Accurate Drawer Cash Reconciliation
                  </h4>
                  <span className="text-[10px] font-mono bg-sky-100 text-sky-800 font-bold px-2 py-0.5 rounded">
                    Audit-Verified Formula
                  </span>
                </div>
                <div className="flex justify-between text-xs py-1 border-b border-slate-200/60">
                  <span className="text-slate-600">1. Opening Drawer Float:</span>
                  <span className="font-semibold text-slate-900">{currency} {(currentShift.openingFloat || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-xs py-1 border-b border-slate-200/60 text-emerald-700">
                  <span>2. (+) Cash Sales Collected:</span>
                  <span className="font-semibold">+{currency} {(currentShift.cashSales || 0).toFixed(2)}</span>
                </div>
                {(currentShift.nonSaleCashIn || 0) > 0 && (
                  <div className="flex justify-between text-xs py-1 border-b border-slate-200/60 text-teal-700">
                    <span>3. (+) Non-Sale Cash In / Deposits:</span>
                    <span className="font-semibold">+{currency} {(currentShift.nonSaleCashIn || 0).toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-xs py-1 border-b border-slate-200/60 text-rose-700">
                  <span>{(currentShift.nonSaleCashIn || 0) > 0 ? '4' : '3'}. (-) Cash Refunds Issued:</span>
                  <span className="font-semibold">-{currency} {(currentShift.cashRefunds || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-xs py-1 border-b border-slate-200/60 text-amber-700">
                  <span>{(currentShift.nonSaleCashIn || 0) > 0 ? '5' : '4'}. (-) Petty Cash & Operational Expenses:</span>
                  <span className="font-semibold">-{currency} {(currentShift.cashExpenses || 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm py-2 font-bold text-slate-900 bg-white px-3 rounded-lg border border-slate-200 shadow-2xs">
                  <span>= Expected Cash in Drawer:</span>
                  <span className="text-base font-mono text-sky-700">{currency} {calculatedExpectedCash.toFixed(2)}</span>
                </div>

                {/* Other Payment Tender Channels Summary */}
                <div className="pt-2 mt-2 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-[11px]">
                  <div className="bg-white p-2 rounded-lg border border-slate-200">
                    <span className="text-slate-500 block text-[10px]">Card (POS)</span>
                    <span className="font-bold text-indigo-700 font-mono">{currency} {(currentShift.cardSales || 0).toFixed(2)}</span>
                  </div>
                  <div className="bg-white p-2 rounded-lg border border-slate-200">
                    <span className="text-slate-500 block text-[10px]">Khata / Credit</span>
                    <span className="font-bold text-amber-700 font-mono">{currency} {(currentShift.creditSales || 0).toFixed(2)}</span>
                  </div>
                  <div className="bg-white p-2 rounded-lg border border-slate-200">
                    <span className="text-slate-500 block text-[10px]">Cheques</span>
                    <span className="font-bold text-emerald-700 font-mono">{currency} {(currentShift.chequeSales || 0).toFixed(2)}</span>
                  </div>
                  <div className="bg-white p-2 rounded-lg border border-slate-200">
                    <span className="text-slate-500 block text-[10px]">Gross Sales</span>
                    <span className="font-bold text-slate-900 font-mono">{currency} {(currentShift.totalSalesAmount || 0).toFixed(2)}</span>
                  </div>
                </div>
              </div>

              <form onSubmit={handleEndShiftSubmit} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Actual Counted Cash in Drawer ({currency}) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowDenominations(!showDenominations)}
                      className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 underline cursor-pointer"
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>{showDenominations ? 'Hide Cash Denominations' : 'Denomination Counter'}</span>
                    </button>
                  </div>

                  {/* Cash Denomination Calculator */}
                  {showDenominations && (
                    <div className="p-3 mb-3 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-indigo-900 border-b border-indigo-200 pb-1.5">
                        <span>Cash Note / Coin Denomination Breakdown</span>
                        <span className="font-mono text-indigo-700">Total: {currency} {countedDenominationTotal.toFixed(2)}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                        {['5000', '2000', '1000', '500', '200', '100', '50', '20', '10'].map((denom) => (
                          <div key={denom} className="bg-white p-1.5 rounded-lg border border-indigo-200">
                            <span className="text-[10px] font-bold text-slate-600 block">{currency} {denom} Notes</span>
                            <input
                              type="number"
                              min="0"
                              placeholder="0"
                              value={denominations[denom] || ''}
                              onChange={(e) =>
                                setDenominations({
                                  ...denominations,
                                  [denom]: parseInt(e.target.value) || 0,
                                })
                              }
                              className="w-full px-1.5 py-0.5 border border-slate-300 rounded font-mono text-center text-xs"
                            />
                            <span className="text-[9px] text-slate-400 block text-right mt-0.5 font-mono">
                              = {currency} {((parseFloat(denom) || 0) * (denominations[denom] || 0)).toFixed(0)}
                            </span>
                          </div>
                        ))}
                        <div className="bg-white p-1.5 rounded-lg border border-indigo-200">
                          <span className="text-[10px] font-bold text-slate-600 block">Total Coins ({currency})</span>
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            placeholder="0"
                            value={denominations.coins || ''}
                            onChange={(e) =>
                              setDenominations({
                                ...denominations,
                                coins: parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-full px-1.5 py-0.5 border border-slate-300 rounded font-mono text-center text-xs"
                          />
                          <span className="text-[9px] text-slate-400 block text-right mt-0.5 font-mono">
                            = {currency} {(denominations.coins || 0).toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setDenominations({
                              '5000': 0,
                              '2000': 0,
                              '1000': 0,
                              '500': 0,
                              '200': 0,
                              '100': 0,
                              '50': 0,
                              '20': 0,
                              '10': 0,
                              coins: 0,
                            })
                          }
                          className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-700"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={applyDenominationCount}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-2xs"
                        >
                          Apply Count ({currency} {countedDenominationTotal.toFixed(2)})
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-slate-400 font-bold text-xs">{currency}</span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={actualCashAtClose}
                      onChange={(e) => setActualCashAtClose(parseFloat(e.target.value) || 0)}
                      className="w-full pl-10 pr-4 py-2 border-2 border-slate-300 rounded-xl text-slate-900 font-mono font-bold text-base focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  {/* Discrepancy Preview */}
                  {(() => {
                    const discrepancy = parseFloat((actualCashAtClose - calculatedExpectedCash).toFixed(2));
                    const isBalanced = discrepancy === 0;
                    const isSurplus = discrepancy > 0;
                    return (
                      <div className={`mt-2 text-xs flex items-center justify-between p-2.5 rounded-xl border ${
                        isBalanced
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : isSurplus
                          ? 'bg-sky-50 border-sky-300 text-sky-900'
                          : 'bg-rose-50 border-rose-300 text-rose-900'
                      }`}>
                        <div className="flex items-center gap-1.5 font-medium">
                          {isBalanced ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-600" />
                          )}
                          <span>
                            {isBalanced
                              ? 'Drawer Perfectly Balanced (No Variance)'
                              : isSurplus
                              ? 'Cash Surplus Detected (+)'
                              : 'Cash Shortage Detected (-)'}
                          </span>
                        </div>
                        <span className="font-bold font-mono text-sm">
                          {isSurplus ? '+' : ''}{currency} {discrepancy.toFixed(2)}
                        </span>
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Closing Handover Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={closingNotes}
                    onChange={(e) => setClosingNotes(e.target.value)}
                    placeholder={`e.g. Handed over ${currency} 200 float to evening shift cashier, deposited balance into safe`}
                    className="w-full p-2.5 border border-slate-300 rounded-xl text-sm focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-sm font-semibold transition-colors"
                  >
                    Keep Shift Open
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-sm font-bold shadow-sm flex items-center gap-2 transition-all active:scale-95"
                  >
                    <Square className="w-4 h-4 fill-white" />
                    Close Shift & Handover
                  </button>
                </div>
              </form>
            </div>
          ) : (
            /* No Active Shift: Start Shift Form */
            <form onSubmit={handleStartShiftSubmit} className="space-y-5">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                  <Calculator className="w-4 h-4 text-emerald-700" />
                  <span>Start New POS Terminal Shift</span>
                </div>
                <p className="text-xs text-emerald-800 mt-1">
                  Logging in as <span className="font-bold">{currentUser?.name}</span> at{' '}
                  <span className="font-bold">{currentLocation.name}</span>. Shift start records exact login time,
                  duration, and tracks cash drawer balance after deducting expenses.
                </p>
              </div>

              {/* Authorized POS Terminal Selection */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Monitor className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Authorized POS Terminal *</span>
                  </label>
                  {(currentUser?.role === 'super_admin' || currentUser?.role === 'branch_admin' || currentUser?.role === 'store_manager') && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigateTo('settings', { subTab: 'pos_terminals' });
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                      title="Manage authorized terminals in Settings"
                    >
                      Manage in Settings
                    </button>
                  )}
                </div>

                <div className="relative">
                  <select
                    value={selectedCounter}
                    onChange={(e) => setSelectedCounter(e.target.value)}
                    className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:border-sky-500 focus:outline-hidden"
                  >
                    {activeTerminals.map((term) => {
                      const isOccupied = shifts.some(
                        (s) => s.status === 'open' && s.counterName === term.name && s.operatorId !== currentUser?.id
                      );
                      return (
                        <option key={term.id} value={term.name}>
                          {term.code ? `[${term.code}] ` : ''}{term.name} {isOccupied ? '(In Use)' : '(Available)'}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                  <span>Terminals are managed exclusively in Settings &gt; POS Terminals.</span>
                  <span className="text-indigo-600 font-medium">
                    {activeTerminals.length} Authorized Terminal{activeTerminals.length !== 1 ? 's' : ''}
                  </span>
                </div>
              </div>

              {/* Other Active Cashiers in this Branch (Multi-Cashier Overview) */}
              {shifts.filter((s) => s.locationId === currentLocation.id && s.status === 'open' && s.operatorId !== currentUser?.id).length > 0 && (
                <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                    <span className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-amber-700" />
                      <span>Other Active Cashiers in {currentLocation.name}:</span>
                    </span>
                    <span className="text-[10px] bg-amber-200 text-amber-800 px-1.5 py-0.5 rounded font-mono font-bold">
                      {shifts.filter((s) => s.locationId === currentLocation.id && s.status === 'open' && s.operatorId !== currentUser?.id).length} Active
                    </span>
                  </div>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {shifts
                      .filter((s) => s.locationId === currentLocation.id && s.status === 'open' && s.operatorId !== currentUser?.id)
                      .map((s) => (
                        <div
                          key={s.id}
                          className="p-2 bg-white rounded-lg border border-amber-200/80 flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-800">{s.operatorName}</span>
                            <span className="text-slate-500 ml-1.5 text-[11px]">({s.counterName || 'Counter 1'})</span>
                          </div>
                          <div className="text-right">
                            <span className="font-mono font-bold text-emerald-700">{currency} {(s.expectedCashAtClose || 0).toFixed(2)}</span>
                            <span className="text-[10px] text-slate-400 block">{s.totalBillsProcessed} bills</span>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* Float Source Selection */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Beginning Float Source *
                </label>

                {previousClosingFloat > 0 && previousShiftForCounter ? (
                  <div className="space-y-2.5">
                    {/* Option 1: Carried Over */}
                    <div
                      onClick={() => {
                        setFloatSource('carried_from_previous');
                        setOpeningFloat(previousClosingFloat);
                      }}
                      className={`p-3 rounded-xl border-2 cursor-pointer transition-all ${
                        floatSource === 'carried_from_previous'
                          ? 'border-emerald-600 bg-emerald-50/70 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                              floatSource === 'carried_from_previous'
                                ? 'border-emerald-600 bg-emerald-600'
                                : 'border-slate-400'
                            }`}
                          >
                            {floatSource === 'carried_from_previous' && (
                              <div className="w-1.5 h-1.5 rounded-full bg-white" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                              <span>Carried over from previous shift</span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                Recommended
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Shift #{previousShiftForCounter.shiftNumber} closed by {previousShiftForCounter.operatorName} with cash drawer balance.
                            </p>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-sm text-emerald-700">
                          {currency} {previousClosingFloat.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    {/* Option 2: New Float */}
                    <div
                      onClick={() => {
                        setFloatSource('new_float');
                        if (openingFloat === previousClosingFloat) {
                          setOpeningFloat(suggestedFloat > 0 ? suggestedFloat : 0);
                        }
                      }}
                      className={`p-3 rounded-xl border-2 cursor-pointer transition-all ${
                        floatSource === 'new_float'
                          ? 'border-indigo-600 bg-indigo-50/70 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                              floatSource === 'new_float'
                                ? 'border-indigo-600 bg-indigo-600'
                                : 'border-slate-400'
                            }`}
                          >
                            {floatSource === 'new_float' && (
                              <div className="w-1.5 h-1.5 rounded-full bg-white" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900">
                              New float (Fresh drawer cash deposit)
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Starting drawer with freshly supplied float bills and coins.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Float Discrepancy Warning Notice if New Float is selected when cash remained */}
                    {floatSource === 'new_float' && (
                      <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl flex items-start gap-2.5 animate-in fade-in duration-150">
                        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-900">
                          <p className="font-bold">
                            Leftover Cash Drawer Audit Alert:
                          </p>
                          <p className="mt-0.5 text-amber-800">
                            The previous shift left <span className="font-bold font-mono">{currency} {previousClosingFloat.toFixed(2)}</span> in this counter's drawer.
                            Starting with a new float will trigger an audit alert on the Super Admin and Store Manager dashboards to verify the removal of leftover cash.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-slate-800">New Float (Standard Opening)</span>
                      <span className="text-[11px] text-slate-500 block">
                        No previous shift drawer balance found for this terminal. Enter initial float.
                      </span>
                    </div>
                    {suggestedFloat > 0 && (
                      <button
                        type="button"
                        onClick={() => setOpeningFloat(suggestedFloat)}
                        className="px-2.5 py-1 text-xs bg-sky-100 hover:bg-sky-200 text-sky-800 font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        Use {currency} {suggestedFloat.toFixed(0)}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Opening Float Amount */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Opening Float Amount ({currency}) *
                  </label>
                  {floatSource === 'carried_from_previous' && (
                    <span className="text-[11px] text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded-full">
                      Carried Over From Drawer
                    </span>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-400 font-bold text-xs">{currency}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={openingFloat}
                    onChange={(e) => setOpeningFloat(parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                    disabled={floatSource === 'carried_from_previous'}
                    className={`w-full pl-10 pr-4 py-2.5 border-2 rounded-xl text-slate-900 font-mono font-bold text-base focus:border-sky-500 focus:outline-none ${
                      floatSource === 'carried_from_previous'
                        ? 'bg-slate-50 border-emerald-300 text-emerald-950 cursor-not-allowed'
                        : 'bg-white border-slate-300'
                    }`}
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {floatSource === 'carried_from_previous'
                    ? 'Amount carried forward directly from previous shift closing balance. Switch to "New float" above to enter a custom amount.'
                    : 'Enter physical cash bills and coins placed into cash drawer for giving change.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Shift Notes (Optional)
                </label>
                <input
                  type="text"
                  value={startNotes}
                  onChange={(e) => setStartNotes(e.target.value)}
                  placeholder="e.g. Morning counter shift, drawer checked"
                  className="w-full p-2.5 border border-slate-300 rounded-xl text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-sm font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-md flex items-center gap-2 transition-all active:scale-95"
                >
                  <Play className="w-4 h-4 fill-white" />
                  Start Shift with Float
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
