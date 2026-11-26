import React, { useMemo, useEffect, useState } from 'react';
import {
  X,
  Printer,
  Download,
  Building2,
  Calendar,
  FileText,
  Package,
  Layers,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  CheckCircle2,
  MapPin,
  Tag,
  ShieldCheck,
  ShoppingCart,
  Phone,
  Mail,
  Receipt,
  Barcode,
  Sparkles,
  ExternalLink,
  ArrowRight,
  Eye,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { ActiveTab } from '../../types';
import { FabricItem } from '../../types';
import { useApp } from '../../context/AppContext';
import { TAB_PERMISSIONS_MAP } from '../Navbar';
import { encodePriceToCipher } from '../../utils/printBarcodes';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  computeProductAuditMetrics,
  getProductExpiryStatus,
  getVariantTotalStock,
  resolvePurchaseDocumentDestination,
} from '../../utils/productInventoryUtils';
import {
  executePrintAuditDossier,
  generateProductAuditDossierHtml,
  downloadHtmlDocument,
  ProductAuditDossierPrintData,
} from '../../utils/printReceipt';

interface ProductDetailAuditModalProps {
  fabric: FabricItem | null;
  isOpen?: boolean;
  onClose: () => void;
  onSelectForCart?: (fabric: FabricItem, quantity: number) => void;
}

