import { describe, it, expect } from 'vitest';
import {
  authorizeMySqlOperation,
  sanitizeStaffRecordForRead,
  ALLOWED_MYSQL_TABLES,
  OPERATIONAL_WIPE_MYSQL_TABLES,
} from '../utils/mysqlSecurityPolicy';
import { computeCashRegisterBalance } from '../utils/cashDrawerUtils';
import {
  getInventoryFieldDefinitions,
  getCsvHeaderKeysForVerification,
  resolveEffectiveInventoryFields,
} from '../utils/inventoryFieldConfig';
import {
  findExactBarcodeOrCodeMatches,
  doesFabricRequireScanPicker,
  serializeColorSizeVariantPriceOptions,
  parseColorSizeVariantPriceOptions,
} from '../utils/productInventoryUtils';
import { generateProductsCsvExport, parseCsvText } from '../utils/csvHelpers';
import { sanitizeFabricItem } from '../utils/dbSchemaMigrator';
import { FabricItem, Location, PosShift } from '../types';

const TEST_LOCATIONS: Location[] = [
  { id: 'loc_1', name: 'Main Showroom', code: 'MFS', type: 'showroom', address: '', phone: '', taxNumber: '' },
  { id: 'loc_2', name: 'City Branch', code: 'CTY', type: 'showroom', address: '', phone: '', taxNumber: '' },
  { id: 'loc_3', name: 'Central Warehouse', code: 'WH1', type: 'warehouse', address: '', phone: '', taxNumber: '' },
  { id: 'loc_4', name: 'Tailoring Outlet', code: 'TLR', type: 'showroom', address: '', phone: '', taxNumber: '' },
];

describe('1. MySQL Security Parity with firestore.rules', () => {
  it('enforces return_vouchers & system_alerts schema and immutable fields parity', () => {
    expect(ALLOWED_MYSQL_TABLES.has('return_vouchers')).toBe(true);
    expect(ALLOWED_MYSQL_TABLES.has('system_alerts')).toBe(true);

    // Return voucher direct generic mutations are closed in favor of atomic /api/erp/sales/post
    const genericVoucherWrite = authorizeMySqlOperation({
      table: 'return_vouchers',
      operation: 'INSERT',
      auth: { authenticated: true, role: 'cashier' },
      data: {
        id: 'rv_101',
        voucherNumber: 'MFSRV260401001',
        originLocationId: 'loc_1',
        totalCreditAmount: 250,
        remainingBalance: 250,
        status: 'active',
      },
    });
    expect(genericVoucherWrite.allowed).toBe(false);
    expect(genericVoucherWrite.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    const genericVoucherUpdate = authorizeMySqlOperation({
      table: 'return_vouchers',
      operation: 'UPDATE',
      auth: { authenticated: true, role: 'super_admin' },
      existingData: {
        id: 'rv_101',
        voucherNumber: 'MFSRV260401001',
        originLocationId: 'loc_1',
        totalCreditAmount: 250,
        remainingBalance: 250,
        status: 'active',
      },
      data: {
        id: 'rv_101',
        voucherNumber: 'MFSRV260401001',
        originLocationId: 'loc_1',
        totalCreditAmount: 999,
        remainingBalance: 250,
        status: 'active',
      },
    });
    expect(genericVoucherUpdate.allowed).toBe(false);
    expect(genericVoucherUpdate.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    // System alert immutable id/sourceType on UPDATE
    const alertBlocked = authorizeMySqlOperation({
      table: 'system_alerts',
      operation: 'UPDATE',
      auth: { authenticated: true, role: 'branch_admin', assignedLocationId: 'loc_1' },
      existingData: {
        id: 'alt_1',
        sourceType: 'security',
      },
      data: {
        id: 'alt_1',
        sourceType: 'operational',
        category: 'below_cost',
        severity: 'critical',
        status: 'resolved',
        title: 'Below cost sale',
        summary: 'Resolved by manager',
        locationId: 'loc_1',
      },
    });
    expect(alertBlocked.allowed).toBe(false);
    expect(alertBlocked.code).toBe('IMMUTABLE_FIELD');
  });

  it('matches firestore.rules DELETE permissions & guards WIPE to super_admin', () => {
    // inventory_manager CAN delete fabrics; cashier CANNOT
    expect(
      authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'DELETE',
        auth: { authenticated: true, role: 'inventory_manager', assignedLocationId: 'loc_1' },
      }).allowed
    ).toBe(true);

    expect(
      authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'DELETE',
        auth: { authenticated: true, role: 'cashier' },
      }).allowed
    ).toBe(false);

    // Generic DELETE on atomic ERP tables (sales, cash_transactions) is blocked for all roles
    expect(
      authorizeMySqlOperation({
        table: 'sales',
        operation: 'DELETE',
        auth: { authenticated: true, role: 'super_admin' },
      }).code
    ).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    expect(
      authorizeMySqlOperation({
        table: 'cash_transactions',
        operation: 'DELETE',
        auth: { authenticated: true, role: 'super_admin' },
      }).code
    ).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    // WIPE requires super_admin
    expect(
      authorizeMySqlOperation({
        table: 'operational',
        operation: 'WIPE',
        auth: { authenticated: true, role: 'branch_admin' },
      }).allowed
    ).toBe(false);

    expect(
      authorizeMySqlOperation({
        table: 'operational',
        operation: 'WIPE',
        auth: { authenticated: true, role: 'super_admin' },
      }).allowed
    ).toBe(true);

    // Wipe preserves staff_users, store_settings, locations
    expect(OPERATIONAL_WIPE_MYSQL_TABLES).not.toContain('staff_users');
    expect(OPERATIONAL_WIPE_MYSQL_TABLES).not.toContain('store_settings');
    expect(OPERATIONAL_WIPE_MYSQL_TABLES).not.toContain('locations');
    expect(OPERATIONAL_WIPE_MYSQL_TABLES).toContain('return_vouchers');
    expect(OPERATIONAL_WIPE_MYSQL_TABLES).toContain('system_alerts');
  });

  it('redacts staff password and PIN before returning rows from read endpoints', () => {
    const sanitized = sanitizeStaffRecordForRead({
      id: 'usr_1',
      username: 'admin',
      role: 'super_admin',
      password: 'MySecretPassword',
      pin: '4821',
    });
    expect(sanitized.password).not.toBe('MySecretPassword');
    expect(sanitized.password.startsWith('[SECURED_')).toBe(true);
    expect(sanitized.pin).not.toBe('4821');
    expect(sanitized.pin.startsWith('[SECURED_PIN_')).toBe(true);
  });
});

