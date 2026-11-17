import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Tag,
  Plus,
  Edit3,
  Trash2,
  Check,
  X,
  Layers,
  Sparkles,
  Save,
  RotateCcw,
  SlidersHorizontal,
  Info,
  Scale,
  Wallet,
  Truck,
  Users,
  CreditCard,
  Percent,
  Ruler,
  Scissors,
  Award,
  Search,
  CheckCircle2,
  Store,
  ArrowUp,
  ArrowDown,
  Printer,
} from 'lucide-react';
import { StoreSettings, FabricItem, TaxSlabMaster, PaymentMethodMaster } from '../../types';

interface CategoriesMastersTabProps {
  formSettings: StoreSettings;
  setFormSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  fabrics: FabricItem[];
  onSave: () => void;
  triggerSuccess: (msg: string) => void;
  initialCatalogFilter?: string;
}

// Industry Textile Standards Suggestions
const SUGGESTIONS = {
  categories: [
    'Mulberry Silk', 'Egyptian Cotton', 'French Linen', 'Georgette', 'Chiffon',
    'Brocade', 'Velvet', 'Organza', 'Modal Satin', 'Rayon Twill', 'Raw Silk',
    'Muslin', 'Poplin', 'Lycra Blend', 'Organic Voile', 'Pashmina Wool', 'Jacquard Drapery'
  ],
  weaves: [
    'Plain Weave', 'Satin Weave', 'Twill Weave', 'Jacquard Weave', 'Dobby Weave',
    'Handloom Pitloom', 'Powerloom Mill', 'Pile Velvet', 'Basket Weave', 'Herringbone',
    'Waffle Weave', 'Oxford Weave', 'Chanderi Weave'
  ],
  units: ['meters', 'yards', 'pieces', 'rolls', 'kgs', 'bolts', 'bundles', 'than', 'cms', 'packets'],
  billingCounters: [
    'Counter 1 (Main Entrance)',
    'Counter 2 (Fabrics & Sarees)',
    'Counter 3 (Billing & Accounts)',
    'Counter 4 (Express Checkout)',
    'VIP / Wholesale Desk',
    'Ground Floor Cashier Desk',
    '1st Floor Silk Section',
    'Boutique Quick Pay Counter',
    'Fast Track Meter Cut Counter',
    'Alteration & Delivery Counter',
  ],
  pettyCash: [
    'Tea & Refreshments', 'Cleaning & Housekeeping', 'Stationery & Printing',
    'Courier & Logistics', 'Minor Repairs & Maintenance', 'Electricity & Fuel',
    'Local Transportation', 'Packaging & Bag Supplies', 'Staff Welfare & Lunch'
  ],
  vendors: [
    'Customer', 'Weaving Mill', 'Yarn Supplier', 'Dyeing & Printing',
    'Embroidery Unit', 'Wholesaler', 'Imported Fabrics', 'Accessories & Trims',
    'Handloom Cluster', 'Master Weaver', 'Transporter / Logistics'
  ],
  customers: [
    'Retail Walk-in', 'Wholesale Buyer', 'Boutique / Atelier', 'Fashion Designer',
    'Garment Manufacturer', 'Institutional / Corporate', 'Bridal & Trousseau', 'Export Client'
  ],
  grades: [
    'Grade A (Fresh / Export)', 'Grade B (Standard Commercial)',
    'Grade C (Seconds / Minor Slub)', 'Clearance / End of Roll', 'Sample Cut / Swatch'
  ],
  widths: [
    '36" (0.91m)', '42" (1.07m)', '44" (1.12m)', '48" (1.22m)',
    '54" (1.37m)', '58" (1.47m)', '60" (1.52m)', '72" (1.83m)'
  ],
  finishes: [
    'Raw Greige', 'Piece Dyed', 'Yarn Dyed', 'Digital Printed', 'Screen Printed',
    'Hand Block Printed', 'Mercerized', 'Embroidered', 'Foil Printed', 'Stone Washed', 'Water Repellent'
  ],
  compositions: [
    '100% Pure Mulberry Silk', '100% Organic Cotton', '100% Pure French Linen',
    'Silk & Wool Blend', 'Modal / MicroModal', 'Viscose Rayon', 'Poly-Cotton Blend',
    'Pure Pashmina Wool', 'Silk Brocade with Zari'
  ],
};

