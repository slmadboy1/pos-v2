import { describe, expect, it, vi } from 'vitest';
import {
  buildDefaultChartOfAccounts,
  buildDefaultFiscalPeriod,
} from '../erp/accountingEngine';
import {
  ErpLedgerContextSnapshot,
  orchestrateSaleErpEffects,
  orchestrateSaleVoidErpEffects,
  orchestrateTransferReceiptErpEffects,
  postGlBundleOrThrow,
} from '../erp/erpOrchestrator';
import {
  createOfflineQueueEnvelope,
  processTransactionalOfflineQueue,
} from '../erp/offlineSyncEngine';
import { FabricItem, SaleTransaction, StockBalance, StockTransferNote } from '../types';

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_silk_1',
    code: 'SLK-001',
    barcode: '8901234567890',
    name: 'Kanchipuram Pure Silk',
    category: 'Silk',
    weave: 'Jacquard',
    color: 'Crimson',
    colorHex: '#991b1b',
    widthInches: 44,
    gsm: 180,
    rollId: 'R-101',
    batchNumber: 'B-101',
    unit: 'meters',
    stockByLocation: { loc_main: 20 },
    costPrice: 500,
    retailPrice: 1000,
    wholesalePrice: 800,
    minWholesaleQty: 20,
    taxRatePercent: 5,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Pure Silk',
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<ErpLedgerContextSnapshot> = {}): ErpLedgerContextSnapshot {
  return {
    coa: buildDefaultChartOfAccounts(),
    fiscalPeriods: [buildDefaultFiscalPeriod('2026-11-15')],
    journalEntries: [],
    stockBalances: [
      {
        id: 'fab_silk_1__base__wh_loc_main_showroom',
        fabricId: 'fab_silk_1',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 20,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 20,
        avgUnitCost: 500,
        totalValuation: 10000,
        updatedAt: '2026-11-15T10:00:00.000Z',
      },
    ],
    stockMovements: [],
    fabrics: [makeFabric()],
    actorId: 'usr_mgr_1',
    actorName: 'Manager Kavi',
    actorRole: 'store_manager',
    ...overrides,
  };
}

function makeSale(overrides: Partial<SaleTransaction> = {}): SaleTransaction {
  const fab = makeFabric();
  return {
    id: 'sale_1001',
    invoiceNumber: 'INV-2026-1001',
    locationId: 'loc_main',
    customerId: 'cust_1',
    customerName: 'Nadia Perera',
    customerPhone: '0771234567',
    date: '2026-11-15T11:00:00.000Z',
    items: [
      {
        fabric: fab,
        quantity: 4,
        unitPrice: 1000,
        discountPercent: 0,
        taxRatePercent: 5,
      },
    ],
    subtotal: 4000,
    discountTotal: 0,
    taxTotal: 200,
    taxBreakdown: [{ taxRate: 5, taxableAmount: 4000, taxAmount: 200 }],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 40,
    grandTotal: 4200,
    payments: {
      cash: 4200,
      card: 0,
      cheque: 0,
      creditHandExchange: 0,
      upiOnline: 0,
    },
    paymentStatus: 'paid',
    cashierName: 'Amara',
    idempotencyKey: 'idem_sale_1001',
    ...overrides,
  };
}