describe('2. Cash Flow Zeroing after Clearing Cash / Shifts / Operational Data', () => {
  it('returns exact 0 when cashTransactions are empty and shift floats are cleared or zeroed', () => {
    const zeroedShift: PosShift = {
      id: 'sh_1',
      shiftNumber: 'SH-001',
      operatorId: 'usr_1',
      operatorName: 'Cashier',
      locationId: 'loc_1',
      startTime: '2026-04-01T09:00:00.000Z',
      openingFloat: 0,
      cashSales: 0,
      cashRefunds: 0,
      cashExpenses: 0,
      expectedCashAtClose: 0,
      totalBillsProcessed: 0,
      status: 'open',
    };
    const closedShift: PosShift = {
      id: 'sh_2',
      shiftNumber: 'SH-002',
      operatorId: 'usr_1',
      operatorName: 'Cashier',
      locationId: 'loc_1',
      startTime: '2026-03-31T09:00:00.000Z',
      endTime: '2026-03-31T18:00:00.000Z',
      openingFloat: 5000,
      cashSales: 0,
      cashRefunds: 0,
      cashExpenses: 0,
      expectedCashAtClose: 5000,
      totalBillsProcessed: 0,
      status: 'closed',
    };

    expect(computeCashRegisterBalance([], 'all', [])).toBe(0);
    expect(computeCashRegisterBalance([], 'loc_1', [zeroedShift, closedShift])).toBe(0);
    expect(computeCashRegisterBalance([], 'all', [zeroedShift, closedShift])).toBe(0);
  });
});

describe('3. 42-Column Product Form Governance & Layer Precedence', () => {
  it('maps 1-to-1 to all 42 CSV column headers across 6 form groups', () => {
    const defs = getInventoryFieldDefinitions(TEST_LOCATIONS);
    const csvKeys = getCsvHeaderKeysForVerification(TEST_LOCATIONS);
    const defKeys = defs.map((d) => d.key);

    expect(csvKeys.length).toBeGreaterThanOrEqual(42);
    expect(defKeys).toHaveLength(csvKeys.length);
    expect([...defKeys].sort()).toEqual([...csvKeys].sort());
  });

  it('enforces Role Access -> Visibility Settings -> Manual Form Toggles with Name always required', () => {
    const state = resolveEffectiveInventoryFields({
      locations: TEST_LOCATIONS,
      role: 'cashier',
      isSuperAdmin: false,
      canSeeCostPrice: false,
      roleInventoryFieldAccess: {
        cashier: {
          allowedGroups: { sourcing: false },
          deniedFields: { WholesalePrice: true },
        },
      },
      inventoryFieldVisibility: {
        hiddenFields: { DyeLotNumber: true, RollId: true },
      },
      formOverrides: {
        Name: false,          // Cannot hide required Name
        WholesalePrice: true, // Cannot override role denial
        DyeLotNumber: true,   // Permitted by role, operator wants it visible now
        GSM: false,           // Permitted by role, operator hides it in this form
      },
    });

    expect(state.Name.required).toBe(true);
    expect(state.Name.visibleInForm).toBe(true);

    // Role-denied CostPrice, WholesalePrice, and entire Sourcing group stay hidden even with override
    expect(state.CostPrice.permittedByRole).toBe(false);
    expect(state.CostPrice.visibleInForm).toBe(false);
    expect(state.WholesalePrice.permittedByRole).toBe(false);
    expect(state.WholesalePrice.visibleInForm).toBe(false);
    expect(state.SupplierName.permittedByRole).toBe(false);
    expect(state.SupplierName.visibleInForm).toBe(false);

    // Settings-hidden RollId remains hidden when no override provided
    expect(state.RollId.visibleInSettings).toBe(false);
    expect(state.RollId.visibleInForm).toBe(false);

    // Settings-hidden DyeLotNumber can be re-enabled by operator form override
    expect(state.DyeLotNumber.permittedByRole).toBe(true);
    expect(state.DyeLotNumber.visibleInForm).toBe(true);

    // Visible-in-settings GSM can be hidden via operator form override
    expect(state.GSM.visibleInSettings).toBe(true);
    expect(state.GSM.visibleInForm).toBe(false);
  });
});

