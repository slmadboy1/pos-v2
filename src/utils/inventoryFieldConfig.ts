import { Location, UserRole } from '../types';
import { getLocationStockCsvHeader, getProductCsvColumnSpecs } from './csvHelpers';

export type InventoryFormGroupId =
  | 'all'
  | 'identity'
  | 'specs_dates'
  | 'pricing'
  | 'stock'
  | 'sourcing'
  | 'variants_notes';

export interface InventoryFormGroupMeta {
  id: Exclude<InventoryFormGroupId, 'all'>;
  label: string;
  shortLabel: string;
  description: string;
}

export const INVENTORY_FORM_GROUPS: InventoryFormGroupMeta[] = [
  {
    id: 'identity',
    label: '1. Identity & Classification',
    shortLabel: 'Identity',
    description: 'Product name, barcode, SKU code, type, category, weave, color, hex & size',
  },
  {
    id: 'specs_dates',
    label: '2. Textile Specs & Dates',
    shortLabel: 'Specs & Dates',
    description: 'Width, GSM, Roll/Bolt ID, Batch #, Dye Lot #, Unit of Measure, MFD & EXP dates',
  },
  {
    id: 'pricing',
    label: '3. Pricing, Tax & Promos',
    shortLabel: 'Pricing & Tax',
    description: 'Cost, retail, wholesale, MOQ, GST/tax slab, HSN code, auto-discounts & FX calculator',
  },
  {
    id: 'stock',
    label: '4. Branch Stock & Alerts',
    shortLabel: 'Branch Stock',
    description: 'Total opening quantity, low-stock alert threshold & per-branch Stock_<CODE> allocations',
  },
  {
    id: 'sourcing',
    label: '5. Sourcing & Mill Billing',
    shortLabel: 'Sourcing',
    description: 'Source type, supplier/mill, bill reference, settlement status/method & loom ID',
  },
  {
    id: 'variants_notes',
    label: '6. Variants, Multi-Price & Notes',
    shortLabel: 'Variants & Notes',
    description: 'Single-barcode color/size multi-price variants, barcode price tiers, notes & photo',
  },
];

export interface InventoryFieldDefinition {
  key: string;
  label: string;
  group: Exclude<InventoryFormGroupId, 'all'>;
  required?: boolean;
  sensitive?: boolean;
  description: string;
  isDynamicLocation?: boolean;
  locationId?: string;
}

