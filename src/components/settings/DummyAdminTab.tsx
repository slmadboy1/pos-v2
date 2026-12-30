import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  ShieldAlert,
  EyeOff,
  UserCheck,
  CheckCircle2,
  AlertTriangle,
  Save,
  LogIn,
  Sliders,
  Database,
  Info,
  Layers,
  Sparkles,
} from 'lucide-react';
import { DummyAdminSettings, StaffUser } from '../../types';
import { isSaleVisibleToDummyAdmin } from '../../utils/dummyAdminUtils';

export const DummyAdminTab: React.FC = () => {
  const {
    storeSettings,
    updateStoreSettings,
    allSales,
    sales,
    staffUsers,
    addStaffUser,
    updateStaffUser,
    switchUser,
    currentUser,
    locations,
    isDummyAdminActive,
    dummyPendingApprovals,
    approveDummyChange,
    rejectDummyChange,
    approveAllDummyChanges,
    rejectAllDummyChanges,
  } = useApp();

  const [savedSuccess, setSavedSuccess] = useState(false);

  // Initial local form state from storeSettings
  const existingConfig = storeSettings.dummyAdminSettings || {
    enabled: true,
    username: 'dummy_admin',
    password: '',
    pin: '',
    name: 'Audit Manager',
    salesVisibilityPercentage: 45, // 4 to 5 out of 10 sales
    maskReportsRevenue: true,
    assignedLocationId: 'all',
  };

  const [config, setConfig] = useState<DummyAdminSettings>(existingConfig);

  // Find existing staff user corresponding to dummy admin
  const matchedStaffUser = staffUsers.find(
    (u) =>
      u.isDummyAdmin ||
      (Boolean(config.username && u.username) && u.username.toLowerCase() === config.username.toLowerCase())
  );

  const handleSaveAndSync = (): StaffUser | undefined => {
    // 1. Update store settings without storing plaintext password or PIN
    updateStoreSettings({
      dummyAdminSettings: {
        ...config,
        password: '',
        pin: '',
      },
    });

    // 2. Ensure user account in staff list exists or updates (credentials are hashed server-side)
    let targetUser: StaffUser | undefined;
    if (matchedStaffUser) {
      const updates: Partial<StaffUser> = {
        name: config.name,
        username: config.username,
        ...(config.password ? { password: config.password } : {}),
        ...(config.pin ? { pin: config.pin } : {}),
        role: 'branch_admin',
        isDummyAdmin: true,
        customPermissions: {
          ...(matchedStaffUser.customPermissions || {}),
          isDummyAdmin: true,
        },
        assignedLocationId: config.assignedLocationId || 'all',
        active: config.enabled,
      };
      updateStaffUser(matchedStaffUser.id, updates);
      targetUser = { ...matchedStaffUser, ...updates };
    } else {
      targetUser = addStaffUser({
        name: config.name,
        username: config.username,
        password: config.password,
        role: 'branch_admin',
        pin: config.pin,
        assignedLocationId: config.assignedLocationId || 'all',
        active: config.enabled,
        isDummyAdmin: true,
        customPermissions: {
          isDummyAdmin: true,
        },
        email: 'audit@royalsilkmills.com',
        phone: '+94 77 123 4567',
      });
    }

    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
    return targetUser;
  };

  const handleTestSwitch = async () => {
    if (matchedStaffUser) {
      await switchUser(matchedStaffUser.id, config.pin || undefined);
    } else {
      const createdOrUpdatedUser = handleSaveAndSync();
      if (createdOrUpdatedUser) {
        await switchUser(createdOrUpdatedUser.id, config.pin || undefined);
      }
    }
  };

  // Simulation calculations based on current sales records in system
  const totalActualSales = allSales || sales;
  const simulatedVisibleSales = totalActualSales.filter((s) =>
    isSaleVisibleToDummyAdmin(s.invoiceNumber || s.id, config.salesVisibilityPercentage)
  );

  const isSuperAdmin =
    currentUser.role === 'super_admin' && !isDummyAdminActive && !currentUser.isDummyAdmin && !currentUser.isStaged;

  if (!isSuperAdmin) {
    return null;
  }

  return (
    <div className="space-y-6">
      {isSuperAdmin && (
        <div className="bg-white p-5 rounded-xl border border-indigo-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Dummy Admin Pending Approvals ({dummyPendingApprovals.length})
                </h4>
                <p className="text-[11px] text-slate-500">
                  Review changes & temporary users staged by Dummy Admin before committing them permanently to Firestore.
                </p>
              </div>
            </div>
            {dummyPendingApprovals.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => rejectAllDummyChanges()}
                  className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer"
                >
                  Reject All
                </button>
                <button
                  type="button"
                  onClick={() => approveAllDummyChanges()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  Approve & Commit All
                </button>
              </div>
            )}
          </div>

          {dummyPendingApprovals.length === 0 ? (
            <div className="py-4 text-center text-xs text-slate-500">
              No pending changes from Dummy Admin awaiting approval.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
              {dummyPendingApprovals.map((item) => (
                <div key={item.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono font-bold text-[10px] uppercase">
                        {item.actionType.replace(/_/g, ' ')}
                      </span>
                      <span className="text-xs font-bold text-slate-900">{item.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{item.description}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                      By {item.submittedBy} • {new Date(item.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => rejectDummyChange(item.id)}
                      className="px-2.5 py-1 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => approveDummyChange(item.id)}
                      className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Approve
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Header Banner */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 shrink-0">
              <EyeOff className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  Dummy Admin & Audit Masking Mode
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-100 text-amber-900 border border-amber-200">
                  SUPER ADMIN
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  SRI LANKA COMPLIANT
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
                Configure a dedicated audit-ready administrator account that can execute all daily store operations (POS checkout, inventory updates, barcode tagging, ledgers, etc.), but only sees a masked fraction (such as 4 to 5 out of 10 sales) across sales lists, accounting ledgers, and revenue reports.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveAndSync}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Save & Sync Settings</span>
            </button>
          </div>
        </div>

        {savedSuccess && (
          <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Dummy Admin settings saved successfully! User credentials synchronized.</span>
          </div>
        )}
      </div>

      {/* Main Grid Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Masking Ratio & Master Switch */}
        <div className="lg:col-span-1 space-y-6">
          {/* Master Enable/Disable */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <label className="text-xs font-bold text-slate-800 block">
                  Dummy Admin Status
                </label>
                <span className="text-[11px] text-slate-500">
                  Enable masked data mode
                </span>
              </div>
              <button
                type="button"
                onClick={() => setConfig({ ...config, enabled: !config.enabled })}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${
                  config.enabled ? 'bg-indigo-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    config.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <label className="text-xs font-bold text-slate-800 block mb-2">
                Sales Visibility Ratio
              </label>
              <p className="text-[11px] text-slate-500 mb-3">
                Determines how many sales out of 10 are visible to the Dummy Admin.
              </p>

              {/* Quick Presets */}
              <div className="grid grid-cols-2 gap-2 mb-4 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setConfig({ ...config, salesVisibilityPercentage: 40 })}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    config.salesVisibilityPercentage === 40
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-700 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="font-bold">40% Ratio</div>
                  <div className="text-[10px] text-slate-500">4 of 10 sales</div>
                </button>

                <button
                  type="button"
                  onClick={() => setConfig({ ...config, salesVisibilityPercentage: 45 })}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    config.salesVisibilityPercentage === 45
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-700 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="font-bold">45% Ratio ★</div>
                  <div className="text-[10px] text-slate-500">4 to 5 of 10 sales</div>
                </button>

                <button
                  type="button"
                  onClick={() => setConfig({ ...config, salesVisibilityPercentage: 50 })}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    config.salesVisibilityPercentage === 50
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-700 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="font-bold">50% Ratio</div>
                  <div className="text-[10px] text-slate-500">5 of 10 sales (Half)</div>
                </button>

                <button
                  type="button"
                  onClick={() => setConfig({ ...config, salesVisibilityPercentage: 30 })}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    config.salesVisibilityPercentage === 30
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-700 font-bold'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="font-bold">30% Ratio</div>
                  <div className="text-[10px] text-slate-500">3 of 10 sales</div>
                </button>
              </div>

              {/* Slider for precision */}
              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600">Custom Slider:</span>
                  <span className="font-mono font-bold text-indigo-600">
                    {config.salesVisibilityPercentage ?? 45}% (approx{' '}
                    {((config.salesVisibilityPercentage ?? 45) / 10).toFixed(1)} of 10 sales)
                  </span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="90"
                  step="5"
                  value={config.salesVisibilityPercentage}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      salesVisibilityPercentage: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full accent-indigo-600 cursor-pointer"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <div>
                <label className="text-xs font-semibold text-slate-800 block">
                  Proportionally Mask Revenue Totals
                </label>
                <span className="text-[11px] text-slate-500">
                  Ensure reports & dashboards match visible sales
                </span>
              </div>
              <input
                type="checkbox"
                checked={config.maskReportsRevenue !== false}
                onChange={(e) =>
                  setConfig({ ...config, maskReportsRevenue: e.target.checked })
                }
                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Database Guarantee Box */}
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs space-y-2">
            <div className="font-bold text-emerald-900 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-emerald-700" />
              <span>Real Database Records Guarantee</span>
            </div>
            <p className="text-emerald-800 leading-relaxed text-[11px]">
              The underlying database records and inventory stock ledger always record 100% of all transactions. When a Dummy Admin completes a sale in the POS terminal, it is saved as usual with full sequential invoice numbers. Super Admin accounts always see 100% of records.
            </p>
          </div>
        </div>

        {/* Right Column (2 cols): Account Credentials & Live Simulation */}
        <div className="lg:col-span-2 space-y-6">
          {/* Account Credentials */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Dummy Admin Login Credentials
                </h4>
                <p className="text-xs text-slate-500">
                  Credentials used by the auditor or manager to sign in
                </p>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                ROLE: FULL OPERATIONAL ADMIN
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Display Full Name *
                </label>
                <input
                  type="text"
                  value={config.name}
                  onChange={(e) => setConfig({ ...config, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  placeholder="e.g. Ceylon Audit Manager"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Username *
                </label>
                <input
                  type="text"
                  value={config.username}
                  onChange={(e) => setConfig({ ...config, username: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  placeholder="e.g. dummy_admin"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Password
                </label>
                <input
                  type="password"
                  value={config.password || ''}
                  onChange={(e) => setConfig({ ...config, password: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  placeholder="Enter audit password"
                  autoComplete="new-password"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Quick PIN (POS & Terminal Lock)
                </label>
                <input
                  type="password"
                  maxLength={6}
                  value={config.pin}
                  onChange={(e) => setConfig({ ...config, pin: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 font-mono font-bold tracking-widest focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  placeholder="Enter 4-6 digit PIN"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">
                  Assigned Branch Location
                </label>
                <select
                  value={config.assignedLocationId || 'all'}
                  onChange={(e) =>
                    setConfig({ ...config, assignedLocationId: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  <option value="all">All Showroom & Warehouse Locations (Global Admin)</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500">
                User is authorized for POS billing, inventory, prices, receipts, and day closing.
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTestSwitch}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Switch active user to this Dummy Admin to preview system"
                >
                  <LogIn className="w-3.5 h-3.5 text-slate-600" />
                  <span>Switch to Dummy Admin (Test)</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveAndSync}
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Update Account</span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Simulation Preview */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-indigo-600" />
                  <span>Live Simulation with Current Store Sales</span>
                </h4>
                <p className="text-xs text-slate-500">
                  Deterministic preview of what this account will see right now
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs font-mono font-bold text-indigo-600">
                  {simulatedVisibleSales.length} / {totalActualSales.length} Sales Visible
                </span>
                <div className="text-[10px] text-slate-400">
                  ({totalActualSales.length > 0 ? Math.round((simulatedVisibleSales.length / totalActualSales.length) * 100) : 0}% actual ratio)
                </div>
              </div>
            </div>

            {/* Quick Metrics Comparison */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="text-[10px] font-bold text-slate-500 uppercase">
                  Total Real Sales
                </div>
                <div className="text-lg font-bold text-slate-900 font-mono">
                  {totalActualSales.length} bills
                </div>
                <div className="text-[10px] text-emerald-700 font-medium">
                  100% recorded in DB
                </div>
              </div>

              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                <div className="text-[10px] font-bold text-amber-800 uppercase">
                  Visible to Dummy Admin
                </div>
                <div className="text-lg font-bold text-amber-900 font-mono">
                  {simulatedVisibleSales.length} bills
                </div>
                <div className="text-[10px] text-amber-700 font-medium">
                  {config.salesVisibilityPercentage}% masked ratio
                </div>
              </div>

              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg col-span-2 sm:col-span-1">
                <div className="text-[10px] font-bold text-indigo-800 uppercase">
                  Masked / Real Only
                </div>
                <div className="text-lg font-bold text-indigo-900 font-mono">
                  {Math.max(0, totalActualSales.length - simulatedVisibleSales.length)} bills
                </div>
                <div className="text-[10px] text-indigo-700 font-medium">
                  Hidden from Dummy Admin
                </div>
              </div>
            </div>

            {/* Verification Table */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 sticky top-0">
                    <tr>
                      <th className="p-2.5 font-bold">Invoice #</th>
                      <th className="p-2.5 font-bold">Customer</th>
                      <th className="p-2.5 font-bold">Date & Time</th>
                      <th className="p-2.5 font-bold text-right">Amount</th>
                      <th className="p-2.5 font-bold text-center">Dummy Admin Visibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {totalActualSales.slice(0, 10).map((sale, idx) => {
                      const isVisible = isSaleVisibleToDummyAdmin(
                        sale.invoiceNumber || sale.id,
                        config.salesVisibilityPercentage
                      );
                      return (
                        <tr
                          key={sale.id || idx}
                          className={isVisible ? 'bg-white' : 'bg-slate-50/70 text-slate-500'}
                        >
                          <td className="p-2.5 font-mono font-bold text-slate-800">
                            {sale.invoiceNumber}
                          </td>
                          <td className="p-2.5 truncate max-w-[140px]">
                            {sale.customerName}
                          </td>
                          <td className="p-2.5 font-mono text-slate-500">
                            {sale.date}
                          </td>
                          <td className="p-2.5 font-mono font-semibold text-right text-slate-900">
                            {storeSettings.currencySymbol} {(sale.grandTotal ?? 0).toFixed(2)}
                          </td>
                          <td className="p-2.5 text-center">
                            {isVisible ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Visible ({config.salesVisibilityPercentage}%)</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-600 border border-slate-300">
                                <EyeOff className="w-3 h-3" />
                                <span>Masked (Real Only)</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
