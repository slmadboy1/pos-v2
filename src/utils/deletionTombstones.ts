import type { ActivityLog } from '../types';

export type TombstoneEntity = 'fabrics' | 'suppliers' | 'supplierTransactions' | 'customers';

export interface PendingCloudDeleteEntry {
  id: string;
  deletedAt: string;
  supplierName?: string;
}

export interface TombstoneState {
  deletedIds: Record<TombstoneEntity, Record<string, string>>;
  pendingCloudDeletes: Record<TombstoneEntity, Record<string, PendingCloudDeleteEntry>>;
  lastKnownCloudIds: Record<TombstoneEntity, string[]>;
  hasSyncedCloud: Record<TombstoneEntity, boolean>;
}

export const TOMBSTONES_STORAGE_KEY = 'textile_deletion_tombstones';
const MAX_TOMBSTONES_PER_ENTITY = 5000;

const ALL_ENTITIES: TombstoneEntity[] = ['fabrics', 'suppliers', 'supplierTransactions', 'customers'];

export function createEmptyTombstoneState(): TombstoneState {
  return {
    deletedIds: {
      fabrics: {},
      suppliers: {},
      supplierTransactions: {},
      customers: {},
    },
    pendingCloudDeletes: {
      fabrics: {},
      suppliers: {},
      supplierTransactions: {},
      customers: {},
    },
    lastKnownCloudIds: {
      fabrics: [],
      suppliers: [],
      supplierTransactions: [],
      customers: [],
    },
    hasSyncedCloud: {
      fabrics: false,
      suppliers: false,
      supplierTransactions: false,
      customers: false,
    },
  };
}

function capDeletedMap(map: Record<string, string>): Record<string, string> {
  const entries = Object.entries(map);
  if (entries.length <= MAX_TOMBSTONES_PER_ENTITY) return map;
  entries.sort((a, b) => (a[1] || '').localeCompare(b[1] || ''));
  return Object.fromEntries(entries.slice(entries.length - MAX_TOMBSTONES_PER_ENTITY));
}

export function normalizeTombstoneState(raw: unknown): TombstoneState {
  const base = createEmptyTombstoneState();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, any>;

  ALL_ENTITIES.forEach((entity) => {
    if (obj.deletedIds && typeof obj.deletedIds[entity] === 'object' && obj.deletedIds[entity] !== null) {
      const cleanMap: Record<string, string> = {};
      Object.entries(obj.deletedIds[entity]).forEach(([id, ts]) => {
        if (id && typeof id === 'string') {
          cleanMap[id] = typeof ts === 'string' && ts ? ts : new Date(0).toISOString();
        }
      });
      base.deletedIds[entity] = capDeletedMap(cleanMap);
    }

    if (
      obj.pendingCloudDeletes &&
      typeof obj.pendingCloudDeletes[entity] === 'object' &&
      obj.pendingCloudDeletes[entity] !== null
    ) {
      const cleanPending: Record<string, PendingCloudDeleteEntry> = {};
      Object.entries(obj.pendingCloudDeletes[entity]).forEach(([id, val]) => {
        if (id && val && typeof val === 'object') {
          const entry = val as Record<string, any>;
          cleanPending[id] = {
            id,
            deletedAt: typeof entry.deletedAt === 'string' && entry.deletedAt ? entry.deletedAt : new Date().toISOString(),
            ...(typeof entry.supplierName === 'string' && entry.supplierName ? { supplierName: entry.supplierName } : {}),
          };
        }
      });
      base.pendingCloudDeletes[entity] = cleanPending;
    }

    if (obj.lastKnownCloudIds && Array.isArray(obj.lastKnownCloudIds[entity])) {
      base.lastKnownCloudIds[entity] = Array.from(
        new Set(obj.lastKnownCloudIds[entity].filter((id: unknown): id is string => typeof id === 'string' && id.length > 0))
      );
    }

    if (obj.hasSyncedCloud && typeof obj.hasSyncedCloud[entity] === 'boolean') {
      base.hasSyncedCloud[entity] = obj.hasSyncedCloud[entity];
    }
  });

  return base;
}