const BASE_INVENTORY_FIELD_DEFINITIONS: InventoryFieldDefinition[] = [
  // Group 1: Identity & Classification (9)
  { key: 'Name', label: 'Product Name', group: 'identity', required: true, description: 'Primary fabric or garment display name' },
  { key: 'Barcode', label: 'Barcode', group: 'identity', description: 'Primary scanner barcode (+Seq / Random generator)' },
  { key: 'Code', label: 'Item Code / SKU', group: 'identity', description: 'Internal SKU / design code (defaults to Barcode)' },
  { key: 'ProductType', label: 'Product Type', group: 'identity', description: 'Yards (cut fabric length) vs Ready-Made (stitched piece)' },
  { key: 'Category', label: 'Category', group: 'identity', description: 'Fabric or garment category (Silk, Cotton, Brocade, etc.)' },
  { key: 'Weave', label: 'Weave Type', group: 'identity', description: 'Weave structure (Plain, Satin, Twill, Jacquard, Handloom)' },
  { key: 'Color', label: 'Color Name', group: 'identity', description: 'Primary shade or color label' },
  { key: 'ColorHex', label: 'Color Swatch Hex', group: 'identity', description: 'Color picker hex code for POS & catalog swatches' },
  { key: 'Size', label: 'Primary Size', group: 'identity', description: 'Default size label (e.g. M, L, XL, 42, Free)' },

  // Group 2: Textile Specs & Shelf-Life Dates (8)
  { key: 'WidthInches', label: 'Width (Inches)', group: 'specs_dates', description: 'Fabric bolt width in inches (0 for ready-made)' },
  { key: 'GSM', label: 'Density (GSM)', group: 'specs_dates', description: 'Fabric weight in grams per square meter' },
  { key: 'RollId', label: 'Roll / Bolt ID', group: 'specs_dates', description: 'Roll or lot identifier (ROL-/R-)' },
  { key: 'BatchNumber', label: 'Batch Number', group: 'specs_dates', description: 'Production batch code' },
  { key: 'DyeLotNumber', label: 'Dye Lot Number', group: 'specs_dates', description: 'Dye lot / shade matching batch ID across bolts' },
  { key: 'Unit', label: 'Unit of Measure', group: 'specs_dates', description: 'Unit: yards, meters, pieces, rolls, or kgs' },
  { key: 'MfdDate', label: 'Manufacture Date (MFD)', group: 'specs_dates', description: 'Optional manufacture date (YYYY-MM-DD)' },
  { key: 'ExpiryDate', label: 'Expiry Date (EXP)', group: 'specs_dates', description: 'Optional best-before date for shelf-life alerts' },

  // Group 3: Pricing, Tax & Promos (8)
  { key: 'CostPrice', label: 'Cost Price', group: 'pricing', sensitive: true, description: 'Supplier purchase / landed cost rate per unit' },
  { key: 'RetailPrice', label: 'Retail Price', group: 'pricing', description: 'Standard customer POS selling price per unit' },
  { key: 'WholesalePrice', label: 'Wholesale Price', group: 'pricing', sensitive: true, description: 'Bulk B2B wholesale selling rate per unit' },
  { key: 'MinWholesaleQty', label: 'Min Wholesale Qty (MOQ)', group: 'pricing', description: 'Minimum units to trigger wholesale pricing tier' },
  { key: 'TaxRatePercent', label: 'Tax Rate (%)', group: 'pricing', description: 'GST / VAT percentage slab (0%, 5%, 12%, 18%)' },
  { key: 'HSNCode', label: 'HSN Textile Code', group: 'pricing', description: 'Harmonized tax classification code (e.g. 5007)' },
  { key: 'DiscountType', label: 'Auto Discount Mode', group: 'pricing', description: 'Automatic POS scan discount type (percentage / fixed)' },
  { key: 'DiscountValue', label: 'Auto Discount Value', group: 'pricing', description: 'Automatic POS discount value (% off or flat amount)' },

  // Group 4: Branch Stock & Alerts (2 static + N dynamic branch Stock_<CODE> headers)
  { key: 'Quantity', label: 'Total Quantity', group: 'stock', description: 'Primary opening stock (rolls up across branches)' },
  { key: 'MinStockAlert', label: 'Min Stock Alert', group: 'stock', description: 'Low-stock reorder alert threshold per item' },

  // Group 5: Sourcing & Mill Billing (6)
  { key: 'SourceType', label: 'Sourcing Origin', group: 'sourcing', description: 'Sourced from Supplier / Mill vs Own In-House Production' },
  { key: 'SupplierName', label: 'Supplier / Mill', group: 'sourcing', description: 'Vendor / mill selector and supplier account posting toggle' },
  { key: 'PurchaseBillRef', label: 'Purchase Bill Ref', group: 'sourcing', description: 'Supplier invoice or inward challan reference' },
  { key: 'PaymentStatus', label: 'Payment Status', group: 'sourcing', sensitive: true, description: 'Credit (Pay Later) vs Immediate Paid' },
  { key: 'PaymentMethod', label: 'Payment Method', group: 'sourcing', sensitive: true, description: 'Settlement mode when Paid: Bank, Cash, or Cheque' },
  { key: 'LoomNumber', label: 'Loom / Machine ID', group: 'sourcing', description: 'In-house production weaving loom / batch remarks' },

  // Group 6: Variants, Multi-Price & Notes (5)
  { key: 'SameBarcodeMultiPrice', label: 'Same Barcode Multi-Price', group: 'variants_notes', description: 'Enable multiple named price tiers on a single barcode' },
  { key: 'BarcodePriceVariants', label: 'Price Tier List', group: 'variants_notes', description: 'Configure named retail/wholesale/cost price tiers for barcode scan' },
  { key: 'MultiVariantEnabled', label: 'Multi-Variant (Color & Size)', group: 'variants_notes', description: 'Single Barcode · Multi-Variant (Colors & Sizes) toggle' },
  { key: 'ColorSizeVariants', label: 'Color/Size & Multi-Price Variants', group: 'variants_notes', description: 'Manage Color + Size variants with multi-price options & branch stock' },
  { key: 'Notes', label: 'Notes & Image', group: 'variants_notes', description: 'Product description, weaving remarks & catalog image uploader' },
];

/**
 * Returns the complete list of 42+ inventory manual-add fields aligned 1-to-1 with
 * CSV column headers (getProductCsvColumnSpecs) including dynamic Stock_<BRANCH> fields.
 */
