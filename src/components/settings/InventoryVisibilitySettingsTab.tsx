import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { StoreSettings } from '../../types';
import {
  INVENTORY_FORM_GROUPS,
  InventoryFormGroupId,
  getInventoryFieldDefinitions,
} from '../../utils/inventoryFieldConfig';
import { Save, RotateCcw, Eye, EyeOff, Search, Columns, Lock } from 'lucide-react';

interface InventoryVisibilitySettingsTabProps {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  onSave: () => void;
  triggerSuccess: (msg: string) => void;
}

export const InventoryVisibilitySettingsTab: React.FC<InventoryVisibilitySettingsTabProps> = ({
  formSettings,
  setFormSettings,
  onSave,
  triggerSuccess,
}) => {
  const { locations } = useApp();
  const [groupFilter, setGroupFilter] = useState<InventoryFormGroupId>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const allFields = useMemo(() => getInventoryFieldDefinitions(locations), [locations]);
  const hiddenFields = formSettings.inventoryFieldVisibility?.hiddenFields || {};

  const filteredFields = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allFields.filter((f) => {
      if (groupFilter !== 'all' && f.group !== groupFilter) return false;
      if (!q) return true;
      return (
        f.key.toLowerCase().includes(q) ||
        f.label.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q)
      );
    });
  }, [allFields, groupFilter, searchQuery]);

  const visibleCount = useMemo(
    () => allFields.filter((f) => f.required || hiddenFields[f.key] !== true).length,
    [allFields, hiddenFields]
  );

  const toggleField = (fieldKey: string, required?: boolean) => {
    if (required || fieldKey === 'Name') return;
    setFormSettings((prev) => {
      const curHidden = prev.inventoryFieldVisibility?.hiddenFields || {};
      const nextHidden = { ...curHidden };
      if (curHidden[fieldKey] === true) {
        delete nextHidden[fieldKey];
      } else {
        nextHidden[fieldKey] = true;
      }
      return {
        ...prev,
        inventoryFieldVisibility: {
          ...(prev.inventoryFieldVisibility || {}),
          hiddenFields: nextHidden,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const handleShowAllInScope = (show: boolean) => {
    setFormSettings((prev) => {
      const nextHidden = { ...(prev.inventoryFieldVisibility?.hiddenFields || {}) };
      filteredFields.forEach((f) => {
        if (f.required || f.key === 'Name') return;
        if (show) {
          delete nextHidden[f.key];
        } else {
          nextHidden[f.key] = true;
        }
      });
      return {
        ...prev,
        inventoryFieldVisibility: {
          ...(prev.inventoryFieldVisibility || {}),
          hiddenFields: nextHidden,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const handleResetDefaults = () => {
    setFormSettings((prev) => ({
      ...prev,
      inventoryFieldVisibility: {
        hiddenFields: {},
        lockedFields: {},
        updatedAt: new Date().toISOString(),
      },
    }));
    triggerSuccess('Reset all product manual-add fields to default visible.');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* Header Bar */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Columns className="w-4 h-4 text-indigo-600 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Product Manual-Add Column Visibility Settings
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Configure store-wide default visibility for all {allFields.length} product columns across Manual Add &amp; Edit modals. Operators can still toggle permitted fields locally inside the form.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium rounded-lg text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Show All Defaults</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSave();
                triggerSuccess('Product Form Visibility Settings Saved.');
              }}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Visibility Settings</span>
            </button>
          </div>
        </div>

        {/* Filter & Summary Bar */}
        <div className="p-3 sm:px-5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setGroupFilter('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                groupFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              All Fields ({allFields.length})
            </button>
            {INVENTORY_FORM_GROUPS.map((grp) => {
              const count = allFields.filter((f) => f.group === grp.id).length;
              return (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => setGroupFilter(grp.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    groupFilter === grp.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {grp.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter column name or CSV key..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-w-[210px]"
              />
            </div>
            <button
              type="button"
              onClick={() => handleShowAllInScope(true)}
              className="px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-white border border-emerald-200 hover:bg-emerald-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Show Scope
            </button>
            <button
              type="button"
              onClick={() => handleShowAllInScope(false)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Hide Optional
            </button>
          </div>
        </div>

        {/* Summary Line */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="tabular-nums">
            Showing <strong className="text-slate-900">{visibleCount}</strong> of{' '}
            <strong className="text-slate-900">{allFields.length}</strong> columns by default
            <span aria-hidden="true"> · </span>
            <strong className="text-slate-900">{allFields.length - visibleCount}</strong> hidden
          </div>
          <div className="text-[11px] text-slate-500">
            Role-restricted fields in Admin Controls &amp; Roles remain enforced regardless of default visibility.
          </div>
        </div>

        {/* Field Visibility Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <th className="py-2.5 px-4">Field Label &amp; Purpose</th>
                <th className="py-2.5 px-4">CSV Column Key</th>
                <th className="py-2.5 px-4">Section Tab</th>
                <th className="py-2.5 px-4 text-right">Default Form State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredFields.map((field) => {
                const isReq = Boolean(field.required || field.key === 'Name');
                const isVisible = isReq ? true : hiddenFields[field.key] !== true;
                const grpMeta = INVENTORY_FORM_GROUPS.find((g) => g.id === field.group);

                return (
                  <tr key={field.key} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{field.label}</div>
                      <div className="text-[11px] text-slate-500">{field.description}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">
                      {field.key}
                    </td>
                    <td className="py-2.5 px-4 text-[11px] text-slate-600">
                      {grpMeta?.shortLabel || field.group}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {isReq ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                          <Lock className="w-3 h-3" />
                          Required
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleField(field.key, field.required)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            isVisible
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          <span>{isVisible ? 'Visible' : 'Hidden'}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredFields.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                    No fields match your search filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
