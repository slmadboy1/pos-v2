/**
 * Explicit Domain-Specific MySQL Mutation Helpers
 *
 * Replaces generic `safeUpsertRow()` / destructive `REPLACE INTO` calls on authoritative
 * financial and operational tables with strict field-allowlisted INSERT / transactional UPDATE
 * helpers that enforce invariants directly at the SQL boundary.
 */

import mysql from 'mysql2/promise';
import { roundMoney } from './saleSecurityEngine';

export interface CashMovementInput {
  id: string;
  locationId: string;
  shiftId?: string | null;
  type: 'cash_in' | 'cash_out';
  category: string;
  amount: number;
  description?: string;
  referenceId?: string | null;
  paymentMode?: string;
  performedBy: string;
  operatorId?: string;
  date?: string;
  timestamp?: string;
}

export async function recordCashMovementSql(
  conn: mysql.Connection,
  input: CashMovementInput
): Promise<void> {
  const amt = roundMoney(Number(input.amount));
  if (!input.id || !input.locationId || !Number.isFinite(amt) || amt <= 0) {
    throw new Error('INVALID_CASH_MOVEMENT: id, locationId, and positive amount are required.');
  }
  if (input.type !== 'cash_in' && input.type !== 'cash_out') {
    throw new Error('INVALID_CASH_MOVEMENT: type must be cash_in or cash_out.');
  }
  const now = new Date().toISOString();
  try {
    await conn.query(
      'INSERT INTO `cash_transactions` (`id`, `locationId`, `shiftId`, `type`, `category`, `amount`, `description`, `referenceId`, `paymentMode`, `performedBy`, `date`, `timestamp`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        String(input.id),
        String(input.locationId),
        input.shiftId || null,
        input.type,
        String(input.category || 'general').slice(0, 60),
        amt,
        String(input.description || '').slice(0, 500),
        input.referenceId || null,
        String(input.paymentMode || 'cash').slice(0, 30),
        String(input.performedBy || 'system').slice(0, 120),
        input.date || now,
        input.timestamp || now,
      ]
    );
  } catch (err: any) {
    if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR') {
      // Schema variant fallback using explicit INSERT (still never REPLACE INTO)
      await conn.query(
        'INSERT INTO `cash_transactions` (`id`, `locationId`, `type`, `category`, `amount`, `description`, `performedBy`, `date`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          String(input.id),
          String(input.locationId),
          input.type,
          String(input.category || 'general').slice(0, 60),
          amt,
          String(input.description || '').slice(0, 500),
          String(input.performedBy || 'system').slice(0, 120),
          input.date || now,
        ]
      ).catch((fallbackErr: any) => {
        if (fallbackErr?.code !== 'ER_NO_SUCH_TABLE') throw fallbackErr;
      });
      return;
    }
    throw err;
  }
}

export interface ShiftSaleDelta {
  shiftId: string;
  locationId: string;
  cashDelta?: number;
  cardDelta?: number;
  creditDelta?: number;
  chequeDelta?: number;
  totalSalesDelta?: number;
  billsDelta?: number;
}

/**
 * Atomically increments shift counters under FOR UPDATE row lock.
 * Never overwrites historical openingFloat or sales totals with browser-supplied values.
 */
export async function updateShiftSalesSql(
  conn: mysql.Connection,
  delta: ShiftSaleDelta
): Promise<boolean> {
  if (!delta.shiftId) return false;
  try {
    const [rows]: any = await conn.query(
      'SELECT `id`, `locationId`, `status` FROM `pos_shifts` WHERE `id` = ? LIMIT 1 FOR UPDATE',
      [delta.shiftId]
    );
    const live = rows?.[0];
    if (!live) return false;
    if (live.locationId && live.locationId !== delta.locationId) {
      throw new Error(
        `BRANCH_SCOPE_DENIED: Shift "${delta.shiftId}" belongs to branch "${live.locationId}", not "${delta.locationId}".`
      );
    }
    if (live.status === 'closed') {
      throw new Error(`SHIFT_CLOSED: Cannot post transactions to closed shift "${delta.shiftId}".`);
    }
    const cashD = roundMoney(delta.cashDelta || 0);
    const cardD = roundMoney(delta.cardDelta || 0);
    const creditD = roundMoney(delta.creditDelta || 0);
    const chequeD = roundMoney(delta.chequeDelta || 0);
    const totalD = roundMoney(delta.totalSalesDelta || 0);
    const billsD = Math.trunc(Number(delta.billsDelta || 0));

    await conn.query(
      'UPDATE `pos_shifts` SET `cashSales` = COALESCE(`cashSales`, 0) + ?, `cardSales` = COALESCE(`cardSales`, 0) + ?, `creditSales` = COALESCE(`creditSales`, 0) + ?, `chequeSales` = COALESCE(`chequeSales`, 0) + ?, `totalSalesAmount` = COALESCE(`totalSalesAmount`, 0) + ?, `expectedCashAtClose` = COALESCE(`expectedCashAtClose`, 0) + ?, `totalBillsProcessed` = COALESCE(`totalBillsProcessed`, 0) + ? WHERE `id` = ?',
      [cashD, cardD, creditD, chequeD, totalD, cashD, billsD, delta.shiftId]
    );
    return true;
  } catch (err: any) {
    if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR') {
      return false;
    }
    throw err;
  }
}