export function getInventoryFieldDefinitions(locations: Location[]): InventoryFieldDefinition[] {
  const effectiveLocations: Location[] =
    locations.length > 0
      ? locations
      : [
          {
            id: 'loc_main',
            name: 'Main Branch',
            code: 'MAIN',
            type: 'showroom',
            address: '',
            phone: '',
            taxNumber: '',
          },
        ];

  const stockGroupBranchFields: InventoryFieldDefinition[] = effectiveLocations.map((loc) => {
    const header = getLocationStockCsvHeader(loc, effectiveLocations);
    return {
      key: header,
      label: `${header} (${loc.name})`,
      group: 'stock',
      description: `Opening stock allocation for ${loc.name} (${loc.code || loc.id})`,
      isDynamicLocation: true,
      locationId: loc.id,
    };
  });

  // Insert dynamic Stock_<CODE> right after MinStockAlert so order mirrors CSV specs cleanly
  const stockInsertIdx = BASE_INVENTORY_FIELD_DEFINITIONS.findIndex((f) => f.key === 'MinStockAlert') + 1;
  const merged = [
    ...BASE_INVENTORY_FIELD_DEFINITIONS.slice(0, stockInsertIdx),
    ...stockGroupBranchFields,
    ...BASE_INVENTORY_FIELD_DEFINITIONS.slice(stockInsertIdx),
  ];

  // Guarantee exact coverage check helper against CSV headers in tests
  return merged;
}

export function getCsvHeaderKeysForVerification(locations: Location[]): string[] {
  return getProductCsvColumnSpecs(locations).map((s) => s.key);
}

export interface EffectiveInventoryFieldState {
  /** Allowed by Role & Access settings (Super Admin always allowed; CostPrice also honors canSeeCostPrice). */
  permittedByRole: boolean;
  /** Visible under global Visibility Settings (defaults true unless hidden in settings). */
  visibleInSettings: boolean;
  /** Effective visibility after applying any manual-form user toggle overrides (and role restrictions). */
  visibleInForm: boolean;
  /** Whether this field is required and cannot be hidden. */
  required: boolean;
}

export interface ResolveInventoryFieldsParams {
  locations: Location[];
  role: UserRole;
  isSuperAdmin?: boolean;
  canSeeCostPrice?: boolean;
  roleInventoryFieldAccess?: Partial<
    Record<
      UserRole,
      {
        allowedGroups?: Record<string, boolean>;
        deniedFields?: Record<string, boolean>;
      }
    >
  >;
  inventoryFieldVisibility?: {
    hiddenFields?: Record<string, boolean>;
    lockedFields?: Record<string, boolean>;
  };
  /** User's per-form temporary/saved visibility overrides inside Manual Adding (`true` = show, `false` = hide). */
  formOverrides?: Record<string, boolean>;
}

/**
 * Resolves 3-layer field governance for Inventory Manual Add:
 * 1. Role Access (`Roles & Access` matrix): if denied by role, field cannot be seen or toggled ON in the form.
 * 2. Visibility Settings (`Product Form Visibility` settings tab): sets organization default visibility.
 * 3. Manual Add Toggle: operator can toggle any permitted non-required header ON/OFF (e.g., hide fields they don't need right now even after settings applied).
 */
export function resolveEffectiveInventoryFields(
  params: ResolveInventoryFieldsParams
): Record<string, EffectiveInventoryFieldState> {
  const defs = getInventoryFieldDefinitions(params.locations);
  const superAdmin = Boolean(params.isSuperAdmin || params.role === 'super_admin');
  const rolePolicy = params.roleInventoryFieldAccess?.[params.role];
  const hiddenSettings = params.inventoryFieldVisibility?.hiddenFields || {};
  const overrides = params.formOverrides || {};

  const result: Record<string, EffectiveInventoryFieldState> = {};

  for (const field of defs) {
    const isRequired = Boolean(field.required || field.key === 'Name');

    // Layer 1: Role & Access Check
    let permittedByRole = true;
    if (!superAdmin && !isRequired) {
      if (rolePolicy?.allowedGroups && rolePolicy.allowedGroups[field.group] === false) {
        permittedByRole = false;
      }
      if (rolePolicy?.deniedFields && rolePolicy.deniedFields[field.key] === true) {
        permittedByRole = false;
      }
      if (field.key === 'CostPrice' && params.canSeeCostPrice === false) {
        permittedByRole = false;
      }
    }

    // Layer 2: Global Settings Visibility Default
    const visibleInSettings = isRequired ? true : hiddenSettings[field.key] !== true;

    // Layer 3: Manual Add Per-Form Toggle Override
    const hasOverride = Object.prototype.hasOwnProperty.call(overrides, field.key);
    let visibleInForm = visibleInSettings;
    if (isRequired) {
      visibleInForm = true;
    } else if (!permittedByRole) {
      visibleInForm = false;
    } else if (hasOverride) {
      visibleInForm = Boolean(overrides[field.key]);
    }

    result[field.key] = {
      permittedByRole,
      visibleInSettings,
      visibleInForm,
      required: isRequired,
    };
  }

  return result;
}
