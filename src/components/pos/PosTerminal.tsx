import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { FabricItem, Customer, CartItem, PaymentBreakdown, UnitOfMeasure, AdditionalDiscountConfig, ReturnVoucher, ReturnVoucherItem } from '../../types';
import { distributeAdditionalDiscount } from '../../utils/discountUtils';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { safeImageSrc } from '../../utils/imageUtils';
import { encodePriceToCipher } from '../../utils/printBarcodes';
import { formatUnitQuantity, getUnitNoun } from '../../utils/unitUtils';
import {
  doesFabricRequireScanPicker,
  findExactBarcodeOrCodeMatches,
  getFabricBranchStock,
  getProductExpiryStatus,
  getVariantBranchStock,
} from '../../utils/productInventoryUtils';
import {
  validateBillReturnQuantities,
  validateManualReturnEligibility,
  detectBelowCostCartLines,
} from '../../utils/returnPriceUtils';
import { generateReturnVoucherSlipHtml } from '../../utils/printDocumentGenerators';
import {
  executePrintReceipt,
  generateReceiptHtml,
  ReceiptPrintData,
  executePrintChequeSlip,
  printHtmlDocument,
} from '../../utils/printReceipt';
import { triggerCashDrawerKick } from '../../utils/hardwareBridge';
import { idbGet, idbSet, STORES } from '../../utils/indexedDBStorage';
import { getOrgNameFontCssStyle } from '../../utils/customFontManager';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Edit2,
  Printer,
  Share2,
  CheckCircle2,
  X,
  CreditCard,
  Banknote,
  FileText,
  DollarSign,
  Layers,
  PauseCircle,
  Archive,
  LogOut,
  Sparkles,
  PackagePlus,
  UserPlus,
  Users,
  Barcode,
  RotateCcw,
  Clock,
  ListChecks,
  Tag,
  Split,
  Percent,
  Award,
  Calendar,
  AlertTriangle,
  Link as LinkIcon,
  Sparkle,
  Globe,
  Eye,
  ArrowRight,
  MessageSquare,
  Lock,
  LayoutGrid,
  List,
} from 'lucide-react';
import { ShiftModal } from './ShiftModal';
import { ReturnProductFromBillModal } from './ReturnProductFromBillModal';
import { BillTrackingModal } from './BillTrackingModal';
import { ActivityLogsModal } from '../activity/ActivityLogsModal';
import { AdditionalDiscountModal } from './AdditionalDiscountModal';
import { QuickEditPosHeadingModal } from './QuickEditPosHeadingModal';
import { PosWebOffersModal } from './PosWebOffersModal';
import { ProductDetailAuditModal } from '../inventory/ProductDetailAuditModal';
import { CashierLiveChatModal } from '../chat/CashierLiveChatModal';
import { ReceiptPrintModal } from './ReceiptPrintModal';
import { OfflineStatusIndicator } from '../common/OfflineStatusIndicator';
import { ManagerApprovalModal } from '../common/TextileToolsModals';

interface PosTerminalProps {
  onExit?: () => void;
  onOpenBarcodePrinter?: (fabricId?: string) => void;
}

interface HeldBill {
  id: string;
  heldAt: string;
  customerName: string;
  holdName?: string;
  items: CartItem[];
  totalQty: number;
  totalAmount: number;
  additionalDiscount?: AdditionalDiscountConfig | null;
  isTaxEnabledForBill?: boolean;
  selectedTaxCategoryId?: string;
  customTaxRateInput?: string;
}

