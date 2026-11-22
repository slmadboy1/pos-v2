import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, ProductVariant, UnitOfMeasure } from '../../types';
import { ProductImageUploader } from './ProductImageUploader';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  getProductExpiryStatus,
  normalizeProductDateInput,
  recomputeFabricStockFromVariants,
} from '../../utils/productInventoryUtils';
import { detectBelowCostProductPricing } from '../../utils/returnPriceUtils';
import {
  X,
  Save,
  Tag,
  DollarSign,
  Boxes,
  Building2,
  Factory,
  Percent,
  Layers,
  Palette,
  Barcode,
  Wand2,
  Sparkles,
  Scissors,
  Shirt,
  Package,
  AlertCircle,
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
  const [newVariantDraft, setNewVariantDraft] = useState<{
    color: string;
    colorHex: string;
    size: string;
    sku: string;
    retailPrice: string;
  }>({
    color: '',
    colorHex: '#4F46E5',
    size: '',
    sku: '',
    retailPrice: '',
  });

  useEffect(() => {
    if (fabric) {
      setFormData({
        ...fabric,
        productType: fabric.productType || (fabric.unit === 'pieces' ? 'ready_made' : 'yards'),
        stockByLocation: { ...fabric.stockByLocation },
        variants: fabric.variants
          ? fabric.variants.map((v) => ({
              ...v,
              stockByLocation: { ...(v.stockByLocation || {}) },
            }))
          : [],
      });
      setFormError('');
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
    const rolledUpStock = hasVariants
      ? recomputeFabricStockFromVariants(formData.variants || [], locations)
      : formData.stockByLocation;

    onSave({
      ...formData,
      name: formData.name.trim(),
      barcode: finalBarcode,
      code: finalCode,
      size: formData.size?.trim() || undefined,
      mfdDate: normalizedMfd,
      expiryDate: normalizedExp,
      allowSingleBarcodeMultiVariant: Boolean(formData.allowSingleBarcodeMultiVariant),
      variants: hasVariants ? formData.variants : undefined,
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
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Sub-Tabs */}
        <div className="flex items-center gap-2 px-5 py-2 bg-slate-100/80 border-b border-slate-200 text-xs font-semibold shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
              activeTab === 'details'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Product Info & Image
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pricing')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
              activeTab === 'pricing'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Pricing & Taxes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('stock')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
              activeTab === 'stock'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Stock by Location ({totalStockMeters.toFixed(1)}m)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sourcing')}
            className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
              activeTab === 'sourcing'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Origin & Sourcing
          </button>
        </div>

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

              {/* Product Image Uploader */}
              <ProductImageUploader
                value={formData.featuredImage}
                onChange={(newImg) => setFormData({ ...formData, featuredImage: newImg })}
                label="Product Image (Photo / Swatch Texture)"
              />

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

                {/* SKU Code (Optional) */}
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

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Color Name &amp; Swatch</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={formData.colorHex || '#000000'}
                      onChange={(e) => setFormData({ ...formData, colorHex: e.target.value })}
                      className="w-9 h-9 p-0.5 border border-slate-300 rounded-lg cursor-pointer shrink-0"
                    />
                    <input
                      type="text"
                      value={formData.color}
                      onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                      placeholder="e.g. Royal Crimson"
                      className="flex-1 px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                    />
                  </div>
                </div>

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

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Width (Inches)</label>
                  <input
                    type="number"
                    value={formData.widthInches}
                    onChange={(e) => setFormData({ ...formData, widthInches: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Weight / Density (GSM)</label>
                  <input
                    type="number"
                    value={formData.gsm}
                    onChange={(e) => setFormData({ ...formData, gsm: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Roll / Bolt ID</label>
                  <input
                    type="text"
                    value={formData.rollId}
                    onChange={(e) => setFormData({ ...formData, rollId: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Batch / Lot Number</label>
                  <input
                    type="text"
                    value={formData.batchNumber}
                    onChange={(e) => setFormData({ ...formData, batchNumber: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>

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
              </div>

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
            </div>
          )}

          {activeTab === 'pricing' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {canSeeCostPrice && (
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
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Min Wholesale Mtr</label>
                  <input
                    type="number"
                    value={formData.minWholesaleQty}
                    onChange={(e) => setFormData({ ...formData, minWholesaleQty: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs"
                  />
                </div>
              </div>

              {/* Offer / Barcode Scan Discount Configuration */}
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
                          (${Number(formData.retailPrice || 0).toFixed(2)} - {formData.discountType === 'fixed' ? `$${(formData.discountValue || 0).toFixed(2)}` : `${formData.discountValue || formData.offerDiscountPercent || 0}%`})
                        </span>
                      </span>
                      <span className="font-mono font-extrabold text-amber-950 text-sm">
                        ${(() => {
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
            </div>
          )}

          {activeTab === 'stock' && (
            <div className="space-y-4 text-xs">
              <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl flex items-center justify-between">
                <div>
                  <div className="font-bold text-indigo-900">Branch Stock Allocation</div>
                  <div className="text-[11px] text-indigo-700">
                    Adjust meters or units present at each retail store or warehouse.
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Total Combined</span>
                  <span className="text-base font-extrabold font-mono text-indigo-950">
                    {totalStockMeters.toFixed(1)} {formData.unit}
                  </span>
                </div>
              </div>

              {/* Optional Single-Barcode Multi-Variant (Colors & Sizes) */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">Single Barcode · Multi-Variant (Colors &amp; Sizes)</div>
                    <div className="text-[11px] text-slate-500">
                      Track stock per Color + Size under one barcode. Parent branch stock updates automatically from variants.
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.allowSingleBarcodeMultiVariant)}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setFormData((prev) => {
                          if (!prev) return prev;
                          const vars = prev.variants || [];
                          return {
                            ...prev,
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
                    <span>Enable Multi-Variant Matrix</span>
                  </label>
                </div>

                {formData.allowSingleBarcodeMultiVariant && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end bg-white p-2.5 rounded-lg border border-slate-200">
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
                      <div>
                        <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Retail Price</label>
                        <input
                          type="number"
                          step="0.01"
                          placeholder={`${formData.retailPrice}`}
                          value={newVariantDraft.retailPrice}
                          onChange={(e) => setNewVariantDraft({ ...newVariantDraft, retailPrice: e.target.value })}
                          className="w-full px-2 py-1 border border-slate-300 rounded font-mono text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const vColor = newVariantDraft.color.trim() || formData.color || 'Default';
                          const vSize = newVariantDraft.size.trim() || 'Free';
                          const initialLocStocks: Record<string, number> = {};
                          locations.forEach((loc) => {
                            initialLocStocks[loc.id] = 0;
                          });
                          const added: ProductVariant = {
                            id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                            color: vColor,
                            colorHex: newVariantDraft.colorHex || formData.colorHex,
                            size: vSize,
                            sku: newVariantDraft.sku.trim() || undefined,
                            retailPrice: newVariantDraft.retailPrice ? Number(newVariantDraft.retailPrice) : undefined,
                            stockByLocation: initialLocStocks,
                          };
                          setFormData((prev) => {
                            if (!prev) return prev;
                            const nextVars = [...(prev.variants || []), added];
                            return {
                              ...prev,
                              variants: nextVars,
                              stockByLocation: recomputeFabricStockFromVariants(nextVars, locations),
                            };
                          });
                          setNewVariantDraft((d) => ({ ...d, size: '', sku: '' }));
                        }}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs cursor-pointer"
                      >
                        + Add Variant
                      </button>
                    </div>

                    {(formData.variants || []).length > 0 && (
                      <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200">
                            <tr>
                              <th className="py-1.5 px-2">Color &amp; Size</th>
                              <th className="py-1.5 px-2">SKU</th>
                              <th className="py-1.5 px-2 text-right">Price</th>
                              {locations.map((loc) => (
                                <th key={loc.id} className="py-1.5 px-2 text-right">{loc.code}</th>
                              ))}
                              <th className="py-1.5 px-2 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(formData.variants || []).map((v, idx) => (
                              <tr key={v.id}>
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
                                <td className="py-1.5 px-2 text-right font-mono">
                                  {v.retailPrice != null ? `${currencySymbol}${v.retailPrice.toFixed(2)}` : 'Base'}
                                </td>
                                {locations.map((loc) => (
                                  <td key={loc.id} className="py-1.5 px-2 text-right">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.5"
                                      value={v.stockByLocation?.[loc.id] ?? 0}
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
                                      className="w-16 px-1.5 py-0.5 border border-slate-300 rounded text-right font-mono text-xs"
                                    />
                                  </td>
                                ))}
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
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {!(formData.allowSingleBarcodeMultiVariant && (formData.variants || []).length > 0) ? (
                <div className="space-y-2.5">
                  {locations.map((loc) => {
                    const qty = formData.stockByLocation[loc.id] || 0;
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

              {formData.sourceType === 'own' ? (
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
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
