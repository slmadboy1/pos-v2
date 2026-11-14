import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { NavbarKpiVisibilitySettings, UserRole } from '../../types';
import { X, ShieldCheck, Eye, EyeOff, Save, Check, RefreshCw } from 'lucide-react';

interface KpiVisibilityModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ALL_ROLES: { role: UserRole; label: string }[] = [
  { role: 'super_admin', label: 'Super Admin' },
  { role: 'branch_admin', label: 'Branch Admin' },
  { role: 'store_manager', label: 'Store Manager' },
  { role: 'cashier', label: 'Cashier' },
  { role: 'accountant', label: 'Accountant' },
  { role: 'wholesale_manager', label: 'Wholesale Mgr' },
  { role: 'inventory_manager', label: 'Inventory Mgr' },
  { role: 'cutting_master', label: 'Cutting Master' },
  { role: 'tailor_master', label: 'Tailor Master' },
  { role: 'auditor', label: 'Auditor' },
  { role: 'staff', label: 'Floor Staff' },
];

export const KpiVisibilityModal: React.FC<KpiVisibilityModalProps> = ({ isOpen, onClose }) => {
  const { storeSettings, updateStoreSettings } = useApp();

  const currentSettings: NavbarKpiVisibilitySettings = storeSettings.navbarKpiSettings || {
    enabled: true,
    salesVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'inventory_manager', 'auditor'],
    returnsVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
    expensesVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
    profitVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
    cashFlowVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor'],
    cashierSeesOnlyOwnRegister: true,
  };

  const [formState, setFormState] = useState<NavbarKpiVisibilitySettings>(currentSettings);
  const [savedSuccess, setSavedSuccess] = useState(false);

  if (!isOpen) return null;

  const toggleRole = (metric: keyof Omit<NavbarKpiVisibilitySettings, 'enabled' | 'cashierSeesOnlyOwnRegister'>, role: UserRole) => {
    const list = formState[metric] as UserRole[];
    const exists = list.includes(role);
    const updated = exists ? list.filter((r) => r !== role) : [...list, role];
    setFormState((prev) => ({
      ...prev,
      [metric]: updated,
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateStoreSettings({ navbarKpiSettings: formState });
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">Navbar Live Dashboard Access Control</h3>
              <p className="text-xs text-slate-400">Configure which metrics are visible to which staff roles</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-6">
          {/* Master Toggle */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-slate-900">Enable Navbar Live Performance Dashboard</div>
              <div className="text-xs text-slate-500">Show real-time sales, returns, expenses, profit, and cash flow in top header</div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={formState.enabled}
                onChange={(e) => setFormState((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
            </label>
          </div>

          {/* Cashier Scoping */}
          <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-sky-950">Cashier Register Scoping Rule</div>
              <div className="text-xs text-sky-800 mt-0.5">
                When enabled, Cashiers only see their own active counter's sales and drawer cash. When disabled, cashiers see branch totals.
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-4">
              <input
                type="checkbox"
                checked={formState.cashierSeesOnlyOwnRegister ?? true}
                onChange={(e) => setFormState((prev) => ({ ...prev, cashierSeesOnlyOwnRegister: e.target.checked }))}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-sky-600"></div>
            </label>
          </div>

          {/* Role Visibility Matrix */}
          <div className="space-y-4">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              Role Visibility Matrix (Click pills to toggle)
            </h4>

            {/* Metric 1: Total Sales */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-emerald-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Today Total Sales
                </span>
                <span className="text-[11px] text-slate-500">{formState.salesVisibleRoles.length} roles allowed</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ROLES.map(({ role, label }) => {
                  const active = formState.salesVisibleRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole('salesVisibleRoles', role)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}{label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Metric 2: Total Returns */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-amber-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Today Total Returns & Refunds
                </span>
                <span className="text-[11px] text-slate-500">{formState.returnsVisibleRoles.length} roles allowed</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ROLES.map(({ role, label }) => {
                  const active = formState.returnsVisibleRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole('returnsVisibleRoles', role)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}{label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Metric 3: Total Expenses */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-rose-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  Today Expenses & Petty Cash Out
                </span>
                <span className="text-[11px] text-slate-500">{formState.expensesVisibleRoles.length} roles allowed</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ROLES.map(({ role, label }) => {
                  const active = formState.expensesVisibleRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole('expensesVisibleRoles', role)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}{label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Metric 4: Today Profit */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-indigo-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-indigo-500" />
                  Today Net Profit (Revenue - COGS - Expenses)
                </span>
                <span className="text-[11px] text-slate-500">{formState.profitVisibleRoles.length} roles allowed</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ROLES.map(({ role, label }) => {
                  const active = formState.profitVisibleRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole('profitVisibleRoles', role)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}{label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Metric 5: Cash Flow / Cash in Registers */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-teal-800 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-teal-500" />
                  Cash in Register Drawers / Cash Flow
                </span>
                <span className="text-[11px] text-slate-500">{formState.cashFlowVisibleRoles.length} roles allowed</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ROLES.map(({ role, label }) => {
                  const active = formState.cashFlowVisibleRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole('cashFlowVisibleRoles', role)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-teal-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}{label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
            >
              {savedSuccess ? (
                <>
                  <Check className="w-4 h-4 text-emerald-300" />
                  <span>Settings Saved!</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save Visibility Settings</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