export const PosTerminal: React.FC<PosTerminalProps> = ({ onExit, onOpenBarcodePrinter }) => {
  const {
    operationalLocation,
    isGlobalLocation,
    locations,
    setCurrentLocationId,
    fabrics,
    allFabrics,
    cart,
    addToCart,
    repriceCartForMode,
    updateCartItemQty,
    updateCartItemDiscount,
    updateCartItemLineTotal,
    removeFromCart,
    clearCart,
    customers,
    selectedCustomer,
    setSelectedCustomer,
    addCustomer,
    ensureCustomerInVendors,
    addFabric,
    completeSale,
    sendWhatsAppNotification,
    getRegisterBalance,
    checkCashAvailability,
    storeSettings,
    updateStoreSettings,
    sales,
    allSales,
    returns,
    allReturns,
    returnVouchers,
    vendorReturns,
    inwardPurchaseOrders,
    goodsReceivedNotes,
    purchaseOrders,
    supplierTransactions,
    currentShift,
    customerCreditAccounts,
    currentUser,
    currentUserId,
    addActivityLog,
    checkPermission,
    checkModuleFeature,
    navigationTarget,
    clearNavigationTarget,
    branchChats,
    branchChatSettings,
    findReturnVoucherByCode,
    issueReturnVoucher,
    getBranchSkuStockSummary,
    evaluateCartLinePricing,
  } = useApp();

  const currentLocation = operationalLocation;
  const crossBranchSales = allSales && allSales.length > 0 ? allSales : sales;
  const crossBranchReturns = allReturns && allReturns.length > 0 ? allReturns : returns;

  const currency = getCurrencySymbol(storeSettings);

  // Inline line-total editing buffer ({ index, value })
  const [editingLineTotal, setEditingLineTotal] = useState<{ index: number; value: string } | null>(null);
  const [quickWalkInError, setQuickWalkInError] = useState<string | null>(null);
  const [nonInvError, setNonInvError] = useState<string | null>(null);
  const [customerFormError, setCustomerFormError] = useState<string | null>(null);
  const [saleMode, setSaleMode] = useState<'retail' | 'wholesale'>('retail');

  const getPosUnitPrice = (
    fabric: FabricItem,
    variant?: { retailPrice?: number; wholesalePrice?: number } | null,
    priceOpt?: { retailPrice?: number; wholesalePrice?: number } | null
  ): { unitPrice: number; appliedTier: 'retail' | 'wholesale' } => {
    const retail = Number(priceOpt?.retailPrice ?? variant?.retailPrice ?? fabric.retailPrice ?? 0);
    const wholesale = Number(priceOpt?.wholesalePrice ?? variant?.wholesalePrice ?? fabric.wholesalePrice ?? 0);
    if (saleMode === 'wholesale' && wholesale > 0 && wholesale < retail) {
      return { unitPrice: wholesale, appliedTier: 'wholesale' };
    }
    return { unitPrice: retail, appliedTier: 'retail' };
  };

  const handleToggleSaleMode = (nextMode: 'retail' | 'wholesale') => {
    if (nextMode === saleMode) return;
    setSaleMode(nextMode);
    if (cart.length > 0) {
      const updatedCount = repriceCartForMode(nextMode);
      triggerPrintToast(
        nextMode === 'wholesale'
          ? `Switched to Wholesale mode (${updatedCount} cart item${updatedCount === 1 ? '' : 's'} updated).`
          : `Switched to Retail mode (${updatedCount} cart item${updatedCount === 1 ? '' : 's'} updated).`,
        'success'
      );
    } else {
      triggerPrintToast(
        nextMode === 'wholesale'
          ? 'Wholesale billing active — products use wholesalePrice.'
          : 'Retail billing active — products use retailPrice.',
        'success'
      );
    }
  };

  // Website-to-Cashier Live Chat Modal
  const [showCashierChatModal, setShowCashierChatModal] = useState(false);

  // Count unreplied website chats for this branch
  const pendingWebsiteChatsCount = useMemo(() => {
    return (branchChats || []).filter(
      (c) =>
        !c.hasCashierReplied &&
        c.status !== 'resolved' &&
        (!currentLocation || c.locationId === currentLocation.id)
    ).length;
  }, [branchChats, currentLocation]);

  // Play subtle chime on new incoming website inquiry if enabled in settings
  const prevPendingCountRef = useRef(pendingWebsiteChatsCount);
  useEffect(() => {
    if (
      branchChatSettings?.notifyCashierOnPos &&
      branchChatSettings?.playSoundAlert &&
      pendingWebsiteChatsCount > prevPendingCountRef.current
    ) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(587.33, ctx.currentTime);
          osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1);
          gain.gain.setValueAtTime(0.12, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.35);
        }
      } catch {}
    }
    prevPendingCountRef.current = pendingWebsiteChatsCount;
  }, [pendingWebsiteChatsCount, branchChatSettings]);

  // Low stock indicator for scanned or selected products in POS
  const [scannedStockAlert, setScannedStockAlert] = useState<{
    fabricName: string;
    fabricCode: string;
    currentStock: number;
    totalStock?: number;
    minStock: number;
    isOutOfStock: boolean;
    isAvailableInOtherBranch?: boolean;
    unit?: string;
    cipherCode?: string;
  } | null>(null);

  // Instant staff scan feedback toast with confidential price code (cipher)
  const [scannedFeedback, setScannedFeedback] = useState<{
    name: string;
    code: string;
    cipherCode: string;
    price: number;
    unit?: string;
  } | null>(null);

  // Helper to generate staff-only cipher price code for fabrics
  const getProductCipher = (item: FabricItem): string => {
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
        ? item.retailPrice
        : cipherConfig.targetPrice === 'wholesale_price'
        ? item.wholesalePrice
        : (item.costPrice || item.retailPrice * 0.6);

    const activeConfig = {
      ...cipherConfig,
      enabled: true,
      enablePriceCode: true,
    };
    return encodePriceToCipher(targetVal, activeConfig as any);
  };

  // POS Web Offers & Announcement Controller Modal
  const [showWebOffersModal, setShowWebOffersModal] = useState(false);

  // Modals for Shifts, Returns, Bill Tracking & Activity Logs
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [showBillTrackingModal, setShowBillTrackingModal] = useState(false);
  const [billTrackingInitialSearch, setBillTrackingInitialSearch] = useState<string | undefined>(undefined);
  const [showActivityLogsModal, setShowActivityLogsModal] = useState(false);
  const [returnPrefillInvoice, setReturnPrefillInvoice] = useState<string | undefined>(undefined);
  const [customBillNotes, setCustomBillNotes] = useState('');
  const [applyRefundToCredit, setApplyRefundToCredit] = useState<boolean>(true);

  // Handle incoming deep link navigation target (e.g. from Product Audit Modal)
  React.useEffect(() => {
    if (navigationTarget?.tab === 'pos') {
      const targetBill = (navigationTarget.billNumber || navigationTarget.filter || '').trim();
      if (targetBill) {
        setBillTrackingInitialSearch(targetBill);
        setShowBillTrackingModal(true);
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, clearNavigationTarget]);

  // POS Shift Enforcement: Auto-prompt shift start if no active shift exists
  useEffect(() => {
    if (!currentShift) {
      setShowShiftModal(true);
    }
  }, [currentShift]);

  // Additional Bill Discount & Heading customization states
  const [additionalDiscount, setAdditionalDiscount] = useState<AdditionalDiscountConfig | null>(null);
  const [showAdditionalDiscountModal, setShowAdditionalDiscountModal] = useState(false);
  const [showQuickEditHeadingModal, setShowQuickEditHeadingModal] = useState(false);

  // Cheque print modal state
  const [showChequeModal, setShowChequeModal] = useState(false);
  const [chequeNumber, setChequeNumber] = useState('');
  const [chequeBank, setChequeBank] = useState('');
  const [chequePayee, setChequePayee] = useState('');
  const [chequeAmount, setChequeAmount] = useState<number>(0);
  const [chequeMemo, setChequeMemo] = useState('');

  const handleOpenChequeModal = () => {
    setChequePayee(selectedCustomer ? selectedCustomer.name : 'Walk-In Customer');
    setChequeAmount(totalAmount > 0 ? totalAmount : (completedInvoice ? completedInvoice.grandTotal : 0));
    setChequeMemo(completedInvoice ? `Invoice ${completedInvoice.invoiceNumber}` : `POS Settlement`);
    setShowChequeModal(true);
  };

  const handleExecuteChequePrint = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    executePrintChequeSlip(
      {
        chequeNumber: chequeNumber || `CHQ-${Date.now().toString().slice(-4)}`,
        date: new Date().toISOString().slice(0, 10),
        payeeName: chequePayee || 'Self / Bearer',
        amount: chequeAmount,
        bankName: chequeBank,
        invoiceReference: completedInvoice?.invoiceNumber,
        memo: chequeMemo,
      },
      storeSettings,
      currentLocation
    );
    triggerPrintToast('Cheque payment voucher sent to printer!');
    setShowChequeModal(false);
  };

  // Search input and ref for Alt+S
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [barcodeSearch, setBarcodeSearch] = useState('');

  // Live Clock state (matching "9/5/2026, 12:12:43 PM")
  const [currentDateTime, setCurrentDateTime] = useState<string>('');

  // Modals state
  const [showFindProductModal, setShowFindProductModal] = useState(false);
  const [showReturnProductModal, setShowReturnProductModal] = useState(false);
  const [auditProduct, setAuditProduct] = useState<FabricItem | null>(null);
  const [showAddNonInventoryModal, setShowAddNonInventoryModal] = useState(false);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [holdReferenceName, setHoldReferenceName] = useState('');
  const [showHoldListModal, setShowHoldListModal] = useState(false);
  const [showDrawerBalanceModal, setShowDrawerBalanceModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [completedInvoice, setCompletedInvoice] = useState<any>(null);
  const [showReceiptPrintModal, setShowReceiptPrintModal] = useState(false);
  const [receiptPrintModalData, setReceiptPrintModalData] = useState<ReceiptPrintData | null>(null);

  const handleOpenReceiptPrintModal = (invoiceData?: any) => {
    const inv = invoiceData || completedInvoice;
    if (!inv) return;
    const isTaxActive = isTaxEnabledForBill && storeSettings.isTaxEnabled !== false;
    const printData: ReceiptPrintData = {
      invoiceNumber: inv.invoiceNumber,
      date: inv.date,
      customerName: inv.customerName || 'Walk-in Retail',
      customerPhone: inv.customerPhone || '',
      items: inv.items || [],
      subtotal: inv.subtotal || 0,
      discountTotal: inv.discountTotal || 0,
      loyaltyDiscount: inv.loyaltyDiscount || 0,
      itemDiscountsTotal: inv.itemDiscountsTotal ?? inv.discountTotal ?? 0,
      additionalDiscount: inv.additionalDiscount,
      taxTotal: inv.taxTotal || 0,
      isTaxEnabled: isTaxActive,
      grandTotal: inv.grandTotal || 0,
      paymentMethod: inv.paymentMethod || inv.payments?.[0]?.method || paymentMethod,
      totalPaidAmount: inv.totalPaidAmount,
      balanceGiven: inv.balanceGiven,
      returnedInvoiceRef: inv.returnedInvoiceRef,
      creditDueDate: inv.creditDueDate,
      customerCreditLimit: inv.customerCreditLimit,
      customerOutstandingBalance: inv.customerOutstandingBalance,
      notes: inv.notes,
      customNotes: inv.customNotes,
      returnVoucherCreditUsed: inv.returnVoucherCreditUsed,
      appliedReturnVouchers: inv.appliedReturnVouchers,
    };
    setReceiptPrintModalData(printData);
    setShowReceiptPrintModal(true);
  };
  const [drawerKickToast, setDrawerKickToast] = useState(false);
  const [printToast, setPrintToast] = useState<{ message: string; type: 'success' | 'warning' } | null>(null);

  // Return Credit Voucher Redemption State
  const [appliedReturnVouchers, setAppliedReturnVouchers] = useState<
    Array<{
      voucherId: string;
      voucherNumber: string;
      redeemedAmount: number;
      originLocationId: string;
      originLocationName: string;
    }>
  >([]);
  const [scannedVoucherModal, setScannedVoucherModal] = useState<ReturnVoucher | null>(null);
  const [voucherApplyAmountInput, setVoucherApplyAmountInput] = useState<string>('');
  const [voucherModalError, setVoucherModalError] = useState<string | null>(null);
  const [showVoucherCodeEntry, setShowVoucherCodeEntry] = useState<boolean>(false);
  const [voucherCodeInput, setVoucherCodeInput] = useState<string>('');
  const [issuedVoucherModal, setIssuedVoucherModal] = useState<ReturnVoucher | null>(null);
  const [issuedVoucherSlipPrinted, setIssuedVoucherSlipPrinted] = useState<boolean>(false);

  const triggerPrintToast = (message: string, type: 'success' | 'warning' = 'success') => {
    setPrintToast({ message, type });
    setTimeout(() => setPrintToast(null), 2500);
  };

  // Credit flow & Customer modal helper state
  const [isCreditFlow, setIsCreditFlow] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [newCustCreditLimit, setNewCustCreditLimit] = useState('5000');
  const [showCreditLimitOverrideModal, setShowCreditLimitOverrideModal] = useState(false);
  const [creditLimitApprovedBy, setCreditLimitApprovedBy] = useState<string | null>(null);

  // Non-inventory product quick-entry state
  const [nonInvName, setNonInvName] = useState('');
  const [nonInvCost, setNonInvCost] = useState('');
  const [nonInvSelling, setNonInvSelling] = useState('');
  const [nonInvQty, setNonInvQty] = useState(1);
  const [nonInvUnit, setNonInvUnit] = useState<UnitOfMeasure>('meters');
  const [nonInvTaxRate, setNonInvTaxRate] = useState(storeSettings.defaultTaxRatePercent ?? 5);
  const [nonInvSaveToInventory, setNonInvSaveToInventory] = useState(false);

  // Sales Tax / GST toggle & category configuration
  const [isTaxEnabledForBill, setIsTaxEnabledForBill] = useState<boolean>(
    storeSettings.isTaxEnabled !== false
  );
  const [selectedTaxCategoryId, setSelectedTaxCategoryId] = useState<string>(
    storeSettings.defaultTaxCategoryId || 'item_default'
  );
  const [customTaxRateInput, setCustomTaxRateInput] = useState<string>(
    String(storeSettings.defaultTaxRatePercent ?? 5)
  );

  // Keep in sync when storeSettings change
  useEffect(() => {
    setIsTaxEnabledForBill(storeSettings.isTaxEnabled !== false);
  }, [storeSettings.isTaxEnabled]);

  useEffect(() => {
    if (storeSettings.defaultTaxCategoryId) {
      setSelectedTaxCategoryId(storeSettings.defaultTaxCategoryId);
    }
  }, [storeSettings.defaultTaxCategoryId]);

  // Held Bills state (persisted per branch in IndexedDB)
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const heldBillsLoadedRef = useRef<string | null>(null);

  useEffect(() => {
    const storageKey = `pos_held_bills_${currentLocation.id}`;
    let cancelled = false;
    heldBillsLoadedRef.current = null;
    idbGet<HeldBill[]>(STORES.KEYVAL, storageKey).then((saved) => {
      if (cancelled) return;
      heldBillsLoadedRef.current = storageKey;
      if (Array.isArray(saved)) {
        setHeldBills(saved);
      } else {
        setHeldBills([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentLocation.id]);

  useEffect(() => {
    const storageKey = `pos_held_bills_${currentLocation.id}`;
    if (heldBillsLoadedRef.current !== storageKey) return;
    idbSet(STORES.KEYVAL, storageKey, heldBills).catch(() => {});
  }, [heldBills, currentLocation.id]);

  // Selected payment method: 'cash' | 'card' | 'credit'
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'credit'>('cash');

  // Tendered Amount & Balance Given state (Requirement 6)
  const [tenderedAmount, setTenderedAmount] = useState<string>('');

  // Return / Exchange Invoice Tracking Ref (Requirement 7)
  const [returnedInvoiceRef, setReturnedInvoiceRef] = useState<string>('');
  const [showReturnRefSelector, setShowReturnRefSelector] = useState<boolean>(false);

  // Cash Return Due Date for Credit Sales (Requirement 8b)
  const defaultDueDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().split('T')[0];
  }, []);
  const [creditDueDate, setCreditDueDate] = useState<string>(defaultDueDate);

  // Customer Loyalty Discount & Points Redemption (Requirement 5)
  const [loyaltyPointsToRedeem, setLoyaltyPointsToRedeem] = useState<number>(0);

  // Quick Walk-in Customer Registration modal / state (Requirement 5 - Phone mandatory, Name optional)
  const [showQuickWalkInModal, setShowQuickWalkInModal] = useState<boolean>(false);
  const [quickWalkInPhone, setQuickWalkInPhone] = useState<string>('');
  const [quickWalkInName, setQuickWalkInName] = useState<string>('');

  // Same Barcode / Multi-Variety & Multi-Price Variant Picker modal
  const [variantModalItems, setVariantModalItems] = useState<FabricItem[]>([]);
  const [variantModalQty, setVariantModalQty] = useState<number>(1);

  const handleSelectFabricForCart = (fabric: FabricItem, quantity: number = 1) => {
    // POS shift enforcement: require active shift before adding items to cart
    if (!currentShift) {
      setShowShiftModal(true);
      return;
    }

    // Check available (On Hand minus Reserved & In Transit) stock at active branch
    const legacyBranchStock = getFabricBranchStock(fabric, currentLocation.id);
    const ledgerSummary = getBranchSkuStockSummary(fabric.id, currentLocation.id);
    const branchStock =
      ledgerSummary && (ledgerSummary.onHandQty > 0 || ledgerSummary.reservedQty > 0 || ledgerSummary.inTransitQty > 0)
        ? Math.min(legacyBranchStock, ledgerSummary.availableQty)
        : legacyBranchStock;
    const minStock = fabric.minStockAlert ?? 10;
    const cipherCode = getProductCipher(fabric);

    if (branchStock <= 0) {
      setScannedStockAlert({
        fabricName: fabric.name,
        fabricCode: fabric.code,
        currentStock: 0,
        minStock,
        isOutOfStock: true,
        isAvailableInOtherBranch: false,
        unit: fabric.unit,
        cipherCode,
      });
      triggerPrintToast(
        `${fabric.name} is out of stock at ${currentLocation.name}. Cannot sell from other branches.`,
        'warning'
      );
      return;
    }

    const existingCartQty = cart
      .filter((c) => !c.isReturn && c.fabric.id === fabric.id)
      .reduce((sum, c) => sum + Number(c.quantity || 0), 0);

    if (existingCartQty + quantity > branchStock + 0.0001) {
      triggerPrintToast(
        `Only ${formatUnitQuantity(branchStock, fabric.unit, { short: true })} available at ${currentLocation.name}.`,
        'warning'
      );
      return;
    }

    // Shelf-life / expiry check (for packaged retail e.g. diapers, baby care)
    const expInfo = getProductExpiryStatus(
      fabric.expiryDate,
      storeSettings.alertSettings?.expiryLookaheadDays ?? 30
    );
    if (expInfo.status === 'expired') {
      if (storeSettings.alertSettings?.blockExpiredPosSale) {
        triggerPrintToast(
          `Blocked: ${fabric.name} expired (${expInfo.normalizedExpiry}). Sale of expired stock is disabled in Settings.`,
          'warning'
        );
        return;
      }
      triggerPrintToast(
        `Warning: ${fabric.name} expired on ${expInfo.normalizedExpiry}. Verify batch before selling.`,
        'warning'
      );
    } else if (expInfo.status === 'expiring_soon' && expInfo.daysRemaining !== null) {
      triggerPrintToast(
        `Near Expiry: ${fabric.name} expires in ${expInfo.daysRemaining}d (${expInfo.normalizedExpiry}).`,
        'warning'
      );
    }

    const activePriceInfo = getPosUnitPrice(fabric);
    // Provide instant staff feedback with price and confidential price code (cipher)
    setScannedFeedback({
      name: fabric.name,
      code: fabric.code,
      cipherCode,
      price: activePriceInfo.unitPrice,
      unit: fabric.unit,
    });

    if (branchStock <= minStock) {
      setScannedStockAlert({
        fabricName: fabric.name,
        fabricCode: fabric.code,
        currentStock: branchStock,
        minStock,
        isOutOfStock: false,
        isAvailableInOtherBranch: false,
        unit: fabric.unit,
        cipherCode,
      });
    } else {
      setScannedStockAlert(null);
    }

    if (doesFabricRequireScanPicker(fabric)) {
      setVariantModalItems([fabric]);
      setVariantModalQty(quantity);
    } else if (activePriceInfo.appliedTier === 'wholesale') {
      addToCart(fabric, quantity, activePriceInfo.unitPrice, 'Wholesale Rate', undefined, 'wholesale');
    } else {
      const promo = evaluateCartLinePricing(fabric, quantity, fabric.retailPrice, currentLocation.id);
      if (promo.appliedRuleName && promo.effectiveUnitPrice < fabric.retailPrice) {
        addToCart(fabric, quantity, promo.effectiveUnitPrice, `Promo: ${promo.appliedRuleName}`, undefined, 'retail');
      } else {
        addToCart(fabric, quantity, fabric.retailPrice, undefined, undefined, 'retail');
      }
    }
  };

  // Customer modal quick registration form
  const [newCustomerMode, setNewCustomerMode] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustEmail, setNewCustEmail] = useState('');
  const [newCustCity, setNewCustCity] = useState('');

  // Find Product Modal Category Filter & Catalog Pagination
  const [catalogCategory, setCatalogCategory] = useState('All');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [posViewMode, setPosViewMode] = useState<'catalog' | 'table'>('catalog');
  const CATALOG_PAGE_SIZE = 24;
  const [catalogPage, setCatalogPage] = useState(1);

  // Setup Clock timer
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      // Format: 9/5/2026, 12:12:43 PM
      const dateStr = now.toLocaleDateString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
      });
      const timeStr = now.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });
      setCurrentDateTime(`${dateStr}, ${timeStr}`);
    };

    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  // Keyboard shortcut listener for Alt+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key && e.key.toLowerCase() === 's') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Handle barcode or text search submission (Return Voucher interception + strict active branch product match)
  const openScannedVoucherModal = (voucher: ReturnVoucher) => {
    const alreadyApplied = appliedReturnVouchers.some((v) => v.voucherId === voucher.id);
    const currentDueBefore = Math.max(0, netBeforeVouchers - appliedVoucherCreditTotal);
    const suggested = alreadyApplied ? 0 : Math.min(voucher.remainingBalance, currentDueBefore);
    setVoucherApplyAmountInput(
      suggested > 0 ? suggested.toFixed(2) : voucher.remainingBalance.toFixed(2)
    );
    setVoucherModalError(null);
    setScannedVoucherModal(voucher);
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rawQuery = barcodeSearch.trim();
    const query = rawQuery.toLowerCase();
    if (!query) return;

    // 1. Intercept Return Credit Voucher barcode across same or other branches
    const matchedVoucher = findReturnVoucherByCode(rawQuery);
    if (matchedVoucher) {
      openScannedVoucherModal(matchedVoucher);
      setBarcodeSearch('');
      return;
    }

    // 2. Look for all exact product matches by barcode or code (supports multiple varieties sharing a barcode)
    const exactMatches = findExactBarcodeOrCodeMatches(fabrics, rawQuery);

    if (exactMatches.length === 1) {
      handleSelectFabricForCart(exactMatches[0], 1);
      setBarcodeSearch('');
      return;
    }

    if (exactMatches.length > 1) {
      if (!currentShift) {
        setShowShiftModal(true);
        return;
      }
      const stockedMatches = exactMatches.filter((f) => getFabricBranchStock(f, currentLocation.id) > 0);
      if (stockedMatches.length === 0) {
        triggerPrintToast(
          `None of the ${exactMatches.length} varieties for barcode ${rawQuery} are in stock at ${currentLocation.name}.`,
          'warning'
        );
        return;
      }
      setVariantModalItems(exactMatches);
      setVariantModalQty(1);
      setBarcodeSearch('');
      return;
    }

    // Look for loose match by name among products in stock at this branch
    const matches = fabrics.filter(
      (f) =>
        getFabricBranchStock(f, currentLocation.id) > 0 &&
        ((f.name && f.name.toLowerCase().includes(query)) ||
          (f.color && f.color.toLowerCase().includes(query)) ||
          (f.category && f.category.toLowerCase().includes(query)))
    );

    if (matches.length === 1) {
      handleSelectFabricForCart(matches[0], 1);
      setBarcodeSearch('');
    } else {
      // Open product modal with this query
      setCatalogSearch(barcodeSearch);
      setShowFindProductModal(true);
    }
  };

  // Calculations
  const totalQty = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.quantity, 0);
  }, [cart]);

  // Calculate line item discount value (handles percentage or fixed amount; returns 0 for returned goods)
  const calculateLineDiscount = (item: CartItem): number => {
    if (item.isReturn) return 0;
    const lineGross = item.quantity * item.unitPrice;
    if (item.discountType === 'fixed') {
      return Math.min(lineGross, Math.max(0, item.discountAmount || 0));
    }
    const pct = Math.min(100, Math.max(0, item.discountPercent || 0));
    return lineGross * (pct / 100);
  };

  // Cart with allocated additional discount divided across products
  const cartWithAllocations = useMemo(() => {
    return distributeAdditionalDiscount(cart, additionalDiscount);
  }, [cart, additionalDiscount]);

  // Gross sales value of all non-return items
  const salesSubtotal = useMemo(() => {
    return cart
      .filter((item) => !item.isReturn)
      .reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  }, [cart]);

  // Total value of returned goods to deduct from this receipt
  const returnsSubtotal = useMemo(() => {
    return cart
      .filter((item) => item.isReturn)
      .reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  }, [cart]);

  // Net subtotal: sold goods minus returned goods
  const subtotal = useMemo(() => {
    return salesSubtotal - returnsSubtotal;
  }, [salesSubtotal, returnsSubtotal]);

  const itemDiscounts = useMemo(() => {
    return cart
      .filter((item) => !item.isReturn)
      .reduce((sum, item) => {
        return sum + calculateLineDiscount(item);
      }, 0);
  }, [cart]);

  const additionalDiscountAmount = useMemo(() => {
    if (!additionalDiscount) return 0;
    return cartWithAllocations
      .filter((item) => !item.isReturn)
      .reduce(
        (sum, item) => sum + (item.allocatedAdditionalDiscount || 0),
        0
      );
  }, [cartWithAllocations, additionalDiscount]);

  const totalDiscounts = itemDiscounts + additionalDiscountAmount;

  // Automated Tax based on net taxable amounts after line discount AND allocated additional discount
  const { totalTax, taxBreakdown } = useMemo(() => {
    // If tax is disabled globally or toggled off for this bill, tax MUST be 0!
    if (!isTaxEnabledForBill || storeSettings.isTaxEnabled === false) {
      return {
        totalTax: 0,
        taxBreakdown: [],
      };
    }

    let tax = 0;
    const breakdownMap: Record<number, { taxable: number; tax: number }> = {};
    const selectedSlab = (storeSettings.customTaxSlabs || []).find((s) => s.id === selectedTaxCategoryId);

    cartWithAllocations.forEach((item) => {
      if (item.isReturn) return; // Returned goods are deducted from the bill
      const lineGross = item.quantity * item.unitPrice;
      const discountVal = calculateLineDiscount(item);
      const addlDisc = item.allocatedAdditionalDiscount || 0;
      const discountedLine = Math.max(0, lineGross - discountVal - addlDisc);

      let rate = 0;
      if (selectedTaxCategoryId === 'custom') {
        rate = Math.max(0, parseFloat(customTaxRateInput) || 0);
      } else if (selectedSlab) {
        rate = selectedSlab.rate;
      } else if (selectedTaxCategoryId === 'item_default') {
        rate = typeof item.taxRatePercent === 'number' ? item.taxRatePercent : (storeSettings.defaultTaxRatePercent ?? 5);
      } else {
        rate = typeof item.taxRatePercent === 'number' ? item.taxRatePercent : (storeSettings.defaultTaxRatePercent ?? 5);
      }

      const t = discountedLine * (rate / 100);
      tax += t;

      if (!breakdownMap[rate]) {
        breakdownMap[rate] = { taxable: 0, tax: 0 };
      }
      breakdownMap[rate].taxable += discountedLine;
      breakdownMap[rate].tax += t;
    });

    const breakdown = Object.keys(breakdownMap).map((rateStr) => {
      const rate = Number(rateStr);
      return {
        taxRate: rate,
        taxableAmount: parseFloat(breakdownMap[rate].taxable.toFixed(2)),
        taxAmount: parseFloat(breakdownMap[rate].tax.toFixed(2)),
      };
    });

    return {
      totalTax: parseFloat(tax.toFixed(2)),
      taxBreakdown: breakdown,
    };
  }, [
    cartWithAllocations,
    isTaxEnabledForBill,
    storeSettings.isTaxEnabled,
    storeSettings.customTaxSlabs,
    storeSettings.defaultTaxRatePercent,
    selectedTaxCategoryId,
    customTaxRateInput,
  ]);

  // Customer Credit Account & Credit Limit calculations
  const customerCreditAcc = useMemo(() => {
    if (!selectedCustomer) return null;
    return customerCreditAccounts?.find((a) => a.customerId === selectedCustomer.id) || null;
  }, [customerCreditAccounts, selectedCustomer]);

  const rawCreditLimit = customerCreditAcc?.creditLimit ?? selectedCustomer?.creditLimit;
  const customerCreditLimit =
    rawCreditLimit !== undefined && rawCreditLimit !== null && String(rawCreditLimit) !== '' && Number.isFinite(Number(rawCreditLimit))
      ? Number(rawCreditLimit)
      : 15000;
  const rawOutstanding = customerCreditAcc?.outstandingBalance ?? selectedCustomer?.outstandingBalance ?? selectedCustomer?.creditBalance ?? 0;
  const customerOutstanding = Number.isFinite(Number(rawOutstanding)) ? Number(rawOutstanding) : 0;

  // Loyalty Program Rules & Calculations (Requirement 5)
  const loyaltySettings = storeSettings.loyaltySettings || {
    enabled: true,
    pointsPerSpend: 100,
    currencyPerPoint: 1.0,
    minPointsToRedeem: 50,
    maxDiscountPercentPerBill: 20,
    walkInLoyaltyRequiresPhoneOnly: true,
  };

  const availableLoyaltyPoints = selectedCustomer?.loyaltyPoints || 0;
  const maxLoyaltyDiscountAllowed = (Math.max(0, salesSubtotal) * (loyaltySettings.maxDiscountPercentPerBill || 20)) / 100;
  const maxRedeemablePoints = Math.min(
    availableLoyaltyPoints,
    Math.floor(maxLoyaltyDiscountAllowed / (loyaltySettings.currencyPerPoint || 1))
  );

  const loyaltyDiscountAmount =
    loyaltySettings.enabled && loyaltyPointsToRedeem > 0
      ? Math.min(maxLoyaltyDiscountAllowed, loyaltyPointsToRedeem * (loyaltySettings.currencyPerPoint || 1))
      : 0;

  // Net amount payable: sold goods - discounts - loyalty + tax - returned goods - applied return vouchers
  // Strictly enforce that if tax is disabled, 0 tax is added to the bill
  const appliedTax = isTaxEnabledForBill && storeSettings.isTaxEnabled !== false ? totalTax : 0;
  const appliedVoucherCreditTotal = useMemo(
    () =>
      Number(
        appliedReturnVouchers
          .reduce((sum, v) => sum + (Number(v.redeemedAmount) || 0), 0)
          .toFixed(2)
      ),
    [appliedReturnVouchers]
  );
  const netBeforeVouchers = (salesSubtotal - totalDiscounts - loyaltyDiscountAmount + appliedTax) - returnsSubtotal;
  const netPayable =
    netBeforeVouchers >= 0
      ? Number(Math.max(0, netBeforeVouchers - appliedVoucherCreditTotal).toFixed(2))
      : netBeforeVouchers;
  const totalAmount = Math.max(0, netPayable);
  const refundDue = netBeforeVouchers < 0 ? Math.abs(netBeforeVouchers) : 0;

  const belowCostCartViolations = useMemo(
    () =>
      detectBelowCostCartLines(
        cartWithAllocations,
        allFabrics && allFabrics.length > 0 ? allFabrics : fabrics,
        additionalDiscountAmount
      ),
    [cartWithAllocations, allFabrics, fabrics, additionalDiscountAmount]
  );

  // Loyalty Points Rule: ONLY cash purchases add loyalty points (0 pts for credit, non-cash, or refunds)
  const isCashLoyaltyEligible =
    paymentMethod === 'cash' && refundDue <= 0 && totalAmount > 0;
  const loyaltyPointsToEarn =
    loyaltySettings.enabled && loyaltySettings.pointsPerSpend > 0 && isCashLoyaltyEligible
      ? Math.floor(totalAmount / loyaltySettings.pointsPerSpend)
      : 0;

  // Total Paid Amount & Balance Given (Requirement 6)
  const paidAmount =
    paymentMethod === 'credit'
      ? 0
      : tenderedAmount.trim() !== ''
      ? parseFloat(tenderedAmount) || 0
      : totalAmount;

  const balanceGiven = Math.max(0, paidAmount - totalAmount);

  // Top Bar Actions
  const handleOpenHoldModal = () => {
    if (cart.length === 0) {
      triggerPrintToast('Cart is empty. Add items before putting bill on hold.', 'warning');
      return;
    }
    setHoldReferenceName(selectedCustomer ? selectedCustomer.name : '');
    setShowHoldModal(true);
  };

  const handleConfirmHoldBill = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (cart.length === 0) return;

    const trimmed = holdReferenceName.trim();
    const newHold: HeldBill = {
      id: `HOLD-${Date.now().toString().slice(-4)}`,
      heldAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      customerName: selectedCustomer ? selectedCustomer.name : 'Walk In Customer',
      holdName: trimmed || undefined,
      items: [...cartWithAllocations],
      totalQty,
      totalAmount,
      additionalDiscount: additionalDiscount,
      isTaxEnabledForBill,
      selectedTaxCategoryId,
      customTaxRateInput,
    };

    setHeldBills((prev) => [newHold, ...prev]);
    clearCart();
    setAdditionalDiscount(null);
    setShowHoldModal(false);
    setHoldReferenceName('');
  };

  const handleRestoreHeldBill = (held: HeldBill) => {
    clearCart();
    held.items.forEach((it) => {
      addToCart(it.fabric, it.quantity);
    });
    setAdditionalDiscount(held.additionalDiscount || null);
    if (held.isTaxEnabledForBill !== undefined) {
      setIsTaxEnabledForBill(held.isTaxEnabledForBill);
    }
    if (held.selectedTaxCategoryId) {
      setSelectedTaxCategoryId(held.selectedTaxCategoryId);
    }
    if (held.customTaxRateInput) {
      setCustomTaxRateInput(held.customTaxRateInput);
    }
    setHeldBills((prev) => prev.filter((b) => b.id !== held.id));
    setShowHoldListModal(false);
  };

  const handleOpenCashDrawer = () => {
    triggerCashDrawerKick(storeSettings.hardwareConfig).then((res) => {
      if (res.success) {
        setDrawerKickToast(true);
        triggerPrintToast(res.message, 'success');
        setTimeout(() => setDrawerKickToast(false), 2500);
      } else {
        triggerPrintToast(res.message || res.error || 'Cash drawer not connected.', 'warning');
      }
    });
  };

  const handlePrintLastBill = () => {
    // 1. If bill was just completed in current screen
    if (completedInvoice) {
      executePrintReceipt(
        {
          invoiceNumber: completedInvoice.invoiceNumber,
          date: completedInvoice.date,
          customerName: completedInvoice.customerName,
          customerPhone: completedInvoice.customerPhone,
          items: completedInvoice.items,
          subtotal: completedInvoice.subtotal,
          taxTotal: completedInvoice.taxTotal,
          grandTotal: completedInvoice.grandTotal,
          paymentMethod: completedInvoice.payments?.[0]?.method || paymentMethod,
          notes: completedInvoice.customNotes || completedInvoice.notes,
        },
        storeSettings,
        currentLocation
      );
      triggerPrintToast(`Printing receipt #${completedInvoice.invoiceNumber}...`);
      return;
    }

    // 2. Otherwise print the most recent sale from transaction store
    if (sales.length > 0) {
      const last = sales[0];
      executePrintReceipt(
        {
          invoiceNumber: last.invoiceNumber,
          date: last.date,
          customerName: last.customerName,
          customerPhone: last.customerPhone,
          items: last.items,
          subtotal: last.subtotal,
          taxTotal: last.taxTotal,
          grandTotal: last.grandTotal,
          paymentMethod: Object.keys(last.payments || {}).filter(k => (last.payments as any)[k] > 0).join(', ') || 'paid',
          notes: last.customNotes || last.notes,
        },
        storeSettings,
        currentLocation
      );
      triggerPrintToast(`Printing bill #${last.invoiceNumber}...`);
      return;
    }

    if (cart.length > 0) {
      const isTaxActive = isTaxEnabledForBill && storeSettings.isTaxEnabled !== false;
      executePrintReceipt(
        {
          invoiceNumber: `DRAFT-${Date.now().toString().slice(-6)}`,
          date: new Date().toLocaleString(),
          customerName: selectedCustomer?.name || 'Walk-in Retail',
          customerPhone: selectedCustomer?.phone,
          items: cart,
          subtotal,
          taxTotal: isTaxActive ? totalTax : 0,
          grandTotal: totalAmount,
          paymentMethod,
          notes: customBillNotes ? `POS Draft • ${customBillNotes}` : 'POS Estimate / Pro-forma',
        },
        storeSettings,
        currentLocation
      );
      triggerPrintToast('Printing POS draft estimate...');
      return;
    }

    triggerPrintToast('No recent bill or active cart to print.', 'warning');
  };

  // Credit payment selection trigger
  const handleSelectCreditPayment = () => {
    setPaymentMethod('credit');
    setIsCreditFlow(true);
    setCustomerSearch('');
    setShowCustomerModal(true);
  };

  // Filtered customer list for search
  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return customers;
    const q = customerSearch.toLowerCase();
    return customers.filter(
      (c) =>
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q) ||
        String(c.city || '').toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  // Process Sale
  const handleProcessSale = async () => {
    if (cart.length === 0) return;

    if (!currentShift) {
      setShowShiftModal(true);
      return;
    }

    if (paymentMethod === 'credit' && !selectedCustomer) {
      triggerPrintToast('Credit payment requires selecting a customer.', 'warning');
      setIsCreditFlow(true);
      setShowCustomerModal(true);
      return;
    }

    if (appliedVoucherCreditTotal > 0 && appliedVoucherCreditTotal > Math.max(0, netBeforeVouchers) + 0.01) {
      triggerPrintToast(
        'Applied Return Voucher credit exceeds the current bill payable amount. Adjust or remove the voucher first.',
        'warning'
      );
      return;
    }

    // Anti-double-return validation for bill-linked cart return items across all branches
    const cartReturnGroups = new Map<string, CartItem[]>();
    cartWithAllocations.forEach((ci) => {
      if (!ci.isReturn) return;
      const srcInv = (ci.returnSourceInvoice || returnedInvoiceRef || '').trim().replace(/^#/, '').toUpperCase();
      if (!srcInv || srcInv.startsWith('MANUAL')) return;
      const list = cartReturnGroups.get(srcInv) || [];
      list.push(ci);
      cartReturnGroups.set(srcInv, list);
    });
    for (const [srcInv, retLines] of cartReturnGroups.entries()) {
      const origSale = crossBranchSales.find(
        (s) => (s.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase() === srcInv
      );
      if (origSale) {
        const check = validateBillReturnQuantities({
          sale: origSale,
          requestedItems: retLines.map((rl) => ({
            fabricId: rl.fabric?.id || '',
            fabricCode: rl.fabric?.code || '',
            fabricName: rl.fabric?.name || '',
            variantId: rl.selectedVariantId,
            quantity: Number(rl.quantity || 0),
          })),
          allSales: crossBranchSales,
          returns: crossBranchReturns,
          returnVouchers,
          locations,
        });
        if (!check.valid) {
          triggerPrintToast(check.error || `Duplicate return blocked for Bill #${origSale.invoiceNumber}.`, 'warning');
          return;
        }
      }
    }

    // Anti-fraud check for manual returns (no bill) across all branches' purchase bills, sales & stock
    const manualCartLines = cartWithAllocations.filter(
      (ci) =>
        ci.isReturn &&
        !ci.isReturnVoucherRedemption &&
        (!ci.returnSourceInvoice || ci.returnSourceInvoice.trim().toUpperCase().startsWith('MANUAL'))
    );
    for (const mLine of manualCartLines) {
      const mQty = Math.abs(Number(mLine.quantity || 0));
      const mCheck = validateManualReturnEligibility({
        fabric: mLine.fabric,
        requestedQuantity: mQty,
        fabrics: allFabrics && allFabrics.length > 0 ? allFabrics : fabrics,
        sales: crossBranchSales,
        returns: crossBranchReturns,
        returnVouchers,
        vendorReturns,
        inwardPurchaseOrders,
        goodsReceivedNotes,
        purchaseOrders,
        supplierTransactions,
        pendingCartItems: cartWithAllocations.filter((x) => x !== mLine),
        locations,
      });
      if (!mCheck.valid) {
        const msg =
          mCheck.error || `Manual return blocked for "${mLine.fabric?.name}".`;
        addActivityLog({
          actionType: 'false_return_attempt',
          summary: `Blocked POS manual return: ${mLine.fabric?.name} (${mQty})`.slice(0, 190),
          details: msg,
          referenceId: mLine.fabric?.barcode || mLine.fabric?.code || mLine.fabric?.id,
          operatorId: currentUserId || 'staff',
          operatorName: currentUser?.name || 'Cashier',
          locationId: currentLocation.id,
          severity: 'critical',
          alertCategory: 'false_return',
          metadata: {
            fabricId: mLine.fabric?.id,
            fabricCode: mLine.fabric?.code,
            barcode: mLine.fabric?.barcode,
            requestedQty: mQty,
            totalSoldQty: mCheck.stats.totalSoldQty,
            effectiveTotalArrivedQty: mCheck.stats.effectiveTotalArrivedQty,
            currentTotalStock: mCheck.stats.currentTotalStock,
            anomalyReason: mCheck.anomalyReason,
            source: 'pos_checkout',
          },
        });
        triggerPrintToast(msg, 'warning');
        return;
      }
    }

    const isRefundTransaction = refundDue > 0;
    const shouldAdjustCreditBalance =
      isRefundTransaction &&
      !!selectedCustomer &&
      applyRefundToCredit &&
      customerOutstanding > 0;
    const creditAppliedAmount = shouldAdjustCreditBalance
      ? parseFloat(Math.min(refundDue, customerOutstanding).toFixed(2))
      : 0;
    const remainingCashRefund = isRefundTransaction
      ? parseFloat(Math.max(0, refundDue - creditAppliedAmount).toFixed(2))
      : 0;
    const finalGrandTotal = shouldAdjustCreditBalance
      ? 0
      : isRefundTransaction
      ? 0
      : totalAmount;

    // Enforce physical cash drawer availability when paying out cash refund from POS bill
    if (remainingCashRefund > 0) {
      const cashCheck = checkCashAvailability(
        remainingCashRefund,
        currentLocation.id,
        'cash_drawer',
        'cash'
      );
      if (!cashCheck.allowed) {
        triggerPrintToast(
          cashCheck.message || `Insufficient cash in ${currentLocation.name} drawer for refund.`,
          'warning'
        );
        return;
      }
    }

    // Underpayment check for cash: prevent negative balance or cash drawer shortages
    if (paymentMethod === 'cash' && !isRefundTransaction && tenderedAmount.trim() !== '') {
      const parsedTendered = parseFloat(tenderedAmount);
      if (isNaN(parsedTendered) || parsedTendered < totalAmount) {
        triggerPrintToast(`Insufficient cash tendered: ${currency} ${(parsedTendered || 0).toFixed(2)}. Total due is ${currency} ${totalAmount.toFixed(2)}.`, 'warning');
        return;
      }
    }

    // Credit limit check: prevent unauthorized credit sales beyond customer limit without Manager PIN
    const exceedsCredit = paymentMethod === 'credit' && ((customerOutstanding || 0) + (totalAmount || 0) > (customerCreditLimit || 0));
    const isManagerRole = currentUser.role === 'super_admin' || currentUser.role === 'store_manager' || currentUser.role === 'branch_admin';
    if (exceedsCredit && !isManagerRole && !creditLimitApprovedBy) {
      setShowCreditLimitOverrideModal(true);
      return;
    }

    const payments: PaymentBreakdown = {
      cash: isRefundTransaction
        ? (remainingCashRefund > 0 ? -remainingCashRefund : 0)
        : (paymentMethod === 'cash' ? totalAmount : 0),
      card: !isRefundTransaction && paymentMethod === 'card' ? totalAmount : 0,
      upiOnline: 0,
      cheque: !isRefundTransaction && paymentMethod === 'cheque' ? totalAmount : 0,
      creditHandExchange: shouldAdjustCreditBalance
        ? -creditAppliedAmount
        : (!isRefundTransaction && paymentMethod === 'credit' ? totalAmount : 0),
    };

    const isTaxActive = isTaxEnabledForBill && storeSettings.isTaxEnabled !== false;
    const finalTaxTotal = isTaxActive ? totalTax : 0;
    const finalTaxBreakdown = isTaxActive ? taxBreakdown : [];

    const notesPrefix = creditLimitApprovedBy ? `[Credit Limit Override Approved by: ${creditLimitApprovedBy}] ` : '';
    const finalCustomNotes = (notesPrefix + (customBillNotes.trim() || '')).trim() || undefined;

    try {
      const itemsForSale = cartWithAllocations.map((it) => {
        if (it.isReturn || it.isReturnVoucherRedemption) return it;
        const matchedVariant = it.selectedVariantId && Array.isArray(it.fabric?.variants)
          ? it.fabric.variants.find((v) => v.id === it.selectedVariantId)
          : undefined;
        const baseRetail = Number(matchedVariant?.retailPrice ?? it.fabric?.retailPrice ?? 0);
        const baseWs = Number(matchedVariant?.wholesalePrice ?? it.fabric?.wholesalePrice ?? 0);
        const isWsItem = saleMode === 'wholesale' && baseWs > 0 && baseWs < baseRetail;
        return {
          ...it,
          priceType: isWsItem ? ('wholesale' as const) : ('retail' as const),
          pricingTierApplied: isWsItem ? ('wholesale' as const) : ('retail' as const),
        };
      });
      const saleRecord = await completeSale({
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer ? selectedCustomer.name : 'Walk In Customer',
        customerPhone: selectedCustomer ? selectedCustomer.phone : '+1 (555) 000-0000',
        items: itemsForSale,
        saleChannel: saleMode === 'wholesale' ? 'WHOLESALE' : 'RETAIL',
        subtotal,
        discountTotal: totalDiscounts,
        additionalDiscount: additionalDiscount || undefined,
        taxTotal: finalTaxTotal,
        isTaxEnabled: isTaxActive,
        appliedTaxCategoryId: selectedTaxCategoryId,
        taxBreakdown: finalTaxBreakdown,
        loyaltyPointsUsed: loyaltyPointsToRedeem,
        loyaltyDiscount: loyaltyDiscountAmount,
        loyaltyPointsEarned: loyaltyPointsToEarn,
        appliedReturnVouchers: appliedReturnVouchers.length > 0 ? appliedReturnVouchers : undefined,
        returnVoucherCreditUsed: appliedVoucherCreditTotal > 0 ? appliedVoucherCreditTotal : undefined,
        grandTotal: finalGrandTotal,
        totalPaidAmount: isRefundTransaction ? 0 : paymentMethod === 'credit' ? 0 : paidAmount,
        balanceGiven: isRefundTransaction ? remainingCashRefund : paymentMethod === 'credit' ? 0 : balanceGiven,
        returnedInvoiceRef: returnedInvoiceRef.trim() || undefined,
        creditDueDate: paymentMethod === 'credit' ? creditDueDate : undefined,
        customerCreditLimit: paymentMethod === 'credit' || shouldAdjustCreditBalance ? customerCreditLimit : undefined,
        customerOutstandingBalance: shouldAdjustCreditBalance
          ? Math.max(0, customerOutstanding - creditAppliedAmount)
          : paymentMethod === 'credit'
          ? customerOutstanding + totalAmount
          : undefined,
        creditReturnAmount: shouldAdjustCreditBalance ? creditAppliedAmount : undefined,
        payments,
        paymentStatus: shouldAdjustCreditBalance
          ? 'credit_adjusted'
          : isRefundTransaction
          ? 'refunded'
          : paymentMethod === 'credit'
          ? 'credit'
          : 'paid',
        notes: shouldAdjustCreditBalance
          ? `Credit Note Return Adjustment: ${currency} ${creditAppliedAmount.toFixed(2)} deducted from customer credit balance${remainingCashRefund > 0 ? ` + ${currency} ${remainingCashRefund.toFixed(2)} cash refund` : ''}`
          : isRefundTransaction
          ? `POS Sale with Net Refund Out of ${currency} ${refundDue.toFixed(2)}`
          : saleMode === 'wholesale'
          ? `POS Wholesale Sale (${paymentMethod.toUpperCase()})`
          : `POS Terminal Sale (${paymentMethod.toUpperCase()})`,
        customNotes: finalCustomNotes,
      });

      setTenderedAmount('');
      setReturnedInvoiceRef('');
      setLoyaltyPointsToRedeem(0);
      setAppliedReturnVouchers([]);
      setCustomBillNotes('');
      setAdditionalDiscount(null);
      setCreditLimitApprovedBy(null);
      setCompletedInvoice(saleRecord);
      setShowReceiptModal(true);

      // Automated Hardware Cash Drawer Kick Trigger for cash transactions
      const isCashInvolved = (!isRefundTransaction && paymentMethod === 'cash') || (payments && payments.cash !== 0);
      if (isCashInvolved && storeSettings.hardwareConfig?.autoDrawerKickOnCash !== false) {
        triggerCashDrawerKick(storeSettings.hardwareConfig).then((res) => {
          if (res.success && !res.simulated) {
            triggerPrintToast(res.message, 'success');
          } else if (!res.success && !res.simulated) {
            triggerPrintToast(res.message || res.error || 'Cash drawer did not respond.', 'warning');
          } else {
            setDrawerKickToast(true);
            setTimeout(() => setDrawerKickToast(false), 2000);
          }
        });
      }
    } catch (err: any) {
      triggerPrintToast(
        err?.message || 'Sale transaction failed. Stock and ledger were not modified.',
        'warning'
      );
    }
  };

  // Issue Return Credit Voucher directly from Cart Return Items (instead of paying Cash Refund)
  const handleIssueReturnVoucherFromCart = () => {
    if (!currentShift) {
      setShowShiftModal(true);
      return;
    }
    const returnItemsInCart = cartWithAllocations.filter((c) => c.isReturn);
    const positiveItemsInCart = cartWithAllocations.filter((c) => !c.isReturn);
    if (returnItemsInCart.length === 0 || refundDue <= 0) {
      triggerPrintToast('No net refund due on returned items to convert into a Return Voucher.', 'warning');
      return;
    }
    if (positiveItemsInCart.length > 0) {
      triggerPrintToast(
        'Remove new sale items from this cart (or issue the voucher inside RETURN PRODUCT) to convert returned goods into a standalone Return Credit Voucher.',
        'warning'
      );
      return;
    }

    const normalizedRef = returnedInvoiceRef.trim().replace(/^#/, '').toUpperCase();
    const matchedOrigSale = normalizedRef
      ? crossBranchSales.find((s) => (s.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase() === normalizedRef)
      : undefined;

    const voucherItems: ReturnVoucherItem[] = returnItemsInCart.map((ci) => {
      const qty = Math.abs(Number(ci.quantity || 0));
      const unitRate = Number(ci.unitPrice || 0);
      const sub = Number((qty * unitRate).toFixed(2));
      return {
        fabricId: ci.fabric.id,
        fabricName: ci.fabric.name,
        fabricCode: ci.fabric.code || '',
        quantity: qty,
        unit: ci.fabric.unit || 'meters',
        unitPrice: unitRate,
        refundSubtotal: sub,
        variantId: ci.selectedVariantId,
        variantColor: ci.selectedVariantColor,
        variantSize: ci.selectedVariantSize,
      };
    });

    if (matchedOrigSale) {
      const check = validateBillReturnQuantities({
        sale: matchedOrigSale,
        requestedItems: voucherItems.map((vi) => ({
          fabricId: vi.fabricId,
          fabricCode: vi.fabricCode,
          fabricName: vi.fabricName,
          variantId: vi.variantId,
          quantity: vi.quantity,
        })),
        allSales: crossBranchSales,
        returns: crossBranchReturns,
        returnVouchers,
        locations,
      });
      if (!check.valid) {
        triggerPrintToast(check.error || 'Duplicate return blocked for this invoice.', 'warning');
        return;
      }
    } else {
      for (const mLine of returnItemsInCart) {
        const mQty = Math.abs(Number(mLine.quantity || 0));
        const mCheck = validateManualReturnEligibility({
          fabric: mLine.fabric,
          requestedQuantity: mQty,
          fabrics: allFabrics && allFabrics.length > 0 ? allFabrics : fabrics,
          sales: crossBranchSales,
          returns: crossBranchReturns,
          returnVouchers,
          vendorReturns,
          inwardPurchaseOrders,
          goodsReceivedNotes,
          purchaseOrders,
          supplierTransactions,
          pendingCartItems: cartWithAllocations.filter((x) => x !== mLine),
          locations,
        });
        if (!mCheck.valid) {
          const msg = mCheck.error || `Manual return voucher blocked for "${mLine.fabric?.name}".`;
          addActivityLog({
            actionType: 'false_return_attempt',
            summary: `Blocked POS voucher return: ${mLine.fabric?.name} (${mQty})`.slice(0, 190),
            details: msg,
            referenceId: mLine.fabric?.barcode || mLine.fabric?.code || mLine.fabric?.id,
            operatorId: currentUserId || 'staff',
            operatorName: currentUser?.name || 'Cashier',
            locationId: currentLocation.id,
            severity: 'critical',
            alertCategory: 'false_return',
            metadata: {
              fabricId: mLine.fabric?.id,
              fabricCode: mLine.fabric?.code,
              barcode: mLine.fabric?.barcode,
              requestedQty: mQty,
              totalSoldQty: mCheck.stats.totalSoldQty,
              effectiveTotalArrivedQty: mCheck.stats.effectiveTotalArrivedQty,
              currentTotalStock: mCheck.stats.currentTotalStock,
              anomalyReason: mCheck.anomalyReason,
              source: 'pos_voucher_cart',
            },
          });
          triggerPrintToast(msg, 'warning');
          return;
        }
      }
    }

    const voucher = issueReturnVoucher({
      originalSaleId: matchedOrigSale?.id,
      originalInvoiceNumber: matchedOrigSale?.invoiceNumber || returnedInvoiceRef.trim() || 'POS-RETURN',
      isManualReturn: !matchedOrigSale,
      customerId: selectedCustomer?.id || matchedOrigSale?.customerId,
      customerName: selectedCustomer?.name || matchedOrigSale?.customerName || 'Walk-in Customer',
      customerPhone: selectedCustomer?.phone || matchedOrigSale?.customerPhone,
      reason: returnItemsInCart[0]?.returnReason || 'Deferred Return Credit Voucher (No Cash Refund)',
      notes: customBillNotes.trim() || undefined,
      returnedItems: voucherItems,
      processedBy: currentUser?.name || 'Cashier',
    });

    if (!voucher) {
      triggerPrintToast('Unable to issue voucher: returned item or quantity has already been returned.', 'warning');
      return;
    }

    clearCart();
    setTenderedAmount('');
    setReturnedInvoiceRef('');
    setAppliedReturnVouchers([]);
    setCustomBillNotes('');
    setAdditionalDiscount(null);
    setIssuedVoucherSlipPrinted(false);
    setIssuedVoucherModal(voucher);
    triggerPrintToast(`Issued Return Credit Voucher ${voucher.voucherNumber}`, 'success');
  };

  // Open popup receipt preview for current cart items & returns
  const handlePreviewCurrentReceipt = () => {
    if (cart.length === 0) return;
    const isRefundTransaction = refundDue > 0;
    const finalGrandTotal = isRefundTransaction ? -refundDue : totalAmount;
    const isTaxActive = isTaxEnabledForBill && storeSettings.isTaxEnabled !== false;
    const previewData = {
      invoiceNumber: `DRAFT-${Date.now().toString().slice(-4)}`,
      date: new Date().toISOString().replace('T', ' ').slice(0, 19),
      customerName: selectedCustomer ? selectedCustomer.name : 'Walk-in Retail',
      customerPhone: selectedCustomer ? selectedCustomer.phone : '',
      items: [...cartWithAllocations],
      subtotal,
      discountTotal: totalDiscounts,
      loyaltyDiscount: loyaltyDiscountAmount,
      itemDiscountsTotal: itemDiscounts,
      additionalDiscount: additionalDiscount || undefined,
      taxTotal: isTaxActive ? totalTax : 0,
      grandTotal: finalGrandTotal,
      paymentMethod,
      totalPaidAmount: isRefundTransaction ? 0 : paidAmount,
      balanceGiven: isRefundTransaction ? refundDue : balanceGiven,
      returnedInvoiceRef: returnedInvoiceRef.trim() || undefined,
      returnVoucherCreditUsed: appliedVoucherCreditTotal > 0 ? appliedVoucherCreditTotal : undefined,
      appliedReturnVouchers: appliedReturnVouchers.length > 0 ? appliedReturnVouchers : undefined,
      creditDueDate: paymentMethod === 'credit' ? creditDueDate : undefined,
      customerCreditLimit: paymentMethod === 'credit' ? customerCreditLimit : undefined,
      customerOutstandingBalance: paymentMethod === 'credit' ? customerOutstanding + totalAmount : undefined,
      notes: isRefundTransaction
        ? `Draft with Net Refund Out of ${currency} ${refundDue.toFixed(2)}`
        : `Draft POS Receipt (${paymentMethod.toUpperCase()})`,
      customNotes: customBillNotes.trim() || undefined,
    };
    setReceiptPrintModalData(previewData as any);
    setShowReceiptPrintModal(true);
  };

  // Save new customer (Walk-in name optional, phone mandatory; also syncs to Vendor Customer category)
  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustPhone.trim()) {
      setCustomerFormError('Phone number is required for customer registration.');
      return;
    }
    setCustomerFormError(null);

    const fallbackName = newCustName.trim() || `Walk-in (${newCustPhone.trim().slice(-4)})`;

    const created = addCustomer({
      name: fallbackName,
      phone: newCustPhone.trim(),
      email: newCustEmail.trim() || `${fallbackName.toLowerCase().replace(/\s+/g, '')}@retail.pos`,
      city: newCustCity.trim() || currentLocation.name || 'Retail Branch',
      creditLimit: parseFloat(newCustCreditLimit) || 5000,
    });
    ensureCustomerInVendors(created, currentLocation.name);

    setSelectedCustomer(created);
    setPaymentMethod(isCreditFlow ? 'credit' : paymentMethod);
    setNewCustomerMode(false);
    setShowCustomerModal(false);
    setIsCreditFlow(false);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustEmail('');
    setNewCustCity('');
    setNewCustCreditLimit('5000');
  };

  // Instant Quick Walk-in enrollment (Phone only, deduplicating by normalized phone digits + syncing into Vendors Customer category)
  const handleQuickWalkInEnroll = (e: React.FormEvent) => {
    e.preventDefault();
    const phone = quickWalkInPhone.trim();
    if (!phone) {
      setQuickWalkInError('Phone number is required for customer loyalty tracking.');
      return;
    }
    setQuickWalkInError(null);
    const cleanDigits = phone.replace(/\D/g, '');
    const existingCustomer = customers.find((c) => {
      const existingDigits = String(c.phone || '').replace(/\D/g, '');
      if (cleanDigits.length >= 7 && existingDigits.length >= 7) {
        return existingDigits === cleanDigits || existingDigits.endsWith(cleanDigits) || cleanDigits.endsWith(existingDigits);
      }
      return String(c.phone || '').trim().toLowerCase() === phone.toLowerCase();
    });

    if (existingCustomer) {
      ensureCustomerInVendors(existingCustomer, currentLocation.name);
      setSelectedCustomer(existingCustomer);
      setShowQuickWalkInModal(false);
      setQuickWalkInPhone('');
      setQuickWalkInName('');
      triggerPrintToast(
        `Matched existing customer "${existingCustomer.name}" (${existingCustomer.loyaltyPoints || 0} pts)!`,
        'success'
      );
      return;
    }

    const name = quickWalkInName.trim() || `Walk-in (${phone.slice(-4)})`;
    const created = addCustomer({
      name,
      phone,
      email: `${cleanDigits || Date.now()}@walkin.pos`,
      city: currentLocation.name,
      creditLimit: 5000,
    });
    ensureCustomerInVendors(created, currentLocation.name);
    setSelectedCustomer(created);
    setShowQuickWalkInModal(false);
    setQuickWalkInPhone('');
    setQuickWalkInName('');
    triggerPrintToast(`Added "${name}" to Customers, Vendors & Loyalty Program!`, 'success');
  };

  // Add Non-Inventory / Custom Product to Bill
  const handleAddNonInventoryProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const name = nonInvName.trim();
    const cost = parseFloat(nonInvCost);
    const selling = parseFloat(nonInvSelling);

    if (!name) {
      setNonInvError('Please enter a product name.');
      return;
    }
    if (isNaN(cost) || cost < 0) {
      setNonInvError('Please enter a valid cost price (≥ 0).');
      return;
    }
    if (isNaN(selling) || selling <= 0) {
      setNonInvError('Please enter a valid selling price (> 0).');
      return;
    }
    setNonInvError(null);

    const newItem: FabricItem = {
      id: `noninv_${Date.now()}`,
      code: `NINV-${Math.floor(1000 + Math.random() * 9000)}`,
      barcode: `NINV${Date.now().toString().slice(-8)}`,
      name,
      category: 'Cotton',
      weave: 'Plain',
      color: 'Custom Non-Inventory',
      colorHex: '#10b981',
      widthInches: 44,
      gsm: 120,
      rollId: 'NINV',
      batchNumber: `ADHOC-${Date.now().toString().slice(-4)}`,
      unit: nonInvUnit,
      stockByLocation: {
        [currentLocation.id]: 9999,
      },
      costPrice: cost,
      retailPrice: selling,
      wholesalePrice: selling,
      minWholesaleQty: 1,
      taxRatePercent: nonInvTaxRate,
      hsnCode: '9999',
      featuredImage: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=600&q=80',
      description: 'Custom non-inventory item entered directly at POS terminal',
    };

    if (nonInvSaveToInventory) {
      addFabric(newItem);
    }

    addToCart(newItem, nonInvQty > 0 ? nonInvQty : 1);

    // Reset and close
    setNonInvName('');
    setNonInvCost('');
    setNonInvSelling('');
    setNonInvQty(1);
    setShowAddNonInventoryModal(false);
  };

  // Filter products for Find Product Modal & POS Catalog — STRICTLY active branch stock only
  const catalogFilteredFabrics = useMemo(() => {
    return fabrics.filter((fabric) => {
      const branchStock = getFabricBranchStock(fabric, currentLocation.id);
      if (branchStock <= 0) return false;
      const matchesCat = catalogCategory === 'All' || fabric.category === catalogCategory;
      const q = catalogSearch.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (fabric.name && fabric.name.toLowerCase().includes(q)) ||
        (fabric.code && fabric.code.toLowerCase().includes(q)) ||
        (fabric.barcode && fabric.barcode.toLowerCase().includes(q)) ||
        (fabric.color && fabric.color.toLowerCase().includes(q));
      return matchesCat && matchesSearch;
    });
  }, [fabrics, catalogCategory, catalogSearch, currentLocation.id]);

  const totalCatalogPages = Math.max(1, Math.ceil(catalogFilteredFabrics.length / CATALOG_PAGE_SIZE));
  const safeCatalogPage = Math.min(catalogPage, totalCatalogPages);
  const paginatedCatalogFabrics = useMemo(() => {
    const start = (safeCatalogPage - 1) * CATALOG_PAGE_SIZE;
    return catalogFilteredFabrics.slice(start, start + CATALOG_PAGE_SIZE);
  }, [catalogFilteredFabrics, safeCatalogPage]);

  useEffect(() => {
    setCatalogPage(1);
  }, [catalogCategory, catalogSearch]);

  useEffect(() => {
    if (catalogPage > totalCatalogPages) {
      setCatalogPage(totalCatalogPages);
    }
  }, [catalogPage, totalCatalogPages]);

  const categories = useMemo(() => {
    const master = storeSettings.customCategories && storeSettings.customCategories.length > 0
      ? storeSettings.customCategories
      : ['Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Chiffon', 'Georgette', 'Denim', 'Velvet'];
    return ['All', ...master];
  }, [storeSettings.customCategories]);

  return (
    <div className="w-full bg-[#f8fafc] min-h-screen text-slate-800 flex flex-col font-sans">
      {/* 1. TOP HEADER BAR */}
      <header className="bg-white border-b border-slate-200 px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Brand Logo & Configurable POS Heading */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-black shadow-2xs">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <span
                className="text-base sm:text-lg font-black tracking-tight text-slate-900 leading-none"
                style={getOrgNameFontCssStyle(storeSettings, { includeSize: false })}
              >
                {storeSettings.posHeading || storeSettings.businessName || 'Takkufy POS'}
              </span>
              {storeSettings.posBadgeText && (
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {storeSettings.posBadgeText}
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowQuickEditHeadingModal(true)}
                title="Edit POS Screen Heading & Announcement"
                className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            </div>
            {storeSettings.posSubheading && (
              <span className="text-[10px] text-slate-500 font-medium">
                {storeSettings.posSubheading}
              </span>
            )}
          </div>
        </div>

        {/* Scan Barcode / Search Box with Sleek Slate & Indigo Focus */}
        <form
          onSubmit={handleBarcodeSubmit}
          className="flex-1 max-w-md relative"
        >
          <div className="relative flex items-center">
            <input
              ref={searchInputRef}
              type="text"
              value={barcodeSearch}
              onChange={(e) => setBarcodeSearch(e.target.value)}
              placeholder="Scan Barcode / Search Product... [Alt+S]"
              className="w-full pl-4 pr-10 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/10 font-medium transition-all shadow-2xs"
            />
            <button
              type="submit"
              className="absolute right-3 text-slate-400 hover:text-indigo-600"
              title="Search / Scan"
            >
              <Search className="w-4 h-4 text-slate-400" />
            </button>
          </div>

          {/* Quick Search Autocomplete Dropdown with Eye (View Details) Icon */}
          {barcodeSearch.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-xl shadow-xl border border-slate-200 z-50 max-h-72 overflow-y-auto divide-y divide-slate-100">
              {fabrics
                .filter(
                  (f) =>
                    getFabricBranchStock(f, currentLocation.id) > 0 &&
                    ((f.name && f.name.toLowerCase().includes(barcodeSearch.toLowerCase())) ||
                      (f.barcode && f.barcode.toLowerCase().includes(barcodeSearch.toLowerCase())) ||
                      (f.code && f.code.toLowerCase().includes(barcodeSearch.toLowerCase())) ||
                      (f.color && f.color.toLowerCase().includes(barcodeSearch.toLowerCase())))
                )
                .slice(0, 8)
                .map((f) => {
                  const branchStock = getFabricBranchStock(f, currentLocation.id);
                  const cipherCode = getProductCipher(f);

                  return (
                    <div
                      key={f.id}
                      className="p-2.5 hover:bg-slate-50 flex items-center justify-between gap-3 text-xs transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {safeImageSrc(f.featuredImage) ? (
                          <img
                            src={safeImageSrc(f.featuredImage)}
                            alt={f.name}
                            className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center text-[10px] font-bold text-slate-400">
                            {f.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                            <span>{f.name}</span>
                            <span className="font-mono text-[10px] text-slate-500 font-normal">[SKU: {f.code}]</span>
                          </div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                            <span>{f.color} • {f.category}</span>
                            <span className="font-mono font-bold text-emerald-700">
                              Branch Stock: {formatUnitQuantity(branchStock, f.unit, { short: true })}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <span className="font-bold font-mono text-slate-900 block leading-tight">
                            {currency} {Number(f.retailPrice || 0).toFixed(2)}
                          </span>
                          {cipherCode && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[9px] font-mono font-bold text-amber-800 bg-amber-50 px-1 py-0.2 rounded border border-amber-300 mt-0.5"
                              title="Staff Confidential Price Code (Cipher)"
                            >
                              <Lock className="w-2 h-2 text-amber-600" />
                              <span>Pcode: {cipherCode}</span>
                            </span>
                          )}
                        </div>
                        {/* Eye (View Details) button */}
                        <button
                          type="button"
                          id={`pos-quicksearch-view-${f.id}`}
                          title="View Product Lifecycle & Sourcing Details"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAuditProduct(f);
                          }}
                          className="p-1.5 bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 rounded-lg transition-colors border border-slate-200 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {/* Add to Cart button */}
                        <button
                          type="button"
                          id={`pos-quicksearch-add-${f.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectFabricForCart(f, 1);
                            setBarcodeSearch('');
                          }}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  );
                })}
              {fabrics.filter(
                (f) =>
                  getFabricBranchStock(f, currentLocation.id) > 0 &&
                  ((f.name && f.name.toLowerCase().includes(barcodeSearch.toLowerCase())) ||
                    (f.barcode && f.barcode.toLowerCase().includes(barcodeSearch.toLowerCase())) ||
                    (f.code && f.code.toLowerCase().includes(barcodeSearch.toLowerCase())))
              ).length === 0 && (
                <div className="p-3 text-center text-xs text-slate-500">
                  No in-stock products at {currentLocation.name} matched "{barcodeSearch}".
                </div>
              )}
            </div>
          )}
        </form>

        {/* Action Buttons Row */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Shift Control Button */}
          <button
            onClick={() => setShowShiftModal(true)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold tracking-wide uppercase transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer ${
              currentShift
                ? 'border border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                : 'border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 ring-2 ring-amber-400/50'
            }`}
            title="Shift Management (Start / End Shift with Opening Float & Cash Discrepancy Tracking)"
          >
            <Clock className={`w-3.5 h-3.5 ${currentShift ? 'text-emerald-700' : 'text-amber-700'}`} />
            <span>
              {currentShift
                ? `${currentShift.counterName || 'Counter 1'} • Shift ${currentShift.shiftNumber}`
                : 'START SHIFT TO BILL'}
            </span>
            {currentShift ? (
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            ) : (
              <span className="text-[10px] bg-amber-600 text-white px-1.5 py-0.2 rounded font-bold uppercase">Required</span>
            )}
          </button>

          {/* Return Product from Bill (Deduct from Current Receipt) */}
          {checkModuleFeature('pos', 'returns') && (
            <button
              onClick={() => {
                setReturnPrefillInvoice(undefined);
                setShowReturnProductModal(true);
              }}
              className="px-3.5 py-1.5 rounded-lg border-2 border-amber-500/80 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 hover:from-amber-500/25 hover:to-orange-500/20 text-amber-950 text-xs font-black tracking-wide uppercase transition-all flex items-center gap-2 shadow-xs hover:shadow-md hover:scale-[1.02] active:scale-[0.98] ring-2 ring-amber-400/30 cursor-pointer"
              title="Return product from a previous bill and deduct its price from the current sale receipt"
            >
              <RotateCcw className="w-4 h-4 text-amber-700 animate-spin-reverse" />
              <span className="font-extrabold">RETURN PRODUCT</span>
              <span className="text-[10px] bg-amber-600 text-white px-2 py-0.5 rounded-full font-bold shadow-2xs">
                -Deduct from Bill
              </span>
            </button>
          )}

          {/* Bill Tracking */}
          {checkModuleFeature('pos', 'bill_tracking') && (
            <button
              onClick={() => setShowBillTrackingModal(true)}
              className="px-3 py-1.5 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-bold tracking-wide uppercase transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
              title="Bill Tracking & Audit History (Search by branchcodeyymmddxxx, add notes, reprint, returns)"
            >
              <FileText className="w-3.5 h-3.5 text-sky-700" />
              <span>BILL TRACKING</span>
            </button>
          )}

          {/* Offline Mode & High-Capacity IndexedDB Indicator */}
          <OfflineStatusIndicator />

          <button
            onClick={() => {
              setCatalogSearch('');
              setShowFindProductModal(true);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold tracking-wide uppercase transition-colors"
          >
            FIND PRODUCT
          </button>

          {checkModuleFeature('pos', 'hold_bills') && (
            <button
              onClick={handleOpenHoldModal}
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50/70 hover:bg-amber-100/90 active:bg-amber-200 text-amber-900 text-xs font-bold tracking-wide uppercase transition-all flex items-center gap-1.5 shadow-2xs hover:shadow-xs active:scale-95 cursor-pointer"
              title="Hold current bill (with optional reference name)"
            >
              <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
              <span>HOLD</span>
            </button>
          )}

          {/* POS to Web Offers & Top Notice Controller */}
          {storeSettings.featureModules?.enableStorefront !== false &&
            checkModuleFeature('pos', 'web_offers') &&
            (currentUser.role === 'super_admin' || currentUser.role === 'branch_admin' || checkPermission('canSetWebOffersFromPos')) && (
            <button
              type="button"
              onClick={() => setShowWebOffersModal(true)}
              className="px-3 py-1.5 rounded-lg border border-cyan-400 bg-cyan-50 hover:bg-cyan-100 text-cyan-950 text-xs font-bold tracking-wide uppercase transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
              title="Publish Web Storefront Flash Offers, Discount Tags & Top Notice from POS"
            >
              <Globe className="w-3.5 h-3.5 text-cyan-700" />
              <span>WEB OFFERS & NOTICE</span>
            </button>
          )}

          {/* Website-to-Branch-Cashier Live Chat Button */}
          {storeSettings.featureModules?.enableStorefront !== false &&
            checkModuleFeature('pos', 'branch_chat') && (
          <button
            type="button"
            onClick={() => setShowCashierChatModal(true)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold tracking-wide uppercase transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer ${
              pendingWebsiteChatsCount > 0
                ? 'border-indigo-400 bg-indigo-50 text-indigo-900 hover:bg-indigo-100 ring-2 ring-indigo-400/40'
                : 'border-slate-300 hover:bg-slate-50 text-slate-700'
            }`}
            title="Website customer live inquiries for this branch cashier (24h auto-expiry)"
          >
            <MessageSquare
              className={`w-3.5 h-3.5 ${
                pendingWebsiteChatsCount > 0 ? 'text-indigo-600' : 'text-slate-500'
              }`}
            />
            <span>WEBSITE CHAT</span>
            {pendingWebsiteChatsCount > 0 ? (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black animate-pulse">
                {pendingWebsiteChatsCount}
              </span>
            ) : (
              (branchChats || []).length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                  {(branchChats || []).length}
                </span>
              )
            )}
          </button>
          )}

          {checkModuleFeature('pos', 'hold_bills') && (
            <button
              onClick={() => setShowHoldListModal(true)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold tracking-wide uppercase transition-colors relative"
            >
              <span>HOLD LIST</span>
              {heldBills.length > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                  {heldBills.length}
                </span>
              )}
            </button>
          )}

          {/* Print Last Bill Button */}
          <button
            onClick={handlePrintLastBill}
            className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold tracking-wide uppercase transition-colors flex items-center gap-1.5"
            title="Reprint the most recent completed bill"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600" />
            <span>PRINT LAST BILL</span>
          </button>

          {checkModuleFeature('pos', 'cash_drawer') && (
            <button
              onClick={handleOpenCashDrawer}
              className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold tracking-wide uppercase transition-colors"
            >
              OPEN CASH DRAWER
            </button>
          )}

          {onExit && (
            <button
              onClick={onExit}
              className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold tracking-wide uppercase transition-colors"
            >
              EXIT
            </button>
          )}
        </div>
      </header>

      {/* POS Shift Enforcement Banner */}
      {!currentShift && (
        <div className="bg-amber-500/10 border-b border-amber-300/80 px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-amber-950">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-medium">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-700 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-amber-900">Cashier Shift Required:</span>{' '}
              <span>POS billing and cashier transactions are locked until you start your shift with opening cash float and branch counter.</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowShiftModal(true)}
            className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors shrink-0 flex items-center gap-1.5 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Start Shift Now</span>
          </button>
        </div>
      )}

      {/* Instant Staff Product Scan Feedback Bar with Confidential Price Code (Cipher) */}
      {scannedFeedback && (
        <div className="mx-3 sm:mx-6 mt-2.5 p-2.5 rounded-xl border bg-indigo-50/95 text-indigo-950 border-indigo-200 flex items-center justify-between text-xs shadow-xs animate-in slide-in-from-top-2 duration-150">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Barcode className="w-3.5 h-3.5" />
            </div>
            <span>
              <strong>{scannedFeedback.name}</strong> • <span className="font-mono text-slate-600 font-semibold">SKU: {scannedFeedback.code}</span>
            </span>
            <span className="text-slate-400">•</span>
            <span className="font-mono font-bold text-slate-900">
              {currency} {Number(scannedFeedback.price || 0).toFixed(2)}/{scannedFeedback.unit === 'pieces' ? 'pc' : 'm'}
            </span>
            <span className="text-slate-400">•</span>
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-600 text-white font-mono font-bold text-[11px] shadow-2xs"
              title="Product Price Code"
            >
              <Lock className="w-2.5 h-2.5 text-indigo-200" />
              <span>Pcode: {scannedFeedback.cipherCode}</span>
            </span>
            <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
              Added to Bill
            </span>
          </div>
          <button
            type="button"
            onClick={() => setScannedFeedback(null)}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 cursor-pointer"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* POS Terminal Low Stock & Out of Stock Notification Banner */}
      {scannedStockAlert && (
        <div
          className={`mx-3 sm:mx-6 mt-2.5 p-3 rounded-xl border flex items-center justify-between text-xs font-bold shadow-sm animate-in slide-in-from-top-2 duration-150 ${
            scannedStockAlert.isOutOfStock
              ? 'bg-rose-50 text-rose-950 border-rose-300'
              : 'bg-amber-50 text-amber-950 border-amber-300'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                scannedStockAlert.isOutOfStock ? 'bg-rose-200 text-rose-800' : 'bg-amber-200 text-amber-800'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-black uppercase tracking-wider text-[11px] block">
                  {scannedStockAlert.isOutOfStock ? '🔴 OUT OF STOCK WARNING' : '⚠️ LOW STOCK ALERT IN POS'}
                </span>
                {scannedStockAlert.cipherCode && (
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-mono text-[10px] bg-indigo-100 text-indigo-900 border border-indigo-300"
                    title="Product Price Code"
                  >
                    <Lock className="w-2.5 h-2.5 text-indigo-600" />
                    <span>Pcode: {scannedStockAlert.cipherCode}</span>
                  </span>
                )}
              </div>
              <span className="text-xs font-medium">
                <strong>{scannedStockAlert.fabricName}</strong> (SKU: {scannedStockAlert.fabricCode}) has{' '}
                <strong className="underline font-mono">
                  {formatUnitQuantity(scannedStockAlert.currentStock, scannedStockAlert.unit)}
                </strong>{' '}
                available at <strong>{currentLocation.name}</strong>
                {scannedStockAlert.isOutOfStock
                  ? ' — out of stock at this branch.'
                  : ` (Alert threshold: ${
                      scannedStockAlert.unit === 'pieces'
                        ? `${scannedStockAlert.minStock} pieces`
                        : `${scannedStockAlert.minStock}m`
                    })`}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setScannedStockAlert(null)}
            className="p-1 rounded-lg hover:bg-black/10 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            title="Dismiss Alert"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Optional Cashier Notice / Marquee Announcement Banner */}
      {storeSettings.posAnnouncement && (
        <div className="bg-gradient-to-r from-amber-500 via-amber-600 to-amber-500 text-white px-4 py-1.5 text-xs font-semibold flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2 truncate">
            <span className="px-1.5 py-0.2 bg-amber-800/60 rounded text-[10px] font-bold uppercase tracking-wider">
              Staff Announcement
            </span>
            <span className="truncate">{storeSettings.posAnnouncement}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowQuickEditHeadingModal(true)}
            className="text-[11px] underline opacity-90 hover:opacity-100 shrink-0 ml-2 cursor-pointer"
          >
            Edit Notice
          </button>
        </div>
      )}

      {/* 2. SUB-BAR: Status & Session Info (Modern Minimal) */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 flex items-center justify-between text-xs text-slate-500">
        <div className="flex items-center gap-3">
          <span className="font-bold text-slate-900">
            {currentShift ? `${currentShift.counterName || 'Counter 1'} · Shift #${currentShift.shiftNumber}` : 'Terminal Standby · Shift Required'}
          </span>
          <span className="text-slate-300">·</span>
          <span>
            {currentLocation.name}
            {isGlobalLocation && (
              <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                POS Branch Stock
              </span>
            )}
          </span>
          <span className="text-slate-300">·</span>
          <span>Cashier: <strong className="text-slate-800">{currentUser.name}</strong></span>
        </div>
        <div className="flex items-center gap-3 font-mono font-medium text-slate-600 tabular-nums">
          <span>{currentDateTime}</span>
        </div>
      </div>

      {/* 3. MAIN BILLING WORKSPACE: 60-40 SPLIT (Catalog Left / Cart Right) */}
      <div className="p-3 sm:p-5 flex-1 max-w-[1680px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: 60% Split (Catalog Grid or Detailed Items Table) */}
        <div className="lg:col-span-7 flex flex-col gap-4 min-w-0">
          {/* View Mode Switcher & Catalog Controls Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setPosViewMode('catalog')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                  posViewMode === 'catalog'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Product Catalog</span>
                <span className="text-[10px] opacity-80 font-mono">({catalogFilteredFabrics.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setPosViewMode('table')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
                  posViewMode === 'table'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Detailed Items Table</span>
                {cart.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-mono font-bold">
                    {cart.length}
                  </span>
                )}
              </button>
            </div>

            {posViewMode === 'catalog' && (
              <div className="flex-1 max-w-xs relative min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Filter catalog fabrics..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-600 focus:bg-white transition-all font-medium"
                />
                {catalogSearch && (
                  <button
                    type="button"
                    onClick={() => setCatalogSearch('')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Conditional Left Body: Catalog Grid vs Detailed Table */}
          {posViewMode === 'catalog' ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3.5 flex flex-col min-h-[640px]">
              {/* Category Segmented Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs no-scrollbar">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCatalogCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      catalogCategory === cat
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Products Grid (Branch-Only Stock) */}
              <div className="flex-1 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 pr-1 max-h-[540px]">
                {paginatedCatalogFabrics.length === 0 ? (
                  <div className="col-span-full py-16 text-center text-slate-400">
                    <p className="text-sm font-semibold text-slate-600">
                      No in-stock products available at {currentLocation.name}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      POS catalog displays stock physically available at the active branch only.
                    </p>
                  </div>
                ) : (
                  paginatedCatalogFabrics.map((fabric) => {
                  const branchStock = getFabricBranchStock(fabric, currentLocation.id);
                  const inStock = branchStock > 0;
                  const cipherCode = getProductCipher(fabric);

                  return (
                    <div
                      key={fabric.id}
                      onClick={() => handleSelectFabricForCart(fabric, 1)}
                      className="bg-white rounded-xl border border-slate-200 hover:border-indigo-600 hover:shadow-md transition-all cursor-pointer p-2.5 flex flex-col justify-between group relative"
                    >
                      <div className="relative h-28 w-full bg-slate-100 rounded-lg overflow-hidden mb-2 flex items-center justify-center">
                        {safeImageSrc(fabric.featuredImage) ? (
                          <img
                            src={safeImageSrc(fabric.featuredImage)}
                            alt={fabric.name}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">{fabric.category || 'Fabric'}</span>
                        )}
                        <span className="absolute top-1.5 left-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-900/80 text-white">
                          {fabric.category}
                        </span>
                        {fabric.color && (
                          <span
                            className="absolute bottom-1.5 right-1.5 w-3.5 h-3.5 rounded-full border border-white shadow-xs"
                            style={{ backgroundColor: fabric.colorHex || '#ccc' }}
                            title={fabric.color}
                          />
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="font-bold text-slate-900 text-xs truncate group-hover:text-indigo-600 transition-colors">
                          {fabric.name}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-mono text-[10px]">SKU: {fabric.code}</span>
                          <span className={`font-mono font-bold text-[10px] ${inStock ? 'text-emerald-700' : 'text-rose-600'}`}>
                            {inStock
                              ? formatUnitQuantity(branchStock, fabric.unit, { short: true })
                              : 'Out'}
                          </span>
                        </div>
                        {fabric.expiryDate && (() => {
                          const cardExp = getProductExpiryStatus(
                            fabric.expiryDate,
                            storeSettings.alertSettings?.expiryLookaheadDays ?? 30
                          );
                          const expBadgeCls =
                            cardExp.status === 'expired'
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : cardExp.status === 'expiring_soon'
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-slate-100 text-slate-600 border-slate-200';
                          return (
                            <div className="pt-0.5">
                              <span className={`inline-block px-1.5 py-0.2 rounded border text-[9px] font-mono font-bold ${expBadgeCls}`}>
                                EXP: {fabric.expiryDate}
                                {cardExp.status === 'expired'
                                  ? ' · EXPIRED'
                                  : cardExp.status === 'expiring_soon' && cardExp.daysRemaining !== null
                                  ? ` · ${cardExp.daysRemaining}d`
                                  : ''}
                              </span>
                            </div>
                          );
                        })()}
                      </div>

                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
                        <div className="flex flex-col">
                          {(() => {
                            const cardPrice = getPosUnitPrice(fabric);
                            return (
                              <span className={`font-black font-mono text-xs flex items-center gap-1 ${cardPrice.appliedTier === 'wholesale' ? 'text-indigo-700' : 'text-slate-900'}`}>
                                {currency} {Number(cardPrice.unitPrice || 0).toFixed(2)}
                                <span className="text-[10px] font-normal text-slate-500">/{fabric.unit === 'pieces' ? 'pc' : 'm'}</span>
                                {cardPrice.appliedTier === 'wholesale' && (
                                  <span className="text-[9px] font-bold px-1 rounded bg-indigo-100 text-indigo-700">WS</span>
                                )}
                              </span>
                            );
                          })()}
                          {cipherCode && (
                            <span className="text-[9px] font-mono text-amber-800">
                              {cipherCode}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectFabricForCart(fabric, 1);
                          }}
                          className="px-2 py-1 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  );
                })
                )}
              </div>
              {catalogFilteredFabrics.length > CATALOG_PAGE_SIZE && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Showing <strong className="font-mono text-slate-900">{(safeCatalogPage - 1) * CATALOG_PAGE_SIZE + 1}–{Math.min(safeCatalogPage * CATALOG_PAGE_SIZE, catalogFilteredFabrics.length)}</strong> of <strong className="font-mono text-slate-900">{catalogFilteredFabrics.length}</strong>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeCatalogPage <= 1}
                      onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[11px] disabled:opacity-40 cursor-pointer"
                    >
                      Prev
                    </button>
                    <span className="font-mono text-[11px] font-bold text-slate-800 px-1.5">
                      {safeCatalogPage} / {totalCatalogPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeCatalogPage >= totalCatalogPages}
                      onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[11px] disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* DETAILED BILLING TABLE MODE */
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col min-h-[620px] relative">
              {/* Billing Table */}
              <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-white text-slate-800 text-xs font-bold uppercase tracking-wider">
                  <th className="py-3 px-4 w-12 text-center">#</th>
                  <th className="py-3 px-4">ITEM</th>
                  <th className="py-3 px-4 text-right">PRICE</th>
                  <th className="py-3 px-4 text-center">QTY</th>
                  <th className="py-3 px-4 text-center min-w-[130px]">DISCOUNT</th>
                  <th className="py-3 px-4 text-right">TOTAL</th>
                  <th className="py-3 px-4 text-center w-20">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-medium">
                {cart.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-24 text-center">
                      <p className="text-slate-500 italic text-sm">No items in cart</p>
                    </td>
                  </tr>
                ) : (
                  cartWithAllocations.map((item, index) => {
                    const isReturn = Boolean(item.isReturn);
                    const lineGross = item.quantity * item.unitPrice;
                    const lineDiscount = calculateLineDiscount(item);
                    const addlDisc = item.allocatedAdditionalDiscount || 0;
                    const lineTotal = isReturn ? lineGross : Math.max(0, lineGross - lineDiscount - addlDisc);

                    return (
                      <tr
                        key={`${item.fabric.id}_${index}`}
                        className={`transition-colors ${
                          isReturn
                            ? 'bg-rose-50/50 hover:bg-rose-50 border-l-4 border-l-rose-500'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-4 text-center text-slate-500 font-bold">{index + 1}</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 text-sm leading-tight flex items-center gap-1.5 flex-wrap">
                            {isReturn && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-rose-100 text-rose-900 border border-rose-300 inline-flex items-center gap-1 shrink-0">
                                <RotateCcw className="w-2.5 h-2.5 text-rose-700" />
                                RETURN
                              </span>
                            )}
                            <span>{item.fabric.name}</span>
                          </div>
                          {isReturn ? (
                            <div className="text-[11px] text-rose-800 font-medium mt-0.5 space-y-0.5">
                              {item.returnSourceInvoice && (
                                <div className="font-bold text-rose-700">
                                  Deducted from Bill #{item.returnSourceInvoice}
                                </div>
                              )}
                              {item.returnReason && (
                                <div className="text-[10px] text-slate-600 italic">
                                  Reason: {item.returnReason}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                style={{ backgroundColor: item.fabric.colorHex }}
                              />
                              <span>{item.fabric.color}</span>
                              <span>•</span>
                              <span className="font-mono text-slate-500 text-[11px]">SKU: {item.fabric.code}</span>
                              {item.selectedPriceVariantLabel && (
                                <span className="px-1.5 py-0.2 rounded font-mono font-bold text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  {item.selectedPriceVariantLabel}
                                </span>
                              )}
                            </div>
                          )}
                          {!isReturn && ((item.fabric.discountValue !== undefined && item.fabric.discountValue > 0) || Boolean(item.fabric.isOfferItem && item.fabric.offerDiscountPercent)) && (
                            <div className="mt-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                <Tag className="w-2.5 h-2.5 text-amber-700" />
                                Barcode Discount: {item.fabric.discountType === 'fixed' ? `${currency} ${Number(item.fabric.discountValue || 0).toFixed(2)} OFF` : `${Number(item.fabric.discountValue || item.fabric.offerDiscountPercent || 0)}% OFF`}
                              </span>
                            </div>
                          )}

                          {/* Shelf-life / Expiry warning indicator on Cart Item Row */}
                          {!isReturn && item.fabric.expiryDate && (() => {
                            const lineExp = getProductExpiryStatus(
                              item.fabric.expiryDate,
                              storeSettings.alertSettings?.expiryLookaheadDays ?? 30
                            );
                            if (lineExp.status === 'expired') {
                              return (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black bg-rose-100 text-rose-900 border border-rose-300 font-mono">
                                    <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                                    EXPIRED (EXP: {item.fabric.expiryDate})
                                  </span>
                                </div>
                              );
                            }
                            if (lineExp.status === 'expiring_soon') {
                              return (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-950 border border-amber-300 font-mono">
                                    <AlertTriangle className="w-2.5 h-2.5 text-amber-700" />
                                    EXPIRING IN {lineExp.daysRemaining}d ({item.fabric.expiryDate})
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <div className="mt-0.5 text-[10px] font-mono text-slate-500">
                                {item.fabric.mfdDate ? `MFD: ${item.fabric.mfdDate} · ` : ''}EXP: {item.fabric.expiryDate}
                              </div>
                            );
                          })()}

                          {/* Low Stock Indicator on Cart Item Row (only for sales) */}
                          {!isReturn && (() => {
                            const bStock = getFabricBranchStock(item.fabric, currentLocation.id);
                            const mStock = item.fabric.minStockAlert ?? 10;
                            if (bStock <= 0) {
                              return (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-black bg-rose-100 text-rose-900 border border-rose-300">
                                    <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                                    OUT OF STOCK (0 {item.fabric.unit === 'pieces' ? 'pcs' : 'm'} at {currentLocation.name})
                                  </span>
                                </div>
                              );
                            }
                            if (bStock <= mStock) {
                              return (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-950 border border-amber-300">
                                    <AlertTriangle className="w-2.5 h-2.5 text-amber-700" />
                                    LOW STOCK: {formatUnitQuantity(bStock, item.fabric.unit)} left (Min: {item.fabric.unit === 'pieces' ? `${mStock} pieces` : `${mStock}m`})
                                  </span>
                                </div>
                              );
                            }
                            return null;
                          })()}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="font-mono font-semibold text-slate-800 text-xs">
                            {currency} {item.unitPrice.toFixed(2)}
                          </div>
                          {getProductCipher(item.fabric) && (
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              Pcode: {getProductCipher(item.fabric)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {(() => {
                            const isPiece = item.fabric.unit === 'pieces';
                            const stepVal = isPiece ? 1 : 0.25;
                            const minVal = isPiece ? 1 : 0.25;
                            const isNonInv = item.fabric.id.startsWith('noninv_');
                            const branchStock = getFabricBranchStock(item.fabric, currentLocation.id);
                            const maxStock = !isReturn && !isNonInv && branchStock > 0 ? branchStock : undefined;
                            const applyQty = (nextQty: number) => {
                              const clamped = maxStock !== undefined ? Math.min(maxStock, nextQty) : nextQty;
                              if (maxStock !== undefined && nextQty > maxStock + 0.0001) {
                                triggerPrintToast(`Max ${formatUnitQuantity(maxStock, item.fabric.unit, { short: true })} available at ${currentLocation.name}.`, 'warning');
                              }
                              const finalQty = Math.max(minVal, clamped);
                              if (isReturn && item.returnSourceInvoice && !item.returnSourceInvoice.startsWith('MANUAL')) {
                                const normInv = item.returnSourceInvoice.trim().replace(/^#/, '').toUpperCase();
                                const origSale = crossBranchSales.find(
                                  (s) => (s.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase() === normInv
                                );
                                if (origSale) {
                                  const hypotheticalItems = cartWithAllocations
                                    .map((c, cIdx) => (cIdx === index ? { ...c, quantity: finalQty } : c))
                                    .filter(
                                      (c) =>
                                        c.isReturn &&
                                        (c.returnSourceInvoice || '').trim().replace(/^#/, '').toUpperCase() === normInv
                                    );
                                  const check = validateBillReturnQuantities({
                                    sale: origSale,
                                    requestedItems: hypotheticalItems.map((hi) => ({
                                      fabricId: hi.fabric?.id || '',
                                      fabricCode: hi.fabric?.code || '',
                                      fabricName: hi.fabric?.name || '',
                                      variantId: hi.selectedVariantId,
                                      quantity: Number(hi.quantity || 0),
                                    })),
                                    allSales: crossBranchSales,
                                    returns: crossBranchReturns,
                                    returnVouchers,
                                    locations,
                                  });
                                  if (!check.valid) {
                                    triggerPrintToast(check.error || 'Cannot exceed remaining returnable bill quantity.', 'warning');
                                    return;
                                  }
                                }
                              } else if (isReturn && !item.isReturnVoucherRedemption) {
                                const mCheck = validateManualReturnEligibility({
                                  fabric: item.fabric,
                                  requestedQuantity: finalQty,
                                  fabrics: allFabrics && allFabrics.length > 0 ? allFabrics : fabrics,
                                  sales: crossBranchSales,
                                  returns: crossBranchReturns,
                                  returnVouchers,
                                  vendorReturns,
                                  inwardPurchaseOrders,
                                  goodsReceivedNotes,
                                  purchaseOrders,
                                  supplierTransactions,
                                  pendingCartItems: cartWithAllocations.filter((_, cIdx) => cIdx !== index),
                                  locations,
                                });
                                if (!mCheck.valid) {
                                  addActivityLog({
                                    actionType: 'false_return_attempt',
                                    summary: `Blocked manual return qty increase: ${item.fabric?.name} (${finalQty})`.slice(0, 190),
                                    details: mCheck.error,
                                    referenceId: item.fabric?.barcode || item.fabric?.code || item.fabric?.id,
                                    operatorId: currentUserId || 'staff',
                                    operatorName: currentUser?.name || 'Cashier',
                                    locationId: currentLocation.id,
                                    severity: 'critical',
                                    alertCategory: 'false_return',
                                    metadata: {
                                      fabricId: item.fabric?.id,
                                      fabricCode: item.fabric?.code,
                                      barcode: item.fabric?.barcode,
                                      requestedQty: finalQty,
                                      anomalyReason: mCheck.anomalyReason,
                                      source: 'pos_qty_stepper',
                                    },
                                  });
                                  triggerPrintToast(mCheck.error || 'Cannot exceed verified sales/arrival quantity.', 'warning');
                                  return;
                                }
                              }
                              updateCartItemQty(index, finalQty);
                            };
                            return (
                              <div className="inline-flex items-center border border-slate-300 rounded-lg bg-white overflow-hidden shadow-2xs">
                                <button
                                  type="button"
                                  onClick={() => applyQty(parseFloat((item.quantity - stepVal).toFixed(2)))}
                                  className="px-2 py-1 text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                                  title="Decrease quantity"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <input
                                  type="number"
                                  step={stepVal}
                                  min={minVal}
                                  max={maxStock}
                                  aria-label="Quantity"
                                  value={item.quantity}
                                  onChange={(e) => applyQty(parseFloat(e.target.value) || minVal)}
                                  className="w-12 text-center font-mono font-bold text-slate-900 focus:outline-none text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => applyQty(parseFloat((item.quantity + stepVal).toFixed(2)))}
                                  className="px-2 py-1 text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                                  title="Increase quantity"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {isReturn ? (
                            <span className="text-[10px] font-bold text-rose-700 bg-rose-100 px-2 py-1 rounded border border-rose-200 inline-block">
                              Returns Deducted
                            </span>
                          ) : !checkModuleFeature('pos', 'discounts') ? (
                            <div className="text-[10px] font-mono text-slate-500">
                              {lineDiscount > 0 ? `-Rs ${lineDiscount.toFixed(2)}` : 'No Disc'}
                            </div>
                          ) : (
                            <>
                              <div className="inline-flex items-center border border-slate-300 rounded-lg bg-white overflow-hidden shadow-2xs focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const currentType = item.discountType || 'percent';
                                    const newType = currentType === 'fixed' ? 'percent' : 'fixed';
                                    const currentVal =
                                      currentType === 'fixed'
                                        ? item.discountAmount ?? 0
                                        : item.discountPercent ?? 0;
                                    updateCartItemDiscount(index, currentVal, newType);
                                  }}
                                  className={`px-1.5 py-1 text-[10px] font-black border-r border-slate-200 transition-colors flex items-center gap-0.5 cursor-pointer select-none ${
                                    item.discountType === 'fixed'
                                      ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                                      : 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200'
                                  }`}
                                  title={`Click to toggle: ${
                                    item.discountType === 'fixed'
                                      ? 'Fixed (Rs) -> Switch to Percentage (%)'
                                      : 'Percentage (%) -> Switch to Fixed (Rs)'
                                  }`}
                                >
                                  <span>{item.discountType === 'fixed' ? 'Rs' : '%'}</span>
                                  <span className="text-[9px] opacity-60">⇄</span>
                                </button>
                                <input
                                  type="number"
                                  step={item.discountType === 'fixed' ? '1' : '0.5'}
                                  min="0"
                                  max={item.discountType === 'fixed' ? lineGross : 100}
                                  value={
                                    item.discountType === 'fixed'
                                      ? (item.discountAmount ?? 0) === 0
                                        ? ''
                                        : item.discountAmount
                                      : (item.discountPercent ?? 0) === 0
                                      ? ''
                                      : item.discountPercent
                                  }
                                  placeholder="0"
                                  onChange={(e) => {
                                    const val = parseFloat(e.target.value);
                                    updateCartItemDiscount(
                                      index,
                                      isNaN(val) ? 0 : val,
                                      item.discountType || 'percent'
                                    );
                                  }}
                                  className="w-14 px-1 py-1 text-center font-mono font-bold text-slate-900 focus:outline-none text-xs"
                                  aria-label="Edit discount"
                                />
                              </div>
                              {lineDiscount > 0 && (
                                <div className="text-[10px] font-mono text-emerald-700 font-bold mt-0.5">
                                  -Rs {lineDiscount.toFixed(2)}
                                </div>
                              )}
                              {item.allocatedAdditionalDiscount && item.allocatedAdditionalDiscount > 0 && (
                                <div
                                  className="text-[10px] font-mono text-emerald-800 font-bold mt-0.5 bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200"
                                  title="Discount distributed from bill-level additional discount"
                                >
                                  + Addl: -Rs {(item.allocatedAdditionalDiscount || 0).toFixed(2)}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold">
                          {isReturn ? (
                            <span className="text-rose-700 font-black">-Rs {lineTotal.toFixed(2)}</span>
                          ) : !checkModuleFeature('pos', 'discounts') ? (
                            <span className="font-mono font-bold text-slate-900 text-xs">
                              {currency} {Number(Math.max(0, lineGross - lineDiscount)).toFixed(2)}
                            </span>
                          ) : (
                            <div className="inline-flex flex-col items-end">
                              <div className="inline-flex items-center border border-slate-300 rounded-lg bg-slate-50 focus-within:bg-white focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20 px-1.5 py-0.5">
                                <span className="text-[10px] text-slate-500 mr-1">{currency}</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  aria-label={`Edit line total for ${item.fabric.name}`}
                                  title="Edit product line total (difference becomes fixed discount; per-unit price stays locked if qty changes)"
                                  value={
                                    editingLineTotal?.index === index
                                      ? editingLineTotal.value
                                      : Number(Math.max(0, lineGross - lineDiscount)).toFixed(2)
                                  }
                                  onFocus={() =>
                                    setEditingLineTotal({
                                      index,
                                      value: Number(Math.max(0, lineGross - lineDiscount)).toFixed(2),
                                    })
                                  }
                                  onChange={(e) => setEditingLineTotal({ index, value: e.target.value })}
                                  onBlur={() => {
                                    if (editingLineTotal?.index === index) {
                                      const parsed = parseFloat(editingLineTotal.value);
                                      if (!isNaN(parsed) && parsed >= 0) {
                                        updateCartItemLineTotal(index, parsed);
                                      }
                                      setEditingLineTotal(null);
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      (e.currentTarget as HTMLInputElement).blur();
                                    } else if (e.key === 'Escape') {
                                      setEditingLineTotal(null);
                                      (e.currentTarget as HTMLInputElement).blur();
                                    }
                                  }}
                                  className="w-20 text-right font-mono font-bold text-slate-900 bg-transparent focus:outline-none text-xs"
                                />
                              </div>
                              {item.lockedUnitPriceAfterDiscount !== undefined && (
                                <span className="text-[9.5px] font-mono text-indigo-700 mt-0.5">
                                  @ {currency} {item.lockedUnitPriceAfterDiscount.toFixed(2)}/{item.fabric.unit === 'pieces' ? 'pc' : 'm'}
                                </span>
                              )}
                              {addlDisc > 0 && (
                                <span className="text-[9.5px] font-mono text-emerald-700 mt-0.5">
                                  Net: {currency} {lineTotal.toFixed(2)}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <button
                            onClick={() => removeFromCart(index)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors"
                            title="Remove row"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Bottom Left Floating Green Plus Button */}
          {checkModuleFeature('pos', 'non_inventory_item') && (
          <div className="p-4 flex items-center justify-between">
            <button
              onClick={() => {
                setShowAddNonInventoryModal(true);
              }}
              className="w-12 h-12 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-full flex items-center justify-center shadow-lg hover:shadow-xl transition-all cursor-pointer focus:outline-none focus:ring-4 focus:ring-emerald-300 group relative"
              title="Add Product Not In Inventory (Name, Cost, Selling Price)"
              aria-label="Add product not in inventory"
            >
              <Plus className="w-6 h-6 stroke-[3] group-hover:rotate-90 transition-transform duration-200" />
            </button>
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="hidden sm:inline-block font-medium">Quick-add item not in inventory</span>
            </div>
          </div>
          )}
        </div>
      )}
    </div>

        {/* RIGHT COLUMN: 40% Split - Active Cart, Totals & Payment */}
        <div id="pos-checkout-panel" className="lg:col-span-5 space-y-4 min-w-0">
          {/* Card 1: User & Customer Info (Modern Minimal) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 relative overflow-hidden">
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Sale Mode:</span>
                <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => handleToggleSaleMode('retail')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      saleMode === 'retail'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Retail
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleSaleMode('wholesale')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      saleMode === 'wholesale'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Wholesale
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">User:</span>
                <span className="text-slate-900 font-bold">{currentUser.name || 'Admin'}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Branch:</span>
                <div className="flex items-center gap-1">
                  <select
                    aria-label="Branch"
                    value={currentLocation.id}
                    onChange={(e) => setCurrentLocationId(e.target.value)}
                    className="bg-transparent text-slate-900 font-bold cursor-pointer focus:outline-none border-b border-dashed border-slate-300"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Customer:</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setShowCustomerModal(true)}
                    className="text-slate-900 font-bold hover:text-indigo-600 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-slate-400" />
                    <span className="truncate max-w-[120px]">{selectedCustomer ? selectedCustomer.name : 'Walk In Customer'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowQuickWalkInModal(true)}
                    className="px-1.5 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded text-[10px] font-bold flex items-center gap-0.5 cursor-pointer"
                    title="Quickly register walk-in customer using phone only"
                  >
                    <Sparkles className="w-2.5 h-2.5 text-indigo-600" />
                    <span>+ Quick Phone</span>
                  </button>
                </div>
              </div>

              {/* Customer Loyalty Bar */}
              {storeSettings.featureModules?.enableLoyaltyProgram !== false && (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="font-bold text-slate-900 text-xs">Customer Loyalty</span>
                  </div>
                  {selectedCustomer ? (
                    <span className="text-[10px] font-extrabold px-1.5 py-0.5 bg-indigo-100 text-indigo-900 rounded font-mono">
                      {availableLoyaltyPoints} Pts
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowQuickWalkInModal(true)}
                      className="text-[10px] font-bold text-indigo-600 underline hover:text-indigo-800 cursor-pointer"
                    >
                      + Add Phone
                    </button>
                  )}
                </div>

                {selectedCustomer ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-600">
                      <span>Will earn this purchase:</span>
                      <span
                        className={`font-mono font-bold ${
                          loyaltyPointsToEarn > 0 ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        +{loyaltyPointsToEarn} pts
                      </span>
                    </div>
                    {paymentMethod !== 'cash' && totalAmount > 0 && (
                      <div className="text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                        {paymentMethod === 'credit'
                          ? 'Credit sale: 0 pts earned (loyalty points apply to cash payments only).'
                          : `${paymentMethod.toUpperCase()} payment: 0 pts earned (cash payments only).`}
                      </div>
                    )}

                    {checkModuleFeature('pos', 'loyalty_redeem') && availableLoyaltyPoints >= (loyaltySettings.minPointsToRedeem || 50) ? (
                      <div className="pt-1 border-t border-slate-200 flex items-center justify-between gap-1.5">
                        <span className="text-[10px] text-slate-700 font-medium">Redeem for discount:</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            max={maxRedeemablePoints}
                            value={loyaltyPointsToRedeem || ''}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(maxRedeemablePoints, parseInt(e.target.value) || 0));
                              setLoyaltyPointsToRedeem(val);
                            }}
                            placeholder="Pts"
                            className="w-14 px-1.5 py-0.5 bg-white border border-slate-300 rounded text-center text-xs font-mono font-bold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setLoyaltyPointsToRedeem(maxRedeemablePoints)}
                            className="px-1.5 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded text-[10px] cursor-pointer"
                            title={`Redeem all eligible points (max ${maxRedeemablePoints})`}
                          >
                            Max
                          </button>
                          {loyaltyPointsToRedeem > 0 && (
                            <button
                              type="button"
                              onClick={() => setLoyaltyPointsToRedeem(0)}
                              className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                              title="Cancel point redemption"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-500 italic">
                        Min {loyaltySettings.minPointsToRedeem || 50} pts needed to redeem discounts.
                      </div>
                    )}

                    {loyaltyDiscountAmount > 0 && (
                      <div className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded flex justify-between border border-emerald-200">
                        <span>Loyalty Discount Applied:</span>
                        <span>-{currency} {loyaltyDiscountAmount.toFixed(2)}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-600">
                    {paymentMethod === 'cash' ? (
                      <>
                        Walk-in customer. Enter phone to award <strong>+{loyaltyPointsToEarn} pts</strong> for next visit!
                      </>
                    ) : (
                      <>Only cash payments award loyalty points ({paymentMethod.toUpperCase()} earns 0 pts).</>
                    )}
                  </div>
                )}
              </div>
              )}
            </div>
          </div>

          {/* Active Cart Line Items (Always visible in 60-40 split) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                  Active Bill Items
                </span>
                <span className="px-1.5 py-0.2 rounded-full bg-indigo-100 text-indigo-900 font-mono font-bold text-[10px]">
                  {cart.length}
                </span>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearCart();
                    setAppliedReturnVouchers([]);
                  }}
                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 transition-colors cursor-pointer"
                >
                  Clear Cart
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-7 text-center text-slate-400 space-y-1">
                <p className="text-xs font-semibold text-slate-600">No items in current bill</p>
                <p className="text-[11px] text-slate-400">Click any fabric on the left catalog or scan a barcode</p>
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 pr-1 space-y-1">
                {cartWithAllocations.map((item, index) => {
                  const isReturn = Boolean(item.isReturn);
                  const lineGross = item.quantity * item.unitPrice;
                  const lineDiscount = calculateLineDiscount(item);
                  const addlDisc = item.allocatedAdditionalDiscount || 0;
                  const lineTotal = isReturn ? lineGross : Math.max(0, lineGross - lineDiscount - addlDisc);

                  return (
                    <div key={`${item.fabric.id}_${item.selectedVariantId || item.variantLabel || index}`} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                          {isReturn && (
                            <span className="px-1 py-0.2 rounded text-[9px] font-black bg-rose-100 text-rose-800">
                              RET
                            </span>
                          )}
                          <span>{item.fabric.name}</span>
                        </div>
                        {(item.selectedVariantColor || item.selectedVariantSize || item.variantLabel) && (
                          <div className="text-[10.5px] font-medium text-indigo-700 truncate">
                            Variant:{' '}
                            {item.selectedVariantColor || item.selectedVariantSize
                              ? [item.selectedVariantColor, item.selectedVariantSize].filter(Boolean).join(' · ')
                              : item.variantLabel}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1 flex-wrap">
                          <span>{currency} {item.unitPrice.toFixed(2)}/{item.fabric.unit === 'pieces' ? 'pc' : 'm'}</span>
                          {lineDiscount > 0 && (
                            <span className="text-emerald-700 font-semibold">(-{currency} {lineDiscount.toFixed(2)})</span>
                          )}
                          {item.lockedUnitPriceAfterDiscount !== undefined && (
                            <span className="text-indigo-700 font-semibold">
                              [{currency} {item.lockedUnitPriceAfterDiscount.toFixed(2)}/u]
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* Inline Quantity Stepper */}
                        {(() => {
                          const isPiece = item.fabric.unit === 'pieces';
                          const stepVal = isPiece ? 1 : 0.25;
                          const minVal = isPiece ? 1 : 0.25;
                          const isNonInv = item.fabric.id.startsWith('noninv_');
                          const branchStock = getFabricBranchStock(item.fabric, currentLocation.id);
                          const maxStock = !isReturn && !isNonInv && branchStock > 0 ? branchStock : undefined;
                          const applyQty = (nextQty: number) => {
                            const clamped = maxStock !== undefined ? Math.min(maxStock, nextQty) : nextQty;
                            if (maxStock !== undefined && nextQty > maxStock + 0.0001) {
                              triggerPrintToast(`Max ${formatUnitQuantity(maxStock, item.fabric.unit, { short: true })} available at ${currentLocation.name}.`, 'warning');
                            }
                            const finalQty = Math.max(minVal, clamped);
                            if (isReturn && item.returnSourceInvoice && !item.returnSourceInvoice.startsWith('MANUAL')) {
                              const normInv = item.returnSourceInvoice.trim().replace(/^#/, '').toUpperCase();
                              const origSale = crossBranchSales.find(
                                (s) => (s.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase() === normInv
                              );
                              if (origSale) {
                                const hypotheticalItems = cartWithAllocations
                                  .map((c, cIdx) => (cIdx === index ? { ...c, quantity: finalQty } : c))
                                  .filter(
                                    (c) =>
                                      c.isReturn &&
                                      (c.returnSourceInvoice || '').trim().replace(/^#/, '').toUpperCase() === normInv
                                  );
                                const check = validateBillReturnQuantities({
                                  sale: origSale,
                                  requestedItems: hypotheticalItems.map((hi) => ({
                                    fabricId: hi.fabric?.id || '',
                                    fabricCode: hi.fabric?.code || '',
                                    fabricName: hi.fabric?.name || '',
                                    variantId: hi.selectedVariantId,
                                    quantity: Number(hi.quantity || 0),
                                  })),
                                  allSales: crossBranchSales,
                                  returns: crossBranchReturns,
                                  returnVouchers,
                                  locations,
                                });
                                if (!check.valid) {
                                  triggerPrintToast(check.error || 'Cannot exceed remaining returnable bill quantity.', 'warning');
                                  return;
                                }
                              }
                            } else if (isReturn && !item.isReturnVoucherRedemption) {
                              const mCheck = validateManualReturnEligibility({
                                fabric: item.fabric,
                                requestedQuantity: finalQty,
                                fabrics: allFabrics && allFabrics.length > 0 ? allFabrics : fabrics,
                                sales: crossBranchSales,
                                returns: crossBranchReturns,
                                returnVouchers,
                                vendorReturns,
                                inwardPurchaseOrders,
                                goodsReceivedNotes,
                                purchaseOrders,
                                supplierTransactions,
                                pendingCartItems: cartWithAllocations.filter((_, cIdx) => cIdx !== index),
                                locations,
                              });
                              if (!mCheck.valid) {
                                addActivityLog({
                                  actionType: 'false_return_attempt',
                                  summary: `Blocked manual return qty increase: ${item.fabric?.name} (${finalQty})`.slice(0, 190),
                                  details: mCheck.error,
                                  referenceId: item.fabric?.barcode || item.fabric?.code || item.fabric?.id,
                                  operatorId: currentUserId || 'staff',
                                  operatorName: currentUser?.name || 'Cashier',
                                  locationId: currentLocation.id,
                                  severity: 'critical',
                                  alertCategory: 'false_return',
                                  metadata: {
                                    fabricId: item.fabric?.id,
                                    fabricCode: item.fabric?.code,
                                    barcode: item.fabric?.barcode,
                                    requestedQty: finalQty,
                                    anomalyReason: mCheck.anomalyReason,
                                    source: 'pos_sidebar_stepper',
                                  },
                                });
                                triggerPrintToast(mCheck.error || 'Cannot exceed verified sales/arrival quantity.', 'warning');
                                return;
                              }
                            }
                            updateCartItemQty(index, finalQty);
                          };
                          return (
                            <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                              <button
                                type="button"
                                onClick={() => applyQty(Number((item.quantity - stepVal).toFixed(2)))}
                                className="px-1.5 py-0.5 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                step={stepVal}
                                min={minVal}
                                max={maxStock}
                                value={item.quantity}
                                onChange={(e) => applyQty(parseFloat(e.target.value) || minVal)}
                                className="w-11 text-center text-xs font-mono font-bold bg-white text-slate-900 border-x border-slate-200 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => applyQty(Number((item.quantity + stepVal).toFixed(2)))}
                                className="px-1.5 py-0.5 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          );
                        })()}

                        {/* Editable Line Total */}
                        {isReturn ? (
                          <span className="font-mono font-bold text-xs min-w-[70px] text-right text-rose-600">
                            -{currency} {lineTotal.toFixed(2)}
                          </span>
                        ) : !checkModuleFeature('pos', 'price_override') ? (
                          <span className="font-mono font-bold text-xs min-w-[70px] text-right text-slate-900">
                            {currency} {Math.max(0, lineGross - lineDiscount).toFixed(2)}
                          </span>
                        ) : (
                          <div className="inline-flex items-center border border-slate-200 hover:border-indigo-400 focus-within:border-indigo-600 rounded-lg bg-slate-50 focus-within:bg-white px-1 py-0.5">
                            <span className="text-[10px] font-mono text-slate-400 mr-0.5">{currency}</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              aria-label={`Line total for ${item.fabric.name}`}
                              title="Edit product total (remaining becomes fixed discount; unit rate locked if qty changes)"
                              value={
                                editingLineTotal?.index === index
                                  ? editingLineTotal.value
                                  : Number(Math.max(0, lineGross - lineDiscount)).toFixed(2)
                              }
                              onFocus={() =>
                                setEditingLineTotal({
                                  index,
                                  value: Number(Math.max(0, lineGross - lineDiscount)).toFixed(2),
                                })
                              }
                              onChange={(e) => setEditingLineTotal({ index, value: e.target.value })}
                              onBlur={() => {
                                if (editingLineTotal?.index === index) {
                                  const parsed = parseFloat(editingLineTotal.value);
                                  if (!isNaN(parsed) && parsed >= 0) {
                                    updateCartItemLineTotal(index, parsed);
                                  }
                                  setEditingLineTotal(null);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  (e.currentTarget as HTMLInputElement).blur();
                                } else if (e.key === 'Escape') {
                                  setEditingLineTotal(null);
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              className="w-16 text-right font-mono font-bold text-xs text-slate-900 bg-transparent focus:outline-none"
                            />
                          </div>
                        )}

                        {/* Remove */}
                        <button
                          type="button"
                          onClick={() => removeFromCart(index)}
                          className="p-1 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card 2: Totals Summary */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-slate-600">
              <span>Total Qty:</span>
              <span className="font-mono font-semibold text-slate-900">{totalQty.toFixed(2)}</span>
            </div>

            {returnsSubtotal > 0 ? (
              <div className="space-y-1.5 p-2 bg-slate-50 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between text-slate-700">
                  <span>Gross Sales:</span>
                  <span className="font-mono font-semibold">{currency} {salesSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between text-rose-700 font-bold">
                  <span className="flex items-center gap-1">
                    <RotateCcw className="w-3 h-3 text-rose-600" />
                    <span>Returned Goods Deducted:</span>
                  </span>
                  <span className="font-mono">-{currency} {returnsSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between text-slate-900 font-bold border-t border-slate-200 pt-1">
                  <span>Net Subtotal:</span>
                  <span className="font-mono">{currency} {subtotal.toFixed(2)}</span>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between text-slate-600">
                <span>Subtotal:</span>
                <span className="font-mono font-semibold text-slate-900">{currency} {subtotal.toFixed(2)}</span>
              </div>
            )}

            <div className="flex items-center justify-between text-slate-600">
              <span>Item Discounts:</span>
              <span className="font-mono font-semibold text-slate-900">{currency} {itemDiscounts.toFixed(2)}</span>
            </div>

            {/* Loyalty Discount Row (if applied) */}
            {loyaltyDiscountAmount > 0 && (
              <div className="flex items-center justify-between text-emerald-700 font-semibold">
                <span className="flex items-center gap-1">
                  <Award className="w-3 h-3 text-amber-600" />
                  <span>Loyalty Discount ({loyaltyPointsToRedeem} pts):</span>
                </span>
                <span className="font-mono font-bold">-{currency} {loyaltyDiscountAmount.toFixed(2)}</span>
              </div>
            )}

            {/* Applied Return Credit Vouchers & Quick Scan Trigger */}
            <div className="space-y-1.5">
              {appliedReturnVouchers.map((av) => (
                <div
                  key={av.voucherId}
                  className="p-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-amber-950 truncate">
                      {av.voucherNumber}
                    </div>
                    <div className="text-[10px] text-amber-800 truncate">
                      Issued at {av.originLocationName}
                      {av.originLocationId !== currentLocation.id ? ' (Cross-Branch)' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono font-bold text-amber-900 tabular-nums">
                      -{currency} {av.redeemedAmount.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAppliedReturnVouchers((prev) =>
                          prev.filter((item) => item.voucherId !== av.voucherId)
                        )
                      }
                      className="p-1 text-amber-700 hover:text-rose-700 rounded cursor-pointer"
                      title="Remove return voucher from bill"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {checkModuleFeature('pos', 'redeem_rv') && (
                !showVoucherCodeEntry ? (
                  <button
                    type="button"
                    onClick={() => setShowVoucherCodeEntry(true)}
                    className="w-full py-1.5 px-2.5 rounded-xl border border-dashed border-amber-400 bg-amber-50/40 hover:bg-amber-50 text-amber-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Barcode className="w-3.5 h-3.5 text-amber-700" />
                    <span>Scan / Enter Return Credit Voucher</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 p-1.5 rounded-xl border border-amber-300 bg-amber-50/50">
                    <input
                      type="text"
                      value={voucherCodeInput}
                      onChange={(e) => setVoucherCodeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const found = findReturnVoucherByCode(voucherCodeInput);
                          if (found) {
                            openScannedVoucherModal(found);
                            setVoucherCodeInput('');
                            setShowVoucherCodeEntry(false);
                          } else {
                            triggerPrintToast('No return voucher matched that barcode.', 'warning');
                          }
                        }
                      }}
                      placeholder="Scan or enter voucher # (e.g. BR1RV...)"
                      className="flex-1 px-2 py-1 text-xs font-mono bg-white border border-amber-200 rounded-lg focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const found = findReturnVoucherByCode(voucherCodeInput);
                        if (found) {
                          openScannedVoucherModal(found);
                          setVoucherCodeInput('');
                          setShowVoucherCodeEntry(false);
                        } else {
                          triggerPrintToast('No return voucher matched that barcode.', 'warning');
                        }
                      }}
                      className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold rounded-lg cursor-pointer"
                    >
                      Find
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowVoucherCodeEntry(false);
                        setVoucherCodeInput('');
                      }}
                      className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              )}
            </div>

            {/* Additional Bill Discount Section */}
            {additionalDiscount ? (
              <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="font-bold text-emerald-900 text-xs">
                      Bill Discount ({additionalDiscount.type === 'percent' ? `${additionalDiscount.value}%` : `${currency} ${additionalDiscount.value}`})
                    </span>
                    <span className="text-[9px] bg-emerald-200/70 text-emerald-800 px-1 py-0.2 rounded font-bold uppercase">
                      {additionalDiscount.distributionMethod}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-mono font-bold text-emerald-700 text-xs">
                      -{currency} {additionalDiscountAmount.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAdditionalDiscountModal(true)}
                      className="p-1 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 rounded transition-colors"
                      title="Edit Discount"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdditionalDiscount(null)}
                      className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded transition-colors"
                      title="Remove Discount"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {additionalDiscount.reason && (
                  <div className="text-[10px] text-emerald-700 italic truncate">
                    Reason: {additionalDiscount.reason}
                  </div>
                )}
                <div className="text-[9px] text-emerald-600">
                  Divided across all {cart.length} products in cart
                </div>
              </div>
            ) : checkModuleFeature('pos', 'discounts') ? (
              <button
                type="button"
                onClick={() => setShowAdditionalDiscountModal(true)}
                disabled={cart.length === 0}
                className={`w-full py-1.5 px-2.5 rounded-xl border border-dashed text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  cart.length > 0
                    ? 'border-emerald-500 bg-emerald-50/50 hover:bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                }`}
                title={cart.length === 0 ? 'Add items to cart first' : 'Apply bill discount divided across products'}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>+ Apply Additional Bill Discount (% / Flat)</span>
              </button>
            ) : null}

            {/* Sales Tax / GST Toggle & Category Selector */}
            <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-indigo-600" />
                  <span className="text-xs font-bold text-slate-700">Sales Tax / GST</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold ${
                      isTaxEnabledForBill && storeSettings.isTaxEnabled !== false
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {isTaxEnabledForBill && storeSettings.isTaxEnabled !== false ? 'ON' : 'OFF'}
                  </span>
                  {storeSettings.isTaxEnabled === false && (
                    <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-1 py-0.2 rounded border border-amber-200">
                      Store Tax Disabled
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label className="relative inline-flex items-center cursor-pointer" title={storeSettings.isTaxEnabled === false ? 'Tax is disabled in Store Settings' : 'Toggle tax on/off for this bill'}>
                    <input
                      type="checkbox"
                      checked={isTaxEnabledForBill && storeSettings.isTaxEnabled !== false}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setIsTaxEnabledForBill(enabled);
                        if (enabled && storeSettings.isTaxEnabled === false) {
                          // Allow cashier to turn on tax globally if desired
                          updateStoreSettings({ ...storeSettings, isTaxEnabled: true });
                        }
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-8 h-4 bg-slate-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-indigo-600"></div>
                  </label>
                </div>
              </div>

              {isTaxEnabledForBill && storeSettings.isTaxEnabled !== false ? (
                <div className="space-y-1.5 pt-1.5 border-t border-slate-200">
                  <div className="flex items-center justify-between gap-1">
                    <label className="text-[10px] font-bold text-slate-600 whitespace-nowrap">Tax Category:</label>
                    <select
                      value={selectedTaxCategoryId}
                      onChange={(e) => setSelectedTaxCategoryId(e.target.value)}
                      className="text-xs py-1 px-2 border border-slate-300 rounded-lg bg-white font-medium text-slate-800 focus:ring-1 focus:ring-indigo-500 focus:outline-hidden max-w-[170px] truncate"
                    >
                      <option value="item_default">Item Catalog Rates</option>
                      {(storeSettings.customTaxSlabs || []).map((slab) => (
                        <option key={slab.id} value={slab.id}>
                          {slab.name} ({slab.rate}%)
                        </option>
                      ))}
                      <option value="custom">Custom Tax Rate...</option>
                    </select>
                  </div>

                  {selectedTaxCategoryId === 'custom' && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] text-slate-500">Custom Rate (%):</span>
                      <div className="flex items-center gap-1 w-24">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="100"
                          value={customTaxRateInput}
                          onChange={(e) => setCustomTaxRateInput(e.target.value)}
                          className="w-full text-xs py-0.5 px-1.5 border border-slate-300 rounded font-mono font-bold text-right"
                        />
                        <span className="text-xs text-slate-500 font-bold">%</span>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-slate-600 pt-0.5">
                    <span>Applied Tax:</span>
                    <span className="font-mono font-bold text-indigo-700">{currency} {totalTax.toFixed(2)}</span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                  <span className="italic">Tax disabled for this bill</span>
                  <span className="font-mono font-semibold text-slate-400">{currency} 0.00</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-slate-600">
              <span>Total Discounts:</span>
              <span className="font-mono font-semibold text-slate-900">{currency} {totalDiscounts.toFixed(2)}</span>
            </div>

            {isTaxEnabledForBill && storeSettings.isTaxEnabled !== false && totalTax > 0 && (
              <div className="flex items-center justify-between text-slate-600">
                <span>Total Tax:</span>
                <span className="font-mono font-semibold text-slate-900">
                  {currency} {totalTax.toFixed(2)}
                </span>
              </div>
            )}

            <div className="border-t border-slate-200 pt-3">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-bold text-slate-800">
                  {refundDue > 0 ? 'Net Refund Due (To Customer):' : 'Total Amount:'}
                </span>
                <span
                  className={`text-xl font-black font-mono ${
                    refundDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {refundDue > 0 ? `Refund ${currency} ${refundDue.toFixed(2)}` : `${currency} ${totalAmount.toFixed(2)}`}
                </span>
              </div>
              {returnsSubtotal > 0 && (
                <div className="text-[10px] text-slate-500 text-right mt-0.5">
                  Deductions applied directly to this receipt
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Payment Buttons & Process Sale */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
            {/* 4 Payment Method Buttons */}
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`py-2 px-1 rounded-xl border text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 transition-all cursor-pointer ${
                  paymentMethod === 'cash'
                    ? 'border-2 border-indigo-600 bg-indigo-50/80 text-indigo-950 font-bold shadow-2xs'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <DollarSign className="w-3.5 h-3.5 text-indigo-600" />
                <span>Cash</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('card')}
                className={`py-2 px-1 rounded-xl border text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 transition-all cursor-pointer ${
                  paymentMethod === 'card'
                    ? 'border-2 border-indigo-600 bg-indigo-50/80 text-indigo-950 font-bold shadow-2xs'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 text-indigo-600" />
                <span>Card</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('cheque')}
                className={`py-2 px-1 rounded-xl border text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 transition-all cursor-pointer ${
                  paymentMethod === 'cheque'
                    ? 'border-2 border-indigo-600 bg-indigo-50/80 text-indigo-950 font-bold shadow-2xs'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
                title="Cheque payment with printable bank voucher"
              >
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                <span>Cheque</span>
              </button>

              {checkModuleFeature('pos', 'credit_sale') && (
                <button
                  type="button"
                  onClick={handleSelectCreditPayment}
                  className={`py-2 px-1 rounded-xl border text-xs font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 transition-all relative ${
                    paymentMethod === 'credit'
                      ? 'border-amber-600 bg-amber-50 text-amber-900 font-bold shadow-2xs ring-2 ring-amber-500/20'
                      : 'border-slate-200 hover:border-amber-300 hover:bg-amber-50/40 text-slate-700'
                  }`}
                  title="Credit transaction (Customer account required)"
                >
                  <FileText className={`w-3.5 h-3.5 ${paymentMethod === 'credit' ? 'text-amber-700' : 'text-amber-600'}`} />
                  <span>Credit</span>
                  {paymentMethod === 'credit' && selectedCustomer && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 absolute top-1.5 right-1.5 ring-1 ring-white" />
                  )}
                </button>
              )}
            </div>

            {/* Custom Notes on Bill */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Custom Notes on Bill (Optional)
              </label>
              <input
                type="text"
                value={customBillNotes}
                onChange={(e) => setCustomBillNotes(e.target.value)}
                placeholder="e.g. Alteration needed, Gift packing, Special instructions"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-slate-800 placeholder-slate-400"
              />
            </div>

            {/* Total Paid Amount & Balance Given section (Requirement 6) */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                  <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Total Paid / Tendered Amount (Rs)</span>
                </label>
                <span className="text-[10px] text-slate-500 font-mono">
                  Bill: Rs {totalAmount.toFixed(2)}
                </span>
              </div>

              <div className="relative">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tenderedAmount}
                  onChange={(e) => setTenderedAmount(e.target.value)}
                  placeholder={`Exact: ${currency} ${totalAmount.toFixed(2)}`}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500 font-mono font-bold text-slate-900"
                />
                {tenderedAmount && (
                  <button
                    type="button"
                    onClick={() => setTenderedAmount('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Quick Cash Tender Pills */}
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setTenderedAmount(totalAmount.toFixed(2))}
                  className="px-2 py-0.5 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-mono font-bold text-slate-700 shrink-0"
                >
                  Exact
                </button>
                <button
                  type="button"
                  onClick={() => setTenderedAmount((Math.ceil(totalAmount / 100) * 100).toFixed(2))}
                  className="px-2 py-0.5 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-mono font-bold text-slate-700 shrink-0"
                >
                  Round 100
                </button>
                <button
                  type="button"
                  onClick={() => setTenderedAmount((Math.ceil(totalAmount / 500) * 500 || 500).toFixed(2))}
                  className="px-2 py-0.5 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-mono font-bold text-slate-700 shrink-0"
                >
                  Round 500
                </button>
                <button
                  type="button"
                  onClick={() => setTenderedAmount((totalAmount + 100).toFixed(2))}
                  className="px-2 py-0.5 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-mono font-bold text-slate-700 shrink-0"
                >
                  +100
                </button>
                <button
                  type="button"
                  onClick={() => setTenderedAmount((totalAmount + 500).toFixed(2))}
                  className="px-2 py-0.5 bg-white hover:bg-slate-100 border border-slate-200 rounded text-[10px] font-mono font-bold text-slate-700 shrink-0"
                >
                  +500
                </button>
              </div>

              {/* Balance Given (Change) or Shortage Display */}
              {paidAmount >= totalAmount ? (
                <div className="p-2 bg-emerald-50 border border-emerald-300 rounded-lg flex items-center justify-between">
                  <span className="text-[11px] font-bold text-emerald-900 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Balance Given (Change):</span>
                  </span>
                  <span className="font-mono font-black text-sm text-emerald-800">
                    Rs {balanceGiven.toFixed(2)}
                  </span>
                </div>
              ) : (
                <div className="p-2 bg-amber-50 border border-amber-300 rounded-lg flex items-center justify-between">
                  <span className="text-[11px] font-bold text-amber-900">Short / Due Amount:</span>
                  <span className="font-mono font-bold text-xs text-amber-800">
                    Rs {(totalAmount - paidAmount).toFixed(2)}
                  </span>
                </div>
              )}
            </div>

            {/* Bill Tracking: Return Invoice Linkage (Requirement 7) */}
            <div className="p-2.5 bg-indigo-50/50 rounded-xl border border-indigo-200 space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-indigo-950 flex items-center gap-1">
                  <LinkIcon className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Link Returned/Exchange Invoice Ref (Optional)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowReturnRefSelector(!showReturnRefSelector)}
                  className="text-[10px] text-indigo-700 hover:text-indigo-900 font-bold underline"
                >
                  {showReturnRefSelector ? 'Hide List' : 'Select Past Bill'}
                </button>
              </div>

              <div className="relative">
                <input
                  type="text"
                  value={returnedInvoiceRef}
                  onChange={(e) => setReturnedInvoiceRef(e.target.value)}
                  placeholder="e.g. 2616001 or INV-7890 (Original sale bill)"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-indigo-200 rounded-lg focus:outline-none focus:border-indigo-500 font-mono text-indigo-950"
                />
                {returnedInvoiceRef && (
                  <button
                    type="button"
                    onClick={() => setReturnedInvoiceRef('')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {showReturnRefSelector && (
                <div className="max-h-32 overflow-y-auto space-y-1 bg-white p-1 rounded-lg border border-indigo-200">
                  <div className="text-[9px] font-bold text-slate-400 px-1 uppercase">Recent Sales for Linkage:</div>
                  {sales.slice(0, 5).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setReturnedInvoiceRef(s.invoiceNumber);
                        setShowReturnRefSelector(false);
                      }}
                      className="w-full text-left p-1 rounded hover:bg-indigo-50 text-[10px] flex items-center justify-between font-mono"
                    >
                      <span className="font-bold text-indigo-900">#{s.invoiceNumber}</span>
                      <span className="text-slate-500 truncate max-w-[90px]">{s.customerName}</span>
                      <span className="font-bold text-slate-700">Rs {Number(s.grandTotal || 0).toFixed(2)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Credit Sale Return Date & Overdue Management (Requirement 8b) */}
            {paymentMethod === 'credit' && (
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-300 space-y-2 animate-in fade-in duration-150">
                <div className="flex items-center justify-between text-xs font-bold text-amber-950">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-amber-700" />
                    <span>Credit Cash Return Date *</span>
                  </div>
                  <span className="text-[10px] text-amber-800 font-mono">
                    Limit: Rs {(customerCreditLimit ?? 0).toFixed(2)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div className="p-1.5 bg-white rounded border border-amber-200">
                    <div className="text-slate-500">Current Outstanding:</div>
                    <div className="font-mono font-bold text-amber-900">
                      Rs {(customerOutstanding ?? 0).toFixed(2)}
                    </div>
                  </div>
                  <div className="p-1.5 bg-white rounded border border-amber-200">
                    <div className="text-slate-500">Projected Balance:</div>
                    <div className={`font-mono font-bold ${(customerOutstanding || 0) + (totalAmount || 0) > (customerCreditLimit || 0) ? 'text-rose-600' : 'text-slate-900'}`}>
                      Rs {((customerOutstanding || 0) + (totalAmount || 0)).toFixed(2)}
                    </div>
                  </div>
                </div>

                {(customerOutstanding || 0) + (totalAmount || 0) > (customerCreditLimit || 0) && (
                  <div className="p-2 bg-rose-50 border border-rose-300 rounded-lg text-rose-900 text-[10px] flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Exceeds Credit Limit:</strong> This transaction will exceed customer's allowed limit by Rs {(((customerOutstanding || 0) + (totalAmount || 0)) - (customerCreditLimit || 0)).toFixed(2)}. Manager approval recorded.
                    </span>
                  </div>
                )}

                <div>
                  <label className="text-[10px] font-bold text-amber-900 block mb-0.5">
                    Select Cash Return Due Date:
                  </label>
                  <input
                    type="date"
                    value={creditDueDate}
                    onChange={(e) => setCreditDueDate(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-white border border-amber-300 rounded-lg font-mono text-slate-800 focus:outline-none focus:border-amber-600"
                  />
                </div>

                {/* Quick Date Shortcuts */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() + 7);
                      setCreditDueDate(d.toISOString().split('T')[0]);
                    }}
                    className="px-2 py-0.5 bg-white hover:bg-amber-100 border border-amber-300 rounded text-[10px] font-bold text-amber-900"
                  >
                    +7 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() + 14);
                      setCreditDueDate(d.toISOString().split('T')[0]);
                    }}
                    className="px-2 py-0.5 bg-white hover:bg-amber-100 border border-amber-300 rounded text-[10px] font-bold text-amber-900"
                  >
                    +14 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() + 30);
                      setCreditDueDate(d.toISOString().split('T')[0]);
                    }}
                    className="px-2 py-0.5 bg-white hover:bg-amber-100 border border-amber-300 rounded text-[10px] font-bold text-amber-900"
                  >
                    +30 Days (1 Mo)
                  </button>
                </div>
              </div>
            )}

            {/* Popup Receipt Preview for current bill (Selling & Returning goods combined) */}
            {cart.length > 0 && (
              <button
                type="button"
                onClick={handlePreviewCurrentReceipt}
                className="w-full py-2.5 px-3 bg-gradient-to-r from-slate-100 to-indigo-50/60 hover:from-slate-200 hover:to-indigo-100/80 text-slate-800 text-xs font-bold rounded-xl border border-slate-300 flex items-center justify-center gap-2 cursor-pointer transition-all shadow-2xs hover:shadow-xs active:scale-[0.99]"
                title="Preview printable receipt popup for current items & returns"
              >
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                <span>
                  Popup Receipt Preview {returnsSubtotal > 0 ? `(Sales & Returns Included)` : ''}
                </span>
                {returnsSubtotal > 0 && (
                  <span className="text-[10px] bg-rose-100 text-rose-800 font-extrabold px-1.5 py-0.2 rounded">
                    -{currency} {returnsSubtotal.toFixed(2)}
                  </span>
                )}
              </button>
            )}

            {/* Credit Account Refund Settlement Card (when returning goods for a credit customer) */}
            {refundDue > 0 && selectedCustomer && customerOutstanding > 0 && (
              <div className="p-3 bg-indigo-50 border border-indigo-300 rounded-xl space-y-2 animate-in fade-in duration-150">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyRefundToCredit}
                    onChange={(e) => setApplyRefundToCredit(e.target.checked)}
                    className="mt-0.5 rounded border-indigo-400 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div className="flex-1 text-xs">
                    <div className="font-bold text-indigo-950">
                      Deduct refund from {selectedCustomer.name}'s Credit Balance
                    </div>
                    <p className="text-[11px] text-indigo-700 mt-0.5">
                      Cash Drawer stays untouched for the credit-adjusted amount.
                    </p>
                  </div>
                </label>

                {applyRefundToCredit && (
                  <div className="grid grid-cols-2 gap-1.5 text-[10px] pt-1 border-t border-indigo-200/80">
                    <div className="p-1.5 bg-white rounded border border-indigo-200">
                      <span className="text-slate-500 block">Current Credit Due:</span>
                      <span className="font-mono font-bold text-slate-900">
                        {currency} {customerOutstanding.toFixed(2)}
                      </span>
                    </div>
                    <div className="p-1.5 bg-white rounded border border-indigo-200">
                      <span className="text-slate-500 block">Credit Deducted:</span>
                      <span className="font-mono font-bold text-emerald-700">
                        -{currency} {Math.min(refundDue, customerOutstanding).toFixed(2)}
                      </span>
                    </div>
                    <div className="p-1.5 bg-white rounded border border-indigo-200">
                      <span className="text-slate-500 block">New Credit Balance:</span>
                      <span className="font-mono font-bold text-indigo-900">
                        {currency} {Math.max(0, customerOutstanding - refundDue).toFixed(2)}
                      </span>
                    </div>
                    <div className="p-1.5 bg-white rounded border border-indigo-200">
                      <span className="text-slate-500 block">Cash Refund Out:</span>
                      <span className="font-mono font-bold text-rose-700">
                        {currency} {Math.max(0, refundDue - customerOutstanding).toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Non-blocking Below-Cost Sale Alert Banner (logged to Staff Activity & Manager Dashboard on sale) */}
            {belowCostCartViolations.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Below-Cost Pricing Warning ({belowCostCartViolations.length} item{belowCostCartViolations.length > 1 ? 's' : ''})</span>
                </div>
                <p className="text-[11px] text-amber-800">
                  Net selling price is below cost on{' '}
                  <strong>{belowCostCartViolations.map((v) => v.fabricName).join(', ')}</strong>. Proceeding will log an audit alert for Manager / Super Admin review.
                </p>
              </div>
            )}

            {/* Large Process Sale / Refund Action Group */}
            <button
              onClick={handleProcessSale}
              disabled={cart.length === 0 && !!currentShift}
              className={`w-full py-3.5 rounded-xl font-bold text-sm tracking-wide transition-all shadow-xs flex items-center justify-center gap-2 ${
                !currentShift
                  ? 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer active:scale-[0.99] ring-2 ring-amber-400'
                  : cart.length > 0
                  ? refundDue > 0
                    ? selectedCustomer && customerOutstanding > 0 && applyRefundToCredit
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer active:scale-[0.99] ring-2 ring-indigo-400/30'
                      : 'bg-rose-600 hover:bg-rose-700 text-white cursor-pointer active:scale-[0.99] ring-2 ring-rose-400/30'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer active:scale-[0.99] shadow-sm'
                  : 'bg-slate-300 text-slate-500 cursor-not-allowed'
              }`}
            >
              {!currentShift ? (
                <>
                  <Clock className="w-4 h-4" />
                  <span>Start Shift to Bill</span>
                </>
              ) : refundDue > 0 ? (
                selectedCustomer && customerOutstanding > 0 && applyRefundToCredit ? (
                  <>
                    <RotateCcw className="w-4 h-4 text-indigo-100" />
                    <span>
                      ADJUST CREDIT BALANCE (-{currency} {Math.min(refundDue, customerOutstanding).toFixed(2)}
                      {refundDue > customerOutstanding ? ` + ${currency} ${(refundDue - customerOutstanding).toFixed(2)} Cash` : ''})
                    </span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-4 h-4 text-rose-100" />
                    <span>PROCESS REFUND OUT ({currency} {refundDue.toFixed(2)})</span>
                  </>
                )
              ) : (
                <span>Process Sale ({currency} {totalAmount.toFixed(2)})</span>
              )}
            </button>

            {/* Quick Return Credit Voucher Distribution Button right near Refund Out */}
            {currentShift && cart.length > 0 && refundDue > 0 && (
              <button
                type="button"
                onClick={handleIssueReturnVoucherFromCart}
                className="w-full py-2.5 px-3 rounded-xl border-2 border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-2xs"
                title="Do not pay cash refund now. Restock items and print a scannable Return Credit Voucher Barcode usable at any branch."
              >
                <Barcode className="w-4 h-4 text-amber-700 shrink-0" />
                <span>ISSUE RETURN VOUCHER BARCODE ({currency} {refundDue.toFixed(2)} · No Cash Out)</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* CASH DRAWER EJECTION TOAST */}
      {drawerKickToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-slate-700 animate-in fade-in slide-in-from-bottom-2 duration-150">
          <Archive className="w-5 h-5 text-emerald-400" />
          <div>
            <div className="text-xs font-bold">Cash Drawer Opened</div>
            <div className="text-[10px] text-slate-300">Pulse Sent to RJ11 Receipt Printer Port</div>
          </div>
        </div>
      )}

      {/* PRINT NOTIFICATION TOAST */}
      {printToast && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border animate-in fade-in slide-in-from-bottom-2 duration-150 ${
            printToast.type === 'warning'
              ? 'bg-amber-900 text-amber-100 border-amber-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          <Printer className={`w-5 h-5 ${printToast.type === 'warning' ? 'text-amber-400' : 'text-indigo-400'}`} />
          <div>
            <div className="text-xs font-bold">{printToast.message}</div>
            <div className="text-[10px] text-slate-300">Thermal Printer Spooler Active</div>
          </div>
        </div>
      )}

      {/* MODAL: ADD NON-INVENTORY PRODUCT */}
      {showAddNonInventoryModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <PackagePlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Add Non-Inventory Product</h3>
                  <p className="text-[11px] text-slate-500">Quick-entry for items or fabrics not in inventory</p>
                </div>
              </div>
              <button
                onClick={() => setShowAddNonInventoryModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddNonInventoryProduct} className="space-y-3 text-xs">
              {nonInvError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                  {nonInvError}
                </div>
              )}
              {/* Product Name */}
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Product Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Custom Silk Border / Stitching Work / Remnant"
                  value={nonInvName}
                  onChange={(e) => setNonInvName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 font-medium"
                  autoFocus
                />
              </div>

              {/* Cost Price & Selling Price */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Cost Price (Rs) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-slate-400 font-mono text-xs">Rs</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="0.00"
                      value={nonInvCost}
                      onChange={(e) => setNonInvCost(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">Store purchase cost</span>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Selling Price (Rs) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-slate-400 font-mono text-xs">Rs</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="0.00"
                      value={nonInvSelling}
                      onChange={(e) => setNonInvSelling(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-emerald-700"
                    />
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">Customer bill rate</span>
                </div>
              </div>

              {/* Margin Preview */}
              {parseFloat(nonInvCost) >= 0 && parseFloat(nonInvSelling) > 0 && (
                <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-emerald-800">
                  <span className="text-[11px] font-medium">Gross Margin:</span>
                  <span className="font-mono font-bold text-xs">
                    Rs {(parseFloat(nonInvSelling) - parseFloat(nonInvCost)).toFixed(2)}
                    {parseFloat(nonInvSelling) > 0 && (
                      <span className="ml-1 text-[10px] font-semibold text-emerald-600">
                        (
                        {(
                          ((parseFloat(nonInvSelling) - parseFloat(nonInvCost)) /
                            parseFloat(nonInvSelling)) *
                          100
                        ).toFixed(1)}
                        %)
                      </span>
                    )}
                  </span>
                </div>
              )}

              {/* Quantity, Unit & Tax */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Qty</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    required
                    value={nonInvQty}
                    onChange={(e) => setNonInvQty(parseFloat(e.target.value) || 1)}
                    className="w-full px-2 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono text-center focus:bg-white focus:outline-none focus:border-emerald-500 text-xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Unit</label>
                  <select
                    value={nonInvUnit}
                    onChange={(e) => setNonInvUnit(e.target.value as UnitOfMeasure)}
                    className="w-full px-2 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:border-emerald-500 text-xs"
                  >
                    <option value="meters">Meters</option>
                    <option value="yards">Yards</option>
                    <option value="pieces">Pieces</option>
                    <option value="rolls">Rolls</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Tax</label>
                  <select
                    value={nonInvTaxRate}
                    onChange={(e) => setNonInvTaxRate(Number(e.target.value))}
                    className="w-full px-2 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:border-emerald-500 text-xs"
                  >
                    <option value={5}>5%</option>
                    <option value={12}>12%</option>
                    <option value={0}>0%</option>
                  </select>
                </div>
              </div>

              {/* Checkbox: Save to inventory database */}
              <label className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100 transition-colors">
                <input
                  type="checkbox"
                  checked={nonInvSaveToInventory}
                  onChange={(e) => setNonInvSaveToInventory(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                />
                <div className="text-[11px] text-slate-700">
                  <span className="font-semibold block text-slate-900">Save to inventory catalog</span>
                  <span className="text-slate-500 text-[10px]">
                    Stores item for future barcode scans and searches
                  </span>
                </div>
              </label>

              {/* Action buttons */}
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddNonInventoryModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all"
                >
                  Add to Bill
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: FIND PRODUCT / ADD TO BILL */}
      {showFindProductModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-base">Find & Add Product</h3>
                <p className="text-xs text-slate-500">
                  Select fabrics or garments to add directly to current bill
                </p>
              </div>
              <button
                onClick={() => setShowFindProductModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search & Category Filter */}
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search by fabric name, color, barcode, or code..."
                  className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCatalogCategory(cat)}
                    className={`px-3 py-1 rounded-lg font-bold whitespace-nowrap transition-colors ${
                      catalogCategory === cat
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Products Grid */}
            <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 pr-1">
              {paginatedCatalogFabrics.map((fabric) => {
                const branchStock = getFabricBranchStock(fabric, currentLocation.id);
                const inStock = branchStock > 0;
                const cipherCode = getProductCipher(fabric);

                return (
                  <div
                    key={fabric.id}
                    onClick={() => {
                      handleSelectFabricForCart(fabric, 1);
                    }}
                    className="bg-white rounded-xl border border-slate-200 p-2.5 hover:border-emerald-500 transition-all cursor-pointer flex flex-col justify-between shadow-2xs hover:shadow-sm group"
                  >
                    <div className="relative h-28 w-full bg-slate-100 rounded-lg overflow-hidden mb-2 flex items-center justify-center">
                      {safeImageSrc(fabric.featuredImage) ? (
                        <img
                          src={safeImageSrc(fabric.featuredImage)}
                          alt={fabric.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">{fabric.category || 'Fabric'}</span>
                      )}
                      <span className="absolute top-1.5 left-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-900/80 text-white">
                        {fabric.category}
                      </span>
                      {fabric.allowSameBarcodeMultiPrice && fabric.barcodePriceVariants && fabric.barcodePriceVariants.length > 0 && (
                        <span className="absolute top-1.5 right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-600 text-white shadow-xs">
                          {fabric.barcodePriceVariants.length} Prices
                        </span>
                      )}
                      {((fabric.discountValue !== undefined && fabric.discountValue > 0) || Boolean(fabric.isOfferItem && fabric.offerDiscountPercent)) && (
                        <span className="absolute top-7 right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500 text-white shadow-xs">
                          {fabric.discountType === 'fixed' ? `Rs ${Number(fabric.discountValue || 0).toFixed(0)} OFF` : `${Number(fabric.discountValue || fabric.offerDiscountPercent || 0)}% OFF`}
                        </span>
                      )}
                      <span
                        className={`absolute bottom-1.5 right-1.5 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shadow-xs ${
                          inStock ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {inStock
                          ? `${formatUnitQuantity(branchStock, fabric.unit, { short: true })} in stock`
                          : `0 ${fabric.unit === 'pieces' ? 'pcs' : 'm'} (Out of stock)`}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <h4 className="font-bold text-slate-900 text-xs truncate">{fabric.name}</h4>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate max-w-[90px]">{fabric.color}</span>
                        <span className="font-mono text-slate-500">SKU: {fabric.code}</span>
                      </div>
                      {cipherCode && (
                        <div className="pt-0.5">
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200"
                            title="Product Price Code (Pcode)"
                          >
                            <Lock className="w-2.5 h-2.5 text-indigo-500" />
                            <span>Pcode: {cipherCode}</span>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between">
                      <div>
                        {(() => {
                          const pInfo = getPosUnitPrice(fabric);
                          return (
                            <span className={`font-bold font-mono text-xs flex items-center gap-1 leading-tight ${pInfo.appliedTier === 'wholesale' ? 'text-indigo-700' : 'text-slate-900'}`}>
                              {currency} {Number(pInfo.unitPrice || 0).toFixed(2)}/{fabric.unit === 'pieces' ? 'pc' : 'm'}
                              {pInfo.appliedTier === 'wholesale' && (
                                <span className="text-[9px] font-bold px-1 rounded bg-indigo-100 text-indigo-700">WS</span>
                              )}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          id={`pos-find-view-${fabric.id}`}
                          title="View Product Sourcing & Inventory Details"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAuditProduct(fabric);
                          }}
                          className="p-1.5 bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700 rounded-lg text-xs font-bold transition-colors border border-slate-200 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectFabricForCart(fabric, 1);
                          }}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {catalogFilteredFabrics.length > CATALOG_PAGE_SIZE && (
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Showing <strong className="font-mono text-slate-900">{(safeCatalogPage - 1) * CATALOG_PAGE_SIZE + 1}–{Math.min(safeCatalogPage * CATALOG_PAGE_SIZE, catalogFilteredFabrics.length)}</strong> of <strong className="font-mono text-slate-900">{catalogFilteredFabrics.length}</strong> products
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeCatalogPage <= 1}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[11px] disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="font-mono text-[11px] font-bold text-slate-800 px-1.5">
                    Page {safeCatalogPage} / {totalCatalogPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeCatalogPage >= totalCatalogPages}
                    onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-[11px] disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: HOLD BILL (ASK OPTIONAL NAME) */}
      {showHoldModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
                  <PauseCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Hold Current Bill</h3>
                  <p className="text-[11px] text-slate-500">Park transaction temporarily</p>
                </div>
              </div>
              <button
                onClick={() => setShowHoldModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmHoldBill} className="space-y-3.5 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                <span className="text-slate-600 font-medium">Cart Summary:</span>
                <span className="font-mono font-bold text-slate-900">
                  {cart.length} items • Rs {totalAmount.toFixed(2)}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-700">
                    Hold Name / Reference
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">(Not mandatory)</span>
                </div>
                <input
                  type="text"
                  autoFocus
                  value={holdReferenceName}
                  onChange={(e) => setHoldReferenceName(e.target.value)}
                  placeholder="e.g. Table 4 / Blue Silk / Customer on call"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-medium"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Optional. Leave blank to identify by customer name or ID.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowHoldModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>Hold Bill</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CUSTOMER SELECTION & QUICK REGISTRATION */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {isCreditFlow
                    ? newCustomerMode
                      ? 'Register New Customer for Credit'
                      : 'Credit Sale — Select or Register Customer'
                    : newCustomerMode
                    ? 'Register New Customer'
                    : 'Select Customer'}
                </h3>
                <p className="text-xs text-slate-500">
                  {isCreditFlow
                    ? 'Choose an existing customer or register a new one to approve credit'
                    : 'Attach customer details to the transaction'}
                </p>
              </div>
              <button
                onClick={() => {
                  setShowCustomerModal(false);
                  setNewCustomerMode(false);
                  if (isCreditFlow && !selectedCustomer) {
                    setPaymentMethod('cash');
                    setIsCreditFlow(false);
                  }
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Credit Notice Banner */}
            {isCreditFlow && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
                <FileText className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <span className="font-bold block">Customer Details Required for Credit</span>
                  <span className="text-[11px] text-amber-800/90">
                    Credit sales cannot be processed for anonymous walk-ins. Please select an existing customer or register a new one below.
                  </span>
                </div>
              </div>
            )}

            {/* Mode Switcher Pills: Existing vs Register New */}
            <div className="flex items-center p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setNewCustomerMode(false)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  !newCustomerMode
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Existing Customer</span>
              </button>
              <button
                type="button"
                onClick={() => setNewCustomerMode(true)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  newCustomerMode
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>+ Register New</span>
              </button>
            </div>

            {!newCustomerMode ? (
              <div className="space-y-3">
                {/* Search existing customers */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search by customer name, phone, or city..."
                    className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-amber-500"
                  />
                  {customerSearch && (
                    <button
                      onClick={() => setCustomerSearch('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 text-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Walk-in option (only when NOT in credit mode) */}
                {!isCreditFlow ? (
                  <button
                    onClick={() => {
                      setSelectedCustomer(null);
                      setShowCustomerModal(false);
                      setIsCreditFlow(false);
                    }}
                    className={`w-full p-2.5 rounded-xl border text-left text-xs font-semibold transition-all flex items-center justify-between ${
                      !selectedCustomer
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-bold'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span>Walk In Customer (Default)</span>
                    {!selectedCustomer && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                  </button>
                ) : (
                  <div className="p-2.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-slate-400 text-xs flex items-center justify-between">
                    <span>Walk In Customer</span>
                    <span className="text-[10px] font-semibold text-rose-500 bg-rose-50 px-1.5 py-0.5 rounded">
                      Not available for Credit
                    </span>
                  </div>
                )}

                {/* Existing Customers List */}
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {filteredCustomers.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 text-xs">
                      No matching customers found. Click "+ Register New" to create one.
                    </div>
                  ) : (
                    filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setSelectedCustomer(c);
                          setShowCustomerModal(false);
                          setIsCreditFlow(false);
                        }}
                        className={`w-full p-2.5 rounded-xl border text-left text-xs transition-all flex items-center justify-between group ${
                          selectedCustomer?.id === c.id
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-bold ring-1 ring-emerald-500/20'
                            : 'border-slate-200 hover:border-amber-400 hover:bg-amber-50/30'
                        }`}
                      >
                        <div>
                          <div className="font-bold leading-tight text-slate-900">{c.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {c.phone} {c.city ? `• ${c.city}` : ''}
                          </div>
                          <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                            Credit Limit: Rs {(Number(c.creditLimit) || 0).toFixed(2)}
                          </div>
                        </div>
                        <div className="text-right flex flex-col items-end gap-1">
                          <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                            {Number(c.loyaltyPoints) || 0} pts
                          </span>
                          <span className="text-[10px] font-bold text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity">
                            {isCreditFlow ? 'Select for Credit →' : 'Select →'}
                          </span>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveCustomer} className="space-y-3 text-xs">
                {customerFormError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                    {customerFormError}
                  </div>
                )}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-700">
                      Customer Name (Optional for Walk-in)
                    </label>
                    <span className="text-[10px] text-slate-500">Auto-named if left empty</span>
                  </div>
                  <input
                    type="text"
                    placeholder="Full Customer Name (Leave blank for walk-in)"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    WhatsApp Phone Number * (Mandatory for Loyalty)
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="+94 77 123 4567 or (555) 000-0000"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-amber-500 font-mono font-bold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      City / Area
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Colombo, Downtown"
                      value={newCustCity}
                      onChange={(e) => setNewCustCity(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Credit Limit (Rs)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      placeholder="5000"
                      value={newCustCreditLimit}
                      onChange={(e) => setNewCustCreditLimit(e.target.value)}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-amber-500 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Email Address (Optional)
                  </label>
                  <input
                    type="email"
                    placeholder="customer@example.com"
                    value={newCustEmail}
                    onChange={(e) => setNewCustEmail(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setNewCustomerMode(false)}
                    className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                  >
                    Back to List
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{isCreditFlow ? 'Register & Set for Credit' : 'Save & Select'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL: HOLD LIST */}
      {showHoldListModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Hold Bills ({heldBills.length})</h3>
                <p className="text-xs text-slate-500">Restore or discard held transactions</p>
              </div>
              <button
                onClick={() => setShowHoldListModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {heldBills.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-xs">
                No bills currently on hold.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1 text-xs">
                {heldBills.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                        {h.holdName && (
                          <span className="bg-amber-100 text-amber-900 border border-amber-200 px-2 py-0.5 rounded text-[11px] font-bold">
                            {h.holdName}
                          </span>
                        )}
                        <span className="font-mono text-xs text-slate-700">#{h.id}</span>
                        <span className="text-slate-500 font-normal">({h.customerName})</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {h.heldAt} • {h.items.every(i => i.fabric?.unit === 'pieces') ? `${Math.round(h.totalQty)} pcs` : `${h.totalQty.toFixed(1)}m`} • {h.items.length} items
                      </div>
                      <div className="font-mono font-bold text-emerald-700 mt-0.5">
                        Rs {h.totalAmount.toFixed(2)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleRestoreHeldBill(h)}
                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold shadow-2xs cursor-pointer"
                      >
                        Restore
                      </button>
                      <button
                        onClick={() => setHeldBills((prev) => prev.filter((b) => b.id !== h.id))}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 cursor-pointer"
                        title="Delete held bill"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: DRAWER BALANCE */}
      {showDrawerBalanceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-bold text-slate-900 text-sm">Register Drawer Balance</h3>
              <button
                onClick={() => setShowDrawerBalanceModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                <div className="flex justify-between text-slate-600">
                  <span>Active Shift Opening Float:</span>
                  <span className="font-mono font-bold text-slate-800">
                    {currency} {(currentShift?.openingFloat || 0).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Cash Ledger Drawer Balance:</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {currency} {Number(getRegisterBalance(currentLocation.id) || 0).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Branch:</span>
                  <span className="font-bold text-slate-800">{currentLocation.name}</span>
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowDrawerBalanceModal(false)}
              className="w-full py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* MODAL: RECEIPT MODAL WITH WHATSAPP E-INVOICE & PRINT */}
      {showReceiptModal && completedInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="text-center space-y-1">
              <div className="w-9 h-9 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-slate-900 text-base">
                {completedInvoice.saleChannel === 'WHOLESALE' ? 'Wholesale Sale Processed' : 'Sale Processed'}
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                Invoice #{completedInvoice.invoiceNumber}
                {completedInvoice.saleChannel === 'WHOLESALE' && (
                  <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold uppercase align-middle">
                    Wholesale
                  </span>
                )}
              </p>
            </div>

            {/* Thermal Slip Receipt */}
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 font-mono text-xs space-y-2">
              <div className="text-center border-b border-dashed border-slate-300 pb-2 text-[11px]">
                <div
                  className="font-bold text-slate-900 text-xs"
                  style={getOrgNameFontCssStyle(storeSettings)}
                >
                  {(storeSettings.posHeading || storeSettings.businessName || 'TAKKUFY POS').toUpperCase()} • {currentLocation.name}
                </div>
                {storeSettings.posSubheading && (
                  <div className="text-[10px] text-slate-500">{storeSettings.posSubheading}</div>
                )}
                <div className="text-slate-500">{completedInvoice.date}</div>
              </div>

              <div className="flex justify-between text-slate-700">
                <span>Customer:</span>
                <span className="font-bold truncate max-w-[150px]">{completedInvoice.customerName}</span>
              </div>

              <div className="border-b border-dashed border-slate-300 pb-2 space-y-1">
                {completedInvoice.items.map((it: CartItem, i: number) => {
                  if (it.isReturn) {
                    const returnLineTotal = it.quantity * it.unitPrice;
                    return (
                      <div key={i} className="flex justify-between text-[11px] text-rose-800 bg-rose-50/80 px-1 py-0.5 rounded">
                        <span className="truncate max-w-[170px]">
                          <span className="font-extrabold text-[9px] bg-rose-200 text-rose-900 px-1 py-0.2 rounded mr-1">
                            RETURN
                          </span>
                          {it.quantity}{it.fabric?.unit === 'pieces' ? ' pcs' : 'm'} x {it.fabric?.name || 'Item'}
                          {it.returnSourceInvoice && (
                            <span className="text-[9px] text-rose-600 block">
                              (Deducted from Bill #{it.returnSourceInvoice})
                            </span>
                          )}
                        </span>
                        <span className="font-bold text-rose-700">-Rs {returnLineTotal.toFixed(2)}</span>
                      </div>
                    );
                  }
                  const lineGross = it.quantity * it.unitPrice;
                  const disc = it.discountType === 'fixed'
                    ? Math.min(lineGross, it.discountAmount || 0)
                    : lineGross * ((it.discountPercent || 0) / 100);
                  const addl = it.allocatedAdditionalDiscount || 0;
                  const net = Math.max(0, lineGross - disc - addl);
                  return (
                    <div key={i} className="flex justify-between text-[11px]">
                      <span className="truncate max-w-[160px]">
                        {it.quantity}{it.fabric?.unit === 'pieces' ? ' pcs' : 'm'} x {it.fabric?.name || 'Item'}
                        {(disc > 0 || addl > 0) && (
                          <span className="text-[10px] text-slate-500 block">
                            (Disc: -Rs {(disc + addl).toFixed(2)})
                          </span>
                        )}
                      </span>
                      <span>Rs {net.toFixed(2)}</span>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-0.5 text-xs">
                {(() => {
                  const hasRet = completedInvoice.items.some((it: CartItem) => it.isReturn);
                  const grossSales = completedInvoice.items
                    .filter((it: CartItem) => !it.isReturn)
                    .reduce((sum: number, it: CartItem) => sum + it.quantity * it.unitPrice, 0);
                  const grossReturns = completedInvoice.items
                    .filter((it: CartItem) => it.isReturn)
                    .reduce((sum: number, it: CartItem) => sum + it.quantity * it.unitPrice, 0);

                  if (!hasRet) {
                    return (
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal:</span>
                        <span>Rs {Number(completedInvoice.subtotal || 0).toFixed(2)}</span>
                      </div>
                    );
                  }
                  return (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>Gross Sales:</span>
                        <span>Rs {grossSales.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-rose-700 font-bold">
                        <span>Returned Goods Deducted:</span>
                        <span>-Rs {grossReturns.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-slate-800 font-bold border-t border-dotted border-slate-300 pt-0.5">
                        <span>Net Subtotal:</span>
                        <span>Rs {(grossSales - grossReturns).toFixed(2)}</span>
                      </div>
                    </>
                  );
                })()}
                {completedInvoice.discountTotal !== undefined && completedInvoice.discountTotal > 0 && (
                  <div className="flex justify-between text-emerald-800 font-bold bg-emerald-50 px-2 py-1 rounded border border-emerald-200 text-xs my-0.5">
                    <span>★ Total Saved (Discount):</span>
                    <span>-{currency} {completedInvoice.discountTotal.toFixed(2)}</span>
                  </div>
                )}
                {completedInvoice.loyaltyDiscount !== undefined && completedInvoice.loyaltyDiscount > 0 && (
                  <div className="flex justify-between text-indigo-800 font-bold bg-indigo-50 px-2 py-1 rounded border border-indigo-200 text-xs my-0.5">
                    <span>★ Loyalty Points Discount:</span>
                    <span>-{currency} {completedInvoice.loyaltyDiscount.toFixed(2)}</span>
                  </div>
                )}
                {completedInvoice.additionalDiscount && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>
                      Addl Disc ({completedInvoice.additionalDiscount.type === 'percent' ? `${completedInvoice.additionalDiscount.value}%` : `Rs ${completedInvoice.additionalDiscount.value}`}):
                    </span>
                    <span>-{currency} {(completedInvoice.additionalDiscount.amount ?? 0).toFixed(2)}</span>
                  </div>
                )}
                {(completedInvoice.taxTotal || 0) > 0 && completedInvoice.isTaxEnabled !== false && (
                  <div className="flex justify-between text-slate-600">
                    <span>Tax:</span>
                    <span>{currency} {Number(completedInvoice.taxTotal || 0).toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-dashed border-slate-300 text-sm">
                  <span>{Number(completedInvoice.grandTotal || 0) < 0 ? 'NET REFUND DUE:' : 'NET TOTAL:'}</span>
                  <span className={Number(completedInvoice.grandTotal || 0) < 0 ? 'text-rose-700 font-black' : 'text-emerald-700 font-black'}>
                    {Number(completedInvoice.grandTotal || 0) < 0 ? `-${currency} ${Math.abs(Number(completedInvoice.grandTotal || 0)).toFixed(2)}` : `${currency} ${Number(completedInvoice.grandTotal || 0).toFixed(2)}`}
                  </span>
                </div>
                {completedInvoice.creditReturnAmount !== undefined && Number(completedInvoice.creditReturnAmount) > 0 && (
                  <div className="flex justify-between text-indigo-700 font-bold bg-indigo-50 px-2 py-1 rounded border border-indigo-200 text-xs my-0.5">
                    <span>Credit Balance Adjusted:</span>
                    <span>-{currency} {Number(completedInvoice.creditReturnAmount || 0).toFixed(2)}</span>
                  </div>
                )}
                {completedInvoice.totalPaidAmount !== undefined && (
                  <div className="flex justify-between text-slate-700 pt-1 border-t border-dashed border-slate-200">
                    <span>Total Paid:</span>
                    <span className="font-bold">{currency} {Number(completedInvoice.totalPaidAmount || 0).toFixed(2)}</span>
                  </div>
                )}
                {completedInvoice.balanceGiven !== undefined && Number(completedInvoice.balanceGiven) > 0 && (
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>{completedInvoice.paymentStatus === 'credit_adjusted' || completedInvoice.paymentStatus === 'refunded' ? 'Cash Refunded:' : 'Balance Given:'}</span>
                    <span>{currency} {Number(completedInvoice.balanceGiven || 0).toFixed(2)}</span>
                  </div>
                )}
                {completedInvoice.returnedInvoiceRef && (
                  <div className="p-1.5 mt-1 bg-amber-50 text-amber-900 rounded border border-amber-200 text-[10px] text-center">
                    Linked to Original Return/Exchange: #{completedInvoice.returnedInvoiceRef}
                  </div>
                )}
                {completedInvoice.creditDueDate && (
                  <div className="p-1.5 mt-1 bg-rose-50 text-rose-900 rounded border border-rose-200 text-[10px] text-center font-bold">
                    ★ CASH RETURN DUE DATE: {completedInvoice.creditDueDate} ★
                  </div>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2">
              <button
                onClick={() => {
                  const hasTax = (Number(completedInvoice.taxTotal) || 0) > 0;
                  const taxTxt = hasTax ? `\nTax: ${currency} ${Number(completedInvoice.taxTotal || 0).toFixed(2)}` : '';
                  const linkedTxt = completedInvoice.returnedInvoiceRef ? `\nLinked Bill Ref: #${completedInvoice.returnedInvoiceRef}` : '';
                  const notesTxt = completedInvoice.customNotes ? `\nNote: ${completedInvoice.customNotes}` : '';
                  const message = `*${(storeSettings.posHeading || storeSettings.businessName || 'TAKKUFY POS').toUpperCase()} RECEIPT*\n*Invoice: ${completedInvoice.invoiceNumber}*\nCustomer: ${completedInvoice.customerName}\nTotal Amount: ${currency} ${Number(completedInvoice.grandTotal || 0).toFixed(2)}${taxTxt}${linkedTxt}${notesTxt}\nThank you for your visit!`;
                  sendWhatsAppNotification(
                    completedInvoice.customerName,
                    completedInvoice.customerPhone,
                    'invoice',
                    message,
                    completedInvoice.invoiceNumber,
                    true
                  );
                }}
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Send WhatsApp E-Invoice</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  id="pos-completed-print-receipt-btn"
                  onClick={() => {
                    executePrintReceipt(
                      {
                        invoiceNumber: completedInvoice.invoiceNumber,
                        date: completedInvoice.date,
                        customerName: completedInvoice.customerName,
                        customerPhone: completedInvoice.customerPhone,
                        items: completedInvoice.items,
                        subtotal: completedInvoice.subtotal,
                        taxTotal: completedInvoice.taxTotal || 0,
                        grandTotal: completedInvoice.grandTotal,
                        paymentMethod: completedInvoice.paymentMethod,
                        balanceGiven: completedInvoice.balanceGiven,
                        notes: completedInvoice.notes,
                        customNotes: completedInvoice.customNotes,
                        returnedInvoiceRef: completedInvoice.returnedInvoiceRef,
                        returnVoucherCreditUsed: completedInvoice.returnVoucherCreditUsed,
                        appliedReturnVouchers: completedInvoice.appliedReturnVouchers,
                        creditDueDate: completedInvoice.creditDueDate,
                      },
                      storeSettings,
                      currentLocation
                    );
                    handleOpenReceiptPrintModal(completedInvoice);
                  }}
                  className="flex-1 py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-indigo-200 transition-all cursor-pointer active:scale-[0.98]"
                  title="Launch Printer Dialog & Receipt Popup"
                >
                  <Printer className="w-4 h-4 text-white" />
                  <span>Print Receipt</span>
                </button>

                <button
                  onClick={() => {
                    executePrintChequeSlip(
                      {
                        chequeNumber: `CHQ-${completedInvoice.invoiceNumber.replace(/[^0-9]/g, '').slice(-4) || '8001'}`,
                        date: completedInvoice.date,
                        payeeName: completedInvoice.customerName,
                        amount: completedInvoice.grandTotal,
                        bankName: 'Commercial Clearing Bank',
                        invoiceReference: completedInvoice.invoiceNumber,
                        memo: `Invoice settlement #${completedInvoice.invoiceNumber}`,
                      },
                      storeSettings,
                      currentLocation
                    );
                    triggerPrintToast('Cheque slip sent to printer!');
                  }}
                  className="py-2 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold rounded-xl text-xs border border-emerald-300 flex items-center justify-center gap-1 cursor-pointer"
                  title="Print official Bank Cheque Voucher / Payment Slip"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Cheque</span>
                </button>

                <button
                  onClick={() => setShowReceiptModal(false)}
                  className="py-2 px-4 bg-slate-900 hover:bg-black text-white font-bold rounded-xl text-xs cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CHEQUE PRINTING MODAL */}
      {showChequeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Print Bank Cheque / Payment Voucher</h3>
                  <p className="text-[11px] text-slate-500">Official check slip printing with MICR band & amount in words</p>
                </div>
              </div>
              <button
                onClick={() => setShowChequeModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleExecuteChequePrint} className="space-y-3 text-xs">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">Payee Name</label>
                <input
                  type="text"
                  required
                  value={chequePayee}
                  onChange={(e) => setChequePayee(e.target.value)}
                  placeholder="e.g. M/S Royal Fabrics or Walk-In Customer"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Cheque Amount (Rs)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={chequeAmount}
                    onChange={(e) => setChequeAmount(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Cheque Number</label>
                  <input
                    type="text"
                    required
                    value={chequeNumber}
                    onChange={(e) => setChequeNumber(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Drawee Bank Name</label>
                  <input
                    type="text"
                    value={chequeBank}
                    onChange={(e) => setChequeBank(e.target.value)}
                    placeholder="e.g. State Bank / HDFC Bank"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Invoice / Reference</label>
                  <input
                    type="text"
                    value={chequeMemo}
                    onChange={(e) => setChequeMemo(e.target.value)}
                    placeholder="Invoice reference or memo"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl text-[11px] text-emerald-900 flex items-center justify-between">
                <div>
                  <span className="font-bold block">Print Cheque Slip Layout</span>
                  <span className="text-[10px] text-emerald-700">Bank clearing layout with MICR band & authorized signature lines</span>
                </div>
                <Printer className="w-5 h-5 text-emerald-600 shrink-0" />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowChequeModal(false)}
                  className="flex-1 py-2 rounded-xl border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Cheque Slip</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SHIFT START & END MODAL */}
      <ShiftModal
        isOpen={showShiftModal}
        onClose={() => setShowShiftModal(false)}
      />

      {/* RETURN PRODUCT FROM PREVIOUS BILL (DEDUCT FROM CURRENT RECEIPT) */}
      <ReturnProductFromBillModal
        isOpen={showReturnProductModal}
        onClose={() => {
          setShowReturnProductModal(false);
          setReturnPrefillInvoice(undefined);
        }}
        prefillInvoiceNumber={returnPrefillInvoice}
        onProductTakenToReceipt={(fabricName, qty, deductedAmount, invoiceNum, saleInfo) => {
          setReturnedInvoiceRef(invoiceNum);
          if (saleInfo) {
            const matched = customers.find(
              (c) =>
                (saleInfo.customerId && c.id === saleInfo.customerId) ||
                (saleInfo.customerPhone && c.phone === saleInfo.customerPhone) ||
                (saleInfo.customerName && c.name.toLowerCase() === saleInfo.customerName.toLowerCase())
            );
            if (matched) {
              setSelectedCustomer(matched);
            }
            if (saleInfo.isCreditSale) {
              setPaymentMethod('credit');
              setApplyRefundToCredit(true);
            }
          }
          triggerPrintToast(
            `Added return for ${qty}m ${fabricName} (-${currency} ${deductedAmount.toFixed(2)}) from Bill #${invoiceNum}`
          );
          setShowReturnProductModal(false);
        }}
      />

      {/* BILL TRACKING & AUDIT MODAL */}
      <BillTrackingModal
        isOpen={showBillTrackingModal}
        onClose={() => {
          setShowBillTrackingModal(false);
          setBillTrackingInitialSearch(undefined);
        }}
        initialSearchQuery={billTrackingInitialSearch}
        onInitiateReturn={(inv) => {
          setReturnPrefillInvoice(inv);
          setShowReturnProductModal(true);
        }}
      />

      {/* SYSTEM ACTIVITY AUDIT LOGS MODAL */}
      <ActivityLogsModal
        isOpen={showActivityLogsModal}
        onClose={() => setShowActivityLogsModal(false)}
      />

      {/* ADDITIONAL BILL-LEVEL DISCOUNT MODAL */}
      <AdditionalDiscountModal
        isOpen={showAdditionalDiscountModal}
        onClose={() => setShowAdditionalDiscountModal(false)}
        cart={cart}
        currentDiscount={additionalDiscount}
        onApplyDiscount={(conf) => setAdditionalDiscount(conf)}
        currency={currency}
      />

      {/* QUICK EDIT POS HEADING MODAL */}
      <QuickEditPosHeadingModal
        isOpen={showQuickEditHeadingModal}
        onClose={() => setShowQuickEditHeadingModal(false)}
      />

      {/* RECEIPT PRINT & PREVIEW POPUP MODAL */}
      <ReceiptPrintModal
        isOpen={showReceiptPrintModal}
        onClose={() => setShowReceiptPrintModal(false)}
        data={receiptPrintModalData}
      />

      {/* MANAGER SECURITY APPROVAL FOR CREDIT LIMIT OVERRIDE */}
      <ManagerApprovalModal
        isOpen={showCreditLimitOverrideModal}
        onClose={() => setShowCreditLimitOverrideModal(false)}
        onApproved={(approver, reason) => {
          setCreditLimitApprovedBy(approver);
          setShowCreditLimitOverrideModal(false);
          triggerPrintToast(`Credit Limit Override Authorized by ${approver}`, 'success');
        }}
        actionTitle="Authorize Credit Limit Override"
        actionDescription={`Customer ${selectedCustomer?.name || 'Customer'} has exceeded their credit limit by ${currency} ${Math.max(0, ((customerOutstanding || 0) + (totalAmount || 0)) - (customerCreditLimit || 0)).toFixed(2)}. Enter Manager or Super Admin PIN to authorize.`}
      />

      {/* QUICK WALK-IN CUSTOMER REGISTRATION MODAL (Requirement 5 - Phone mandatory, Name optional) */}
      {showQuickWalkInModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700">
                  <Award className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Quick Loyalty Registration</h3>
                  <p className="text-[11px] text-slate-500">Walk-in customers require phone only</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickWalkInModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickWalkInEnroll} className="space-y-3.5">
              {quickWalkInError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold">
                  {quickWalkInError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Customer Phone Number <span className="text-rose-600">*</span>
                </label>
                <input
                  type="tel"
                  required
                  autoFocus
                  placeholder="+94 77 123 4567 or 0771234567"
                  value={quickWalkInPhone}
                  onChange={(e) => {
                    setQuickWalkInPhone(e.target.value);
                    if (quickWalkInError) setQuickWalkInError(null);
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-mono text-sm font-bold text-slate-900"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Mandatory for loyalty points, WhatsApp receipts &amp; Customer directory lookup in Vendors.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Customer Name <span className="text-slate-400 font-normal">(Optional for Walk-ins)</span>
                </label>
                <input
                  type="text"
                  placeholder="Leave empty for auto-generated 'Walk-in (Last 4)'"
                  value={quickWalkInName}
                  onChange={(e) => setQuickWalkInName(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 text-xs text-slate-900"
                />
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-[11px] text-amber-900 space-y-1">
                <div className="font-bold flex items-center gap-1 text-amber-950">
                  <Sparkles className="w-3 h-3 text-amber-600" />
                  <span>Instant Loyalty &amp; Vendor Customer Sync</span>
                </div>
                <div>
                  Earns <strong>+{loyaltyPointsToEarn} loyalty points</strong> from this sale and registers under <strong>Customer</strong> category in Vendors (useful for manual lost-bill returns).
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuickWalkInModal(false)}
                  className="flex-1 py-2.5 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>Enroll & Select</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VARIANT / MULTI-VARIETY / MULTI-PRICE PICKER MODAL */}
      {variantModalItems.length > 0 && (() => {
        const primaryItem = variantModalItems[0];
        const isMultiVariety = variantModalItems.length > 1;
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-xl max-w-2xl w-full max-h-[88vh] flex flex-col border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-indigo-500/20 text-indigo-300 rounded-lg border border-indigo-400/30">
                    <Barcode className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm text-white">
                      {isMultiVariety
                        ? `Select Variety & Price (${variantModalItems.length} Matching Products)`
                        : primaryItem.allowSingleBarcodeMultiVariant && primaryItem.variants?.length
                        ? 'Select Color, Size & Price Option'
                        : 'Select Price Tier'}
                    </h3>
                    <p className="text-[11px] text-slate-300 font-mono tabular-nums">
                      Barcode: {primaryItem.barcode || primaryItem.code} · {currentLocation.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setVariantModalItems([])}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  aria-label="Close picker"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 space-y-4 overflow-y-auto">
                {variantModalItems.map((modalItem) => {
                  const itemBranchStock = getFabricBranchStock(modalItem, currentLocation.id);
                  const itemOut = itemBranchStock <= 0;
                  const itemHasVariants = Boolean(
                    (modalItem.allowSingleBarcodeMultiVariant && modalItem.variants?.length) ||
                      modalItem.variants?.some((v) => v.priceOptions && v.priceOptions.length > 0)
                  );
                  const itemHasPriceTiers = Boolean(
                    modalItem.allowSameBarcodeMultiPrice &&
                      modalItem.barcodePriceVariants &&
                      modalItem.barcodePriceVariants.length > 0
                  );

                  return (
                    <div
                      key={modalItem.id}
                      className={`rounded-lg border ${
                        itemOut ? 'border-slate-200 bg-slate-50 opacity-60' : 'border-slate-200 bg-white'
                      } overflow-hidden`}
                    >
                      {/* Product Variety Summary Header */}
                      <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 text-xs truncate">{modalItem.name}</div>
                          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-slate-300 inline-block shrink-0"
                              style={{ backgroundColor: modalItem.colorHex || '#64748b' }}
                            />
                            <span>{modalItem.color || 'Standard'}</span>
                            {modalItem.size && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Size {modalItem.size}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{modalItem.code}</span>
                            {modalItem.category && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{modalItem.category}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[10px] text-slate-500">Branch Stock</div>
                          <div
                            className={`text-xs font-mono font-semibold tabular-nums ${
                              itemOut ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {itemOut ? 'Out of Stock' : formatUnitQuantity(itemBranchStock, modalItem.unit, { short: true })}
                          </div>
                        </div>
                      </div>

                      <div className="p-3 space-y-2.5">
                        {/* Color & Size Matrix Variants + Optional Variant Multi-Price Tiers */}
                        {itemHasVariants &&
                          (modalItem.variants || []).map((v) => {
                            const branchQty = getVariantBranchStock(v, currentLocation.id);
                            const baseUnitPrice = v.retailPrice ?? modalItem.retailPrice;
                            const isOut = itemOut || branchQty <= 0;
                            const variantPriceOpts = v.priceOptions || [];

                            if (variantPriceOpts.length > 0) {
                              return (
                                <div key={v.id} className="rounded-lg border border-slate-200 p-2.5 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span
                                        className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                                        style={{ backgroundColor: v.colorHex || '#64748b' }}
                                      />
                                      <span className="font-semibold text-xs text-slate-900">
                                        {v.color} · <span className="font-mono">Size {v.size}</span>
                                      </span>
                                      {v.sku && <span className="text-[11px] font-mono text-slate-500">SKU {v.sku}</span>}
                                    </div>
                                    <span className="text-[11px] font-mono tabular-nums text-slate-600">
                                      Stock: {formatUnitQuantity(branchQty, modalItem.unit, { short: true })}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isOut}
                                      onClick={() => {
                                        const vPrice = getPosUnitPrice(modalItem, v);
                                        addToCart(
                                          modalItem,
                                          variantModalQty,
                                          vPrice.unitPrice,
                                          `${v.color}${v.size ? ' / ' + v.size : ''} · ${vPrice.appliedTier === 'wholesale' ? 'Wholesale' : 'Standard'}`,
                                          { id: v.id, color: v.color, size: v.size },
                                          vPrice.appliedTier
                                        );
                                        setVariantModalItems([]);
                                      }}
                                      className={`px-3 py-2 rounded-md border text-left flex items-center justify-between transition-colors ${
                                        isOut
                                          ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                                          : 'border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer'
                                      }`}
                                    >
                                      <span className="text-xs font-medium text-slate-700">
                                        {getPosUnitPrice(modalItem, v).appliedTier === 'wholesale' ? 'Wholesale Rate' : 'Standard Rate'}
                                      </span>
                                      <span className="font-mono font-bold text-xs text-slate-900 tabular-nums">
                                        {currency} {Number(getPosUnitPrice(modalItem, v).unitPrice || 0).toFixed(2)}
                                      </span>
                                    </button>
                                    {variantPriceOpts.map((opt) => (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        disabled={isOut}
                                        onClick={() => {
                                          const oPrice = getPosUnitPrice(modalItem, v, opt);
                                          addToCart(
                                            modalItem,
                                            variantModalQty,
                                            oPrice.unitPrice,
                                            `${v.color}${v.size ? ' / ' + v.size : ''} · ${opt.label}${oPrice.appliedTier === 'wholesale' ? ' (WS)' : ''}`,
                                            { id: v.id, color: v.color, size: v.size },
                                            oPrice.appliedTier
                                          );
                                          setVariantModalItems([]);
                                        }}
                                        className={`px-3 py-2 rounded-md border text-left flex items-center justify-between transition-colors ${
                                          isOut
                                            ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                                            : 'border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer'
                                        }`}
                                      >
                                        <span className="text-xs font-semibold text-indigo-700 truncate pr-2">{opt.label}</span>
                                        <span className="font-mono font-bold text-xs text-slate-900 tabular-nums shrink-0">
                                          {currency} {Number(getPosUnitPrice(modalItem, v, opt).unitPrice || 0).toFixed(2)}
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <button
                                key={v.id}
                                type="button"
                                disabled={isOut}
                                onClick={() => {
                                  const vPrice = getPosUnitPrice(modalItem, v);
                                  addToCart(
                                    modalItem,
                                    variantModalQty,
                                    vPrice.unitPrice,
                                    `${v.color}${v.size ? ' / ' + v.size : ''}${vPrice.appliedTier === 'wholesale' ? ' (WS)' : ''}`,
                                    { id: v.id, color: v.color, size: v.size },
                                    vPrice.appliedTier
                                  );
                                  setVariantModalItems([]);
                                }}
                                className={`w-full p-2.5 rounded-lg border text-left transition-colors flex items-center justify-between ${
                                  isOut
                                    ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                                    : 'border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer'
                                }`}
                              >
                                <div className="flex items-center gap-2.5">
                                  <span
                                    className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: v.colorHex || '#64748b' }}
                                  />
                                  <div>
                                    <div className="font-semibold text-xs text-slate-900">
                                      {v.color} · <span className="font-mono">Size {v.size}</span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                      {v.sku ? `SKU ${v.sku} · ` : ''}
                                      Stock here: {formatUnitQuantity(branchQty, modalItem.unit, { short: true })}
                                    </div>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                                    {currency} {Number(getPosUnitPrice(modalItem, v).unitPrice || 0).toFixed(2)}
                                  </div>
                                  <span className="text-[10px] font-semibold text-indigo-600">
                                    {isOut ? 'Out of Stock' : 'Select →'}
                                  </span>
                                </div>
                              </button>
                            );
                          })}

                        {/* Item-Level Same-Barcode Multi-Price Tiers */}
                        {itemHasPriceTiers && (
                          <div className="space-y-1.5">
                            {!itemHasVariants && (
                              <button
                                type="button"
                                disabled={itemOut}
                                onClick={() => {
                                  const bPrice = getPosUnitPrice(modalItem);
                                  addToCart(
                                    modalItem,
                                    variantModalQty,
                                    bPrice.unitPrice,
                                    bPrice.appliedTier === 'wholesale' ? 'Wholesale Base' : 'Standard Base',
                                    undefined,
                                    bPrice.appliedTier
                                  );
                                  setVariantModalItems([]);
                                }}
                                className={`w-full p-2.5 rounded-lg border text-left transition-colors flex items-center justify-between ${
                                  itemOut
                                    ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                                    : 'border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer'
                                }`}
                              >
                                <div>
                                  <div className="font-semibold text-xs text-slate-900">
                                    {getPosUnitPrice(modalItem).appliedTier === 'wholesale' ? 'Wholesale Base Price' : 'Standard Base Price'}
                                  </div>
                                  <div className="text-[11px] text-slate-500">Default catalog rate</div>
                                </div>
                                <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                                  {currency} {Number(getPosUnitPrice(modalItem).unitPrice || 0).toFixed(2)}
                                </div>
                              </button>
                            )}
                            {(modalItem.barcodePriceVariants || []).map((pv) => (
                              <button
                                key={pv.id}
                                type="button"
                                disabled={itemOut}
                                onClick={() => {
                                  const pvPrice = getPosUnitPrice(modalItem, null, pv);
                                  addToCart(
                                    modalItem,
                                    variantModalQty,
                                    pvPrice.unitPrice,
                                    `${pv.label}${pvPrice.appliedTier === 'wholesale' ? ' (WS)' : ''}`,
                                    undefined,
                                    pvPrice.appliedTier
                                  );
                                  setVariantModalItems([]);
                                }}
                                className={`w-full p-2.5 rounded-lg border text-left transition-colors flex items-center justify-between ${
                                  itemOut
                                    ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                                    : 'border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer'
                                }`}
                              >
                                <div>
                                  <div className="font-semibold text-xs text-slate-900">{pv.label}</div>
                                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                    {pv.costPrice ? `Cost: ${currency} ${Number(pv.costPrice).toFixed(2)} · ` : ''}
                                    {pv.wholesalePrice ? `Wholesale: ${currency} ${Number(pv.wholesalePrice).toFixed(2)}` : 'Multi-price tier'}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="font-mono font-bold text-sm text-indigo-700 tabular-nums">
                                    {currency} {Number(getPosUnitPrice(modalItem, null, pv).unitPrice || 0).toFixed(2)}
                                  </div>
                                  <span className="text-[10px] font-semibold text-indigo-600">Select →</span>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Direct Variety Fallback when a shared-barcode item has no variants/sub-tiers */}
                        {!itemHasVariants && !itemHasPriceTiers && (
                          <button
                            type="button"
                            disabled={itemOut}
                            onClick={() => {
                              const fPrice = getPosUnitPrice(modalItem);
                              addToCart(modalItem, variantModalQty, fPrice.unitPrice, fPrice.appliedTier === 'wholesale' ? 'Wholesale Rate' : undefined, undefined, fPrice.appliedTier);
                              setVariantModalItems([]);
                            }}
                            className={`w-full p-2.5 rounded-lg border text-left transition-colors flex items-center justify-between ${
                              itemOut
                                ? 'border-slate-200 bg-slate-50 opacity-50 cursor-not-allowed'
                                : 'border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer'
                            }`}
                          >
                            <div>
                              <div className="font-semibold text-xs text-slate-900">Standard Retail Rate</div>
                              <div className="text-[11px] text-slate-500">
                                Add variety directly to cart
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                                {currency} {Number(modalItem.retailPrice || 0).toFixed(2)}
                              </div>
                              <span className="text-[10px] font-semibold text-indigo-600">
                                {isMultiVariety ? 'Select Variety →' : 'Select →'}
                              </span>
                            </div>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setVariantModalItems([])}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SCANNED RETURN CREDIT VOUCHER MODAL (Same Branch & Cross-Branch) */}
      {scannedVoucherModal && (() => {
        const isCrossBranch = scannedVoucherModal.originLocationId !== currentLocation.id;
        const alreadyApplied = appliedReturnVouchers.some((v) => v.voucherId === scannedVoucherModal.id);
        const isUsable =
          (scannedVoucherModal.status === 'active' || scannedVoucherModal.status === 'partially_redeemed') &&
          scannedVoucherModal.remainingBalance > 0;
        const maxBillRemaining = Math.max(0, netBeforeVouchers - appliedVoucherCreditTotal);

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-500/20 text-amber-300 rounded-lg border border-amber-500/30">
                    <Barcode className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-white">Return Credit Voucher Scanned</h3>
                    <p className="text-[11px] font-mono text-slate-300">{scannedVoucherModal.voucherNumber}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setScannedVoucherModal(null)}
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 space-y-3.5 overflow-y-auto text-xs">
                {isCrossBranch && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Cross-Branch Return Voucher</div>
                      <div className="text-[11px] text-amber-800">
                        Returned &amp; stocked at <strong>{scannedVoucherModal.originLocationName}</strong>. Valid for credit redemption here at <strong>{currentLocation.name}</strong>.
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Status</span>
                    <span className={`font-bold capitalize ${isUsable ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {scannedVoucherModal.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Origin Branch</span>
                    <span className="font-semibold text-slate-900">{scannedVoucherModal.originLocationName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Customer</span>
                    <span className="font-semibold text-slate-900">
                      {scannedVoucherModal.customerName}
                      {scannedVoucherModal.customerPhone ? ` · ${scannedVoucherModal.customerPhone}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Original Invoice / Date</span>
                    <span className="font-mono text-slate-800">
                      {scannedVoucherModal.originalInvoiceNumber} · {scannedVoucherModal.issuedAt.slice(0, 10)}
                    </span>
                  </div>
                </div>

                {/* Returned Goods Recorded on Voucher */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100 font-bold text-slate-700 border-b border-slate-200">
                    Returned Goods Covered by Voucher
                  </div>
                  <div className="divide-y divide-slate-100 max-h-36 overflow-y-auto">
                    {scannedVoucherModal.returnedItems.map((item, idx) => (
                      <div key={idx} className="px-3 py-2 flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-slate-900">{item.fabricName}</div>
                          <div className="text-[10.5px] text-slate-500 font-mono">
                            {item.fabricCode}
                            {item.variantColor || item.variantSize
                              ? ` · ${[item.variantColor, item.variantSize].filter(Boolean).join(' / ')}`
                              : ''}
                            {' '}· Qty: {item.quantity}
                          </div>
                        </div>
                        <div className="font-mono font-semibold text-slate-800 tabular-nums">
                          {currency} {Number(item.refundSubtotal ?? (item as any).refundAmount ?? 0).toFixed(2)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Financial Balance Summary */}
                <div className="grid grid-cols-2 gap-2.5 p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl">
                  <div>
                    <span className="text-[10.5px] text-slate-600 block">Original Voucher Credit</span>
                    <span className="font-mono font-bold text-sm text-slate-800 tabular-nums">
                      {currency} {Number(scannedVoucherModal.totalCreditAmount ?? (scannedVoucherModal as any).totalReturnCredit ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10.5px] text-indigo-700 font-semibold block">Remaining Balance</span>
                    <span className="font-mono font-extrabold text-base text-indigo-900 tabular-nums">
                      {currency} {Number(scannedVoucherModal.remainingBalance || 0).toFixed(2)}
                    </span>
                  </div>
                </div>

                {scannedVoucherModal.redemptions && scannedVoucherModal.redemptions.length > 0 && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                    <div className="font-semibold text-slate-700">Previous Redemptions</div>
                    {scannedVoucherModal.redemptions.map((r) => (
                      <div key={r.id} className="flex justify-between text-[11px] text-slate-600 font-mono">
                        <span>{r.invoiceNumber} · {r.redeemedAtLocationName}</span>
                        <span>-{currency} {Number(r.redeemedAmount ?? (r as any).amountRedeemed ?? 0).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {voucherModalError && (
                  <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 font-semibold">
                    {voucherModalError}
                  </div>
                )}

                {alreadyApplied ? (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 font-semibold">
                    This Return Credit Voucher is already applied to the current bill.
                  </div>
                ) : isUsable ? (
                  <div className="space-y-1.5">
                    <label className="font-bold text-slate-700 block">
                      Amount to Apply to Current Bill (Max Redeemable Now: {currency}{' '}
                      {Math.min(scannedVoucherModal.remainingBalance, maxBillRemaining).toFixed(2)})
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      max={scannedVoucherModal.remainingBalance}
                      value={voucherApplyAmountInput}
                      onChange={(e) => {
                        setVoucherApplyAmountInput(e.target.value);
                        setVoucherModalError(null);
                      }}
                      className="w-full px-3 py-2 border border-indigo-300 rounded-xl font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                ) : null}

                <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setScannedVoucherModal(null)}
                    className="px-4 py-2 border border-slate-300 rounded-xl font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Close
                  </button>
                  {isUsable && !alreadyApplied && (
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parseFloat(voucherApplyAmountInput);
                        if (isNaN(parsed) || parsed <= 0) {
                          setVoucherModalError('Enter a valid amount greater than 0.');
                          return;
                        }
                        if (parsed > scannedVoucherModal.remainingBalance + 0.005) {
                          setVoucherModalError(
                            `Cannot apply more than voucher remaining balance (${currency} ${scannedVoucherModal.remainingBalance.toFixed(2)}).`
                          );
                          return;
                        }
                        if (maxBillRemaining <= 0) {
                          setVoucherModalError('Add sale items to the bill first before applying voucher credit.');
                          return;
                        }
                        if (parsed > maxBillRemaining + 0.005) {
                          setVoucherModalError(
                            `Cannot exceed current unpaid bill total (${currency} ${maxBillRemaining.toFixed(2)}).`
                          );
                          return;
                        }
                        setAppliedReturnVouchers((prev) => [
                          ...prev,
                          {
                            voucherId: scannedVoucherModal.id,
                            voucherNumber: scannedVoucherModal.voucherNumber,
                            redeemedAmount: Number(parsed.toFixed(2)),
                            originLocationId: scannedVoucherModal.originLocationId,
                            originLocationName: scannedVoucherModal.originLocationName,
                          },
                        ]);
                        triggerPrintToast(
                          `Applied ${currency} ${parsed.toFixed(2)} credit from voucher ${scannedVoucherModal.voucherNumber}.`,
                          'success'
                        );
                        setScannedVoucherModal(null);
                      }}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl cursor-pointer"
                    >
                      Apply Voucher Credit to Bill
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ISSUED RETURN CREDIT VOUCHER SLIP MODAL */}
      {issuedVoucherModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden p-5 space-y-4 text-center">
            <div className="w-14 h-14 rounded-full bg-amber-100 text-amber-700 mx-auto flex items-center justify-center">
              <Barcode className="w-8 h-8" />
            </div>

            <div>
              <div className="inline-flex items-center gap-1.5 text-emerald-700 font-bold text-xs mb-1">
                <CheckCircle2 className="w-4 h-4" />
                <span>Goods Restocked at {issuedVoucherModal.originLocationName}</span>
              </div>
              <h3 className="text-lg font-bold text-slate-900">Return Credit Voucher Issued</h3>
              <p className="text-lg font-mono font-extrabold text-indigo-700 mt-1 tracking-wide">
                {issuedVoucherModal.voucherNumber}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                No cash refunded. Customer can scan this barcode at any branch for future purchases.
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-left text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Customer:</span>
                <span className="font-semibold text-slate-900">{issuedVoucherModal.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Reference:</span>
                <span className="font-mono font-bold text-slate-900">{issuedVoucherModal.originalInvoiceNumber || 'POS'}</span>
              </div>
              <div className="border-t border-slate-200 pt-2 space-y-1 max-h-36 overflow-y-auto">
                {issuedVoucherModal.returnedItems.map((it, idx) => (
                  <div key={idx} className="flex justify-between text-slate-800">
                    <span className="truncate pr-2">{it.fabricName} × {it.quantity} {it.unit}</span>
                    <span className="font-mono font-semibold tabular-nums shrink-0">
                      {currency} {it.refundSubtotal.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-sm text-indigo-900">
                <span>Available Credit Value:</span>
                <span className="font-mono tabular-nums">
                  {currency} {issuedVoucherModal.remainingBalance.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  const html = generateReturnVoucherSlipHtml(issuedVoucherModal, storeSettings, currentLocation);
                  printHtmlDocument(html, `Return Voucher ${issuedVoucherModal.voucherNumber}`);
                  setIssuedVoucherSlipPrinted(true);
                }}
                className={`px-4 py-2 border rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                  issuedVoucherSlipPrinted
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-300'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>{issuedVoucherSlipPrinted ? 'Slip Sent to Printer!' : 'Print Return Barcode Slip'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIssuedVoucherModal(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Done &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POS Web Offers & Storefront Notice Controller Modal */}
      {showWebOffersModal && (
        <PosWebOffersModal
          onClose={() => setShowWebOffersModal(false)}
          onSavedToast={(msg) => triggerPrintToast(msg)}
        />
      )}

      {/* Product Lifecycle & Sourcing Audit Modal */}
      {auditProduct && (
        <ProductDetailAuditModal
          key={auditProduct.id}
          fabric={fabrics.find((f) => f.id === auditProduct.id) || auditProduct}
          isOpen={true}
          onClose={() => setAuditProduct(null)}
          onSelectForCart={(fab, qty) => {
            handleSelectFabricForCart(fab, qty);
            setAuditProduct(null);
            setShowFindProductModal(false);
          }}
        />
      )}

      {/* Website-to-Cashier Live Chat Inquiries Modal */}
      <CashierLiveChatModal
        isOpen={showCashierChatModal}
        onClose={() => setShowCashierChatModal(false)}
        onAddFabricToCart={(fabric) => {
          handleSelectFabricForCart(fabric, 1);
          setShowCashierChatModal(false);
          triggerPrintToast(`Added ${fabric.name} to active bill!`);
        }}
      />

      {/* Mobile Floating Cart Summary Bar (Visible only on < lg when cart has items) */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 p-3 shadow-2xl flex items-center justify-between gap-3 text-white">
          <div className="min-w-0">
            <div className="text-xs font-bold flex items-center gap-1.5">
              <span>{cart.length} item{cart.length > 1 ? 's' : ''}</span>
              <span>•</span>
              <span className="font-mono text-emerald-400 font-extrabold">
                {cart.every((c) => c.fabric.unit === 'pieces')
                  ? `${Math.round(totalQty)} pcs`
                  : `${totalQty.toFixed(1)}m`}
              </span>
            </div>
            <div className="text-sm font-black font-mono text-white">
              {currency} {totalAmount.toFixed(2)}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const el = document.getElementById('pos-checkout-panel');
              el?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <span>Proceed to Pay</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
