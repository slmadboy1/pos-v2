import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { ActivityLog } from '../../types';
import {
  ListChecks,
  Search,
  Filter,
  User,
  Clock,
  X,
  Download,
  Trash2,
  Edit3,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  Lock,
  RefreshCw,
  KeyRound,
  FileText,
  Cloud,
} from 'lucide-react';
import { sanitizeCsvField } from '../../utils/securityUtils';

interface ActivityLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ActivityLogsModal: React.FC<ActivityLogsModalProps> = ({ isOpen, onClose }) => {
  const { activityLogs, deleteActivityLog, clearAllActivityLogs, currentUser, currentUserId, staffUsers, checkModuleFeature } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedActionType, setSelectedActionType] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'deleted' | 'edited' | 'standard'>('all');
  const [selectedUserId, setSelectedUserId] = useState<string>('all');
  const [shiftFilterMode, setShiftFilterMode] = useState<'all' | 'since_shift'>('all');

  // Triple confirmation modal states
  const [targetLogToDelete, setTargetLogToDelete] = useState<ActivityLog | null>(null);
  const [isBulkClearMode, setIsBulkClearMode] = useState(false);
  const [confirmationStep, setConfirmationStep] = useState<1 | 2 | 3>(1);
  const [complianceAcknowledged, setComplianceAcknowledged] = useState(false);
  const [authInput, setAuthInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isExecutingDelete, setIsExecutingDelete] = useState(false);

  // Check if active user is Super Admin or granted log purge permission
  const activeUserObj = staffUsers.find((u) => u.id === currentUserId) || currentUser;
  const isSuperAdmin = activeUserObj?.role === 'super_admin' || currentUserId === 'usr_superadmin';
  const canDeleteLogs = isSuperAdmin || checkModuleFeature('settings', 'activity_logs_delete');

  const isLogSecurityAlert = (log: ActivityLog): boolean => {
    return (
      log.actionType === 'false_return_attempt' ||
      log.actionType === 'fraud_scan_detected' ||
      log.actionType === 'manual_stock_adjusted' ||
      log.actionType === 'below_cost_sale' ||
      log.actionType === 'below_cost_pricing' ||
      log.severity === 'critical'
    );
  };

  // Helper functions to detect deleted and edited entries
  const isLogDeleted = (log: ActivityLog): boolean => {
    if (log.isDeletedAction) return true;
    const searchTerms = ['delete', 'remove', 'void', 'return', 'cancel', 'purge', 'drop'];
    const typeStr = (log.actionType || '').toLowerCase();
    const summaryStr = (log.summary || '').toLowerCase();
    return searchTerms.some((term) => typeStr.includes(term) || summaryStr.includes(term));
  };

  const isLogEdited = (log: ActivityLog): boolean => {
    if (isLogDeleted(log)) return false; // deletions take visual precedence
    if (log.isEditedAction) return true;
    const searchTerms = ['edit', 'update', 'modify', 'change', 'adjust', 'revision', 'override'];
    const typeStr = (log.actionType || '').toLowerCase();
    const summaryStr = (log.summary || '').toLowerCase();
    return searchTerms.some((term) => typeStr.includes(term) || summaryStr.includes(term));
  };

  const selectedUserObj = useMemo(() => {
    if (selectedUserId === 'all') return null;
    return staffUsers.find((u) => u.id === selectedUserId) || null;
  }, [selectedUserId, staffUsers]);

  // Normalize rows from both MySQL (action/actorId/performedBy/targetId) and Firestore (actionType/operatorId/operatorName/referenceId)
  const normalizedLogs = useMemo<ActivityLog[]>(() => {
    return (Array.isArray(activityLogs) ? activityLogs : []).map((raw) => {
      const r = raw as ActivityLog & {
        action?: string;
        actorId?: string;
        performedBy?: string;
        targetId?: string;
      };
      return {
        ...r,
        id: String(r.id || ''),
        timestamp: String(r.timestamp || ''),
        actionType: String(r.actionType || r.action || 'system') as ActivityLog['actionType'],
        operatorId: String(r.operatorId || r.actorId || ''),
        operatorName: String(r.operatorName || r.performedBy || 'System'),
        summary: String(r.summary || ''),
        details: r.details ? String(r.details) : undefined,
        referenceId: r.referenceId || r.targetId ? String(r.referenceId || r.targetId) : undefined,
      };
    });
  }, [activityLogs]);

  // Compute the selected user's latest shift start event timestamp
  const latestShiftStartLog = useMemo(() => {
    if (!selectedUserObj) return null;
    const shiftLogs = normalizedLogs.filter(
      (l) =>
        (l.operatorId === selectedUserObj.id ||
          (l.operatorName || '').toLowerCase() === selectedUserObj.name.toLowerCase()) &&
        l.actionType === 'shift_start'
    );
    if (shiftLogs.length === 0) return null;
    return shiftLogs.reduce((latest, current) => {
      return new Date(current.timestamp).getTime() > new Date(latest.timestamp).getTime() ? current : latest;
    });
  }, [normalizedLogs, selectedUserObj]);

  const filteredLogs = useMemo(() => {
    return normalizedLogs.filter((log) => {
      // User / Operator filter
      if (selectedUserObj) {
        const matchesUser =
          log.operatorId === selectedUserObj.id ||
          (log.operatorName || '').toLowerCase() === selectedUserObj.name.toLowerCase();
        if (!matchesUser) return false;

        // If 'since_shift' filter is active, only include events from latest shift_start onwards
        if (shiftFilterMode === 'since_shift' && latestShiftStartLog) {
          const logTime = new Date(log.timestamp).getTime();
          const shiftStartTime = new Date(latestShiftStartLog.timestamp).getTime();
          if (logTime < shiftStartTime) return false;
        }
      }

      // Type dropdown filter
      const matchesType = selectedActionType === 'all' || log.actionType === selectedActionType;

      // Status pill filter (highlighted category)
      let matchesStatus = true;
      if (statusFilter === 'deleted') {
        matchesStatus = isLogDeleted(log);
      } else if (statusFilter === 'edited') {
        matchesStatus = isLogEdited(log);
      } else if (statusFilter === 'standard') {
        matchesStatus = !isLogDeleted(log) && !isLogEdited(log);
      }

      // Search keyword filter
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (log.summary || '').toLowerCase().includes(q) ||
        (log.details && log.details.toLowerCase().includes(q)) ||
        (log.operatorName || '').toLowerCase().includes(q) ||
        (log.referenceId && log.referenceId.toLowerCase().includes(q)) ||
        (log.id || '').toLowerCase().includes(q);

      return matchesType && matchesStatus && matchesSearch;
    });
  }, [normalizedLogs, selectedUserObj, shiftFilterMode, latestShiftStartLog, selectedActionType, statusFilter, searchQuery]);

  // Statistics for selected user
  const userActionStats = useMemo(() => {
    if (!selectedUserObj) return null;
    const allUserLogs = normalizedLogs.filter(
      (l) =>
        l.operatorId === selectedUserObj.id ||
        (l.operatorName || '').toLowerCase() === selectedUserObj.name.toLowerCase()
    );
    const deletedByUser = allUserLogs.filter(isLogDeleted).length;
    const editedByUser = allUserLogs.filter(isLogEdited).length;
    const salesByUser = allUserLogs.filter((l) => l.actionType === 'sale_completed').length;
    const voidsByUser = allUserLogs.filter((l) => l.actionType === 'sale_voided' || l.actionType === 'product_returned').length;

    return {
      total: allUserLogs.length,
      deleted: deletedByUser,
      edited: editedByUser,
      sales: salesByUser,
      voids: voidsByUser,
    };
  }, [normalizedLogs, selectedUserObj]);

  const deletedCount = useMemo(() => normalizedLogs.filter(isLogDeleted).length, [normalizedLogs]);
  const editedCount = useMemo(() => normalizedLogs.filter(isLogEdited).length, [normalizedLogs]);

  const actionTypeLabels: Record<string, { label: string; badgeColor: string }> = {
    shift_start: { label: 'Shift Start', badgeColor: 'bg-emerald-100 text-emerald-800' },
    shift_end: { label: 'Shift End', badgeColor: 'bg-slate-100 text-slate-800' },
    sale_completed: { label: 'Sale Completed', badgeColor: 'bg-sky-100 text-sky-800' },
    sale_voided: { label: 'Sale Voided', badgeColor: 'bg-red-100 text-red-800' },
    product_returned: { label: 'Product Returned', badgeColor: 'bg-rose-100 text-rose-800' },
    product_exchanged: { label: 'Product Exchanged', badgeColor: 'bg-amber-100 text-amber-800' },
    bill_tracked: { label: 'Bill Note / Tracked', badgeColor: 'bg-indigo-100 text-indigo-800' },
    password_changed: { label: 'Password Changed', badgeColor: 'bg-purple-100 text-purple-800' },
    category_updated: { label: 'Category Updated', badgeColor: 'bg-blue-100 text-blue-800' },
    db_config_updated: { label: 'Database Config', badgeColor: 'bg-orange-100 text-orange-800' },
    petty_cash_expense: { label: 'Petty Cash Expense', badgeColor: 'bg-yellow-100 text-yellow-800' },
    inventory_added: { label: 'Inventory Added', badgeColor: 'bg-teal-100 text-teal-800' },
    inventory_edited: { label: 'Inventory Edited', badgeColor: 'bg-cyan-100 text-cyan-800' },
    inventory_deleted: { label: 'Inventory Deleted', badgeColor: 'bg-red-100 text-red-800' },
    bulk_csv_imported: { label: 'Bulk CSV Import', badgeColor: 'bg-violet-100 text-violet-800' },
    bulk_images_applied: { label: 'Bulk Images Match', badgeColor: 'bg-fuchsia-100 text-fuchsia-800' },
    stock_transfer_created: { label: 'Transfer Dispatched', badgeColor: 'bg-emerald-100 text-emerald-800' },
    stock_transfer_received: { label: 'Transfer Received', badgeColor: 'bg-teal-100 text-teal-800' },
    remnant_created: { label: 'Remnant Generated', badgeColor: 'bg-pink-100 text-pink-800' },
    remnant_sold: { label: 'Remnant Sold', badgeColor: 'bg-purple-100 text-purple-800' },
    supplier_created: { label: 'Supplier Created', badgeColor: 'bg-lime-100 text-lime-800' },
    supplier_updated: { label: 'Supplier Edited', badgeColor: 'bg-amber-100 text-amber-800' },
    supplier_deleted: { label: 'Supplier Deleted', badgeColor: 'bg-rose-100 text-rose-800' },
    log_deleted: { label: 'Audit Log Deleted', badgeColor: 'bg-red-200 text-red-900 border border-red-400' },
    settings_updated: { label: 'Settings Updated', badgeColor: 'bg-gray-100 text-gray-800' },
    website_chat_deleted: { label: 'Website Chat Deleted', badgeColor: 'bg-rose-100 text-rose-800' },
    website_chat_message_deleted: { label: 'Chat Message Deleted', badgeColor: 'bg-amber-100 text-amber-800' },
    website_chat_purged: { label: 'Chat TTL Purged', badgeColor: 'bg-orange-100 text-orange-800' },
    false_return_attempt: { label: 'Blocked False Return Attempt', badgeColor: 'bg-rose-200 text-rose-900 border border-rose-400' },
    fraud_scan_detected: { label: 'Fraud Scan: False Return', badgeColor: 'bg-red-200 text-red-900 border border-red-500' },
    manual_stock_adjusted: { label: 'Manual Stock Adjusted (+/-)', badgeColor: 'bg-amber-200 text-amber-950 border border-amber-400' },
    below_cost_sale: { label: 'Below-Cost POS Sale', badgeColor: 'bg-orange-200 text-orange-950 border border-orange-400' },
    below_cost_pricing: { label: 'Below-Cost Product Pricing', badgeColor: 'bg-orange-200 text-orange-950 border border-orange-400' },
    alert_resolved: { label: 'Dashboard Alert Resolved', badgeColor: 'bg-emerald-100 text-emerald-800 border border-emerald-300' },
    alert_cleared: { label: 'Dashboard Alert Cleared/Deleted', badgeColor: 'bg-slate-200 text-slate-800 border border-slate-400' },
    auto_sync: { label: 'Auto-Sync / Replication', badgeColor: 'bg-indigo-100 text-indigo-800' },
  };

  // Launch Triple Confirmation Flow for Single Log
  const handleInitiateDeleteLog = (log: ActivityLog) => {
    if (!canDeleteLogs) {
      setActionError('Access Denied: Only Super Administrators or authorized roles can delete audit logs.');
      return;
    }
    setTargetLogToDelete(log);
    setIsBulkClearMode(false);
    setConfirmationStep(1);
    setComplianceAcknowledged(false);
    setAuthInput('');
    setActionError(null);
  };

  // Launch Triple Confirmation Flow for Purging All Logs
  const handleInitiateBulkClear = () => {
    if (!canDeleteLogs) {
      setActionError('Access Denied: Only Super Administrators or authorized roles can clear audit logs.');
      return;
    }
    setTargetLogToDelete(null);
    setIsBulkClearMode(true);
    setConfirmationStep(1);
    setComplianceAcknowledged(false);
    setAuthInput('');
    setActionError(null);
  };

  const handleExecuteFinalDeletion = async () => {
    setActionError(null);
    const validPhrase = 'DELETE AUDIT LOG';
    const activePin = (activeUserObj as any)?.pin;
    const isPinMatch = Boolean(activePin && authInput.trim() === activePin);
    const isPhraseMatch = authInput.trim().toUpperCase() === validPhrase;

    if (!isPinMatch && !isPhraseMatch) {
      setActionError(`Authorization failed. Please type "${validPhrase}" or enter your Super Admin Security PIN.`);
      return;
    }

    setIsExecutingDelete(true);
    try {
      if (isBulkClearMode) {
        const res = clearAllActivityLogs();
        if (!res.success) {
          setActionError(res.error || 'Failed to clear activity logs.');
          return;
        }
        setActionSuccess('All audit log records successfully purged and audited by Super Admin.');
      } else if (targetLogToDelete) {
        const res = deleteActivityLog(targetLogToDelete.id);
        if (!res.success) {
          setActionError(res.error || 'Failed to delete activity log.');
          return;
        }
        setActionSuccess(`Audit record #${targetLogToDelete.id} permanently removed.`);
      }

      // Reset modal on success
      setTargetLogToDelete(null);
      setIsBulkClearMode(false);
      setConfirmationStep(1);
      setAuthInput('');
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      const msg = err?.message || 'Error occurred while deleting activity logs. Please retry.';
      setActionError(msg);
    } finally {
      setIsExecutingDelete(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['ID', 'Timestamp', 'Operator', 'Action Type', 'Summary', 'Details', 'Reference ID'];
    const rows = filteredLogs.map((l) => [
      sanitizeCsvField(l.id),
      sanitizeCsvField(l.timestamp),
      sanitizeCsvField(l.operatorName),
      sanitizeCsvField(l.actionType),
      sanitizeCsvField(l.summary),
      sanitizeCsvField(l.details || ''),
      sanitizeCsvField(l.referenceId || ''),
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `activity_logs_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden flex flex-col h-[90vh] animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center border border-purple-500/30">
              <ListChecks className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold">System Activity Logs & Security Audit Trail</h2>
                {isSuperAdmin ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" /> Super Admin Authorized
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-slate-700 text-slate-300 border border-slate-600 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <Lock className="w-3 h-3 text-slate-400" /> Read-Only Operator
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold flex items-center gap-1">
                  <Cloud className="w-3 h-3 text-indigo-400" /> Cloud DB Synced
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Live audit trail of all operational events. Deleted actions are highlighted in red, edited actions in amber. Only Super Admin can delete logs with triple confirmation.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canDeleteLogs && activityLogs.length > 0 && (
              <button
                type="button"
                onClick={handleInitiateBulkClear}
                className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-xs font-semibold text-rose-300 border border-rose-800 flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Super Admin Purge: Requires Triple Confirmation"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                Clear Logs
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 border border-slate-700 flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Global Notifications / Feedback */}
        {actionSuccess && (
          <div className="p-3 bg-emerald-50 border-b border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
        )}
        {actionError && !targetLogToDelete && !isBulkClearMode && (
          <div className="p-3 bg-rose-50 border-b border-rose-200 text-xs font-semibold text-rose-900 flex items-center justify-between animate-fadeIn">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button onClick={() => setActionError(null)} className="text-rose-700 hover:text-rose-900">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Highlight Filter Tabs & Search Bar */}
        <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Highlighted Categories Filter Tabs */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  statusFilter === 'all'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                All Events ({activityLogs.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('deleted')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  statusFilter === 'deleted'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'bg-rose-50 border border-rose-200 text-rose-800 hover:bg-rose-100'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Deleted Actions ({deletedCount})</span>
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('edited')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  statusFilter === 'edited'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5 text-amber-600" />
                <span>Edited Actions ({editedCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('standard')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  statusFilter === 'standard'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                Standard Records ({activityLogs.length - deletedCount - editedCount})
              </button>
            </div>

            {/* Action Type & User Filter Dropdowns */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* User / Operator Filter */}
              <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700">
                <User className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                <select
                  aria-label="Filter by user or operator"
                  value={selectedUserId}
                  onChange={(e) => {
                    setSelectedUserId(e.target.value);
                    if (e.target.value === 'all') {
                      setShiftFilterMode('all');
                    }
                  }}
                  className="text-xs bg-transparent focus:outline-none font-medium pr-1 text-slate-800"
                >
                  <option value="all">All Users / Staff ({staffUsers.length})</option>
                  {staffUsers.map((u) => {
                    const logCount = normalizedLogs.filter(
                      (l) =>
                        l.operatorId === u.id ||
                        (l.operatorName || '').toLowerCase() === u.name.toLowerCase()
                    ).length;
                    return (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.role.replace('_', ' ')}) • {logCount} logs
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Action Type Dropdown */}
              <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-700">
                <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  aria-label="Filter by action type"
                  value={selectedActionType}
                  onChange={(e) => setSelectedActionType(e.target.value)}
                  className="text-xs bg-transparent focus:outline-none font-medium pr-1 text-slate-800"
                >
                  <option value="all">All Action Types</option>
                  <option value="false_return_attempt">Blocked False Return Attempts (🚨)</option>
                  <option value="fraud_scan_detected">Fraud Scan: False Returns (🚨)</option>
                  <option value="manual_stock_adjusted">Manual Stock Adjustments (+/-) (🚨)</option>
                  <option value="below_cost_sale">Below-Cost POS Sales (🚨)</option>
                  <option value="below_cost_pricing">Below-Cost Product Pricing (🚨)</option>
                  <option value="alert_resolved">Dashboard Alerts Resolved (✅)</option>
                  <option value="alert_cleared">Dashboard Alerts Cleared (🗑️)</option>
                  <option value="auto_sync">Auto-Sync / Replication</option>
                  <option value="inventory_deleted">Inventory Deleted (🔴)</option>
                  <option value="inventory_edited">Inventory Edited (🟡)</option>
                  <option value="inventory_added">Inventory Added</option>
                  <option value="sale_completed">Sales Completed</option>
                  <option value="sale_voided">Sales Voided (🔴)</option>
                  <option value="product_returned">Returns (Cash Refund) (🔴)</option>
                  <option value="product_exchanged">Exchanges (🟡)</option>
                  <option value="bulk_csv_imported">Bulk CSV Import</option>
                  <option value="bulk_images_applied">Bulk Images Applied</option>
                  <option value="shift_start">Shift Starts</option>
                  <option value="shift_end">Shift Ends</option>
                  <option value="password_changed">Password & Credential Edits (🟡)</option>
                  <option value="supplier_created">Supplier Registered</option>
                  <option value="supplier_updated">Supplier Updated (🟡)</option>
                  <option value="supplier_deleted">Supplier Deleted (🔴)</option>
                  <option value="log_deleted">Audit Log Purged (🔴 Super Admin)</option>
                  <option value="settings_updated">Settings Updated (🟡)</option>
                </select>
              </div>
            </div>
          </div>

          {/* User Activity Tracking Card (when a specific user is selected) */}
          {selectedUserObj && (
            <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-sky-50 border border-purple-200/80 rounded-xl p-3.5 shadow-2xs space-y-2.5 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-purple-600 text-white font-black text-sm flex items-center justify-center shadow-xs shrink-0">
                    {selectedUserObj.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{selectedUserObj.name}</span>
                      <span className="text-[10px] font-mono text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full font-bold">
                        @{selectedUserObj.username}
                      </span>
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-800">
                        {selectedUserObj.role.replace('_', ' ')}
                      </span>
                      {selectedUserObj.shiftTiming && (
                        <span className="text-[10px] text-slate-500 font-medium">
                          Shift: {selectedUserObj.shiftTiming}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 flex items-center gap-2 mt-0.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        {latestShiftStartLog ? (
                          <>
                            Latest Shift Start:{' '}
                            <strong className="text-slate-800">
                              {new Date(latestShiftStartLog.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              ({new Date(latestShiftStartLog.timestamp).toLocaleDateString()})
                            </strong>
                          </>
                        ) : (
                          <span className="text-slate-500 italic">No shift start record found on file</span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tracking Mode Toggles */}
                <div className="flex items-center gap-1.5 self-start sm:self-auto">
                  {latestShiftStartLog && (
                    <button
                      type="button"
                      onClick={() => setShiftFilterMode('since_shift')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                        shiftFilterMode === 'since_shift'
                          ? 'bg-purple-600 text-white shadow-xs'
                          : 'bg-white text-purple-800 border border-purple-200 hover:bg-purple-100'
                      }`}
                      title="Track events only from the user's latest shift start"
                    >
                      <Clock className="w-3 h-3" />
                      <span>From Shift Start</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShiftFilterMode('all')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      shiftFilterMode === 'all'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>All Actions</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserId('all');
                      setShiftFilterMode('all');
                    }}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-white/80 transition-colors ml-1"
                    title="Clear User Filter"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Operator Live Action Counters */}
              {userActionStats && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 border-t border-purple-200/60 text-xs">
                  <div className="bg-white/90 p-2 rounded-lg border border-purple-100">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Events</span>
                    <span className="font-bold text-slate-900 font-mono text-sm">{userActionStats.total}</span>
                  </div>
                  <div className="bg-white/90 p-2 rounded-lg border border-purple-100">
                    <span className="text-[10px] uppercase font-bold text-emerald-600 block">Sales Billed</span>
                    <span className="font-bold text-emerald-700 font-mono text-sm">{userActionStats.sales}</span>
                  </div>
                  <div className="bg-white/90 p-2 rounded-lg border border-purple-100">
                    <span className="text-[10px] uppercase font-bold text-rose-600 block">Voided / Returns</span>
                    <span className="font-bold text-rose-700 font-mono text-sm">{userActionStats.voids}</span>
                  </div>
                  <div className="bg-white/90 p-2 rounded-lg border border-purple-100">
                    <span className="text-[10px] uppercase font-bold text-amber-600 block">Edits / Overrides</span>
                    <span className="font-bold text-amber-700 font-mono text-sm">{userActionStats.edited}</span>
                  </div>
                  <div className="bg-white/90 p-2 rounded-lg border border-purple-100 col-span-2 sm:col-span-1">
                    <span className="text-[10px] uppercase font-bold text-red-600 block">Deletions</span>
                    <span className="font-bold text-red-700 font-mono text-sm">{userActionStats.deleted}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Search Box */}
          <div className="relative w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search audit trail by operator, item code, invoice #, action keyword, or details..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 shadow-2xs"
            />
          </div>
        </div>

        {/* Logs Table / List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {filteredLogs.length === 0 ? (
            <div className="py-16 text-center text-slate-400">
              <ListChecks className="w-12 h-12 mx-auto stroke-1 text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-700">
                {normalizedLogs.length === 0 ? 'No activity logs in database' : 'No activity logs matching criteria'}
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                {normalizedLogs.length === 0
                  ? 'System is clean and fresh. All upcoming actions (sales, inventory adjustments, register drawer moves) will be audited in the active database in real-time.'
                  : 'Try resetting filters or adjusting search terms.'}
              </p>
            </div>
          ) : (
            filteredLogs.map((log) => {
              const isSecurityAlert = isLogSecurityAlert(log);
              const isDeleted = isLogDeleted(log);
              const isEdited = isLogEdited(log);

              const config = actionTypeLabels[log.actionType] || {
                label: String(log.actionType || 'system').replace(/_/g, ' '),
                badgeColor: 'bg-slate-100 text-slate-800',
              };

              // Highlight Card Classnames
              let cardStyle = 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs';
              if (isSecurityAlert) {
                cardStyle = 'bg-red-50/90 border-l-4 border-l-red-700 border-red-300 shadow-xs ring-1 ring-red-300/60';
              } else if (isDeleted) {
                cardStyle = 'bg-rose-50/70 border-l-4 border-l-rose-600 border-rose-200 shadow-xs ring-1 ring-rose-200/50';
              } else if (isEdited) {
                cardStyle = 'bg-amber-50/70 border-l-4 border-l-amber-500 border-amber-200 shadow-xs ring-1 ring-amber-200/50';
              }

              return (
                <div
                  key={log.id}
                  className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardStyle}`}
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {/* Highlighted Tag */}
                      {isSecurityAlert && (
                        <span className="px-2 py-0.5 rounded-full font-bold uppercase text-[10px] bg-red-700 text-white shadow-2xs flex items-center gap-1">
                          <ShieldAlert className="w-3 h-3" /> SECURITY ALERT
                        </span>
                      )}
                      {isDeleted && !isSecurityAlert && (
                        <span className="px-2 py-0.5 rounded-full font-bold uppercase text-[10px] bg-rose-600 text-white shadow-2xs flex items-center gap-1">
                          <Trash2 className="w-3 h-3" /> DELETED / VOIDED
                        </span>
                      )}
                      {isEdited && !isDeleted && !isSecurityAlert && (
                        <span className="px-2 py-0.5 rounded-full font-bold uppercase text-[10px] bg-amber-500 text-white shadow-2xs flex items-center gap-1">
                          <Edit3 className="w-3 h-3" /> EDITED / MODIFIED
                        </span>
                      )}

                      {/* Action Category Badge */}
                      <span className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${config.badgeColor}`}>
                        {config.label}
                      </span>

                      {/* Log Summary */}
                      <span className={`font-bold text-sm ${isDeleted ? 'text-rose-950' : isEdited ? 'text-amber-950' : 'text-slate-900'}`}>
                        {log.summary}
                      </span>

                      {/* Reference ID Pill */}
                      {log.referenceId && (
                        <span className="font-mono text-[11px] font-bold bg-white/80 border border-slate-200 text-slate-700 px-1.5 py-0.2 rounded shadow-2xs">
                          Ref: {log.referenceId}
                        </span>
                      )}
                    </div>

                    {/* Extended Details */}
                    {log.details && (
                      <p className={`text-xs ${isDeleted ? 'text-rose-800' : isEdited ? 'text-amber-800' : 'text-slate-600'}`}>
                        {log.details}
                      </p>
                    )}
                  </div>

                  {/* Operator, Timestamp & Delete Action */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-200/60">
                    <div className="text-left sm:text-right space-y-0.5">
                      <div className="flex items-center sm:justify-end gap-1.5 font-semibold text-xs text-slate-700">
                        <User className="w-3 h-3 text-slate-400" />
                        <span>{log.operatorName}</span>
                      </div>
                      <div className="flex items-center sm:justify-end gap-1 text-[11px] text-slate-500 font-mono">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{log.timestamp}</span>
                      </div>
                    </div>

                    {/* Delete Action Button (Super Admin / Authorized Role with Triple Confirmation) */}
                    <div>
                      {canDeleteLogs ? (
                        <button
                          type="button"
                          onClick={() => handleInitiateDeleteLog(log)}
                          className="px-2 py-1 rounded bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-700 border border-slate-200 hover:border-rose-300 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                          title="Super Admin: Delete log with Triple Confirmation"
                        >
                          <Trash2 className="w-3 h-3 text-rose-500" />
                          <span>Delete</span>
                        </button>
                      ) : (
                        <span
                          className="px-2 py-1 rounded bg-slate-100 text-slate-400 text-[10px] font-medium flex items-center gap-1 cursor-not-allowed"
                          title="Log deletion is restricted to Super Administrator only"
                        >
                          <Lock className="w-2.5 h-2.5 text-slate-400" />
                          <span>Protected</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span>Showing {filteredLogs.length} of {activityLogs.length} audit trail events</span>
            {deletedCount > 0 && (
              <span className="text-rose-600 font-bold">• {deletedCount} deleted events</span>
            )}
            {editedCount > 0 && (
              <span className="text-amber-600 font-bold">• {editedCount} edited events</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-bold transition-colors"
          >
            Close
          </button>
        </div>
      </div>

      {/* ============================================================== */}
      {/* SUPER ADMIN TRIPLE CONFIRMATION MODAL FOR AUDIT LOG DELETION  */}
      {/* ============================================================== */}
      {(targetLogToDelete || isBulkClearMode) && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-rose-300 w-full max-w-lg overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center font-bold">
                  <ShieldAlert className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="font-bold text-base leading-tight">
                    Super Admin Triple Confirmation
                  </h3>
                  <p className="text-xs text-rose-100">
                    Step {confirmationStep} of 3: {isBulkClearMode ? 'Purge Entire Audit Trail' : 'Delete System Audit Log'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTargetLogToDelete(null);
                  setIsBulkClearMode(false);
                  setConfirmationStep(1);
                }}
                className="p-1 rounded-lg hover:bg-white/20 text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Step Contents */}
            <div className="p-6 space-y-4 text-xs text-slate-700">
              {actionError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 font-semibold flex items-center gap-2 animate-fadeIn">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              {/* Progress Indicator */}
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 border-b pb-3">
                <div className={`flex items-center gap-1.5 ${confirmationStep >= 1 ? 'text-rose-600 font-extrabold' : ''}`}>
                  <span className="w-5 h-5 rounded-full bg-rose-100 flex items-center justify-center text-xs">1</span>
                  <span>Target Verify</span>
                </div>
                <span className="text-slate-300">→</span>
                <div className={`flex items-center gap-1.5 ${confirmationStep >= 2 ? 'text-rose-600 font-extrabold' : ''}`}>
                  <span className="w-5 h-5 rounded-full bg-rose-100 flex items-center justify-center text-xs">2</span>
                  <span>Compliance Risk</span>
                </div>
                <span className="text-slate-300">→</span>
                <div className={`flex items-center gap-1.5 ${confirmationStep === 3 ? 'text-rose-600 font-extrabold' : ''}`}>
                  <span className="w-5 h-5 rounded-full bg-rose-100 flex items-center justify-center text-xs">3</span>
                  <span>Auth PIN / Code</span>
                </div>
              </div>

              {/* STEP 1: Verify Record Selection */}
              {confirmationStep === 1 && (
                <div className="space-y-3">
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                    <div className="text-[11px] font-bold uppercase text-slate-500 tracking-wider">
                      Target Audit Record to Delete:
                    </div>
                    {isBulkClearMode ? (
                      <div className="text-rose-700 font-bold text-sm">
                        PURGE ALL {activityLogs.length} ACTIVITY LOGS
                      </div>
                    ) : (
                      <>
                        <div className="font-bold text-slate-900 text-sm">
                          {targetLogToDelete?.summary}
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                          <div><strong>Record ID:</strong> <span className="font-mono">{targetLogToDelete?.id}</span></div>
                          <div><strong>Action:</strong> {targetLogToDelete?.actionType}</div>
                          <div><strong>Operator:</strong> {targetLogToDelete?.operatorName}</div>
                          <div><strong>Timestamp:</strong> {targetLogToDelete?.timestamp}</div>
                        </div>
                        {targetLogToDelete?.details && (
                          <div className="text-[11px] text-slate-500 bg-white p-2 rounded border border-slate-100">
                            {targetLogToDelete.details}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  <p className="text-slate-600">
                    Are you certain you want to initiate the deletion workflow for this record? Audit record deletion is restricted to Super Administrators.
                  </p>
                </div>
              )}

              {/* STEP 2: Compliance & Legal Traceability Warning */}
              {confirmationStep === 2 && (
                <div className="space-y-3">
                  <div className="p-4 bg-rose-50 border border-rose-300 rounded-xl space-y-2 text-rose-950">
                    <div className="flex items-center gap-2 font-bold text-rose-800 text-sm">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      <span>Irreversible System Trail Modification</span>
                    </div>
                    <p className="text-xs leading-relaxed text-rose-900">
                      System activity logs maintain legal auditability for cash register balances, tax compliance, stock discrepancies, and staff oversight. Deleting records permanently removes accountability and cannot be undone.
                    </p>
                  </div>

                  <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100 transition-colors">
                    <input
                      type="checkbox"
                      checked={complianceAcknowledged}
                      onChange={(e) => setComplianceAcknowledged(e.target.checked)}
                      className="w-4 h-4 mt-0.5 text-rose-600 rounded border-slate-300 focus:ring-rose-500"
                    />
                    <span className="text-xs font-semibold text-slate-800">
                      I formally acknowledge that deleting audit logs permanently alters system history and assumes full compliance responsibility.
                    </span>
                  </label>
                </div>
              )}

              {/* STEP 3: Security Phrase & PIN Authorization */}
              {confirmationStep === 3 && (
                <div className="space-y-3">
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
                    <div className="font-bold text-amber-900 flex items-center gap-1.5 text-xs">
                      <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                      <span>Final Authorization Required</span>
                    </div>
                    <p className="text-[11px] text-amber-800">
                      To confirm permanent deletion, enter your Super Admin Security PIN or type the verification phrase below:
                    </p>
                    <div className="font-mono font-bold text-center py-1.5 bg-white border border-amber-300 rounded text-rose-700 select-all tracking-wider text-xs">
                      DELETE AUDIT LOG
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Type "DELETE AUDIT LOG" or enter Super Admin PIN:
                    </label>
                    <input
                      type="text"
                      value={authInput}
                      onChange={(e) => setAuthInput(e.target.value)}
                      placeholder="DELETE AUDIT LOG or PIN"
                      autoFocus
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500 uppercase"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Modal Action Buttons */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                disabled={isExecutingDelete}
                onClick={() => {
                  if (confirmationStep === 1) {
                    setTargetLogToDelete(null);
                    setIsBulkClearMode(false);
                  } else {
                    setConfirmationStep((prev) => (prev - 1) as 1 | 2);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors disabled:opacity-50"
              >
                {confirmationStep === 1 ? 'Cancel' : '← Back'}
              </button>

              {confirmationStep === 1 && (
                <button
                  type="button"
                  onClick={() => setConfirmationStep(2)}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-xs shadow-xs transition-colors"
                >
                  Proceed to Warning (Step 2/3) →
                </button>
              )}

              {confirmationStep === 2 && (
                <button
                  type="button"
                  disabled={!complianceAcknowledged}
                  onClick={() => setConfirmationStep(3)}
                  className={`px-4 py-2 rounded-lg font-bold text-xs shadow-xs transition-colors ${
                    complianceAcknowledged
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  Proceed to Final Auth (Step 3/3) →
                </button>
              )}

              {confirmationStep === 3 && (
                <button
                  type="button"
                  disabled={isExecutingDelete}
                  onClick={handleExecuteFinalDeletion}
                  className="px-5 py-2 bg-red-700 hover:bg-red-800 text-white rounded-lg font-bold text-xs shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isExecutingDelete ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isExecutingDelete ? 'Processing...' : 'Authorize & Permanently Delete'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
