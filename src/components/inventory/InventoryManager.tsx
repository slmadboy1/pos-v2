import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, ProductVariant, UnitOfMeasure } from '../../types';
import { BulkCsvManager } from './BulkCsvManager';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { safeImageSrc } from '../../utils/imageUtils';
import { requestPrintPreview } from '../../utils/printReceipt';
import { generateInventoryStockSheetHtml } from '../../utils/printDocumentGenerators';
import {
  getFabricBranchStock,
  getFabricTotalStock,
  getProductExpiryStatus,
  normalizeProductDateInput,
  recomputeFabricStockFromVariants,
} from '../../utils/productInventoryUtils';
import { detectBelowCostProductPricing, FraudScanReport } from '../../utils/returnPriceUtils';
import {
  UnitConverterModal,
  BoltSettlementModal,
  InterBranchStockModal,
} from '../common/TextileToolsModals';
import {
  Layers,
  Search,
  Plus,
  ArrowRightLeft,
  Filter,
  CheckCircle,
  Clock,
  AlertTriangle,
  AlertCircle,
  X,
  Boxes,
  MapPin,
  TrendingUp,
  Tag,
  DollarSign,
  PackageCheck,
  Building2,
  Factory,
  CreditCard,
  Receipt,
  RotateCcw,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Percent,
  Sparkles,
  FileSpreadsheet,
  Barcode,
  Edit2,
  Trash2,
  Globe,
  Plane,
  Calculator,
  ArrowRight,
  Printer,
  Scissors,
  Shirt,
  ListPlus,
  CheckCheck,
  CheckCircle2,
  Eye,
  Check,
  Edit,
  Image as ImageIcon,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { EditFabricModal } from './EditFabricModal';
import { ProductImageUploader } from './ProductImageUploader';
import { ProductDetailAuditModal } from './ProductDetailAuditModal';
import { BulkImageManagerModal } from './BulkImageManagerModal';

interface StagedProductItem {
  id: string;
  fabricPayload: Omit<FabricItem, 'id'>;
  supplierBilling?: {
    recordInAccount: boolean;
    paymentStatus: 'credit' | 'paid';
    paymentMethod: 'cash' | 'bank_transfer' | 'cheque';
    totalCost: number;
    billRef: string;
    notes?: string;
  };
  totalUnits: number;
  totalCost: number;
}

interface InventoryManagerProps {
  onOpenBarcodePrinter?: (fabricId?: string) => void;
}

export const InventoryManager: React.FC<InventoryManagerProps> = ({ onOpenBarcodePrinter }) => {
  const {
    locations,
    currentLocation,
    operationalLocation,
    isGlobalLocation,
    fabrics,
    addFabric,
    bulkAddFabrics,
    updateFabric,
    deleteFabric,
    stockTransfers,
    createStockTransfer,
    receiveStockTransfer,
    suppliers,
    storeSettings,
    addActivityLog,
    currentUserId,
    currentUser,
    checkPermission,
    checkModuleFeature,
    getRegisterBalance,
    navigationTarget,
    clearNavigationTarget,
    runInventoryFraudScan,
    navigateTo,
  } = useApp();

  const currencySymbol = getCurrencySymbol(storeSettings);
  const canSeeCostPrice =
    currentUser?.role === 'super_admin' ||
    Boolean(storeSettings?.showCostPriceToCashiers) ||
    checkPermission('canViewCostPrices') ||
    checkModuleFeature('inventory', 'view_cost');

  const [activeSubTab, setActiveSubTab] = useState<'matrix' | 'transfers' | 'bulk_csv'>('matrix');

  // Product Edit & Delete States
  const [editingFabric, setEditingFabric] = useState<FabricItem | null>(null);
  const [auditFabric, setAuditFabric] = useState<FabricItem | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [fabricToDelete, setFabricToDelete] = useState<FabricItem | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showBulkImageModal, setShowBulkImageModal] = useState(false);
  const [showUnitConverter, setShowUnitConverter] = useState(false);
  const [settlementFabric, setSettlementFabric] = useState<FabricItem | null>(null);
  const [interBranchFabric, setInterBranchFabric] = useState<FabricItem | null>(null);
  const [fraudScanReport, setFraudScanReport] = useState<FraudScanReport | null>(null);
  const [showFraudScanModal, setShowFraudScanModal] = useState(false);

  const handleRunFraudScan = () => {
    const report = runInventoryFraudScan();
    setFraudScanReport(report);
    setShowFraudScanModal(true);
    if (report.flaggedCount > 0) {
      showInventoryToast(
        `🚨 Fraud Scan: ${report.flaggedCount} suspicious return / stock anomaly flagged & alerted on Dashboard!`
      );
    } else {
      showInventoryToast(
        `✓ Fraud Scan clean: All ${report.scannedProductsCount} products passed return & arrival checks.`
      );
    }
  };

  const handleSettlementComplete = (fabricId: string, meters: number, reason: string, costValue: number) => {
    const target = fabrics.find((f) => f.id === fabricId);
    if (!target) return;
    const locId = currentLocation?.id || locations[0]?.id || 'loc_main';
    const locName = currentLocation?.name || 'Main Location';
    const currentQty = target.stockByLocation[locId] || 0;
    const updatedStock = {
      ...target.stockByLocation,
      [locId]: Math.max(0, Number((currentQty - meters).toFixed(2))),
    };
    updateFabric(fabricId, {
      ...target,
      stockByLocation: updatedStock,
      wastageMetersTotal: Number(((target.wastageMetersTotal || 0) + meters).toFixed(2)),
    });
    addActivityLog({
      actionType: 'inventory_edited',
      summary: `Bolt Settlement / Wastage loss: ${meters}m written off for ${target.name}`,
      details: `Reason: ${reason}. Location: ${locName}. P&L Cost Write-off: ${getCurrencySymbol(storeSettings)}${costValue.toFixed(2)}`,
      referenceId: target.code,
      operatorId: currentUserId,
      operatorName: currentUser.name,
      locationId: locId,
      isEditedAction: true,
    });
  };

  const handleOpenEdit = (fabric: FabricItem) => {
    setEditingFabric(fabric);
    setShowEditModal(true);
  };

  const handleOpenDelete = (fabric: FabricItem) => {
    setFabricToDelete(fabric);
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = () => {
    if (fabricToDelete) {
      deleteFabric(fabricToDelete.id);
      setFabricToDelete(null);
      setShowDeleteConfirm(false);
    }
  };

  const handleSaveEditedFabric = (updated: FabricItem) => {
    const existing = fabrics.find((f) => f.id === updated.id);
    updateFabric(updated.id, updated);
    if (existing) {
      const prevTotal = getFabricTotalStock(existing);
      const nextTotal = getFabricTotalStock(updated);
      const diff = Number((nextTotal - prevTotal).toFixed(2));
      if (Math.abs(diff) > 0.0001) {
        const unitLabel = updated.unit === 'pieces' ? 'pcs' : 'm';
        showInventoryToast(
          `${updated.name}: Stock ${diff > 0 ? 'increased' : 'decreased'} (${diff > 0 ? '+' : ''}${diff}${unitLabel}) — Dashboard alert dispatched.`
        );
      }
    }
    setShowEditModal(false);
    setEditingFabric(null);
  };

  // Inline Stock Edit State for Location Control
  const [editingStockCell, setEditingStockCell] = useState<{ fabricId: string; locationId: string } | null>(null);
  const [inlineStockValue, setInlineStockValue] = useState<string>('');

  const handleQuickStockAdjust = (fabric: FabricItem, locationId: string, delta: number) => {
    const currentVal = Number(fabric.stockByLocation[locationId] || 0);
    const newVal = Math.max(0, parseFloat((currentVal + delta).toFixed(2)));
    const actualDelta = Number((newVal - currentVal).toFixed(2));
    const updatedStock = {
      ...fabric.stockByLocation,
      [locationId]: newVal,
    };
    updateFabric(fabric.id, {
      stockByLocation: updatedStock,
    });
    if (Math.abs(actualDelta) > 0.0001) {
      const unitLabel = fabric.unit === 'pieces' ? 'pcs' : 'm';
      showInventoryToast(
        `${fabric.name}: Stock ${actualDelta > 0 ? 'increased' : 'decreased'} (${actualDelta > 0 ? '+' : ''}${actualDelta}${unitLabel}) — Dashboard alert dispatched.`
      );
    }
  };

  const handleSaveInlineStock = (fabric: FabricItem, locationId: string, value: number) => {
    const currentVal = Number(fabric.stockByLocation[locationId] || 0);
    const newVal = Math.max(0, parseFloat(Number(value || 0).toFixed(2)));
    const actualDelta = Number((newVal - currentVal).toFixed(2));
    const updatedStock = {
      ...fabric.stockByLocation,
      [locationId]: newVal,
    };
    updateFabric(fabric.id, {
      stockByLocation: updatedStock,
    });
    if (Math.abs(actualDelta) > 0.0001) {
      const unitLabel = fabric.unit === 'pieces' ? 'pcs' : 'm';
      showInventoryToast(
        `${fabric.name}: Stock ${actualDelta > 0 ? 'increased' : 'decreased'} (${actualDelta > 0 ? '+' : ''}${actualDelta}${unitLabel}) — Dashboard alert dispatched.`
      );
    }
    setEditingStockCell(null);
  };

  // Comprehensive Filter States
  const visibleLocations = useMemo(() => {
    if (isGlobalLocation) return locations;
    const matched = locations.filter((l) => l.id === operationalLocation.id);
    return matched.length > 0 ? matched : [operationalLocation];
  }, [isGlobalLocation, locations, operationalLocation]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState<string>('All'); // 'All' | 'own_production' | 'all_suppliers' | supplierId
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedWeave, setSelectedWeave] = useState<string>('All');
  const [selectedLocation, setSelectedLocation] = useState<string>(() => (isGlobalLocation ? 'All' : operationalLocation.id)); // 'All' | locationId
  const [locationInStockOnly, setLocationInStockOnly] = useState<boolean>(false);
  const [stockStatusFilter, setStockStatusFilter] = useState<string>('All'); // 'All' | 'in_stock' | 'low_stock' | 'out_of_stock' | 'surplus'
  const [taxSlabFilter, setTaxSlabFilter] = useState<string>('All'); // 'All' | '5' | '12' | '18'
  const [selectedWidth, setSelectedWidth] = useState<string>('All'); // 'All' | '32' | '44' | '46' | '48' | '54' | '58'
  const [selectedColor, setSelectedColor] = useState<string>('All');
  const [sortBy, setSortBy] = useState<string>('stock_desc');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);
  const [matrixPage, setMatrixPage] = useState<number>(1);
  const [matrixPageSize, setMatrixPageSize] = useState<number>(50);

  useEffect(() => {
    setSelectedLocation(isGlobalLocation ? 'All' : operationalLocation.id);
  }, [isGlobalLocation, operationalLocation.id]);

  useEffect(() => {
    if (navigationTarget?.tab === 'inventory') {
      if (navigationTarget.subTab === 'transfers' || navigationTarget.subTab === 'bulk_csv' || navigationTarget.subTab === 'matrix') {
        setActiveSubTab(navigationTarget.subTab);
      } else {
        setActiveSubTab('matrix');
      }
      if (navigationTarget.filter === 'low_stock') {
        setStockStatusFilter('low_stock');
      }
      if (navigationTarget.id) {
        const matched = fabrics.find((f) => f.id === navigationTarget.id);
        if (matched) {
          setSearchQuery(matched.code || matched.barcode || matched.name);
        }
      } else if (navigationTarget.filter && navigationTarget.filter !== 'low_stock') {
        setSearchQuery(navigationTarget.filter);
      }
      setMatrixPage(1);
      clearNavigationTarget();
    }
  }, [navigationTarget, fabrics, clearNavigationTarget]);

  // Modals
  const [showAddFabricModal, setShowAddFabricModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);

  // Transfer Form State
  const [transferFromLoc, setTransferFromLoc] = useState<string>('loc_warehouse');
  const [transferToLoc, setTransferToLoc] = useState<string>(() => operationalLocation?.id || locations[0]?.id || 'loc_main');
  const [transferFabricId, setTransferFabricId] = useState<string>(fabrics[0]?.id || '');
  const [transferMeters, setTransferMeters] = useState<number>(20);
  const [transferNotes, setTransferNotes] = useState<string>('');
  const [transferError, setTransferError] = useState<string | null>(null);

  // Add Fabric Form State with Vendor / In-House Sourcing
  const [productTypeFilter, setProductTypeFilter] = useState<'all' | 'yards' | 'ready_made'>('all');
  const [stagedProducts, setStagedProducts] = useState<StagedProductItem[]>([]);
  const [lastSequenceBarcode, setLastSequenceBarcode] = useState<string>('');
  const [manualBatchBillRef, setManualBatchBillRef] = useState<string>(() => `PB-MAN-${Date.now().toString().slice(-5)}`);
  const [inventoryToast, setInventoryToast] = useState<string | null>(null);
  const [addFabricError, setAddFabricError] = useState<string | null>(null);

  const showInventoryToast = (msg: string) => {
    setInventoryToast(msg);
    setTimeout(() => setInventoryToast(null), 3500);
  };

  const [newFabric, setNewFabric] = useState<{
    code: string;
    barcode: string;
    name: string;
    productType: 'yards' | 'ready_made';
    category: FabricItem['category'];
    weave: FabricItem['weave'];
    color: string;
    colorHex: string;
    size: string;
    allowSingleBarcodeMultiVariant: boolean;
    variants: ProductVariant[];
    widthInches: number;
    gsm: number;
    rollId: string;
    batchNumber: string;
    unit: UnitOfMeasure;
    costPrice: number;
    retailPrice: number;
    wholesalePrice: number;
    minWholesaleQty: number;
    taxRatePercent: number;
    hsnCode: string;
    featuredImage: string;
    description: string;
    stock: Record<string, number>;
    // Sourcing fields
    sourceType: 'supplier' | 'own';
    supplierId: string;
    purchaseBillRef: string;
    recordInSupplierAccount: boolean;
    paymentStatus: 'credit' | 'paid';
    paymentMethod: 'cash' | 'bank_transfer' | 'cheque';
    loomNumber: string;
    sourcingNotes: string;
    mfdDate: string;
    expiryDate: string;
  }>({
    code: '',
    barcode: '',
    name: '',
    productType: 'yards',
    category: 'Silk',
    weave: 'Jacquard',
    color: '',
    colorHex: '#991B1B',
    size: '',
    allowSingleBarcodeMultiVariant: false,
    variants: [],
    widthInches: 44,
    gsm: 120,
    rollId: 'R-',
    batchNumber: 'BT-2026-',
    unit: 'yards',
    costPrice: 0,
    retailPrice: 0,
    wholesalePrice: 0,
    minWholesaleQty: 1,
    taxRatePercent: 12,
    hsnCode: '',
    featuredImage: 'https://images.unsplash.com/photo-1607344645866-009c320c5ab8?w=800&auto=format&fit=crop&q=80',
    description: '',
    stock: {},
    sourceType: 'supplier',
    supplierId: suppliers[0]?.id || '',
    purchaseBillRef: '',
    recordInSupplierAccount: true,
    paymentStatus: 'credit',
    paymentMethod: 'bank_transfer',
    loomNumber: '',
    sourcingNotes: '',
    mfdDate: '',
    expiryDate: '',
  });

  const [variantDraft, setVariantDraft] = useState<{
    color: string;
    colorHex: string;
    size: string;
    sku: string;
    retailPrice: string;
    costPrice: string;
    wholesalePrice: string;
    qty: string;
  }>({
    color: '',
    colorHex: '#4F46E5',
    size: '',
    sku: '',
    retailPrice: '',
    costPrice: '',
    wholesalePrice: '',
    qty: '10',
  });

  // Dynamic Location Inwarding Controls (Single Branch vs Multi-Branch Breakdown)
  const [stockAllocationMode, setStockAllocationMode] = useState<'single' | 'breakdown'>('single');
  const [selectedInwardLocId, setSelectedInwardLocId] = useState<string>(() => currentLocation?.id || locations[0]?.id || 'loc_main');

  // Overseas / Import Product Currency & Landed Cost Converter (Requirement 8a)
  const [isOverseasProduct, setIsOverseasProduct] = useState(false);
  const [foreignCurrency, setForeignCurrency] = useState('USD');
  const [customForeignCurrency, setCustomForeignCurrency] = useState('');
  const [foreignBasePrice, setForeignBasePrice] = useState<number>(10);
  const [exchangeRate, setExchangeRate] = useState<number>(310.0);
  const [taxVatPercent, setTaxVatPercent] = useState<number>(18.0);
  const [customsDutyPercent, setCustomsDutyPercent] = useState<number>(5.0);
  const [destinationCurrency, setDestinationCurrency] = useState(storeSettings?.currencyCode || 'USD');
  const [customDestCurrency, setCustomDestCurrency] = useState('');

  const effectiveForeignCurrency = foreignCurrency === 'OTHER' ? customForeignCurrency.toUpperCase() || 'FCY' : foreignCurrency;
  const effectiveDestCurrency = destinationCurrency === 'OTHER' ? customDestCurrency.toUpperCase() || 'SLR' : destinationCurrency;

  const overseasBaseInDest = foreignBasePrice * exchangeRate;
  const overseasTaxAmount = overseasBaseInDest * ((taxVatPercent + customsDutyPercent) / 100);
  const overseasLandedUnitCost = Math.round((overseasBaseInDest + overseasTaxAmount) * 100) / 100;

  // Dynamic attribute options gathered strictly from master category settings
  const availableCategories = useMemo(() => {
    const list = storeSettings?.customCategories && storeSettings.customCategories.length > 0
      ? storeSettings.customCategories
      : ['Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Chiffon', 'Georgette', 'Denim', 'Velvet'];
    return ['All', ...list];
  }, [storeSettings?.customCategories]);

  const availableWeaves = useMemo(() => {
    const set = new Set<string>();
    if (storeSettings?.customWeaveTypes && storeSettings.customWeaveTypes.length > 0) {
      storeSettings.customWeaveTypes.forEach((w) => set.add(w));
    }
    fabrics.forEach((f) => {
      if (f.weave) set.add(f.weave);
    });
    return ['All', ...Array.from(set).sort()];
  }, [fabrics, storeSettings?.customWeaveTypes]);

  const availableColors = useMemo(() => {
    const set = new Set<string>();
    fabrics.forEach((f) => {
      if (f.color) set.add(f.color);
    });
    return ['All', ...Array.from(set).sort()];
  }, [fabrics]);

  const availableWidths = useMemo(() => {
    const set = new Set<number>();
    fabrics.forEach((f) => {
      if (f.widthInches) set.add(f.widthInches);
    });
    return ['All', ...Array.from(set).sort((a, b) => a - b).map(String)];
  }, [fabrics]);

  // Product counts by supplier
  const supplierCounts = useMemo(() => {
    const counts: Record<string, number> = {
      in_house: 0,
      external: 0,
    };
    fabrics.forEach((f) => {
      const isOwn = f.sourceType === 'own' || f.sourceType === 'own_production' || !f.supplierId;
      if (isOwn) {
        counts.in_house++;
      } else {
        counts.external++;
        if (f.supplierId) {
          counts[f.supplierId] = (counts[f.supplierId] || 0) + 1;
        }
      }
    });
    return counts;
  }, [fabrics]);

  const isFiltered = useMemo(() => {
    return (
      searchQuery.trim() !== '' ||
      selectedSupplier !== 'All' ||
      selectedCategory !== 'All' ||
      selectedWeave !== 'All' ||
      selectedLocation !== 'All' ||
      locationInStockOnly ||
      stockStatusFilter !== 'All' ||
      taxSlabFilter !== 'All' ||
      selectedWidth !== 'All' ||
      selectedColor !== 'All' ||
      sortBy !== 'stock_desc'
    );
  }, [
    searchQuery,
    selectedSupplier,
    selectedCategory,
    selectedWeave,
    selectedLocation,
    locationInStockOnly,
    stockStatusFilter,
    taxSlabFilter,
    selectedWidth,
    selectedColor,
    sortBy,
  ]);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim()) count++;
    if (selectedSupplier !== 'All') count++;
    if (selectedCategory !== 'All') count++;
    if (selectedWeave !== 'All') count++;
    if (selectedLocation !== 'All') count++;
    if (locationInStockOnly) count++;
    if (stockStatusFilter !== 'All') count++;
    if (taxSlabFilter !== 'All') count++;
    if (selectedWidth !== 'All') count++;
    if (selectedColor !== 'All') count++;
    if (sortBy !== 'stock_desc') count++;
    return count;
  }, [
    searchQuery,
    selectedSupplier,
    selectedCategory,
    selectedWeave,
    selectedLocation,
    locationInStockOnly,
    stockStatusFilter,
    taxSlabFilter,
    selectedWidth,
    selectedColor,
    sortBy,
  ]);

  const extraFiltersActiveCount = useMemo(() => {
    let count = 0;
    if (selectedWeave !== 'All') count++;
    if (taxSlabFilter !== 'All') count++;
    if (selectedWidth !== 'All') count++;
    if (selectedColor !== 'All') count++;
    if (sortBy !== 'stock_desc') count++;
    if (locationInStockOnly) count++;
    return count;
  }, [selectedWeave, taxSlabFilter, selectedWidth, selectedColor, sortBy, locationInStockOnly]);

  // Filtered fabrics logic across all possible options
  const filteredFabrics = useMemo(() => {
    return fabrics
      .filter((fabric) => {
        // 1. Text Search Query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matches =
            (fabric.name && fabric.name.toLowerCase().includes(q)) ||
            (fabric.code && fabric.code.toLowerCase().includes(q)) ||
            (fabric.rollId && fabric.rollId.toLowerCase().includes(q)) ||
            (fabric.batchNumber && fabric.batchNumber.toLowerCase().includes(q)) ||
            (fabric.barcode && fabric.barcode.toLowerCase().includes(q)) ||
            (fabric.hsnCode && fabric.hsnCode.toLowerCase().includes(q)) ||
            (fabric.color && fabric.color.toLowerCase().includes(q)) ||
            (fabric.category && fabric.category.toLowerCase().includes(q)) ||
            (fabric.weave && fabric.weave.toLowerCase().includes(q)) ||
            (fabric.supplierName && fabric.supplierName.toLowerCase().includes(q)) ||
            (fabric.purchaseBillRef && fabric.purchaseBillRef.toLowerCase().includes(q)) ||
            (fabric.loomNumber && fabric.loomNumber.toLowerCase().includes(q)) ||
            (fabric.mfdDate && fabric.mfdDate.toLowerCase().includes(q)) ||
            (fabric.expiryDate && fabric.expiryDate.toLowerCase().includes(q));
          if (!matches) return false;
        }

        // 2. Supplier / Sourcing Filter
        if (selectedSupplier !== 'All') {
          if (selectedSupplier === 'own_production') {
            const isOwn = fabric.sourceType === 'own' || fabric.sourceType === 'own_production' || !fabric.supplierId;
            if (!isOwn) return false;
          } else if (selectedSupplier === 'all_suppliers') {
            const isExternal = fabric.sourceType === 'supplier' || Boolean(fabric.supplierId);
            if (!isExternal) return false;
          } else {
            // Filter by specific supplier ID or name
            const matchesId = fabric.supplierId === selectedSupplier;
            const targetSupplier = suppliers.find((s) => s.id === selectedSupplier);
            const matchesName = Boolean(targetSupplier?.name && fabric.supplierName && fabric.supplierName.toLowerCase().includes(targetSupplier.name.toLowerCase()));
            if (!matchesId && !matchesName) return false;
          }
        }

        // 3. Category Filter
        if (selectedCategory !== 'All' && fabric.category !== selectedCategory) {
          return false;
        }

        // 4. Weave Filter
        if (selectedWeave !== 'All' && fabric.weave !== selectedWeave) {
          return false;
        }

        // 5. Tax Slab Filter
        if (taxSlabFilter !== 'All' && fabric.taxRatePercent.toString() !== taxSlabFilter) {
          return false;
        }

        // 6. Width Filter
        if (selectedWidth !== 'All' && fabric.widthInches.toString() !== selectedWidth) {
          return false;
        }

        // 7. Color Filter
        if (selectedColor !== 'All' && fabric.color !== selectedColor) {
          return false;
        }

        // 8. Location & Branch Availability
        const totalQty = getFabricTotalStock(fabric, locations);
        const locStock = selectedLocation !== 'All' ? getFabricBranchStock(fabric, selectedLocation) : totalQty;

        if (selectedLocation !== 'All' && locationInStockOnly && locStock <= 0) {
          return false;
        }

        // 9. Stock & Expiry Status Filter
        if (stockStatusFilter === 'in_stock' && locStock <= 0) return false;
        if (stockStatusFilter === 'low_stock' && (locStock <= 0 || locStock >= 25)) return false;
        if (stockStatusFilter === 'out_of_stock' && locStock > 0) return false;
        if (stockStatusFilter === 'surplus' && locStock < 200) return false;
        if (stockStatusFilter === 'expiring_soon') {
          const expStatus = getProductExpiryStatus(
            fabric.expiryDate,
            storeSettings.alertSettings?.expiryLookaheadDays ?? 30
          ).status;
          if (expStatus !== 'expiring_soon' && expStatus !== 'expired') return false;
        }
        if (stockStatusFilter === 'expired') {
          const expStatus = getProductExpiryStatus(
            fabric.expiryDate,
            storeSettings.alertSettings?.expiryLookaheadDays ?? 30
          ).status;
          if (expStatus !== 'expired') return false;
        }

        return true;
      })
      .sort((a, b) => {
        const getQty = (f: FabricItem) => {
          if (selectedLocation !== 'All') return getFabricBranchStock(f, selectedLocation);
          return getFabricTotalStock(f, locations);
        };

        const qtyA = getQty(a);
        const qtyB = getQty(b);

        switch (sortBy) {
          case 'stock_desc':
            return qtyB - qtyA;
          case 'stock_asc':
            return qtyA - qtyB;
          case 'cost_val_desc':
            return qtyB * (Number(b.costPrice) || 0) - qtyA * (Number(a.costPrice) || 0);
          case 'retail_val_desc':
            return qtyB * (Number(b.retailPrice) || 0) - qtyA * (Number(a.retailPrice) || 0);
          case 'name_asc':
            return a.name.localeCompare(b.name);
          case 'cost_price_desc':
            return (Number(b.costPrice) || 0) - (Number(a.costPrice) || 0);
          case 'retail_price_desc':
            return (Number(b.retailPrice) || 0) - (Number(a.retailPrice) || 0);
          default:
            return 0;
        }
      });
  }, [
    fabrics,
    locations,
    searchQuery,
    selectedSupplier,
    selectedCategory,
    selectedWeave,
    taxSlabFilter,
    selectedWidth,
    selectedColor,
    selectedLocation,
    locationInStockOnly,
    stockStatusFilter,
    sortBy,
    suppliers,
  ]);

  const totalMatrixPages = Math.max(1, Math.ceil(filteredFabrics.length / matrixPageSize));
  const safeMatrixPage = Math.min(matrixPage, totalMatrixPages);
  const paginatedFabrics = useMemo(() => {
    const start = (safeMatrixPage - 1) * matrixPageSize;
    return filteredFabrics.slice(start, start + matrixPageSize);
  }, [filteredFabrics, safeMatrixPage, matrixPageSize]);

  useEffect(() => {
    setMatrixPage(1);
  }, [
    searchQuery,
    selectedSupplier,
    selectedCategory,
    selectedWeave,
    taxSlabFilter,
    selectedWidth,
    selectedColor,
    selectedLocation,
    locationInStockOnly,
    stockStatusFilter,
    sortBy,
    matrixPageSize,
  ]);

  useEffect(() => {
    if (matrixPage > totalMatrixPages) {
      setMatrixPage(totalMatrixPages);
    }
  }, [matrixPage, totalMatrixPages]);

  // Overall grand total stock valuations (scoped to active branch unless Global view)
  const grandTotalValuations = useMemo(() => {
    let totalMeters = 0;
    let totalCostValuation = 0;
    let totalRetailValuation = 0;
    let totalWholesaleValuation = 0;

    fabrics.forEach((f) => {
      const qty = isGlobalLocation
        ? getFabricTotalStock(f, locations)
        : getFabricBranchStock(f, operationalLocation.id);
      totalMeters += qty;
      totalCostValuation += qty * (Number(f.costPrice) || 0);
      totalRetailValuation += qty * (Number(f.retailPrice) || 0);
      totalWholesaleValuation += qty * (Number(f.wholesalePrice) || 0);
    });

    return {
      totalMeters: parseFloat(totalMeters.toFixed(1)),
      totalCostValuation: parseFloat(totalCostValuation.toFixed(2)),
      totalRetailValuation: parseFloat(totalRetailValuation.toFixed(2)),
      totalWholesaleValuation: parseFloat(totalWholesaleValuation.toFixed(2)),
      productsCount: fabrics.length,
    };
  }, [fabrics, locations, isGlobalLocation, operationalLocation.id]);

  // Filtered stock valuations (strictly for filtered products and optional location)
  const filteredValuations = useMemo(() => {
    let totalMeters = 0;
    let totalCostValuation = 0;
    let totalRetailValuation = 0;
    let totalWholesaleValuation = 0;

    let locationMeters = 0;
    let locationCostValuation = 0;
    let locationRetailValuation = 0;

    filteredFabrics.forEach((f) => {
      const fabricGlobalMeters = getFabricTotalStock(f, locations);
      const costP = Number(f.costPrice) || 0;
      const retP = Number(f.retailPrice) || 0;
      const wsP = Number(f.wholesalePrice) || 0;

      totalMeters += fabricGlobalMeters;
      totalCostValuation += fabricGlobalMeters * costP;
      totalRetailValuation += fabricGlobalMeters * retP;
      totalWholesaleValuation += fabricGlobalMeters * wsP;

      // Location specific if location filter is active
      if (selectedLocation !== 'All') {
        const locQty = getFabricBranchStock(f, selectedLocation);
        locationMeters += locQty;
        locationCostValuation += locQty * costP;
        locationRetailValuation += locQty * retP;
      }
    });

    const isLocationSpecific = selectedLocation !== 'All';
    const effectiveMeters = isLocationSpecific ? locationMeters : totalMeters;
    const effectiveCostValuation = isLocationSpecific ? locationCostValuation : totalCostValuation;
    const effectiveRetailValuation = isLocationSpecific ? locationRetailValuation : totalRetailValuation;

    const potentialMargin = effectiveRetailValuation > 0
      ? ((effectiveRetailValuation - effectiveCostValuation) / effectiveRetailValuation) * 100
      : 0;

    return {
      totalMeters: parseFloat(totalMeters.toFixed(1)),
      totalCostValuation: parseFloat(totalCostValuation.toFixed(2)),
      totalRetailValuation: parseFloat(totalRetailValuation.toFixed(2)),
      totalWholesaleValuation: parseFloat(totalWholesaleValuation.toFixed(2)),
      locationMeters: parseFloat(locationMeters.toFixed(1)),
      locationCostValuation: parseFloat(locationCostValuation.toFixed(2)),
      locationRetailValuation: parseFloat(locationRetailValuation.toFixed(2)),
      effectiveMeters: parseFloat(effectiveMeters.toFixed(1)),
      effectiveCostValuation: parseFloat(effectiveCostValuation.toFixed(2)),
      effectiveRetailValuation: parseFloat(effectiveRetailValuation.toFixed(2)),
      potentialMarginPercent: parseFloat(potentialMargin.toFixed(1)),
      productsCount: filteredFabrics.length,
      shareOfTotalCostPercent: grandTotalValuations.totalCostValuation > 0
        ? parseFloat(((effectiveCostValuation / grandTotalValuations.totalCostValuation) * 100).toFixed(1))
        : 0,
    };
  }, [filteredFabrics, locations, selectedLocation, grandTotalValuations.totalCostValuation]);

  // Backward compatibility alias
  const valuations = filteredValuations;

  // Sum of meters for each location across filtered fabrics (for table footer)
  const locationMetersSum = useMemo(() => {
    const map: Record<string, number> = {};
    locations.forEach((loc) => {
      map[loc.id] = 0;
    });
    filteredFabrics.forEach((f) => {
      locations.forEach((loc) => {
        map[loc.id] += getFabricBranchStock(f, loc.id);
      });
    });
    return map;
  }, [filteredFabrics, locations]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedSupplier('All');
    setSelectedCategory('All');
    setSelectedWeave('All');
    setSelectedLocation(isGlobalLocation ? 'All' : operationalLocation.id);
    setLocationInStockOnly(false);
    setStockStatusFilter('All');
    setTaxSlabFilter('All');
    setSelectedWidth('All');
    setSelectedColor('All');
    setSortBy('stock_desc');
  };

  const filterSummaryDescription = useMemo(() => {
    const parts: string[] = [];
    if (selectedSupplier !== 'All') {
      if (selectedSupplier === 'own_production') parts.push('Origin: In-House Looms');
      else if (selectedSupplier === 'all_suppliers') parts.push('Origin: All External Mills');
      else {
        const s = suppliers.find((sup) => sup.id === selectedSupplier);
        parts.push(`Supplier: ${s?.name || selectedSupplier}`);
      }
    }
    if (selectedCategory !== 'All') parts.push(`Category: ${selectedCategory}`);
    if (selectedLocation !== 'All') {
      const loc = locations.find((l) => l.id === selectedLocation);
      parts.push(`Branch: ${loc?.code || selectedLocation}`);
    }
    if (selectedWeave !== 'All') parts.push(`Weave: ${selectedWeave}`);
    if (stockStatusFilter !== 'All') parts.push(`Stock: ${stockStatusFilter.replace('_', ' ')}`);
    if (taxSlabFilter !== 'All') parts.push(`Tax: ${taxSlabFilter}%`);
    if (selectedWidth !== 'All') parts.push(`Width: ${selectedWidth}"`);
    if (selectedColor !== 'All') parts.push(`Color: ${selectedColor}`);
    if (searchQuery.trim()) parts.push(`Search: "${searchQuery.trim()}"`);

    return parts.length > 0 ? parts.join(' • ') : 'All Inventory Fabrics';
  }, [
    selectedSupplier,
    selectedCategory,
    selectedLocation,
    selectedWeave,
    stockStatusFilter,
    taxSlabFilter,
    selectedWidth,
    selectedColor,
    searchQuery,
    suppliers,
    locations,
  ]);

  // Handle Transfer Dispatch
  const handleDispatchTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    setTransferError(null);
    if (transferFromLoc === transferToLoc) {
      setTransferError('Source and destination branches cannot be the same.');
      return;
    }

    const fabric = fabrics.find((f) => f.id === transferFabricId);
    if (!fabric) return;

    const sourceStock = fabric.stockByLocation[transferFromLoc] || 0;
    if (transferMeters > sourceStock) {
      setTransferError(`Cannot transfer ${transferMeters}m. Available stock at source is only ${sourceStock}m.`);
      return;
    }

    createStockTransfer(
      transferFromLoc,
      transferToLoc,
      [
        {
          fabricId: fabric.id,
          fabricName: fabric.name,
          quantity: transferMeters,
          unit: fabric.unit,
        },
      ],
      transferNotes
    );

    setShowTransferModal(false);
    setTransferNotes('');
    setActiveSubTab('transfers');
  };

  // Helper to generate next barcode in sequence or random 12-digit code
  const getNextSequentialBarcode = (currentVal?: string): string => {
    const seed = (currentVal || newFabric.barcode || lastSequenceBarcode || '').trim();
    const numMatch = seed.match(/^(.*?)(\d+)$/);
    if (numMatch) {
      const prefix = numMatch[1];
      const digits = numMatch[2];
      try {
        const nextVal = (BigInt(digits) + 1n).toString().padStart(digits.length, '0');
        return `${prefix}${nextVal}`;
      } catch {
        const nextVal = (parseInt(digits, 10) + 1).toString().padStart(digits.length, '0');
        return `${prefix}${nextVal}`;
      }
    }
    // If no digits or empty, generate a random 12-digit barcode with '890' prefix
    return '890' + Math.floor(100000000 + Math.random() * 900000000).toString();
  };

  const handleSetAutoBarcode = () => {
    const nextCode = getNextSequentialBarcode(newFabric.barcode);
    setNewFabric((prev) => ({ ...prev, barcode: nextCode }));
  };

  const handleSetRandomBarcode = () => {
    const rand = '890' + Math.floor(100000000 + Math.random() * 900000000).toString();
    setNewFabric((prev) => ({ ...prev, barcode: rand }));
  };

  const buildCurrentFabricPayload = () => {
    const finalBarcode = (newFabric.barcode?.trim() || getNextSequentialBarcode()).trim();
    const finalCode = (newFabric.code?.trim() || finalBarcode || ('SKU-' + Date.now().toString().slice(-6)));
    const hasVariants = Boolean(newFabric.allowSingleBarcodeMultiVariant && newFabric.variants.length > 0);
    const effectiveStockByLocation = hasVariants
      ? recomputeFabricStockFromVariants(newFabric.variants, locations)
      : newFabric.stock;
    const totalUnits = (Object.values(effectiveStockByLocation) as number[]).reduce((a: number, b: number) => a + (Number(b) || 0), 0);
    const totalCost = Number((newFabric.costPrice * totalUnits).toFixed(2));
    const matchedSupplier = suppliers.find((s) => s.id === newFabric.supplierId);

    const effectiveBillRef = newFabric.purchaseBillRef.trim() || manualBatchBillRef;
    const payload: Omit<FabricItem, 'id'> = {
      code: finalCode,
      barcode: finalBarcode,
      name: newFabric.name.trim(),
      productType: newFabric.productType,
      category: newFabric.category,
      weave: newFabric.weave,
      color: newFabric.color?.trim() || (hasVariants ? `${newFabric.variants.length} Variants` : 'Custom'),
      colorHex: newFabric.colorHex,
      size: newFabric.size?.trim() || undefined,
      allowSingleBarcodeMultiVariant: newFabric.allowSingleBarcodeMultiVariant || undefined,
      variants: hasVariants ? newFabric.variants : undefined,
      widthInches: newFabric.productType === 'ready_made' ? 0 : newFabric.widthInches,
      gsm: newFabric.gsm,
      rollId: newFabric.rollId,
      batchNumber: newFabric.batchNumber,
      mfdDate: normalizeProductDateInput(newFabric.mfdDate),
      expiryDate: normalizeProductDateInput(newFabric.expiryDate),
      unit: newFabric.unit,
      stockByLocation: effectiveStockByLocation,
      costPrice: newFabric.costPrice,
      retailPrice: newFabric.retailPrice,
      wholesalePrice: newFabric.wholesalePrice,
      minWholesaleQty: newFabric.minWholesaleQty,
      taxRatePercent: newFabric.taxRatePercent,
      hsnCode: newFabric.hsnCode,
      featuredImage: newFabric.featuredImage,
      description: newFabric.description,
      sourceType: newFabric.sourceType,
      supplierId: newFabric.sourceType === 'supplier' ? newFabric.supplierId : undefined,
      supplierName: newFabric.sourceType === 'supplier' ? matchedSupplier?.name || 'Textile Mill' : undefined,
      purchaseBillRef: newFabric.sourceType === 'supplier' ? effectiveBillRef : undefined,
      loomNumber: newFabric.sourceType === 'own' ? newFabric.loomNumber : undefined,
      overseasPricing: isOverseasProduct
        ? {
            isOverseas: true,
            foreignCurrency: effectiveForeignCurrency,
            foreignBaseCost: foreignBasePrice,
            calcMode: 'tax_vat',
            foreignTaxGstPercent: taxVatPercent,
            customsVatDutyPercent: customsDutyPercent,
            exchangeRateToDestination: exchangeRate,
            destinationCurrency: effectiveDestCurrency,
            calculatedLocalCost: overseasLandedUnitCost,
          }
        : undefined,
    };

    const supplierBilling = newFabric.sourceType === 'supplier'
      ? {
          recordInAccount: newFabric.recordInSupplierAccount,
          paymentStatus: newFabric.paymentStatus,
          paymentMethod: newFabric.paymentMethod,
          totalCost,
          billRef: effectiveBillRef,
          notes: newFabric.sourcingNotes || `Stock Inward: ${totalUnits} ${newFabric.unit} of ${newFabric.name} (${finalCode})`,
        }
      : undefined;

    return { payload, supplierBilling, totalUnits, totalCost, finalBarcode };
  };

  const handleQueueAnotherProduct = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAddFabricError(null);
    if (!newFabric.name.trim()) {
      setAddFabricError('Product Name is required to add a product.');
      return;
    }
    const normMfd = normalizeProductDateInput(newFabric.mfdDate);
    const normExp = normalizeProductDateInput(newFabric.expiryDate);
    if (normMfd && normExp && normExp < normMfd) {
      setAddFabricError('Expiry Date (EXP) cannot be earlier than Manufacture Date (MFD).');
      return;
    }

    const { payload, supplierBilling, totalUnits, totalCost, finalBarcode } = buildCurrentFabricPayload();

    const stagedItem: StagedProductItem = {
      id: `staged_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fabricPayload: payload,
      supplierBilling,
      totalUnits,
      totalCost,
    };

    setStagedProducts((prev) => [...prev, stagedItem]);
    setLastSequenceBarcode(finalBarcode);

    // Auto-calculate the next sequential barcode for the next product!
    const nextBarcode = getNextSequentialBarcode(finalBarcode);

    setNewFabric((prev) => ({
      ...prev,
      name: '',
      code: '',
      barcode: nextBarcode,
      color: '',
      size: '',
      allowSingleBarcodeMultiVariant: false,
      variants: [],
      stock: {},
      rollId: prev.productType === 'ready_made' ? `LOT-${Date.now().toString().slice(-4)}` : `R-${Date.now().toString().slice(-4)}`,
      batchNumber: `BT-${Date.now().toString().slice(-4)}`,
      mfdDate: '',
      expiryDate: '',
    }));
  };

  const handleRemoveStagedProduct = (stagedId: string) => {
    setStagedProducts((prev) => prev.filter((p) => p.id !== stagedId));
  };

  const handleEditStagedProduct = (stagedId: string) => {
    const target = stagedProducts.find((p) => p.id === stagedId);
    if (!target) return;
    const f = target.fabricPayload;
    setNewFabric((prev) => ({
      ...prev,
      code: f.code || '',
      barcode: f.barcode || '',
      name: f.name || '',
      productType: f.productType === 'ready_made' ? 'ready_made' : 'yards',
      category: f.category || 'Silk',
      weave: f.weave || 'Jacquard',
      color: f.color || '',
      colorHex: f.colorHex || '#991B1B',
      size: f.size || '',
      allowSingleBarcodeMultiVariant: Boolean(f.allowSingleBarcodeMultiVariant),
      variants: f.variants ? f.variants.map((v) => ({ ...v, stockByLocation: { ...v.stockByLocation } })) : [],
      widthInches: f.widthInches || 0,
      gsm: f.gsm || 0,
      rollId: f.rollId || '',
      batchNumber: f.batchNumber || '',
      unit: f.unit || 'yards',
      costPrice: f.costPrice || 0,
      retailPrice: f.retailPrice || 0,
      wholesalePrice: f.wholesalePrice || 0,
      minWholesaleQty: f.minWholesaleQty || 1,
      taxRatePercent: f.taxRatePercent || 0,
      hsnCode: f.hsnCode || '',
      featuredImage: f.featuredImage || '',
      description: f.description || '',
      stock: { ...(f.stockByLocation || {}) },
      sourceType: f.sourceType === 'own_production' ? 'own' : 'supplier',
      supplierId: f.supplierId || prev.supplierId,
      purchaseBillRef: f.purchaseBillRef || prev.purchaseBillRef,
      recordInSupplierAccount: target.supplierBilling?.recordInAccount ?? true,
      paymentStatus: target.supplierBilling?.paymentStatus || 'credit',
      paymentMethod: target.supplierBilling?.paymentMethod || 'bank_transfer',
      loomNumber: f.loomNumber || '',
      sourcingNotes: target.supplierBilling?.notes || '',
      mfdDate: f.mfdDate || '',
      expiryDate: f.expiryDate || '',
    }));
    setStagedProducts((prev) => prev.filter((p) => p.id !== stagedId));
  };

  const handleClearStagedProducts = () => {
    setStagedProducts([]);
  };

  const commitBatchProducts = (items: StagedProductItem[]): boolean => {
    if (items.length === 0) return false;
    setAddFabricError(null);
    const payload = items.map((item) => ({
      fabric: item.fabricPayload,
      supplierBilling: item.supplierBilling,
    }));
    const result = bulkAddFabrics(payload);
    if (result?.error) {
      setAddFabricError(result.error);
      return false;
    }
    const uniqueBills = new Set(
      items
        .filter((i) => i.fabricPayload.sourceType === 'supplier' && i.supplierBilling?.recordInAccount !== false)
        .map((i) => `${i.fabricPayload.supplierId || 'default'}::${i.supplierBilling?.billRef || manualBatchBillRef}`)
    ).size;
    showInventoryToast(
      `Confirmed & added ${result.addedCount} product${result.addedCount === 1 ? '' : 's'} (${result.totalMeters} units)${
        uniqueBills > 0 ? ` across ${uniqueBills} consolidated supplier bill${uniqueBills === 1 ? '' : 's'}` : ''
      }.`
    );
    setStagedProducts([]);
    setManualBatchBillRef(`PB-MAN-${Date.now().toString().slice(-5)}`);
    setShowAddFabricModal(false);
    return true;
  };

  const handleConfirmAllStaged = () => {
    if (stagedProducts.length === 0) return;
    commitBatchProducts(stagedProducts);
  };

  // Handle Add Fabric directly or with staged items atomically into bill-wise ledger entries
  const handleSaveNewFabric = (e: React.FormEvent) => {
    e.preventDefault();
    setAddFabricError(null);
    const itemsToCommit: StagedProductItem[] = [...stagedProducts];
    if (newFabric.name.trim()) {
      const normMfd = normalizeProductDateInput(newFabric.mfdDate);
      const normExp = normalizeProductDateInput(newFabric.expiryDate);
      if (normMfd && normExp && normExp < normMfd) {
        setAddFabricError('Expiry Date (EXP) cannot be earlier than Manufacture Date (MFD).');
        return;
      }
      const { payload, supplierBilling, totalUnits, totalCost } = buildCurrentFabricPayload();
      itemsToCommit.push({
        id: `staged_final_${Date.now()}`,
        fabricPayload: payload,
        supplierBilling,
        totalUnits,
        totalCost,
      });
    }
    if (itemsToCommit.length === 0) {
      return;
    }
    const ok = commitBatchProducts(itemsToCommit);
    if (!ok) return;
    setNewFabric((prev) => ({
      ...prev,
      name: '',
      code: '',
      barcode: '',
      color: '',
      size: '',
      allowSingleBarcodeMultiVariant: false,
      variants: [],
      stock: {},
      purchaseBillRef: '',
      sourcingNotes: '',
      mfdDate: '',
      expiryDate: '',
    }));
  };

  const handleOpenAddModal = () => {
    setAddFabricError(null);
    const freshRef = `PB-MAN-${Date.now().toString().slice(-5)}`;
    setManualBatchBillRef(freshRef);
    setNewFabric((prev) => ({
      ...prev,
      barcode: prev.barcode || getNextSequentialBarcode(),
      purchaseBillRef: prev.purchaseBillRef || freshRef,
    }));
    setShowAddFabricModal(true);
  };

  return (
    <div className="w-full px-3 sm:px-4 py-3 space-y-3">
      {inventoryToast && (
        <div className="fixed bottom-4 right-4 z-[60] bg-emerald-700 text-white px-4 py-2.5 rounded-lg shadow-xl border border-emerald-500 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
          <span>{inventoryToast}</span>
        </div>
      )}
      {/* Top Header & Valuation Summary Cards */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <span>INVENTORY CONTROL & STOCK MATRIX</span>
            </h1>
            <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300">
              {isGlobalLocation ? `${visibleLocations.length} LOCATIONS` : `${operationalLocation.code} BRANCH ONLY`}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Real-time stock across branches, roll & bolt allocation, and inter-location transfers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const html = generateInventoryStockSheetHtml(filteredFabrics, visibleLocations, storeSettings);
              requestPrintPreview({
                html,
                title: 'Inventory_Stock_Valuation_Sheet',
                documentType: 'Inventory Stock Sheet',
                paperSize: 'a4',
              });
            }}
            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-semibold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            title="Print Stock Sheet / Valuation Report"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600" />
            <span>Print Stock Sheet</span>
          </button>

          {onOpenBarcodePrinter &&
            storeSettings.featureModules?.enableBarcodes !== false &&
            checkModuleFeature('barcodes', 'print_tags') && (
            <button
              onClick={() => onOpenBarcodePrinter()}
              className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              title="Open Barcode & Roll Tag Printer"
            >
              <Barcode className="w-3.5 h-3.5 text-amber-700" />
              <span>Barcode Labels</span>
            </button>
          )}

          {(checkModuleFeature('inventory', 'bulk_csv') || checkModuleFeature('inventory', 'export_inventory')) && (
            <button
              onClick={() => setActiveSubTab('bulk_csv')}
              className={`px-2.5 py-1.5 font-bold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors ${
                activeSubTab === 'bulk_csv'
                  ? 'bg-indigo-700 text-white'
                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-indigo-600" />
              <span>Bulk CSV Hub</span>
              <span className="bg-emerald-600 text-white text-[9px] px-1 py-0.2 rounded font-mono uppercase">
                Auto-Accounts
              </span>
            </button>
          )}

          {checkModuleFeature('inventory', 'unit_converter') && (
          <button
            type="button"
            onClick={() => setShowUnitConverter(true)}
            className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-300 font-bold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            title="Open Textile Measurement Converter (Meters, Yards, Inches, Pieces)"
          >
            <Calculator className="w-3.5 h-3.5 text-purple-700" />
            <span>Unit Converter</span>
          </button>
          )}

          {storeSettings.featureModules?.enableBulkImages !== false &&
            checkModuleFeature('inventory', 'bulk_images') && (
          <button
            type="button"
            onClick={() => setShowBulkImageModal(true)}
            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            title="Upload multiple product photos with auto-matching by name/SKU/barcode"
          >
            <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
            <span>Bulk Images</span>
          </button>
          )}

          {checkModuleFeature('inventory', 'fraud_scan') && (
          <button
            type="button"
            onClick={handleRunFraudScan}
            className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-900 border border-rose-300 font-bold rounded-md text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            title="Scan every product for false returns, duplicate bill refunds, and arrival vs stock anomalies (alerts Dashboard immediately)"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
            <span>Fraud / False Return Scan</span>
          </button>
          )}

          {storeSettings.featureModules?.enableStockTransfers !== false &&
            checkModuleFeature('transfers', 'initiate') && (
          <button
            onClick={() => setShowTransferModal(true)}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-md text-xs flex items-center gap-1 shadow-xs transition-colors"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-400" />
            <span>Transfer</span>
          </button>
          )}

          {checkModuleFeature('inventory', 'add_rolls') && (
            <button
              onClick={handleOpenAddModal}
              className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Product</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>{isFiltered ? 'Filtered Stock' : 'Total Stock'}</span>
            <Boxes className="w-3.5 h-3.5 text-indigo-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono text-slate-900">
              {filteredValuations.effectiveMeters.toLocaleString()}m
            </span>
            <span className="text-[11px] text-slate-500 font-mono">
              {isFiltered ? `${filteredFabrics.length} of ${fabrics.length} lines` : `${fabrics.length} lines`}
            </span>
          </div>
          {isFiltered && (
            <div className="text-[10px] text-slate-400 mt-1 truncate">
              Store total: {grandTotalValuations.totalMeters.toLocaleString()}m
            </div>
          )}
        </div>

        {canSeeCostPrice && (
        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>{isFiltered ? 'Filtered Cost Value' : 'Cost Valuation'}</span>
            <DollarSign className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono text-slate-900">
              {currencySymbol}{filteredValuations.effectiveCostValuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[11px] text-emerald-600 font-semibold font-mono">
              {isFiltered ? `${filteredValuations.shareOfTotalCostPercent}% share` : 'Mill Cost'}
            </span>
          </div>
          {isFiltered && (
            <div className="text-[10px] text-slate-400 mt-1 truncate">
              Store cost: {currencySymbol}{grandTotalValuations.totalCostValuation.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </div>
          )}
        </div>
        )}

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>{isFiltered ? 'Filtered Retail Value' : 'Retail Valuation'}</span>
            <TrendingUp className="w-3.5 h-3.5 text-blue-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono text-slate-900">
              {currencySymbol}{filteredValuations.effectiveRetailValuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[11px] text-slate-500 font-mono">
              Margin ~{filteredValuations.potentialMarginPercent.toFixed(0)}%
            </span>
          </div>
          {isFiltered && (
            <div className="text-[10px] text-blue-600 mt-1 truncate font-mono">
              Profit potential: +{currencySymbol}{(filteredValuations.effectiveRetailValuation - filteredValuations.effectiveCostValuation).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
            </div>
          )}
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-[10px] font-bold uppercase tracking-wider">
            <span>{isFiltered ? 'Active Filter Scope' : 'Active Transfers'}</span>
            {isFiltered ? (
              <Filter className="w-3.5 h-3.5 text-indigo-600" />
            ) : (
              <ArrowRightLeft className="w-3.5 h-3.5 text-purple-500" />
            )}
          </div>
          {isFiltered ? (
            <div className="mt-1 flex items-center justify-between">
              <div>
                <span className="text-sm font-bold text-indigo-700 font-mono">
                  {activeFiltersCount} Filter{activeFiltersCount > 1 ? 's' : ''} Set
                </span>
                <span className="text-[10px] text-slate-500 block truncate max-w-[140px]">
                  {filterSummaryDescription}
                </span>
              </div>
              <button
                onClick={handleResetFilters}
                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-semibold flex items-center gap-1 transition-colors border border-slate-200"
                title="Reset all filters"
              >
                <RotateCcw className="w-3 h-3 text-slate-500" />
                <span>Reset</span>
              </button>
            </div>
          ) : (
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-slate-900">
                {stockTransfers.filter((t) => t.status === 'in_transit').length}
              </span>
              <span className="text-[11px] text-purple-600 font-semibold">In Transit</span>
            </div>
          )}
        </div>
      </div>

      {/* Sub-tab Navigation */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          onClick={() => setActiveSubTab('matrix')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 ${
            activeSubTab === 'matrix'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Stock Matrix ({filteredFabrics.length})
        </button>

        <button
          onClick={() => setActiveSubTab('transfers')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 ${
            activeSubTab === 'transfers'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Branch Transfers ({stockTransfers.length})
        </button>

        <button
          onClick={() => setActiveSubTab('bulk_csv')}
          className={`pb-2 px-3 text-xs font-semibold transition-all border-b-2 flex items-center gap-1.5 ${
            activeSubTab === 'bulk_csv'
              ? 'border-indigo-600 text-indigo-700 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Bulk CSV Import & Transfer</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-mono font-bold">
            Auto-Accounts
          </span>
        </button>
      </div>

      {/* SUBTAB 1: MULTI-LOCATION STOCK MATRIX */}
      {activeSubTab === 'matrix' && (
        <div className="space-y-2.5">
          {/* Comprehensive Filters & Search Bar */}
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs space-y-2.5">
            {/* Primary Filter Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              {/* Search input with live Eye/View action */}
              <div className="relative flex-1 min-w-[200px] max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search fabric name, roll ID, lot #, supplier, barcode..."
                  className="w-full pl-8 pr-16 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-indigo-500"
                />
                <div className="absolute right-1.5 top-1 flex items-center gap-1">
                  {/* Quick Eye (View Details) button if search query matches fabrics */}
                  {searchQuery.trim().length > 0 && filteredFabrics.length > 0 && (
                    <button
                      type="button"
                      id="inv-search-quick-view-btn"
                      onClick={() => setAuditFabric(filteredFabrics[0])}
                      title={`View lifecycle details for "${filteredFabrics[0].name}"`}
                      className="px-1.5 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[10px] font-bold flex items-center gap-0.5 shadow-2xs cursor-pointer transition-colors"
                    >
                      <Eye className="w-3 h-3" />
                      <span className="hidden sm:inline">View</span>
                    </button>
                  )}
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                      title="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Autocomplete Dropdown when searching */}
                {searchQuery.trim().length >= 2 && filteredFabrics.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-xl shadow-xl border border-slate-200 z-50 max-h-64 overflow-y-auto divide-y divide-slate-100">
                    <div className="px-3 py-1.5 bg-slate-50 text-[10px] font-bold text-slate-500 uppercase flex items-center justify-between">
                      <span>Matching Products ({filteredFabrics.length})</span>
                      <span className="text-indigo-600 font-semibold">Click View for Full Sourcing Audit</span>
                    </div>
                    {filteredFabrics.slice(0, 8).map((f) => {
                      const totalQty = getFabricTotalStock(f, locations);
                      return (
                        <div
                          key={f.id}
                          className="p-2 hover:bg-indigo-50/40 flex items-center justify-between gap-2 text-xs transition-colors"
                        >
                          <div
                            className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer"
                            onClick={() => setAuditFabric(f)}
                          >
                            <div className="w-7 h-7 rounded bg-slate-100 overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center">
                              {safeImageSrc(f.featuredImage) ? (
                                <img src={safeImageSrc(f.featuredImage)} alt={f.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5 text-slate-300" />
                              )}
                            </div>
                            <div className="truncate">
                              <span className="font-bold text-slate-900 block truncate">{f.name}</span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                Barcode: {f.barcode || f.code} • Stock: {totalQty.toFixed(1)} {f.unit}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            id={`inv-search-dd-view-${f.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setAuditFabric(f);
                            }}
                            className="px-2 py-1 bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 rounded font-bold text-[11px] flex items-center gap-1 border border-slate-200 transition-colors cursor-pointer shrink-0"
                            title="View product lifecycle, supplier bill & stock"
                          >
                            <Eye className="w-3 h-3 text-indigo-600" />
                            <span>View</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Sourcing / Supplier Filter */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <div className="relative">
                  <select
                    value={selectedSupplier}
                    onChange={(e) => setSelectedSupplier(e.target.value)}
                    className={`pl-2.5 pr-7 py-1.5 text-xs font-medium rounded-md border appearance-none cursor-pointer focus:outline-none ${
                      selectedSupplier !== 'All'
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-800 font-bold'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <option value="All">All Suppliers & Origins ({fabrics.length})</option>
                    <option value="own_production">🏭 In-House Mill Production ({supplierCounts.in_house})</option>
                    <option value="all_suppliers">🏢 All External Suppliers ({supplierCounts.external})</option>
                    <optgroup label="Registered Mills & Suppliers">
                      {suppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          🏢 {sup.name} ({supplierCounts[sup.id] || 0} products)
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 top-2.5 pointer-events-none" />
                </div>

                {/* Category Filter */}
                <div className="relative">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className={`pl-2.5 pr-7 py-1.5 text-xs font-medium rounded-md border appearance-none cursor-pointer focus:outline-none ${
                      selectedCategory !== 'All'
                        ? 'bg-slate-900 text-white font-bold'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat === 'All' ? 'All Categories' : `Category: ${cat}`}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 top-2.5 pointer-events-none" />
                </div>

                {/* Branch / Location Filter */}
                <div className="relative">
                  <select
                    value={selectedLocation}
                    disabled={!isGlobalLocation}
                    onChange={(e) => setSelectedLocation(e.target.value)}
                    className={`pl-2.5 pr-7 py-1.5 text-xs font-medium rounded-md border appearance-none focus:outline-none ${
                      !isGlobalLocation
                        ? 'bg-blue-50 border-blue-300 text-blue-900 font-bold cursor-not-allowed'
                        : selectedLocation !== 'All'
                        ? 'bg-blue-50 border-blue-300 text-blue-800 font-bold cursor-pointer'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    {isGlobalLocation && <option value="All">All Locations (Global Stock)</option>}
                    {visibleLocations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        📍 {loc.name} ({loc.code})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 top-2.5 pointer-events-none" />
                </div>

                {/* Stock Status Filter */}
                <div className="relative">
                  <select
                    value={stockStatusFilter}
                    onChange={(e) => setStockStatusFilter(e.target.value)}
                    className={`pl-2.5 pr-7 py-1.5 text-xs font-medium rounded-md border appearance-none cursor-pointer focus:outline-none ${
                      stockStatusFilter !== 'All'
                        ? 'bg-amber-50 border-amber-300 text-amber-800 font-bold'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <option value="All">All Stock Levels</option>
                    <option value="in_stock">In Stock (&gt;0m)</option>
                    <option value="low_stock">Low Stock (&lt;25m)</option>
                    <option value="out_of_stock">Out of Stock (0m)</option>
                    <option value="surplus">Surplus Stock (&gt;200m)</option>
                    <option value="expiring_soon">Expiring Soon / Expired ({storeSettings.alertSettings?.expiryLookaheadDays ?? 30}d)</option>
                    <option value="expired">Expired Products Only</option>
                  </select>
                  <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 top-2.5 pointer-events-none" />
                </div>

                {/* More Filters Toggle */}
                <button
                  type="button"
                  id="inv-btn-more-filters"
                  aria-expanded={showAdvancedFilters}
                  onClick={() => setShowAdvancedFilters((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 border transition-all cursor-pointer active:scale-95 ${
                    showAdvancedFilters || extraFiltersActiveCount > 0
                      ? 'bg-slate-800 text-white border-slate-800 shadow-xs ring-1 ring-slate-400/30'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                  <span>More Filters</span>
                  {extraFiltersActiveCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-indigo-500 text-white text-[10px] font-bold">
                      {extraFiltersActiveCount}
                    </span>
                  )}
                  {showAdvancedFilters ? <ChevronUp className="w-3 h-3 text-slate-300" /> : <ChevronDown className="w-3 h-3 text-slate-400" />}
                </button>

                {/* Reset Filters */}
                {isFiltered && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="px-2 py-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-600 rounded-md text-xs font-medium flex items-center gap-1 transition-colors border border-slate-200 cursor-pointer"
                    title="Reset all filters"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            {/* Secondary Advanced Filters Row */}
            {showAdvancedFilters && (
              <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-xs bg-slate-50/70 p-2 rounded-md">
                {/* Weave */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Weave
                  </label>
                  <select
                    value={selectedWeave}
                    onChange={(e) => setSelectedWeave(e.target.value)}
                    className="w-full py-1 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none"
                  >
                    {availableWeaves.map((w) => (
                      <option key={w} value={w}>
                        {w === 'All' ? 'All Weaves' : w}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tax Slab */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    GST Tax Slab
                  </label>
                  <select
                    value={taxSlabFilter}
                    onChange={(e) => setTaxSlabFilter(e.target.value)}
                    className="w-full py-1 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none"
                  >
                    <option value="All">All Tax Slabs</option>
                    <option value="5">5% Standard Fabric</option>
                    <option value="12">12% Luxury / Brocade</option>
                    <option value="18">18% Synthetic / Technical</option>
                  </select>
                </div>

                {/* Width */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Fabric Width
                  </label>
                  <select
                    value={selectedWidth}
                    onChange={(e) => setSelectedWidth(e.target.value)}
                    className="w-full py-1 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none"
                  >
                    {availableWidths.map((w) => (
                      <option key={w} value={w}>
                        {w === 'All' ? 'All Widths' : `${w}" inches`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Color */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Color Shade
                  </label>
                  <select
                    value={selectedColor}
                    onChange={(e) => setSelectedColor(e.target.value)}
                    className="w-full py-1 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none"
                  >
                    {availableColors.map((c) => (
                      <option key={c} value={c}>
                        {c === 'All' ? 'All Colors' : c}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Sort By */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Sort Order
                  </label>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="w-full py-1 px-2 text-xs bg-white border border-slate-200 rounded focus:outline-none font-medium"
                  >
                    <option value="stock_desc">Stock: High to Low</option>
                    <option value="stock_asc">Stock: Low to High</option>
                    <option value="cost_val_desc">Cost Value: High to Low</option>
                    <option value="retail_val_desc">Retail Value: High to Low</option>
                    <option value="name_asc">Fabric Name: A-Z</option>
                    <option value="cost_price_desc">Cost Price: High to Low</option>
                    <option value="retail_price_desc">Retail Price: High to Low</option>
                  </select>
                </div>

                {/* Branch Stock Only */}
                <div className="flex flex-col justify-end">
                  {selectedLocation !== 'All' ? (
                    <label className="flex items-center gap-1.5 cursor-pointer py-1.5 px-2 bg-white border border-slate-200 rounded text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={locationInStockOnly}
                        onChange={(e) => setLocationInStockOnly(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="truncate">In-Stock at Branch Only</span>
                    </label>
                  ) : (
                    <div className="text-[10px] text-slate-400 py-1.5 italic">
                      Select branch to filter by branch inventory
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* DEDICATED FILTERED STOCK VALUE & VALUATION BANNER */}
          {isFiltered && (
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-3.5 rounded-lg border border-indigo-500/30 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-800/60 pb-2.5 mb-2.5">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-indigo-500/20 rounded border border-indigo-400/30">
                    <Building2 className="w-4 h-4 text-indigo-300" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-2">
                      <span>Filtered Stock Valuation & Analytics</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 font-mono">
                        {filteredFabrics.length} of {fabrics.length} Products
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-300">
                      {filterSummaryDescription}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-indigo-300 font-mono hidden sm:inline">
                    {filteredValuations.shareOfTotalCostPercent}% of store inventory value
                  </span>
                  <button
                    onClick={handleResetFilters}
                    className="px-2 py-1 bg-white/10 hover:bg-white/20 text-indigo-100 rounded text-xs font-semibold flex items-center gap-1.5 transition-colors border border-white/20"
                  >
                    <RotateCcw className="w-3 h-3 text-indigo-300" />
                    <span>Clear All Filters</span>
                  </button>
                </div>
              </div>

              {/* Financial Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs">
                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[10px] text-slate-300 uppercase font-semibold">Filtered Stock Volume</div>
                  <div className="text-base font-extrabold font-mono text-white mt-0.5">
                    {filteredValuations.effectiveMeters.toLocaleString()} <span className="text-xs font-normal text-slate-300">meters</span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {selectedLocation !== 'All' ? `Branch: ${locations.find((l) => l.id === selectedLocation)?.code}` : 'Across all branches'}
                  </div>
                </div>

                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[10px] text-slate-300 uppercase font-semibold">Cost Valuation</div>
                  <div className="text-base font-extrabold font-mono text-emerald-300 mt-0.5">
                    {currencySymbol}{filteredValuations.effectiveCostValuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {filteredValuations.shareOfTotalCostPercent}% of store investment
                  </div>
                </div>

                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[10px] text-slate-300 uppercase font-semibold">Retail Valuation</div>
                  <div className="text-base font-extrabold font-mono text-blue-300 mt-0.5">
                    {currencySymbol}{filteredValuations.effectiveRetailValuation.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    WS: {currencySymbol}{filteredValuations.totalWholesaleValuation.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </div>
                </div>

                <div className="bg-white/5 p-2 rounded border border-white/10">
                  <div className="text-[10px] text-slate-300 uppercase font-semibold">Projected Gross Profit</div>
                  <div className="text-base font-extrabold font-mono text-amber-300 mt-0.5">
                    {currencySymbol}{(filteredValuations.effectiveRetailValuation - filteredValuations.effectiveCostValuation).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[10px] text-amber-200">
                    ~{filteredValuations.potentialMarginPercent}% Markup
                  </div>
                </div>

                <div className="bg-white/5 p-2 rounded border border-white/10 col-span-2 sm:col-span-1">
                  <div className="text-[10px] text-slate-300 uppercase font-semibold">Average Unit Cost</div>
                  <div className="text-base font-extrabold font-mono text-white mt-0.5">
                    {currencySymbol}{(filteredValuations.effectiveMeters > 0 ? filteredValuations.effectiveCostValuation / filteredValuations.effectiveMeters : 0).toFixed(2)} <span className="text-[10px] font-normal text-slate-300">/m</span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Retail: {currencySymbol}{(filteredValuations.effectiveMeters > 0 ? filteredValuations.effectiveRetailValuation / filteredValuations.effectiveMeters : 0).toFixed(2)}/m
                  </div>
                </div>
              </div>

              {/* Active Filter Chips */}
              <div className="flex items-center gap-1.5 flex-wrap pt-2 mt-2 border-t border-indigo-800/50 text-xs">
                <span className="text-[10px] text-slate-400 font-semibold uppercase">Active Filters:</span>
                {selectedSupplier !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>
                      Supplier:{' '}
                      {selectedSupplier === 'own_production'
                        ? 'In-House Looms'
                        : selectedSupplier === 'all_suppliers'
                        ? 'All External Mills'
                        : suppliers.find((s) => s.id === selectedSupplier)?.name || selectedSupplier}
                    </span>
                    <button onClick={() => setSelectedSupplier('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {selectedCategory !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>Category: {selectedCategory}</span>
                    <button onClick={() => setSelectedCategory('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {selectedLocation !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>Location: {locations.find((l) => l.id === selectedLocation)?.code}</span>
                    <button onClick={() => setSelectedLocation('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {stockStatusFilter !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>Stock: {stockStatusFilter.replace('_', ' ')}</span>
                    <button onClick={() => setStockStatusFilter('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {selectedWeave !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>Weave: {selectedWeave}</span>
                    <button onClick={() => setSelectedWeave('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {taxSlabFilter !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>Tax: {taxSlabFilter}% GST</span>
                    <button onClick={() => setTaxSlabFilter('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {selectedWidth !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>Width: {selectedWidth}"</span>
                    <button onClick={() => setSelectedWidth('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {selectedColor !== 'All' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>Color: {selectedColor}</span>
                    <button onClick={() => setSelectedColor('All')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {searchQuery.trim() && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-900/70 border border-indigo-400/40 text-indigo-200 text-[11px]">
                    <span>"{searchQuery.trim()}"</span>
                    <button onClick={() => setSearchQuery('')} className="hover:text-white" title="Remove filter">
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* LOCATIONS CONTROL & BRANCH OPERATIONS PANEL */}
          {selectedLocation !== 'All' && (() => {
            const activeLoc = locations.find((l) => l.id === selectedLocation);
            if (!activeLoc) return null;

            const locItems = fabrics.filter((f) => (f.stockByLocation[activeLoc.id] || 0) > 0);
            const totalMetersInBranch = fabrics.reduce((sum, f) => sum + (f.stockByLocation[activeLoc.id] || 0), 0);
            const totalCostInBranch = fabrics.reduce((sum, f) => sum + (f.stockByLocation[activeLoc.id] || 0) * (f.costPrice || 0), 0);
            const totalRetailInBranch = fabrics.reduce((sum, f) => sum + (f.stockByLocation[activeLoc.id] || 0) * (f.retailPrice || 0), 0);

            return (
              <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 rounded-xl border border-indigo-400/40 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-800/60 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-indigo-500/20 rounded-lg border border-indigo-400/30">
                      <Building2 className="w-5 h-5 text-indigo-300" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm sm:text-base text-white tracking-wide">
                          {activeLoc.name}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/40 uppercase">
                          {activeLoc.code}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 capitalize">
                          {activeLoc.type.replace('_', ' ')}
                        </span>
                        <span className="text-[10px] font-mono text-indigo-300 bg-black/30 px-2 py-0.5 rounded border border-indigo-500/20">
                          Branch Stock Controller Active
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 flex items-center gap-2 mt-0.5 flex-wrap">
                        <span>{activeLoc.address || 'Central District Store'}</span>
                        {activeLoc.phone && (
                          <>
                            <span>•</span>
                            <span>Ph: {activeLoc.phone}</span>
                          </>
                        )}
                        {activeLoc.managerName && (
                          <>
                            <span>•</span>
                            <span>Manager: <strong className="text-white">{activeLoc.managerName}</strong></span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Switch Branch Control and Reset */}
                  {isGlobalLocation && (
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 bg-black/40 px-3 py-1.5 rounded-lg border border-indigo-400/30 text-xs">
                        <span className="text-[10px] text-slate-300 uppercase font-bold">Branch View:</span>
                        <select
                          value={selectedLocation}
                          onChange={(e) => setSelectedLocation(e.target.value)}
                          className="bg-transparent text-white font-bold text-xs focus:outline-none cursor-pointer"
                        >
                          <option value="All" className="text-slate-900">All Locations (Consolidated)</option>
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id} className="text-slate-900">
                              {loc.code} - {loc.name} ({loc.type.replace('_', ' ')})
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedLocation('All')}
                        className="p-1.5 bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white rounded-lg transition-colors cursor-pointer"
                        title="Clear location filter and view all branches"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Metrics Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="bg-white/5 p-2.5 rounded-lg border border-white/10">
                    <div className="text-[10px] text-indigo-200 uppercase font-semibold">Active Inventory Lines</div>
                    <div className="text-lg font-mono font-black text-white mt-0.5">
                      {locItems.length} <span className="text-xs font-normal text-slate-300">fabrics</span>
                    </div>
                    <div className="text-[10px] text-slate-400">Available in this location</div>
                  </div>

                  <div className="bg-white/5 p-2.5 rounded-lg border border-white/10">
                    <div className="text-[10px] text-indigo-200 uppercase font-semibold">Stocked Physical Meters</div>
                    <div className="text-lg font-mono font-black text-white mt-0.5">
                      {totalMetersInBranch.toLocaleString()} <span className="text-xs font-normal text-slate-300">meters</span>
                    </div>
                    <div className="text-[10px] text-slate-400">Current shelf meterage</div>
                  </div>

                  <div className="bg-white/5 p-2.5 rounded-lg border border-white/10">
                    <div className="text-[10px] text-indigo-200 uppercase font-semibold">Branch Cost Valuation</div>
                    <div className="text-lg font-mono font-black text-emerald-300 mt-0.5">
                      {currencySymbol}{totalCostInBranch.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] text-slate-400">Inventory investment tie-up</div>
                  </div>

                  <div className="bg-white/5 p-2.5 rounded-lg border border-white/10">
                    <div className="text-[10px] text-indigo-200 uppercase font-semibold">Branch Retail Valuation</div>
                    <div className="text-lg font-mono font-black text-amber-300 mt-0.5">
                      {currencySymbol}{totalRetailInBranch.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] text-slate-400">Expected sales realization</div>
                  </div>
                </div>

                {/* Operations & Quick Actions Bar */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-indigo-800/40 text-xs">
                  <span className="text-[10px] uppercase font-bold text-indigo-300">Branch Operations:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setTransferFromLoc(activeLoc.id);
                      setTransferToLoc(locations.find((l) => l.id !== activeLoc.id)?.id || locations[0]?.id || '');
                      setShowTransferModal(true);
                    }}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-200" />
                    <span>Initiate Stock Transfer from {activeLoc.code}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      window.print();
                    }}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold rounded-lg text-xs flex items-center gap-1.5 transition-colors border border-slate-600 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-400" />
                    <span>Print Branch Stock Sheet</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLocationInStockOnly(!locationInStockOnly);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border cursor-pointer ${
                      locationInStockOnly
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-white/10 hover:bg-white/20 text-slate-200 border-white/20'
                    }`}
                  >
                    <Filter className="w-3.5 h-3.5" />
                    <span>{locationInStockOnly ? `In-Stock Only at ${activeLoc.code}` : `All Fabrics (Including 0 Stock)`}</span>
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Matrix Table */}
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Fabric / Batch</th>
                    <th className="py-2.5 px-2.5">Specs</th>
                    <th className="py-2.5 px-2.5">Origin / Supplier</th>
                    <th className="py-2.5 px-2.5">Tax Slab</th>
                    <th className="py-2.5 px-2.5">Rates (Cost/WS/Ret)</th>
                    {visibleLocations.map((loc) => {
                      const isSelected = selectedLocation === loc.id;
                      return (
                        <th
                          key={loc.id}
                          onClick={() => {
                            if (isGlobalLocation) setSelectedLocation(isSelected ? 'All' : loc.id);
                          }}
                          className={`py-2.5 px-2 text-center whitespace-nowrap font-mono transition-colors ${
                            isGlobalLocation ? 'cursor-pointer' : ''
                          } ${
                            isSelected
                              ? 'bg-indigo-100 text-indigo-900 border-x-2 border-indigo-400 font-black'
                              : isGlobalLocation
                              ? 'hover:bg-slate-100'
                              : ''
                          }`}
                          title={isGlobalLocation ? `Click to focus operations on ${loc.name} (${loc.code})` : `${loc.name} (${loc.code})`}
                        >
                          <div className="font-bold flex items-center justify-center gap-1">
                            <span>{loc.code}</span>
                            {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 inline-block" />}
                          </div>
                          <div className={`text-[9px] font-normal capitalize ${isSelected ? 'text-indigo-700 font-semibold' : 'text-slate-400'}`}>
                            {loc.type.replace('_', ' ')}
                          </div>
                        </th>
                      );
                    })}
                    <th className="py-2.5 px-3 text-right">{isGlobalLocation ? 'Total Stock' : 'Branch Stock'}</th>
                    <th className="py-2.5 px-3 text-center whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {paginatedFabrics.map((fabric) => {
                    const totalQty = isGlobalLocation
                      ? getFabricTotalStock(fabric, locations)
                      : getFabricBranchStock(fabric, operationalLocation.id);

                    return (
                      <tr key={fabric.id} className="hover:bg-slate-50/70 transition-colors">
                        {/* Fabric Info */}
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded bg-slate-100 overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center">
                              {safeImageSrc(fabric.featuredImage) ? (
                                <img
                                  src={safeImageSrc(fabric.featuredImage)}
                                  alt={fabric.name}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <ImageIcon className="w-4 h-4 text-slate-300" />
                              )}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setAuditFabric(fabric)}
                                  className="font-bold text-slate-900 text-xs hover:text-indigo-600 hover:underline text-left cursor-pointer transition-colors"
                                  title="View full product lifecycle, supplier purchase bill, stock & PDF dossier"
                                >
                                  {fabric.name}
                                </button>
                                <button
                                  type="button"
                                  id={`inv-eye-name-${fabric.id}`}
                                  onClick={() => setAuditFabric(fabric)}
                                  className="p-0.5 text-slate-400 hover:text-indigo-600 rounded cursor-pointer transition-colors"
                                  title="View Product Lifecycle & Sourcing Details"
                                >
                                  <Eye className="w-3 h-3 text-indigo-500" />
                                </button>
                              </div>
                              <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5 flex-wrap">
                                <span>Code: <strong className="text-slate-700 font-mono">{fabric.code}</strong></span>
                                <span>•</span>
                                <span>Roll: <strong className="text-slate-700 font-mono">{fabric.rollId}</strong></span>
                                <span>•</span>
                                <span>Lot: <strong className="text-slate-700 font-mono">{fabric.batchNumber}</strong></span>
                                  {onOpenBarcodePrinter && (
                                  <button
                                    onClick={() => onOpenBarcodePrinter(fabric.id)}
                                    title="Print Barcode Sticker for this item"
                                    className="ml-1 inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-mono text-[9px] font-bold cursor-pointer transition-colors"
                                  >
                                    <Barcode className="w-2.5 h-2.5 text-amber-700" />
                                    <span>TAG</span>
                                  </button>
                                )}
                              </div>
                              {(fabric.mfdDate || fabric.expiryDate) && (() => {
                                const expInfo = getProductExpiryStatus(
                                  fabric.expiryDate,
                                  storeSettings.alertSettings?.expiryLookaheadDays ?? 30
                                );
                                const badgeClass =
                                  expInfo.status === 'expired'
                                    ? 'bg-rose-100 text-rose-800 border-rose-300'
                                    : expInfo.status === 'expiring_soon'
                                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                                    : 'bg-slate-100 text-slate-700 border-slate-200';
                                return (
                                  <div className="flex flex-wrap items-center gap-1 mt-1 text-[9.5px] font-mono">
                                    {fabric.mfdDate && (
                                      <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                        MFD: {fabric.mfdDate}
                                      </span>
                                    )}
                                    {fabric.expiryDate && (
                                      <span className={`px-1.5 py-0.2 rounded border font-bold ${badgeClass}`}>
                                        EXP: {fabric.expiryDate}
                                        {expInfo.status === 'expired' && expInfo.daysRemaining !== null
                                          ? expInfo.daysRemaining === 0
                                            ? ' · EXP TODAY'
                                            : ` · EXPIRED (${Math.abs(expInfo.daysRemaining)}d)`
                                          : expInfo.status === 'expiring_soon' && expInfo.daysRemaining !== null
                                          ? ` · ${expInfo.daysRemaining}d left`
                                          : ''}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </td>

                        {/* Specs */}
                        <td className="py-2 px-2.5 text-slate-600 text-[11px]">
                          <div>
                            Width:{' '}
                            <button
                              onClick={() => setSelectedWidth(fabric.widthInches.toString())}
                              className="text-slate-800 font-mono font-bold hover:text-indigo-600 underline decoration-dotted"
                              title={`Filter by ${fabric.widthInches}" width`}
                            >
                              {fabric.widthInches}"
                            </button>
                          </div>
                          <div>
                            Weave:{' '}
                            <button
                              onClick={() => setSelectedWeave(fabric.weave)}
                              className="text-slate-800 font-medium hover:text-indigo-600 underline decoration-dotted"
                              title={`Filter by ${fabric.weave} weave`}
                            >
                              {fabric.weave}
                            </button>
                          </div>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span
                              className="w-2 h-2 rounded-full border border-slate-300 inline-block"
                              style={{ backgroundColor: fabric.colorHex }}
                            />
                            <button
                              onClick={() => setSelectedColor(fabric.color)}
                              className="text-[10px] truncate max-w-[80px] hover:text-indigo-600 text-slate-700"
                              title={`Filter by ${fabric.color}`}
                            >
                              {fabric.color}
                            </button>
                            {fabric.size && (
                              <span className="text-[10px] text-slate-500 font-mono">
                                · Size {fabric.size}
                              </span>
                            )}
                          </div>
                          {fabric.allowSingleBarcodeMultiVariant && fabric.variants && fabric.variants.length > 0 && (
                            <div className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                              {fabric.variants.length} Color/Size Variant{fabric.variants.length === 1 ? '' : 's'}
                            </div>
                          )}
                        </td>

                        {/* Origin / Supplier */}
                        <td className="py-2 px-2.5 text-[11px]">
                          {fabric.sourceType === 'own' ? (
                            <div>
                              <button
                                onClick={() => setSelectedSupplier('own_production')}
                                title="Click to filter products produced In-House"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer text-left"
                              >
                                <Factory className="w-2.5 h-2.5 text-amber-600" />
                                <span>In-House Mill</span>
                              </button>
                              {fabric.loomNumber && (
                                <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                                  Loom: {fabric.loomNumber}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div>
                              <button
                                onClick={() => {
                                  if (fabric.supplierId) {
                                    setSelectedSupplier(fabric.supplierId);
                                  } else {
                                    setSelectedSupplier('all_suppliers');
                                  }
                                }}
                                title={`Click to filter products from ${fabric.supplierName || 'this supplier'}`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer text-left max-w-full"
                              >
                                <Building2 className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                                <span className="truncate max-w-[125px]">{fabric.supplierName || 'Prestige Silk Mills'}</span>
                              </button>
                              {fabric.purchaseBillRef && (
                                <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                                  Ref: {fabric.purchaseBillRef}
                                </div>
                              )}
                              {fabric.overseasPricing?.isOverseas && (
                                <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded text-[9px] font-mono font-bold">
                                  <Plane className="w-2.5 h-2.5 text-blue-500" />
                                  <span>{fabric.overseasPricing.foreignCurrency} {fabric.overseasPricing.foreignBaseCost} → {fabric.overseasPricing.destinationCurrency || 'SLR'}</span>
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Tax Slab */}
                        <td className="py-2 px-2.5">
                          <button
                            onClick={() => setTaxSlabFilter(fabric.taxRatePercent.toString())}
                            title={`Click to filter by ${fabric.taxRatePercent}% GST`}
                            className={`px-1.5 py-0.2 rounded font-mono font-bold text-[10px] cursor-pointer hover:opacity-85 transition-opacity ${
                              fabric.taxRatePercent === 12
                                ? 'bg-purple-100 text-purple-800 border border-purple-200'
                                : fabric.taxRatePercent === 18
                                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            }`}
                          >
                            {fabric.taxRatePercent}% GST
                          </button>
                          <div className="text-[10px] text-slate-400 mt-0.5 font-mono">HSN: {fabric.hsnCode}</div>
                        </td>

                        {/* Rates */}
                        <td className="py-2 px-2.5 text-[11px]">
                          <div className="space-y-0.5 font-mono">
                            {canSeeCostPrice && (
                              <div className="text-slate-500">C: <strong className="text-slate-700">{currencySymbol}{Number(fabric.costPrice || 0).toFixed(2)}</strong></div>
                            )}
                            <div className="text-slate-500">W: <strong className="text-slate-700">{currencySymbol}{Number(fabric.wholesalePrice || 0).toFixed(2)}</strong></div>
                            <div className="text-slate-900 font-bold">R: {currencySymbol}{Number(fabric.retailPrice || 0).toFixed(2)}</div>
                            {((fabric.discountValue !== undefined && fabric.discountValue > 0) || Boolean(fabric.isOfferItem && fabric.offerDiscountPercent)) && (
                              <div className="pt-0.5">
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-900 border border-amber-300"
                                  title={`POS Barcode Scan Discount: ${fabric.discountType === 'fixed' ? `${currencySymbol}${fabric.discountValue?.toFixed(2)} OFF` : `${fabric.discountValue || fabric.offerDiscountPercent}% OFF`}`}
                                >
                                  <Tag className="w-2.5 h-2.5 text-amber-700" />
                                  <span>{fabric.discountType === 'fixed' ? `-${currencySymbol}${fabric.discountValue?.toFixed(2)}` : `-${fabric.discountValue || fabric.offerDiscountPercent}%`}</span>
                                </span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Location Stocks */}
                        {visibleLocations.map((loc) => {
                          const stock = getFabricBranchStock(fabric, loc.id);
                          const isLow = stock < 25;
                          const isSelected = selectedLocation === loc.id;
                          const isEditing = editingStockCell?.fabricId === fabric.id && editingStockCell?.locationId === loc.id;

                          return (
                            <td
                              key={loc.id}
                              className={`py-2 px-2 text-center font-mono ${
                                isSelected ? 'bg-indigo-50/70 border-x-2 border-indigo-200' : ''
                              }`}
                            >
                              {isEditing ? (
                                <div className="flex items-center justify-center gap-1">
                                  <input
                                    type="number"
                                    autoFocus
                                    step="0.5"
                                    min="0"
                                    value={inlineStockValue}
                                    onChange={(e) => setInlineStockValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        handleSaveInlineStock(fabric, loc.id, parseFloat(inlineStockValue) || 0);
                                      } else if (e.key === 'Escape') {
                                        setEditingStockCell(null);
                                      }
                                    }}
                                    className="w-14 px-1 py-0.5 bg-white border-2 border-indigo-600 rounded text-center text-xs font-mono font-bold text-indigo-950 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSaveInlineStock(fabric, loc.id, parseFloat(inlineStockValue) || 0)}
                                    className="p-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] cursor-pointer"
                                    title="Save stock"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingStockCell(null)}
                                    className="p-1 bg-slate-300 hover:bg-slate-400 text-slate-800 rounded text-[10px] cursor-pointer"
                                    title="Cancel"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex flex-col items-center group relative">
                                  <div className="flex items-center justify-center gap-1">
                                    <span
                                      className={`inline-block px-1.5 py-0.5 rounded font-bold text-xs ${
                                        isLow
                                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                          : isSelected
                                          ? 'bg-indigo-600 text-white shadow-xs'
                                          : 'text-slate-800 bg-slate-100'
                                      }`}
                                    >
                                      {fabric.unit === 'pieces' ? `${Math.round(stock)} pcs` : `${stock.toFixed(1)}m`}
                                    </span>

                                    {/* Quick Adjustment Controls */}
                                    {checkModuleFeature('inventory', 'edit_stock') && (
                                      <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity gap-0.5">
                                        <button
                                          type="button"
                                          onClick={() => handleQuickStockAdjust(fabric, loc.id, -1)}
                                          className="w-4 h-4 flex items-center justify-center rounded bg-slate-200 hover:bg-rose-100 hover:text-rose-700 text-slate-700 text-[10px] font-bold cursor-pointer"
                                          title={fabric.unit === 'pieces' ? `Subtract 1 pc from ${loc.code}` : `Subtract 1m from ${loc.code}`}
                                        >
                                          -
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleQuickStockAdjust(fabric, loc.id, 1)}
                                          className="w-4 h-4 flex items-center justify-center rounded bg-slate-200 hover:bg-emerald-100 hover:text-emerald-700 text-slate-700 text-[10px] font-bold cursor-pointer"
                                          title={fabric.unit === 'pieces' ? `Add 1 pc to ${loc.code}` : `Add 1m to ${loc.code}`}
                                        >
                                          +
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingStockCell({ fabricId: fabric.id, locationId: loc.id });
                                            setInlineStockValue(stock.toString());
                                          }}
                                          className="w-4 h-4 flex items-center justify-center rounded bg-slate-200 hover:bg-indigo-100 hover:text-indigo-700 text-slate-700 text-[9px] cursor-pointer"
                                          title="Directly edit stock meterage"
                                        >
                                          <Edit className="w-2.5 h-2.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
                            </td>
                          );
                        })}

                        {/* Total Stock */}
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <span className="font-extrabold font-mono text-xs sm:text-sm text-slate-900">
                            {fabric.unit === 'pieces' ? `${Math.round(totalQty)} pcs` : `${totalQty.toFixed(1)}m`}
                          </span>
                          {canSeeCostPrice && (
                            <span className="text-[10px] text-slate-400 block font-mono">
                              {currencySymbol}{(totalQty * (fabric.costPrice || 0)).toFixed(0)} cost
                            </span>
                          )}
                        </td>

                        {/* Product Actions */}
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              id={`inv-action-view-${fabric.id}`}
                              onClick={() => setAuditFabric(fabric)}
                              title="View full product lifecycle, supplier purchase bill, stock & PDF dossier"
                              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3 h-3 text-indigo-600" />
                              <span>View</span>
                            </button>
                            {(checkModuleFeature('inventory', 'edit_pricing') || checkModuleFeature('inventory', 'edit_stock')) && (
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(fabric)}
                                title="Edit product specs, pricing, stock, or image"
                                className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            )}
                            {checkModuleFeature('inventory', 'edit_stock') && (
                              <button
                                type="button"
                                onClick={() => setSettlementFabric(fabric)}
                                title="Bolt Settlement & Shrinkage Wastage Loss Write-Off"
                                className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Scissors className="w-3 h-3 text-amber-700" />
                                <span>Settle</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setInterBranchFabric(fabric)}
                              title="Check Stock Across All Branches & Request Transfer"
                              className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Building2 className="w-3 h-3 text-teal-700" />
                              <span>Branches</span>
                            </button>
                            {checkModuleFeature('inventory', 'delete_rolls') && (
                              <button
                                type="button"
                                onClick={() => handleOpenDelete(fabric)}
                                title="Delete fabric product"
                                className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            )}
                            {onOpenBarcodePrinter && checkPermission('canPrintBarcodes') && checkModuleFeature('barcodes', 'print_tags') && (
                              <button
                                type="button"
                                onClick={() => onOpenBarcodePrinter(fabric.id)}
                                title="Print roll barcode tags"
                                className="p-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded transition-colors cursor-pointer"
                              >
                                <Barcode className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Empty state when filters return 0 results */}
                  {filteredFabrics.length === 0 && (
                    <tr>
                      <td colSpan={7 + visibleLocations.length} className="py-12 text-center text-slate-500">
                        <div className="max-w-sm mx-auto space-y-2">
                          <Filter className="w-8 h-8 text-slate-300 mx-auto" />
                          <div className="font-bold text-slate-700 text-sm">No fabrics match this filter combination</div>
                          <p className="text-xs text-slate-400">
                            {filterSummaryDescription}
                          </p>
                          <button
                            onClick={handleResetFilters}
                            className="mt-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset All Filters</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>

                {/* Filtered Summary Table Footer */}
                {filteredFabrics.length > 0 && (
                  <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-mono text-xs">
                    <tr>
                      <td colSpan={5} className="py-2.5 px-3 font-sans">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-bold text-slate-900 text-xs">
                              {isFiltered ? 'Filtered Totals' : 'Inventory Totals'}: {filteredFabrics.length} of {fabrics.length} Line Items
                            </div>
                            <div className="text-[10px] text-slate-500 truncate max-w-sm">
                              {isFiltered ? filterSummaryDescription : isGlobalLocation ? 'All registered fabric products across all locations' : `Scoped to ${operationalLocation.name}`}
                            </div>
                          </div>
                          {isFiltered && (
                            <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 font-mono">
                              {filteredValuations.shareOfTotalCostPercent}% Store Share
                            </span>
                          )}
                        </div>
                      </td>
                      {visibleLocations.map((loc) => (
                        <td key={loc.id} className="py-2.5 px-2 text-center font-bold text-slate-900 bg-slate-200/40">
                          <div>{(locationMetersSum[loc.id] || 0).toFixed(1)}m</div>
                          <div className="text-[9px] text-slate-400 font-normal">{loc.code}</div>
                        </td>
                      ))}
                      <td className="py-2.5 px-3 text-right bg-indigo-50/50 border-l border-slate-200">
                        <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
                          {filteredValuations.effectiveMeters.toLocaleString()}m
                        </div>
                        <div className="text-[10px] text-emerald-700 font-bold">
                          {currencySymbol}{filteredValuations.effectiveCostValuation.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} cost
                        </div>
                        <div className="text-[10px] text-blue-700 font-semibold">
                          {currencySymbol}{filteredValuations.effectiveRetailValuation.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} ret
                        </div>
                      </td>
                      <td className="py-2.5 px-3 bg-slate-100"></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {filteredFabrics.length > 0 && (
              <div className="px-3 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-slate-600 font-medium">
                  Showing{' '}
                  <strong className="font-mono text-slate-900">
                    {(safeMatrixPage - 1) * matrixPageSize + 1}–
                    {Math.min(safeMatrixPage * matrixPageSize, filteredFabrics.length)}
                  </strong>{' '}
                  of <strong className="font-mono text-slate-900">{filteredFabrics.length}</strong> product{filteredFabrics.length === 1 ? '' : 's'}
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-500 flex items-center gap-1">
                    <span>Rows:</span>
                    <select
                      value={matrixPageSize}
                      onChange={(e) => setMatrixPageSize(Number(e.target.value) || 50)}
                      className="px-1.5 py-1 bg-white border border-slate-300 rounded text-xs font-mono font-semibold text-slate-800 cursor-pointer"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={250}>250</option>
                    </select>
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={safeMatrixPage <= 1}
                      onClick={() => setMatrixPage(1)}
                      className="px-2 py-1 bg-white border border-slate-300 rounded text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      First
                    </button>
                    <button
                      type="button"
                      disabled={safeMatrixPage <= 1}
                      onClick={() => setMatrixPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <span className="px-2 py-1 font-mono text-[11px] font-bold text-slate-800">
                      Page {safeMatrixPage} / {totalMatrixPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeMatrixPage >= totalMatrixPages}
                      onClick={() => setMatrixPage((p) => Math.min(totalMatrixPages, p + 1))}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      disabled={safeMatrixPage >= totalMatrixPages}
                      onClick={() => setMatrixPage(totalMatrixPages)}
                      className="px-2 py-1 bg-white border border-slate-300 rounded text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      Last
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: INTER-BRANCH STOCK TRANSFERS */}
      {activeSubTab === 'transfers' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">Inter-Location Transfer Dispatch Logs</h3>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveSubTab('bulk_csv')}
                className="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 font-bold rounded-md text-xs flex items-center gap-1 shadow-xs transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-purple-600" />
                <span>Bulk Transfer CSV</span>
              </button>
              <button
                onClick={() => setShowTransferModal(true)}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs flex items-center gap-1 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Transfer Order</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Transfer #</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">From Location</th>
                    <th className="py-2.5 px-3">To Destination</th>
                    <th className="py-2.5 px-3">Items</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {stockTransfers.map((trf) => {
                    const fromLoc = locations.find((l) => l.id === trf.fromLocationId);
                    const toLoc = locations.find((l) => l.id === trf.toLocationId);

                    return (
                      <tr key={trf.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2 px-3 font-mono font-bold text-slate-900">{trf.transferNumber}</td>
                        <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">{trf.date}</td>
                        <td className="py-2 px-3">
                          <span className="font-semibold text-slate-800">{fromLoc?.name}</span>
                          <span className="text-[10px] text-slate-400 block font-mono">{fromLoc?.code}</span>
                        </td>
                        <td className="py-2 px-3">
                          <span className="font-semibold text-slate-800">{toLoc?.name}</span>
                          <span className="text-[10px] text-slate-400 block font-mono">{toLoc?.code}</span>
                        </td>
                        <td className="py-2 px-3">
                          {trf.items.map((it, i) => (
                            <div key={i} className="text-slate-700">
                              <strong className="font-mono">{it.quantity}m</strong> • {it.fabricName}
                            </div>
                          ))}
                          {trf.notes && <div className="text-[10px] text-slate-400 italic mt-0.5">"{trf.notes}"</div>}
                        </td>
                        <td className="py-2 px-3">
                          {trf.status === 'received' ? (
                            <span className="px-2 py-0.2 rounded-full text-emerald-800 bg-emerald-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                              <CheckCircle className="w-3 h-3" />
                              Received
                            </span>
                          ) : (
                            <span className="px-2 py-0.2 rounded-full text-indigo-800 bg-indigo-100 font-bold text-[10px] flex items-center gap-1 w-fit">
                              <Clock className="w-3 h-3" />
                              In Transit
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {trf.status === 'in_transit' && (
                            <button
                              onClick={() => receiveStockTransfer(trf.id)}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-xs transition-colors flex items-center gap-1 ml-auto"
                            >
                              <PackageCheck className="w-3 h-3" />
                              Accept Stock
                            </button>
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
      )}

      {/* SUBTAB 3: BULK CSV IMPORT & TRANSFER */}
      {activeSubTab === 'bulk_csv' && (
        <BulkCsvManager
          onNavigateToMatrix={() => setActiveSubTab('matrix')}
          onNavigateToTransfers={() => setActiveSubTab('transfers')}
        />
      )}

      {/* MODAL: INITIATE INTER-BRANCH TRANSFER */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-lg max-w-md w-full p-4 shadow-xl border border-slate-200 space-y-3 animate-in zoom-in duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">INITIATE BRANCH STOCK TRANSFER</h3>
                <p className="text-[11px] text-slate-500">Relocate fabric rolls between stores or warehouses</p>
              </div>
              <button
                onClick={() => setShowTransferModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Bulk Transfer tip */}
            <div className="bg-purple-50/80 border border-purple-200 rounded-lg p-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-purple-600 shrink-0" />
                <span className="text-[11px] text-purple-950">
                  Moving multiple items across branches? Use <strong>Bulk Transfer CSV</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTransferModal(false);
                  setActiveSubTab('bulk_csv');
                }}
                className="px-2 py-1 bg-purple-700 hover:bg-purple-800 text-white font-bold rounded text-[10px] whitespace-nowrap shadow-2xs transition-colors"
              >
                Bulk CSV Mode
              </button>
            </div>

            <form onSubmit={handleDispatchTransfer} className="space-y-2.5 text-xs">
              {transferError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-[11px] font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{transferError}</span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">From (Origin)</label>
                  <select
                    value={transferFromLoc}
                    onChange={(e) => setTransferFromLoc(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium focus:outline-none focus:bg-white"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">To (Destination)</label>
                  <select
                    value={transferToLoc}
                    onChange={(e) => setTransferToLoc(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium focus:outline-none focus:bg-white"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Select Fabric Lot to Move</label>
                <select
                  value={transferFabricId}
                  onChange={(e) => setTransferFabricId(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-medium focus:outline-none focus:bg-white"
                >
                  {fabrics.map((fab) => {
                    const sourceQty = fab.stockByLocation[transferFromLoc] || 0;
                    return (
                      <option key={fab.id} value={fab.id}>
                        {fab.name} (Avail: {sourceQty}m)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Transfer Quantity (Meters)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  required
                  value={transferMeters}
                  onChange={(e) => setTransferMeters(parseFloat(e.target.value) || 0)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono font-bold focus:outline-none focus:bg-white"
                />
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Transfer Notes / Reason</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Urgent bridal restocking for weekend client order..."
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:outline-none focus:bg-white"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTransferModal(false)}
                  className="flex-1 py-1.5 border border-slate-300 text-slate-700 font-semibold rounded-md text-xs hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs shadow-xs transition-colors"
                >
                  Dispatch Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD NEW FABRIC ITEM */}
      {showAddFabricModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-5xl w-full p-4 shadow-2xl border border-slate-200 space-y-3 animate-in zoom-in duration-150 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-900 text-sm">REGISTER NEW PRODUCT (FABRIC / READY-MADE)</h3>
                {stagedProducts.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-300">
                    {stagedProducts.length} in queue
                  </span>
                )}
              </div>
              <button
                onClick={() => setShowAddFabricModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Bulk CSV tip */}
            <div className="bg-indigo-50/80 border border-indigo-200/80 rounded-lg p-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-indigo-600 shrink-0" />
                <span className="text-[11px] text-indigo-950">
                  Adding multiple fabrics or purchase bills? Use <strong>Bulk CSV Upload</strong> to auto-generate supplier accounts and branch stocks in one batch.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddFabricModal(false);
                  setActiveSubTab('bulk_csv');
                }}
                className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-[10px] whitespace-nowrap shadow-2xs transition-colors"
              >
                Open CSV Hub
              </button>
            </div>

            <form onSubmit={handleSaveNewFabric} className="space-y-2.5 text-xs">
              {addFabricError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{addFabricError}</span>
                </div>
              )}
              {/* Product Sourcing Origin Selector */}
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-slate-800 font-bold text-xs flex items-center gap-1.5">
                    <span>Product Sourcing Origin *</span>
                  </label>
                  <span className="text-[10px] text-slate-500">Track origin for inventory & accounts</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    id="btn-source-supplier"
                    onClick={() => setNewFabric({ ...newFabric, sourceType: 'supplier' })}
                    className={`p-2 rounded-lg border text-left flex items-center gap-2 transition-all ${
                      newFabric.sourceType === 'supplier'
                        ? 'bg-indigo-50 border-indigo-600 text-indigo-900 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Building2
                      className={`w-4 h-4 ${
                        newFabric.sourceType === 'supplier' ? 'text-indigo-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="font-bold text-xs">Sourced from Supplier / Mill</div>
                      <div className="text-[10px] text-slate-500">Bought from external textile vendor</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    id="btn-source-own"
                    onClick={() => setNewFabric({ ...newFabric, sourceType: 'own' })}
                    className={`p-2 rounded-lg border text-left flex items-center gap-2 transition-all ${
                      newFabric.sourceType === 'own'
                        ? 'bg-indigo-50 border-indigo-600 text-indigo-900 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Factory
                      className={`w-4 h-4 ${
                        newFabric.sourceType === 'own' ? 'text-indigo-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <div className="font-bold text-xs">Our Own In-House Production</div>
                      <div className="text-[10px] text-slate-500">Woven on merchant's own looms</div>
                    </div>
                  </button>
                </div>

                {newFabric.sourceType === 'supplier' ? (
                  <div className="space-y-2 pt-1 border-t border-slate-200">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                          Select Supplier / Mill *
                        </label>
                        <select
                          value={newFabric.supplierId}
                          onChange={(e) => setNewFabric({ ...newFabric, supplierId: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:outline-none"
                        >
                          {suppliers.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.category}) - Due: {currencySymbol}{(s.outstandingPayable || 0).toFixed(0)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                          Supplier Invoice / Bill Ref
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. INV-2026-8812"
                          value={newFabric.purchaseBillRef}
                          onChange={(e) => setNewFabric({ ...newFabric, purchaseBillRef: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-mono text-xs focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="p-2 bg-indigo-50/70 rounded border border-indigo-100 space-y-1.5">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newFabric.recordInSupplierAccount}
                          onChange={(e) =>
                            setNewFabric({ ...newFabric, recordInSupplierAccount: e.target.checked })
                          }
                          className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                        />
                        <span className="font-bold text-indigo-900 text-xs">
                          Record in Supplier Account for Financial & Payment Tracking
                        </span>
                      </label>

                      {newFabric.recordInSupplierAccount && (
                        <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                          <div>
                            <span className="text-slate-600 block mb-0.5 font-semibold">Payment Settlement:</span>
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1 cursor-pointer">
                                <input
                                  type="radio"
                                  name="modalPayStatus"
                                  checked={newFabric.paymentStatus === 'credit'}
                                  onChange={() => setNewFabric({ ...newFabric, paymentStatus: 'credit' })}
                                />
                                <span className="font-bold text-rose-700">Credit (Pay Later)</span>
                              </label>
                              <label className="flex items-center gap-1 cursor-pointer">
                                <input
                                  type="radio"
                                  name="modalPayStatus"
                                  checked={newFabric.paymentStatus === 'paid'}
                                  onChange={() => setNewFabric({ ...newFabric, paymentStatus: 'paid' })}
                                />
                                <span className="font-bold text-emerald-700">Immediate Paid</span>
                              </label>
                            </div>
                          </div>

                          {newFabric.paymentStatus === 'paid' && (
                            <div>
                              <span className="text-slate-600 block mb-0.5 font-semibold">Paid Via:</span>
                              <select
                                value={newFabric.paymentMethod}
                                onChange={(e) =>
                                  setNewFabric({ ...newFabric, paymentMethod: e.target.value as any })
                                }
                                className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs"
                              >
                                <option value="bank_transfer">Bank Wire / Transfer</option>
                                <option value="cash">Cash Register Outflow</option>
                                <option value="cheque">Company Cheque</option>
                              </select>
                              {newFabric.paymentMethod === 'cash' && (
                                <p className="text-[10px] font-mono text-emerald-700 font-semibold mt-1">
                                  Drawer Cash ({operationalLocation.name}): {currencySymbol}{Number(getRegisterBalance(operationalLocation.id) || 0).toFixed(2)}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 pt-1 border-t border-slate-200">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                          Loom / Production Machine ID
                        </label>
                        <input
                          type="text"
                          placeholder="LOOM-04 (Air-jet Section)"
                          value={newFabric.loomNumber}
                          onChange={(e) => setNewFabric({ ...newFabric, loomNumber: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-mono text-xs focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                          Production Remarks
                        </label>
                        <input
                          type="text"
                          placeholder="In-house weave finished on 100% Jacquard setup"
                          value={newFabric.sourcingNotes}
                          onChange={(e) => setNewFabric({ ...newFabric, sourcingNotes: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Product Type Classification: Yards vs Ready-Made */}
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-800 font-bold text-xs flex items-center gap-1.5">
                    <span>Product Classification & Unit *</span>
                  </label>
                  <span className="text-[10px] text-slate-500 font-medium">
                    {newFabric.productType === 'yards' ? 'Cut fabric length sold per yard' : 'Stitched garment or individual piece'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewFabric({ ...newFabric, productType: 'yards', unit: 'yards' })}
                    className={`p-2.5 rounded-lg border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      newFabric.productType === 'yards'
                        ? 'bg-blue-50 border-blue-600 text-blue-900 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Scissors className={`w-4 h-4 ${newFabric.productType === 'yards' ? 'text-blue-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="font-bold text-xs">Yards (Fabric by Length)</div>
                      <div className="text-[10px] text-slate-500">Continuous roll/bolt sold per yard</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewFabric({ ...newFabric, productType: 'ready_made', unit: 'pieces' })}
                    className={`p-2.5 rounded-lg border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      newFabric.productType === 'ready_made'
                        ? 'bg-amber-50 border-amber-600 text-amber-900 shadow-xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Shirt className={`w-4 h-4 ${newFabric.productType === 'ready_made' ? 'text-amber-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="font-bold text-xs">Ready-Made (Garment / Piece)</div>
                      <div className="text-[10px] text-slate-500">Suits, sarees, shirts sold per piece</div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Product Name *</label>
                  <input
                    type="text"
                    required
                    placeholder={newFabric.productType === 'ready_made' ? 'e.g. Royal Silk Sherwani' : 'e.g. Royal Organza Tissue'}
                    value={newFabric.name}
                    onChange={(e) => setNewFabric({ ...newFabric, name: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:outline-none focus:bg-white text-xs"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-0.5">
                    <label className="text-slate-700 font-semibold text-[11px] flex items-center gap-1">
                      <Barcode className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Barcode *</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleSetAutoBarcode}
                        className="text-[10px] px-1.5 py-0.2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded border border-indigo-200 transition-colors cursor-pointer"
                        title="Auto-sequence from typed barcode or last sequence"
                      >
                        +Seq
                      </button>
                      <button
                        type="button"
                        onClick={handleSetRandomBarcode}
                        className="text-[10px] px-1.5 py-0.2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded border border-slate-300 transition-colors cursor-pointer"
                        title="Generate random barcode"
                      >
                        Random
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Enter or generate barcode"
                    value={newFabric.barcode}
                    onChange={(e) => setNewFabric({ ...newFabric, barcode: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-indigo-50/50 border border-indigo-300 rounded text-indigo-950 font-mono font-bold focus:outline-none focus:bg-white text-xs"
                  />
                </div>

                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                    Item Code / SKU <span className="text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Optional (defaults to Barcode)"
                    value={newFabric.code}
                    onChange={(e) => setNewFabric({ ...newFabric, code: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 uppercase font-mono focus:outline-none focus:bg-white text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Category</label>
                  <select
                    value={newFabric.category}
                    onChange={(e) => setNewFabric({ ...newFabric, category: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:outline-none focus:bg-white"
                  >
                    {availableCategories.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Weave Type</label>
                  <select
                    value={newFabric.weave}
                    onChange={(e) => setNewFabric({ ...newFabric, weave: e.target.value as any })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:outline-none focus:bg-white"
                  >
                    <option value="Plain">Plain</option>
                    <option value="Satin">Satin</option>
                    <option value="Twill">Twill</option>
                    <option value="Jacquard">Jacquard</option>
                    <option value="Handloom">Handloom</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Tax Slab</label>
                  <select
                    value={newFabric.taxRatePercent}
                    onChange={(e) => setNewFabric({ ...newFabric, taxRatePercent: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-bold font-mono focus:outline-none focus:bg-white"
                  >
                    <option value={5}>5% Standard Fabric</option>
                    <option value={12}>12% Luxury / Brocade</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Color Name</label>
                  <input
                    type="text"
                    placeholder="Teal Peacock"
                    value={newFabric.color}
                    onChange={(e) => setNewFabric({ ...newFabric, color: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Size (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. L, XL, 42, 6 Yards"
                    value={newFabric.size}
                    onChange={(e) => setNewFabric({ ...newFabric, size: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Roll / Bolt ID</label>
                  <input
                    type="text"
                    placeholder="R-9901"
                    value={newFabric.rollId}
                    onChange={(e) => setNewFabric({ ...newFabric, rollId: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 uppercase font-mono focus:outline-none focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">Batch / Lot #</label>
                  <input
                    type="text"
                    placeholder="BT-2026-X"
                    value={newFabric.batchNumber}
                    onChange={(e) => setNewFabric({ ...newFabric, batchNumber: e.target.value })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 uppercase font-mono focus:outline-none focus:bg-white"
                  />
                </div>
              </div>

              {/* Optional Shelf-Life Dates (MFD / EXP for packaged retail e.g. diapers, baby care) */}
              <div className="p-2.5 bg-amber-50/40 rounded-lg border border-amber-200/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold text-slate-800">
                      Manufacture &amp; Expiry Dates <span className="text-slate-500 font-normal">(Optional — Diapers, Care Packs &amp; Shelf-Life Items)</span>
                    </span>
                  </div>
                  {newFabric.expiryDate && (() => {
                    const expPreview = getProductExpiryStatus(
                      newFabric.expiryDate,
                      storeSettings.alertSettings?.expiryLookaheadDays ?? 30
                    );
                    if (expPreview.status === 'expired') {
                      return (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold font-mono">
                          EXPIRED ({expPreview.daysRemaining === 0 ? 'Today' : `${Math.abs(expPreview.daysRemaining || 0)}d ago`})
                        </span>
                      );
                    }
                    if (expPreview.status === 'expiring_soon') {
                      return (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold font-mono">
                          Expiring in {expPreview.daysRemaining}d
                        </span>
                      );
                    }
                    if (expPreview.status === 'fresh') {
                      return (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold font-mono">
                          Fresh ({expPreview.daysRemaining}d left)
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                      Manufacture Date (MFD)
                    </label>
                    <input
                      type="date"
                      value={newFabric.mfdDate}
                      onChange={(e) => setNewFabric({ ...newFabric, mfdDate: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                      Expiry / Best-Before Date (EXP)
                    </label>
                    <input
                      type="date"
                      value={newFabric.expiryDate}
                      onChange={(e) => setNewFabric({ ...newFabric, expiryDate: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>
                {newFabric.mfdDate && newFabric.expiryDate && newFabric.expiryDate < newFabric.mfdDate && (
                  <p className="text-[10.5px] font-semibold text-rose-700">
                    Warning: Expiry Date is earlier than Manufacture Date (MFD).
                  </p>
                )}
              </div>

              {/* Optional Single-Barcode Multi-Variant (Colors & Sizes) Configuration */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Single Barcode · Multi-Variant (Colors &amp; Sizes)
                    </div>
                    <div className="text-[10.5px] text-slate-500">
                      Optional: Share one parent barcode across multiple color &amp; size combinations. Branch totals roll up automatically.
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={newFabric.allowSingleBarcodeMultiVariant}
                      onChange={(e) =>
                        setNewFabric((prev) => ({
                          ...prev,
                          allowSingleBarcodeMultiVariant: e.target.checked,
                        }))
                      }
                      className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                    />
                    <span>Enable Multi-Variant Matrix</span>
                  </label>
                </div>

                {newFabric.allowSingleBarcodeMultiVariant && (
                  <div className="pt-2 border-t border-slate-200 space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end bg-white p-2.5 rounded-lg border border-slate-200">
                      <div>
                        <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Color *</label>
                        <div className="flex items-center gap-1">
                          <input
                            type="color"
                            value={variantDraft.colorHex}
                            onChange={(e) => setVariantDraft({ ...variantDraft, colorHex: e.target.value })}
                            className="w-7 h-7 p-0.5 border border-slate-300 rounded cursor-pointer shrink-0"
                          />
                          <input
                            type="text"
                            placeholder="Crimson"
                            value={variantDraft.color}
                            onChange={(e) => setVariantDraft({ ...variantDraft, color: e.target.value })}
                            className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Size</label>
                        <input
                          type="text"
                          placeholder="M / XL / Free"
                          value={variantDraft.size}
                          onChange={(e) => setVariantDraft({ ...variantDraft, size: e.target.value })}
                          className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Variant SKU</label>
                        <input
                          type="text"
                          placeholder="Optional"
                          value={variantDraft.sku}
                          onChange={(e) => setVariantDraft({ ...variantDraft, sku: e.target.value })}
                          className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">Retail Override</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder={`${newFabric.retailPrice || 0}`}
                          value={variantDraft.retailPrice}
                          onChange={(e) => setVariantDraft({ ...variantDraft, retailPrice: e.target.value })}
                          className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-slate-600 block mb-0.5">
                          Qty ({locations.find((l) => l.id === selectedInwardLocId)?.code || 'Branch'})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={variantDraft.qty}
                          onChange={(e) => setVariantDraft({ ...variantDraft, qty: e.target.value })}
                          className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded font-mono text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const colorName = variantDraft.color.trim() || newFabric.color.trim() || 'Default';
                          const sizeName = variantDraft.size.trim() || 'Free';
                          const qtyNum = Math.max(0, parseFloat(variantDraft.qty) || 0);
                          const newVar: ProductVariant = {
                            id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                            color: colorName,
                            colorHex: variantDraft.colorHex || newFabric.colorHex,
                            size: sizeName,
                            sku: variantDraft.sku.trim() || undefined,
                            retailPrice: variantDraft.retailPrice ? Number(variantDraft.retailPrice) : undefined,
                            costPrice: variantDraft.costPrice ? Number(variantDraft.costPrice) : undefined,
                            wholesalePrice: variantDraft.wholesalePrice ? Number(variantDraft.wholesalePrice) : undefined,
                            stockByLocation: {
                              [selectedInwardLocId]: qtyNum,
                            },
                          };
                          const nextVariants = [...newFabric.variants, newVar];
                          const rolledUp = recomputeFabricStockFromVariants(nextVariants, locations);
                          setNewFabric((prev) => ({
                            ...prev,
                            variants: nextVariants,
                            stock: rolledUp,
                          }));
                          setVariantDraft((d) => ({ ...d, size: '', sku: '' }));
                        }}
                        className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-xs cursor-pointer"
                      >
                        + Add Variant
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      <span className="text-slate-500 font-semibold mr-1">Quick Size:</span>
                      {['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free'].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setVariantDraft((d) => ({ ...d, size: sz }))}
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono cursor-pointer ${
                            variantDraft.size === sz
                              ? 'bg-indigo-600 text-white border-indigo-600 font-bold'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>

                    {newFabric.variants.length > 0 && (
                      <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-100 text-slate-600 font-semibold border-b border-slate-200">
                            <tr>
                              <th className="py-1.5 px-2">Color</th>
                              <th className="py-1.5 px-2">Size</th>
                              <th className="py-1.5 px-2">SKU</th>
                              <th className="py-1.5 px-2 text-right">Retail Override</th>
                              <th className="py-1.5 px-2">Branch Qty ({locations.find((l) => l.id === selectedInwardLocId)?.code || 'Target'})</th>
                              <th className="py-1.5 px-2 text-right">Remove</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {newFabric.variants.map((v, vIdx) => (
                              <tr key={v.id}>
                                <td className="py-1.5 px-2 flex items-center gap-1.5">
                                  <span
                                    className="w-3 h-3 rounded-full border border-slate-300 inline-block shrink-0"
                                    style={{ backgroundColor: v.colorHex || '#64748b' }}
                                  />
                                  <span className="font-semibold text-slate-800">{v.color}</span>
                                </td>
                                <td className="py-1.5 px-2 font-mono">{v.size}</td>
                                <td className="py-1.5 px-2 font-mono text-slate-500">{v.sku || '—'}</td>
                                <td className="py-1.5 px-2 text-right font-mono">
                                  {v.retailPrice != null ? `${currencySymbol}${v.retailPrice.toFixed(2)}` : 'Base'}
                                </td>
                                <td className="py-1.5 px-2">
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={v.stockByLocation[selectedInwardLocId] ?? 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, parseFloat(e.target.value) || 0);
                                      const nextVariants = newFabric.variants.map((item, i) =>
                                        i === vIdx
                                          ? {
                                              ...item,
                                              stockByLocation: {
                                                ...item.stockByLocation,
                                                [selectedInwardLocId]: val,
                                              },
                                            }
                                          : item
                                      );
                                      const rolledUp = recomputeFabricStockFromVariants(nextVariants, locations);
                                      setNewFabric((prev) => ({
                                        ...prev,
                                        variants: nextVariants,
                                        stock: rolledUp,
                                      }));
                                    }}
                                    className="w-20 px-2 py-0.5 border border-slate-300 rounded font-mono text-xs"
                                  />
                                </td>
                                <td className="py-1.5 px-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextVariants = newFabric.variants.filter((item) => item.id !== v.id);
                                      const rolledUp =
                                        nextVariants.length > 0
                                          ? recomputeFabricStockFromVariants(nextVariants, locations)
                                          : {};
                                      setNewFabric((prev) => ({
                                        ...prev,
                                        variants: nextVariants,
                                        stock: nextVariants.length > 0 ? rolledUp : prev.stock,
                                      }));
                                    }}
                                    className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
                                    title="Remove variant"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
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

              {/* Product Image Uploader with File Drop & Swatch Presets */}
              <ProductImageUploader
                value={newFabric.featuredImage}
                onChange={(img) => setNewFabric({ ...newFabric, featuredImage: img })}
                label="Fabric Product Image (File Upload, Drag & Drop, or URL)"
              />

              {/* Overseas Import & Currency Converter Toggle (Requirement 8a) */}
              <div className="p-3 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Plane className="w-4 h-4 text-blue-600" />
                    <div>
                      <div className="text-xs font-bold text-slate-900 flex items-center gap-1">
                        <span>Overseas / Imported Product</span>
                        <span className="text-[10px] px-1.5 py-0.2 bg-blue-200 text-blue-800 font-bold rounded-full">
                          Multi-Currency & Tax/VAT
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Manually enter foreign currency, exchange rate, and tax/VAT converted to destination currency
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsOverseasProduct(!isOverseasProduct)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                      isOverseasProduct
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>{isOverseasProduct ? 'Overseas Sourcing Enabled' : 'Enable Overseas Converter'}</span>
                  </button>
                </div>

                {isOverseasProduct && (
                  <div className="pt-2 border-t border-blue-200/80 space-y-3 animate-in fade-in duration-150">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {/* Foreign Currency */}
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-0.5">
                          Foreign Currency (Source)
                        </label>
                        <select
                          value={foreignCurrency}
                          onChange={(e) => setForeignCurrency(e.target.value)}
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs font-bold text-slate-800 focus:outline-none"
                        >
                          <option value="USD">USD ($ - US Dollar)</option>
                          <option value="EUR">EUR (€ - Euro)</option>
                          <option value="GBP">GBP (£ - British Pound)</option>
                          <option value="INR">INR (₹ - Indian Rupee)</option>
                          <option value="CNY">CNY (¥ - Chinese Yuan)</option>
                          <option value="AED">AED (د.إ - UAE Dirham)</option>
                          <option value="SGD">SGD (S$ - Singapore Dollar)</option>
                          <option value="JPY">JPY (¥ - Japanese Yen)</option>
                          <option value="OTHER">Custom / Manual Currency...</option>
                        </select>
                        {foreignCurrency === 'OTHER' && (
                          <input
                            type="text"
                            placeholder="e.g. THB, AUD, MYR"
                            value={customForeignCurrency}
                            onChange={(e) => setCustomForeignCurrency(e.target.value)}
                            className="w-full mt-1 px-2 py-1 bg-white border border-blue-300 rounded text-xs font-mono uppercase"
                          />
                        )}
                      </div>

                      {/* Foreign Base Price */}
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-0.5">
                          Foreign Unit Price ({effectiveForeignCurrency})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={foreignBasePrice}
                          onChange={(e) => setForeignBasePrice(parseFloat(e.target.value) || 0)}
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs font-mono font-bold text-slate-900 focus:outline-none"
                        />
                      </div>

                      {/* Exchange Rate */}
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-0.5">
                          Exchange Rate (1 {effectiveForeignCurrency} = ?)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={exchangeRate}
                          onChange={(e) => setExchangeRate(parseFloat(e.target.value) || 0)}
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs font-mono font-bold text-slate-900 focus:outline-none"
                        />
                      </div>

                      {/* Destination Currency */}
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-0.5">
                          Destination Currency
                        </label>
                        <select
                          value={destinationCurrency}
                          onChange={(e) => setDestinationCurrency(e.target.value)}
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs font-bold text-slate-800 focus:outline-none"
                        >
                          {storeSettings?.currencyCode && (
                            <option value={storeSettings.currencyCode}>
                              {storeSettings.currencyCode} ({storeSettings.currencySymbol || 'Rs'} - Store Base Currency)
                            </option>
                          )}
                          <option value="USD">USD ($ - US Dollar)</option>
                          <option value="SLR">SLR / LKR (Rs - Sri Lankan Rupee)</option>
                          <option value="EUR">EUR (€ - Euro)</option>
                          <option value="INR">INR (₹ - Indian Rupee)</option>
                          <option value="GBP">GBP (£ - British Pound)</option>
                          <option value="AED">AED (د.إ - UAE Dirham)</option>
                          <option value="OTHER">Custom Currency...</option>
                        </select>
                        {destinationCurrency === 'OTHER' && (
                          <input
                            type="text"
                            placeholder="e.g. CAD, PKR"
                            value={customDestCurrency}
                            onChange={(e) => setCustomDestCurrency(e.target.value)}
                            className="w-full mt-1 px-2 py-1 bg-white border border-blue-300 rounded text-xs font-mono uppercase"
                          />
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-0.5">
                          Tax & VAT Percentage (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={taxVatPercent}
                          onChange={(e) => setTaxVatPercent(parseFloat(e.target.value) || 0)}
                          placeholder="18% VAT"
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs font-mono font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block mb-0.5">
                          Import Duty / Freight & Clearance (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={customsDutyPercent}
                          onChange={(e) => setCustomsDutyPercent(parseFloat(e.target.value) || 0)}
                          placeholder="5% Duty"
                          className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs font-mono font-semibold"
                        />
                      </div>
                    </div>

                    {/* Converted Calculation Summary */}
                    <div className="p-2.5 bg-white rounded-lg border border-blue-200 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="text-[10px] text-slate-500">
                          Base Converted: <span className="font-mono font-bold text-slate-800">{effectiveDestCurrency} {overseasBaseInDest.toFixed(2)}</span>
                          {' '}+ Tax/VAT/Duty ({taxVatPercent + customsDutyPercent}%): <span className="font-mono font-bold text-slate-800">+{effectiveDestCurrency} {overseasTaxAmount.toFixed(2)}</span>
                        </div>
                        <div className="font-bold text-blue-950 flex items-center gap-1.5">
                          <Calculator className="w-3.5 h-3.5 text-blue-600" />
                          <span>Landed Unit Cost in {effectiveDestCurrency}:</span>
                          <span className="font-mono text-sm font-black text-blue-700">
                            {effectiveDestCurrency} {overseasLandedUnitCost.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const cost = overseasLandedUnitCost;
                          setNewFabric({
                            ...newFabric,
                            costPrice: cost,
                            wholesalePrice: Math.round(cost * 1.25 * 100) / 100,
                            retailPrice: Math.round(cost * 1.5 * 100) / 100,
                          });
                        }}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-xs flex items-center gap-1 cursor-pointer shadow-2xs"
                      >
                        <span>Apply to Cost & Set Margins</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                    Cost Price ({currencySymbol}{newFabric.unit === 'pieces' ? '/pc' : '/yd'})
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={newFabric.costPrice}
                    onChange={(e) => setNewFabric({ ...newFabric, costPrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono font-semibold focus:outline-none focus:bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                    Wholesale Price ({currencySymbol}{newFabric.unit === 'pieces' ? '/pc' : '/yd'})
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={newFabric.wholesalePrice}
                    onChange={(e) => setNewFabric({ ...newFabric, wholesalePrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono font-semibold focus:outline-none focus:bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="text-slate-700 font-semibold block mb-0.5 text-[11px]">
                    Retail Price ({currencySymbol}{newFabric.unit === 'pieces' ? '/pc' : '/yd'})
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={newFabric.retailPrice}
                    onChange={(e) => setNewFabric({ ...newFabric, retailPrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono font-bold focus:outline-none focus:bg-white text-xs"
                  />
                </div>
              </div>

              {(() => {
                const belowCostWarnings = detectBelowCostProductPricing({
                  name: newFabric.name || 'New Product',
                  costPrice: newFabric.costPrice,
                  wholesalePrice: newFabric.wholesalePrice,
                  retailPrice: newFabric.retailPrice,
                  variants: newFabric.variants,
                });
                if (belowCostWarnings.length === 0) return null;
                return (
                  <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-950 text-[11px] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">Below-Cost Pricing Warning:</span>{' '}
                      <span>
                        {belowCostWarnings
                          .map((w) => `${w.priceType.replace('_', ' ')} (${currencySymbol}${w.attemptedPrice.toFixed(2)} < cost ${currencySymbol}${w.costPrice.toFixed(2)})`)
                          .join(', ')}. Saving will log an alert to Staff Activity &amp; Manager Dashboard.
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* DYNAMIC STOCK ALLOCATION ACROSS LOCATIONS (NO HARDCODED VALUES) */}
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="text-slate-800 font-bold text-xs flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Initial Stock Inwarding ({newFabric.unit === 'pieces' ? 'Pieces' : 'Yards'})</span>
                    </label>
                    <p className="text-[10px] text-slate-500">
                      Allocate starting stock to your active branch or distribute across multiple branches.
                    </p>
                  </div>

                  {/* Mode Toggle */}
                  <div className="flex items-center bg-white border border-slate-300 rounded p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setStockAllocationMode('single')}
                      className={`px-2 py-0.5 rounded font-medium transition-colors ${
                        stockAllocationMode === 'single'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Single Branch
                    </button>
                    <button
                      type="button"
                      onClick={() => setStockAllocationMode('breakdown')}
                      className={`px-2 py-0.5 rounded font-medium transition-colors ${
                        stockAllocationMode === 'breakdown'
                          ? 'bg-indigo-600 text-white font-bold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Branch Matrix ({locations.length})
                    </button>
                  </div>
                </div>

                {stockAllocationMode === 'single' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="text-slate-600 font-semibold block mb-0.5 text-[10px]">
                        Target Inward Branch
                      </label>
                      <select
                        value={selectedInwardLocId}
                        onChange={(e) => {
                          const newLocId = e.target.value;
                          const currentQty = newFabric.stock[selectedInwardLocId] || 0;
                          setSelectedInwardLocId(newLocId);
                          setNewFabric((prev) => ({
                            ...prev,
                            stock: {
                              [newLocId]: currentQty,
                            },
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500 focus:outline-none"
                      >
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name} ({loc.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-slate-600 font-semibold block mb-0.5 text-[10px]">
                        Quantity to Inward ({newFabric.unit === 'pieces' ? 'Pcs' : 'Yds'})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={newFabric.stock[selectedInwardLocId] ?? ''}
                        placeholder="0"
                        onChange={(e) => {
                          const val = parseFloat(e.target.value) || 0;
                          setNewFabric((prev) => ({
                            ...prev,
                            stock: {
                              [selectedInwardLocId]: val,
                            },
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded text-slate-900 font-mono font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="pt-1 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {locations.map((loc) => {
                        const qty = newFabric.stock[loc.id] ?? 0;
                        return (
                          <div key={loc.id} className="p-2 bg-white rounded border border-slate-200 space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-slate-800 truncate">{loc.name}</span>
                              <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1 rounded">{loc.code}</span>
                            </div>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={qty === 0 ? '' : qty}
                              placeholder="0"
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                setNewFabric((prev) => ({
                                  ...prev,
                                  stock: {
                                    ...prev.stock,
                                    [loc.id]: val,
                                  },
                                }));
                              }}
                              className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono text-xs focus:bg-white focus:outline-none"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Stock Inward Summary Footer */}
                {(() => {
                  const effectiveStockMap =
                    newFabric.allowSingleBarcodeMultiVariant && newFabric.variants.length > 0
                      ? recomputeFabricStockFromVariants(newFabric.variants, locations)
                      : newFabric.stock;
                  const totalUnits = (Object.values(effectiveStockMap) as number[]).reduce((a, b) => a + (Number(b) || 0), 0);
                  const totalValuation = (newFabric.costPrice || 0) * totalUnits;
                  return (
                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-600">Total Inward Units:</span>
                        <span className="font-mono font-bold px-2 py-0.5 bg-indigo-100 text-indigo-900 rounded text-xs">
                          {totalUnits} {newFabric.unit}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-600">Total Stock Cost:</span>
                        <span className="font-mono font-bold text-emerald-700 text-xs">
                          {currencySymbol}{totalValuation.toFixed(2)}
                        </span>
                      </div>

                      {newFabric.sourceType === 'supplier' && newFabric.recordInSupplierAccount && totalUnits > 0 && (
                        <div className="w-full text-[10px] text-slate-600 flex items-center gap-1 bg-white p-1.5 rounded border border-slate-200">
                          <Receipt className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span>
                            Posts a <strong>{currencySymbol}{totalValuation.toFixed(2)}</strong> {newFabric.paymentStatus === 'credit' ? 'payable credit bill' : 'paid voucher'} to {suppliers.find(s => s.id === newFabric.supplierId)?.name || 'supplier'} account for {totalUnits} {newFabric.unit}.
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* CSV-STYLE TEMPORARY STAGING LIST & BILL SUMMARY */}
              {stagedProducts.length > 0 && (() => {
                const totalStagedUnits = stagedProducts.reduce((acc, it) => acc + it.totalUnits, 0);
                const totalStagedValuation = stagedProducts.reduce((acc, it) => acc + it.totalCost, 0);
                const uniqueBillKeys = new Set(
                  stagedProducts
                    .filter((it) => it.fabricPayload.sourceType === 'supplier')
                    .map((it) => `${it.fabricPayload.supplierId || 'default'}::${it.supplierBilling?.billRef || manualBatchBillRef}`)
                );
                const stagedCreditPayable = stagedProducts
                  .filter((it) => it.fabricPayload.sourceType === 'supplier' && it.supplierBilling?.paymentStatus === 'credit')
                  .reduce((acc, it) => acc + it.totalCost, 0);
                const stagedPaidNow = stagedProducts
                  .filter((it) => it.fabricPayload.sourceType === 'supplier' && it.supplierBilling?.paymentStatus === 'paid')
                  .reduce((acc, it) => acc + it.totalCost, 0);

                return (
                  <div className="p-3 bg-indigo-50/40 rounded-xl border border-indigo-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-indigo-600" />
                        <div>
                          <span className="text-xs font-extrabold text-slate-900 block">
                            Temporary Product Staging List ({stagedProducts.length} Item{stagedProducts.length === 1 ? '' : 's'})
                          </span>
                          <span className="text-[10px] text-slate-500">
                            Review, edit, or remove staged rows before final confirmation. Supplier items sharing the same bill post as 1 consolidated ledger entry.
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleClearStagedProducts}
                          className="px-2 py-1 text-[10px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded transition-colors cursor-pointer"
                        >
                          Clear All
                        </button>
                      </div>
                    </div>

                    {/* Bill Summary Ribbon */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                        <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Staged Units</span>
                        <span className="font-mono font-extrabold text-slate-900">{totalStagedUnits}</span>
                      </div>
                      <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                        <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Total Inward Cost</span>
                        <span className="font-mono font-extrabold text-emerald-700">{currencySymbol}{totalStagedValuation.toFixed(2)}</span>
                      </div>
                      <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                        <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Supplier Bills</span>
                        <span className="font-mono font-extrabold text-indigo-700">
                          {uniqueBillKeys.size} Bill{uniqueBillKeys.size === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                        <span className="text-[9.5px] uppercase font-bold text-slate-400 block">Credit / Immediate Paid</span>
                        <span className="font-mono font-bold text-slate-700 text-[10.5px]">
                          {currencySymbol}{stagedCreditPayable.toFixed(0)} Cr / {currencySymbol}{stagedPaidNow.toFixed(0)} Pd
                        </span>
                      </div>
                    </div>

                    {/* CSV-Style Data Grid Table */}
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-[11px] whitespace-nowrap">
                        <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[9.5px] border-b border-slate-200 sticky top-0">
                          <tr>
                            <th className="py-1.5 px-2">#</th>
                            <th className="py-1.5 px-2">Product</th>
                            <th className="py-1.5 px-2">SKU / Barcode</th>
                            <th className="py-1.5 px-2">Type / Unit</th>
                            <th className="py-1.5 px-2">Color</th>
                            <th className="py-1.5 px-2">Branch Stock</th>
                            <th className="py-1.5 px-2 text-right">Cost</th>
                            <th className="py-1.5 px-2 text-right">Wholesale</th>
                            <th className="py-1.5 px-2 text-right">Retail</th>
                            <th className="py-1.5 px-2 text-right">Tax %</th>
                            <th className="py-1.5 px-2">Supplier / Bill Ref / Status</th>
                            <th className="py-1.5 px-2 text-right">Line Total</th>
                            <th className="py-1.5 px-2 text-center">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {stagedProducts.map((staged, idx) => {
                            const f = staged.fabricPayload;
                            const branchSummary = Object.entries(f.stockByLocation || {})
                              .filter(([, q]) => Number(q) > 0)
                              .map(([locId, q]) => {
                                const locObj = locations.find((l) => l.id === locId);
                                return `${locObj?.code || locObj?.name || locId}: ${q}`;
                              })
                              .join(', ');
                            return (
                              <tr key={staged.id} className="hover:bg-slate-50/80">
                                <td className="py-1.5 px-2 font-mono text-slate-500">{idx + 1}</td>
                                <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[160px] truncate">{f.name}</td>
                                <td className="py-1.5 px-2 font-mono text-[10px]">
                                  <span className="text-slate-700 font-semibold">{f.code}</span>
                                  <span className="text-slate-400 block">{f.barcode}</span>
                                </td>
                                <td className="py-1.5 px-2">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[9.5px]">
                                    {f.productType === 'ready_made' ? 'Ready-Made' : 'Fabric'} • {f.unit}
                                  </span>
                                  {(f.mfdDate || f.expiryDate) && (
                                    <span className="block text-[9px] font-mono text-slate-500 mt-0.5">
                                      {f.mfdDate ? `MFD ${f.mfdDate}` : ''}{f.mfdDate && f.expiryDate ? ' · ' : ''}{f.expiryDate ? `EXP ${f.expiryDate}` : ''}
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-slate-600">
                                  {f.color || '-'}{f.size ? ` · ${f.size}` : ''}
                                  {f.allowSingleBarcodeMultiVariant && f.variants && f.variants.length > 0 ? ` (${f.variants.length} vars)` : ''}
                                </td>
                                <td className="py-1.5 px-2 font-mono text-[10px] text-indigo-700">
                                  {branchSummary || `Total: ${staged.totalUnits}`}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono">{currencySymbol}{Number(f.costPrice || 0).toFixed(2)}</td>
                                <td className="py-1.5 px-2 text-right font-mono">{currencySymbol}{Number(f.wholesalePrice || 0).toFixed(2)}</td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900">{currencySymbol}{Number(f.retailPrice || 0).toFixed(2)}</td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-500">{Number(f.taxRatePercent || 0)}%</td>
                                <td className="py-1.5 px-2 text-[10px]">
                                  {f.sourceType === 'own_production' ? (
                                    <span className="text-purple-700 font-bold">Own Mill {f.loomNumber ? `(${f.loomNumber})` : ''}</span>
                                  ) : (
                                    <div>
                                      <span className="font-semibold text-slate-800">{f.supplierName || 'Supplier'}</span>
                                      <span className="block font-mono text-slate-500">
                                        #{staged.supplierBilling?.billRef || manualBatchBillRef} •{' '}
                                        <span className={staged.supplierBilling?.paymentStatus === 'paid' ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                                          {staged.supplierBilling?.paymentStatus === 'paid' ? 'PAID' : 'CREDIT'}
                                        </span>
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-700">
                                  {currencySymbol}{staged.totalCost.toFixed(2)}
                                </td>
                                <td className="py-1.5 px-2 text-center">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleEditStagedProduct(staged.id)}
                                      className="p-1 text-indigo-600 hover:bg-indigo-50 rounded transition-colors cursor-pointer"
                                      title="Load row back into editor"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveStagedProduct(staged.id)}
                                      className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                      title="Remove row from staging list"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {/* ACTION BUTTONS */}
              <div className="pt-2 flex flex-col sm:flex-row items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStagedProducts([]);
                    setShowAddFabricModal(false);
                  }}
                  className="w-full sm:w-auto px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-md text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={handleQueueAnotherProduct}
                  className="w-full sm:flex-1 py-2 bg-slate-100 hover:bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold rounded-md text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title="Stage current item into temporary list and auto-increment barcode for next item"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add to Temporary List &amp; Next Barcode</span>
                </button>

                {stagedProducts.length > 0 && (
                  <button
                    type="button"
                    onClick={handleConfirmAllStaged}
                    className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-md text-xs shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    title="Commit only staged rows without adding empty current form"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Confirm Temp List ({stagedProducts.length})</span>
                  </button>
                )}

                <button
                  type="submit"
                  className="w-full sm:flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-md text-xs shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {stagedProducts.length > 0
                      ? newFabric.name.trim()
                        ? `Final Confirm All (${stagedProducts.length + 1} Products)`
                        : `Final Confirm (${stagedProducts.length} Staged Products)`
                      : 'Final Confirm & Inward Product'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT FABRIC MODAL */}
      <EditFabricModal
        fabric={editingFabric}
        isOpen={showEditModal}
        onClose={() => {
          setShowEditModal(false);
          setEditingFabric(null);
        }}
        onSave={handleSaveEditedFabric}
      />

      {/* DELETE PRODUCT CONFIRMATION MODAL */}
      {showDeleteConfirm && fabricToDelete && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 text-slate-900 space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="font-bold text-base text-slate-900">Delete Fabric Product</h3>
              <p className="text-xs text-slate-600">
                Are you sure you want to delete <strong>{fabricToDelete.name}</strong> ({fabricToDelete.code})?
              </p>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span>Permanent Database Deletion</span>
              </div>
              <p className="text-[11px] text-amber-700">
                This item will be permanently removed from all showroom inventories and deleted from Firebase Firestore. Completed invoices will retain historical references.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setFabricToDelete(null);
                }}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Product Lifecycle & Sourcing Audit Modal */}
      {auditFabric && (
        <ProductDetailAuditModal
          key={auditFabric.id}
          fabric={fabrics.find((f) => f.id === auditFabric.id) || auditFabric}
          isOpen={true}
          onClose={() => setAuditFabric(null)}
        />
      )}

      {/* Bulk Product Image Uploader & Matcher Modal */}
      <BulkImageManagerModal
        isOpen={showBulkImageModal}
        onClose={() => setShowBulkImageModal(false)}
      />

      {/* Textile Unit Measurement Converter Modal */}
      <UnitConverterModal
        isOpen={showUnitConverter}
        onClose={() => setShowUnitConverter(false)}
      />

      {/* Bolt Settlement / Shrinkage Loss Modal */}
      {settlementFabric && (
        <BoltSettlementModal
          fabric={settlementFabric}
          isOpen={true}
          onClose={() => setSettlementFabric(null)}
          onSettlementComplete={handleSettlementComplete}
        />
      )}

      {/* Inter-Branch Stock Availability & Transfer Request Modal */}
      {interBranchFabric && (
        <InterBranchStockModal
          fabric={interBranchFabric}
          isOpen={true}
          onClose={() => setInterBranchFabric(null)}
          onRequestTransfer={(fab, fromLoc, toLoc, qty) => {
            setTransferFabricId(fab.id);
            setTransferFromLoc(fromLoc);
            setTransferToLoc(toLoc);
            setTransferMeters(qty);
            setShowTransferModal(true);
          }}
        />
      )}

      {/* Full-Catalog False Return & Fraud Detection Scan Modal */}
      {showFraudScanModal && fraudScanReport && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div
              className={`px-6 py-4 border-b flex items-center justify-between ${
                fraudScanReport.flaggedCount > 0
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`p-2.5 rounded-xl text-white shadow-xs ${
                    fraudScanReport.flaggedCount > 0 ? 'bg-rose-600' : 'bg-emerald-600'
                  }`}
                >
                  {fraudScanReport.flaggedCount > 0 ? (
                    <ShieldAlert className="w-5 h-5" />
                  ) : (
                    <ShieldCheck className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                    Inventory False Return &amp; Fraud Detection Report
                  </h3>
                  <p className="text-xs text-slate-600">
                    Scanned all <strong>{fraudScanReport.scannedProductsCount}</strong> products at{' '}
                    {new Date(fraudScanReport.scannedAt).toLocaleTimeString()} • Checked sales caps, multi-bill arrivals &amp; duplicate invoice returns.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowFraudScanModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-white/70 rounded-lg cursor-pointer"
                aria-label="Close fraud scan report"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-4">
              {/* Summary Metrics */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="text-[11px] font-bold uppercase text-slate-500">Products Scanned</div>
                  <div className="text-2xl font-black text-slate-900 mt-0.5">
                    {fraudScanReport.scannedProductsCount}
                  </div>
                </div>
                <div
                  className={`border rounded-xl p-3 ${
                    fraudScanReport.flaggedCount > 0
                      ? 'bg-rose-50 border-rose-300'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div className="text-[11px] font-bold uppercase text-slate-600">
                    Fraud / Anomalies Detected
                  </div>
                  <div
                    className={`text-2xl font-black mt-0.5 ${
                      fraudScanReport.flaggedCount > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {fraudScanReport.flaggedCount}
                  </div>
                </div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                  <div className="text-[11px] font-bold uppercase text-emerald-700">Verified Clean</div>
                  <div className="text-2xl font-black text-emerald-800 mt-0.5">
                    {Math.max(0, fraudScanReport.scannedProductsCount - fraudScanReport.flaggedCount)}
                  </div>
                </div>
              </div>

              {fraudScanReport.flaggedCount === 0 ? (
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-6 text-center space-y-2">
                  <ShieldCheck className="w-10 h-10 text-emerald-600 mx-auto" />
                  <h4 className="text-sm font-black text-emerald-950">
                    All {fraudScanReport.scannedProductsCount} Products Verified Clean
                  </h4>
                  <p className="text-xs text-emerald-800 max-w-xl mx-auto">
                    No unbacked returns without sales, excess return quantities, duplicate bill refunds, or arrived-vs-stock discrepancies were found across the catalog.
                  </p>
                </div>
              ) : (
                <>
                  <div className="bg-rose-100/80 border border-rose-300 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2 text-xs text-rose-950">
                      <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                      <div>
                        <strong>Immediate Dashboard Alert Dispatched:</strong> All{' '}
                        <strong>{fraudScanReport.flaggedCount}</strong> detected anomalies have been pushed to{' '}
                        <strong>Security &amp; Pricing Integrity Alerts</strong> on the Manager &amp; Super Admin Dashboard and recorded in Staff Activity Audit Logs.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowFraudScanModal(false);
                        navigateTo('dashboard');
                      }}
                      className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-lg shrink-0 cursor-pointer"
                    >
                      Open Dashboard Alerts
                    </button>
                  </div>

                  <div className="space-y-3">
                    {fraudScanReport.findings.map((finding) => {
                      const matchedFab = fabrics.find((f) => f.id === finding.fabricId);
                      return (
                        <div
                          key={finding.id}
                          className="border-2 border-rose-200 bg-white rounded-xl p-4 shadow-xs space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-black text-slate-900">
                                  {finding.fabricName}
                                </span>
                                <span className="text-[11px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                                  {finding.fabricCode}
                                  {finding.barcode ? ` • ${finding.barcode}` : ''}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5 mt-1.5">
                                {finding.reasonLabels.map((lbl, idx) => (
                                  <span
                                    key={idx}
                                    className="text-[11px] font-bold bg-rose-100 text-rose-900 border border-rose-300 px-2 py-0.5 rounded"
                                  >
                                    {lbl}
                                  </span>
                                ))}
                              </div>
                            </div>
                            {matchedFab && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowFraudScanModal(false);
                                  setAuditFabric(matchedFab);
                                }}
                                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shrink-0 flex items-center gap-1.5 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Inspect Product Audit</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                              <div className="text-[10px] uppercase font-bold text-slate-500">
                                {finding.hasPurchaseHistory ? 'Net Arrived (Bills/PO)' : 'Estimated Baseline'}
                              </div>
                              <div className="font-mono font-bold text-slate-900">
                                {finding.totalArrivedQty}
                              </div>
                            </div>
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                              <div className="text-[10px] uppercase font-bold text-slate-500">Total Sold</div>
                              <div className="font-mono font-bold text-slate-900">
                                {finding.totalSoldQty}
                              </div>
                            </div>
                            <div className="bg-rose-50 border border-rose-200 rounded-lg p-2">
                              <div className="text-[10px] uppercase font-bold text-rose-700">Total Returned</div>
                              <div className="font-mono font-bold text-rose-800">
                                {finding.totalReturnedQty}
                              </div>
                            </div>
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                              <div className="text-[10px] uppercase font-bold text-slate-500">Current Stock</div>
                              <div className="font-mono font-bold text-slate-900">
                                {finding.currentStock}
                              </div>
                            </div>
                          </div>

                          {(finding.lastReturnBy || finding.duplicateBills.length > 0) && (
                            <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                              {finding.lastReturnBy && (
                                <span>
                                  Latest return processed by <strong>{finding.lastReturnBy}</strong>
                                  {finding.lastCustomerName ? ` (Customer: ${finding.lastCustomerName})` : ''}
                                </span>
                              )}
                              {finding.duplicateBills.length > 0 && (
                                <span className="font-mono text-rose-700 font-semibold">
                                  Over-returned invoice(s):{' '}
                                  {finding.duplicateBills
                                    .map((b) => `#${b.invoiceNumber} (${b.returnedQty}/${b.purchasedQty})`)
                                    .join(', ')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={handleRunFraudScan}
                className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Re-Scan All Products</span>
              </button>
              <button
                type="button"
                onClick={() => setShowFraudScanModal(false)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                Close Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