// Reusable String Catalog Item Manager Component
interface StringCatalogSectionProps {
  title: string;
  description: string;
  badgeLabel: string;
  badgeColor: string;
  icon: React.ReactNode;
  items: string[];
  suggestions: string[];
  placeholder: string;
  onAdd: (item: string) => void;
  onUpdate: (oldItem: string, newItem: string) => void;
  onDelete: (item: string) => void;
  inventoryCounts?: Record<string, number>;
  dualPartyHighlight?: boolean;
}

const StringCatalogSection: React.FC<StringCatalogSectionProps> = ({
  title,
  description,
  badgeLabel,
  badgeColor,
  icon,
  items,
  suggestions,
  placeholder,
  onAdd,
  onUpdate,
  onDelete,
  inventoryCounts,
  dualPartyHighlight,
}) => {
  const [newItemText, setNewItemText] = useState('');
  const [editingItem, setEditingItem] = useState<string | null>(null);
  const [editingVal, setEditingVal] = useState('');
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<string | null>(null);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newItemText.trim();
    if (!trimmed) return;
    if (items.some((i) => i.toLowerCase() === trimmed.toLowerCase())) {
      return;
    }
    onAdd(trimmed);
    setNewItemText('');
  };

  const handleStartEdit = (item: string) => {
    setEditingItem(item);
    setEditingVal(item);
    setConfirmDeleteItem(null);
  };

  const handleSaveEdit = (oldItem: string) => {
    const trimmed = editingVal.trim();
    if (!trimmed || trimmed === oldItem) {
      setEditingItem(null);
      return;
    }
    if (items.some((i) => i.toLowerCase() === trimmed.toLowerCase() && i.toLowerCase() !== oldItem.toLowerCase())) {
      setEditingItem(null);
      return;
    }
    onUpdate(oldItem, trimmed);
    setEditingItem(null);
  };

  const availableSuggestions = suggestions.filter(
    (s) => !items.some((i) => i.toLowerCase() === s.toLowerCase())
  );

  return (
    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">{title}</h4>
          <span className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold border ${badgeColor}`}>
            {items.length} {badgeLabel}
          </span>
        </div>
      </div>
      <p className="text-xs text-slate-500">{description}</p>

      {/* Suggested Quick Add Chips */}
      {availableSuggestions.length > 0 && (
        <div className="bg-white p-2.5 rounded-lg border border-slate-200 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Click to add textile industry standard:</span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pt-0.5">
            {availableSuggestions.slice(0, 10).map((sugg) => (
              <button
                key={sugg}
                type="button"
                onClick={() => onAdd(sugg)}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
                <span>{sugg}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Add Item Form */}
      <form onSubmit={handleAddSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={newItemText}
          onChange={(e) => setNewItemText(e.target.value)}
          placeholder={placeholder}
          className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={!newItemText.trim()}
          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1 shadow-xs transition-colors disabled:opacity-40 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </form>

      {/* Item Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 pt-1">
        {items.map((item, idx) => {
          const isEditing = editingItem === item;
          const count = inventoryCounts ? inventoryCounts[item] ?? 0 : undefined;
          const isDual = dualPartyHighlight && item.toLowerCase() === 'customer';

          return (
            <div
              key={`${item}-${idx}`}
              className={`p-2 rounded-lg border flex items-center justify-between gap-1.5 shadow-2xs text-xs transition-all ${
                isDual
                  ? 'bg-purple-50 border-purple-300 text-purple-900 font-bold'
                  : 'bg-white border-slate-200 text-slate-800'
              }`}
            >
              {isEditing ? (
                <div className="flex items-center gap-1 flex-1">
                  <input
                    type="text"
                    value={editingVal}
                    onChange={(e) => setEditingVal(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveEdit(item);
                      if (e.key === 'Escape') setEditingItem(null);
                    }}
                    autoFocus
                    className="flex-1 px-1.5 py-0.5 border border-indigo-400 rounded text-xs text-slate-900 font-bold focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEdit(item)}
                    className="p-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    title="Save"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingItem(null)}
                    className="p-1 rounded bg-slate-100 text-slate-600 hover:bg-slate-200"
                    title="Cancel"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate font-semibold text-slate-800">{item}</span>
                    {count !== undefined && (
                      <span className="text-[10px] px-1 py-0.2 rounded-full bg-slate-100 text-slate-600 font-mono">
                        {count} rolls
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {confirmDeleteItem === item ? (
                      <div className="flex items-center gap-1 animate-in fade-in">
                        <button
                          type="button"
                          onClick={() => {
                            onDelete(item);
                            setConfirmDeleteItem(null);
                          }}
                          className="px-1.5 py-0.5 bg-rose-600 text-white rounded text-[10px] font-bold"
                          title="Confirm Delete"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteItem(null)}
                          className="p-0.5 text-slate-500 hover:bg-slate-200 rounded"
                          title="Cancel"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStartEdit(item)}
                          className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-slate-100 transition-colors"
                          title="Edit"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteItem(item)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const CategoriesMastersTab: React.FC<CategoriesMastersTabProps> = ({
  formSettings,
  setFormSettings,
  fabrics,
  onSave,
  triggerSuccess,
  initialCatalogFilter,
}) => {
  const { updateStoreSettings } = useApp();
  const [catalogFilter, setCatalogFilter] = useState<string>(initialCatalogFilter || 'all');
  const [searchQuery, setSearchQuery] = useState('');

  React.useEffect(() => {
    if (initialCatalogFilter) {
      setCatalogFilter(initialCatalogFilter);
    }
  }, [initialCatalogFilter]);

  // Editing Tax Slab state
  const [newTaxName, setNewTaxName] = useState('');
  const [newTaxRate, setNewTaxRate] = useState<number>(5);
  const [newTaxHsn, setNewTaxHsn] = useState('');
  const [newTaxDesc, setNewTaxDesc] = useState('');
  const [editingTaxId, setEditingTaxId] = useState<string | null>(null);
  const [editingTaxName, setEditingTaxName] = useState('');
  const [editingTaxRate, setEditingTaxRate] = useState<number>(5);
  const [editingTaxHsn, setEditingTaxHsn] = useState('');
  const [editingTaxDesc, setEditingTaxDesc] = useState('');

  // Editing Payment Method state
  const [newPaymentName, setNewPaymentName] = useState('');
  const [newPaymentCode, setNewPaymentCode] = useState('');
  const [newPaymentRequiresRef, setNewPaymentRequiresRef] = useState(false);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editingPaymentName, setEditingPaymentName] = useState('');
  const [editingPaymentRequiresRef, setEditingPaymentRequiresRef] = useState(false);

  // Compute roll inventory counts by category and weave
  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    fabrics.forEach((f) => {
      if (f.category) {
        map[f.category] = (map[f.category] || 0) + 1;
      }
    });
    return map;
  }, [fabrics]);

  const weaveCounts = useMemo(() => {
    const map: Record<string, number> = {};
    fabrics.forEach((f) => {
      if (f.weave) {
        map[f.weave] = (map[f.weave] || 0) + 1;
      }
    });
    return map;
  }, [fabrics]);

  // Helpers to update array catalogs in formSettings and persist immediately
  const updateSettingsAndPersist = (updater: (prev: StoreSettings) => StoreSettings) => {
    const next = updater(formSettings);
    setFormSettings(next);
    updateStoreSettings(next);
  };

  const updateList = (key: keyof StoreSettings, updater: (prev: string[]) => string[]) => {
    const current = (formSettings[key] as string[]) || [];
    const updated = updater(current);
    updateSettingsAndPersist((prev) => ({
      ...prev,
      [key]: updated,
    }));
  };

  const handleSeedStandards = () => {
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customCategories: Array.from(new Set([...(prev.customCategories || []), ...SUGGESTIONS.categories])),
      customWeaveTypes: Array.from(new Set([...(prev.customWeaveTypes || []), ...SUGGESTIONS.weaves])),
      customUnits: Array.from(new Set([...(prev.customUnits || []), ...SUGGESTIONS.units])),
      billingCounters: Array.from(new Set([...(prev.billingCounters || []), ...SUGGESTIONS.billingCounters])),
      pettyCashCategories: Array.from(new Set([...(prev.pettyCashCategories || []), ...SUGGESTIONS.pettyCash])),
      vendorCategories: Array.from(new Set([...(prev.vendorCategories || []), ...SUGGESTIONS.vendors])),
      customCustomerCategories: Array.from(new Set([...(prev.customCustomerCategories || []), ...SUGGESTIONS.customers])),
      customFabricGrades: Array.from(new Set([...(prev.customFabricGrades || []), ...SUGGESTIONS.grades])),
      customFabricWidths: Array.from(new Set([...(prev.customFabricWidths || []), ...SUGGESTIONS.widths])),
      customFabricFinishes: Array.from(new Set([...(prev.customFabricFinishes || []), ...SUGGESTIONS.finishes])),
      customFiberCompositions: Array.from(new Set([...(prev.customFiberCompositions || []), ...SUGGESTIONS.compositions])),
    }));
    triggerSuccess('Textile industry standard catalogs seeded successfully!');
  };

  // Tax Slabs handlers
  const handleAddTaxSlab = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaxName.trim()) return;
    const newSlab: TaxSlabMaster = {
      id: `tax_${Date.now()}`,
      name: newTaxName.trim(),
      rate: Number(newTaxRate) || 0,
      hsnCode: newTaxHsn.trim() || undefined,
      description: newTaxDesc.trim() || undefined,
      isDefault: false,
    };
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customTaxSlabs: [...(prev.customTaxSlabs || []), newSlab],
    }));
    setNewTaxName('');
    setNewTaxRate(5);
    setNewTaxHsn('');
    setNewTaxDesc('');
    triggerSuccess(`Tax slab "${newSlab.name}" added and saved.`);
  };

  const handleSaveTaxSlabEdit = (id: string) => {
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customTaxSlabs: (prev.customTaxSlabs || []).map((s) =>
        s.id === id
          ? {
              ...s,
              name: editingTaxName.trim() || s.name,
              rate: Number(editingTaxRate) || 0,
              hsnCode: editingTaxHsn.trim() || undefined,
              description: editingTaxDesc.trim() || undefined,
            }
          : s
      ),
    }));
    setEditingTaxId(null);
    triggerSuccess('Tax slab updated and saved.');
  };

  const handleDeleteTaxSlab = (id: string) => {
    const slabs = formSettings.customTaxSlabs || [];
    if (slabs.length <= 1) {
      triggerSuccess('At least one tax slab must remain configured.');
      return;
    }
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customTaxSlabs: slabs.filter((s) => s.id !== id),
    }));
    triggerSuccess('Tax slab removed and saved.');
  };

  const handleToggleDefaultTaxSlab = (id: string) => {
    const slabs = formSettings.customTaxSlabs || [];
    const target = slabs.find((s) => s.id === id);
    if (!target) return;
    updateSettingsAndPersist((prev) => ({
      ...prev,
      defaultTaxCategoryId: id,
      defaultTaxRatePercent: target.rate,
      customTaxSlabs: slabs.map((s) => ({ ...s, isDefault: s.id === id })),
    }));
    triggerSuccess(`Set "${target.name}" (${target.rate}%) as default tax slab and saved.`);
  };

  // Payment Methods handlers
  const handleAddPaymentMethod = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPaymentName.trim()) return;
    const generatedCode = newPaymentCode.trim() || newPaymentName.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const newPm: PaymentMethodMaster = {
      id: `pm_${Date.now()}`,
      name: newPaymentName.trim(),
      code: generatedCode,
      isActive: true,
      requiresReference: newPaymentRequiresRef,
    };
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customPaymentMethods: [...(prev.customPaymentMethods || []), newPm],
    }));
    setNewPaymentName('');
    setNewPaymentCode('');
    setNewPaymentRequiresRef(false);
    triggerSuccess(`Payment method "${newPm.name}" added and saved.`);
  };

  const handleTogglePaymentActive = (id: string) => {
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customPaymentMethods: (prev.customPaymentMethods || []).map((pm) =>
        pm.id === id ? { ...pm, isActive: !pm.isActive } : pm
      ),
    }));
  };

  const handleSavePaymentEdit = (id: string) => {
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customPaymentMethods: (prev.customPaymentMethods || []).map((pm) =>
        pm.id === id
          ? {
              ...pm,
              name: editingPaymentName.trim() || pm.name,
              requiresReference: editingPaymentRequiresRef,
            }
          : pm
      ),
    }));
    setEditingPaymentId(null);
    triggerSuccess('Payment method updated and saved.');
  };

  const handleDeletePayment = (id: string) => {
    const list = formSettings.customPaymentMethods || [];
    if (list.length <= 1) {
      triggerSuccess('At least one payment method must remain active.');
      return;
    }
    updateSettingsAndPersist((prev) => ({
      ...prev,
      customPaymentMethods: list.filter((pm) => pm.id !== id),
    }));
    triggerSuccess('Payment method removed and saved.');
  };

  const NAV_TABS = [
    { id: 'all', label: 'All Catalogs (13)', icon: Layers },
    { id: 'categories', label: 'Fabric Categories', icon: Tag },
    { id: 'weaves', label: 'Weave Types', icon: Scissors },
    { id: 'units', label: 'Units of Measure', icon: Scale },
    { id: 'billing_counters', label: 'Billing Registers', icon: Store },
    { id: 'payment_methods', label: 'Payment Tenders', icon: Wallet },
    { id: 'tax_slabs', label: 'Tax & GST Slabs', icon: Percent },
    { id: 'petty_cash', label: 'Expense Heads', icon: CreditCard },
    { id: 'vendors', label: 'Vendor Roles', icon: Truck },
    { id: 'customers', label: 'Customer Segments', icon: Users },
    { id: 'grades', label: 'Quality Grades', icon: Award },
    { id: 'widths', label: 'Fabric Widths', icon: Ruler },
    { id: 'finishes', label: 'Finishes & Dye', icon: SlidersHorizontal },
    { id: 'compositions', label: 'Compositions', icon: Sparkles },
  ];

  return (
    <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
            <Tag className="w-4 h-4 text-indigo-600" />
            <span>Master Catalogue & Categories Manager</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
              13 Catalogs Active
            </span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Master lists for roll entry, billing dropdowns, filters, registers, and accounting vouchers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSeedStandards}
            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Seed textile standards into catalogs"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
            <span>Seed Standards</span>
          </button>
        </div>
      </div>

      <div className="space-y-6">
        {/* Quick Filter Bar & Search */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
          {/* Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0 scrollbar-thin">
            {NAV_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCatalogFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer ${
                  catalogFilter === tab.id
                    ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <tab.icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Quick Search */}
          <div className="relative shrink-0 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search in catalogs..."
              className="w-full pl-8 pr-3 py-1 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* 1. Fabric Categories */}
        {(catalogFilter === 'all' || catalogFilter === 'categories') && (
          <StringCatalogSection
            title="1. Fabric Categories & Classifications"
            description="High-level category groups used for POS product cards, inventory segmentation, and sales reporting."
            badgeLabel="Categories"
            badgeColor="bg-indigo-50 text-indigo-700 border-indigo-200"
            icon={<Tag className="w-4 h-4 text-indigo-600" />}
            items={formSettings.customCategories || []}
            suggestions={SUGGESTIONS.categories}
            placeholder="Add new fabric category (e.g. Georgette, Pashmina)..."
            inventoryCounts={categoryCounts}
            onAdd={(item) => updateList('customCategories', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customCategories', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customCategories', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 2. Fabric Weaves */}
        {(catalogFilter === 'all' || catalogFilter === 'weaves') && (
          <StringCatalogSection
            title="2. Fabric Weave Types & Loom Structures"
            description="Weaving pattern classifications (Jacquard, Satin, Handloom Pitloom) shown on barcode labels and roll dossiers."
            badgeLabel="Weaves"
            badgeColor="bg-emerald-50 text-emerald-700 border-emerald-200"
            icon={<Scissors className="w-4 h-4 text-emerald-600" />}
            items={formSettings.customWeaveTypes || []}
            suggestions={SUGGESTIONS.weaves}
            placeholder="Add weave type (e.g. Chanderi, Herringbone)..."
            inventoryCounts={weaveCounts}
            onAdd={(item) => updateList('customWeaveTypes', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customWeaveTypes', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customWeaveTypes', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 3. Units of Measure */}
        {(catalogFilter === 'all' || catalogFilter === 'units') && (
          <StringCatalogSection
            title="3. Units of Measure (UOM)"
            description="Measurement units for stock ledger and cutting (meters, yards, rolls, pieces, than)."
            badgeLabel="Units"
            badgeColor="bg-blue-50 text-blue-700 border-blue-200"
            icon={<Scale className="w-4 h-4 text-blue-600" />}
            items={formSettings.customUnits || []}
            suggestions={SUGGESTIONS.units}
            placeholder="Add unit (e.g. meters, yards, rolls)..."
            onAdd={(item) => updateList('customUnits', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customUnits', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customUnits', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 4. Billing Registers & Counters */}
        {(catalogFilter === 'all' || catalogFilter === 'billing_counters') && (
          <StringCatalogSection
            title="4. Billing Registers & POS Counters"
            description="Physical checkout counters, cash drawers, and terminal registers allocated to shifts and printed on receipts."
            badgeLabel="Counters"
            badgeColor="bg-purple-50 text-purple-700 border-purple-200"
            icon={<Store className="w-4 h-4 text-purple-600" />}
            items={formSettings.billingCounters || []}
            suggestions={SUGGESTIONS.billingCounters}
            placeholder="Add checkout register (e.g. Counter 5, Silk Desk)..."
            onAdd={(item) => updateList('billingCounters', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('billingCounters', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('billingCounters', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 5. Payment Methods */}
        {(catalogFilter === 'all' || catalogFilter === 'payment_methods') && (
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-amber-600" />
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  5. Payment Tenders & Settlement Gateways
                </h4>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded font-bold border bg-amber-50 text-amber-700 border-amber-200">
                  {(formSettings.customPaymentMethods || []).length} Tenders
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Payment tenders accepted at POS checkout (Cash, Credit Card, UPI, Cheque, Khata Credit, Store Voucher).
            </p>

            {/* Add Payment Form */}
            <form onSubmit={handleAddPaymentMethod} className="bg-white p-3 rounded-lg border border-slate-200 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newPaymentName}
                  onChange={(e) => setNewPaymentName(e.target.value)}
                  placeholder="Payment Tender Name (e.g. Apple Pay)..."
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
                <input
                  type="text"
                  value={newPaymentCode}
                  onChange={(e) => setNewPaymentCode(e.target.value)}
                  placeholder="Unique Code (e.g. apple_pay)..."
                  className="px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPaymentRequiresRef}
                    onChange={(e) => setNewPaymentRequiresRef(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded border-slate-300"
                  />
                  <span>Requires Ref / Txn ID</span>
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!newPaymentName.trim()}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1 shadow-xs disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Tender</span>
                </button>
              </div>
            </form>

            {/* Payment Method Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
              {(formSettings.customPaymentMethods || []).map((pm) => {
                const isEditing = editingPaymentId === pm.id;

                return (
                  <div
                    key={pm.id}
                    className={`p-3 rounded-lg border bg-white flex flex-col justify-between gap-2 shadow-2xs text-xs transition-all ${
                      pm.isActive ? 'border-slate-200' : 'border-slate-200 opacity-60 bg-slate-50'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editingPaymentName}
                          onChange={(e) => setEditingPaymentName(e.target.value)}
                          className="w-full px-2 py-1 border border-indigo-400 rounded text-xs font-bold"
                        />
                        <label className="flex items-center gap-2 text-[11px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={editingPaymentRequiresRef}
                            onChange={(e) => setEditingPaymentRequiresRef(e.target.checked)}
                            className="w-3.5 h-3.5 text-indigo-600 rounded"
                          />
                          <span>Requires Reference Number</span>
                        </label>
                        <div className="flex items-center gap-1 justify-end">
                          <button
                            type="button"
                            onClick={() => handleSavePaymentEdit(pm.id)}
                            className="px-2 py-1 rounded bg-emerald-600 text-white font-bold text-[11px]"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPaymentId(null)}
                            className="px-2 py-1 rounded bg-slate-200 text-slate-700 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-900 block">{pm.name}</span>
                            <span className="text-[10px] font-mono text-slate-400">code: {pm.code}</span>
                          </div>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.2 rounded uppercase ${
                              pm.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {pm.isActive ? 'Active' : 'Disabled'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                          <label className="flex items-center gap-1.5 text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={pm.isActive}
                              onChange={() => handleTogglePaymentActive(pm.id)}
                              className="w-3.5 h-3.5 text-indigo-600 rounded"
                            />
                            <span>Enable at POS</span>
                          </label>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPaymentId(pm.id);
                                setEditingPaymentName(pm.name);
                                setEditingPaymentRequiresRef(Boolean(pm.requiresReference));
                              }}
                              className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-slate-100"
                              title="Edit"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePayment(pm.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50"
                              title="Delete"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 6. Tax & GST Slabs */}
        {(catalogFilter === 'all' || catalogFilter === 'tax_slabs') && (
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Percent className="w-4 h-4 text-cyan-600" />
                <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  6. Master Tax Slabs & HSN Classifications
                </h4>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded font-bold border bg-cyan-50 text-cyan-700 border-cyan-200">
                  {(formSettings.customTaxSlabs || []).length} Slabs
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Tax categories automatically applied to fabric billing, purchases, and printed tax invoices.
            </p>

            {/* Add Tax Slab Form */}
            <form onSubmit={handleAddTaxSlab} className="bg-white p-3 rounded-lg border border-slate-200 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={newTaxName}
                  onChange={(e) => setNewTaxName(e.target.value)}
                  placeholder="Tax Slab Name (e.g. 5% Standard Weaves)..."
                  className="sm:col-span-2 px-3 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={newTaxRate}
                    onChange={(e) => setNewTaxRate(parseFloat(e.target.value) || 0)}
                    placeholder="Rate %"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                  <span className="text-xs font-bold text-slate-600">%</span>
                </div>
                <input
                  type="text"
                  value={newTaxHsn}
                  onChange={(e) => setNewTaxHsn(e.target.value)}
                  placeholder="HSN / SAC Code (e.g. 5007)..."
                  className="px-3 py-1.5 border border-slate-300 rounded-lg font-mono text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={newTaxDesc}
                  onChange={(e) => setNewTaxDesc(e.target.value)}
                  placeholder="Description or applicability note..."
                  className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!newTaxName.trim()}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1 shadow-xs disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Tax Slab</span>
                </button>
              </div>
            </form>

            {/* Tax Slabs List */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
              {(formSettings.customTaxSlabs || []).map((slab) => {
                const isEditing = editingTaxId === slab.id;
                const isDefault = formSettings.defaultTaxCategoryId === slab.id || slab.isDefault;

                return (
                  <div
                    key={slab.id}
                    className={`p-3 rounded-lg border bg-white flex flex-col justify-between gap-2 shadow-2xs text-xs transition-all ${
                      isDefault ? 'border-indigo-500 ring-2 ring-indigo-200 bg-indigo-50/20' : 'border-slate-200'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editingTaxName}
                          onChange={(e) => setEditingTaxName(e.target.value)}
                          className="w-full px-2 py-1 border border-indigo-400 rounded text-xs font-bold"
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            step="0.1"
                            value={editingTaxRate}
                            onChange={(e) => setEditingTaxRate(parseFloat(e.target.value) || 0)}
                            className="px-2 py-1 border border-indigo-400 rounded text-xs font-mono"
                          />
                          <input
                            type="text"
                            value={editingTaxHsn}
                            onChange={(e) => setEditingTaxHsn(e.target.value)}
                            placeholder="HSN Code"
                            className="px-2 py-1 border border-indigo-400 rounded text-xs font-mono"
                          />
                        </div>
                        <div className="flex items-center gap-1 justify-end">
                          <button
                            type="button"
                            onClick={() => handleSaveTaxSlabEdit(slab.id)}
                            className="px-2 py-1 rounded bg-emerald-600 text-white font-bold text-[11px]"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTaxId(null)}
                            className="px-2 py-1 rounded bg-slate-200 text-slate-700 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900">{slab.name}</span>
                              {isDefault && (
                                <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-600 text-white">
                                  Default
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Rate: <strong className="text-slate-800">{slab.rate}%</strong>
                              {slab.hsnCode && <span className="ml-2 font-mono">HSN: {slab.hsnCode}</span>}
                            </div>
                            {slab.description && (
                              <div className="text-[10px] text-slate-400 italic mt-0.5">{slab.description}</div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                          {!isDefault ? (
                            <button
                              type="button"
                              onClick={() => handleToggleDefaultTaxSlab(slab.id)}
                              className="text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
                            >
                              Set as Default
                            </button>
                          ) : (
                            <span className="text-emerald-700 font-semibold flex items-center gap-1 text-[11px]">
                              <CheckCircle2 className="w-3 h-3" /> Active Cart Slab
                            </span>
                          )}

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTaxId(slab.id);
                                setEditingTaxName(slab.name);
                                setEditingTaxRate(slab.rate);
                                setEditingTaxHsn(slab.hsnCode || '');
                                setEditingTaxDesc(slab.description || '');
                              }}
                              className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-slate-100"
                              title="Edit"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTaxSlab(slab.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50"
                              title="Delete"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 7. Petty Cash & Expense Categories */}
        {(catalogFilter === 'all' || catalogFilter === 'petty_cash') && (
          <StringCatalogSection
            title="7. Petty Cash & Operational Expense Heads"
            description="Expense categories for cashier cash drawer payouts and accountant ledger vouchers."
            badgeLabel="Expense Heads"
            badgeColor="bg-rose-50 text-rose-700 border-rose-200"
            icon={<CreditCard className="w-4 h-4 text-rose-600" />}
            items={formSettings.pettyCashCategories || []}
            suggestions={SUGGESTIONS.pettyCash}
            placeholder="Add expense head (e.g. Refreshments, Generator Fuel)..."
            onAdd={(item) => updateList('pettyCashCategories', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('pettyCashCategories', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('pettyCashCategories', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 8. Vendor & Mill Partner Types */}
        {(catalogFilter === 'all' || catalogFilter === 'vendors') && (
          <StringCatalogSection
            title="8. Vendor & Supply Partner Classifications"
            description="Partner roles for purchase orders, weaving mills, job-work dyeing, and transport providers."
            badgeLabel="Vendor Types"
            badgeColor="bg-amber-50 text-amber-700 border-amber-200"
            icon={<Truck className="w-4 h-4 text-amber-600" />}
            items={formSettings.vendorCategories || []}
            suggestions={SUGGESTIONS.vendors}
            placeholder="Add partner type (e.g. Master Weaver, Dyeing Unit)..."
            dualPartyHighlight
            onAdd={(item) => updateList('vendorCategories', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('vendorCategories', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('vendorCategories', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 9. Customer Segments */}
        {(catalogFilter === 'all' || catalogFilter === 'customers') && (
          <StringCatalogSection
            title="9. Customer Segment Classifications"
            description="Customer profiles for wholesale credit limits, retail discounts, and designer tiering."
            badgeLabel="Segments"
            badgeColor="bg-sky-50 text-sky-700 border-sky-200"
            icon={<Users className="w-4 h-4 text-sky-600" />}
            items={formSettings.customCustomerCategories || []}
            suggestions={SUGGESTIONS.customers}
            placeholder="Add customer segment (e.g. Boutique, Export Buyer)..."
            onAdd={(item) => updateList('customCustomerCategories', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customCustomerCategories', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customCustomerCategories', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 10. Quality Grades */}
        {(catalogFilter === 'all' || catalogFilter === 'grades') && (
          <StringCatalogSection
            title="10. Fabric Quality Grading Standards"
            description="Fabric inspection tiers (Grade A Fresh, Grade B Seconds, End of Roll)."
            badgeLabel="Grades"
            badgeColor="bg-teal-50 text-teal-700 border-teal-200"
            icon={<Award className="w-4 h-4 text-teal-600" />}
            items={formSettings.customFabricGrades || []}
            suggestions={SUGGESTIONS.grades}
            placeholder="Add quality grade (e.g. Grade A Fresh, Seconds)..."
            onAdd={(item) => updateList('customFabricGrades', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customFabricGrades', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customFabricGrades', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 11. Fabric Widths */}
        {(catalogFilter === 'all' || catalogFilter === 'widths') && (
          <StringCatalogSection
            title="11. Fabric Bolt Width Options"
            description="Bolt widths in inches and meters (36 in, 44 in, 48 in, 58 in, 60 in)."
            badgeLabel="Widths"
            badgeColor="bg-indigo-50 text-indigo-700 border-indigo-200"
            icon={<Ruler className="w-4 h-4 text-indigo-600" />}
            items={formSettings.customFabricWidths || []}
            suggestions={SUGGESTIONS.widths}
            placeholder="Add bolt width (e.g. 48 in / 1.22m)..."
            onAdd={(item) => updateList('customFabricWidths', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customFabricWidths', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customFabricWidths', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 12. Finishes & Dyeing */}
        {(catalogFilter === 'all' || catalogFilter === 'finishes') && (
          <StringCatalogSection
            title="12. Processing Finishes & Dyeing Techniques"
            description="Treatment options (Piece Dyed, Yarn Dyed, Block Printed, Mercerized)."
            badgeLabel="Finishes"
            badgeColor="bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200"
            icon={<SlidersHorizontal className="w-4 h-4 text-fuchsia-600" />}
            items={formSettings.customFabricFinishes || []}
            suggestions={SUGGESTIONS.finishes}
            placeholder="Add finish (e.g. Mercerized, Screen Printed)..."
            onAdd={(item) => updateList('customFabricFinishes', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customFabricFinishes', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customFabricFinishes', (prev) => prev.filter((i) => i !== item))}
          />
        )}

        {/* 13. Fiber Compositions */}
        {(catalogFilter === 'all' || catalogFilter === 'compositions') && (
          <StringCatalogSection
            title="13. Fiber Purity & Blend Compositions"
            description="Yarn content declarations (100% Pure Mulberry Silk, Silk & Wool Blend)."
            badgeLabel="Compositions"
            badgeColor="bg-violet-50 text-violet-700 border-violet-200"
            icon={<Sparkles className="w-4 h-4 text-violet-600" />}
            items={formSettings.customFiberCompositions || []}
            suggestions={SUGGESTIONS.compositions}
            placeholder="Add composition (e.g. 100% Pure Mulberry Silk)..."
            onAdd={(item) => updateList('customFiberCompositions', (prev) => [...prev, item])}
            onUpdate={(oldItem, newItem) =>
              updateList('customFiberCompositions', (prev) => prev.map((i) => (i === oldItem ? newItem : i)))
            }
            onDelete={(item) => updateList('customFiberCompositions', (prev) => prev.filter((i) => i !== item))}
          />
        )}
      </div>

      {/* Save Action Footer */}
      <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
        <span className="text-xs text-slate-500">
          * Master catalogs immediately synchronize across POS, inventory roll creation, wholesale orders, and filters.
        </span>
        <button
          type="button"
          onClick={onSave}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save All Masters & Settings</span>
        </button>
      </div>
    </div>
  );
};