export function mergeTombstoneStates(primary: TombstoneState, secondary: TombstoneState): TombstoneState {
  const merged = createEmptyTombstoneState();
  ALL_ENTITIES.forEach((entity) => {
    const delMap: Record<string, string> = { ...secondary.deletedIds[entity] };
    Object.entries(primary.deletedIds[entity]).forEach(([id, ts]) => {
      if (!delMap[id] || ts > delMap[id]) {
        delMap[id] = ts;
      }
    });
    merged.deletedIds[entity] = capDeletedMap(delMap);

    merged.pendingCloudDeletes[entity] = {
      ...secondary.pendingCloudDeletes[entity],
      ...primary.pendingCloudDeletes[entity],
    };

    const deletedSet = new Set(Object.keys(merged.deletedIds[entity]));
    merged.lastKnownCloudIds[entity] = Array.from(
      new Set([...secondary.lastKnownCloudIds[entity], ...primary.lastKnownCloudIds[entity]])
    ).filter((id) => !deletedSet.has(id));

    merged.hasSyncedCloud[entity] = Boolean(primary.hasSyncedCloud[entity] || secondary.hasSyncedCloud[entity]);
  });
  return merged;
}

export function loadTombstoneStateFromStorage(): TombstoneState {
  if (typeof localStorage === 'undefined') return createEmptyTombstoneState();
  try {
    const raw = localStorage.getItem(TOMBSTONES_STORAGE_KEY);
    if (!raw) return createEmptyTombstoneState();
    return normalizeTombstoneState(JSON.parse(raw));
  } catch {
    return createEmptyTombstoneState();
  }
}

export function saveTombstoneStateToLocalStorage(state: TombstoneState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TOMBSTONES_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function getDeletedIdSet(state: TombstoneState, entity: TombstoneEntity): Set<string> {
  const set = new Set<string>(Object.keys(state.deletedIds[entity] || {}));
  Object.keys(state.pendingCloudDeletes[entity] || {}).forEach((id) => set.add(id));
  return set;
}

export function markDeletedIds(
  state: TombstoneState,
  entity: TombstoneEntity,
  entries: Array<{ id: string; supplierName?: string }>,
  queueCloudDelete = true
): TombstoneState {
  if (!entries || entries.length === 0) return state;
  const now = new Date().toISOString();
  const nextDeleted = { ...state.deletedIds[entity] };
  const nextPending = { ...state.pendingCloudDeletes[entity] };
  const removedIds = new Set<string>();

  entries.forEach((entry) => {
    if (!entry || !entry.id) return;
    removedIds.add(entry.id);
    nextDeleted[entry.id] = now;
    if (queueCloudDelete) {
      nextPending[entry.id] = {
        id: entry.id,
        deletedAt: now,
        ...(entry.supplierName ? { supplierName: entry.supplierName } : {}),
      };
    }
  });

  return {
    ...state,
    deletedIds: {
      ...state.deletedIds,
      [entity]: capDeletedMap(nextDeleted),
    },
    pendingCloudDeletes: {
      ...state.pendingCloudDeletes,
      [entity]: nextPending,
    },
    lastKnownCloudIds: {
      ...state.lastKnownCloudIds,
      [entity]: (state.lastKnownCloudIds[entity] || []).filter((id) => !removedIds.has(id)),
    },
  };
}

export function unmarkDeletedIds(state: TombstoneState, entity: TombstoneEntity, ids: string[]): TombstoneState {
  if (!ids || ids.length === 0) return state;
  let changed = false;
  const nextDeleted = { ...state.deletedIds[entity] };
  const nextPending = { ...state.pendingCloudDeletes[entity] };
  ids.forEach((id) => {
    if (id && id in nextDeleted) {
      delete nextDeleted[id];
      changed = true;
    }
    if (id && id in nextPending) {
      delete nextPending[id];
      changed = true;
    }
  });
  if (!changed) return state;
  return {
    ...state,
    deletedIds: {
      ...state.deletedIds,
      [entity]: nextDeleted,
    },
    pendingCloudDeletes: {
      ...state.pendingCloudDeletes,
      [entity]: nextPending,
    },
  };
}

export function clearPendingCloudDeletes(state: TombstoneState, entity: TombstoneEntity, ids: string[]): TombstoneState {
  if (!ids || ids.length === 0) return state;
  let changed = false;
  const nextPending = { ...state.pendingCloudDeletes[entity] };
  ids.forEach((id) => {
    if (id && id in nextPending) {
      delete nextPending[id];
      changed = true;
    }
  });
  if (!changed) return state;
  return {
    ...state,
    pendingCloudDeletes: {
      ...state.pendingCloudDeletes,
      [entity]: nextPending,
    },
  };
}

export function recordConfirmedCloudIds(state: TombstoneState, entity: TombstoneEntity, ids: string[]): TombstoneState {
  if (!ids || ids.length === 0) return state;
  const deletedSet = getDeletedIdSet(state, entity);
  const nextKnown = Array.from(
    new Set([...(state.lastKnownCloudIds[entity] || []), ...ids.filter((id) => id && !deletedSet.has(id))])
  );
  return {
    ...state,
    lastKnownCloudIds: {
      ...state.lastKnownCloudIds,
      [entity]: nextKnown,
    },
  };
}

export function filterOutDeletedItems<T extends { id: string }>(
  items: T[],
  entity: TombstoneEntity,
  state: TombstoneState
): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const deletedSet = getDeletedIdSet(state, entity);
  if (deletedSet.size === 0) return items;
  return items.filter((item) => item && item.id && !deletedSet.has(item.id));
}

