import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricRemnant } from '../../types';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { requestPrintPreview } from '../../utils/printReceipt';
import { generateRemnantStickerHtml } from '../../utils/printDocumentGenerators';
import {
  Scissors,
  Tag,
  Plus,
  Search,
  Printer,
  ShoppingCart,
  Percent,
  CheckCircle2,
  Trash2,
  ArrowRight,
  Sparkles,
  Info,
  Layers,
} from 'lucide-react';

export const FabricRemnantsManager: React.FC = () => {
  const {
    fabricRemnants,
    fabrics,
    currentLocation,
    convertBoltToRemnant,
    markRemnantSold,
    deleteFabricRemnant,
    addToCart,
    storeSettings,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'available' | 'sold'>('available');
  const [isConvertModalOpen, setIsConvertModalOpen] = useState(false);
  const [selectedPrintRemnant, setSelectedPrintRemnant] = useState<FabricRemnant | null>(null);

  // Conversion Form State
  const [selectedFabricId, setSelectedFabricId] = useState(fabrics[0]?.id || '');
  const [remnantMeters, setRemnantMeters] = useState(
    storeSettings.featureModules?.remnantThresholdMeters ? Math.min(1.5, storeSettings.featureModules.remnantThresholdMeters) : 1.5
  );
  const [discountPercent, setDiscountPercent] = useState(
    storeSettings.featureModules?.remnantDiscountPercent || 35
  );
  const [notes, setNotes] = useState('');
  const [remnantToDelete, setRemnantToDelete] = useState<FabricRemnant | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectedFabric = fabrics.find((f) => f.id === selectedFabricId) || fabrics[0];

  const filteredRemnants = fabricRemnants.filter((remnant) => {
    const sQuery = searchQuery.toLowerCase();
    const matchesSearch =
      (remnant.fabricName && remnant.fabricName.toLowerCase().includes(sQuery)) ||
      (remnant.barcode && remnant.barcode.toLowerCase().includes(sQuery)) ||
      (remnant.fabricCode && remnant.fabricCode.toLowerCase().includes(sQuery));
    const matchesStatus = filterStatus === 'all' || remnant.status === filterStatus;
    return matchesSearch && matchesStatus;
  });

  const availableCount = fabricRemnants.filter((r) => r.status === 'available').length;
  const totalMetersInRemnants = fabricRemnants
    .filter((r) => r.status === 'available')
    .reduce((sum, r) => sum + r.lengthMeters, 0);
  const totalClearanceValue = fabricRemnants
    .filter((r) => r.status === 'available')
    .reduce((sum, r) => sum + r.totalDiscountedPrice, 0);

  const handleConvertSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFabric) return;

    try {
      setActionError(null);
      const created = convertBoltToRemnant(selectedFabricId, remnantMeters, discountPercent, notes);
      setIsConvertModalOpen(false);
      setActionSuccess(`Successfully generated remnant sticker ${created.barcode} with ${discountPercent}% discount!`);
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      setActionError(err.message || 'Error creating remnant');
      setTimeout(() => setActionError(null), 5000);
    }
  };

  const handleAddToCart = (remnant: FabricRemnant) => {
    // Find original fabric or create temporary representation
    const orig = fabrics.find((f) => f.id === remnant.originalFabricId);
    if (orig) {
      // Add to cart with custom unit price matching discounted price
      const effectiveRate = remnant.lengthMeters > 0 ? remnant.totalDiscountedPrice / remnant.lengthMeters : orig.retailPrice;
      addToCart(
        {
          ...orig,
          name: `${orig.name} [Remnant: ${remnant.lengthMeters}m]`,
          retailPrice: effectiveRate,
        },
        remnant.lengthMeters,
        effectiveRate
      );
      markRemnantSold(remnant.id);
      setActionSuccess(`Added ${remnant.lengthMeters}m cut piece (${remnant.barcode}) to POS checkout cart!`);
      setTimeout(() => setActionSuccess(null), 3000);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-semibold text-xs tracking-wider uppercase">
            <Scissors className="w-4 h-4" />
            <span>Operational Fabric Module</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Fabric Remnants & Cut-Pieces Clearance
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Turn leftover bolt ends (&lt;{storeSettings.featureModules?.remnantThresholdMeters || 2.0}m) into quick-sale pre-discounted clearance bins with custom barcodes.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsConvertModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium text-sm transition-all shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Create Remnant from Bolt</span>
          </button>
        </div>
      </div>

      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-3 text-emerald-800 text-sm animate-fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-3 text-rose-800 text-sm animate-fade-in">
          <Info className="w-5 h-5 text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Available Clearance Remnants</div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 flex items-baseline gap-2">
            <span>{availableCount}</span>
            <span className="text-xs font-normal text-slate-500">pieces in bin</span>
          </div>
          <div className="text-xs text-indigo-600 mt-2 font-medium">Ready for immediate counter sale</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Total Remnant Meters</div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 flex items-baseline gap-2">
            <span>{totalMetersInRemnants.toFixed(2)}</span>
            <span className="text-xs font-normal text-slate-500">meters</span>
          </div>
          <div className="text-xs text-slate-500 mt-2">Segregated from primary bolt inventory</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase">Clearance Inventory Value</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1.5">
            {currency}{(totalClearanceValue || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-2">Average discount: {storeSettings.featureModules?.remnantDiscountPercent || 35}% OFF</div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row gap-4 justify-between items-center">
        <div className="relative w-full md:w-96">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search remnant by name, barcode, or code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-lg text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <span className="text-xs font-medium text-slate-500">Status:</span>
          {(['available', 'sold', 'all'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all ${
                filterStatus === st
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Remnants Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-700 text-xs font-semibold uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-5 py-3.5">Remnant Barcode</th>
                <th className="px-5 py-3.5">Fabric & Description</th>
                <th className="px-5 py-3.5 text-right">Length (Meters)</th>
                <th className="px-5 py-3.5 text-right">Original Rate</th>
                <th className="px-5 py-3.5 text-center">Discount</th>
                <th className="px-5 py-3.5 text-right">Clearance Price</th>
                <th className="px-5 py-3.5 text-center">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRemnants.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-400">
                    <Scissors className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    <p className="font-medium text-slate-600">No fabric remnants found</p>
                    <p className="text-xs text-slate-400 mt-1">Convert end-of-bolt cut pieces or adjust filters.</p>
                  </td>
                </tr>
              ) : (
                filteredRemnants.map((remnant) => (
                  <tr key={remnant.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-indigo-700">
                      <div className="flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{remnant.barcode}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900">{remnant.fabricName}</div>
                      <div className="text-xs text-slate-400 font-mono">Code: {remnant.fabricCode}</div>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold text-slate-900">
                      {remnant.lengthMeters.toFixed(2)} m
                    </td>
                    <td className="px-5 py-3.5 text-right text-slate-500">
                      {currency}{remnant.originalRetailPricePerMeter}/m
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                        {remnant.discountPercent}% OFF
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold text-emerald-600">
                      {currency}{remnant.totalDiscountedPrice.toFixed(2)}
                    </td>
                    <td className="px-5 py-3.5 text-center">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          remnant.status === 'available'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {remnant.status === 'available' ? 'Available' : 'Sold Out'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-2">
                      {remnant.status === 'available' && (
                        <button
                          onClick={() => handleAddToCart(remnant)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md text-xs font-medium transition-all"
                          title="Add remnant to POS cart for immediate checkout"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>Sell in POS</span>
                        </button>
                      )}

                      <button
                        onClick={() => setSelectedPrintRemnant(remnant)}
                        className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
                        title="Print Barcode Tag"
                      >
                        <Printer className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => setRemnantToDelete(remnant)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50"
                        title="Delete Remnant"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Convert Bolt to Remnant Modal */}
      {isConvertModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 animate-scale-in space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-indigo-700 font-semibold text-base">
                <Scissors className="w-5 h-5 text-indigo-600" />
                <span>Cut-Piece / Remnant Converter</span>
              </div>
              <button
                onClick={() => setIsConvertModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConvertSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Source Fabric Bolt
                </label>
                <select
                  value={selectedFabricId}
                  onChange={(e) => setSelectedFabricId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-indigo-500"
                  required
                >
                  {fabrics.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.code}) — Stock: {f.stockByLocation?.[currentLocation.id] || 0}m @ {currency}{f.retailPrice}/m
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Remnant Length (Meters)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    max={selectedFabric ? (selectedFabric.stockByLocation?.[currentLocation.id] || 10) : 10}
                    value={remnantMeters}
                    onChange={(e) => setRemnantMeters(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                  <div className="text-[11px] text-slate-400 mt-1">Leftover end on bolt</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Clearance Discount %
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="90"
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                  <div className="text-[11px] text-slate-400 mt-1">Recommended: 25% - 50%</div>
                </div>
              </div>

              {/* Price Calculation Preview Box */}
              {selectedFabric && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-500">
                    <span>Standard Line Price ({remnantMeters}m @ {currency}{selectedFabric.retailPrice}):</span>
                    <span>{currency}{(remnantMeters * selectedFabric.retailPrice).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-rose-600 font-medium">
                    <span>Clearance Discount ({discountPercent}%):</span>
                    <span>- {currency}{((remnantMeters * selectedFabric.retailPrice) * (discountPercent / 100)).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-900 font-bold pt-1.5 border-t border-slate-200 text-sm">
                    <span>Remnant Sticker Price:</span>
                    <span className="text-emerald-600">
                      {currency}
                      {((remnantMeters * selectedFabric.retailPrice) * (1 - discountPercent / 100)).toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Tag Notes / Reason
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. End of roll cut piece clearance"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsConvertModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-sm text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold shadow-xs"
                >
                  Generate Remnant Sticker
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Remnant Sticker Preview Modal */}
      {selectedPrintRemnant && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Printer className="w-4 h-4 text-indigo-600" />
                Remnant Tag Sticker
              </h3>
              <button
                onClick={() => setSelectedPrintRemnant(null)}
                className="text-slate-400 hover:text-slate-600 text-lg"
              >
                ✕
              </button>
            </div>

            {/* Sticker Graphic Preview */}
            <div className="border-2 border-dashed border-slate-300 p-4 rounded-xl text-center bg-slate-50 space-y-2">
              <div className="font-bold text-slate-800 text-xs tracking-wider uppercase">
                {storeSettings.businessName || storeSettings.posHeading || 'Store'}
              </div>
              <div className="text-[10px] font-semibold text-rose-600 uppercase tracking-widest bg-rose-50 border border-rose-200 py-0.5 rounded">
                ★ REMNANT CLEARANCE ({selectedPrintRemnant.discountPercent}% OFF) ★
              </div>
              <div className="font-bold text-sm text-slate-900">{selectedPrintRemnant.fabricName}</div>
              <div className="text-xs text-slate-500">
                Length: <strong className="text-slate-800">{selectedPrintRemnant.lengthMeters} Meters</strong>
              </div>

              {/* Barcode visual */}
              <div className="py-2 bg-white rounded border border-slate-200">
                <div className="font-mono text-lg font-bold tracking-widest text-slate-900">
                  ||||| | |||| ||| |||||
                </div>
                <div className="font-mono text-xs text-slate-600">{selectedPrintRemnant.barcode}</div>
              </div>

              <div className="text-lg font-extrabold text-emerald-600">
                Special: {currency}{selectedPrintRemnant.totalDiscountedPrice.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-400">
                Reg: {currency}{(selectedPrintRemnant.lengthMeters * selectedPrintRemnant.originalRetailPricePerMeter).toFixed(2)} | Non-Returnable
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setSelectedPrintRemnant(null)}
                className="px-3 py-1.5 border border-slate-300 rounded text-xs text-slate-600"
              >
                Close
              </button>
              <button
                onClick={() => {
                  const html = generateRemnantStickerHtml(selectedPrintRemnant, storeSettings, currency);
                  requestPrintPreview({
                    html,
                    title: `Remnant_${selectedPrintRemnant.pieceCode || selectedPrintRemnant.barcode}`,
                    documentType: 'Remnant Barcode Label',
                    paperSize: 'label',
                  });
                }}
                className="flex items-center gap-1 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Sticker
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal (Iframe-safe) */}
      {remnantToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 animate-scale-in space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="p-2.5 bg-rose-50 rounded-xl">
                <Trash2 className="w-6 h-6 text-rose-600" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Remove Fabric Remnant</h3>
                <p className="text-xs text-slate-500">This action will delete the remnant from inventory and database.</p>
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1 text-slate-700">
              <div className="flex justify-between">
                <span className="text-slate-500">Barcode Tag:</span>
                <span className="font-mono font-bold text-slate-900">{remnantToDelete.barcode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Fabric Item:</span>
                <span className="font-bold text-slate-900">{remnantToDelete.fabricName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Length:</span>
                <span className="font-bold text-indigo-700">{remnantToDelete.lengthMeters} meters</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Clearance Price:</span>
                <span className="font-bold text-emerald-700">{storeSettings.currencySymbol}{remnantToDelete.totalDiscountedPrice}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => setRemnantToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-all"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  deleteFabricRemnant(remnantToDelete.id);
                  setActionSuccess(`Remnant ${remnantToDelete.barcode} removed successfully.`);
                  setRemnantToDelete(null);
                  setTimeout(() => setActionSuccess(null), 3000);
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs transition-all flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
