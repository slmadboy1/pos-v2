import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PosTerminal } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  Monitor,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Store,
  MapPin,
  Clock,
  ShieldCheck,
  Power,
  RotateCcw,
  Info,
  DollarSign,
  Cloud,
} from 'lucide-react';

export const PosTerminalsSettingsTab: React.FC = () => {
  const {
    locations,
    storeSettings,
    posTerminals,
    addPosTerminal,
    updatePosTerminal,
    deletePosTerminal,
    shifts,
    currentUser,
    isDummyAdminActive,
    cloudDbSyncState,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);
  const isSuperAdmin = currentUser.role === 'super_admin' || isDummyAdminActive;

  // Modal States
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingTerminal, setEditingTerminal] = useState<PosTerminal | null>(null);
  const [terminalToDelete, setTerminalToDelete] = useState<PosTerminal | null>(null);

  // Form State
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formLocationId, setFormLocationId] = useState('all');
  const [formNotes, setFormNotes] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  const showNotification = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3000);
  };

  const openAddModal = () => {
    const nextNum = posTerminals.length + 1;
    setFormName(`Counter ${nextNum}`);
    setFormCode(`POS-${String(nextNum).padStart(2, '0')}`);
    setFormLocationId('all');
    setFormNotes('');
    setFormActive(true);
    setErrorMessage(null);
    setShowAddModal(true);
  };

  const openEditModal = (term: PosTerminal) => {
    setEditingTerminal(term);
    setFormName(term.name);
    setFormCode(term.code);
    setFormLocationId(term.locationId || 'all');
    setFormNotes(term.notes || '');
    setFormActive(term.isActive);
    setErrorMessage(null);
  };

  const handleSaveAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setErrorMessage('Please enter a terminal counter name.');
      return;
    }
    const loc = locations.find((l) => l.id === formLocationId);
    addPosTerminal({
      name: formName.trim(),
      code: formCode.trim() || `POS-${String(posTerminals.length + 1).padStart(2, '0')}`,
      locationId: formLocationId,
      locationName: formLocationId === 'all' ? 'All Branches' : loc?.name,
      isActive: formActive,
      notes: formNotes.trim(),
    });
    setShowAddModal(false);
    showNotification(`Terminal "${formName.trim()}" created successfully and synced to Cloud DB!`);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTerminal) return;
    if (!formName.trim()) {
      setErrorMessage('Please enter a terminal counter name.');
      return;
    }
    const loc = locations.find((l) => l.id === formLocationId);
    updatePosTerminal(editingTerminal.id, {
      name: formName.trim(),
      code: formCode.trim(),
      locationId: formLocationId,
      locationName: formLocationId === 'all' ? 'All Branches' : loc?.name,
      isActive: formActive,
      notes: formNotes.trim(),
    });
    setEditingTerminal(null);
    showNotification(`Terminal "${formName.trim()}" updated and synced across all registers!`);
  };

  const handleConfirmDelete = () => {
    if (!terminalToDelete) return;
    const res = deletePosTerminal(terminalToDelete.id);
    if (!res.success) {
      setErrorMessage(res.error || 'Failed to delete terminal');
      return;
    }
    showNotification(`Terminal "${terminalToDelete.name}" deleted.`);
    setTerminalToDelete(null);
    setErrorMessage(null);
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed top-5 right-5 z-50 bg-emerald-700 text-white px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 text-xs font-bold animate-in fade-in slide-in-from-top-4">
          <CheckCircle2 className="w-4 h-4 text-emerald-200" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 rounded-2xl text-white shadow-sm border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
              <Monitor className="w-5 h-5" />
            </span>
            <h2 className="text-lg font-black tracking-tight">POS Terminals & Counter Registers</h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Settings Only Control
            </span>
          </div>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Centralized master catalog for billing terminals. All physical cash registers, tablets, and desktop workstations select from this authorized list when starting a shift. Terminal setup cannot be modified during active checkout.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer hover:shadow-md"
          >
            <Plus className="w-4 h-4" />
            <span>Add POS Terminal</span>
          </button>
        </div>
      </div>

      {/* Cloud DB & Multi-Device Sync Notice */}
      <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl flex items-start gap-3">
        <div className="p-2 bg-sky-600 text-white rounded-lg mt-0.5 shrink-0">
          <Cloud className="w-4 h-4" />
        </div>
        <div className="flex-1 text-xs">
          <div className="font-bold text-sky-950 flex items-center gap-2">
            <span>Cloud Database Multi-Device Roaming Enabled</span>
            <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-sky-200 text-sky-800">
              Live DB Sync
            </span>
          </div>
          <p className="text-sky-800 mt-0.5 leading-relaxed">
            When a cashier starts a shift on any workstation or counter, the shift and beginning cash float are saved directly to the database. If the user logs in from another laptop, tablet, or phone, the active shift is automatically detected without asking for the beginning float again.
          </p>
        </div>
      </div>

      {/* Summary KPI Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
            Total Terminals
          </span>
          <span className="text-xl font-black text-slate-900">{posTerminals.length}</span>
        </div>

        <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
            Active Registers
          </span>
          <span className="text-xl font-black text-emerald-600">
            {posTerminals.filter((t) => t.isActive).length}
          </span>
        </div>

        <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
            Currently In-Use (Live Shifts)
          </span>
          <span className="text-xl font-black text-indigo-600">
            {
              posTerminals.filter((t) =>
                shifts.some((s) => s.status === 'open' && (s.counterName === t.name || s.counterId === t.id))
              ).length
            }
          </span>
        </div>

        <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
            Shift Float Control
          </span>
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1 mt-1">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Strict DB Verification</span>
          </span>
        </div>
      </div>

      {/* Terminals Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              Authorized Billing Terminals List
            </h3>
            <p className="text-[11px] text-slate-500">
              Only active terminals configured here appear in the cashier shift login dropdown.
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500 font-mono">
            {posTerminals.length} Terminals Registered
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px] font-bold">
              <tr>
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Terminal Name</th>
                <th className="py-3 px-4">Assigned Branch</th>
                <th className="py-3 px-4">Current Status</th>
                <th className="py-3 px-4">Live Shift / Cash Drawer</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {posTerminals.map((term) => {
                const activeShift = shifts.find(
                  (s) => s.status === 'open' && (s.counterName === term.name || s.counterId === term.id)
                );
                const lastClosedShift = shifts.find(
                  (s) => s.status === 'closed' && (s.counterName === term.name || s.counterId === term.id)
                );
                const assignedLoc = locations.find((l) => l.id === term.locationId);

                return (
                  <tr key={term.id} className="hover:bg-slate-50/80 transition-colors">
                    {/* Code */}
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">
                      <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-800 text-[11px]">
                        {term.code}
                      </span>
                    </td>

                    {/* Name & Notes */}
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                        <Store className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{term.name}</span>
                      </div>
                      {term.notes && (
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{term.notes}</p>
                      )}
                    </td>

                    {/* Location */}
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1 text-slate-700">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        <span className="font-medium">
                          {term.locationId === 'all' || !term.locationId
                            ? 'All Branches (Floating)'
                            : assignedLoc?.name || term.locationName || term.locationId}
                        </span>
                      </div>
                    </td>

                    {/* Status */}
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => updatePosTerminal(term.id, { isActive: !term.isActive })}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                          term.isActive
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                        }`}
                        title="Click to toggle active/inactive"
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            term.isActive ? 'bg-emerald-600' : 'bg-slate-500'
                          }`}
                        />
                        <span>{term.isActive ? 'Active' : 'Disabled'}</span>
                      </button>
                    </td>

                    {/* Live Shift State */}
                    <td className="py-3 px-4">
                      {activeShift ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 text-[11px] font-semibold">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span>
                            <strong>In Use:</strong> Shift #{activeShift.shiftNumber} ({activeShift.operatorName})
                          </span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500">
                          {lastClosedShift ? (
                            <span>
                              Closed • Last Float: {currency}{' '}
                              {(
                                lastClosedShift.actualCashAtClose ?? lastClosedShift.expectedCashAtClose ?? 0
                              ).toFixed(2)}
                            </span>
                          ) : (
                            <span className="text-slate-400">Ready for next shift</span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(term)}
                          className="p-1.5 rounded-lg text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                          title="Edit Terminal Settings"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTerminalToDelete(term);
                            setErrorMessage(null);
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete Terminal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Policy Callout Card */}
      <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-xl flex items-start gap-3 text-xs text-amber-900">
        <Info className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
        <div className="space-y-1">
          <p className="font-bold">Strict Shift & Float Security Policy:</p>
          <p className="text-amber-800 leading-relaxed text-[11px]">
            • Terminals can only be created, renamed, or deactivated from this Settings panel. Cashiers in the POS window are restricted to picking an authorized terminal.<br />
            • When starting a shift, cashiers are prompted whether they are carrying over leftover cash from the previous shift or starting a new float.<br />
            • If the previous shift left cash in the drawer, but the cashier attempts to start with a new float, the system immediately registers a <strong>Float Discrepancy Alert</strong> on both the Super Admin and Store Manager dashboards for audit verification.
          </p>
        </div>
      </div>

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-indigo-400" />
                <h3 className="font-bold text-sm">Add New POS Terminal</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveAdd} className="p-5 space-y-4 text-xs">
              {errorMessage && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Terminal Counter Name *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Counter 5 (Saree Lounge)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Terminal Code *</label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="e.g. POS-05"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Branch Assignment</label>
                  <select
                    value={formLocationId}
                    onChange={(e) => setFormLocationId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  >
                    <option value="all">All Branches (Floating)</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Notes / Description (Optional)</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="e.g. Main floor terminal with thermal printer and dual cash drawer"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="add_active"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                />
                <label htmlFor="add_active" className="font-semibold text-slate-700 cursor-pointer">
                  Activate terminal immediately for shift login
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-slate-700 font-semibold hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold shadow-xs transition-colors"
                >
                  Save & Register Terminal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingTerminal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-amber-400" />
                <h3 className="font-bold text-sm">Edit POS Terminal: {editingTerminal.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingTerminal(null)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4 text-xs">
              {errorMessage && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Terminal Counter Name *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Terminal Code *</label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Branch Assignment</label>
                  <select
                    value={formLocationId}
                    onChange={(e) => setFormLocationId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  >
                    <option value="all">All Branches (Floating)</option>
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Notes / Description</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="edit_active"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                />
                <label htmlFor="edit_active" className="font-semibold text-slate-700 cursor-pointer">
                  Terminal is Active and available for shift login
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTerminal(null)}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-slate-700 font-semibold hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold shadow-xs transition-colors"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {terminalToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-sm w-full shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="p-2.5 rounded-xl bg-rose-50">
                <Trash2 className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-sm text-slate-900">Delete POS Terminal?</h3>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete terminal <strong>"{terminalToDelete.name}"</strong> ({terminalToDelete.code})? It will be removed from Settings and cashiers will no longer be able to open shifts on this counter.
            </p>

            {errorMessage && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 font-semibold text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setTerminalToDelete(null);
                  setErrorMessage(null);
                }}
                className="px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold shadow-xs"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