describe('ERP Concurrency, Idempotency & Fail-Closed Error Guarantees', () => {
  describe('1. Idempotent Retries & Offline Queue Deduplication', () => {
    it('processes offline action once and deduplicates repeat retries / simultaneous queue submissions', async () => {
      const fab = makeFabric();
      const sale = makeSale();
      const item1 = createOfflineQueueEnvelope({
        actionType: 'sale',
        referenceId: sale.invoiceNumber,
        payload: sale,
        idempotencyKey: 'idem_pos_terminal_a_1001',
      });
      // Simultaneous duplicate from a retry with the exact same idempotencyKey
      const item2 = createOfflineQueueEnvelope({
        actionType: 'sale',
        referenceId: sale.invoiceNumber,
        payload: sale,
        idempotencyKey: 'idem_pos_terminal_a_1001',
      });

      const snapshot = makeSnapshot({ fabrics: [fab] });
      const saleHandler = vi.fn(async (payload: SaleTransaction) => {
        const delta = orchestrateSaleErpEffects(snapshot, payload, { allowNegativeStock: false });
        // Update snapshot state like a real authoritative backend transaction
        snapshot.stockBalances = delta.newBalances;
        snapshot.stockMovements.push(...delta.newMovements);
        snapshot.journalEntries.push(...delta.newJournalEntries);
        return { success: true, status: 'applied' as const, resultDocId: payload.id };
      });

      const firstPass = await processTransactionalOfflineQueue({
        queue: [item1, item2],
        existingIdempotencyRecords: [],
        handlers: { sale: saleHandler },
      });

      expect(saleHandler).toHaveBeenCalledTimes(1);
      expect(firstPass.appliedCount).toBe(1);
      expect(firstPass.duplicateCount).toBe(1);
      expect(firstPass.updatedQueue.length).toBe(0);
      expect(snapshot.stockBalances[0].onHandQty).toBe(16);
      expect(snapshot.journalEntries.length).toBe(1);

      // Re-submitting the same queue with existingIdempotencyRecords ignores cleanly without touching handler
      const secondPass = await processTransactionalOfflineQueue({
        queue: [item1],
        existingIdempotencyRecords: firstPass.newIdempotencyRecords,
        handlers: { sale: saleHandler },
      });
      expect(saleHandler).toHaveBeenCalledTimes(1);
      expect(secondPass.duplicateCount).toBe(1);
      expect(snapshot.stockBalances[0].onHandQty).toBe(16);
    });

    it('records conflict status permanently instead of retrying and marks failed after maxRetries', async () => {
      const conflictItem = createOfflineQueueEnvelope({
        actionType: 'sale',
        referenceId: 'INV-CONFLICT',
        payload: makeSale({ id: 'sale_c1', invoiceNumber: 'INV-CONFLICT' }),
        idempotencyKey: 'idem_conflict_1',
      });
      const failItem = createOfflineQueueEnvelope({
        actionType: 'sale',
        referenceId: 'INV-FAIL',
        payload: makeSale({ id: 'sale_f1', invoiceNumber: 'INV-FAIL' }),
        idempotencyKey: 'idem_fail_1',
      });
      failItem.retries = 4;

      const res = await processTransactionalOfflineQueue({
        queue: [conflictItem, failItem],
        existingIdempotencyRecords: [],
        maxRetries: 5,
        handlers: {
          sale: async (payload) => {
            if (payload.id === 'sale_c1') {
              return {
                success: false,
                status: 'conflict',
                conflictReason: 'INSUFFICIENT_AVAILABLE_STOCK at terminal sync',
              };
            }
            throw new Error('503 Service Unavailable');
          },
        },
      });

      expect(res.conflictCount).toBe(1);
      expect(res.failedCount).toBe(1);
      const qConflict = res.updatedQueue.find((i) => i.idempotencyKey === 'idem_conflict_1');
      const qFail = res.updatedQueue.find((i) => i.idempotencyKey === 'idem_fail_1');
      expect(qConflict?.status).toBe('conflict');
      expect(qFail?.status).toBe('failed');
      expect(qFail?.retries).toBe(5);
    });
  });

  describe('2. Fail-Closed Guarantees (Negative Stock, Missing Balance, Closed Period, Incomplete Transit)', () => {
    it('blocks sale atomically when requested qty exceeds available stock without manager override', () => {
      const snapshot = makeSnapshot(); // availableQty = 20
      const oversellSale = makeSale({
        items: [
          {
            fabric: makeFabric(),
            quantity: 25,
            unitPrice: 1000,
            discountPercent: 0,
            taxRatePercent: 5,
          },
        ],
        subtotal: 25000,
        taxTotal: 1250,
        grandTotal: 26250,
        payments: { cash: 26250, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
      });

      expect(() =>
        orchestrateSaleErpEffects(snapshot, oversellSale, { allowNegativeStock: false })
      ).toThrow(/INSUFFICIENT_AVAILABLE_STOCK/);

      // Snapshot balances and journal entries remain untouched
      expect(snapshot.stockBalances[0].onHandQty).toBe(20);
      expect(snapshot.journalEntries.length).toBe(0);
    });

    it('blocks outbound sale of uninitialized SKU once ERP stockBalances ledger is active', () => {
      const snapshot = makeSnapshot(); // Has fab_silk_1 balance initialized
      const unknownFab = makeFabric({ id: 'fab_uninit_99', name: 'Uninitialized Linen' });
      const sale = makeSale({
        id: 'sale_uninit',
        items: [{ fabric: unknownFab, quantity: 2, unitPrice: 500, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 1000,
        taxTotal: 0,
        grandTotal: 1000,
        payments: { cash: 1000, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
      });

      expect(() =>
        orchestrateSaleErpEffects(snapshot, sale, { allowNegativeStock: false, strictMissingBalance: true })
      ).toThrow(/MISSING_STOCK_BALANCE/);
    });

    it('rejects GL posting into a closed fiscal period and rejects unbalanced journals loudly', () => {
      const closedPeriod = { ...buildDefaultFiscalPeriod('2026-11-15'), status: 'closed' as const };
      const snapshot = makeSnapshot({ fiscalPeriods: [closedPeriod] });

      expect(() =>
        orchestrateSaleErpEffects(snapshot, makeSale(), { allowNegativeStock: false })
      ).toThrow(/closed/i);

      expect(() =>
        postGlBundleOrThrow(makeSnapshot(), {
          postingDate: '2026-11-15',
          locationId: 'loc_main',
          sourceModule: 'manual_journal',
          sourceDocumentId: 'mj_bad',
          description: 'Unbalanced entry',
          idempotencyKey: 'idem_mj_bad',
          createdBy: 'Accountant',
          lines: [
            { controlType: 'cash', debit: 1000, locationId: 'loc_main' },
            { controlType: 'sales_revenue', credit: 900, locationId: 'loc_main' },
          ],
        })
      ).toThrow(/Double-entry balance error/);
    });

    it('blocks transfer receipt when origin in-transit balance has not been dispatched', () => {
      const snapshot = makeSnapshot(); // inTransitQty = 0
      const stn: StockTransferNote = {
        id: 'stn_1',
        stnNumber: 'STN-001',
        fromLocationId: 'loc_main',
        fromLocationName: 'Main',
        toLocationId: 'loc_branch_2',
        toLocationName: 'Branch 2',
        status: 'on_the_way',
        items: [
          {
            fabricId: 'fab_silk_1',
            fabricName: 'Kanchipuram Pure Silk',
            fabricCode: 'SLK-001',
            metersToTransfer: 5,
            unitCostPrice: 500,
          },
        ],
        totalMeters: 5,
        dispatchedBy: 'Manager',
        dispatchDate: '2026-11-15',
        timeline: [],
      };

      expect(() => orchestrateTransferReceiptErpEffects(snapshot, stn)).toThrow(
        /Insufficient in-transit quantity/i
      );
    });
  });

  describe('3. Sale Void Reversal & Double-Void Prevention', () => {
    it('voids a posted sale atomically by restocking qty, posting exact reversing GL, and blocking re-void', () => {
      const snapshot = makeSnapshot();
      const sale = makeSale();
      const saleDelta = orchestrateSaleErpEffects(snapshot, sale, { allowNegativeStock: false });
      const postedBalances: StockBalance[] = saleDelta.newBalances;
      expect(postedBalances[0].onHandQty).toBe(16);

      const voidSnap = makeSnapshot({
        stockBalances: postedBalances,
        stockMovements: saleDelta.newMovements,
        journalEntries: saleDelta.newJournalEntries,
      });

      const voidRes = orchestrateSaleVoidErpEffects(
        voidSnap,
        saleDelta.updatedSale,
        'Customer cancelled immediately after billing'
      );

      expect(voidRes.voidedSale.status).toBe('VOIDED');
      expect(voidRes.voidedSale.paymentStatus).toBe('VOIDED');
      expect(voidRes.voidedSale.voidReason).toContain('Customer cancelled');
      expect(voidRes.newBalances[0].onHandQty).toBe(20);
      expect(voidRes.newJournalEntries.length).toBe(1);
      expect(voidRes.newJournalEntries[0].sourceModule).toBe('sale_void');
      expect(voidRes.newJournalEntries[0].totalDebit).toBe(voidRes.newJournalEntries[0].totalCredit);
      expect(voidRes.newAuditEvents[0].action).toBe('SALE_VOIDED');

      // Re-voiding or short void reason must throw
      expect(() =>
        orchestrateSaleVoidErpEffects(voidSnap, voidRes.voidedSale, 'Duplicate attempt')
      ).toThrow(/ALREADY_VOIDED/);
      expect(() =>
        orchestrateSaleVoidErpEffects(voidSnap, saleDelta.updatedSale, 'x')
      ).toThrow(/VALIDATION_FAILED/);
    });
  });
});
