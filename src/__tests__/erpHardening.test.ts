import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildDefaultChartOfAccounts,
  buildDefaultFiscalPeriod,
  postBalancedJournalEntry,
} from '../erp/accountingEngine';
import {
  applyStockMovement,
  makeStockBalanceId,
} from '../erp/stockLedgerEngine';
import {
  postGlBundleOrThrow,
  orchestrateSaleErpEffects,
  orchestrateTransferDispatchErpEffects,
  orchestrateTransferReceiptErpEffects,
  ErpLedgerContextSnapshot,
} from '../erp/erpOrchestrator';
import { verifyErpMigrationIntegrity } from '../erp/migrationBackfillEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import { setActiveDatabaseProvider } from '../lib/databaseRouter';
import { dispatchMySqlMutation } from '../lib/mysqlAdapter';
import { sanitizeStaffForCloud } from '../lib/firebase';
import {
  loadCachedPrivateCredentials,
  migrateAndStripLegacyStaffCredentials,
  PRIVATE_CREDENTIALS_CACHE_KEY,
  verifySecretAgainstPrivateRecord,
} from '../services/authSessionService';
import {
  FabricItem,
  SaleTransaction,
  StaffUser,
  StockBalance,
  StockMovement,
  StockTransferNote,
} from '../types';

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_hard_01',
    code: 'SILK-H01',
    barcode: '8909990001',
    name: 'Hardening Test Silk',
    category: 'Silk',
    weave: 'Plain',
    color: 'Ivory',
    colorHex: '#fffff0',
    widthInches: 44,
    gsm: 160,
    rollId: 'R-01',
    batchNumber: 'B-01',
    unit: 'meters',
    sourceType: 'supplier',
    costPrice: 200,
    wholesalePrice: 350,
    retailPrice: 500,
    minWholesaleQty: 5,
    taxRatePercent: 0,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Test fabric',
    stockByLocation: { loc_main: 10, loc_branch2: 0 },
    minStockAlert: 2,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<ErpLedgerContextSnapshot> = {}): ErpLedgerContextSnapshot {
  const fab = makeFabric();
  const whMain = getDefaultWarehouseId('loc_main', 'showroom');
  const seedBalance: StockBalance = {
    id: makeStockBalanceId(fab.id, 'base', whMain),
    fabricId: fab.id,
    variantId: 'base',
    branchId: 'loc_main',
    warehouseLocationId: whMain,
    onHandQty: 10,
    reservedQty: 0,
    inTransitQty: 0,
    availableQty: 10,
    avgUnitCost: 200,
    totalValuation: 2000,
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  return {
    coa: buildDefaultChartOfAccounts(),
    fiscalPeriods: [buildDefaultFiscalPeriod('2026-03-10')],
    journalEntries: [],
    stockBalances: [seedBalance],
    stockMovements: [],
    fabrics: [fab],
    actorId: 'usr_admin',
    actorName: 'Admin',
    actorRole: 'super_admin',
    ...overrides,
  };
}

function makeSale(overrides: Partial<SaleTransaction> = {}): SaleTransaction {
  const fab = makeFabric();
  return {
    id: 'sale_hard_01',
    invoiceNumber: 'INV-HARD-01',
    date: '2026-03-10 10:00:00',
    locationId: 'loc_main',
    cashierId: 'usr_admin',
    cashierName: 'Admin',
    customerName: 'Walk-in',
    customerPhone: '',
    items: [
      {
        fabric: fab,
        quantity: 4,
        unitPrice: 500,
        discountPercent: 0,
        taxRatePercent: 0,
      },
    ],
    subtotal: 2000,
    discountTotal: 0,
    taxTotal: 0,
    taxBreakdown: [],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 0,
    grandTotal: 2000,
    payments: { cash: 2000, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
    paymentStatus: 'paid',
    ...overrides,
  };
}

describe('ERP Hardening & Transactional Integrity Verification', () => {
  beforeEach(() => {
    setActiveDatabaseProvider('firestore');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setActiveDatabaseProvider('firestore');
  });

  describe('1. GL Posting Never Silently Falls Back', () => {
    it('throws loudly on unbalanced journal lines', () => {
      const snap = makeSnapshot();
      expect(() =>
        postGlBundleOrThrow(snap, {
          postingDate: '2026-03-10',
          sourceModule: 'manual_journal',
          sourceDocumentId: 'je_unbal_1',
          sourceReference: 'UNBAL-1',
          idempotencyKey: 'idem_unbal_1',
          description: 'Unbalanced entry',
          locationId: 'loc_main',
          createdBy: 'Admin',
          lines: [
            { controlType: 'cash', debit: 100, memo: 'DR Cash' },
            { controlType: 'sales_revenue', credit: 90, memo: 'CR Revenue mismatch' },
          ],
        })
      ).toThrow();
    });

    it('throws loudly when posting into a closed fiscal period', () => {
      const closedPeriod = { ...buildDefaultFiscalPeriod('2026-03-10'), status: 'closed' as const };
      const snap = makeSnapshot({ fiscalPeriods: [closedPeriod] });
      expect(() =>
        postGlBundleOrThrow(snap, {
          postingDate: '2026-03-10',
          sourceModule: 'manual_journal',
          sourceDocumentId: 'je_closed_1',
          sourceReference: 'CLOSED-1',
          idempotencyKey: 'idem_closed_1',
          description: 'Closed period test',
          locationId: 'loc_main',
          createdBy: 'Admin',
          lines: [
            { controlType: 'cash', debit: 100, memo: 'DR Cash' },
            { controlType: 'sales_revenue', credit: 100, memo: 'CR Revenue' },
          ],
        })
      ).toThrow(/closed/i);
    });

    it('throws loudly when required Chart of Accounts control account is missing', () => {
      const snap = makeSnapshot({
        coa: buildDefaultChartOfAccounts().filter((a) => a.controlType !== 'inventory'),
      });
      expect(() =>
        postGlBundleOrThrow(snap, {
          postingDate: '2026-03-10',
          sourceModule: 'manual_journal',
          sourceDocumentId: 'je_missing_coa',
          sourceReference: 'COA-1',
          idempotencyKey: 'idem_missing_coa',
          description: 'Missing COA test',
          locationId: 'loc_main',
          createdBy: 'Admin',
          lines: [
            { controlType: 'inventory', debit: 100, memo: 'DR Inv' },
            { controlType: 'cash', credit: 100, memo: 'CR Cash' },
          ],
        })
      ).toThrow();
    });
  });

  describe('2. Strict Negative Stock Policy Enforcement', () => {
    it('blocks outbound stock movement exceeding available stock by default', () => {
      const snap = makeSnapshot();
      expect(() =>
        applyStockMovement(snap.stockBalances, snap.stockMovements, {
          fabricId: 'fab_hard_01',
          variantId: 'base',
          branchId: 'loc_main',
          deltaQty: -25,
          movementType: 'sale',
          referenceDocType: 'sale',
          referenceDocId: 's_neg_1',
          referenceNumber: 'INV-NEG-1',
          actorId: 'usr_admin',
          actorName: 'Admin',
          idempotencyKey: 'neg_block_1',
        })
      ).toThrow(/Insufficient available stock/i);
    });

    it('blocks POS sale orchestration when allowNegativeStock is false and permits when true', () => {
      const snap = makeSnapshot();
      const oversellSale = makeSale({
        id: 'sale_over_01',
        invoiceNumber: 'INV-OVER-01',
        items: [
          {
            fabric: makeFabric(),
            quantity: 15,
            unitPrice: 500,
            discountPercent: 0,
            taxRatePercent: 0,
          },
        ],
        subtotal: 7500,
        grandTotal: 7500,
        payments: { cash: 7500, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
      });

      expect(() =>
        orchestrateSaleErpEffects(snap, oversellSale, { allowNegativeStock: false })
      ).toThrow(/Insufficient available stock/i);

      const permitted = orchestrateSaleErpEffects(snap, oversellSale, { allowNegativeStock: true });
      expect(permitted.newBalances[0].onHandQty).toBe(-5);
    });
  });

  describe('3. Authoritative MySQL Transaction Status (Online Errors vs Offline Queue)', () => {
    it('blocks generic dispatchMySqlMutation on atomic ERP tables like sales immediately', async () => {
      setActiveDatabaseProvider('mysql');
      const res = await dispatchMySqlMutation('sales', 'INSERT', { id: 's1' });
      expect(res.success).toBe(false);
      expect(res.error).toContain('MUTATION_VIA_ATOMIC_ERP_ONLY');
    });

    it('fails loudly on HTTP 4xx/5xx when online instead of buffering or returning success', async () => {
      setActiveDatabaseProvider('mysql');
      vi.stubGlobal('navigator', { onLine: true });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ success: false, error: 'Validation rejected by server' }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );

      const res = await dispatchMySqlMutation('customers', 'INSERT', { id: 'c1', name: 'Walk-in' });
      expect(res.success).toBe(false);
      expect(res.error).toContain('Validation rejected by server');
      vi.unstubAllGlobals();
    });

    it('fails loudly on network exception when browser reports online', async () => {
      setActiveDatabaseProvider('mysql');
      vi.stubGlobal('navigator', { onLine: true });
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));

      const res = await dispatchMySqlMutation('customers', 'INSERT', { id: 'c2', name: 'Walk-in' });
      expect(res.success).toBe(false);
      expect(res.error).toContain('ECONNREFUSED');
      vi.unstubAllGlobals();
    });

    it('buffers non-atomic catalog/customer mutation into localStorage only when browser is genuinely offline', async () => {
      setActiveDatabaseProvider('mysql');
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      });
      vi.stubGlobal('navigator', { onLine: false });
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network offline')));

      const res = await dispatchMySqlMutation('customers', 'INSERT', { id: 'c_off_1', name: 'Offline Cust' });
      expect(res.success).toBe(true);
      const buffered = JSON.parse(store.get('textile_mysql_buffer_customers') || '[]');
      expect(buffered).toHaveLength(1);
      expect(buffered[0].data.id).toBe('c_off_1');
      vi.unstubAllGlobals();
    });
  });

  describe('4. Atomic Transfer In-Transit Accounting & Double-Receipt Guard', () => {
    const makeStn = (overrides: Partial<StockTransferNote> = {}): StockTransferNote => ({
      id: 'stn_hard_01',
      stnNumber: 'STN-HARD-01',
      dispatchDate: '2026-03-10',
      fromLocationId: 'loc_main',
      fromLocationName: 'Main Store',
      toLocationId: 'loc_branch2',
      toLocationName: 'Branch 2',
      status: 'on_the_way',
      dispatchedByStaffName: 'Admin',
      items: [
        {
          id: 'sti_1',
          fabricId: 'fab_hard_01',
          fabricName: 'Hardening Test Silk',
          fabricCode: 'SILK-H01',
          metersToTransfer: 6,
          metersTransferred: 6,
        },
      ],
      totalMeters: 6,
      totalRolls: 1,
      ...overrides,
    });

    it('debits GL 1210 and credits GL 1200 on dispatch, and restores exact AVCO cost + shortage on receipt', () => {
      const snap = makeSnapshot();
      const stn = makeStn();

      const dispatchDelta = orchestrateTransferDispatchErpEffects(snap, stn);
      expect(dispatchDelta.updatedStn.inTransitDispatched).toBe(true);
      expect(dispatchDelta.updatedStn.inTransitTotalCost).toBe(1200);
      expect(dispatchDelta.newBalances[0].onHandQty).toBe(4);
      expect(dispatchDelta.newBalances[0].inTransitQty).toBe(6);

      const transitDebit = dispatchDelta.newJournalLines.find((l) => l.accountCode === '1210')?.debit || 0;
      const invCredit = dispatchDelta.newJournalLines.find((l) => l.accountCode === '1200')?.credit || 0;
      expect(transitDebit).toBe(1200);
      expect(invCredit).toBe(1200);

      // Apply dispatch delta to snapshot, then receive 5m out of 6m (1m shortage loss = 200)
      const postDispatchSnap: ErpLedgerContextSnapshot = {
        ...snap,
        stockBalances: dispatchDelta.newBalances,
        stockMovements: dispatchDelta.newMovements,
        journalEntries: [...snap.journalEntries, ...dispatchDelta.newJournalEntries],
      };

      const receiptDelta = orchestrateTransferReceiptErpEffects(
        postDispatchSnap,
        dispatchDelta.updatedStn,
        [{ fabricId: 'fab_hard_01', metersReceived: 5 }]
      );

      expect(receiptDelta.updatedStn.status).toBe('confirmed_received');
      const originBal = receiptDelta.newBalances.find((b) => b.branchId === 'loc_main');
      const destBal = receiptDelta.newBalances.find((b) => b.branchId === 'loc_branch2');
      expect(originBal?.inTransitQty).toBe(0);
      expect(destBal?.onHandQty).toBe(5);
      expect(destBal?.avgUnitCost).toBe(200);
      expect(destBal?.totalValuation).toBe(1000);

      const destInvDr = receiptDelta.newJournalLines.find((l) => l.accountCode === '1200')?.debit || 0;
      const lossDr = receiptDelta.newJournalLines.find((l) => l.accountCode === '5100')?.debit || 0;
      const transitCr = receiptDelta.newJournalLines.find((l) => l.accountCode === '1210')?.credit || 0;
      expect(destInvDr).toBe(1000);
      expect(lossDr).toBe(200);
      expect(transitCr).toBe(1200);

      // Reject double receipt
      expect(() =>
        orchestrateTransferReceiptErpEffects(
          {
            ...postDispatchSnap,
            stockBalances: receiptDelta.newBalances,
            stockMovements: receiptDelta.newMovements,
          },
          receiptDelta.updatedStn
        )
      ).toThrow(/already been received/i);
    });

    it('rejects receipt if in-transit dispatch was never completed', () => {
      const snap = makeSnapshot();
      const undispatchedStn = makeStn();
      expect(() => orchestrateTransferReceiptErpEffects(snap, undispatchedStn)).toThrow(
        /Insufficient in-transit quantity/i
      );
    });
  });

  describe('5. Credential Stripping & Salted SHA-256 Verification', () => {
    it('strips all plaintext secrets and salts hashes into staffCredentialsPrivate cache', async () => {
      const store = new Map<string, string>();
      setActiveDatabaseProvider('sqlite');
      try {
        vi.stubGlobal('window', {
          localStorage: {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => store.set(k, v),
            removeItem: (k: string) => store.delete(k),
          },
        });
        vi.stubGlobal('localStorage', (globalThis as any).window.localStorage);

        const legacyUser: StaffUser = {
          id: 'usr_cashier_1',
          name: 'Cashier One',
          username: 'cashier1',
          password: 'StrongPassword#1',
          pin: '4321',
          role: 'cashier',
          assignedLocationId: 'loc_main',
          active: true,
          createdAt: '2026-01-01',
        };

        const stripped = await migrateAndStripLegacyStaffCredentials([legacyUser]);
        expect(stripped[0].password).toBeUndefined();
        expect(stripped[0].pin).toBeUndefined();
        expect(stripped[0].passwordHash).toBeUndefined();
        expect(stripped[0].pinHash).toBeUndefined();
        expect(stripped[0].credentialSalt).toBeUndefined();

        const cloudSafe = sanitizeStaffForCloud(legacyUser);
        expect(cloudSafe.password).toBeUndefined();
        expect(cloudSafe.pin).toBeUndefined();

        const privCache = loadCachedPrivateCredentials();
        const rec = privCache['usr_cashier_1'];
        expect(rec).toBeDefined();
        expect(rec.credentialSalt).toBeTruthy();
        expect(rec.passwordHash).toBeTruthy();
        expect(rec.pinHash).toBeTruthy();
        expect(store.get(PRIVATE_CREDENTIALS_CACHE_KEY)).not.toContain('StrongPassword#1');
        expect(store.get(PRIVATE_CREDENTIALS_CACHE_KEY)).not.toContain('"pin"');
        expect(store.get(PRIVATE_CREDENTIALS_CACHE_KEY)).not.toContain('"password"');
        expect((rec as any).pin).toBeUndefined();
        expect((rec as any).password).toBeUndefined();

        expect(await verifySecretAgainstPrivateRecord('StrongPassword#1', rec)).toBe(true);
        expect(await verifySecretAgainstPrivateRecord('4321', rec)).toBe(true);
        expect(await verifySecretAgainstPrivateRecord('wrong_secret', rec)).toBe(false);
      } finally {
        setActiveDatabaseProvider('firestore');
        vi.unstubAllGlobals();
      }
    });
  });

  describe('6. Migration & Backfill Integrity Verification', () => {
    it('passes verification on balanced GL and reconciled stock/subledgers, and catches drift', () => {
      const coa = buildDefaultChartOfAccounts();
      const period = buildDefaultFiscalPeriod('2026-01-01');
      const whMain = getDefaultWarehouseId('loc_main', 'showroom');

      const openMove = applyStockMovement([], [], {
        fabricId: 'fab_hard_01',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: whMain,
        deltaQty: 10,
        movementType: 'opening_stock',
        unitCost: 200,
        referenceDocType: 'opening',
        referenceDocId: 'open_1',
        referenceNumber: 'OPEN-1',
        actorId: 'usr_admin',
        actorName: 'Admin',
        idempotencyKey: 'open_fab_hard_01',
      }, 200);

      const openJe = postBalancedJournalEntry({
        coa,
        fiscalPeriods: [period],
        existingEntries: [],
        input: {
          postingDate: '2026-01-01',
          sourceModule: 'opening_balance',
          sourceDocumentId: 'open_1',
          sourceReference: 'OPEN-1',
          idempotencyKey: 'idem_open_1',
          description: 'Opening Inventory & Equity',
          locationId: 'loc_main',
          createdBy: 'Admin',
          lines: [
            { controlType: 'inventory', debit: 2000, memo: 'Opening Inventory' },
            { controlType: 'retained_earnings', credit: 2000, memo: 'Opening Equity' },
          ],
        },
      });

      const cleanReport = verifyErpMigrationIntegrity({
        chartOfAccounts: coa,
        journalEntries: [openJe.entry],
        journalLines: openJe.lines,
        stockBalances: [openMove.updatedBalance],
        stockMovements: [openMove.movement],
        creditAccounts: [],
        suppliers: [],
        syncIdempotencyKeys: [],
      });

      expect(cleanReport.isValid).toBe(true);
      expect(cleanReport.errors).toHaveLength(0);

      // Inject AR divergence and stock drift
      const driftedReport = verifyErpMigrationIntegrity({
        chartOfAccounts: coa,
        journalEntries: [openJe.entry],
        journalLines: openJe.lines,
        stockBalances: [{ ...openMove.updatedBalance, onHandQty: 99, totalValuation: 19800 }],
        stockMovements: [openMove.movement],
        creditAccounts: [
          {
            customerId: 'cust_1',
            customerName: 'Drift Customer',
            customerPhone: '077',
            creditLimit: 5000,
            creditPeriodDays: 30,
            totalCreditSales: 500,
            totalPaymentsReceived: 0,
            outstandingBalance: 500,
            isBlocked: false,
          },
        ],
        suppliers: [],
        syncIdempotencyKeys: [],
      });

      expect(driftedReport.isValid).toBe(false);
      expect(driftedReport.unreconciledSkus).toHaveLength(1);
      expect(driftedReport.errors.some((e) => e.includes('GL 1200'))).toBe(true);
      expect(driftedReport.errors.some((e) => e.includes('GL 1100'))).toBe(true);
    });
  });
});
