import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  HardDrive,
  Database,
  CheckCircle2,
  AlertTriangle,
  X,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';

export const OfflineStatusIndicator: React.FC = () => {
  const {
    isOnline,
    offlineQueue,
    pendingOfflineCount,
    syncOfflineQueue,
    isSyncingOfflineQueue,
    storageEstimate,
    refreshStorageEstimate,
    requestStoragePersistence,
    setActiveTab,
  } = useApp();

  const [isOpen, setIsOpen] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  const handleSync = async () => {
    try {
      const res = await syncOfflineQueue();
      setSyncFeedback(
        res.syncedCount > 0
          ? `Successfully synchronized ${res.syncedCount} queued transaction(s)!`
          : 'All offline records are already in sync.'
      );
      setTimeout(() => setSyncFeedback(null), 4000);
      refreshStorageEstimate();
    } catch {
      setSyncFeedback('Unable to sync right now. Please verify internet connectivity.');
      setTimeout(() => setSyncFeedback(null), 4000);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  return (
    <>
      {/* HEADER / NAVIGATION PILL */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer shadow-2xs ${
          !isOnline
            ? 'bg-amber-500 text-white border-amber-600 animate-pulse'
            : pendingOfflineCount > 0
            ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
            : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
        }`}
        title={
          !isOnline
            ? 'Operating in Offline Mode. All bills and data are safely saved locally in IndexedDB.'
            : pendingOfflineCount > 0
            ? `${pendingOfflineCount} transaction(s) pending sync`
            : 'System Online & IndexedDB Active'
        }
      >
        {!isOnline ? (
          <>
            <WifiOff className="w-3.5 h-3.5 shrink-0 text-white" />
            <span className="truncate">Offline Mode</span>
            {pendingOfflineCount > 0 && (
              <span className="px-1.5 py-0.2 bg-white text-amber-900 rounded-full font-mono text-[10px] font-black">
                {pendingOfflineCount}
              </span>
            )}
          </>
        ) : pendingOfflineCount > 0 ? (
          <>
            <RefreshCw
              className={`w-3.5 h-3.5 shrink-0 text-amber-700 ${
                isSyncingOfflineQueue ? 'animate-spin' : ''
              }`}
            />
            <span>{pendingOfflineCount} Queued</span>
          </>
        ) : (
          <>
            <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-200" />
            <span className="hidden sm:inline">IndexedDB Online</span>
            <span className="sm:hidden">Online</span>
          </>
        )}
      </button>

      {/* POPUP / MODAL INSPECTOR */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    !isOnline ? 'bg-amber-500 text-white' : 'bg-indigo-600 text-white'
                  }`}
                >
                  {!isOnline ? <WifiOff className="w-4 h-4" /> : <HardDrive className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="font-black text-sm text-white">
                    Offline Mode & IndexedDB Status
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    High-capacity local database & queue manager
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="p-4 space-y-4 text-xs">
              {/* Connection Status Banner */}
              <div
                className={`p-3 rounded-xl border flex items-start gap-3 ${
                  !isOnline
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                {!isOnline ? (
                  <WifiOff className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <Wifi className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                )}
                <div className="flex-1">
                  <div className="font-bold text-xs flex items-center justify-between">
                    <span>
                      {isOnline
                        ? 'Internet Connection Active'
                        : 'Offline Mode (Local Storage Protected)'}
                    </span>
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded font-mono font-bold ${
                        isOnline ? 'bg-emerald-200 text-emerald-900' : 'bg-amber-200 text-amber-900'
                      }`}
                    >
                      {isOnline ? 'ONLINE' : 'OFFLINE'}
                    </span>
                  </div>
                  <p className="text-[11px] mt-0.5 leading-relaxed opacity-90">
                    {isOnline
                      ? 'Local IndexedDB cache is connected. Real-time operations and cloud synchronization are active.'
                      : 'You can continue billing and printing receipts normally. Bills are queued in IndexedDB and will auto-sync when connection restores.'}
                  </p>
                </div>
              </div>

              {/* IndexedDB Storage Quota Bar */}
              {storageEstimate && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="font-bold flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Browser Storage Capacity</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 font-bold">
                      {formatBytes(storageEstimate.usageBytes)} /{' '}
                      {formatBytes(storageEstimate.quotaBytes)} (
                      {storageEstimate.usagePercent}%)
                    </span>
                  </div>

                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 rounded-full ${
                        storageEstimate.usagePercent > 80
                          ? 'bg-rose-500'
                          : storageEstimate.usagePercent > 50
                          ? 'bg-amber-500'
                          : 'bg-indigo-600'
                      }`}
                      style={{ width: `${Math.max(storageEstimate.usagePercent, 2)}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[10px]">
                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-slate-400 font-medium">Cached Sales</div>
                      <div className="font-mono font-bold text-slate-900">
                        {storageEstimate.cachedCollectionsCount.sales}
                      </div>
                    </div>
                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-slate-400 font-medium">Fabric Items</div>
                      <div className="font-mono font-bold text-slate-900">
                        {storageEstimate.cachedCollectionsCount.fabrics}
                      </div>
                    </div>
                    <div className="bg-white p-1.5 rounded-lg border border-slate-200">
                      <div className="text-slate-400 font-medium">High-Res Images</div>
                      <div className="font-mono font-bold text-slate-900">
                        {storageEstimate.cachedCollectionsCount.images}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Pending Offline Queue List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-slate-700">
                  <span className="font-bold">
                    Offline Transaction Queue ({pendingOfflineCount})
                  </span>
                  {pendingOfflineCount > 0 && isOnline && (
                    <button
                      type="button"
                      onClick={handleSync}
                      disabled={isSyncingOfflineQueue}
                      className="text-indigo-600 hover:text-indigo-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isSyncingOfflineQueue ? 'animate-spin' : ''}`}
                      />
                      <span>Sync Now</span>
                    </button>
                  )}
                </div>

                {pendingOfflineCount === 0 ? (
                  <div className="bg-emerald-50/50 border border-emerald-100 rounded-xl p-3 text-center text-emerald-800 flex items-center justify-center gap-2 text-[11px]">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>All local records are synchronized with database.</span>
                  </div>
                ) : (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {offlineQueue
                      .filter((q) => q.status === 'pending')
                      .map((item) => (
                        <div
                          key={item.id}
                          className="bg-amber-50/70 border border-amber-200/80 rounded-lg p-2 flex items-center justify-between text-[11px]"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="font-bold text-slate-800 truncate">
                              {item.summary}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {new Date(item.timestamp).toLocaleTimeString()} • {item.actionType}
                            </div>
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[9px] font-bold uppercase shrink-0">
                            Queued
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Toast Feedback */}
              {syncFeedback && (
                <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>{syncFeedback}</span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 border-t border-slate-200 p-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setActiveTab('settings');
                  const el = document.getElementById('settings-tab-offline-storage');
                  el?.click();
                }}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1 cursor-pointer"
              >
                <span>Full Storage Settings</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
