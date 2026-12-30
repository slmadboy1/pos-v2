import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { BarcodePriceVariant, FabricItem, ProductVariant, UnitOfMeasure } from '../../types';
import { ProductImageUploader } from './ProductImageUploader';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  getProductExpiryStatus,
  normalizeProductDateInput,
  recomputeFabricStockFromVariants,
} from '../../utils/productInventoryUtils';
import { detectBelowCostProductPricing } from '../../utils/returnPriceUtils';
import { getLocationStockCsvHeader } from '../../utils/csvHelpers';
import {
  INVENTORY_FORM_GROUPS,
  getInventoryFieldDefinitions,
  resolveEffectiveInventoryFields,
} from '../../utils/inventoryFieldConfig';
import {
  X,
  Save,
  Tag,
  Building2,
  Factory,
  Barcode,
  Sparkles,
  Scissors,
  Shirt,
  AlertCircle,
  SlidersHorizontal,
} from 'lucide-react';

interface EditFabricModalProps {
  fabric: FabricItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (updated: FabricItem) => void;
}

export const EditFabricModal: React.FC<EditFabricModalProps> = ({
  fabric,
  isOpen,
  onClose,
  onSave,
}) => {
  const { locations, suppliers, storeSettings, currentUser, checkPermission, checkModuleFeature } = useApp();
  const currencySymbol = getCurrencySymbol(storeSettings);
  const canSeeCostPrice =
    currentUser?.role === 'super_admin' ||
    Boolean(storeSettings?.showCostPriceToCashiers) ||
    checkPermission('canViewCostPrices') ||
    checkModuleFeature('inventory', 'view_cost');

  const [formData, setFormData] = useState<FabricItem | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'pricing' | 'stock' | 'sourcing'>('details');
  const [formError, setFormError] = useState<string>('');
  const [showColumnCustomizer, setShowColumnCustomizer] = useState(false);
  const [fieldOverrides, setFieldOverrides] = useState<Record<string, boolean>>({});

  const [newVariantDraft, setNewVariantDraft] = useState<{
    color: string;
    colorHex: string;
    size: string;
    sku: string;
    costPrice: string;
    wholesalePrice: string;
    retailPrice: string;
    branchStocks: Record<string, { checked: boolean; qty: string }>;
    priceOptions: BarcodePriceVariant[];
  }>(() => {
    const initialBranches: Record<string, { checked: boolean; qty: string }> = {};
    locations.forEach((loc, idx) => {
      initialBranches[loc.id] = { checked: idx === 0, qty: idx === 0 ? '10' : '' };
    });
    return {
      color: '',
      colorHex: '#4F46E5',
      size: '',
      sku: '',
      costPrice: '',
      wholesalePrice: '',
      retailPrice: '',
      branchStocks: initialBranches,
      priceOptions: [],
    };
  });

  const [variantTierDraft, setVariantTierDraft] = useState<{
    label: string;
    retailPrice: string;
    wholesalePrice: string;
  }>({
    label: '',
    retailPrice: '',
    wholesalePrice: '',
  });

  const [inlineTierRowId, setInlineTierRowId] = useState<string | null>(null);
  const [inlineTierDraft, setInlineTierDraft] = useState<{
    label: string;
    retailPrice: string;
    wholesalePrice: string;
  }>({
    label: '',
    retailPrice: '',
    wholesalePrice: '',
  });

  const [barcodePriceDraft, setBarcodePriceDraft] = useState<{
    label: string;
    retailPrice: string;
    wholesalePrice: string;
  }>({
    label: '',
    retailPrice: '',
    wholesalePrice: '',
  });

  const canCustomizeColumns =
    (currentUser?.role === 'super_admin' && !currentUser?.isDummyAdmin) ||
    checkModuleFeature('inventory', 'customize_form_fields');

  const fieldDefs = useMemo(() => getInventoryFieldDefinitions(locations), [locations]);
  const effectiveFields = useMemo(
    () =>
      resolveEffectiveInventoryFields({
        locations,
        role: currentUser?.role || 'staff',
        isSuperAdmin: currentUser?.role === 'super_admin' && !currentUser?.isDummyAdmin,
        canSeeCostPrice,
        roleInventoryFieldAccess: storeSettings?.roleInventoryFieldAccess,
        inventoryFieldVisibility: storeSettings?.inventoryFieldVisibility,
        formOverrides: fieldOverrides,
      }),
    [
      locations,
      currentUser?.role,
      currentUser?.isDummyAdmin,
      canSeeCostPrice,
      storeSettings?.roleInventoryFieldAccess,
      storeSettings?.inventoryFieldVisibility,
      fieldOverrides,
    ]
  );

  const isFieldVisible = (key: string): boolean => effectiveFields[key]?.visibleInForm ?? true;
  const visibleFieldCount = useMemo(
    () => fieldDefs.filter((f) => effectiveFields[f.key]?.visibleInForm).length,
    [fieldDefs, effectiveFields]
  );

  useEffect(() => {
    if (fabric) {
      setFormData({
        ...fabric,
        productType: fabric.productType || (fabric.unit === 'pieces' ? 'ready_made' : 'yards'),
        stockByLocation: { ...fabric.stockByLocation },
        barcodePriceVariants: fabric.barcodePriceVariants
          ? fabric.barcodePriceVariants.map((p) => ({ ...p }))
          : [],
        variants: fabric.variants
          ? fabric.variants.map((v) => ({
              ...v,
              stockByLocation: { ...(v.stockByLocation || {}) },
              priceOptions: v.priceOptions ? v.priceOptions.map((po) => ({ ...po })) : [],
            }))
          : [],
      });
      setFormError('');
      setInlineTierRowId(null);
    }
  }, [fabric]);

  if (!isOpen || !formData) return null;

  const generateAutoBarcode = () => {
    const current = formData.barcode?.trim() || '';
    const numMatch = current.match(/^(.*?)(\d+)$/);
    if (numMatch) {
      const prefix = numMatch[1];
      const digits = numMatch[2];
      const nextNum = (parseInt(digits, 10) + 1).toString().padStart(digits.length, '0');
      setFormData({ ...formData, barcode: `${prefix}${nextNum}` });
    } else {
      const random12 = '890' + Math.floor(100000000 + Math.random() * 900000000).toString();
      setFormData({ ...formData, barcode: random12 });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!formData.name.trim()) {
      setFormError('Product name is required.');
      return;
    }
    const normalizedMfd = normalizeProductDateInput(formData.mfdDate);
    const normalizedExp = normalizeProductDateInput(formData.expiryDate);
    if (normalizedMfd && normalizedExp && normalizedExp < normalizedMfd) {
      setFormError('Expiry Date (EXP) cannot be earlier than Manufacture Date (MFD).');
      return;
    }
    const finalBarcode = formData.barcode?.trim() || ('890' + Math.floor(100000000 + Math.random() * 900000000).toString());
    const finalCode = formData.code?.trim() || finalBarcode || ('SKU-' + Date.now().toString().slice(-6));
    const hasVariants = Boolean(formData.allowSingleBarcodeMultiVariant && formData.variants && formData.variants.length > 0);
    const hasMultiPrice = Boolean(formData.allowSameBarcodeMultiPrice && formData.barcodePriceVariants && formData.barcodePriceVariants.length > 0);
    const rolledUpStock = hasVariants
      ? recomputeFabricStockFromVariants(formData.variants || [], locations)
      : formData.stockByLocation;

    onSave({
      ...formData,
      name: formData.name.trim(),
      barcode: finalBarcode,
      code: finalCode,
      size: formData.size?.trim() || undefined,
      dyeLotNumber: formData.dyeLotNumber?.trim() || undefined,
      minStockAlert: Math.max(0, Number(formData.minStockAlert) || 0),
      mfdDate: normalizedMfd,
      expiryDate: normalizedExp,
      allowSameBarcodeMultiPrice: hasMultiPrice,
      barcodePriceVariants: hasMultiPrice ? formData.barcodePriceVariants : undefined,
      allowSingleBarcodeMultiVariant: hasVariants,
      variants: hasVariants
        ? (formData.variants || []).map((v) => ({
            ...v,
            priceOptions: v.priceOptions && v.priceOptions.length > 0 ? v.priceOptions : undefined,
          }))
        : undefined,
      stockByLocation: rolledUpStock,
    });
    onClose();
  };

  const handleStockChange = (locationId: string, val: number) => {
    setFormData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        stockByLocation: {
          ...prev.stockByLocation,
          [locationId]: Math.max(0, isNaN(val) ? 0 : val),
        },
      };
    });
  };

  const totalStockMeters: number = (Object.values(formData.stockByLocation || {}) as number[]).reduce(
    (sum: number, qty: number) => sum + (Number(qty) || 0),
    0
  );

  return (
    <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 animate-fadeIn">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 text-slate-900 overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white text-sm">
              <Tag className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-sm sm:text-base text-white">Edit Fabric Product</h2>
              <p className="text-[11px] text-slate-400 font-mono">
                ID: {formData.id} • SKU: {formData.code}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canCustomizeColumns && (
              <button
                type="button"
                onClick={() => setShowColumnCustomizer((p) => !p)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer tabular-nums ${
                  showColumnCustomizer
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Columns ({visibleFieldCount}/{fieldDefs.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Sub-Tabs */}
        <div className="flex items-center gap-2 px-5 py-2 bg-slate-100/80 border-b border-slate-200 text-xs font-semibold shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'details'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Product Info, Specs &amp; Image
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pricing')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'pricing'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Pricing &amp; Tax
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('stock')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              activeTab === 'stock'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Stock, Variants &amp; Multi-Price ({totalStockMeters.toFixed(1)})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sourcing')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'sourcing'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Origin &amp; Sourcing
          </button>
        </div>

        {showColumnCustomizer && canCustomizeColumns && (
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 max-h-52 overflow-y-auto space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900">
                Form Field Visibility ({visibleFieldCount}/{fieldDefs.length} Shown)
              </span>
              <button
                type="button"
                onClick={() => setFieldOverrides({})}
                className="px-2 py-0.5 bg-indigo-50 border border-indigo-200 rounded text-[10.5px] font-semibold text-indigo-700 cursor-pointer"
              >
                Reset to Settings
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {INVENTORY_FORM_GROUPS.map((grp) => (
                <div key={grp.id} className="bg-white border border-slate-200 rounded-lg p-2 space-y-1">
                  <div className="text-[10px] font-bold text-slate-700 border-b border-slate-100 pb-0.5">{grp.label}</div>
                  {fieldDefs
                    .filter((f) => f.group === grp.id)
                    .map((field) => {
                      const st = effectiveFields[field.key];
                      const disabled = st.required || !st.permittedByRole;
                      return (
                        <label
                          key={field.key}
                          className={`flex items-center justify-between gap-1.5 text-[10.5px] ${
                            disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 truncate">
                            <input
                              type="checkbox"
                              checked={st.visibleInForm}
                              disabled={disabled}
                              onChange={(e) =>
                                setFieldOverrides((prev) => ({ ...prev, [field.key]: e.target.checked }))
                              }
                              className="rounded text-indigo-600 w-3 h-3"
                            />
                            <span className="truncate">{field.label}</span>
                          </span>
                          <span className="text-[9px] font-mono text-slate-400 shrink-0">
                            {st.required ? 'Req' : !st.permittedByRole ? 'Role' : ''}
                          </span>
                        </label>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Modal Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'details' && (
            <div className="space-y-4 text-xs">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Product Type Selector: Yards vs Ready-Made */}
              {isFieldVisible('ProductType') && (
              <div>
                <label className="font-bold text-slate-800 block mb-1.5">Product Classification *</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setFormData({
                        ...formData,
                        productType: 'yards',
                        unit: 'yards',
                      })
                    }
                    className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                      formData.productType !== 'ready_made'
                        ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 ring-2 ring-indigo-500/20 shadow-xs'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className={`p-2 rounded-lg ${formData.productType !== 'ready_made' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                      <Scissors className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-bold text-xs">Continuous Fabric (Yards)</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Sold and cut by length (yards/meters)</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFormData({
                        ...formData,
                        productType: 'ready_made',
                        unit: 'pieces',
                      })
                    }
                    className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                      formData.productType === 'ready_made'
                        ? 'border-amber-600 bg-amber-50/70 text-amber-950 ring-2 ring-amber-500/20 shadow-xs'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className={`p-2 rounded-lg ${formData.productType === 'ready_made' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                      <Shirt className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-bold text-xs">Ready-Made (Garments / Pieces)</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Finished items sold as whole pieces (pcs)</div>
                    </div>
                  </button>
                </div>
              </div>
              )}

              {/* Product Image Uploader */}
              {isFieldVisible('Notes') && (
              <ProductImageUploader
                value={formData.featuredImage}
                onChange={(newImg) => setFormData({ ...formData, featuredImage: newImg })}
                label="Product Image (Photo / Swatch Texture)"
              />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>

                {/* Prominent Mandatory Barcode with Automatic Sequence Button */}
                {isFieldVisible('Barcode') && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-900 flex items-center gap-1">
                      <Barcode className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Barcode / Scanner ID *</span>
                    </label>
                    <button
                      type="button"
                      onClick={generateAutoBarcode}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Auto Barcode</span>
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="Scan or generate barcode (e.g. 89012345001)"
                      value={formData.barcode}
                      onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                      className="w-full pl-8 pr-24 py-2 border border-indigo-300 bg-indigo-50/30 rounded-lg font-mono font-bold text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none text-indigo-950"
                    />
                    <Barcode className="w-4 h-4 text-indigo-500 absolute left-2.5 top-2.5" />
                    <button
                      type="button"
                      onClick={generateAutoBarcode}
                      className="absolute right-1.5 top-1 px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[10px] font-bold cursor-pointer"
                    >
                      Generate
                    </button>
                  </div>
                </div>
                )}

                {/* SKU Code (Optional) */}
                {isFieldVisible('Code') && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700">Item SKU / Design Code</label>
                    <span className="text-[10px] text-slate-400">Optional</span>
                  </div>
                  <input
                    type="text"
                    placeholder="Auto-generated if left blank"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}

                {isFieldVisible('Unit') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Unit of Measure</label>
                  <select
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs bg-white capitalize"
                  >
                    <option value="yards">Yards (Fabric yardage)</option>
                    <option value="meters">Meters (Metric fabric)</option>
                    <option value="pieces">Pieces / Units (Garments, Sarees, Thobes)</option>
                    <option value="rolls">Full Rolls / Bolts</option>
                  </select>
                </div>
                )}

                {isFieldVisible('Category') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Category</label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs bg-white"
                  >
                    {storeSettings.customCategories?.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                )}

                {isFieldVisible('Weave') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Weave Structure</label>
                  <select
                    value={formData.weave}
                    onChange={(e) => setFormData({ ...formData, weave: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs bg-white"
                  >
                    {storeSettings.customWeaveTypes?.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>
                )}

                {(isFieldVisible('Color') || isFieldVisible('ColorHex')) && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Color Name &amp; Swatch</label>
                  <div className="flex items-center gap-2">
                    {isFieldVisible('ColorHex') && (
                      <input
                        type="color"
                        value={formData.colorHex || '#000000'}
                        onChange={(e) => setFormData({ ...formData, colorHex: e.target.value })}
                        className="w-9 h-9 p-0.5 border border-slate-300 rounded-lg cursor-pointer shrink-0"
                      />
                    )}
                    {isFieldVisible('Color') && (
                      <input
                        type="text"
                        value={formData.color}
                        onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                        placeholder="e.g. Royal Crimson"
                        className="flex-1 px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                      />
                    )}
                  </div>
                </div>
                )}

                {isFieldVisible('Size') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Size / Dimensions <span className="text-[10px] text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={formData.size || ''}
                    onChange={(e) => setFormData({ ...formData, size: e.target.value })}
                    placeholder="e.g. L, XL, 42, 6 Yards"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}

                {isFieldVisible('WidthInches') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Width (Inches)</label>
                  <input
                    type="number"
                    value={formData.widthInches}
                    onChange={(e) => setFormData({ ...formData, widthInches: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}

                {isFieldVisible('GSM') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Weight / Density (GSM)</label>
                  <input
                    type="number"
                    value={formData.gsm}
                    onChange={(e) => setFormData({ ...formData, gsm: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}

                {isFieldVisible('RollId') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Roll / Bolt ID</label>
                  <input
                    type="text"
                    value={formData.rollId}
                    onChange={(e) => setFormData({ ...formData, rollId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}

                {isFieldVisible('BatchNumber') && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Batch / Lot Number</label>
                    <input
                      type="text"
                      value={formData.batchNumber}
                      onChange={(e) => setFormData({ ...formData, batchNumber: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                    />
                  </div>
                )}

                {isFieldVisible('DyeLotNumber') && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Dye Lot Number</label>
                    <input
                      type="text"
                      placeholder="e.g. DL-CR-08"
                      value={formData.dyeLotNumber || ''}
                      onChange={(e) => setFormData({ ...formData, dyeLotNumber: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono uppercase focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                    />
                  </div>
                )}

                {isFieldVisible('MfdDate') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Manufacture Date (MFD) <span className="text-[10px] text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="date"
                    value={formData.mfdDate || ''}
                    onChange={(e) => setFormData({ ...formData, mfdDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}

                {isFieldVisible('ExpiryDate') && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700">
                      Expiry Date (EXP) <span className="text-[10px] text-slate-400 font-normal">(Optional)</span>
                    </label>
                    {formData.expiryDate && (() => {
                      const info = getProductExpiryStatus(
                        formData.expiryDate,
                        storeSettings.alertSettings?.expiryLookaheadDays ?? 30
                      );
                      if (info.status === 'expired') {
                        return <span className="text-[10px] font-bold text-rose-700">EXPIRED</span>;
                      }
                      if (info.status === 'expiring_soon') {
                        return <span className="text-[10px] font-bold text-amber-700">{info.daysRemaining}d left</span>;
                      }
                      if (info.status === 'fresh') {
                        return <span className="text-[10px] font-bold text-emerald-700">{info.daysRemaining}d left</span>;
                      }
                      return null;
                    })()}
                  </div>
                  <input
                    type="date"
                    value={formData.expiryDate || ''}
                    onChange={(e) => setFormData({ ...formData, expiryDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}
              </div>

              {isFieldVisible('Notes') && (
              <div>
                <label className="font-bold text-slate-700 block mb-1">Description / Weaving Notes</label>
                <textarea
                  rows={2}
                  value={formData.description || ''}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Additional texture details, yarn count, care instructions..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                />
              </div>
              )}
            </div>
          )}

          {activeTab === 'pricing' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {canSeeCostPrice && isFieldVisible('CostPrice') && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <label className="font-bold text-slate-700 block mb-1">
                    Cost Price ({currencySymbol}) / {formData.unit === 'pieces' ? 'pc' : 'yd'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.costPrice}
                    onChange={(e) => setFormData({ ...formData, costPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none text-sm bg-white"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Purchase/production cost</p>
                </div>
                )}

                {isFieldVisible('WholesalePrice') && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl">
                  <label className="font-bold text-blue-900 block mb-1">
                    Wholesale Price ({currencySymbol}) / {formData.unit === 'pieces' ? 'pc' : 'yd'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.wholesalePrice}
                    onChange={(e) => setFormData({ ...formData, wholesalePrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-blue-300 rounded-lg font-mono font-bold focus:ring-2 focus:ring-blue-500 focus:outline-none text-sm bg-white"
                  />
                  <p className="text-[10px] text-blue-700 mt-1">Bulk B2B orders</p>
                </div>
                )}

                {isFieldVisible('RetailPrice') && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <label className="font-bold text-emerald-900 block mb-1">
                    Retail Selling Price ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={formData.retailPrice}
                    onChange={(e) => setFormData({ ...formData, retailPrice: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-emerald-300 rounded-lg font-mono font-bold focus:ring-2 focus:ring-emerald-500 focus:outline-none text-sm bg-white text-emerald-900"
                  />
                  <p className="text-[10px] text-emerald-700 mt-1">Standard counter POS rate</p>
                </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {isFieldVisible('TaxRatePercent') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">GST Tax Slab (%)</label>
                  <select
                    value={formData.taxRatePercent}
                    onChange={(e) => setFormData({ ...formData, taxRatePercent: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs bg-white"
                  >
                    <option value={5}>5% GST (Standard Textiles)</option>
                    <option value={12}>12% GST (Luxury Silks & Brocades)</option>
                    <option value={18}>18% GST (Synthetics / Specialized)</option>
                    <option value={0}>0% Tax Exempt</option>
                  </select>
                </div>
                )}

                {isFieldVisible('HSNCode') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">HSN Textile Code</label>
                  <input
                    type="text"
                    value={formData.hsnCode}
                    onChange={(e) => setFormData({ ...formData, hsnCode: e.target.value })}
                    placeholder="e.g. 5007 or 5208"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}

                {isFieldVisible('MinWholesaleQty') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Min Wholesale Mtr</label>
                  <input
                    type="number"
                    value={formData.minWholesaleQty}
                    onChange={(e) => setFormData({ ...formData, minWholesaleQty: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )}
              </div>

              {/* Offer / Barcode Scan Discount Configuration */}
              {(isFieldVisible('DiscountType') || isFieldVisible('DiscountValue')) && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="edit-is-offer"
                      checked={Boolean(formData.isOfferItem || (formData.discountValue && formData.discountValue > 0))}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const defaultVal = checked ? (formData.discountValue || formData.offerDiscountPercent || 10) : 0;
                        setFormData({
                          ...formData,
                          isOfferItem: checked,
                          discountType: formData.discountType || 'percentage',
                          discountValue: checked ? defaultVal : 0,
                          offerDiscountPercent: checked && formData.discountType !== 'fixed' ? defaultVal : undefined,
                        });
                      }}
                      className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                    />
                    <label htmlFor="edit-is-offer" className="font-bold text-amber-900 text-xs sm:text-sm cursor-pointer flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-amber-700" />
                      <span>Automatic Barcode Scan Discount (POS Auto-Apply)</span>
                    </label>
                  </div>
                  {(formData.isOfferItem || Boolean(formData.discountValue && formData.discountValue > 0)) && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-200/80 text-amber-900">
                      Active
                    </span>
                  )}
                </div>

                {(formData.isOfferItem || Boolean(formData.discountValue && formData.discountValue > 0)) && (
                  <div className="space-y-2 pt-2 border-t border-amber-200">
                    <div className="flex flex-wrap items-center gap-3">
                      <div>
                        <label className="text-[11px] font-semibold text-amber-900 block mb-1">Discount Type</label>
                        <div className="inline-flex rounded-lg border border-amber-300 bg-white p-0.5 text-xs font-bold shadow-2xs">
                          <button
                            type="button"
                            onClick={() => {
                              const currentVal = formData.discountValue ?? (formData.offerDiscountPercent || 10);
                              setFormData({
                                ...formData,
                                discountType: 'percentage',
                                discountValue: Math.min(100, currentVal),
                                offerDiscountPercent: Math.min(100, currentVal),
                              });
                            }}
                            className={`px-2.5 py-1 rounded transition-colors ${
                              formData.discountType !== 'fixed'
                                ? 'bg-amber-600 text-white shadow-xs'
                                : 'text-amber-900 hover:bg-amber-50'
                            }`}
                          >
                            Percentage (%)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const currentVal = formData.discountValue ?? (formData.offerDiscountPercent || 5);
                              setFormData({
                                ...formData,
                                discountType: 'fixed',
                                discountValue: currentVal,
                                offerDiscountPercent: undefined,
                              });
                            }}
                            className={`px-2.5 py-1 rounded transition-colors ${
                              formData.discountType === 'fixed'
                                ? 'bg-amber-600 text-white shadow-xs'
                                : 'text-amber-900 hover:bg-amber-50'
                            }`}
                          >
                            Fixed Amount
                          </button>
                        </div>
                      </div>

                      <div className="flex-1 min-w-[140px]">
                        <label className="text-[11px] font-semibold text-amber-900 block mb-1">
                          {formData.discountType === 'fixed' ? 'Fixed Discount Amount (Per Unit)' : 'Discount Rate (%)'}
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            step={formData.discountType === 'fixed' ? '0.5' : '1'}
                            min="0"
                            max={formData.discountType === 'fixed' ? formData.retailPrice : 100}
                            value={formData.discountValue ?? (formData.offerDiscountPercent || 0)}
                            onChange={(e) => {
                              const val = Math.max(0, parseFloat(e.target.value) || 0);
                              setFormData({
                                ...formData,
                                isOfferItem: val > 0,
                                discountValue: val,
                                offerDiscountPercent: formData.discountType !== 'fixed' ? val : undefined,
                              });
                            }}
                            className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg font-mono text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                            placeholder="0"
                          />
                          <span className="absolute right-2.5 top-1.5 text-xs font-bold text-amber-800">
                            {formData.discountType === 'fixed' ? 'OFF' : '% OFF'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Calculated Scanned Price Preview */}
                    <div className="bg-amber-100/70 border border-amber-200/80 rounded-lg p-2 flex items-center justify-between text-xs">
                      <span className="text-amber-900 font-medium">
                        POS Scanned Price:
                        <span className="text-[11px] text-amber-700 ml-1 font-mono">
                          ({currencySymbol}{Number(formData.retailPrice || 0).toFixed(2)} - {formData.discountType === 'fixed' ? `${currencySymbol}${(formData.discountValue || 0).toFixed(2)}` : `${formData.discountValue || formData.offerDiscountPercent || 0}%`})
                        </span>
                      </span>
                      <span className="font-mono font-extrabold text-amber-950 text-sm tabular-nums">
                        {currencySymbol}{(() => {
                          const val = formData.discountValue ?? (formData.offerDiscountPercent || 0);
                          const retPrice = Number(formData.retailPrice || 0);
                          if (formData.discountType === 'fixed') {
                            return Math.max(0, retPrice - val).toFixed(2);
                          }
                          return Math.max(0, retPrice * (1 - Math.min(100, val) / 100)).toFixed(2);
                        })()} / {formData.unit}
                      </span>
                    </div>
                  </div>
                )}
              </div>
              )}
            </div>
          )}

          {activeTab === 'stock' && (
            <div className="space-y-4 text-xs">
              <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-indigo-900">Branch Stock Allocation</div>
                  <div className="text-[11px] text-indigo-700">
                    Adjust meters or units present at each retail store or warehouse.
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  {isFieldVisible('MinStockAlert') && (
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 block">Min Stock Alert</label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={formData.minStockAlert ?? 10}
                        onChange={(e) => setFormData({ ...formData, minStockAlert: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-20 px-2 py-1 bg-white border border-indigo-200 rounded font-mono text-xs font-bold text-slate-900 tabular-nums"
                      />
                    </div>
                  )}
                  <div className="text-right">
                    <span className="text-[11px] text-slate-500 block">Total Combined</span>
                    <span className="text-base font-extrabold font-mono text-indigo-950 tabular-nums">
                      {totalStockMeters.toFixed(1)} {formData.unit}
                    </span>
                  </div>
                </div>
              </div>

              {/* Joined Card: Single Barcode · Multi-Price Tiers & Color/Size Variants */}
              {(isFieldVisible('SameBarcodeMultiPrice') ||
                isFieldVisible('BarcodePriceVariants') ||
                isFieldVisible('MultiVariantEnabled') ||
                isFieldVisible('ColorSizeVariants')) && (() => {
                const isJoinedMultiEnabled = Boolean(
                  formData.allowSameBarcodeMultiPrice || formData.allowSingleBarcodeMultiVariant
                );
                const showPriceTiersSection =
                  isJoinedMultiEnabled &&
                  (isFieldVisible('SameBarcodeMultiPrice') || isFieldVisible('BarcodePriceVariants'));
                const showVariantMatrixSection =
                  isJoinedMultiEnabled &&
                  (isFieldVisible('MultiVariantEnabled') || isFieldVisible('ColorSizeVariants'));

                return (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          Single Barcode · Multi-Price Tiers &amp; Color/Size Variants
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Offer multiple barcode price tiers and/or Color + Size variants with multiple price options under one barcode.
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                        <input
                          type="checkbox"
                          checked={isJoinedMultiEnabled}
                          onChange={(e) => {
                            const enabled = e.target.checked;
                            setFormData((prev) => {
                              if (!prev) return prev;
                              const vars = prev.variants || [];
                              return {
                                ...prev,
                                allowSameBarcodeMultiPrice: enabled,
                                allowSingleBarcodeMultiVariant: enabled,
                                stockByLocation:
                                  enabled && vars.length > 0
                                    ? recomputeFabricStockFromVariants(vars, locations)
                                    : prev.stockByLocation,
                              };
                            });
                          }}
                          className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                        />
                        <span>Enable Multi-Price &amp; Variants</span>
                      </label>
                    </div>

                    {showPriceTiersSection && (
                      <div className="pt-2.5 border-t border-slate-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-800">
                            Barcode Price Tiers ({(formData.barcodePriceVariants || []).length})
                          </span>
                          <span className="text-[10px] text-slate-500">
                            Optional named price tiers on this barcode
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end bg-white p-2 rounded border border-slate-200">
                          <input
                            type="text"
                            placeholder="Tier Label *"
                            value={barcodePriceDraft.label}
                            onChange={(e) => setBarcodePriceDraft({ ...barcodePriceDraft, label: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded text-xs"
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="Retail *"
                            value={barcodePriceDraft.retailPrice}
                            onChange={(e) => setBarcodePriceDraft({ ...barcodePriceDraft, retailPrice: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded font-mono text-xs"
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="Wholesale"
                            value={barcodePriceDraft.wholesalePrice}
                            onChange={(e) => setBarcodePriceDraft({ ...barcodePriceDraft, wholesalePrice: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const lbl = barcodePriceDraft.label.trim();
                              const ret = parseFloat(barcodePriceDraft.retailPrice);
                              if (!lbl || isNaN(ret) || ret < 0) return;
                              const ws = barcodePriceDraft.wholesalePrice ? parseFloat(barcodePriceDraft.wholesalePrice) : undefined;
                              const next = [
                                ...(formData.barcodePriceVariants || []),
                                {
                                  id: `bp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                  label: lbl,
                                  retailPrice: ret,
                                  wholesalePrice: ws != null && !isNaN(ws) ? ws : undefined,
                                },
                              ];
                              setFormData({ ...formData, allowSameBarcodeMultiPrice: true, barcodePriceVariants: next });
                              setBarcodePriceDraft({ label: '', retailPrice: '', wholesalePrice: '' });
                            }}
                            className="px-2.5 py-1 bg-indigo-600 text-white rounded text-xs font-bold cursor-pointer"
                          >
                            + Add Tier
                          </button>
                        </div>
                        {(formData.barcodePriceVariants || []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {(formData.barcodePriceVariants || []).map((bp) => (
                              <span
                                key={bp.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px]"
                              >
                                <span className="font-bold text-slate-800">{bp.label}:</span>
                                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                                  {currencySymbol}{bp.retailPrice.toFixed(2)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormData({
                                      ...formData,
                                      barcodePriceVariants: (formData.barcodePriceVariants || []).filter((t) => t.id !== bp.id),
                                    })
                                  }
                                  className="text-rose-600 hover:text-rose-800 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {showVariantMatrixSection && (
                      <div className="space-y-2.5 pt-2.5 border-t border-slate-200">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-800">
                            Color &amp; Size Variants ({(formData.variants || []).length})
                          </span>
                          <span className="text-[10px] text-slate-500">
                            Track stock &amp; multiple price options per Color/Size
                          </span>
                        </div>
                        <div className="bg-white p-3 rounded-lg border border-slate-200 space-y-2.5">
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Color *</label>
                          <div className="flex items-center gap-1">
                            <input
                              type="color"
                              value={newVariantDraft.colorHex}
                              onChange={(e) => setNewVariantDraft({ ...newVariantDraft, colorHex: e.target.value })}
                              className="w-7 h-7 p-0.5 border border-slate-300 rounded cursor-pointer shrink-0"
                            />
                            <input
                              type="text"
                              placeholder="Navy"
                              value={newVariantDraft.color}
                              onChange={(e) => setNewVariantDraft({ ...newVariantDraft, color: e.target.value })}
                              className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Size</label>
                          <input
                            type="text"
                            placeholder="S / M / L / XL"
                            value={newVariantDraft.size}
                            onChange={(e) => setNewVariantDraft({ ...newVariantDraft, size: e.target.value })}
                            className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Variant SKU</label>
                          <input
                            type="text"
                            placeholder="Optional"
                            value={newVariantDraft.sku}
                            onChange={(e) => setNewVariantDraft({ ...newVariantDraft, sku: e.target.value })}
                            className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs"
                          />
                        </div>
                        {canSeeCostPrice && (
                          <div>
                            <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Cost Rate</label>
                            <input
                              type="number"
                              step="0.01"
                              placeholder={`${formData.costPrice}`}
                              value={newVariantDraft.costPrice}
                              onChange={(e) => setNewVariantDraft({ ...newVariantDraft, costPrice: e.target.value })}
                              className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs tabular-nums"
                            />
                          </div>
                        )}
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Wholesale</label>
                          <input
                            type="number"
                            step="0.01"
                            placeholder={`${formData.wholesalePrice}`}
                            value={newVariantDraft.wholesalePrice}
                            onChange={(e) => setNewVariantDraft({ ...newVariantDraft, wholesalePrice: e.target.value })}
                            className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Retail Rate</label>
                          <input
                            type="number"
                            step="0.01"
                            placeholder={`${formData.retailPrice}`}
                            value={newVariantDraft.retailPrice}
                            onChange={(e) => setNewVariantDraft({ ...newVariantDraft, retailPrice: e.target.value })}
                            className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs tabular-nums"
                          />
                        </div>
                      </div>

                      {/* Branch Checkboxes -> When checked, ask for Stock */}
                      <div className="pt-2 border-t border-slate-100 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
                            Select Branches &amp; Enter Stock for this Variant
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const vColor = newVariantDraft.color.trim() || formData.color || 'Default';
                              const vSize = newVariantDraft.size.trim() || 'Free';
                              const initialLocStocks: Record<string, number> = {};
                              locations.forEach((loc) => {
                                const bs = newVariantDraft.branchStocks[loc.id];
                                if (bs?.checked) {
                                  initialLocStocks[loc.id] = Math.max(0, parseFloat(bs.qty) || 0);
                                }
                              });
                              const added: ProductVariant = {
                                id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                color: vColor,
                                colorHex: newVariantDraft.colorHex || formData.colorHex,
                                size: vSize,
                                sku: newVariantDraft.sku.trim() || undefined,
                                costPrice: newVariantDraft.costPrice ? Number(newVariantDraft.costPrice) : undefined,
                                wholesalePrice: newVariantDraft.wholesalePrice ? Number(newVariantDraft.wholesalePrice) : undefined,
                                retailPrice: newVariantDraft.retailPrice ? Number(newVariantDraft.retailPrice) : undefined,
                                priceOptions:
                                  newVariantDraft.priceOptions.length > 0
                                    ? newVariantDraft.priceOptions.map((po) => ({ ...po }))
                                    : undefined,
                                stockByLocation: initialLocStocks,
                              };
                              setFormData((prev) => {
                                if (!prev) return prev;
                                const nextVars = [...(prev.variants || []), added];
                                return {
                                  ...prev,
                                  allowSingleBarcodeMultiVariant: true,
                                  variants: nextVars,
                                  stockByLocation: recomputeFabricStockFromVariants(nextVars, locations),
                                };
                              });
                              setNewVariantDraft((d) => ({
                                ...d,
                                size: '',
                                sku: '',
                                priceOptions: [],
                              }));
                            }}
                            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs cursor-pointer whitespace-nowrap"
                          >
                            + Add More Variant
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {locations.map((loc) => {
                            const entry = newVariantDraft.branchStocks[loc.id] || { checked: false, qty: '' };
                            return (
                              <div
                                key={loc.id}
                                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                                  entry.checked
                                    ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950'
                                    : 'bg-slate-50 border-slate-200 text-slate-600'
                                }`}
                              >
                                <label className="flex items-center gap-2 cursor-pointer select-none min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={entry.checked}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setNewVariantDraft((d) => ({
                                        ...d,
                                        branchStocks: {
                                          ...d.branchStocks,
                                          [loc.id]: {
                                            checked,
                                            qty: checked ? (d.branchStocks[loc.id]?.qty || '10') : '',
                                          },
                                        },
                                      }));
                                    }}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                  />
                                  <span className="font-mono font-bold text-[11px]">{loc.code}</span>
                                  <span className="truncate text-[11px]">{loc.name}</span>
                                </label>
                                {entry.checked && (
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.5"
                                    placeholder="Stock"
                                    value={entry.qty}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setNewVariantDraft((d) => ({
                                        ...d,
                                        branchStocks: {
                                          ...d.branchStocks,
                                          [loc.id]: { checked: true, qty: val },
                                        },
                                      }));
                                    }}
                                    className="w-20 px-2 py-0.5 bg-white border border-indigo-300 rounded text-right font-mono text-xs tabular-nums"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="pt-1.5 border-t border-slate-100 space-y-1.5">
                        <div className="text-[10px] font-bold text-slate-600">
                          Staged Variant Multi-Price Options ({newVariantDraft.priceOptions.length})
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 items-center">
                          <input
                            type="text"
                            placeholder="Price Label (e.g. Boutique)"
                            value={variantTierDraft.label}
                            onChange={(e) => setVariantTierDraft({ ...variantTierDraft, label: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded text-[11px]"
                          />
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Retail *"
                            value={variantTierDraft.retailPrice}
                            onChange={(e) => setVariantTierDraft({ ...variantTierDraft, retailPrice: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded font-mono text-[11px]"
                          />
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Wholesale"
                            value={variantTierDraft.wholesalePrice}
                            onChange={(e) => setVariantTierDraft({ ...variantTierDraft, wholesalePrice: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded font-mono text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const lbl = variantTierDraft.label.trim();
                              const ret = parseFloat(variantTierDraft.retailPrice);
                              if (!lbl || isNaN(ret) || ret < 0) return;
                              const ws = variantTierDraft.wholesalePrice ? parseFloat(variantTierDraft.wholesalePrice) : undefined;
                              setNewVariantDraft((d) => ({
                                ...d,
                                priceOptions: [
                                  ...d.priceOptions,
                                  {
                                    id: `vpo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                    label: lbl,
                                    retailPrice: ret,
                                    wholesalePrice: ws != null && !isNaN(ws) ? ws : undefined,
                                  },
                                ],
                              }));
                              setVariantTierDraft({ label: '', retailPrice: '', wholesalePrice: '' });
                            }}
                            className="px-2 py-1 bg-slate-800 text-white rounded text-[10.5px] font-bold cursor-pointer"
                          >
                            + Attach Price
                          </button>
                        </div>
                        {newVariantDraft.priceOptions.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {newVariantDraft.priceOptions.map((po) => (
                              <span
                                key={po.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 border border-indigo-200 rounded text-[10.5px] text-indigo-900"
                              >
                                <span>{po.label}: {currencySymbol}{po.retailPrice.toFixed(2)}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNewVariantDraft((d) => ({
                                      ...d,
                                      priceOptions: d.priceOptions.filter((x) => x.id !== po.id),
                                    }))
                                  }
                                  className="text-rose-600 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {(formData.variants || []).length > 0 && (
                      <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200">
                            <tr>
                              <th className="py-1.5 px-2">Color &amp; Size</th>
                              <th className="py-1.5 px-2">SKU</th>
                              <th className="py-1.5 px-2">Prices (Cost / WS / Retail)</th>
                              <th className="py-1.5 px-2">Branches &amp; Stock</th>
                              <th className="py-1.5 px-2 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(formData.variants || []).map((v, idx) => (
                              <React.Fragment key={v.id}>
                                <tr>
                                  <td className="py-1.5 px-2">
                                    <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                                      <span
                                        className="w-3 h-3 rounded-full border border-slate-300 inline-block shrink-0"
                                        style={{ backgroundColor: v.colorHex || '#64748b' }}
                                      />
                                      <span>{v.color}</span>
                                      <span className="text-slate-400">·</span>
                                      <span className="font-mono">{v.size}</span>
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-2 font-mono text-slate-500">{v.sku || '—'}</td>
                                  <td className="py-1.5 px-2">
                                    <div className="flex flex-wrap items-center gap-1">
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] tabular-nums">
                                        {canSeeCostPrice && v.costPrice != null ? `C:${currencySymbol}${v.costPrice.toFixed(0)} · ` : ''}
                                        {v.wholesalePrice != null ? `WS:${currencySymbol}${v.wholesalePrice.toFixed(0)} · ` : ''}
                                        R:{v.retailPrice != null ? `${currencySymbol}${v.retailPrice.toFixed(2)}` : `${currencySymbol}${formData.retailPrice.toFixed(2)}`}
                                      </span>
                                      {(v.priceOptions || []).map((po) => (
                                        <span
                                          key={po.id}
                                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 font-mono text-[10px] tabular-nums"
                                        >
                                          <span>{po.label}: {currencySymbol}{po.retailPrice.toFixed(2)}</span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setFormData((prev) => {
                                                if (!prev) return prev;
                                                const nextVars = (prev.variants || []).map((item, i) =>
                                                  i === idx
                                                    ? { ...item, priceOptions: (item.priceOptions || []).filter((p) => p.id !== po.id) }
                                                    : item
                                                );
                                                return { ...prev, variants: nextVars };
                                              })
                                            }
                                            className="text-rose-600 hover:text-rose-800 cursor-pointer"
                                          >
                                            <X className="w-2.5 h-2.5" />
                                          </button>
                                        </span>
                                      ))}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInlineTierRowId(inlineTierRowId === v.id ? null : v.id);
                                          setInlineTierDraft({ label: '', retailPrice: '', wholesalePrice: '' });
                                        }}
                                        className="px-1.5 py-0.5 rounded border border-indigo-300 text-indigo-700 hover:bg-indigo-50 text-[10px] font-bold cursor-pointer"
                                      >
                                        + Price
                                      </button>
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-2">
                                    <div className="flex flex-wrap gap-1.5">
                                      {locations.map((loc) => {
                                        const isChecked = Object.prototype.hasOwnProperty.call(v.stockByLocation || {}, loc.id);
                                        const qtyVal = v.stockByLocation?.[loc.id] ?? 0;
                                        return (
                                          <div
                                            key={loc.id}
                                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] ${
                                              isChecked
                                                ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950'
                                                : 'bg-slate-50 border-slate-200 text-slate-500'
                                            }`}
                                          >
                                            <label className="flex items-center gap-1 cursor-pointer">
                                              <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={(e) => {
                                                  const checked = e.target.checked;
                                                  setFormData((prev) => {
                                                    if (!prev) return prev;
                                                    const nextVars = (prev.variants || []).map((item, i) => {
                                                      if (i !== idx) return item;
                                                      const nextStock = { ...(item.stockByLocation || {}) };
                                                      if (checked) {
                                                        nextStock[loc.id] = nextStock[loc.id] ?? 0;
                                                      } else {
                                                        delete nextStock[loc.id];
                                                      }
                                                      return { ...item, stockByLocation: nextStock };
                                                    });
                                                    return {
                                                      ...prev,
                                                      variants: nextVars,
                                                      stockByLocation: recomputeFabricStockFromVariants(nextVars, locations),
                                                    };
                                                  });
                                                }}
                                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                              />
                                              <span className="font-mono font-semibold">{loc.code}</span>
                                            </label>
                                            {isChecked && (
                                              <input
                                                type="number"
                                                min="0"
                                                step="0.5"
                                                value={qtyVal}
                                                onChange={(e) => {
                                                  const val = Math.max(0, parseFloat(e.target.value) || 0);
                                                  setFormData((prev) => {
                                                    if (!prev) return prev;
                                                    const nextVars = (prev.variants || []).map((item, i) =>
                                                      i === idx
                                                        ? {
                                                            ...item,
                                                            stockByLocation: {
                                                              ...(item.stockByLocation || {}),
                                                              [loc.id]: val,
                                                            },
                                                          }
                                                        : item
                                                    );
                                                    return {
                                                      ...prev,
                                                      variants: nextVars,
                                                      stockByLocation: recomputeFabricStockFromVariants(nextVars, locations),
                                                    };
                                                  });
                                                }}
                                                className="w-14 px-1 py-0.2 bg-white border border-indigo-300 rounded text-right font-mono text-[10.5px] tabular-nums"
                                              />
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-2 text-right">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFormData((prev) => {
                                          if (!prev) return prev;
                                          const nextVars = (prev.variants || []).filter((item) => item.id !== v.id);
                                          return {
                                            ...prev,
                                            variants: nextVars,
                                            stockByLocation:
                                              nextVars.length > 0
                                                ? recomputeFabricStockFromVariants(nextVars, locations)
                                                : prev.stockByLocation,
                                          };
                                        });
                                      }}
                                      className="text-rose-600 hover:underline text-[11px] font-semibold cursor-pointer"
                                    >
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                                {inlineTierRowId === v.id && (
                                  <tr className="bg-indigo-50/40">
                                    <td colSpan={5} className="px-2 py-1.5">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <input
                                          type="text"
                                          placeholder="Tier Label *"
                                          value={inlineTierDraft.label}
                                          onChange={(e) => setInlineTierDraft({ ...inlineTierDraft, label: e.target.value })}
                                          className="px-2 py-1 bg-white border border-slate-300 rounded text-[11px] w-36"
                                        />
                                        <input
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          placeholder="Retail *"
                                          value={inlineTierDraft.retailPrice}
                                          onChange={(e) => setInlineTierDraft({ ...inlineTierDraft, retailPrice: e.target.value })}
                                          className="px-2 py-1 bg-white border border-slate-300 rounded font-mono text-[11px] w-24"
                                        />
                                        <input
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          placeholder="Wholesale"
                                          value={inlineTierDraft.wholesalePrice}
                                          onChange={(e) => setInlineTierDraft({ ...inlineTierDraft, wholesalePrice: e.target.value })}
                                          className="px-2 py-1 bg-white border border-slate-300 rounded font-mono text-[11px] w-24"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const lbl = inlineTierDraft.label.trim();
                                            const ret = parseFloat(inlineTierDraft.retailPrice);
                                            if (!lbl || isNaN(ret) || ret < 0) return;
                                            const ws = inlineTierDraft.wholesalePrice ? parseFloat(inlineTierDraft.wholesalePrice) : undefined;
                                            setFormData((prev) => {
                                              if (!prev) return prev;
                                              const nextVars = (prev.variants || []).map((item, i) =>
                                                i === idx
                                                  ? {
                                                      ...item,
                                                      priceOptions: [
                                                        ...(item.priceOptions || []),
                                                        {
                                                          id: `vpo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                                          label: lbl,
                                                          retailPrice: ret,
                                                          wholesalePrice: ws != null && !isNaN(ws) ? ws : undefined,
                                                        },
                                                      ],
                                                    }
                                                  : item
                                              );
                                              return { ...prev, variants: nextVars };
                                            });
                                            setInlineTierRowId(null);
                                          }}
                                          className="px-2.5 py-1 bg-indigo-600 text-white rounded text-[10.5px] font-bold cursor-pointer"
                                        >
                                          Add Price Option
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                      </div>
                    )}
                  </div>
                  );
                })()}

              {!(formData.allowSingleBarcodeMultiVariant && (formData.variants || []).length > 0) ? (
                <div className="space-y-2.5">
                  {locations.map((loc) => {
                    const branchKey = getLocationStockCsvHeader(loc, locations);
                    if (!isFieldVisible(branchKey) && !isFieldVisible('Quantity')) return null;
                    const qty = formData.stockByLocation?.[loc.id] || 0;
                    return (
                      <div
                        key={loc.id}
                        className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-3 hover:border-indigo-300 transition-colors"
                      >
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{loc.name}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                              {loc.code}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 capitalize">{loc.type.replace('_', ' ')} • {loc.address}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={qty}
                            onChange={(e) => handleStockChange(loc.id, parseFloat(e.target.value))}
                            className="w-24 px-3 py-1.5 border border-slate-300 rounded-lg text-right font-mono font-bold text-sm text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                          <span className="text-xs font-medium text-slate-500">{formData.unit}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-600">
                  Branch totals above are automatically summed from your {(formData.variants || []).length} Color/Size variants. Edit individual variant branch quantities in the table above.
                </div>
              )}
            </div>
          )}

          {activeTab === 'sourcing' && (
            <div className="space-y-4 text-xs">
              {isFieldVisible('SourceType') && (
              <div>
                <label className="font-bold text-slate-700 block mb-1">Source Origin</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, sourceType: 'own' })}
                    className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      formData.sourceType === 'own'
                        ? 'border-amber-500 bg-amber-50/70 text-amber-950 font-bold shadow-xs'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <Factory className="w-5 h-5 text-amber-600" />
                    <div>
                      <div>In-House Mill Production</div>
                      <div className="text-[10px] font-normal text-slate-500">Manufactured on our own looms</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, sourceType: 'supplier' })}
                    className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      formData.sourceType === 'supplier'
                        ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 font-bold shadow-xs'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <Building2 className="w-5 h-5 text-indigo-600" />
                    <div>
                      <div>External Supplier / Mill</div>
                      <div className="text-[10px] font-normal text-slate-500">Purchased from registered vendor</div>
                    </div>
                  </button>
                </div>
              </div>
              )}

              {formData.sourceType === 'own' ? (
                isFieldVisible('LoomNumber') && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Loom / Unit Number</label>
                  <input
                    type="text"
                    value={formData.loomNumber || ''}
                    onChange={(e) => setFormData({ ...formData, loomNumber: e.target.value })}
                    placeholder="e.g. Loom-14 (Jacquard Shed)"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
                )
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {isFieldVisible('SupplierName') && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Supplier / Vendor</label>
                    <select
                      value={formData.supplierId || ''}
                      onChange={(e) => {
                        const sup = suppliers.find((s) => s.id === e.target.value);
                        setFormData({
                          ...formData,
                          supplierId: e.target.value,
                          supplierName: sup?.name || formData.supplierName,
                        });
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs bg-white"
                    >
                      <option value="">Select Vendor...</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.city})
                        </option>
                      ))}
                    </select>
                  </div>
                  )}

                  {isFieldVisible('PurchaseBillRef') && (
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Purchase Bill Reference</label>
                    <input
                      type="text"
                      value={formData.purchaseBillRef || ''}
                      onChange={(e) => setFormData({ ...formData, purchaseBillRef: e.target.value })}
                      placeholder="e.g. PB-2026-908"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                    />
                  </div>
                  )}
                </div>
              )}
            </div>
          )}

          {(() => {
            const belowCostWarnings = detectBelowCostProductPricing(formData);
            if (belowCostWarnings.length === 0) return null;
            return (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Below-Cost Price Warning</div>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    {belowCostWarnings
                      .map((w) =>
                        `${w.priceType.replace('_', ' ')}${w.variantLabel ? ` (${w.variantLabel})` : ''}: ${currencySymbol}${w.attemptedPrice.toFixed(2)} < cost ${currencySymbol}${w.costPrice.toFixed(2)}`
                      )
                      .join(' • ')}
                    . Saving will log a Manager / Super Admin alert.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Modal Footer Actions */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Save Changes & Sync</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