export interface CustomerCreditTxInput {
  id: string;
  customerId: string;
  locationId: string;
  type: 'sale_credit' | 'payment_received' | 'adjustment' | 'credit_note_return';
  amount: number;
  balanceAfter: number;
  referenceNumber?: string | null;
  description?: string;
  createdBy: string;
  date?: string;
}

export async function createCustomerCreditTxSql(
  conn: mysql.Connection,
  input: CustomerCreditTxInput
): Promise<void> {
  const amt = roundMoney(Number(input.amount));
  const balAfter = roundMoney(Number(input.balanceAfter));
  if (!input.id || !input.customerId || !Number.isFinite(amt) || amt <= 0) {
    throw new Error('INVALID_CREDIT_TX: id, customerId, and positive amount are required.');
  }
  const now = new Date().toISOString();
  try {
    await conn.query(
      'INSERT INTO `customer_credit_txs` (`id`, `customerId`, `locationId`, `type`, `amount`, `balanceAfter`, `referenceNumber`, `description`, `createdBy`, `date`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        String(input.id),
        String(input.customerId),
        String(input.locationId || ''),
        input.type,
        amt,
        Math.max(0, balAfter),
        input.referenceNumber || null,
        String(input.description || '').slice(0, 500),
        String(input.createdBy || 'system').slice(0, 120),
        input.date || now,
      ]
    );
  } catch (err: any) {
    if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR') return;
    throw err;
  }
}

export async function redeemReturnVoucherSql(
  conn: mysql.Connection,
  params: {
    voucherId: string;
    redeemedAmount: number;
    saleId: string;
    invoiceNumber: string;
    actorName: string;
  }
): Promise<{ remainingAfter: number; nextStatus: 'partially_redeemed' | 'redeemed' }> {
  const requested = roundMoney(Number(params.redeemedAmount));
  if (!params.voucherId || !Number.isFinite(requested) || requested <= 0) {
    throw new Error('VOUCHER_INVALID: voucherId and positive redeemedAmount required.');
  }
  const [rows]: any = await conn.query(
    'SELECT `id`, `remainingBalance`, `status`, `redemptions` FROM `return_vouchers` WHERE `id` = ? LIMIT 1 FOR UPDATE',
    [params.voucherId]
  );
  const live = rows?.[0];
  if (!live) {
    throw new Error(`VOUCHER_INVALID: Return voucher "${params.voucherId}" does not exist.`);
  }
  if (live.status !== 'active' && live.status !== 'partially_redeemed') {
    throw new Error(`VOUCHER_INVALID: Return voucher "${params.voucherId}" cannot be redeemed (status: ${live.status}).`);
  }
  const liveRem = roundMoney(Number(live.remainingBalance || 0));
  if (requested > liveRem + 0.05) {
    throw new Error(
      `VOUCHER_INSUFFICIENT_BALANCE: Voucher "${params.voucherId}" balance is ${liveRem.toFixed(2)}, requested ${requested.toFixed(2)}.`
    );
  }
  const safeRedeem = Math.min(requested, liveRem);
  const remainingAfter = roundMoney(Math.max(0, liveRem - safeRedeem));
  const nextStatus: 'partially_redeemed' | 'redeemed' =
    remainingAfter <= 0.01 ? 'redeemed' : 'partially_redeemed';

  let redemptions: any[] = [];
  if (Array.isArray(live.redemptions)) {
    redemptions = [...live.redemptions];
  } else if (typeof live.redemptions === 'string' && live.redemptions.startsWith('[')) {
    try {
      redemptions = JSON.parse(live.redemptions);
    } catch {
      redemptions = [];
    }
  }
  redemptions.push({
    saleId: params.saleId,
    invoiceNumber: params.invoiceNumber,
    amount: safeRedeem,
    redeemedBy: params.actorName,
    redeemedAt: new Date().toISOString(),
  });

  await conn.query(
    'UPDATE `return_vouchers` SET `remainingBalance` = ?, `status` = ?, `redemptions` = ? WHERE `id` = ?',
    [remainingAfter, nextStatus, JSON.stringify(redemptions), params.voucherId]
  );
  return { remainingAfter, nextStatus };
}