/**
 * Extracts deleted supplier and fabric IDs from Firestore ActivityLogs so stale local browsers
 * respect deletions performed on other devices even before first local sync.
 */
export function extractDeletedEntityIdsFromLogs(logs: ActivityLog[] | null | undefined): {
  deletedFabricIds: Set<string>;
  deletedSupplierIds: Set<string>;
} {
  const deletedFabricIds = new Set<string>();
  const deletedSupplierIds = new Set<string>();
  if (!Array.isArray(logs) || logs.length === 0) {
    return { deletedFabricIds, deletedSupplierIds };
  }

  const latestCreatedFabricAt = new Map<string, string>();
  const latestCreatedSupplierAt = new Map<string, string>();
  const latestDeletedFabricAt = new Map<string, string>();
  const latestDeletedSupplierAt = new Map<string, string>();

  logs.forEach((log) => {
    if (!log) return;
    const ts = log.timestamp || '';
    const metaEntityId = typeof log.metadata?.entityId === 'string' ? log.metadata.entityId : '';

    if (log.actionType === 'supplier_created') {
      const supId = metaEntityId || (log.referenceId?.startsWith('sup_') ? log.referenceId : '');
      if (supId && (!latestCreatedSupplierAt.has(supId) || ts > latestCreatedSupplierAt.get(supId)!)) {
        latestCreatedSupplierAt.set(supId, ts);
      }
    } else if (log.actionType === 'supplier_deleted') {
      const supId = metaEntityId || log.referenceId || '';
      if (supId && (!latestDeletedSupplierAt.has(supId) || ts > latestDeletedSupplierAt.get(supId)!)) {
        latestDeletedSupplierAt.set(supId, ts);
      }
    } else if (log.actionType === 'inventory_added') {
      const fabId = metaEntityId || (log.referenceId?.startsWith('fab_') ? log.referenceId : '');
      if (fabId && (!latestCreatedFabricAt.has(fabId) || ts > latestCreatedFabricAt.get(fabId)!)) {
        latestCreatedFabricAt.set(fabId, ts);
      }
    } else if (log.actionType === 'inventory_deleted') {
      const fabId = metaEntityId || (log.referenceId?.startsWith('fab_') ? log.referenceId : '');
      if (fabId && (!latestDeletedFabricAt.has(fabId) || ts > latestDeletedFabricAt.get(fabId)!)) {
        latestDeletedFabricAt.set(fabId, ts);
      }
    }
  });

  latestDeletedSupplierAt.forEach((delTs, supId) => {
    const createdTs = latestCreatedSupplierAt.get(supId);
    if (!createdTs || delTs >= createdTs) {
      deletedSupplierIds.add(supId);
    }
  });

  latestDeletedFabricAt.forEach((delTs, fabId) => {
    const createdTs = latestCreatedFabricAt.get(fabId);
    if (!createdTs || delTs >= createdTs) {
      deletedFabricIds.add(fabId);
    }
  });

  return { deletedFabricIds, deletedSupplierIds };
}

