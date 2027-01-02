import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  History,
  Repeat,
  X,
} from 'lucide-react';
import {
  ChequeRecord,
  ChequeReminderConfig,
  ChequeReminderPreset,
  ChequeReminderRepeatMode,
} from '../../types';
import {
  applyReminderAction,
  buildReminderConfigFromPreset,
  computeSnoozeTarget,
  formatMoney,
  getEffectiveReminderConfig,
  SnoozeOption,
} from '../../utils/chequeManagerUtils';

interface ChequeReminderModalProps {
  cheque: ChequeRecord;
  currencySymbol: string;
  actorName: string;
  onClose: () => void;
  onSaveConfig: (chequeId: string, config: ChequeReminderConfig) => void;
}

function toDatetimeLocalInput(iso?: string): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 60 * 60 * 1000);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const ChequeReminderModal: React.FC<ChequeReminderModalProps> = ({
  cheque,
  currencySymbol,
  actorName,
  onClose,
  onSaveConfig,
}) => {
  const existing = useMemo(() => getEffectiveReminderConfig(cheque), [cheque]);
  const [preset, setPreset] = useState<ChequeReminderPreset>(existing?.preset || '3d_before');
  const [customDateTime, setCustomDateTime] = useState<string>(
    toDatetimeLocalInput(existing?.scheduledAt)
  );
  const [repeatMode, setRepeatMode] = useState<ChequeReminderRepeatMode>(
    existing?.repeatMode || 'none'
  );
  const [repeatUntilDate, setRepeatUntilDate] = useState<string>(
    existing?.repeatUntilDate || ''
  );
  const [notes, setNotes] = useState<string>(existing?.notes || cheque.reminderNotes || '');
  const [customSnoozeDT, setCustomSnoozeDT] = useState<string>(
    toDatetimeLocalInput(new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString())
  );

  const history = useMemo(
    () => [...(existing?.history || [])].reverse(),
    [existing]
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cfg = buildReminderConfigFromPreset({
      dueDate: cheque.dueDate,
      preset,
      customDateTime,
      repeatMode,
      repeatUntilDate: repeatUntilDate || undefined,
      notes: notes.trim() || undefined,
      actor: actorName,
      existingHistory: existing?.history || [],
    });
    onSaveConfig(cheque.id, cfg);
    onClose();
  };

  const handleSnooze = (option: SnoozeOption) => {
    const baseCfg =
      existing ||
      buildReminderConfigFromPreset({
        dueDate: cheque.dueDate,
        preset,
        customDateTime,
        repeatMode,
        repeatUntilDate: repeatUntilDate || undefined,
        notes: notes.trim() || undefined,
        actor: actorName,
      });
    const snoozedUntil = computeSnoozeTarget(option, option === 'custom' ? customSnoozeDT : undefined);
    const updated = applyReminderAction({
      config: baseCfg,
      action: 'snooze',
      snoozedUntil,
      actor: actorName,
    });
    onSaveConfig(cheque.id, updated);
    onClose();
  };

  const handleMarkDone = () => {
    const baseCfg =
      existing ||
      buildReminderConfigFromPreset({
        dueDate: cheque.dueDate,
        preset,
        customDateTime,
        repeatMode,
        notes: notes.trim() || undefined,
        actor: actorName,
      });
    const updated = applyReminderAction({
      config: baseCfg,
      action: 'done',
      actor: actorName,
      note: 'Completed by user',
    });
    onSaveConfig(cheque.id, updated);
    onClose();
  };

  const presetOptions: Array<{ id: ChequeReminderPreset; label: string }> = [
    { id: '7d_before', label: '7 days before' },
    { id: '3d_before', label: '3 days before' },
    { id: '1d_before', label: '1 day before' },
    { id: 'on_date', label: 'On cheque date' },
    { id: 'custom', label: 'Custom date & time' },
  ];

  const eventBadge = (ev: string) => {
    switch (ev) {
      case 'completed':
        return 'bg-emerald-100 text-emerald-800';
      case 'snoozed':
        return 'bg-blue-100 text-blue-800';
      case 'dismissed':
        return 'bg-amber-100 text-amber-800';
      case 'missed':
        return 'bg-red-100 text-red-800';
      case 'triggered':
        return 'bg-purple-100 text-purple-800';
      case 'expiry_scheduled':
        return 'bg-orange-100 text-orange-800';
      default:
        return 'bg-slate-100 text-slate-700';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-100 text-amber-700">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Alarm Reminder — #{cheque.chequeNumber}
              </h3>
              <p className="text-xs text-slate-500">
                {cheque.partyName} • {formatMoney(cheque.amount, currencySymbol)} • Due {cheque.dueDate}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
            <strong>Alarm rule:</strong> Dismissing a notification only hides it temporarily and never completes the reminder. Only pressing <strong>Done</strong> stops repeating alarms.
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Reminder Schedule Preset
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {presetOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreset(opt.id)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                      preset === opt.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {preset === 'custom' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Custom Date &amp; Time
                </label>
                <input
                  type="datetime-local"
                  value={customDateTime}
                  onChange={(e) => setCustomDateTime(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-slate-900/20 focus:border-slate-900"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  <Repeat className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                  Repeat Until Done
                </label>
                <select
                  value={repeatMode}
                  onChange={(e) => setRepeatMode(e.target.value as ChequeReminderRepeatMode)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="none">Once (stays active until Done)</option>
                  <option value="hourly">Repeat every hour</option>
                  <option value="daily">Repeat every day</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Repeat Until Date (Optional)
                </label>
                <input
                  type="date"
                  value={repeatUntilDate}
                  onChange={(e) => setRepeatUntilDate(e.target.value)}
                  disabled={repeatMode === 'none'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Reminder Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Call customer before depositing, verify signature..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
              >
                Save Alarm Schedule
              </button>
              {existing && !existing.completedAt && (
                <button
                  type="button"
                  onClick={handleMarkDone}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Mark Done (Stop Alarm)
                </button>
              )}
            </div>
          </form>

          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              Flexible Snooze
            </h4>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['10m', '10 min'],
                  ['30m', '30 min'],
                  ['1h', '1 hour'],
                  ['2h', '2 hours'],
                  ['tomorrow', 'Tomorrow 9 AM'],
                ] as Array<[SnoozeOption, string]>
              ).map(([opt, label]) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleSnooze(opt)}
                  className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <input
                type="datetime-local"
                value={customSnoozeDT}
                onChange={(e) => setCustomSnoozeDT(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
              />
              <button
                type="button"
                onClick={() => handleSnooze('custom')}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0"
              >
                Snooze to Time
              </button>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5 mb-2">
              <History className="w-3.5 h-3.5 text-slate-500" />
              Reminder History ({history.length})
            </h4>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No reminder activity logged yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-start justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase mr-2 ${eventBadge(h.event)}`}
                      >
                        {h.event.replace('_', ' ')}
                      </span>
                      <span className="text-slate-700">{h.note || '-'}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                      {new Date(h.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
