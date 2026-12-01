import {
  buildPeriodClosingJournalInput,
  postBalancedJournalEntry,
  reconcileArApSubledgersWithGl,
} from '../erp/accountingEngine';
import {
  ErpLedgerContextSnapshot,
  orchestrateCashExpenseErpEffects,
  orchestrateChequeStatusErpEffects,
} from '../erp/erpOrchestrator';
import { verifyErpMigrationIntegrity } from '../erp/migrationBackfillEngine';
import {
  BankAccount,
  CashTransaction,
  ChartOfAccount,
  ChequeRecord,
  FiscalPeriod,
  JournalEntry,
  JournalLine,
  PosShift,
} from '../types';
import {
  ErpExecutionResult,
  runAuthoritativeCashExpenseTx,
  runAuthoritativeChequeStatusTx,
  runAuthoritativePeriodCloseTx,
} from './erpTransactionExecutor';

export { reconcileArApSubledgersWithGl, verifyErpMigrationIntegrity };

export async function executeCashExpensePost(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  cashTx: CashTransaction;
  activeShift?: PosShift;
  bankAccount?: BankAccount;
  overrideToken?: string;
}): Promise<ErpExecutionResult> {
  return runAuthoritativeCashExpenseTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    cashTx: params.cashTx,
    activeShift: params.activeShift,
    bankAccount: params.bankAccount,
    overrideToken: params.overrideToken,
    localFallback: () => orchestrateCashExpenseErpEffects(params.snapshot, params.cashTx),
  });
}

export async function executeChequeStatusPost(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  cheque: ChequeRecord;
  newStatus: ChequeRecord['status'];
  updatedCheque: ChequeRecord;
  bankAccount?: BankAccount;
  overrideToken?: string;
}): Promise<ErpExecutionResult> {
  return runAuthoritativeChequeStatusTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    cheque: params.cheque,
    newStatus: params.newStatus,
    updatedCheque: params.updatedCheque,
    bankAccount: params.bankAccount,
    overrideToken: params.overrideToken,
    localFallback: () =>
      orchestrateChequeStatusErpEffects(
        params.snapshot,
        params.cheque,
        params.newStatus
      ),
  });
}

export async function executeFiscalPeriodClose(params: {
  isOnline: boolean;
  coa: ChartOfAccount[];
  fiscalPeriod: FiscalPeriod;
  entries: JournalEntry[];
  lines: JournalLine[];
  locationId: string;
  closedBy: string;
  actorId: string;
  overrideToken?: string;
}): Promise<
  ErpExecutionResult<{
    closedPeriod: FiscalPeriod;
    closingEntry?: JournalEntry;
    closingLines: JournalLine[];
  }>
> {
  return runAuthoritativePeriodCloseTx({
    ...params,
    localFallback: () => {
      const closingRes = buildPeriodClosingJournalInput({
        fiscalPeriod: params.fiscalPeriod,
        coa: params.coa,
        entries: params.entries,
        lines: params.lines,
        locationId: params.locationId,
        closedBy: params.closedBy,
      });
      let closingEntry: JournalEntry | undefined;
      let closingLines: JournalLine[] = [];
      if (closingRes.journalInput) {
        const posted = postBalancedJournalEntry({
          coa: params.coa,
          fiscalPeriods: params.fiscalPeriod ? [params.fiscalPeriod] : [],
          existingEntries: params.entries,
          input: closingRes.journalInput,
        });
        if (!posted.isDuplicate) {
          closingEntry = posted.entry;
          closingLines = posted.lines;
        }
      }
      const closedPeriod: FiscalPeriod = {
        ...params.fiscalPeriod,
        status: 'closed',
        closedAt: new Date().toISOString(),
        closedBy: params.closedBy,
        ...(closingEntry ? { closingJournalEntryId: closingEntry.id } : {}),
      };
      return { closedPeriod, closingEntry, closingLines };
    },
  });
}