export interface ReconcileRemoteResult<T extends { id: string }> {
  mergedItems: T[];
  itemsToUploadToRemote: T[];
  newlyDetectedRemoteDeletedIds: string[];
  nextTombstoneState: TombstoneState;
}

/**
 * Reconciles Cloud Firestore documents with local state using tombstones + lastKnownCloudIds:
 * - Locally deleted items (tombstones / pendingCloudDeletes) are NEVER resurrected from remote or local cache.
 * - Items previously confirmed in Cloud Firestore that are now absent from remote are recognized as
 *   cloud-deleted (e.g., deleted on another device or Firebase Console) and purged locally rather than re-uploaded.
 * - Truly local-only / offline-created items (e.g., interrupted bulk CSV uploads) that were never deleted
 *   and never seen in cloud before are preserved and returned in `itemsToUploadToRemote`.
 */
export function reconcileCollectionWithRemote<T extends { id: string }>(params: {
  entity: TombstoneEntity;
  remoteItems: T[];
  localItems: T[];
  tombstoneState: TombstoneState;
  extraRemoteDeletedIds?: ReadonlySet<string>;
}): ReconcileRemoteResult<T> {
  const { entity, remoteItems, localItems, tombstoneState, extraRemoteDeletedIds } = params;

  const remoteIdSet = new Set<string>();
  const validRemoteItems: T[] = [];
  (remoteItems || []).forEach((item) => {
    if (item && item.id) {
      remoteIdSet.add(item.id);
      validRemoteItems.push(item);
    }
  });

  const deletedSet = getDeletedIdSet(tombstoneState, entity);
  if (extraRemoteDeletedIds) {
    extraRemoteDeletedIds.forEach((id) => {
      if (id && !remoteIdSet.has(id)) {
        deletedSet.add(id);
      }
    });
  }

  const newlyDetectedRemoteDeletedIds: string[] = [];
  if (tombstoneState.hasSyncedCloud[entity]) {
    (tombstoneState.lastKnownCloudIds[entity] || []).forEach((prevId) => {
      if (prevId && !remoteIdSet.has(prevId)) {
        deletedSet.add(prevId);
        newlyDetectedRemoteDeletedIds.push(prevId);
      }
    });
  }

  // Remote items win (unless locally marked deleted & awaiting cloud retry)
  const mergedMap = new Map<string, T>();
  const confirmedCloudIds: string[] = [];
  validRemoteItems.forEach((ri) => {
    if (deletedSet.has(ri.id)) return;
    mergedMap.set(ri.id, ri);
    confirmedCloudIds.push(ri.id);
  });

  // Preserve genuinely unsynced local-only items (not deleted, not previously synced & deleted remotely)
  const itemsToUploadToRemote: T[] = [];
  (localItems || []).forEach((li) => {
    if (!li || !li.id) return;
    if (deletedSet.has(li.id)) return;
    if (!remoteIdSet.has(li.id)) {
      if (!mergedMap.has(li.id)) {
        mergedMap.set(li.id, li);
      }
      itemsToUploadToRemote.push(li);
    }
  });

  // Persist detected remote deletions in tombstone map (without queueing redundant cloud deletes)
  let nextState = tombstoneState;
  const extraTombstoneIds = [
    ...newlyDetectedRemoteDeletedIds,
    ...(extraRemoteDeletedIds ? Array.from(extraRemoteDeletedIds).filter((id) => id && !remoteIdSet.has(id)) : []),
  ];
  if (extraTombstoneIds.length > 0) {
    nextState = markDeletedIds(
      nextState,
      entity,
      extraTombstoneIds.map((id) => ({ id })),
      false
    );
  }

  nextState = {
    ...nextState,
    lastKnownCloudIds: {
      ...nextState.lastKnownCloudIds,
      [entity]: Array.from(new Set(confirmedCloudIds)),
    },
    hasSyncedCloud: {
      ...nextState.hasSyncedCloud,
      [entity]: true,
    },
  };

  return {
    mergedItems: Array.from(mergedMap.values()),
    itemsToUploadToRemote,
    newlyDetectedRemoteDeletedIds,
    nextTombstoneState: nextState,
  };
}
