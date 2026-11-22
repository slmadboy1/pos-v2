import { describe, it, expect } from 'vitest';
import type { ActivityLog, FabricItem, Supplier } from '../types';
import {
  createEmptyTombstoneState,
  markDeletedIds,
  unmarkDeletedIds,
  clearPendingCloudDeletes,
  getDeletedIdSet,
  filterOutDeletedItems,
  extractDeletedEntityIdsFromLogs,
  reconcileCollectionWithRemote,
} from '../utils/deletionTombstones';
import { mergeAndDedupeFabrics } from '../utils/productInventoryUtils';

function makeFabric(id: string, name = 'Cotton Poplin'): FabricItem {
  return {
    id,
    code: `SKU-${id}`,
    barcode: `BAR-${id}`,
    name,
    category: 'Cotton',
    weave: 'Plain',
    color: 'White',
    colorHex: '#ffffff',
    widthInches: 44,
    gsm: 120,
    rollId: `R-${id}`,
    batchNumber: `B-${id}`,
    unit: 'meters',
    costPrice: 100,
    wholesalePrice: 150,
    retailPrice: 200,
    minWholesaleQty: 5,
    taxRatePercent: 0,
    hsnCode: '5208',
    featuredImage: '',
    description: '',
    stockByLocation: { loc_main: 20 },
  };
}

function makeSupplier(id: string, name = 'Royal Mills'): Supplier {
  return {
    id,
    name,
    companyName: `${name} Pvt Ltd`,
    contactPerson: 'Ali',
    phone: '0771234567',
    email: 'vendor@example.com',
    city: 'Colombo',
    address: '123 Market Rd',
    category: 'Wholesaler',
    totalPurchases: 0,
    paidAmount: 0,
    outstandingPayable: 0,
  };
}

