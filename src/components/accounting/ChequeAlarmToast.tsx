import React, { useState } from 'react';
import { BellRing, CheckCircle2, Clock, EyeOff, ChevronDown } from 'lucide-react';
import { ChequeRecord } from '../../types';
import { formatMoney, getEffectiveReminderConfig, SnoozeOption } from '../../utils/chequeManagerUtils';

interface ChequeAlarmToastProps {
  dueCheques: ChequeRecord[];
  currencySymbol: string;
  onSnooze: (cheque: ChequeRecord, option: SnoozeOption, customDateTime?: string) => void;
  onDismiss: (cheque: ChequeRecord) => void;
  onDone: (cheque: ChequeRecord) => void;
  onOpenCheque: (cheque: ChequeRecord) => void;
}

export const ChequeAlarmToast: React.FC<ChequeAlarmToastProps> = ({
  dueCheques,
  currencySymbol,
  onSnooze,
  onDismiss,
  onDone,
  onOpenCheque,
}) => {
  const [showSnoozeMenuFor, setShowSnoozeMenuFor] = useState<string | null>(null);

  if (!dueCheques || dueCheques.length === 0) return null;

  const visible = dueCheques.slice(0, 2);
  const extraCount = dueCheques.length - visible.length;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2.5 w-[340px] max-w-[calc(100vw-2rem)]">
      {visible.map((chq) => {
        const cfg = getEffectiveReminderConfig(chq);
        const repeatLabel =
          cfg?.repeatMode === 'hourly'
            ? 'Repeats hourly until Done'
            : cfg?.repeatMode === 'daily'
            ? 'Repeats daily until Done'
            : 'Active until Done';

        return (
          <div
            key={chq.id}
            className="bg-slate-900 text-white rounded-xl shadow-2xl border border-amber-400/50 p-3.5 animate-in slide-in-from-bottom-4"
          >
            <div className="flex items-start gap-2.5">
              <div className="p-2 rounded-lg bg-amber-500/20 text-amber-300 shrink-0 mt-0.5">
                <BellRing className="w-4 h-4 animate-pulse" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenCheque(chq)}
                    className="text-xs font-bold text-amber-300 hover:underline truncate"
                  >
                    Cheque #{chq.chequeNumber}
                  </button>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 shrink-0">
                    {chq.type === 'received' ? 'Received' : 'Issued'}
                  </span>
                </div>
                <p className="text-sm font-semibold text-white truncate mt-0.5">{chq.partyName}</p>
                <p className="text-xs text-slate-300 mt-0.5">
                  {formatMoney(chq.amount, currencySymbol)} • Due {chq.dueDate}
                </p>
                {cfg?.notes && (
                  <p className="text-[11px] text-slate-300/90 mt-1 line-clamp-2 italic">"{cfg.notes}"</p>
                )}
                <p className="text-[10px] text-amber-200/80 mt-1">{repeatLabel}</p>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5 relative">
              <button
                type="button"
                onClick={() => onDone(chq)}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Done
              </button>

              <div className="relative flex-1">
                <button
                  type="button"
                  onClick={() => setShowSnoozeMenuFor((cur) => (cur === chq.id ? null : chq.id))}
                  className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold transition-colors"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Snooze
                  <ChevronDown className="w-3 h-3" />
                </button>
                {showSnoozeMenuFor === chq.id && (
                  <div className="absolute bottom-full mb-1.5 right-0 bg-white text-slate-800 rounded-lg shadow-xl border border-slate-200 py-1 w-36 z-10">
                    {(
                      [
                        ['10m', '10 minutes'],
                        ['30m', '30 minutes'],
                        ['1h', '1 hour'],
                        ['2h', '2 hours'],
                        ['tomorrow', 'Tomorrow 9 AM'],
                      ] as Array<[SnoozeOption, string]>
                    ).map(([opt, label]) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setShowSnoozeMenuFor(null);
                          onSnooze(chq, opt);
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs hover:bg-slate-100 font-medium"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onDismiss(chq)}
                title="Hide alert temporarily (does NOT complete or stop repeating reminders)"
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-medium transition-colors"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Dismiss
              </button>
            </div>
          </div>
        );
      })}
      {extraCount > 0 && (
        <div className="text-center text-[11px] font-semibold bg-slate-800 text-amber-300 rounded-lg py-1.5 px-3 border border-slate-700 shadow">
          +{extraCount} more active cheque reminder{extraCount === 1 ? '' : 's'}
        </div>
      )}
    </div>
  );
};
