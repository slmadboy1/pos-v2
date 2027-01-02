import { ErpLedgerContextSnapshot, ErpMutationDelta } from '../erp/erpOrchestrator';
import { OfflineSyncHandlers } from '../erp/offlineSyncEngine';
import { isFirestoreActive, isMySqlActive, isProductionEnvironment } from '../lib/databaseRouter';
import { callAuthoritativeErpEndpoint, saveErpRecord } from '../lib/erpPersistence';
import {
  executeAtomicCreditSettlement,
  saveCashTransactionToFirestore,
  saveCustomerToFirestore,
  saveGoodsReceivedNoteToFirestore,
  saveReturnToFirestore,
  saveSaleToFirestore,
  saveStockTransferNoteToFirestore,
  saveTailoringOrderToFirestore,
} from '../lib/firebase';

export function buildAuthoritativeOfflineSyncHandlers(params: {
  erpSnap: ErpLedgerContextSnapshot;
  allowNegativeStock: boolean;
  operationalLocationId: string;
  actorName: string;
  applyServerDeltaToLocal: (delta?: ErpMutationDelta) => void;
}): OfflineSyncHandlers {
  const {
    allowNegativeStock,
    applyServerDeltaToLocal,
  } = params;
  const policy = { allowNegativeStock };
  const isServerManaged = () => isMySqlActive() || isFirestoreActive();

  const mapEndpointResult = (
    res: { success: boolean; data?: { status?: string; delta?: ErpMutationDelta }; error?: string; conflict?: boolean },
    resultDocId?: string
  ) => {
    if (res.success && res.data?.delta) {
      applyServerDeltaToLocal(res.data.delta);
    }
    return {
      success: res.success,
      status: (res.conflict
        ? 'conflict'
        : res.data?.status === 'duplicate_ignored'
        ? 'duplicate_ignored'
        : res.success
        ? 'applied'
        : 'failed') as 'conflict' | 'duplicate_ignored' | 'applied' | 'failed',
      resultDocId,
      error: res.error,
      conflictReason: res.conflict ? res.error : undefined,
    };
  };

  const rejectMissingBackend = (opLabel: string, resultDocId?: string) => ({
    success: false,
    status: 'failed' as const,
    resultDocId,
    error: `AUTHORITATIVE_BACKEND_REQUIRED: Offline sync for "${opLabel}" cannot execute without an active MySQL or Firestore backend.`,
  });

  return {
    sale: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/sales/post',
          {
            sale: payload,
            idempotencyKey: item.idempotencyKey,
            allowNegativeOverride: policy.allowNegativeStock,
          }
        );
        return mapEndpointResult(res, payload?.id);
      }
      if (isProductionEnvironment()) return rejectMissingBackend('sale', payload?.id);
      await saveSaleToFirestore(payload);
      return { success: true, status: 'applied', resultDocId: payload?.id };
    },

    return: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/returns/post',
          {
            returnRecord: payload,
            idempotencyKey: item.idempotencyKey,
            allowNegativeOverride: policy.allowNegativeStock,
          }
        );
        return mapEndpointResult(res, payload?.id);
      }
      if (isProductionEnvironment()) return rejectMissingBackend('return', payload?.id);
      await saveReturnToFirestore(payload);
      return { success: true, status: 'applied', resultDocId: payload?.id };
    },

    customer_credit_payment: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/credit/payment',
          {
            ...payload,
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?.txId || payload?.creditTxId);
      }
      if (isProductionEnvironment()) {
        return rejectMissingBackend('customer_credit_payment', payload?.creditTxId);
      }
      await executeAtomicCreditSettlement(payload);
      return { success: true, status: 'applied', resultDocId: payload?.creditTxId };
    },

    stock_adjustment: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/stock/adjust',
          {
            ...payload,
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?.movement?.id || payload?.fabricId);
      }
      if (isProductionEnvironment()) {
        return rejectMissingBackend('stock_adjustment', payload?.movement?.id);
      }
      if (payload?.balance) await saveErpRecord('stockBalances', payload.balance);
      if (payload?.movement) await saveErpRecord('stockMovements', payload.movement);
      return { success: true, status: 'applied', resultDocId: payload?.movement?.id };
    },

    stock_transfer: async (payload, item) => {
      if (isServerManaged()) {
        const ep =
          payload?.stage === 'receive'
            ? '/api/erp/transfers/receive'
            : '/api/erp/transfers/dispatch';
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          ep,
          {
            ...payload,
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?.stn?.id);
      }
      if (isProductionEnvironment()) return rejectMissingBackend('stock_transfer', payload?.stn?.id);
      if (payload?.stn) await saveStockTransferNoteToFirestore(payload.stn);
      return { success: true, status: 'applied', resultDocId: payload?.stn?.id };
    },

    po_receive: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/purchasing/grn',
          {
            grn: payload,
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?.id);
      }
      if (isProductionEnvironment()) return rejectMissingBackend('po_receive', payload?.id);
      await saveGoodsReceivedNoteToFirestore(payload);
      return { success: true, status: 'applied', resultDocId: payload?.id };
    },

    tailoring_consume: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/tailoring/consume',
          {
            order: payload,
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?.id);
      }
      if (isProductionEnvironment()) return rejectMissingBackend('tailoring_consume', payload?.id);
      await saveTailoringOrderToFirestore(payload);
      return { success: true, status: 'applied', resultDocId: payload?.id };
    },

    cash_transaction: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/cash/expense',
          {
            cashTx: payload,
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?.id);
      }
      if (isProductionEnvironment()) return rejectMissingBackend('cash_transaction', payload?.id);
      await saveCashTransactionToFirestore(payload);
      return { success: true, status: 'applied', resultDocId: payload?.id };
    },

    customer_add: async (payload, item) => {
      if (isServerManaged()) {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; resultDocId?: string }>(
          '/api/erp/customers/save',
          {
            customer: payload,
            branchId: payload?.locationId || '',
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?.id);
      }
      if (isProductionEnvironment()) return rejectMissingBackend('customer_add', payload?.id);
      await saveCustomerToFirestore(payload);
      return { success: true, status: 'applied', resultDocId: payload?.id };
    },

    general: async (payload, item) => {
      if (isServerManaged() && payload?._offlineChequeOp === 'register') {
        const { _offlineChequeOp, _deductImmediately, _isPosDirect, collectionKey, ...cheque } = payload;
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/cheques/register',
          {
            cheque,
            deductImmediately: Boolean(_deductImmediately),
            isPosDirect: Boolean(_isPosDirect),
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, cheque?.id);
      }
      if (isServerManaged() && payload?._offlineChequeOp === 'endorse') {
        const res = await callAuthoritativeErpEndpoint<{ status?: string; delta?: ErpMutationDelta }>(
          '/api/erp/cheques/endorse',
          {
            chequeId: payload._chequeId || payload.id,
            supplierId: payload._supplierId || payload.endorsedToSupplierId,
            endorsedDate: payload._endorsedDate || payload.endorsedDate,
            notes: payload._notes,
            deductSupplierImmediately: Boolean(payload._deductSupplierImmediately),
            idempotencyKey: item.idempotencyKey,
          }
        );
        return mapEndpointResult(res, payload?._chequeId || payload?.id);
      }
      if (payload?.id && payload?.collectionKey) {
        const ok = await saveErpRecord(payload.collectionKey, payload);
        if (!ok) {
          return {
            success: false,
            status: 'failed',
            resultDocId: payload?.id,
            error: `Server rejected general record persistence for ${payload.collectionKey}/${payload.id}.`,
          };
        }
      }
      return { success: true, status: 'applied', resultDocId: payload?.id };
    },
  };
}
