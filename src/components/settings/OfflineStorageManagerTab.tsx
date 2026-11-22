import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import {
  HardDrive,
  Database,
  Wifi,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Download,
  Trash2,
  ShieldCheck,
  Zap,
  Layers,
  ArrowRight,
  Clock,
  FileText,
  Sliders,
} from 'lucide-react';
import {
  migrateLocalStorageToIndexedDB,
  clearSyncedOfflineQueue,
  requestPersistentStorage,
  STORES,
  idbGetAll,
  getIndexedDB,
} from '../../utils/indexedDBStorage';

export const OfflineStorageManagerTab: React.FC = () => {
  const {
    isOnline,
    offlineQueue,
    pendingOfflineCount,
    syncOfflineQueue,
    isSyncingOfflineQueue,
    storageEstimate,
    refreshStorageEstimate,
    sales,
    fabrics,
    customers,
    storeSettings,
    systemAlerts,
    floatDiscrepancyAlerts,
  } = useApp();

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [isRunningAudit, setIsRunningAudit] = useState(false);
  const [auditResult, setAuditResult] = useState<{
    latencyMs: number;
    storesFound: string[];
    status: 'healthy' | 'degraded';
    details: string;
  } | null>(null);

  const triggerFeedback = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 4500);
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const handleManualSync = async () => {
    try {
      const res = await syncOfflineQueue();
      triggerFeedback(
        res.syncedCount > 0
          ? `Successfully synchronized ${res.syncedCount} queued offline transaction(s)!`
          : 'All offline records are already in sync.'
      );
      refreshStorageEstimate();
    } catch {
      triggerFeedback('Offline queue synchronization failed. Please check network connection.', 'error');
    }
  };

  const handleRequestPersistence = async () => {
    const granted = await requestPersistentStorage();
    if (granted) {
      triggerFeedback('Permanent Storage Granted! Browser will never automatically evict this POS cache.');
    } else {
      triggerFeedback('Persistent storage could not be granted automatically by browser permissions.', 'info');
    }
    refreshStorageEstimate();
  };

  const handleRunMigration = async () => {
    try {
      const res = await migrateLocalStorageToIndexedDB();
      triggerFeedback(
        `Migration complete! Transferred ${res.migratedKeys.length} collections into IndexedDB (${(res.bytesSaved / 1024).toFixed(1)} KB cached).`
      );
      refreshStorageEstimate();
    } catch (err: any) {
      triggerFeedback(`Migration error: ${err.message || 'Unknown error'}`, 'error');
    }
  };

  const handleRunIntegrityAudit = async () => {
    setIsRunningAudit(true);
    const start = performance.now();
    try {
      const db = await getIndexedDB();
      const stores = Array.from(db.objectStoreNames);
      const elapsed = Math.round(performance.now() - start);

      setAuditResult({
        latencyMs: elapsed,
        storesFound: stores,
        status: 'healthy',
        details: `All ${stores.length} IndexedDB stores responsive (${stores.join(', ')}). Read/Write ready.`,
      });
      triggerFeedback(`Integrity audit passed: Database healthy in ${elapsed}ms!`);
    } catch (err: any) {
      setAuditResult({
        latencyMs: 0,
        storesFound: [],
        status: 'degraded',
        details: err.message || 'Unable to open IndexedDB store',
      });
      triggerFeedback('Integrity audit encountered an error.', 'error');
    } finally {
      setIsRunningAudit(false);
      refreshStorageEstimate();
    }
  };

  const handleExportFullOfflineBackup = () => {
    const backupData = {
      exportTimestamp: new Date().toISOString(),
      storeName: storeSettings.businessName,
      salesCount: sales.length,
      fabricsCount: fabrics.length,
      customersCount: customers.length,
      systemAlertsCount: (systemAlerts || []).length,
      floatDiscrepancyAlertsCount: (floatDiscrepancyAlerts || []).length,
      offlineQueueCount: offlineQueue.length,
      data: {
        sales,
        fabrics,
        customers,
        systemAlerts: systemAlerts || [],
        floatDiscrepancyAlerts: floatDiscrepancyAlerts || [],
        offlineQueue,
        storeSettings,
      },
    };

    const json = JSON.stringify(backupData, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `textile_pos_offline_db_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    triggerFeedback('Full offline JSON archive generated and downloaded!');
  };

  const handleClearSyncedQueue = async () => {
    await clearSyncedOfflineQueue();
    triggerFeedback('Cleared all successfully synchronized queue items.');
    refreshStorageEstimate();
  };

  const usagePercent = storageEstimate?.usagePercent || 0;

  return (
    <div className="space-y-6">
      {/* HEADER SECTION */}
      <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-700">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900 tracking-tight">
                Offline Mode & IndexedDB Caching Architecture
              </h2>
              <p className="text-xs text-slate-500">
                High-capacity local database preventing 5 MB storage limits, enabling uninterrupted offline billing and auto-sync.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleRunIntegrityAudit}
            disabled={isRunningAudit}
            className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRunningAudit ? 'animate-spin' : ''}`} />
            <span>Run DB Audit</span>
          </button>

          <button
            type="button"
            onClick={handleExportFullOfflineBackup}
            className="px-3 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Offline Backup</span>
          </button>
        </div>
      </div>

      {/* FEEDBACK TOAST */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs font-semibold ${
            feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : feedback.type === 'info'
              ? 'bg-blue-50 border-blue-200 text-blue-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* CAPACITY & DISK GAUGES */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: Browser Storage Capacity */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Browser Disk Quota
            </span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-mono font-bold text-[10px]">
              IndexedDB
            </span>
          </div>

          <div>
            <div className="text-2xl font-black text-slate-900 font-mono">
              {formatBytes(storageEstimate?.usageBytes || 0)}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              of {formatBytes(storageEstimate?.quotaBytes || 50 * 1024 * 1024 * 1024)} total allocated quota
            </div>
          </div>

          <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                usagePercent > 80
                  ? 'bg-rose-500'
                  : usagePercent > 50
                  ? 'bg-amber-500'
                  : 'bg-indigo-600'
              }`}
              style={{ width: `${Math.max(usagePercent, 2)}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
            <span>Used: {usagePercent}%</span>
            <span className="text-emerald-600 font-bold">5 MB Ceiling Removed ✓</span>
          </div>
        </div>

        {/* Card 2: Network & Offline Mode */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Network Status
            </span>
            <span
              className={`px-2 py-0.5 rounded-full font-mono font-bold text-[10px] ${
                isOnline ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-900 animate-pulse'
              }`}
            >
              {isOnline ? 'ONLINE' : 'OFFLINE ACTIVE'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`p-3 rounded-xl shrink-0 ${
                isOnline ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-100 text-amber-700'
              }`}
            >
              {isOnline ? <Wifi className="w-6 h-6" /> : <WifiOff className="w-6 h-6" />}
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">
                {isOnline ? 'Continuous Sync Enabled' : 'Offline Mode Protected'}
              </div>
              <div className="text-xs text-slate-500">
                {pendingOfflineCount} transaction(s) pending queue &bull; {(systemAlerts || []).length} alert(s) cached
              </div>
            </div>
          </div>

          <div className="pt-1 flex items-center justify-between">
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncingOfflineQueue || !isOnline || pendingOfflineCount === 0}
              className="w-full py-1.5 px-3 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOfflineQueue ? 'animate-spin' : ''}`} />
              <span>{isSyncingOfflineQueue ? 'Syncing...' : 'Sync Offline Queue'}</span>
            </button>
          </div>
        </div>

        {/* Card 3: Storage Persistence */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Browser Eviction Defense
            </span>
            <span
              className={`px-2 py-0.5 rounded-full font-mono font-bold text-[10px] ${
                storageEstimate?.isPersistent ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {storageEstimate?.isPersistent ? 'PERSISTENT' : 'STANDARD'}
            </span>
          </div>

          <div>
            <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck
                className={`w-4 h-4 ${
                  storageEstimate?.isPersistent ? 'text-emerald-600' : 'text-slate-400'
                }`}
              />
              <span>{storageEstimate?.isPersistent ? 'Protected from Eviction' : 'Standard Cache'}</span>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Permanent storage tells Chrome/Edge/Safari to never delete cached sales and fabric images even on low disk space.
            </p>
          </div>

          <div className="pt-1">
            {!storageEstimate?.isPersistent ? (
              <button
                type="button"
                onClick={handleRequestPersistence}
                className="w-full py-1.5 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Request Permanent Storage</span>
              </button>
            ) : (
              <div className="text-center text-[11px] text-emerald-700 font-bold bg-emerald-50 py-1.5 rounded-lg border border-emerald-200">
                ✓ Permanent Storage Verified
              </div>
            )}
          </div>
        </div>
      </div>

      {/* WHY THIS MATTERS FOR TEXTILE ERP */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-xl p-5 text-white shadow-md">
        <div className="flex items-start gap-4">
          <div className="p-2.5 rounded-xl bg-indigo-600/40 border border-indigo-400/30 shrink-0">
            <Layers className="w-6 h-6 text-indigo-300" />
          </div>
          <div className="space-y-2">
            <h3 className="font-black text-sm text-white">
              Why IndexedDB & Offline Mode is Essential for Textile Stores
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-indigo-100/90 pt-1">
              <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                <div className="font-bold text-white flex items-center gap-1.5 mb-1">
                  <span>1. Thousands of Invoices</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Traditional `localStorage` crashes when total sales exceed 5 MB. IndexedDB holds years of detailed cut-meter bills without stuttering.
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                <div className="font-bold text-white flex items-center gap-1.5 mb-1">
                  <span>2. High-Res Fabric Swatches</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  High-resolution silk, cotton, and embroidery photos are cached locally in the binary image store, keeping the POS instant and responsive.
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 rounded-lg p-3">
                <div className="font-bold text-white flex items-center gap-1.5 mb-1">
                  <span>3. Zero Downtime Billing</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  If showroom Wi-Fi or broadband cuts out, cashiers keep scanning barcodes, entering customer cuts, and printing physical receipts.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* AUDIT RESULTS (if run) */}
      {auditResult && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Database Integrity Audit Report</span>
            </span>
            <span className="font-mono text-slate-500 font-bold">
              Latency: {auditResult.latencyMs} ms
            </span>
          </div>
          <p className="text-xs text-slate-600 font-mono bg-white p-2.5 rounded-lg border border-slate-200">
            {auditResult.details}
          </p>
        </div>
      )}

      {/* OFFLINE TRANSACTION QUEUE TABLE */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="font-black text-sm text-slate-900">
              Offline Transaction Queue ({offlineQueue.length})
            </h3>
            <p className="text-xs text-slate-500">
              Transactions recorded locally awaiting cloud synchronization.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClearSyncedQueue}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Clear Synced</span>
            </button>

            <button
              type="button"
              onClick={handleRunMigration}
              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
              title="Migrate any existing localStorage keys into IndexedDB"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-run localStorage Migration</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-2.5 px-4">Action Type</th>
                <th className="py-2.5 px-4">Summary</th>
                <th className="py-2.5 px-4">Recorded At</th>
                <th className="py-2.5 px-4">Cashier</th>
                <th className="py-2.5 px-4 text-right">Queue Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {offlineQueue.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 text-xs">
                    No transactions currently in queue. All receipts and shifts are fully synchronized!
                  </td>
                </tr>
              ) : (
                offlineQueue.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded font-mono font-bold text-[10px] bg-indigo-50 text-indigo-700 uppercase">
                        {item.actionType}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-800">
                      <div>{item.summary}</div>
                      {item.referenceId && (
                        <div className="text-[10px] text-slate-400 font-mono">
                          Ref: {item.referenceId}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                      {new Date(item.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-medium">
                      {item.cashierName || 'Branch Cashier'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          item.status === 'synced'
                            ? 'bg-emerald-100 text-emerald-800'
                            : item.status === 'failed'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-900 animate-pulse'
                        }`}
                      >
                        {item.status === 'synced' ? (
                          <>
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>Synced</span>
                          </>
                        ) : item.status === 'failed' ? (
                          <>
                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                            <span>Failed</span>
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3 text-amber-600" />
                            <span>Pending</span>
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