describe('Deletion tombstones & anti-resurrection sync', () => {
  it('never resurrects a locally deleted product or vendor even if Firestore still returns it before retry succeeds', () => {
    let state = createEmptyTombstoneState();
    const fab1 = makeFabric('fab_1', 'Linen Breeze');
    const fab2 = makeFabric('fab_2', 'Silk Organza');
    const sup1 = makeSupplier('sup_1', 'Silk House');
    const sup2 = makeSupplier('sup_2', 'Loom Masters');

    // User deletes fab_1 and sup_1 (queued in pendingCloudDeletes)
    state = markDeletedIds(state, 'fabrics', [{ id: 'fab_1' }], true);
    state = markDeletedIds(state, 'suppliers', [{ id: 'sup_1', supplierName: 'Silk House' }], true);

    // Simulate reload where Firestore still returns fab_1 & sup_1 (e.g., batch/offline delete failed earlier)
    const fabRes = reconcileCollectionWithRemote({
      entity: 'fabrics',
      remoteItems: [fab1, fab2],
      localItems: [fab2],
      tombstoneState: state,
    });
    expect(fabRes.mergedItems.map((f) => f.id)).toEqual(['fab_2']);
    expect(fabRes.itemsToUploadToRemote).toEqual([]);

    const supRes = reconcileCollectionWithRemote({
      entity: 'suppliers',
      remoteItems: [sup1, sup2],
      localItems: [sup2],
      tombstoneState: fabRes.nextTombstoneState,
    });
    expect(supRes.mergedItems.map((s) => s.id)).toEqual(['sup_2']);
    expect(supRes.itemsToUploadToRemote).toEqual([]);

    // Once retry succeeds, pendingCloudDeletes clears while deletedIds stays active
    const cleared = clearPendingCloudDeletes(supRes.nextTombstoneState, 'suppliers', ['sup_1']);
    expect(cleared.pendingCloudDeletes.suppliers['sup_1']).toBeUndefined();
    expect(getDeletedIdSet(cleared, 'suppliers').has('sup_1')).toBe(true);
  });

  it('detects remote deletions from previously synced cloud IDs and removes them locally instead of re-uploading', () => {
    const sup1 = makeSupplier('sup_10', 'Alpha Traders');
    const sup2 = makeSupplier('sup_20', 'Beta Textiles');

    // Initial sync sees both suppliers in Cloud Firestore
    const sync1 = reconcileCollectionWithRemote({
      entity: 'suppliers',
      remoteItems: [sup1, sup2],
      localItems: [sup1, sup2],
      tombstoneState: createEmptyTombstoneState(),
    });
    expect(sync1.nextTombstoneState.hasSyncedCloud.suppliers).toBe(true);
    expect(sync1.nextTombstoneState.lastKnownCloudIds.suppliers).toEqual(['sup_10', 'sup_20']);

    // Another device or Firebase Console deletes ALL suppliers (remote = [])
    // Local cache still holds sup_10 and sup_20!
    const sync2 = reconcileCollectionWithRemote({
      entity: 'suppliers',
      remoteItems: [],
      localItems: [sup1, sup2],
      tombstoneState: sync1.nextTombstoneState,
    });

    expect(sync2.mergedItems).toEqual([]);
    expect(sync2.itemsToUploadToRemote).toEqual([]);
    expect(sync2.newlyDetectedRemoteDeletedIds).toEqual(['sup_10', 'sup_20']);
    expect(getDeletedIdSet(sync2.nextTombstoneState, 'suppliers').has('sup_10')).toBe(true);
    expect(getDeletedIdSet(sync2.nextTombstoneState, 'suppliers').has('sup_20')).toBe(true);
  });

  it('still recovers offline-created or interrupted bulk CSV items while excluding tombstoned items', () => {
    let state = createEmptyTombstoneState();
    const remoteSold = [makeFabric('fab_csv_1')];
    state = markDeletedIds(state, 'fabrics', [{ id: 'fab_csv_2' }], true);

    const localItems = [makeFabric('fab_csv_1'), makeFabric('fab_csv_2'), makeFabric('fab_csv_3')];

    const res = reconcileCollectionWithRemote({
      entity: 'fabrics',
      remoteItems: remoteSold,
      localItems,
      tombstoneState: state,
    });

    expect(res.mergedItems.map((f) => f.id)).toEqual(['fab_csv_1', 'fab_csv_3']);
    expect(res.itemsToUploadToRemote.map((f) => f.id)).toEqual(['fab_csv_3']);

    // Verify mergeAndDedupeFabrics respects excludedIds parameter
    const excluded = getDeletedIdSet(state, 'fabrics');
    const merged = mergeAndDedupeFabrics(remoteSold, localItems, excluded);
    expect(merged.merged.map((f) => f.id)).toEqual(['fab_csv_1', 'fab_csv_3']);
    expect(merged.missingInRemote.map((f) => f.id)).toEqual(['fab_csv_3']);
  });

  it('extracts deleted vendor and fabric IDs from Firestore activity logs to suppress stale browser caches on first load', () => {
    const logs: ActivityLog[] = [
      {
        id: 'log_1',
        timestamp: '2026-11-20T10:00:00.000Z',
        operatorId: 'usr_1',
        operatorName: 'Admin',
        locationId: 'loc_main',
        actionType: 'supplier_created',
        summary: 'Created Vendor A',
        referenceId: 'sup_stale_1',
      },
      {
        id: 'log_2',
        timestamp: '2026-11-21T12:00:00.000Z',
        operatorId: 'usr_1',
        operatorName: 'Admin',
        locationId: 'loc_main',
        actionType: 'supplier_deleted',
        summary: 'Deleted Vendor A',
        referenceId: 'sup_stale_1',
        isDeletedAction: true,
      },
      {
        id: 'log_3',
        timestamp: '2026-11-21T13:00:00.000Z',
        operatorId: 'usr_1',
        operatorName: 'Admin',
        locationId: 'loc_main',
        actionType: 'inventory_deleted',
        summary: 'Deleted Fabric X',
        referenceId: 'SKU-001',
        metadata: { entityId: 'fab_stale_9' },
        isDeletedAction: true,
      },
    ];

    const extracted = extractDeletedEntityIdsFromLogs(logs);
    expect(extracted.deletedSupplierIds.has('sup_stale_1')).toBe(true);
    expect(extracted.deletedFabricIds.has('fab_stale_9')).toBe(true);

    // On a fresh device whose localStorage still had sup_stale_1 & fab_stale_9
    const supRes = reconcileCollectionWithRemote({
      entity: 'suppliers',
      remoteItems: [],
      localItems: [makeSupplier('sup_stale_1')],
      tombstoneState: createEmptyTombstoneState(),
      extraRemoteDeletedIds: extracted.deletedSupplierIds,
    });
    expect(supRes.mergedItems).toEqual([]);
    expect(supRes.itemsToUploadToRemote).toEqual([]);

    const fabRes = reconcileCollectionWithRemote({
      entity: 'fabrics',
      remoteItems: [],
      localItems: [makeFabric('fab_stale_9')],
      tombstoneState: supRes.nextTombstoneState,
      extraRemoteDeletedIds: extracted.deletedFabricIds,
    });
    expect(fabRes.mergedItems).toEqual([]);
    expect(fabRes.itemsToUploadToRemote).toEqual([]);
  });

  it('filters deleted IDs during IndexedDB hydration and allows explicit re-add via unmarkDeletedIds', () => {
    let state = createEmptyTombstoneState();
    state = markDeletedIds(state, 'suppliers', [{ id: 'sup_99' }], true);

    const idbSuppliers = [makeSupplier('sup_99'), makeSupplier('sup_100')];
    expect(filterOutDeletedItems(idbSuppliers, 'suppliers', state).map((s) => s.id)).toEqual(['sup_100']);

    state = unmarkDeletedIds(state, 'suppliers', ['sup_99']);
    expect(filterOutDeletedItems(idbSuppliers, 'suppliers', state).map((s) => s.id)).toEqual(['sup_99', 'sup_100']);
  });
});
