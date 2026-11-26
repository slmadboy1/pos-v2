import { OfflineQueueActionType, OfflineQueueItem } from '../types';
import { SyncIdempotencyRecord } from '../types/erp';

export interface OfflineSyncDispatchResult {
  success: boolean;
  status: 'applied' | 'duplicate_ignored' | 'conflict' | 'failed';
  resultDocId?: string;
  error?: string;
  conflictReason?: string;
}

export interface OfflineSyncHandlers {
  sale?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  return?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  customer_credit_payment?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  stock_adjustment?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  stock_transfer?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  po_receive?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  tailoring_consume?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  cash_transaction?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  customer_add?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  stock_update?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  customer_credit?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  shift_record?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
  general?: (payload: any, item: OfflineQueueItem) => Promise<OfflineSyncDispatchResult>;
}

export function generateIdempotencyKey(actionType: OfflineQueueActionType, entityId?: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const cleanType = String(actionType || 'op').replace(/[^a-zA-Z0-9_]/g, '');
  const cleanId = entityId ? `_${String(entityId).replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  return `idem_${cleanType}${cleanId}_${rand}`;
}

export function createOfflineQueueEnvelope(params: {
  id?: string;
  actionType: OfflineQueueActionType;
  summary?: string;
  referenceId?: string;
  payload: any;
  idempotencyKey?: string;
}): OfflineQueueItem {
  const entityId = params.payload?.id || params.payload?.saleId || params.payload?.invoiceNumber || params.referenceId;
  const idempotencyKey =
    params.idempotencyKey ||
    params.payload?.idempotencyKey ||
    generateIdempotencyKey(params.actionType, entityId);

  return {
    id: params.id || `oq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    actionType: params.actionType,
    referenceId: params.referenceId || (entityId ? String(entityId) : undefined),
    summary: params.summary || `${params.actionType} (${entityId || 'offline'})`,
    payload:
      params.payload && typeof params.payload === 'object'
        ? { ...params.payload, idempotencyKey }
        : params.payload,
    timestamp: new Date().toISOString(),
    retries: 0,
    idempotencyKey,
    status: 'pending',
  };
}

export interface ProcessOfflineQueueResult {
  updatedQueue: OfflineQueueItem[];
  newIdempotencyRecords: SyncIdempotencyRecord[];
  appliedCount: number;
  duplicateCount: number;
  conflictCount: number;
  failedCount: number;
}

/**
 * Reliable transactional offline queue processor.
 * - Deduplicates via existing SyncIdempotencyRecord map (never double-posts on reconnect/retry)
 * - Dispatches every financial & inventory action type (not just sales)
 * - Records conflict vs retryable failure states clearly
 */
export async function processTransactionalOfflineQueue(params: {
  queue: OfflineQueueItem[];
  existingIdempotencyRecords: SyncIdempotencyRecord[];
  handlers: OfflineSyncHandlers;
  maxRetries?: number;
}): Promise<ProcessOfflineQueueResult> {
  const { queue, existingIdempotencyRecords, handlers, maxRetries = 5 } = params;
  const seenKeys = new Map<string, SyncIdempotencyRecord>();
  existingIdempotencyRecords.forEach((rec) => {
    if (rec?.idempotencyKey) {
      seenKeys.set(rec.idempotencyKey, rec);
    }
  });

  const updatedQueue: OfflineQueueItem[] = [];
  const newIdempotencyRecords: SyncIdempotencyRecord[] = [];
  let appliedCount = 0;
  let duplicateCount = 0;
  let conflictCount = 0;
  let failedCount = 0;

  for (const rawItem of queue) {
    const idempotencyKey =
      rawItem.idempotencyKey ||
      rawItem.payload?.idempotencyKey ||
      generateIdempotencyKey(rawItem.actionType, rawItem.id);

    const item: OfflineQueueItem = {
      ...rawItem,
      idempotencyKey,
      retries: rawItem.retries || 0,
      status: rawItem.status || 'pending',
    };

    if (item.status === 'synced') {
      continue;
    }

    // 1. Idempotency short-circuit check
    const prior = seenKeys.get(idempotencyKey);
    if (prior && (prior.status === 'applied' || prior.status === 'duplicate_ignored')) {
      duplicateCount += 1;
      continue;
    }

    // 2. Skip permanently conflicted items until operator resolves them
    if (item.status === 'conflict') {
      updatedQueue.push(item);
      conflictCount += 1;
      continue;
    }

    const handler = handlers[item.actionType];
    if (!handler) {
      failedCount += 1;
      updatedQueue.push({
        ...item,
        retries: (item.retries || 0) + 1,
        status: 'failed',
        errorMsg: `No sync handler registered for actionType "${item.actionType}"`,
      });
      continue;
    }

    try {
      const result = await handler(item.payload, { ...item, status: 'syncing' });
      const now = new Date().toISOString();

      if (result.success && (result.status === 'applied' || result.status === 'duplicate_ignored')) {
        const rec: SyncIdempotencyRecord = {
          idempotencyKey,
          operationType: item.actionType,
          status: result.status,
          resultDocId: result.resultDocId,
          processedAt: now,
        };
        seenKeys.set(idempotencyKey, rec);
        newIdempotencyRecords.push(rec);
        if (result.status === 'applied') appliedCount += 1;
        else duplicateCount += 1;
        // Drop successfully confirmed item from pending queue
        continue;
      }

      if (result.status === 'conflict') {
        conflictCount += 1;
        const rec: SyncIdempotencyRecord = {
          idempotencyKey,
          operationType: item.actionType,
          status: 'conflict',
          conflictReason: result.conflictReason || result.error || 'Server state conflict',
          processedAt: now,
        };
        seenKeys.set(idempotencyKey, rec);
        newIdempotencyRecords.push(rec);
        updatedQueue.push({
          ...item,
          retries: (item.retries || 0) + 1,
          status: 'conflict',
          conflictReason: rec.conflictReason,
          errorMsg: rec.conflictReason,
        });
        continue;
      }

      const nextRetries = (item.retries || 0) + 1;
      failedCount += 1;
      updatedQueue.push({
        ...item,
        retries: nextRetries,
        status: nextRetries >= maxRetries ? 'failed' : 'pending',
        errorMsg: result.error || 'Sync failed; queued for retry',
      });
    } catch (err: any) {
      const nextRetries = (item.retries || 0) + 1;
      failedCount += 1;
      updatedQueue.push({
        ...item,
        retries: nextRetries,
        status: nextRetries >= maxRetries ? 'failed' : 'pending',
        errorMsg: err?.message || 'Network or persistence error during sync',
      });
    }
  }

  return {
    updatedQueue,
    newIdempotencyRecords,
    appliedCount,
    duplicateCount,
    conflictCount,
    failedCount,
  };
}
