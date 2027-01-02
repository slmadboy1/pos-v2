import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  LayoutDashboard,
  RotateCcw,
  Save,
  Search,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DashboardVisibilitySettings } from '../../types';
import { getActiveDatabaseProvider } from '../../lib/databaseRouter';
import {
  DASHBOARD_SETTINGS_GROUPS,
  DASHBOARD_TOGGLE_DEFINITIONS,
  DEFAULT_DASHBOARD_VISIBILITY_SETTINGS,
  DashboardSettingGroupId,
  resolveDashboardVisibility,
} from '../../utils/dashboardVisibility';

interface DashboardSettingsTabProps {
  onNotify?: (msg: string) => void;
}

export const DashboardSettingsTab: React.FC<DashboardSettingsTabProps> = ({ onNotify }) => {
  const { storeSettings, updateStoreSettings, currentUser, isDummyAdminActive, checkPermission, checkModuleFeature } = useApp();

  const canEdit =
    currentUser.role === 'super_admin' ||
    isDummyAdminActive ||
    checkPermission('canManageSettings') ||
    checkModuleFeature('settings', 'tab_dashboard_settings');

  const activeProvider = getActiveDatabaseProvider();
  const isMySql = activeProvider === 'mysql';

  const resolved = useMemo(
    () => resolveDashboardVisibility(storeSettings.dashboardSettings),
    [storeSettings.dashboardSettings]
  );

  const [groupFilter, setGroupFilter] = useState<'all' | DashboardSettingGroupId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const notify = (msg: string) => {
    setSaveNotice(msg);
    if (onNotify) onNotify(msg);
    window.setTimeout(() => setSaveNotice((prev) => (prev === msg ? null : prev)), 2500);
  };

  const persistDashboardSettings = async (next: Required<DashboardVisibilitySettings>, noticeMsg: string) => {
    if (!canEdit) return;
    setIsSaving(true);
    try {
      const ok = await updateStoreSettings({ dashboardSettings: next });
      if (ok) {
        notify(noticeMsg);
      } else {
        notify(isMySql ? 'Saved locally — MySQL sync failed. Please retry.' : 'Saved locally — database sync failed.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const toggleKey = (key: keyof Omit<DashboardVisibilitySettings, 'defaultViewMode'>) => {
    if (!canEdit) return;
    const next: Required<DashboardVisibilitySettings> = {
      ...resolved,
      [key]: !resolved[key],
    };
    void persistDashboardSettings(next, 'Dashboard setting saved');
  };

  const setDefaultViewMode = (mode: 'executive' | 'operations') => {
    if (!canEdit) return;
    const next: Required<DashboardVisibilitySettings> = {
      ...resolved,
      defaultViewMode: mode,
    };
    void persistDashboardSettings(next, `Default view set to ${mode === 'executive' ? 'Executive Intelligence' : 'Operations & Alerts'}`);
  };

  const handleBulk = (mode: 'show_all' | 'minimal' | 'reset') => {
    if (!canEdit) return;
    if (mode === 'reset' || mode === 'show_all') {
      void persistDashboardSettings(
        { ...DEFAULT_DASHBOARD_VISIBILITY_SETTINGS },
        mode === 'reset' ? 'Dashboard settings reset to defaults' : 'All dashboard widgets enabled'
      );
      return;
    }
    const minimal: Required<DashboardVisibilitySettings> = {
      ...DEFAULT_DASHBOARD_VISIBILITY_SETTINGS,
      defaultViewMode: 'operations',
      showExecutiveIntelligence: false,
      showChequeWidgetOnExecutive: false,
      showSecurityAlerts: true,
      showFloatAlerts: true,
      showOperationalAlertCenter: true,
      showChequeWidgetOnOperations: true,
      showWebsiteAnalytics: false,
      showModuleDirectory: false,
      chequeShowQuickNavLinks: false,
    };
    void persistDashboardSettings(minimal, 'Switched to focused Operations layout');
  };

  const totalToggles = DASHBOARD_TOGGLE_DEFINITIONS.length;
  const visibleToggles = DASHBOARD_TOGGLE_DEFINITIONS.filter((d) => {
    if (d.dependsOn && !resolved[d.dependsOn]) return false;
    return resolved[d.key];
  }).length;

  const filteredDefs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DASHBOARD_TOGGLE_DEFINITIONS.filter((def) => {
      if (groupFilter !== 'all' && def.group !== groupFilter) return false;
      if (!q) return true;
      return (
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        def.key.toLowerCase().includes(q)
      );
    });
  }, [groupFilter, searchQuery]);

  const groupedDefs = useMemo(() => {
    return DASHBOARD_SETTINGS_GROUPS.map((g) => ({
      ...g,
      items: filteredDefs.filter((d) => d.group === g.id),
    })).filter((g) => g.items.length > 0);
  }, [filteredDefs]);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <LayoutDashboard className="w-4 h-4" />
            </div>
            <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
              Dashboard Layout &amp; Widget Visibility
            </h2>
            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              {visibleToggles} / {totalToggles} visible
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Toggle which views, KPI cards, BI tabs, alert centers, and Cheque Manager cards appear on the main dashboard. Role permissions still apply on top.
          </p>
          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
            <Database className="w-3.5 h-3.5 text-indigo-500" />
            <span>
              Persisted authoritatively in{' '}
              <strong className="text-slate-700 dark:text-slate-200 font-mono">
                {isMySql ? 'MySQL store_settings.settingsJson' : 'Firestore /storeSettings/global_config'}
              </strong>{' '}
              and included in system backups.
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {saveNotice && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saveNotice}
            </span>
          )}
          <button
            type="button"
            disabled={!canEdit || isSaving}
            onClick={() => handleBulk('show_all')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Show All</span>
          </button>
          <button
            type="button"
            disabled={!canEdit || isSaving}
            onClick={() => handleBulk('minimal')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Focused Ops</span>
          </button>
          <button
            type="button"
            disabled={!canEdit || isSaving}
            onClick={() => handleBulk('reset')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            disabled={!canEdit || isSaving}
            onClick={() => void persistDashboardSettings(resolved, 'Dashboard settings synced to database')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {/* Default Landing View Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Default Landing View (Executive Roles)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Choose which dashboard view opens first for admins, managers, accountants, and auditors.
          </p>
        </div>
        <div className="inline-flex border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 bg-slate-50 dark:bg-slate-800/70 self-start sm:self-auto">
          <button
            type="button"
            disabled={!canEdit || isSaving}
            onClick={() => setDefaultViewMode('executive')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              resolved.defaultViewMode === 'executive'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Executive Intelligence
          </button>
          <button
            type="button"
            disabled={!canEdit || isSaving}
            onClick={() => setDefaultViewMode('operations')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              resolved.defaultViewMode === 'operations'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Operations &amp; Alerts
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setGroupFilter('all')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              groupFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-400'
            }`}
          >
            All ({totalToggles})
          </button>
          {DASHBOARD_SETTINGS_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupFilter(g.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                groupFilter === g.id
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-400'
              }`}
            >
              {g.title.replace(' View', '').replace(' Widget', '')}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search dashboard widgets..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </div>
      </div>

      {/* Grouped Toggle Cards */}
      {groupedDefs.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          No dashboard toggles match your search filter.
        </div>
      ) : (
        <div className="space-y-4">
          {groupedDefs.map((group) => (
            <div
              key={group.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{group.title}</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{group.description}</p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {group.items.map((def) => {
                  const isParentOff = Boolean(def.dependsOn && !resolved[def.dependsOn]);
                  const isOn = resolved[def.key];
                  const effectiveOn = isOn && !isParentOff;
                  return (
                    <div
                      key={def.key}
                      className={`px-4 py-3 flex items-center justify-between gap-4 transition-colors ${
                        isParentOff ? 'opacity-50' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">
                            {def.label}
                          </span>
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                              effectiveOn
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {isParentOff ? 'Parent Off' : effectiveOn ? 'Shown' : 'Hidden'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {def.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={!canEdit || isSaving || isParentOff}
                        onClick={() => toggleKey(def.key)}
                        aria-label={`Toggle ${def.label}`}
                        className={`shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                          effectiveOn
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-400 dark:text-slate-600 hover:text-slate-600'
                        }`}
                      >
                        {effectiveOn ? (
                          <ToggleRight className="w-8 h-8" />
                        ) : (
                          <ToggleLeft className="w-8 h-8" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {!canEdit && (
        <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
          You have read-only access to Dashboard Settings. Ask a Super Admin to adjust global dashboard visibility.
        </div>
      )}
    </div>
  );
};