export async function recordInterBranchSettlementSql(
  conn: mysql.Connection,
  input: {
    id: string;
    originLocationId: string;
    returningLocationId: string;
    amount: number;
    referenceId: string;
    createdBy: string;
  }
): Promise<void> {
  const amt = roundMoney(Number(input.amount));
  if (!input.id || !input.originLocationId || !input.returningLocationId || amt <= 0) {
    throw new Error('INVALID_SETTLEMENT: Valid id, branches, and positive amount required.');
  }
  if (input.originLocationId === input.returningLocationId) return;
  try {
    await conn.query(
      'INSERT INTO `inter_branch_settlements` (`id`, `originLocationId`, `returningLocationId`, `amount`, `status`, `referenceId`, `createdBy`, `date`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        String(input.id),
        String(input.originLocationId),
        String(input.returningLocationId),
        amt,
        'pending',
        String(input.referenceId),
        String(input.createdBy),
        new Date().toISOString(),
      ]
    );
  } catch (err: any) {
    if (err?.code === 'ER_NO_SUCH_TABLE' || err?.code === 'ER_BAD_FIELD_ERROR') return;
    throw err;
  }
}

export async function insertSaleStrictSql(
  conn: mysql.Connection,
  params: {
    id: string;
    invoiceNumber: string;
    locationId: string;
    customerId: string | null;
    customerName: string;
    customerPhone: string | null;
    date: string;
    subtotal: number;
    discountTotal: number;
    taxTotal: number;
    grandTotal: number;
    costOfGoodsSold: number;
    paymentStatus: string;
    journalEntryId: string;
    idempotencyKey: string;
    cashierName: string;
    items: any[];
    taxBreakdown: any[];
    payments: Record<string, any>;
  }
): Promise<void> {
  // Uses strict INSERT (never REPLACE INTO) so existing invoices can never be silently overwritten
  await conn.query(
    'INSERT INTO `sales` (`id`, `invoiceNumber`, `locationId`, `customerId`, `customerName`, `customerPhone`, `date`, `subtotal`, `discountTotal`, `taxTotal`, `grandTotal`, `costOfGoodsSold`, `paymentStatus`, `journalEntryId`, `idempotencyKey`, `cashierName`, `items`, `taxBreakdown`, `payments`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      params.id,
      params.invoiceNumber,
      params.locationId,
      params.customerId,
      params.customerName,
      params.customerPhone,
      params.date,
      roundMoney(params.subtotal),
      roundMoney(params.discountTotal),
      roundMoney(params.taxTotal),
      roundMoney(params.grandTotal),
      roundMoney(params.costOfGoodsSold),
      params.paymentStatus,
      params.journalEntryId,
      params.idempotencyKey,
      params.cashierName,
      JSON.stringify(params.items || []),
      JSON.stringify(params.taxBreakdown || []),
      JSON.stringify(params.payments || {}),
    ]
  );
}

export async function insertActivityLogAppendOnlySql(
  conn: mysql.Connection,
  params: {
    id: string;
    action: string;
    summary?: string;
    actorId: string;
    actorName: string;
    actorRole: string;
    branchId: string;
    targetEntity?: string;
    targetId?: string;
    amount?: number;
  }
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await conn.query(
      'INSERT INTO `activity_logs` (`id`, `action`, `summary`, `performedBy`, `actorId`, `actorRole`, `locationId`, `targetEntity`, `targetId`, `amount`, `timestamp`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        params.id,
        String(params.action).slice(0, 100),
        String(params.summary || params.action).slice(0, 300),
        String(params.actorName).slice(0, 120),
        String(params.actorId).slice(0, 120),
        String(params.actorRole).slice(0, 60),
        String(params.branchId || 'all').slice(0, 50),
        params.targetEntity ? String(params.targetEntity).slice(0, 80) : null,
        params.targetId ? String(params.targetId).slice(0, 128) : null,
        params.amount !== undefined && Number.isFinite(Number(params.amount)) ? roundMoney(Number(params.amount)) : null,
        now,
      ]
    );
  } catch (err: any) {
    if (err?.code === 'ER_DUP_ENTRY') {
      throw new Error('IMMUTABLE_AUDIT_LOG: An activity log with this id already exists.');
    }
    if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
  }
}

const ALLOWED_RETURN_STATUSES = new Set([
  'none',
  'partial_return',
  'full_return',
  'exchanged',
  'voided',
]);

export async function updateOriginalSaleReturnStatusSql(
  conn: mysql.Connection,
  saleId: string,
  status: string,
  branchId: string
): Promise<void> {
  if (!saleId || !ALLOWED_RETURN_STATUSES.has(status)) return;
  try {
    await conn.query(
      'UPDATE `sales` SET `returnStatus` = ? WHERE `id` = ? AND `locationId` = ?',
      [status, saleId, branchId]
    );
  } catch (err: any) {
    if (err?.code !== 'ER_NO_SUCH_TABLE' && err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
  }
}