export const ProductDetailAuditModal: React.FC<ProductDetailAuditModalProps> = ({
  fabric: inputFabric,
  isOpen = true,
  onClose,
  onSelectForCart,
}) => {
  const {
    fabrics,
    locations,
    suppliers,
    sales,
    returns,
    returnVouchers,
    vendorReturns,
    inwardPurchaseOrders,
    goodsReceivedNotes,
    purchaseOrders,
    supplierTransactions,
    storeSettings,
    currentUser,
    checkPermission,
    checkModuleFeature,
    navigateTo,
    explainSkuStock,
    warehouseLocations,
    operationalLocation,
  } = useApp();

  const [activeSiblingId, setActiveSiblingId] = useState<string | null>(null);

  useEffect(() => {
    setActiveSiblingId(inputFabric?.id || null);
  }, [inputFabric?.id]);

  // Always resolve the latest live fabric record by exact ID so stock & edits stay accurate
  const fabric = useMemo(() => {
    if (!inputFabric) return null;
    const targetId = activeSiblingId || inputFabric.id;
    return fabrics.find((f) => f.id === targetId) || fabrics.find((f) => f.id === inputFabric.id) || inputFabric;
  }, [fabrics, inputFabric, activeSiblingId]);

  const siblingBarcodeProducts = useMemo(() => {
    if (!fabric) return [];
    const bar = (fabric.barcode || '').trim().toLowerCase();
    if (!bar) return [fabric];
    const matches = fabrics.filter((f) => (f.barcode || '').trim().toLowerCase() === bar);
    return matches.length > 0 ? matches : [fabric];
  }, [fabrics, fabric]);

  const currencySymbol = getCurrencySymbol(storeSettings);

  // Check if current user has permission to see mill cost prices
  const canSeeCostPrice =
    currentUser?.role === 'super_admin' ||
    Boolean(storeSettings?.showCostPriceToCashiers) ||
    Boolean(currentUser?.permissions?.canViewCostPrices) ||
    (typeof checkModuleFeature === 'function' && checkModuleFeature('inventory', 'view_cost')) ||
    (typeof checkPermission === 'function' ? checkPermission('canViewCostPrices' as any) : false);

  // Matched supplier info
  const matchedSupplier = useMemo(() => {
    if (!fabric) return null;
    if (fabric.supplierId) {
      const found = suppliers.find((s) => s.id === fabric.supplierId);
      if (found) return found;
    }
    if (fabric.supplierName) {
      const sName = fabric.supplierName.toLowerCase();
      const found = suppliers.find(
        (s) => s.name && s.name.toLowerCase() === sName
      );
      if (found) return found;
    }
    return null;
  }, [fabric, suppliers]);

  const cipherCode = useMemo(() => {
    if (!fabric) return '';
    const cipherConfig = storeSettings?.barcodeCipher || {
      enabled: true,
      enablePriceCode: true,
      digit0: 'X', digit1: 'C', digit2: 'Y', digit3: 'B', digit4: 'E',
      digit5: 'R', digit6: 'L', digit7: 'A', digit8: 'N', digit9: 'D',
      repeatHandling: true,
      repeatChar1: 'P', repeatChar2: 'J', repeatChar3: 'Z',
      targetPrice: 'cost_price',
      displayFormat: 'cp_label',
    };
    const targetVal =
      cipherConfig.targetPrice === 'retail_price'
        ? fabric.retailPrice
        : cipherConfig.targetPrice === 'wholesale_price'
        ? fabric.wholesalePrice
        : (fabric.costPrice || fabric.retailPrice * 0.6);

    const activeConfig = {
      ...cipherConfig,
      enabled: true,
      enablePriceCode: true,
    };
    return encodePriceToCipher(targetVal, activeConfig as any);
  }, [fabric, storeSettings?.barcodeCipher]);

  // Strict, per-product isolated audit metrics (no cross-product color/code bleed)
  const {
    fabricSales,
    totalSoldQty,
    totalSalesRevenue,
    fabricCustomerReturns,
    totalCustomerReturnedQty,
    fabricVendorReturns,
    totalVendorReturnedQty,
    totalReturnedQty,
    fabricInwardPOs,
    currentTotalStock,
    totalCameQty,
    purchaseBillArrivedQty,
  } = useMemo(() => {
    return computeProductAuditMetrics({
      fabric,
      sales,
      returns,
      vendorReturns,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      purchaseOrders,
      supplierTransactions,
      returnVouchers,
      locations,
    });
  }, [
    fabric,
    sales,
    returns,
    vendorReturns,
    inwardPurchaseOrders,
    goodsReceivedNotes,
    purchaseOrders,
    supplierTransactions,
    returnVouchers,
    locations,
  ]);

  // Purchase date and bill no
  const purchaseDate =
    fabric?.purchaseDate ||
    fabric?.addedDate ||
    (fabricInwardPOs.length > 0 ? fabricInwardPOs[0].date : 'Initial Stock Sourcing');

  const purchaseBillNo =
    fabric?.purchaseBillRef ||
    fabric?.purchaseBillNo ||
    fabric?.batchNumber ||
    (fabricInwardPOs.length > 0 ? fabricInwardPOs[0].poNumber : 'PB-DIRECT');

  const unitLabel = fabric?.unit === 'pieces' ? 'pcs' : 'm';

  // Keyboard Escape listener
  useEffect(() => {
    if (!isOpen || !fabric) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, fabric, onClose]);

  const [printNotification, setPrintNotification] = useState<{
    type: 'success' | 'warning' | 'info';
    message: string;
  } | null>(null);
  const [navigationNotice, setNavigationNotice] = useState<string | null>(null);

  useEffect(() => {
    setPrintNotification(null);
    setNavigationNotice(null);
  }, [fabric?.id]);

  const isTabAccessible = (tab: ActiveTab): boolean => {
    const fm = storeSettings?.featureModules;
    if (fm) {
      if (tab === 'pos' && fm.enablePos === false) return false;
      if (tab === 'vendors' && fm.enableVendors === false) return false;
      if (tab === 'purchase_orders' && (fm.enablePurchaseOrders === false || (fm as any).enableInwardPO === false)) return false;
      if (tab === 'accounting' && fm.enableAccounting === false) return false;
      if (tab === 'wholesale' && fm.enableWholesale === false) return false;
    }
    if (Array.isArray(currentUser?.allowedModules) && !currentUser.allowedModules.includes(tab)) {
      return false;
    }
    const perm = TAB_PERMISSIONS_MAP[tab];
    if (perm && typeof checkPermission === 'function' && !checkPermission(perm)) {
      return false;
    }
    return true;
  };

  const handleNavigateSafe = (tab: ActiveTab, options?: { subTab?: string; filter?: string; billNumber?: string; id?: string }) => {
    if (!isTabAccessible(tab)) {
      setNavigationNotice(`Redirect blocked: Your profile or store settings do not enable the "${tab.replace(/_/g, ' ').toUpperCase()}" module.`);
      return;
    }
    setNavigationNotice(null);
    navigateTo(tab, options);
    onClose();
  };

  const handleNavigatePurchaseDoc = (
    docNumber: string,
    sourceTypeHint?: 'Purchase Bill' | 'GRN' | 'Inward PO' | 'Purchase Order'
  ) => {
    const dest = resolvePurchaseDocumentDestination({
      docNumber,
      sourceTypeHint,
      supplierName: matchedSupplier?.name || fabric?.supplierName,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      purchaseOrders,
      supplierTransactions,
      canAccess: {
        purchaseOrders: isTabAccessible('purchase_orders'),
        accounting: isTabAccessible('accounting'),
        vendors: isTabAccessible('vendors'),
        wholesale: isTabAccessible('wholesale'),
      },
    });
    if (!dest) {
      setNavigationNotice(
        `Cannot open "${docNumber}": Your profile does not have access to Inward PO, Accounting Purchases, or Vendors.`
      );
      return;
    }
    setNavigationNotice(null);
    navigateTo(dest.tab, {
      subTab: dest.subTab,
      filter: dest.filter,
      billNumber: dest.billNumber,
    });
    onClose();
  };

  // Helper to compile dossier data for printing or file export
  const buildPrintData = (): ProductAuditDossierPrintData => {
    return {
      fabric: {
        name: fabric.name,
        code: fabric.code,
        barcode: fabric.barcode,
        category: fabric.category,
        color: fabric.color,
        unit: fabric.unit,
        batchNumber: fabric.batchNumber,
        mfdDate: fabric.mfdDate,
        expiryDate: fabric.expiryDate,
        hsnCode: fabric.hsnCode,
        taxRatePercent: fabric.taxRatePercent,
        costPrice: fabric.costPrice,
        wholesalePrice: fabric.wholesalePrice,
        retailPrice: fabric.retailPrice,
        supplierName: fabric.supplierName,
        stockByLocation: fabric.stockByLocation,
      },
      supplier: matchedSupplier
        ? {
            name: matchedSupplier.name,
            companyName: matchedSupplier.companyName,
            phone: matchedSupplier.phone,
            city: matchedSupplier.city,
          }
        : undefined,
      purchaseDate,
      purchaseBillNo,
      currentStock: currentTotalStock,
      totalSoldQty,
      totalSalesRevenue,
      totalReturnedQty,
      totalCustomerReturnedQty,
      totalVendorReturnedQty,
      totalCameQty,
      locations,
      sales: fabricSales,
      inwardPOs: fabricInwardPOs,
      customerReturns: fabricCustomerReturns,
      vendorReturns: fabricVendorReturns,
      canSeeCostPrice,
    };
  };

  // Handle PDF Export / Print with hidden iframe spooler & pop-up fallback
  const handlePrintPdf = () => {
    try {
      const data = buildPrintData();
      const dispatched = executePrintAuditDossier(data, storeSettings);
      setPrintNotification({
        type: dispatched ? 'success' : 'info',
        message: dispatched
          ? 'Print dossier sent to printer! If your browser blocks popups, use the Download button below.'
          : 'Print dispatched via printer spooler.',
      });
      setTimeout(() => setPrintNotification(null), 7000);
    } catch (err) {
      console.warn('Print dossier fallback to window.print():', err);
      window.print();
    }
  };

  // Direct HTML / PDF file download fallback
  const handleDownloadDossier = () => {
    try {
      const data = buildPrintData();
      const html = generateProductAuditDossierHtml(data, storeSettings);
      downloadHtmlDocument(html, `Audit_Dossier_${fabric.code || 'Item'}.html`);
      setPrintNotification({
        type: 'success',
        message: `Dossier downloaded as "Audit_Dossier_${fabric.code || 'Item'}.html". Open it to print anytime!`,
      });
      setTimeout(() => setPrintNotification(null), 5000);
    } catch (err) {
      console.error('Download failed:', err);
    }
  };

  if (!isOpen || !fabric) return null;

  return (
    <div
      className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:p-0 print:bg-white print:static"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden print:max-h-none print:shadow-none print:border-none print:w-full print:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* MODAL HEADER - Screen only */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center font-bold">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">{fabric.name}</h3>
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 font-semibold">
                  BAR: {fabric.barcode || fabric.code}
                </span>
                {cipherCode && (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-200"
                    title="Staff Confidential Price Cypher"
                  >
                    <Lock className="w-2.5 h-2.5 text-indigo-500" />
                    <span>Cypher: {cipherCode}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Complete Product Lifecycle Audit • Sourcing, Stock Flow, Sales & Returns
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrintPdf}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
              title="Print directly or save as PDF via system print dialogue"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Dossier</span>
            </button>

            <button
              onClick={handleDownloadDossier}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
              title="Download printable HTML/PDF file to your computer"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span className="hidden sm:inline">Save File</span>
            </button>

            {onSelectForCart && (
              <button
                onClick={() => {
                  onSelectForCart(fabric, 1);
                  onClose();
                }}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>+ Add to Bill</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PRINT NOTIFICATION BANNER */}
        {printNotification && (
          <div className={`px-4 py-2 text-xs flex items-center justify-between border-b ${
            printNotification.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-indigo-50 text-indigo-800 border-indigo-200'
          }`}>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{printNotification.message}</span>
            </div>
            <button
              type="button"
              onClick={handleDownloadDossier}
              className="underline font-bold text-xs hover:opacity-80 shrink-0 ml-3"
            >
              Download File Now
            </button>
          </div>
        )}

        {navigationNotice && (
          <div className="px-4 py-2 text-xs flex items-center justify-between border-b bg-amber-50 text-amber-900 border-amber-200 print:hidden">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>{navigationNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setNavigationNotice(null)}
              className="underline font-bold text-xs hover:opacity-80 shrink-0 ml-3 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* PRINTABLE DOSSIER HEADER (Visible on Print) */}
        <div className="hidden print:block p-6 border-b border-slate-300 bg-white">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-xl font-black text-slate-900 uppercase tracking-tight">
                {storeSettings?.businessName || 'RAZT Store'}
              </h1>
              <p className="text-xs text-slate-600 font-medium">
                {storeSettings?.address} • Phone: {storeSettings?.phone} • Email: {storeSettings?.email}
              </p>
              <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                GSTIN / Tax ID: {storeSettings?.gstinTaxId || 'N/A'}
              </p>
            </div>
            <div className="text-right">
              <span className="inline-block px-2.5 py-1 rounded bg-slate-900 text-white font-mono font-bold text-[10px] tracking-wider uppercase">
                Product Lifecycle Dossier
              </span>
              <div className="text-[11px] font-mono text-slate-500 mt-1">
                Generated: {new Date().toLocaleDateString()} {new Date().toLocaleTimeString()}
              </div>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between">
            <div>
              <div className="text-lg font-bold text-slate-900">{fabric.name}</div>
              <div className="text-xs text-slate-600">
                Category: <strong>{fabric.category}</strong> • Color: <strong>{fabric.color}</strong> • Code:{' '}
                <strong>{fabric.code}</strong> • Barcode: <strong>{fabric.barcode}</strong>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Retail Rate</div>
              <div className="text-base font-bold font-mono text-slate-900">
                {currencySymbol}{Number(fabric.retailPrice || 0).toFixed(2)} / {unitLabel}
              </div>
            </div>
          </div>
        </div>

        {/* MODAL BODY */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 print:p-6 print:overflow-visible">
          
          {siblingBarcodeProducts.length > 1 && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 print:hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Barcode className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    Products Sharing Barcode {fabric.barcode} ({siblingBarcodeProducts.length} Varieties)
                  </span>
                </div>
                <span className="text-[10.5px] text-slate-500">Click any variety to inspect its stock &amp; history</span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {siblingBarcodeProducts.map((sib) => {
                  const isActiveSib = sib.id === fabric.id;
                  return (
                    <button
                      key={sib.id}
                      type="button"
                      onClick={() => setActiveSiblingId(sib.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs shrink-0 cursor-pointer transition-colors ${
                        isActiveSib
                          ? 'bg-indigo-600 text-white border-indigo-600 font-semibold'
                          : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/70 shrink-0"
                        style={{ backgroundColor: sib.colorHex }}
                      />
                      <span>{sib.name}</span>
                      <span className={`font-mono text-[10px] ${isActiveSib ? 'text-indigo-100' : 'text-slate-500'}`}>
                        ({sib.code}) · {currencySymbol}{Number(sib.retailPrice || 0).toFixed(0)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {/* SECTION 1: 4-PILLAR RECONCILIATION SUMMARY */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                <span>Product Stock Flow & Lifecycle Reconciliation</span>
              </div>
              <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                Balance Equation: Came ({totalCameQty.toFixed(1)}) - Sold ({totalSoldQty.toFixed(1)}) + Returned ({totalReturnedQty.toFixed(1)}) = Stock ({currentTotalStock.toFixed(1)})
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {/* How Many Came */}
              <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl">
                <div className="flex items-center justify-between text-indigo-900">
                  <span className="text-[11px] font-bold uppercase tracking-wider">How Many Came</span>
                  <ArrowDownLeft className="w-3.5 h-3.5 text-indigo-600" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-xl font-extrabold font-mono text-indigo-900">
                    {totalCameQty.toFixed(1)}
                  </span>
                  <span className="text-xs font-semibold text-indigo-700">{unitLabel}</span>
                </div>
                <div className="text-[10px] text-indigo-600 mt-0.5">
                  Initial inward & PO batches
                </div>
              </div>

              {/* Current Stock in Inventory */}
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                <div className="flex items-center justify-between text-emerald-900">
                  <span className="text-[11px] font-bold uppercase tracking-wider">Stock in Inventory</span>
                  <Package className="w-3.5 h-3.5 text-emerald-600" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-xl font-extrabold font-mono text-emerald-900">
                    {currentTotalStock.toFixed(1)}
                  </span>
                  <span className="text-xs font-semibold text-emerald-700">{unitLabel}</span>
                </div>
                <div className="text-[10px] text-emerald-600 mt-0.5">
                  Across all active branches
                </div>
              </div>

              {/* How Many Sold */}
              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl">
                <div className="flex items-center justify-between text-blue-900">
                  <span className="text-[11px] font-bold uppercase tracking-wider">How Many Sold</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-blue-600" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-xl font-extrabold font-mono text-blue-900">
                    {totalSoldQty.toFixed(1)}
                  </span>
                  <span className="text-xs font-semibold text-blue-700">{unitLabel}</span>
                </div>
                <div className="text-[10px] text-blue-600 mt-0.5 font-mono">
                  {fabricSales.length} bills ({currencySymbol}{totalSalesRevenue.toFixed(0)})
                </div>
              </div>

              {/* How Many Returned */}
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl">
                <div className="flex items-center justify-between text-amber-900">
                  <span className="text-[11px] font-bold uppercase tracking-wider">How Many Returned</span>
                  <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                </div>
                <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-xl font-extrabold font-mono text-amber-900">
                    {totalReturnedQty.toFixed(1)}
                  </span>
                  <span className="text-xs font-semibold text-amber-700">{unitLabel}</span>
                </div>
                <div className="text-[10px] text-amber-700 mt-0.5">
                  Cust: {totalCustomerReturnedQty.toFixed(1)} | Vendor: {totalVendorReturnedQty.toFixed(1)}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: SOURCING & PURCHASE SPECIFICATIONS */}
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
            <div className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-600" />
              <span>Supplier Sourcing & Purchase Verification</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              {/* Supplier Info */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-slate-500 uppercase block">
                  Supplier Name & Mill
                </span>
                <div className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                  {(matchedSupplier?.name || fabric.supplierName) ? (
                    <button
                      type="button"
                      onClick={() => {
                        const sName = matchedSupplier?.name || fabric.supplierName;
                        if (sName) {
                          handleNavigateSafe('vendors', { subTab: 'suppliers', filter: sName });
                        }
                      }}
                      className="inline-flex items-center gap-1 text-slate-900 hover:text-indigo-600 hover:underline cursor-pointer group text-left"
                      title="Click to view this supplier in Vendor Hub"
                    >
                      <span>{matchedSupplier?.name || fabric.supplierName}</span>
                      <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  ) : (
                    <span className="text-slate-500 font-medium">Unassigned Supplier</span>
                  )}
                </div>
                {matchedSupplier && (
                  <div className="text-[11px] text-slate-600 space-y-0.5 pt-0.5">
                    <div className="flex items-center gap-1 text-slate-500">
                      <Building2 className="w-3 h-3 text-slate-400" />
                      <span>{matchedSupplier.companyName || matchedSupplier.category}</span>
                    </div>
                    {matchedSupplier.phone && (
                      <div className="flex items-center gap-1 text-slate-500">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{matchedSupplier.phone}</span>
                      </div>
                    )}
                    {matchedSupplier.city && (
                      <div className="flex items-center gap-1 text-slate-500">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        <span>{matchedSupplier.city}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Purchase Details */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-slate-500 uppercase block">
                  Purchase Date & Reference
                </span>
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-mono text-slate-800">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <span>Purchase Date: <strong>{purchaseDate}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-slate-800 flex-wrap">
                    <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>Purchase Bill:</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleNavigatePurchaseDoc(
                          purchaseBillNo,
                          fabricInwardPOs[0]?.sourceType
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold hover:underline border border-indigo-200 transition-colors cursor-pointer group"
                      title="Click to open this Purchase Bill / PO / GRN at its source module"
                    >
                      <span>{purchaseBillNo}</span>
                      <ExternalLink className="w-3 h-3 text-indigo-500 group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  </div>
                  <div className="pl-5">
                    <button
                      type="button"
                      onClick={() => {
                        handleNavigateSafe('accounting', {
                          subTab: 'purchases',
                          filter: purchaseBillNo,
                          billNumber: purchaseBillNo,
                        });
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 underline cursor-pointer"
                      title="View in Accounting Purchases Ledger"
                    >
                      <span>View in Accounting Purchases</span>
                      <ArrowRight className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  {fabric.batchNumber && (
                    <div className="flex items-center gap-1.5 font-mono text-slate-600 text-[11px]">
                      <Tag className="w-3 h-3 text-slate-400" />
                      <span>Batch/Lot: {fabric.batchNumber}</span>
                    </div>
                  )}
                  {(fabric.mfdDate || fabric.expiryDate) && (() => {
                    const expStatus = getProductExpiryStatus(
                      fabric.expiryDate,
                      storeSettings.alertSettings?.expiryLookaheadDays ?? 30
                    );
                    const pillCls =
                      expStatus.status === 'expired'
                        ? 'bg-rose-100 text-rose-800 border-rose-300'
                        : expStatus.status === 'expiring_soon'
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                    return (
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                        {fabric.mfdDate && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            MFD: {fabric.mfdDate}
                          </span>
                        )}
                        {fabric.expiryDate && (
                          <span className={`px-1.5 py-0.5 rounded border font-bold ${pillCls}`}>
                            EXP: {fabric.expiryDate}
                            {expStatus.status === 'expired'
                              ? ' (EXPIRED)'
                              : expStatus.status === 'expiring_soon' && expStatus.daysRemaining !== null
                              ? ` (${expStatus.daysRemaining}d left)`
                              : ''}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  {fabric.hsnCode && (
                    <div className="text-[11px] text-slate-500 font-mono">
                      HSN / Tax Code: {fabric.hsnCode} ({fabric.taxRatePercent || 0}%)
                    </div>
                  )}
                </div>
              </div>

              {/* Pricing & Valuation Structure */}
              <div className="space-y-1.5 bg-white p-3 rounded-lg border border-slate-200">
                <span className="text-[11px] font-semibold text-slate-500 uppercase block">
                  Commercial Pricing
                </span>
                <div className="space-y-1 font-mono">
                  <div className="flex items-center justify-between text-slate-700">
                    <span>Cost Price:</span>
                    <strong className="text-emerald-700 font-bold">
                      {canSeeCostPrice ? `${currencySymbol}${Number(fabric.costPrice || 0).toFixed(2)}` : '•••••• (Protected)'}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-slate-700">
                    <span>Wholesale Price:</span>
                    <strong className="text-blue-700 font-bold">{currencySymbol}{Number(fabric.wholesalePrice || 0).toFixed(2)}</strong>
                  </div>
                  <div className="flex items-center justify-between text-slate-900 border-t border-slate-100 pt-1">
                    <span>Retail Selling Price:</span>
                    <strong className="text-slate-900 font-extrabold text-sm">
                      {currencySymbol}{Number(fabric.retailPrice || 0).toFixed(2)}
                    </strong>
                  </div>
                  {canSeeCostPrice && Number(fabric.costPrice || 0) > 0 && (
                    <div className="text-[10px] text-emerald-600 text-right font-sans">
                      Margin: ~{(((Number(fabric.retailPrice || 0) - Number(fabric.costPrice || 0)) / Number(fabric.costPrice)) * 100).toFixed(0)}% Markup
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Linked Purchase Bills, GRNs & Inward Purchase Orders Table */}
            {fabricInwardPOs.length > 0 && (
              <div className="mt-3.5 pt-3 border-t border-slate-200">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  <span>
                    Linked Purchase Bills, GRNs &amp; Purchase Orders ({fabricInwardPOs.length}
                    {purchaseBillArrivedQty > 0 ? ` • ${purchaseBillArrivedQty.toFixed(1)} ${unitLabel} verified arrived` : ''})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleNavigateSafe('purchase_orders')}
                    className="text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 font-semibold normal-case text-[11px] cursor-pointer"
                  >
                    <span>Open PO Manager</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse bg-white rounded-lg border border-slate-200">
                    <thead>
                      <tr className="bg-slate-100/70 text-[10px] text-slate-600 font-bold border-b border-slate-200">
                        <th className="py-1.5 px-2.5">Doc / Bill #</th>
                        <th className="py-1.5 px-2.5">Source</th>
                        <th className="py-1.5 px-2.5">Date</th>
                        <th className="py-1.5 px-2.5">Supplier</th>
                        <th className="py-1.5 px-2.5 text-right">Ordered</th>
                        <th className="py-1.5 px-2.5 text-right">Received</th>
                        <th className="py-1.5 px-2.5 text-right">Unit Rate</th>
                        <th className="py-1.5 px-2.5 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fabricInwardPOs.map((po, idx) => (
                        <tr key={idx} className="hover:bg-indigo-50/40">
                          <td className="py-1.5 px-2.5 font-mono font-bold text-indigo-700">
                            <button
                              type="button"
                              onClick={() => handleNavigatePurchaseDoc(po.poNumber, po.sourceType)}
                              className="hover:underline inline-flex items-center gap-1 cursor-pointer"
                              title="Open source arrival document"
                            >
                              <span>{po.poNumber}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          </td>
                          <td className="py-1.5 px-2.5">
                            <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {po.sourceType || 'Inward PO'}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600">{po.date}</td>
                          <td className="py-1.5 px-2.5 text-slate-700">
                            <button
                              type="button"
                              onClick={() =>
                                handleNavigateSafe('vendors', {
                                  subTab: 'suppliers',
                                  filter: po.supplierName,
                                })
                              }
                              className="hover:underline hover:text-indigo-600 cursor-pointer"
                              title="Go to Supplier in Vendor Hub"
                            >
                              {po.supplierName}
                            </button>
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono">{po.orderedQty.toFixed(1)} {unitLabel}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono font-bold text-emerald-700">{po.receivedQty.toFixed(1)} {unitLabel}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-700">
                            {canSeeCostPrice ? `${currencySymbol}${po.costRate.toFixed(2)}` : '••••••'}
                          </td>
                          <td className="py-1.5 px-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleNavigatePurchaseDoc(po.poNumber, po.sourceType)}
                              className="px-2 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Open Doc</span>
                              <ArrowRight className="w-2.5 h-2.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* SECTION 3: STOCK IN INVENTORY (BRANCH / LOCATION BREAKDOWN) */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-100/80 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                <span>Current Stock In Inventory Across Branches</span>
              </div>
              <span className="text-xs font-mono font-bold text-slate-900">
                Total Available: {currentTotalStock.toFixed(1)} {unitLabel}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500 font-bold">
                    <th className="py-2 px-3">Location / Branch Name</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Available Stock</th>
                    {canSeeCostPrice && (
                      <th className="py-2 px-3 text-right">Cost Valuation</th>
                    )}
                    <th className="py-2 px-3 text-right">Retail Valuation</th>
                    <th className="py-2 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {locations.map((loc) => {
                    const qty = fabric.stockByLocation?.[loc.id] || 0;
                    const costVal = qty * fabric.costPrice;
                    const retVal = qty * fabric.retailPrice;
                    const isLow = qty <= (fabric.minStockAlert || 5);

                    return (
                      <tr key={loc.id} className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-3 font-semibold text-slate-800">
                          {loc.name}
                          {loc.code && <span className="ml-1.5 text-[10px] font-mono text-slate-400">({loc.code})</span>}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 capitalize">{loc.type || 'Store'}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          {qty.toFixed(1)} {unitLabel}
                        </td>
                        {canSeeCostPrice && (
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                            {currencySymbol}{costVal.toFixed(2)}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right font-mono text-blue-700 font-semibold">
                          {currencySymbol}{retVal.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {qty <= 0 ? (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold font-mono">
                              Out of Stock
                            </span>
                          ) : isLow ? (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold font-mono">
                              Low Stock
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold font-mono">
                              Healthy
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

          {/* SECTION 3B: COLOR / SIZE VARIANTS & MULTI-PRICE TIERS */}
          {((fabric.variants && fabric.variants.length > 0) ||
            (fabric.barcodePriceVariants && fabric.barcodePriceVariants.length > 0)) && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-100/80 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                  <Tag className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Color / Size Variants &amp; Multi-Price Tiers</span>
                </div>
                <span className="text-[11px] font-mono text-slate-600">
                  {(fabric.variants?.length || 0)} Variants · {(fabric.barcodePriceVariants?.length || 0)} Price Tiers
                </span>
              </div>
              <div className="p-3.5 space-y-3 bg-white">
                {fabric.barcodePriceVariants && fabric.barcodePriceVariants.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-600 uppercase">Barcode Tiers:</span>
                    {fabric.barcodePriceVariants.map((bp) => (
                      <span
                        key={bp.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono tabular-nums"
                      >
                        <strong className="font-sans text-slate-800">{bp.label}:</strong>
                        <span className="text-emerald-700 font-bold">
                          R {currencySymbol}{Number(bp.retailPrice || 0).toFixed(2)}
                        </span>
                        {bp.wholesalePrice != null && (
                          <span className="text-blue-700">
                            · W {currencySymbol}{Number(bp.wholesalePrice).toFixed(2)}
                          </span>
                        )}
                        {canSeeCostPrice && bp.costPrice != null && (
                          <span className="text-slate-500">
                            · C {currencySymbol}{Number(bp.costPrice).toFixed(2)}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {fabric.variants && fabric.variants.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-[10.5px] text-slate-600 font-bold border-b border-slate-200">
                          <th className="py-2 px-3">Color &amp; Size</th>
                          <th className="py-2 px-3">SKU</th>
                          <th className="py-2 px-3">Cost / WS / Retail &amp; Tiers</th>
                          <th className="py-2 px-3">Branch Stock</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {fabric.variants.map((v) => {
                          const vTotal = getVariantTotalStock(v, locations);
                          return (
                            <tr key={v.id} className="hover:bg-slate-50/50">
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: v.colorHex || fabric.colorHex }}
                                  />
                                  <span className="font-semibold text-slate-800">{v.color}</span>
                                  <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                                    {v.size}
                                  </span>
                                </div>
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px] text-slate-500">{v.sku || '—'}</td>
                              <td className="py-2 px-3 font-mono text-[11px] tabular-nums">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {canSeeCostPrice && (
                                    <span className="text-slate-500">
                                      C:{currencySymbol}{Number(v.costPrice ?? fabric.costPrice ?? 0).toFixed(2)}
                                    </span>
                                  )}
                                  <span className="text-blue-700">
                                    W:{currencySymbol}{Number(v.wholesalePrice ?? fabric.wholesalePrice ?? 0).toFixed(2)}
                                  </span>
                                  <span className="font-bold text-slate-900">
                                    R:{currencySymbol}{Number(v.retailPrice ?? fabric.retailPrice ?? 0).toFixed(2)}
                                  </span>
                                  {(v.priceOptions || []).map((po) => (
                                    <span
                                      key={po.id}
                                      className="px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px]"
                                    >
                                      {po.label}: {currencySymbol}{po.retailPrice.toFixed(2)}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                                  {locations.map((loc) => {
                                    const hasLoc = Object.prototype.hasOwnProperty.call(
                                      v.stockByLocation || {},
                                      loc.id
                                    );
                                    const qty = Number(v.stockByLocation?.[loc.id] || 0);
                                    if (!hasLoc && qty === 0) return null;
                                    return (
                                      <span
                                        key={loc.id}
                                        className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold"
                                      >
                                        {loc.code}: {fabric.unit === 'pieces' ? Math.round(qty) : qty.toFixed(1)}
                                      </span>
                                    );
                                  })}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                                {fabric.unit === 'pieces' ? `${Math.round(vTotal)} pcs` : `${vTotal.toFixed(1)}m`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 4: SALES AUDIT HISTORY */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-100/80 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                <Receipt className="w-3.5 h-3.5 text-blue-600" />
                <span>Sales Transaction History ({fabricSales.length} Records)</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono font-bold text-blue-700">
                  Total Sold: {totalSoldQty.toFixed(1)} {unitLabel} ({currencySymbol}{totalSalesRevenue.toFixed(2)})
                </span>
                <button
                  type="button"
                  onClick={() => handleNavigateSafe('accounting', { subTab: 'sales' })}
                  className="text-[11px] text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                >
                  <span>Open Sales Ledger</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto">
              {fabricSales.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  No sales recorded yet for this product.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500 font-bold sticky top-0">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Invoice #</th>
                      <th className="py-2 px-3">Customer</th>
                      <th className="py-2 px-3 text-right">Sold Qty</th>
                      <th className="py-2 px-3 text-right">Unit Rate</th>
                      <th className="py-2 px-3 text-right">Total</th>
                      <th className="py-2 px-3">Cashier</th>
                      <th className="py-2 px-3 text-center">Open Bill</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fabricSales.map((s, idx) => (
                      <tr key={idx} className="hover:bg-blue-50/40">
                        <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">
                          {new Date(s.date).toLocaleDateString()}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">
                          <button
                            type="button"
                            onClick={() =>
                              handleNavigateSafe('accounting', {
                                subTab: 'sales',
                                filter: s.invoiceNumber,
                                billNumber: s.invoiceNumber,
                              })
                            }
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 hover:underline border border-blue-200 cursor-pointer group"
                            title="Click to jump to this Invoice in Accounting"
                          >
                            <span>{s.invoiceNumber}</span>
                            <ExternalLink className="w-3 h-3 text-blue-500 group-hover:translate-x-0.5 transition-transform" />
                          </button>
                        </td>
                        <td className="py-2 px-3 text-slate-700 truncate max-w-[130px]">
                          <button
                            type="button"
                            onClick={() =>
                              handleNavigateSafe('accounting', {
                                subTab: 'customers',
                                filter: s.customerName,
                              })
                            }
                            className="hover:underline hover:text-indigo-600 cursor-pointer text-left truncate block max-w-full"
                            title="Click to view Customer in Accounting"
                          >
                            {s.customerName}
                          </button>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          {s.quantity.toFixed(1)} {unitLabel}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-600">
                          {currencySymbol}{s.unitPrice.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          {currencySymbol}{s.total.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-slate-500 text-[11px]">{s.cashier}</td>
                        <td className="py-2 px-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              handleNavigateSafe('pos', { billNumber: s.invoiceNumber })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold cursor-pointer"
                            title="Open Bill in POS"
                          >
                            <Receipt className="w-3 h-3" />
                            <span>POS Bill</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* SECTION 5: RETURNS AUDIT HISTORY (CUSTOMER & VENDOR RTV) */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-100/80 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 uppercase tracking-wider">
                <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                <span>Returns Audit (Customer Sales Returns & Supplier RTV)</span>
              </div>
              <span className="text-xs font-mono font-bold text-amber-800">
                Total Returned: {totalReturnedQty.toFixed(1)} {unitLabel}
              </span>
            </div>

            <div className="p-3 space-y-3">
              {/* Customer Returns */}
              <div>
                <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                  Customer POS Returns ({fabricCustomerReturns.length} Records)
                </div>
                {fabricCustomerReturns.length === 0 ? (
                  <div className="text-xs text-slate-400 italic">No customer returns logged.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse border border-slate-100 rounded">
                      <thead>
                        <tr className="bg-slate-50 text-[10px] text-slate-500 font-bold border-b border-slate-200">
                          <th className="py-1.5 px-2.5">Date</th>
                          <th className="py-1.5 px-2.5">Return / Voucher #</th>
                          <th className="py-1.5 px-2.5">Original Inv #</th>
                          <th className="py-1.5 px-2.5">Customer (Returned By)</th>
                          <th className="py-1.5 px-2.5">Processed By (Staff)</th>
                          <th className="py-1.5 px-2.5">Branch</th>
                          <th className="py-1.5 px-2.5">Return Type</th>
                          <th className="py-1.5 px-2.5 text-right">Returned Qty</th>
                          <th className="py-1.5 px-2.5 text-right">Refund Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {fabricCustomerReturns.map((r, i) => (
                          <tr key={i} className="hover:bg-amber-50/40">
                            <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600">
                              {new Date(r.date).toLocaleDateString()}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono font-bold text-amber-800">
                              <button
                                type="button"
                                onClick={() =>
                                  handleNavigateSafe('accounting', {
                                    subTab: 'sales',
                                    filter: r.returnVoucherNumber || r.returnNumber,
                                  })
                                }
                                className="hover:underline inline-flex items-center gap-1 text-amber-800 cursor-pointer"
                                title="Go to Return in Accounting"
                              >
                                <span>{r.returnVoucherNumber || r.returnNumber}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </button>
                            </td>
                            <td className="py-1.5 px-2.5 font-mono text-slate-600">
                              <button
                                type="button"
                                onClick={() =>
                                  handleNavigateSafe('accounting', {
                                    subTab: 'sales',
                                    filter: r.originalInvoiceNumber,
                                    billNumber: r.originalInvoiceNumber,
                                  })
                                }
                                className="hover:underline inline-flex items-center gap-1 text-blue-600 font-semibold cursor-pointer"
                                title="Go to Original Invoice in Accounting"
                              >
                                <span>{r.originalInvoiceNumber}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </button>
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-800 font-medium">
                              <button
                                type="button"
                                onClick={() =>
                                  handleNavigateSafe('accounting', {
                                    subTab: 'customers',
                                    filter: r.customerName,
                                  })
                                }
                                className="hover:underline hover:text-indigo-600 cursor-pointer"
                              >
                                {r.customerName}
                              </button>
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-700 font-semibold">
                              {r.processedBy || 'Staff'}
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-600 text-[11px]">
                              {r.branchName || 'Branch'}
                            </td>
                            <td className="py-1.5 px-2.5">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                  r.returnType === 'Return Voucher'
                                    ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                    : r.returnType === 'Exchange'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-rose-50 text-rose-800 border-rose-200'
                                }`}
                              >
                                {r.returnType || 'Refund'}
                              </span>
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono font-bold text-rose-700">
                              {r.quantity.toFixed(1)} {unitLabel}
                            </td>
                            <td className="py-1.5 px-2.5 text-right font-mono text-slate-800">
                              {currencySymbol}{r.refundAmount.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Vendor Returns (RTV) */}
              {fabricVendorReturns.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                    Supplier Returns / Defective RTV ({fabricVendorReturns.length} Records)
                  </div>
                  <table className="w-full text-left text-xs border-collapse border border-slate-100 rounded">
                    <thead>
                      <tr className="bg-slate-50 text-[10px] text-slate-500 font-bold border-b border-slate-200">
                        <th className="py-1.5 px-2.5">Date</th>
                        <th className="py-1.5 px-2.5">Debit Note #</th>
                        <th className="py-1.5 px-2.5">Supplier</th>
                        <th className="py-1.5 px-2.5 text-right">RTV Qty</th>
                        <th className="py-1.5 px-2.5">Reason</th>
                        <th className="py-1.5 px-2.5 text-right">Debit Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fabricVendorReturns.map((vr, i) => (
                        <tr key={i} className="hover:bg-slate-50/50">
                          <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600">
                            {new Date(vr.date).toLocaleDateString()}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono font-bold text-indigo-700">
                            <button
                              type="button"
                              onClick={() =>
                                handleNavigateSafe('vendors', {
                                  subTab: 'returns',
                                  billNumber: vr.debitNoteNumber,
                                  filter: vr.debitNoteNumber,
                                })
                              }
                              className="hover:underline inline-flex items-center gap-1 text-indigo-700 cursor-pointer"
                              title="Go to Debit Note in Vendor Returns"
                            >
                              <span>{vr.debitNoteNumber}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-700">
                            <button
                              type="button"
                              onClick={() =>
                                handleNavigateSafe('vendors', {
                                  subTab: 'suppliers',
                                  filter: vr.supplierName,
                                })
                              }
                              className="hover:underline hover:text-indigo-600 cursor-pointer"
                              title="Go to Supplier in Vendor Manager"
                            >
                              {vr.supplierName}
                            </button>
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono font-bold text-rose-700">
                            {vr.quantity.toFixed(1)} {unitLabel}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-500 text-[11px] capitalize">{vr.reason}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-800">
                            {currencySymbol}{vr.totalDebit.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* IMMUTABLE STOCK LEDGER TRACEABILITY & AVCO COST HISTORY */}
            {(() => {
              const branchId = operationalLocation?.id || locations[0]?.id || 'loc_main';
              const trace = explainSkuStock(fabric.id, branchId);
              const branchWhNodes = warehouseLocations.filter((w) => w.branchId === branchId);
              return (
                <div className="mt-4 pt-4 border-t border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                        Immutable Stock Movement Ledger &amp; AVCO Valuation ({operationalLocation?.name || branchId})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Reconciles why this SKU currently shows {trace.onHandQty.toFixed(2)} On-Hand units across warehouse locations
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                      trace.isReconciled ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}>
                      {trace.isReconciled ? 'LEDGER RECONCILED' : `MOVEMENT DELTA: ${(trace.onHandQty - trace.reconstructedQtyFromMovements).toFixed(2)}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
                    <div className="p-2 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] font-sans text-slate-500 uppercase">On Hand</div>
                      <div className="font-bold text-slate-900">{trace.onHandQty.toFixed(2)}</div>
                    </div>
                    <div className="p-2 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] font-sans text-slate-500 uppercase">Reserved</div>
                      <div className="font-bold text-amber-700">{trace.reservedQty.toFixed(2)}</div>
                    </div>
                    <div className="p-2 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] font-sans text-slate-500 uppercase">In Transit</div>
                      <div className="font-bold text-indigo-700">{trace.inTransitQty.toFixed(2)}</div>
                    </div>
                    <div className="p-2 bg-emerald-50 border border-emerald-200 rounded">
                      <div className="text-[10px] font-sans text-emerald-700 uppercase">Available to Sell</div>
                      <div className="font-bold text-emerald-800">{trace.availableQty.toFixed(2)}</div>
                    </div>
                    <div className="p-2 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-[10px] font-sans text-slate-500 uppercase">AVCO Unit Cost</div>
                      <div className="font-bold text-slate-900">{currencySymbol}{trace.avgUnitCost.toFixed(2)}</div>
                    </div>
                  </div>

                  {branchWhNodes.length > 0 && (
                    <div className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded border border-slate-200">
                      <span className="font-semibold text-slate-800">Warehouse Hierarchy Nodes: </span>
                      {branchWhNodes.slice(0, 4).map((n) => n.pathLabel).join(' • ')}
                    </div>
                  )}

                  {trace.movements.length > 0 && (
                    <div className="overflow-x-auto max-h-48 overflow-y-auto border border-slate-200 rounded">
                      <table className="w-full text-left text-[11px] font-mono">
                        <thead className="bg-slate-50 text-slate-600 uppercase border-b">
                          <tr>
                            <th className="px-2.5 py-1.5">Movement #</th>
                            <th className="px-2.5 py-1.5 font-sans">Type</th>
                            <th className="px-2.5 py-1.5 font-sans">Ref Doc</th>
                            <th className="px-2.5 py-1.5 text-right">Delta</th>
                            <th className="px-2.5 py-1.5 text-right">Bal After</th>
                            <th className="px-2.5 py-1.5 text-right">AVCO Rate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {trace.movements.slice(0, 15).map((m) => (
                            <tr key={m.id}>
                              <td className="px-2.5 py-1 text-indigo-700 font-bold">{m.movementNumber}</td>
                              <td className="px-2.5 py-1 font-sans capitalize">{m.movementType.replace(/_/g, ' ')}</td>
                              <td className="px-2.5 py-1 font-sans">{m.referenceNumber || m.referenceDocId}</td>
                              <td className={`px-2.5 py-1 text-right font-bold ${m.deltaQty >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                {m.deltaQty >= 0 ? `+${m.deltaQty.toFixed(2)}` : m.deltaQty.toFixed(2)}
                              </td>
                              <td className="px-2.5 py-1 text-right">{m.runningBalance.toFixed(2)}</td>
                              <td className="px-2.5 py-1 text-right">{currencySymbol}{m.unitCostAtEvent.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* SIGNATURE & AUDIT CERTIFICATION LINE FOR PRINTED PDF */}
          <div className="hidden print:block pt-8 border-t border-slate-300">
            <div className="grid grid-cols-2 gap-8 text-xs text-slate-600">
              <div>
                <p className="font-semibold text-slate-800">Prepared & Verified By:</p>
                <div className="mt-8 border-b border-slate-400 w-48"></div>
                <p className="text-[10px] text-slate-500 mt-1">Authorized Store Manager / Auditor</p>
              </div>
              <div className="text-right">
                <p className="font-semibold text-slate-800">Official Store Stamp / Seal:</p>
                <div className="mt-8 border-b border-slate-400 w-48 ml-auto"></div>
                <p className="text-[10px] text-slate-500 mt-1">{storeSettings?.businessName || 'RAZT Store'}</p>
              </div>
            </div>
          </div>

        </div>

        {/* MODAL FOOTER - Screen only */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between shrink-0 print:hidden">
          <div className="text-xs text-slate-500 flex items-center gap-1.5 font-mono">
            <Barcode className="w-4 h-4 text-slate-400" />
            <span>Barcode: {fabric.barcode || fabric.code}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadDossier}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Download printable HTML/PDF file to disk"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Save File</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Direct print via browser printer dialog"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Dossier</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-colors"
            >
              Close
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