describe('4. Multi-Price Color/Size Variants & POS Multi-Variety Scan Picker', () => {
  it('round-trips Color/Size variant priceOptions cleanly through CSV serialization & sanitization', () => {
    const opts = [
      { id: 'po_1', label: 'Counter Standard', retailPrice: 120, wholesalePrice: 95, costPrice: 60 },
      { id: 'po_2', label: 'Festive Promo', retailPrice: 99.5, wholesalePrice: 80, costPrice: 60 },
    ];
    const encoded = serializeColorSizeVariantPriceOptions(opts);
    const decoded = parseColorSizeVariantPriceOptions(encoded);
    expect(decoded).toHaveLength(2);
    expect(decoded[0].label).toBe('Counter Standard');
    expect(decoded[0].retailPrice).toBe(120);
    expect(decoded[1].label).toBe('Festive Promo');
    expect(decoded[1].retailPrice).toBe(99.5);

    const fabricWithPriceVariants = sanitizeFabricItem(
      {
        id: 'fab_mv_1',
        name: 'Silk Kurti',
        barcode: '890555111222',
        code: 'SK-01',
        unit: 'pieces',
        retailPrice: 120,
        wholesalePrice: 95,
        costPrice: 60,
        allowSingleBarcodeMultiVariant: true,
        variants: [
          {
            id: 'var_1',
            color: 'Crimson',
            colorHex: '#990022',
            size: 'XL',
            sku: 'SKU-XL',
            retailPrice: 120,
            priceOptions: opts,
            stockByLocation: { loc_1: 12 },
          },
        ],
      },
      TEST_LOCATIONS
    );

    expect(fabricWithPriceVariants.variants?.[0].priceOptions).toHaveLength(2);
    expect(fabricWithPriceVariants.variants?.[0].priceOptions?.[0].retailPrice).toBe(120);

    const exportedCsv = generateProductsCsvExport([fabricWithPriceVariants], TEST_LOCATIONS, []);
    const parsedCsv = parseCsvText(exportedCsv);
    expect(parsedCsv.rows).toHaveLength(1);
    const serializedCell = parsedCsv.rows[0].ColorSizeVariants;
    expect(serializedCell).toContain('Counter Standard=120.00~95.00~60.00');
    const pipeFields = serializedCell.split(':')[0].split('|');
    expect(pipeFields).toHaveLength(7);
    const reparsedOptions = parseColorSizeVariantPriceOptions(pipeFields[6]);
    expect(reparsedOptions).toHaveLength(2);
    expect(reparsedOptions[1].label).toBe('Festive Promo');
    expect(reparsedOptions[1].retailPrice).toBe(99.5);
  });

  it('finds all product varieties sharing a scanned barcode and triggers POS picker for multi-price variants', () => {
    const sharedBarcode = '890123456789';
    const items: FabricItem[] = [
      sanitizeFabricItem({
        id: 'fab_a',
        name: 'Bridal Silk - Classic Gold',
        barcode: sharedBarcode,
        code: 'BRS-GLD',
        retailPrice: 180,
        allowSingleBarcodeMultiVariant: true,
        variants: [
          {
            id: 'v1',
            color: 'Ruby Red',
            colorHex: '#B91C1C',
            size: '6 Yards',
            retailPrice: 180,
            priceOptions: [
              { id: 'p1', label: 'Showroom', retailPrice: 180 },
              { id: 'p2', label: 'VIP Bridal', retailPrice: 160 },
            ],
            stockByLocation: { loc_1: 10 },
          },
        ],
      }, TEST_LOCATIONS),
      sanitizeFabricItem({
        id: 'fab_b',
        name: 'Bridal Silk - Antique Zari',
        barcode: sharedBarcode,
        code: 'BRS-ZAR',
        retailPrice: 220,
      }, TEST_LOCATIONS),
      sanitizeFabricItem({
        id: 'fab_c',
        name: 'Unrelated Cotton',
        barcode: '890999999999',
        code: 'COT-01',
        retailPrice: 40,
      }, TEST_LOCATIONS),
    ];

    const matches = findExactBarcodeOrCodeMatches(items, sharedBarcode);
    expect(matches.map((m) => m.id)).toEqual(['fab_a', 'fab_b']);
    expect(doesFabricRequireScanPicker(items[0])).toBe(true);
    expect(doesFabricRequireScanPicker(items[1])).toBe(false);
  });
});
