import {
  ErpExecutionPolicy,
  ErpLedgerContextSnapshot,
  orchestrateTailoringConsumptionErpEffects,
} from '../erp/erpOrchestrator';
import { TailoringOrder } from '../types';
import {
  ErpExecutionResult,
  runAuthoritativeTailoringTx,
} from './erpTransactionExecutor';

export async function executeTailoringOrderWithConsumption(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  order: TailoringOrder;
  policy: ErpExecutionPolicy;
  overrideToken?: string;
}): Promise<ErpExecutionResult<{ updatedOrder: TailoringOrder }>> {
  return runAuthoritativeTailoringTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    order: params.order,
    policy: params.policy,
    overrideToken: params.overrideToken,
    localFallback: () =>
      orchestrateTailoringConsumptionErpEffects(
        params.snapshot,
        params.order,
        params.policy
      ),
  });
}
