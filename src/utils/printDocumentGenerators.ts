import { StockTransferNote, DayClosingZReport, TailoringOrder, FabricRemnant, FabricItem, Location, StoreSettings, SaleTransaction, ReturnVoucher, SystemAlertRecord } from '../types';
import { getCurrencySymbol } from './currencyUtils';
import { generateBarcodeSvg } from './printBarcodes';
import {
  PartyBalanceRow,
  InventoryAuditRow,
  VendorSalesRow,
  StaffSalesRow,
  PeakTimeAnalyticsReport,
  OperationalPulseSummary,
  getSalePaymentMethodsList,
  CustomerStatementReport,
  SupplierStatementReport,
  ExpenseReportResult,
  SaleReturnReportResult,
  PurchaseReportResult,
  ProductMovementReportResult,
  ProfitAndLossReportResult,
} from './reportingAnalyticsUtils';
import { getAlertCategoryLabel } from './dashboardAlertsUtils';
import { WebsiteAnalyticsReport, formatDuration } from './websiteAnalyticsUtils';
import { DocumentPaperSectionKey } from '../types';
import { buildAdaptiveDocumentCss, resolveDocumentPaperProfile } from './documentPaperUtils';

function escapeHtml(str: string | number | undefined | null): string {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Generates printable HTML for Inter-Branch Transfer Gate Pass (STN)
 */
export function generateGatePassHtml(
  stn: StockTransferNote,
  settings: StoreSettings,
  location?: Location
): string {
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');
  const currency = getCurrencySymbol(settings);
  const itemsHtml = (stn.items || [])
    .map(
      (it, idx) => `
    <tr style="border-bottom: 1px solid #e2e8f0;">
      <td style="padding: 8px 6px; font-weight: 600; color: #1e293b;">
        <div>${escapeHtml(it.fabricName)}</div>
        <div style="font-size: 10px; color: #64748b; font-family: monospace;">Code: ${escapeHtml(it.fabricCode)}</div>
      </td>
      <td style="padding: 8px 6px; text-align: center; font-family: monospace; font-size: 12px; color: #334155;">
        ${escapeHtml(it.rollsTransferredCount || 1)} roll(s)
      </td>
      <td style="padding: 8px 6px; text-align: right; font-family: monospace; font-weight: 700; color: #0f172a; font-size: 13px;">
        ${Number(it.metersTransferred ?? it.metersToTransfer ?? 0).toFixed(2)} m
      </td>
    </tr>
  `
    )
    .join('');

  const opsPaper = resolveDocumentPaperProfile(settings, 'operations', location);

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>GatePass_${escapeHtml(stn.stnNumber)}</title>
        <style>
          @page { size: ${opsPaper.pageCssSize}; margin: ${opsPaper.pageMarginCss}; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 20px;
            background: #ffffff;
            font-size: 12px;
          }
          .card {
            border: 2px solid #0f172a;
            border-radius: 8px;
            padding: 20px;
            max-width: 750px;
            margin: 0 auto;
          }
          .header { text-align: center; margin-bottom: 16px; border-bottom: 2px solid #0f172a; padding-bottom: 12px; }
          .title { font-size: 20px; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; color: #0f172a; }
          .subtitle { font-size: 12px; font-weight: 700; color: #4338ca; text-transform: uppercase; letter-spacing: 1px; margin-top: 4px; }
          .doc-num { font-family: monospace; font-size: 14px; font-weight: 700; color: #475569; margin-top: 4px; }
          .grid-info { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
          .info-row { display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 11px; }
          .info-label { color: #64748b; font-weight: 500; }
          .info-val { font-weight: 700; color: #0f172a; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; margin-bottom: 16px; }
          th { background: #0f172a; color: #ffffff; text-transform: uppercase; font-size: 10px; letter-spacing: 0.5px; padding: 8px 6px; text-align: left; }
          .total-box { display: flex; justify-content: space-between; align-items: center; border-top: 2px solid #0f172a; padding-top: 10px; font-size: 15px; font-weight: 800; }
          .sign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 36px; padding-top: 16px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #475569; }
          .sign-col { border-top: 1px solid #0f172a; padding-top: 8px; text-align: center; }
          .stamp-box { border: 1px dashed #94a3b8; height: 60px; margin-bottom: 8px; display: flex; align-items: center; justify-content: center; font-size: 10px; color: #94a3b8; }
          ${buildAdaptiveDocumentCss(opsPaper)}
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <div class="title">${storeName}</div>
            <div class="subtitle">Inter-Branch Stock Transfer Gate Pass / Delivery Note</div>
            <div class="doc-num">STN #: ${escapeHtml(stn.stnNumber || stn.transferNumber || 'STN-DRAFT')}</div>
          </div>

          <div class="grid-info">
            <div>
              <div class="info-row"><span class="info-label">Origin Branch:</span><span class="info-val">${escapeHtml(stn.sourceLocationName || stn.fromLocationName || 'Origin Warehouse')}</span></div>
              <div class="info-row"><span class="info-label">Destination Branch:</span><span class="info-val">${escapeHtml(stn.destinationLocationName || stn.toLocationName || 'Destination Branch')}</span></div>
              <div class="info-row"><span class="info-label">Dispatch Date & Time:</span><span class="info-val">${escapeHtml(stn.dispatchDate || stn.date || new Date().toLocaleDateString())}</span></div>
            </div>
            <div>
              <div class="info-row"><span class="info-label">Vehicle / Reg Number:</span><span class="info-val">${escapeHtml(stn.vehicleNumber || 'N/A')}</span></div>
              <div class="info-row"><span class="info-label">Courier / Driver Name:</span><span class="info-val">${escapeHtml(stn.driverOrCourierName || 'Direct Logistics')}</span></div>
              <div class="info-row"><span class="info-label">Driver Contact:</span><span class="info-val">${escapeHtml(stn.driverPhone || 'N/A')}</span></div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 55%;">Fabric Item Description</th>
                <th style="width: 20%; text-align: center;">Rolls / Bales</th>
                <th style="width: 25%; text-align: right;">Dispatched Volume</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <div class="total-box">
            <span>Total Dispatched Quantity:</span>
            <span style="font-family: monospace; color: #4338ca;">${Number(stn.totalMeters || 0).toFixed(2)} Meters (${stn.totalRolls || (stn.items || []).length} Rolls)</span>
          </div>

          <div class="sign-grid">
            <div>
              <div class="stamp-box">Origin Branch Stamp / Security Clearance</div>
              <div class="sign-col">
                <strong>Dispatched By:</strong> ${escapeHtml(stn.dispatchedByStaffName || 'Dispatch Officer')}<br />
                <span style="font-size: 9px; color: #64748b;">Signature & Date</span>
              </div>
            </div>
            <div>
              <div class="stamp-box">Destination Branch Verified & Acknowledged</div>
              <div class="sign-col">
                <strong>Received By:</strong> ${escapeHtml(stn.destinationManagerName || 'Store Manager')}<br />
                <span style="font-size: 9px; color: #64748b;">Signature & Date</span>
              </div>
            </div>
          </div>
        </div>
      </body>
    </html>
  `;
}

/**
 * Generates printable HTML for End-of-Day Z-Report Slip
 */
export function generateZReportHtml(
  report: DayClosingZReport,
  settings: StoreSettings
): string {
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');
  const currency = getCurrencySymbol(settings);
  const repDate = escapeHtml(report.date || report.closedDate || 'Today');
  const repTime = escapeHtml(report.timestamp ? report.timestamp.slice(11, 16) : report.closedTime || '');
  const gross = Number(report.totalGrossSales ?? report.grossSales ?? 0);
  const cash = Number(report.totalCashSales ?? report.cashSalesExpected ?? 0);
  const upi = Number(report.totalUpiSales ?? report.upiSalesTotal ?? 0);
  const card = Number(report.totalCardSales ?? report.cardSalesTotal ?? 0);
  const credit = Number(report.totalCreditSales ?? report.creditUdharSalesTotal ?? 0);
  const opening = Number(report.openingCashFloat ?? report.openingFloat ?? 0);
  const expected = Number(report.expectedCashInDrawer ?? 0);
  const counted = Number(report.countedPhysicalCash ?? report.actualCountedCash ?? 0);
  const variance = Number(report.cashVariance ?? report.varianceAmount ?? (counted - expected));

  const posPaper = resolveDocumentPaperProfile(settings, 'posReceipt');

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>ZReport_${escapeHtml(report.reportNumber)}</title>
        <style>
          @page { size: ${posPaper.pageCssSize}; margin: ${posPaper.pageMarginCss}; }
          body {
            font-family: 'Courier New', Courier, monospace;
            font-size: ${posPaper.baseFontSizePx}px;
            color: #000;
            background: #fff;
            width: ${posPaper.containerWidthCss};
            margin: 0 auto;
            padding: 8px 4px;
            line-height: 1.35;
          }
          .center { text-align: center; }
          .bold { font-weight: bold; }
          .header { border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 8px; text-align: center; }
          .store-name { font-size: 15px; font-weight: 900; }
          .section { border-bottom: 1px dashed #000; padding-bottom: 6px; margin-bottom: 6px; }
          .row { display: flex; justify-content: space-between; margin-bottom: 2px; }
          .val { font-weight: bold; }
          .divider { border-top: 1px dashed #000; margin: 4px 0; }
          .variance-excess { font-weight: bold; }
          .footer { text-align: center; margin-top: 12px; font-size: 9px; color: #444; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="store-name">${storeName}</div>
          <div class="bold">*** END-OF-DAY Z-REPORT ***</div>
          <div>Report #: ${escapeHtml(report.reportNumber)}</div>
          <div>Date: ${repDate} ${repTime}</div>
          <div>Terminal / Location: ${escapeHtml(report.locationName || 'Main Store')}</div>
          <div>Cashier: ${escapeHtml(report.cashierName || 'Cashier Desk')}</div>
        </div>

        <div class="section">
          <div class="bold" style="text-decoration: underline; margin-bottom: 4px;">SALES REVENUE SUMMARY</div>
          <div class="row"><span>Total Bills Processed:</span><span class="val">${report.totalInvoicesCount ?? report.billsCount ?? 0}</span></div>
          <div class="row"><span>Cash Sales:</span><span class="val">${currency}${cash.toFixed(2)}</span></div>
          <div class="row"><span>Digital / UPI / QR:</span><span class="val">${currency}${upi.toFixed(2)}</span></div>
          <div class="row"><span>Card / POS Machine:</span><span class="val">${currency}${card.toFixed(2)}</span></div>
          <div class="row"><span>Store Credit / Udhar:</span><span class="val">${currency}${credit.toFixed(2)}</span></div>
          <div class="divider"></div>
          <div class="row bold" style="font-size: 12px;"><span>TOTAL GROSS REVENUE:</span><span>${currency}${gross.toFixed(2)}</span></div>
        </div>

        <div class="section">
          <div class="bold" style="text-decoration: underline; margin-bottom: 4px;">CASH DRAWER RECONCILIATION</div>
          <div class="row"><span>Opening Cash Float:</span><span class="val">${currency}${opening.toFixed(2)}</span></div>
          <div class="row"><span>+ Expected Cash Sales:</span><span class="val">${currency}${cash.toFixed(2)}</span></div>
          <div class="row"><span>= Expected In Drawer:</span><span class="val">${currency}${expected.toFixed(2)}</span></div>
          <div class="divider"></div>
          <div class="row bold" style="font-size: 12px;"><span>ACTUAL COUNTED CASH:</span><span>${currency}${counted.toFixed(2)}</span></div>
          <div class="row bold">
            <span>AUDIT CASH VARIANCE:</span>
            <span>${variance >= 0 ? '+' : ''}${currency}${variance.toFixed(2)} ${variance === 0 ? '(BALANCED)' : variance > 0 ? '(EXCESS)' : '(SHORTAGE)'}</span>
          </div>
        </div>

        <div class="footer">
          <div>Verified &amp; Certified by Store Management</div>
          <div style="margin-top: 24px;">___________________________________</div>
          <div>Store Manager Signature &amp; Stamp</div>
          <div style="margin-top: 6px;">*** END OF FINANCIAL RECORD ***</div>
        </div>
      </body>
    </html>
  `;
}

/**
 * Generates printable HTML for Goods Received Note (GRN) Slip
 */
export function generateGrnHtml(
  grn: any,
  settings: StoreSettings,
  currencySymbol: string = (settings as any)?.currencySymbol || 'Rs'
): string {
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');
  const itemsHtml = (grn.items || [])
    .map(
      (it: any) => `
    <tr style="border-bottom: 1px solid #e2e8f0;">
      <td style="padding: 6px; font-weight: 600;">${escapeHtml(it.fabricName)}</td>
      <td style="padding: 6px; text-align: center; font-family: monospace;">${escapeHtml(it.billedMeters)} m</td>
      <td style="padding: 6px; text-align: center; font-family: monospace;">${escapeHtml(it.actualMetersReceived)} m</td>
      <td style="padding: 6px; text-align: center; font-family: monospace; font-weight: 700; color: #059669;">${escapeHtml(it.acceptedMeters)} m</td>
      <td style="padding: 6px; text-align: right; font-family: monospace; color: ${Number(it.shortageMeters || 0) > 0 ? '#dc2626' : '#64748b'}; font-weight: 700;">
        ${Number(it.shortageMeters || 0) > 0 ? `-${it.shortageMeters} m` : '0 m'}
      </td>
    </tr>
  `
    )
    .join('');

  const opsPaper = resolveDocumentPaperProfile(settings, 'operations');

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>GRN_${escapeHtml(grn.grnNumber)}</title>
        <style>
          @page { size: ${opsPaper.pageCssSize}; margin: ${opsPaper.pageMarginCss}; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 20px;
            background: #ffffff;
            font-size: 12px;
          }
          .card { border: 2px solid #0f172a; border-radius: 8px; padding: 20px; max-width: 750px; margin: 0 auto; }
          .header { text-align: center; margin-bottom: 16px; border-bottom: 2px solid #0f172a; padding-bottom: 12px; }
          .title { font-size: 20px; font-weight: 900; text-transform: uppercase; }
          .subtitle { font-size: 12px; font-weight: 700; color: #059669; text-transform: uppercase; margin-top: 4px; }
          .grid-info { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; margin-bottom: 16px; }
          th { background: #0f172a; color: #ffffff; font-size: 10px; text-transform: uppercase; padding: 8px 6px; }
          .total-box { display: flex; justify-content: space-between; border-top: 2px solid #0f172a; padding-top: 10px; font-size: 14px; font-weight: 800; }
          ${buildAdaptiveDocumentCss(opsPaper)}
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <div class="title">${storeName}</div>
            <div class="subtitle">GOODS RECEIVED NOTE (GRN)</div>
            <div style="font-family: monospace; font-size: 14px; font-weight: bold; margin-top: 4px;">GRN #: ${escapeHtml(grn.grnNumber)}</div>
          </div>

          <div class="grid-info">
            <div>
              <div><strong>Supplier:</strong> ${escapeHtml(grn.supplierName)}</div>
              <div><strong>Receipt Date:</strong> ${escapeHtml(grn.date)}</div>
              <div><strong>Warehouse / Location:</strong> ${escapeHtml(grn.locationName || 'Central Storage')}</div>
            </div>
            <div>
              <div><strong>Vendor Invoice:</strong> ${escapeHtml(grn.vendorInvoiceNumber || 'N/A')}</div>
              <div><strong>LR / Consignment #:</strong> ${escapeHtml(grn.lrNumber || 'N/A')}</div>
              <div><strong>PO Ref:</strong> ${escapeHtml(grn.poNumber || 'Direct Inward')}</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="text-align: left;">Fabric Item</th>
                <th style="text-align: center;">Billed</th>
                <th style="text-align: center;">Physical Count</th>
                <th style="text-align: center;">Accepted Stock</th>
                <th style="text-align: right;">Shortage / Defect</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <div class="total-box">
            <span>Total Accepted Volume:</span>
            <span style="color: #059669; font-family: monospace;">${Number(grn.totalAcceptedMeters || 0).toFixed(2)} Meters</span>
          </div>

          ${
            Number(grn.totalShortageMeters || 0) > 0
              ? `
            <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: bold; color: #dc2626; margin-top: 6px;">
              <span>Discrepancy Debit / Shortage Value:</span>
              <span style="font-family: monospace;">${currencySymbol}${Number(grn.totalDiscrepancyValue || 0).toFixed(2)} (${grn.totalShortageMeters} m)</span>
            </div>
          `
              : ''
          }

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 36px; padding-top: 16px; border-top: 1px dashed #cbd5e1; font-size: 11px;">
            <div style="border-top: 1px solid #0f172a; padding-top: 6px; text-align: center;">
              INWARDING OFFICER SIGNATURE<br/><span style="font-size: 9px; color: #64748b;">(Verified Physical Rolls)</span>
            </div>
            <div style="border-top: 1px solid #0f172a; padding-top: 6px; text-align: center;">
              QUALITY AUDIT INSPECTOR<br/><span style="font-size: 9px; color: #64748b;">(Fabric Defect &amp; GSM Certification)</span>
            </div>
          </div>
        </div>
      </body>
    </html>
  `;
}

/**
 * Generates printable HTML for Tailoring Job Card & Measurement Pattern
 */
export function generateTailoringJobCardHtml(
  order: TailoringOrder,
  settings: StoreSettings
): string {
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');
  const currency = getCurrencySymbol(settings);
  const measurements = order.measurements || {};
  const measHtml = Object.entries(measurements)
    .map(
      ([k, v]) => `
    <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 4px; padding: 6px 8px; font-family: monospace;">
      <span style="color: #64748b; font-size: 10px; text-transform: uppercase;">${escapeHtml(k)}:</span>
      <strong style="color: #0f172a; font-size: 13px; margin-left: 4px;">${escapeHtml(v)}</strong>
    </div>
  `
    )
    .join('');

  const opsPaper = resolveDocumentPaperProfile(settings, 'operations');

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>JobCard_${escapeHtml(order.orderNumber)}</title>
        <style>
          @page { size: ${opsPaper.pageCssSize}; margin: ${opsPaper.pageMarginCss}; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 20px;
            background: #ffffff;
            font-size: 12px;
          }
          .card { border: 2px solid #0f172a; border-radius: 8px; padding: 20px; max-width: 700px; margin: 0 auto; }
          .header { text-align: center; margin-bottom: 16px; border-bottom: 2px solid #0f172a; padding-bottom: 12px; }
          .title { font-size: 20px; font-weight: 900; text-transform: uppercase; }
          .subtitle { font-size: 12px; font-weight: 700; color: #4338ca; text-transform: uppercase; margin-top: 4px; }
          .grid-info { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
          .meas-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 8px; margin-bottom: 16px; }
          .total-box { display: flex; justify-content: space-between; border-top: 2px solid #0f172a; padding-top: 10px; font-size: 14px; font-weight: 800; }
          ${buildAdaptiveDocumentCss(opsPaper)}
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <div class="title">${storeName}</div>
            <div class="subtitle">MASTER TAILOR JOB-WORK SLIP &amp; PATTERN RECORD</div>
            <div style="font-family: monospace; font-size: 14px; font-weight: bold; margin-top: 4px;">ORDER #: ${escapeHtml(order.orderNumber)}</div>
          </div>

          <div class="grid-info">
            <div>
              <div><strong>Client Name:</strong> ${escapeHtml(order.customerName)}</div>
              <div><strong>Phone Number:</strong> ${escapeHtml(order.customerPhone)}</div>
              <div><strong>Garment Type:</strong> ${escapeHtml(order.garmentType)}</div>
            </div>
            <div>
              <div><strong>Assigned Tailor:</strong> ${escapeHtml(order.assignedTailorName || 'Master Tailor')}</div>
              <div><strong>Trial Date:</strong> ${escapeHtml(order.trialDate || 'N/A')}</div>
              <div><strong>Delivery Commitment:</strong> <strong style="color: #4338ca;">${escapeHtml(order.deliveryDate)}</strong></div>
            </div>
          </div>

          <div style="font-weight: 800; font-size: 11px; text-transform: uppercase; color: #334155; margin-bottom: 4px;">
            BODY MEASUREMENTS CHART (INCHES)
          </div>
          <div class="meas-grid">
            ${measHtml || '<div style="grid-column: span 4; color: #94a3b8; font-style: italic;">No specific measurements recorded.</div>'}
          </div>

          ${
            order.specialInstructions
              ? `
            <div style="background: #fefce8; border: 1px solid #fef08a; padding: 10px; border-radius: 6px; font-size: 11px; margin-bottom: 16px; color: #854d0e;">
              <strong>Special Tailoring Instructions &amp; Neck/Pocket Details:</strong><br/>
              ${escapeHtml(order.specialInstructions)}
            </div>
          `
              : ''
          }

          <div class="total-box">
            <span>Stitching &amp; Finishing Bill:</span>
            <span>${currency}${Number(order.totalAmount || 0).toFixed(2)}</span>
          </div>

          <div style="display: flex; justify-content: space-between; font-size: 12px; margin-top: 4px;">
            <span>Advance Paid: ${currency}${Number((order.totalAmount || 0) - (order.balanceDue || 0)).toFixed(2)}</span>
            <span style="font-weight: bold; color: #dc2626;">Balance Due at Delivery: ${currency}${Number(order.balanceDue || 0).toFixed(2)}</span>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 36px; padding-top: 16px; border-top: 1px dashed #cbd5e1; font-size: 11px;">
            <div style="border-top: 1px solid #0f172a; padding-top: 6px; text-align: center;">
              CLIENT SIGN-OFF (MEASUREMENT VERIFIED)
            </div>
            <div style="border-top: 1px solid #0f172a; padding-top: 6px; text-align: center;">
              MASTER CUTTER &amp; STITCHER SIGNATURE
            </div>
          </div>
        </div>
      </body>
    </html>
  `;
}

/**
 * Generates printable HTML for Fabric Remnant Clearance Sticker
 */
export function generateRemnantStickerHtml(
  remnant: FabricRemnant,
  settings: StoreSettings,
  currencySymbol: string = (settings as any)?.currencySymbol || 'Rs'
): string {
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Remnant_${escapeHtml((remnant as any).pieceCode || remnant.barcode)}</title>
        <style>
          @page { size: 60mm 40mm; margin: 2mm; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            color: #000;
            background: #fff;
            width: 56mm;
            margin: 0 auto;
            padding: 4px;
            text-align: center;
          }
          .store { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
          .badge { background: #000; color: #fff; font-size: 9px; font-weight: 800; padding: 2px 4px; border-radius: 3px; display: inline-block; margin: 2px 0; }
          .name { font-size: 11px; font-weight: 700; line-height: 1.2; margin: 2px 0; }
          .length { font-size: 10px; color: #333; }
          .barcode-box { border: 1px solid #000; padding: 4px; margin: 4px 0; font-family: monospace; font-size: 11px; font-weight: bold; }
          .price { font-size: 15px; font-weight: 900; color: #000; }
          .orig { font-size: 8px; color: #666; text-decoration: line-through; }
        </style>
      </head>
      <body>
        <div class="store">${storeName}</div>
        <div class="badge">REMNANT CLEARANCE (${remnant.discountPercent}% OFF)</div>
        <div class="name">${escapeHtml(remnant.fabricName)}</div>
        <div class="length">Cut Piece: <strong>${remnant.lengthMeters} Meters</strong></div>
        <div class="barcode-box">
          <div style="letter-spacing: 2px; font-size: 14px;">|||||| |||| ||||||</div>
          <div>${escapeHtml(remnant.barcode)}</div>
        </div>
        <div class="price">${currencySymbol}${Number(remnant.totalDiscountedPrice || 0).toFixed(2)}</div>
        <div class="orig">Reg: ${currencySymbol}${Number((remnant.lengthMeters || 1) * (remnant.originalRetailPricePerMeter || 0)).toFixed(2)} • Final Sale</div>
      </body>
    </html>
  `;
}

/**
 * Generates printable HTML for Complete Inventory Valuation & Stock Sheet
 */
export function generateInventoryStockSheetHtml(
  fabrics: FabricItem[],
  locations: Location[],
  settings: StoreSettings
): string {
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');
  const currency = getCurrencySymbol(settings);
  const now = new Date().toLocaleString();

  let grandTotalMeters = 0;
  let grandTotalCostValue = 0;
  let grandTotalRetailValue = 0;

  const rowsHtml = fabrics
    .map((f, idx) => {
      const totalStock = Object.values(f.stockByLocation || {}).reduce((s, v) => s + (v || 0), 0);
      const costVal = totalStock * (f.costPrice || 0);
      const retVal = totalStock * (f.retailPrice || 0);

      grandTotalMeters += totalStock;
      grandTotalCostValue += costVal;
      grandTotalRetailValue += retVal;

      return `
      <tr style="border-bottom: 1px solid #cbd5e1; font-size: 10px;">
        <td style="padding: 6px 4px; font-family: monospace;">${escapeHtml(f.code)}</td>
        <td style="padding: 6px 4px; font-weight: 600;">${escapeHtml(f.name)}</td>
        <td style="padding: 6px 4px; color: #475569;">${escapeHtml(f.category)}</td>
        <td style="padding: 6px 4px; color: #475569;">${escapeHtml(f.color || 'Standard')}</td>
        <td style="padding: 6px 4px; text-align: right; font-family: monospace;">${currency}${Number(f.costPrice || 0).toFixed(2)}</td>
        <td style="padding: 6px 4px; text-align: right; font-family: monospace; font-weight: 600;">${currency}${Number(f.retailPrice || 0).toFixed(2)}</td>
        <td style="padding: 6px 4px; text-align: right; font-family: monospace; font-weight: 700;">${totalStock.toFixed(1)} ${f.unit || 'm'}</td>
        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: #4338ca; font-weight: 700;">${currency}${costVal.toFixed(2)}</td>
        <td style="padding: 6px 4px; text-align: right; font-family: monospace; color: #047857; font-weight: 700;">${currency}${retVal.toFixed(2)}</td>
      </tr>
    `;
    })
    .join('');

  const reportsPaper = resolveDocumentPaperProfile(settings, 'reports', undefined, { defaultLandscape: true });

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Inventory_Valuation_Sheet</title>
        <style>
          @page { size: ${reportsPaper.pageCssSize}; margin: ${reportsPaper.pageMarginCss}; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 16px;
            background: #ffffff;
            font-size: 11px;
          }
          .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; }
          .store { font-size: 20px; font-weight: 900; }
          .title { font-size: 13px; font-weight: 700; color: #4338ca; text-transform: uppercase; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; }
          th { background: #0f172a; color: #ffffff; font-size: 9px; text-transform: uppercase; padding: 6px 4px; }
          .summary-box { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 16px; padding: 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; }
          .sum-card { text-align: center; }
          .sum-label { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 600; }
          .sum-val { font-size: 16px; font-weight: 900; font-family: monospace; margin-top: 2px; }
          ${buildAdaptiveDocumentCss(reportsPaper)}
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="store">${storeName}</div>
            <div class="title">Complete Inventory Valuation &amp; Stock Audit Sheet</div>
          </div>
          <div style="text-align: right; font-size: 10px; color: #64748b;">
            <div>Generated: ${now}</div>
            <div>Total SKU Count: ${fabrics.length} Lines</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="text-align: left; width: 10%;">Item Code</th>
              <th style="text-align: left; width: 22%;">Fabric Name &amp; Weave</th>
              <th style="text-align: left; width: 12%;">Category</th>
              <th style="text-align: left; width: 10%;">Color / GSM</th>
              <th style="text-align: right; width: 8%;">Cost Rate</th>
              <th style="text-align: right; width: 8%;">Retail Rate</th>
              <th style="text-align: right; width: 10%;">Total In-Stock</th>
              <th style="text-align: right; width: 10%;">Cost Valuation</th>
              <th style="text-align: right; width: 10%;">Retail Valuation</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div class="summary-box">
          <div class="sum-card">
            <div class="sum-label">Total SKUs Audited</div>
            <div class="sum-val" style="color: #0f172a;">${fabrics.length}</div>
          </div>
          <div class="sum-card">
            <div class="sum-label">Total Physical Length</div>
            <div class="sum-val" style="color: #0f172a;">${grandTotalMeters.toFixed(1)} m</div>
          </div>
          <div class="sum-card">
            <div class="sum-label">Total Asset Cost Valuation</div>
            <div class="sum-val" style="color: #4338ca;">${currency}${grandTotalCostValue.toFixed(2)}</div>
          </div>
          <div class="sum-card">
            <div class="sum-label">Total Potential Retail Revenue</div>
            <div class="sum-val" style="color: #047857;">${currency}${grandTotalRetailValue.toFixed(2)}</div>
          </div>
        </div>
      </body>
    </html>
  `;
}

function buildStatementShellHtml(params: {
  title: string;
  subtitle: string;
  settings: StoreSettings;
  filterSummary: string;
  landscape?: boolean;
  paperSection?: DocumentPaperSectionKey;
  kpiHtml: string;
  tableHtml: string;
  footerLeft?: string;
}): string {
  const {
    title,
    subtitle,
    settings,
    filterSummary,
    landscape = true,
    paperSection = 'reports',
    kpiHtml,
    tableHtml,
    footerLeft,
  } = params;
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');
  const address = escapeHtml(settings.address || '');
  const phone = escapeHtml(settings.phone || '');
  const taxId = escapeHtml(settings.gstinTaxId || '');
  const now = escapeHtml(new Date().toLocaleString());
  const paperProfile = resolveDocumentPaperProfile(settings, paperSection, undefined, {
    defaultLandscape: landscape,
  });

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(title.replace(/\s+/g, '_'))}</title>
        <style>
          @page { size: ${paperProfile.pageCssSize}; margin: ${paperProfile.pageMarginCss}; }
          * { box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 12px;
            background: #ffffff;
            font-size: 11px;
            line-height: 1.4;
          }
          .header {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            border-bottom: 2px solid #0f172a;
            padding-bottom: 10px;
            margin-bottom: 12px;
          }
          .store { font-size: 19px; font-weight: 900; letter-spacing: -0.02em; }
          .store-meta { font-size: 10px; color: #475569; margin-top: 2px; }
          .doc-title { font-size: 14px; font-weight: 800; color: #1e293b; text-transform: uppercase; letter-spacing: 0.04em; }
          .doc-sub { font-size: 10px; color: #475569; margin-top: 2px; }
          .filter-bar {
            background: #f8fafc;
            border: 1px solid #cbd5e1;
            padding: 6px 10px;
            border-radius: 5px;
            font-size: 10px;
            color: #334155;
            margin-bottom: 12px;
          }
          .kpi-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 10px;
            margin-bottom: 14px;
          }
          .kpi-card {
            border: 1px solid #cbd5e1;
            background: #f8fafc;
            border-radius: 6px;
            padding: 8px 10px;
          }
          .kpi-label { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 700; letter-spacing: 0.03em; }
          .kpi-val { font-size: 15px; font-weight: 900; font-family: monospace; margin-top: 3px; color: #0f172a; }
          .kpi-sub { font-size: 9px; color: #64748b; margin-top: 2px; }
          table { width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 10px; }
          th {
            background: #0f172a;
            color: #ffffff;
            text-align: left;
            padding: 7px 6px;
            font-size: 9px;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            white-space: nowrap;
          }
          td {
            padding: 6px;
            border-bottom: 1px solid #e2e8f0;
            vertical-align: top;
          }
          tr { break-inside: avoid; }
          tbody tr:nth-child(even) { background: #f8fafc; }
          tfoot td {
            background: #eef2ff;
            font-weight: 800;
            border-top: 2px solid #0f172a;
            border-bottom: 2px solid #0f172a;
            padding: 7px 6px;
          }
          .num { text-align: right; font-family: monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
          .center { text-align: center; }
          .muted { color: #64748b; font-size: 9px; }
          .collect { color: #047857; font-weight: 700; }
          .pay { color: #be123c; font-weight: 700; }
          .footer {
            margin-top: 22px;
            padding-top: 10px;
            border-top: 1px solid #cbd5e1;
            display: flex;
            justify-content: space-between;
            font-size: 10px;
            color: #64748b;
          }
          ${buildAdaptiveDocumentCss(paperProfile)}
        </style>
      </head>
      <body>
        <div class="header store-header-block">
          <div>
            <div class="store">${storeName}</div>
            <div class="store-meta">${[address, phone ? `Tel: ${phone}` : '', taxId ? `Tax/GST ID: ${taxId}` : ''].filter(Boolean).join(' · ')}</div>
          </div>
          <div style="text-align: right;">
            <div class="doc-title">${escapeHtml(title)}</div>
            <div class="doc-sub">${escapeHtml(subtitle)}</div>
            <div class="doc-sub">Printed: ${now}</div>
          </div>
        </div>

        <div class="filter-bar">
          <strong>Applied Filters:</strong> ${escapeHtml(filterSummary || 'All Records')}
        </div>

        <div class="kpi-grid">${kpiHtml}</div>

        ${tableHtml}

        <div class="footer">
          <div>${escapeHtml(footerLeft || 'Official Accounting & Operational Audit Statement')}</div>
          <div>Verified By: _________________________ &nbsp;&nbsp; Date: _____________</div>
        </div>
      </body>
    </html>
  `;
}

/**
 * Printable Statement: Vendors & Customers — Amounts To Collect (Receivable) & To Pay (Payable)
 */
export function generatePartyBalancesStatementHtml(params: {
  rows: PartyBalanceRow[];
  totalToCollect: number;
  totalToPay: number;
  netBalance: number;
  settings: StoreSettings;
  filterSummary: string;
  statementTitle?: string;
}): string {
  const {
    rows,
    totalToCollect,
    totalToPay,
    netBalance,
    settings,
    filterSummary,
    statementTitle = 'Vendors & Customers Statement (Collect & Pay)',
  } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Listed Parties</div>
      <div class="kpi-val">${rows.length}</div>
      <div class="kpi-sub">Vendors &amp; Customers</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total To Collect (Receivable)</div>
      <div class="kpi-val collect">${currency}${totalToCollect.toFixed(2)}</div>
      <div class="kpi-sub">Customers &amp; Credits Due</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total To Pay (Payable)</div>
      <div class="kpi-val pay">${currency}${totalToPay.toFixed(2)}</div>
      <div class="kpi-sub">Suppliers &amp; Mills Due</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Position (Collect − Pay)</div>
      <div class="kpi-val ${netBalance >= 0 ? 'collect' : 'pay'}">${netBalance >= 0 ? '+' : '-'}${currency}${Math.abs(netBalance).toFixed(2)}</div>
      <div class="kpi-sub">${netBalance >= 0 ? 'Net Receivable' : 'Net Payable'}</div>
    </div>
  `;

  const totalBilled = rows.reduce((s, r) => s + r.totalBilledOrPurchased, 0);
  const totalSettled = rows.reduce((s, r) => s + r.totalPaidOrCollected, 0);

  const bodyRows = rows
    .map(
      (r, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td>
          <strong>${escapeHtml(r.name)}</strong>
          <div class="muted">${escapeHtml(r.companyOrSubtitle)}${r.city !== 'N/A' ? ` · ${escapeHtml(r.city)}` : ''}</div>
        </td>
        <td>
          <strong>${escapeHtml(r.partyRoleLabel)}</strong>
          <div class="muted">${escapeHtml(r.category)}</div>
        </td>
        <td>
          <div>${escapeHtml(r.phone)}</div>
          ${r.taxNumber !== 'N/A' ? `<div class="muted">Tax: ${escapeHtml(r.taxNumber)}</div>` : ''}
        </td>
        <td class="num">${currency}${r.totalBilledOrPurchased.toFixed(2)}</td>
        <td class="num">${currency}${r.totalPaidOrCollected.toFixed(2)}</td>
        <td class="num ${r.amountToCollect > 0 ? 'collect' : ''}">${r.amountToCollect > 0 ? `${currency}${r.amountToCollect.toFixed(2)}` : '-'}</td>
        <td class="num ${r.amountToPay > 0 ? 'pay' : ''}">${r.amountToPay > 0 ? `${currency}${r.amountToPay.toFixed(2)}` : '-'}</td>
        <td class="center">
          <strong>${escapeHtml(
            r.status === 'overdue'
              ? 'Overdue'
              : r.status === 'to_collect'
              ? 'Collect Due'
              : r.status === 'to_pay'
              ? 'Pay Due'
              : 'Settled'
          )}</strong>
          <div class="muted">${escapeHtml(r.paymentTermsLabel)}</div>
        </td>
      </tr>
    `
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width: 4%;">#</th>
          <th style="width: 22%;">Party Name &amp; Location</th>
          <th style="width: 14%;">Role / Category</th>
          <th style="width: 13%;">Contact &amp; Tax ID</th>
          <th class="num" style="width: 11%;">Total Billed / Inv</th>
          <th class="num" style="width: 11%;">Paid / Collected</th>
          <th class="num" style="width: 10%;">To Collect (+)</th>
          <th class="num" style="width: 10%;">To Pay (-)</th>
          <th class="center" style="width: 9%;">Status</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="9" class="center">No matching party balances found for the selected filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="4">CONSOLIDATED STATEMENT TOTALS (${rows.length} ACCOUNTS)</td>
          <td class="num">${currency}${totalBilled.toFixed(2)}</td>
          <td class="num">${currency}${totalSettled.toFixed(2)}</td>
          <td class="num collect">${currency}${totalToCollect.toFixed(2)}</td>
          <td class="num pay">${currency}${totalToPay.toFixed(2)}</td>
          <td class="center ${netBalance >= 0 ? 'collect' : 'pay'}">${netBalance >= 0 ? '+' : '-'}${currency}${Math.abs(netBalance).toFixed(2)}</td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: statementTitle,
    subtitle: 'Accounts Receivable (Collect) & Accounts Payable (Pay) Statement',
    settings,
    filterSummary,
    landscape: true,
    paperSection: 'ledgers',
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Inventory Valuation, Dead Stock & Zero-Sales Audit Report
 */
export function generateInventoryAuditStatementHtml(params: {
  rows: InventoryAuditRow[];
  totalUnitsInStock: number;
  totalCostValue: number;
  totalRetailValue: number;
  neverSoldCount: number;
  deadStockCostValue: number;
  settings: StoreSettings;
  filterSummary: string;
  statementTitle: string;
  statementSubtitle: string;
}): string {
  const {
    rows,
    totalUnitsInStock,
    totalCostValue,
    totalRetailValue,
    neverSoldCount,
    deadStockCostValue,
    settings,
    filterSummary,
    statementTitle,
    statementSubtitle,
  } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Audited SKUs &amp; Volume</div>
      <div class="kpi-val">${rows.length} SKUs</div>
      <div class="kpi-sub">${totalUnitsInStock.toFixed(1)} Total Units in Stock</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Stock Asset Cost Value</div>
      <div class="kpi-val">${currency}${totalCostValue.toFixed(2)}</div>
      <div class="kpi-sub">Total Tied-Up Capital</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Potential Retail Valuation</div>
      <div class="kpi-val collect">${currency}${totalRetailValue.toFixed(2)}</div>
      <div class="kpi-sub">Projected Gross Value</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Unsold / Dead Capital</div>
      <div class="kpi-val pay">${currency}${deadStockCostValue.toFixed(2)}</div>
      <div class="kpi-sub">${neverSoldCount} Never Sold Since Arrival</div>
    </div>
  `;

  const totalSoldAll = rows.reduce((s, r) => s + r.soldAllTime, 0);
  const totalSoldPeriod = rows.reduce((s, r) => s + r.soldInRange, 0);

  const bodyRows = rows
    .map(
      (r, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td>
          <strong>${escapeHtml(r.fabric.name)}</strong>
          <div class="muted">${escapeHtml(r.fabric.code)}${r.fabric.barcode ? ` · ${escapeHtml(r.fabric.barcode)}` : ''} · ${escapeHtml(r.fabric.category)}</div>
        </td>
        <td>
          <div>${escapeHtml(r.vendorName)}</div>
          <div class="muted">${escapeHtml(r.fabric.color || 'Std')} · ${escapeHtml(r.fabric.weave || '')}</div>
        </td>
        <td>
          <div>${escapeHtml(r.arrivalDate || 'Legacy')}</div>
          <div class="muted">${r.daysSinceArrival !== null ? `${r.daysSinceArrival}d in store` : 'Age unknown'}</div>
        </td>
        <td class="num">${r.soldAllTime.toFixed(1)}</td>
        <td class="num">${r.soldInRange.toFixed(1)}</td>
        <td class="num">${r.currentStock.toFixed(1)} ${escapeHtml(r.fabric.unit || 'm')}</td>
        <td class="num">${currency}${Number(r.fabric.costPrice || 0).toFixed(2)}</td>
        <td class="num">${currency}${r.costValue.toFixed(2)}</td>
        <td class="num collect">${currency}${r.retailValue.toFixed(2)}</td>
        <td class="center ${r.neverSoldFromArrival || r.isDeadStock || r.isOutOfStock ? 'pay' : ''}">
          ${escapeHtml(r.statusLabel)}
        </td>
      </tr>
    `
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width: 3%;">#</th>
          <th style="width: 21%;">Fabric / Item &amp; Code</th>
          <th style="width: 14%;">Vendor &amp; Attributes</th>
          <th style="width: 10%;">Arrival &amp; Age</th>
          <th class="num" style="width: 7%;">Sold Ever</th>
          <th class="num" style="width: 7%;">Sold Period</th>
          <th class="num" style="width: 9%;">In Stock</th>
          <th class="num" style="width: 7%;">Unit Cost</th>
          <th class="num" style="width: 8%;">Cost Value</th>
          <th class="num" style="width: 8%;">Retail Value</th>
          <th class="center" style="width: 10%;">Audit Status</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="11" class="center">No inventory records match the selected filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="4">INVENTORY AUDIT TOTALS (${rows.length} ITEMS)</td>
          <td class="num">${totalSoldAll.toFixed(1)}</td>
          <td class="num">${totalSoldPeriod.toFixed(1)}</td>
          <td class="num">${totalUnitsInStock.toFixed(1)}</td>
          <td class="num">-</td>
          <td class="num">${currency}${totalCostValue.toFixed(2)}</td>
          <td class="num collect">${currency}${totalRetailValue.toFixed(2)}</td>
          <td class="center">Audited</td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: statementTitle,
    subtitle: statementSubtitle,
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Vendor / Mill Retail Sales, Sell-Through & Profitability Report
 */
export function generateVendorSalesStatementHtml(params: {
  rows: VendorSalesRow[];
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { rows, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const totalRevenue = rows.reduce((s, r) => s + r.netRevenue, 0);
  const totalProfit = rows.reduce((s, r) => s + r.grossProfit, 0);
  const totalQty = rows.reduce((s, r) => s + r.metersSold, 0);
  const totalPayable = rows.reduce((s, r) => s + r.outstandingPayable, 0);

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Active Vendors Audited</div>
      <div class="kpi-val">${rows.length}</div>
      <div class="kpi-sub">${totalQty.toFixed(1)} Units Sold</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Vendor Net Sales Revenue</div>
      <div class="kpi-val">${currency}${totalRevenue.toFixed(2)}</div>
      <div class="kpi-sub">Across Filtered Sales</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Vendor Gross Profit</div>
      <div class="kpi-val collect">${currency}${totalProfit.toFixed(2)}</div>
      <div class="kpi-sub">${totalRevenue > 0 ? ((totalProfit / totalRevenue) * 100).toFixed(1) : '0.0'}% Blended Margin</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total Payable Balance</div>
      <div class="kpi-val pay">${currency}${totalPayable.toFixed(2)}</div>
      <div class="kpi-sub">Current Supplier Dues</div>
    </div>
  `;

  const bodyRows = rows
    .map(
      (r, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td>
          <strong>${escapeHtml(r.vendorName)}</strong>
          <div class="muted">${escapeHtml(r.category)} · ${escapeHtml(r.city)}</div>
        </td>
        <td class="center">${r.skuCount} SKUs / ${r.ordersCount} Orders</td>
        <td class="num">${r.metersSold.toFixed(1)}</td>
        <td class="num">${currency}${r.netRevenue.toFixed(2)}</td>
        <td class="num">${currency}${r.cogs.toFixed(2)}</td>
        <td class="num ${r.grossProfit >= 0 ? 'collect' : 'pay'}">${currency}${r.grossProfit.toFixed(2)}</td>
        <td class="num">${r.marginPercent.toFixed(1)}%</td>
        <td class="num">${r.currentStockQty.toFixed(1)} (${r.sellThroughPercent.toFixed(0)}%)</td>
        <td class="num ${r.outstandingPayable > 0 ? 'pay' : ''}">${currency}${r.outstandingPayable.toFixed(2)}</td>
      </tr>
    `
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width: 4%;">#</th>
          <th style="width: 22%;">Vendor / Mill</th>
          <th class="center" style="width: 11%;">Assortment / Orders</th>
          <th class="num" style="width: 8%;">Qty Sold</th>
          <th class="num" style="width: 10%;">Net Revenue</th>
          <th class="num" style="width: 10%;">COGS</th>
          <th class="num" style="width: 10%;">Gross Profit</th>
          <th class="num" style="width: 7%;">Margin</th>
          <th class="num" style="width: 10%;">Stock (Sell-Thru)</th>
          <th class="num" style="width: 8%;">Payable Due</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="10" class="center">No vendor records match the current filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3">CONSOLIDATED VENDOR TOTALS</td>
          <td class="num">${totalQty.toFixed(1)}</td>
          <td class="num">${currency}${totalRevenue.toFixed(2)}</td>
          <td class="num">${currency}${rows.reduce((s, r) => s + r.cogs, 0).toFixed(2)}</td>
          <td class="num collect">${currency}${totalProfit.toFixed(2)}</td>
          <td class="num">${totalRevenue > 0 ? ((totalProfit / totalRevenue) * 100).toFixed(1) : '0.0'}%</td>
          <td class="num">${rows.reduce((s, r) => s + r.currentStockQty, 0).toFixed(1)}</td>
          <td class="num pay">${currency}${totalPayable.toFixed(2)}</td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Vendor & Mill Sales Performance Statement',
    subtitle: 'Retail Revenue, Gross Margin, Inventory Sell-Through & Payables by Vendor',
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Sales Staff / Cashier Performance & Productivity Report
 */
export function generateStaffSalesStatementHtml(params: {
  rows: StaffSalesRow[];
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { rows, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const totalRevenue = rows.reduce((s, r) => s + r.netRevenue, 0);
  const totalBills = rows.reduce((s, r) => s + r.billsCount, 0);
  const totalDiscounts = rows.reduce((s, r) => s + r.discountsGranted, 0);
  const totalProfit = rows.reduce((s, r) => s + r.grossProfit, 0);

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Staff Evaluated</div>
      <div class="kpi-val">${rows.length}</div>
      <div class="kpi-sub">${totalBills} Invoices Processed</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Sales Dispatched</div>
      <div class="kpi-val">${currency}${totalRevenue.toFixed(2)}</div>
      <div class="kpi-sub">Avg Bill: ${currency}${totalBills > 0 ? (totalRevenue / totalBills).toFixed(2) : '0.00'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Gross Profit Contributed</div>
      <div class="kpi-val collect">${currency}${totalProfit.toFixed(2)}</div>
      <div class="kpi-sub">${totalRevenue > 0 ? ((totalProfit / totalRevenue) * 100).toFixed(1) : '0.0'}% Avg Margin</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Discounts Approved</div>
      <div class="kpi-val pay">${currency}${totalDiscounts.toFixed(2)}</div>
      <div class="kpi-sub">Line + Bill + Loyalty</div>
    </div>
  `;

  const bodyRows = rows
    .map(
      (r, i) => `
      <tr>
        <td class="center">${i + 1}</td>
        <td>
          <strong>${escapeHtml(r.staffName)}</strong>
          <div class="muted">${escapeHtml(r.role.replace(/_/g, ' '))} · ${escapeHtml(r.assignedLocationName)}</div>
        </td>
        <td class="num">${r.billsCount}</td>
        <td class="num">${r.returnCount} (${r.returnRatePercent.toFixed(1)}%)</td>
        <td class="num">${r.metersCut.toFixed(1)}</td>
        <td class="num">${currency}${r.grossSales.toFixed(2)}</td>
        <td class="num pay">${currency}${r.discountsGranted.toFixed(2)}</td>
        <td class="num"><strong>${currency}${r.netRevenue.toFixed(2)}</strong></td>
        <td class="num collect">${currency}${r.grossProfit.toFixed(2)}</td>
        <td class="num">${currency}${r.averageBillValue.toFixed(2)}</td>
      </tr>
    `
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width: 4%;">#</th>
          <th style="width: 21%;">Sales Staff / Cashier</th>
          <th class="num" style="width: 7%;">Bills</th>
          <th class="num" style="width: 9%;">Returns</th>
          <th class="num" style="width: 8%;">Qty Cut</th>
          <th class="num" style="width: 11%;">Gross Sales</th>
          <th class="num" style="width: 10%;">Discounts</th>
          <th class="num" style="width: 11%;">Net Revenue</th>
          <th class="num" style="width: 10%;">Gross Profit</th>
          <th class="num" style="width: 9%;">Avg Ticket</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="10" class="center">No staff sales activity found for the selected filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2">TOTALS ACROSS TEAM</td>
          <td class="num">${totalBills}</td>
          <td class="num">${rows.reduce((s, r) => s + r.returnCount, 0)}</td>
          <td class="num">${rows.reduce((s, r) => s + r.metersCut, 0).toFixed(1)}</td>
          <td class="num">${currency}${rows.reduce((s, r) => s + r.grossSales, 0).toFixed(2)}</td>
          <td class="num pay">${currency}${totalDiscounts.toFixed(2)}</td>
          <td class="num">${currency}${totalRevenue.toFixed(2)}</td>
          <td class="num collect">${currency}${totalProfit.toFixed(2)}</td>
          <td class="num">${currency}${totalBills > 0 ? (totalRevenue / totalBills).toFixed(2) : '0.00'}</td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Sales Staff & Cashier Performance Statement',
    subtitle: 'Invoices, Meterage Cut, Discount Control, Returns & Profit Contribution by Staff',
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Consolidated Sales, Payment Breakdown, Tax Slabs & Invoice Register
 */
export function generateSalesTaxStatementHtml(params: {
  sales: SaleTransaction[];
  totalRevenue: number;
  totalTax: number;
  totalDiscounts: number;
  totalMetersSold: number;
  paymentTotals: Record<string, number>;
  taxSlabTotals: Array<{ rate: number; taxable: number; tax: number }>;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const {
    sales,
    totalRevenue,
    totalTax,
    totalDiscounts,
    totalMetersSold,
    paymentTotals,
    taxSlabTotals,
    settings,
    filterSummary,
  } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Consolidated Revenue</div>
      <div class="kpi-val">${currency}${totalRevenue.toFixed(2)}</div>
      <div class="kpi-sub">${sales.length} Filtered Invoices</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Tax Accrued (GST / VAT)</div>
      <div class="kpi-val">${currency}${totalTax.toFixed(2)}</div>
      <div class="kpi-sub">Total Statutory Output Tax</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Discounts &amp; Loyalty</div>
      <div class="kpi-val pay">${currency}${totalDiscounts.toFixed(2)}</div>
      <div class="kpi-sub">Promotions &amp; Redemptions</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Volume Dispatched</div>
      <div class="kpi-val collect">${totalMetersSold.toFixed(1)} Units</div>
      <div class="kpi-sub">Avg Bill: ${currency}${sales.length > 0 ? (totalRevenue / sales.length).toFixed(2) : '0.00'}</div>
    </div>
  `;

  const summarySplitHtml = `
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
      <table>
        <thead>
          <tr><th>Payment Method</th><th class="num">Amount Collected</th></tr>
        </thead>
        <tbody>
          ${Object.entries(paymentTotals)
            .filter(([, amt]) => Math.abs(amt) > 0)
            .map(([mode, amt]) => `<tr><td>${escapeHtml(mode.toUpperCase())}</td><td class="num">${currency}${amt.toFixed(2)}</td></tr>`)
            .join('') || '<tr><td colspan="2" class="center">No payment entries</td></tr>'}
        </tbody>
      </table>
      <table>
        <thead>
          <tr><th>Tax Slab Rate</th><th class="num">Taxable Base</th><th class="num">Tax Collected</th></tr>
        </thead>
        <tbody>
          ${taxSlabTotals
            .map((sl) => `<tr><td>${sl.rate}% Tax Slab</td><td class="num">${currency}${sl.taxable.toFixed(2)}</td><td class="num">${currency}${sl.tax.toFixed(2)}</td></tr>`)
            .join('') || '<tr><td colspan="3" class="center">Zero-rated / No tax slabs applied</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  const bodyRows = sales
    .slice(0, 250)
    .map((s) => {
      const methods = getSalePaymentMethodsList(s).join(', ') || 'paid';
      return `
        <tr>
          <td><strong>${escapeHtml(s.invoiceNumber)}</strong></td>
          <td>${escapeHtml(String(s.date || '').slice(0, 16).replace('T', ' '))}</td>
          <td>
            <div>${escapeHtml(s.customerName || 'Walk-in')}</div>
            ${s.customerPhone ? `<div class="muted">${escapeHtml(s.customerPhone)}</div>` : ''}
          </td>
          <td>${escapeHtml(s.cashierName || 'Staff')}</td>
          <td class="center">${Array.isArray(s.items) ? s.items.length : 0}</td>
          <td class="num">${currency}${Number(s.subtotal || 0).toFixed(2)}</td>
          <td class="num">${currency}${Number(s.discountTotal || 0).toFixed(2)}</td>
          <td class="num">${currency}${Number(s.taxTotal || 0).toFixed(2)}</td>
          <td class="num"><strong>${currency}${Number(s.grandTotal || 0).toFixed(2)}</strong></td>
          <td class="center">${escapeHtml(methods.toUpperCase())}</td>
        </tr>
      `;
    })
    .join('');

  const tableHtml = `
    ${summarySplitHtml}
    <table>
      <thead>
        <tr>
          <th>Invoice #</th>
          <th>Date</th>
          <th>Customer</th>
          <th>Cashier</th>
          <th class="center">Lines</th>
          <th class="num">Subtotal</th>
          <th class="num">Discount</th>
          <th class="num">Tax</th>
          <th class="num">Grand Total</th>
          <th class="center">Method</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="10" class="center">No sales invoices match the selected filters.</td></tr>'}
      </tbody>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Sales, Tax & Invoice Register Statement',
    subtitle: 'Statutory Tax Breakup, Payment Reconciliation & Transaction Log',
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Peak Hours, Peak Days & Store vs Web Traffic Matrix
 */
export function generatePeakTimeAnalyticsStatementHtml(params: {
  peakReport: PeakTimeAnalyticsReport;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { peakReport, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Peak Sales Hour</div>
      <div class="kpi-val">${peakReport.peakSalesHour ? escapeHtml(peakReport.peakSalesHour.label) : 'N/A'}</div>
      <div class="kpi-sub">${peakReport.peakSalesHour ? `${peakReport.peakSalesHour.bills} bills · ${currency}${peakReport.peakSalesHour.netRevenue.toFixed(2)}` : 'No bills recorded'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Peak Store Sales Day</div>
      <div class="kpi-val collect">${peakReport.peakSalesDay ? escapeHtml(peakReport.peakSalesDay.dayName) : 'N/A'}</div>
      <div class="kpi-sub">${peakReport.peakSalesDay ? `${peakReport.peakSalesDay.revenueSharePercent.toFixed(1)}% of sales · ${currency}${peakReport.peakSalesDay.netRevenue.toFixed(2)}` : 'No bills'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Peak Online Web Window</div>
      <div class="kpi-val">${peakReport.peakWebHour ? escapeHtml(peakReport.peakWebHour.label) : 'N/A'}</div>
      <div class="kpi-sub">${peakReport.peakWebDay ? `Top Day: ${escapeHtml(peakReport.peakWebDay.dayName)} (${peakReport.peakWebDay.webSessions} visits)` : 'No web traffic'}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Weekend vs Weekday Split</div>
      <div class="kpi-val">${peakReport.weekendVsWeekday.weekendRevenueSharePercent.toFixed(1)}% Wknd</div>
      <div class="kpi-sub">${peakReport.weekendVsWeekday.weekendBills} wknd bills vs ${peakReport.weekendVsWeekday.weekdayBills} wkday bills</div>
    </div>
  `;

  const dayRows = peakReport.dayOfWeekStats
    .map(
      (d) => `
      <tr>
        <td><strong>${escapeHtml(d.dayName)}</strong> ${d.isWeekend ? '<span class="muted">(Weekend)</span>' : ''}</td>
        <td class="num">${d.bills}</td>
        <td class="num"><strong>${currency}${d.netRevenue.toFixed(2)}</strong></td>
        <td class="num collect">${currency}${d.grossProfit.toFixed(2)}</td>
        <td class="num">${d.revenueSharePercent.toFixed(1)}%</td>
        <td class="num">${currency}${d.avgTicket.toFixed(2)}</td>
        <td class="num">${d.webSessions}</td>
        <td class="num">${d.webProductViews}</td>
      </tr>
    `
    )
    .join('');

  const activeHours = peakReport.hourly24.filter(
    (h) => h.bills > 0 || h.webSessions > 0 || (h.hour >= 9 && h.hour <= 21)
  );
  const hourRows = activeHours
    .map(
      (h) => `
      <tr>
        <td><strong>${escapeHtml(h.label)}</strong></td>
        <td class="num">${h.bills}</td>
        <td class="num">${currency}${h.netRevenue.toFixed(2)}</td>
        <td class="num">${currency}${h.avgTicket.toFixed(2)}</td>
        <td class="num">${h.unitsSold.toFixed(1)}</td>
        <td class="num">${h.webSessions}</td>
        <td class="num">${h.webProductViews}</td>
        <td class="num">${h.webInquiries}</td>
      </tr>
    `
    )
    .join('');

  const tableHtml = `
    <div style="margin-bottom: 14px;">
      <table>
        <thead>
          <tr>
            <th>Day of Week</th>
            <th class="num">POS Bills</th>
            <th class="num">Net Revenue</th>
            <th class="num">Gross Profit</th>
            <th class="num">Rev Share</th>
            <th class="num">Avg Ticket</th>
            <th class="num">Web Visits</th>
            <th class="num">Web Product Views</th>
          </tr>
        </thead>
        <tbody>${dayRows}</tbody>
      </table>
    </div>
    <table>
      <thead>
        <tr>
          <th>Hour Slot</th>
          <th class="num">POS Bills</th>
          <th class="num">POS Net Revenue</th>
          <th class="num">Avg Ticket</th>
          <th class="num">Units Sold</th>
          <th class="num">Web Sessions</th>
          <th class="num">Web Views</th>
          <th class="num">Web Inquiries</th>
        </tr>
      </thead>
      <tbody>${hourRows}</tbody>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Peak Hours, Peak Days & Storefront Traffic Timing Report',
    subtitle: '24-Hour Sales Velocity, Day-of-Week Rankings, Daypart Efficiency & Online Storefront Peaks',
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Website Storefront Visitors, Product Engagement & Search Demand Gaps
 */
export function generateWebVisitorsAnalyticsStatementHtml(params: {
  report: WebsiteAnalyticsReport;
  peakWebHourLabel: string;
  peakWebDayLabel: string;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, peakWebHourLabel, peakWebDayLabel, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Storefront Visits &amp; Visitors</div>
      <div class="kpi-val">${report.totalSessions} Visits</div>
      <div class="kpi-sub">${report.uniqueVisitors} unique · ${report.returningRatePercent}% returning</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Engagement &amp; Avg Time</div>
      <div class="kpi-val collect">${report.totalProductViews} Views</div>
      <div class="kpi-sub">Avg session: ${escapeHtml(formatDuration(report.avgSessionDurationSec))} · ${report.totalInquiries} inquiries</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Peak Online Timing</div>
      <div class="kpi-val">${escapeHtml(peakWebHourLabel)}</div>
      <div class="kpi-sub">Peak Day: ${escapeHtml(peakWebDayLabel)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Catalog Search Gaps</div>
      <div class="kpi-val ${report.unmatchedSearchTermsCount > 0 ? 'pay' : ''}">${report.unmatchedSearchTermsCount} Unmatched</div>
      <div class="kpi-sub">${report.totalSearchEvents} total searches across ${report.uniqueSearchTermsCount} terms</div>
    </div>
  `;

  const topProducts = report.productRankings.filter((p) => p.views > 0).slice(0, 25);
  const productRows = topProducts
    .map(
      (p, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td><strong>${escapeHtml(p.fabricName)}</strong><div class="muted">${escapeHtml(p.fabricCode)} · ${escapeHtml(p.category)}</div></td>
        <td class="num">${p.views}</td>
        <td class="num">${escapeHtml(formatDuration(p.durationSeconds))}</td>
        <td class="num">${escapeHtml(formatDuration(p.avgViewDurationSec))}</td>
        <td class="num">${p.inquiries}</td>
        <td class="num">${p.totalStock.toFixed(1)}</td>
        <td class="num">${currency}${p.retailPrice.toFixed(2)}</td>
      </tr>
    `
    )
    .join('');

  const searchRows = report.customerSearchInsights
    .slice(0, 25)
    .map(
      (q) => `
      <tr>
        <td><strong>"${escapeHtml(q.query)}"</strong></td>
        <td class="num">${q.count}</td>
        <td class="num">${q.matchingProductsCount}</td>
        <td class="center ${q.hasCatalogMatch ? 'collect' : 'pay'}">${q.hasCatalogMatch ? 'Matched' : 'Zero-Match Gap'}</td>
      </tr>
    `
    )
    .join('');

  const tableHtml = `
    <div style="margin-bottom: 14px;">
      <table>
        <thead>
          <tr>
            <th class="center">#</th>
            <th>Product Viewed on Storefront</th>
            <th class="num">Views</th>
            <th class="num">Total Time</th>
            <th class="num">Avg View</th>
            <th class="num">Inquiries</th>
            <th class="num">Stock</th>
            <th class="num">Retail Price</th>
          </tr>
        </thead>
        <tbody>${productRows || '<tr><td colspan="8" class="center">No viewed products in selected scope.</td></tr>'}</tbody>
      </table>
    </div>
    <table>
      <thead>
        <tr>
          <th>Customer Search Term</th>
          <th class="num">Searches</th>
          <th class="num">Catalog Matches</th>
          <th class="center">Demand Status</th>
        </tr>
      </thead>
      <tbody>${searchRows || '<tr><td colspan="4" class="center">No customer searches logged in selected scope.</td></tr>'}</tbody>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Website Storefront Visitor & Search Demand Report',
    subtitle: 'Online Traffic Timing, Device Mix, Product Views & Unmatched Search Opportunities',
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Consolidated Enterprise Operations Pulse
 */
export function generateOperationsPulseStatementHtml(params: {
  pulse: OperationalPulseSummary;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { pulse, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Wholesale &amp; Tailoring Book</div>
      <div class="kpi-val">${currency}${(pulse.wholesale.totalValue + pulse.tailoring.totalValue).toFixed(2)}</div>
      <div class="kpi-sub">B2B: ${pulse.wholesale.orderCount} · Tailoring: ${pulse.tailoring.orderCount}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Cheques &amp; Hand Float</div>
      <div class="kpi-val">${currency}${(pulse.cheques.receivedPendingValue + pulse.handExchanges.givenPendingBalance).toFixed(2)}</div>
      <div class="kpi-sub">${pulse.cheques.bouncedCount} bounced cheques · ${pulse.handExchanges.openCount} open exchanges</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">POS Shifts &amp; Cash Variance</div>
      <div class="kpi-val ${pulse.shifts.totalCashDiscrepancy < 0 ? 'pay' : ''}">${currency}${pulse.shifts.totalCashDiscrepancy.toFixed(2)}</div>
      <div class="kpi-sub">${pulse.shifts.totalShifts} shifts · ${pulse.shifts.unresolvedFloatAlertsCount} open float alerts</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Returns &amp; Exchange Retention</div>
      <div class="kpi-val collect">${pulse.returnsSummary.exchangeConversionPercent.toFixed(1)}% Exch</div>
      <div class="kpi-sub">${pulse.returnsSummary.totalReturns} total returns · Net outflow ${currency}${pulse.returnsSummary.netOutflow.toFixed(2)}</div>
    </div>
  `;

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th>Operational Module</th>
          <th class="num">Total Volume / Records</th>
          <th class="num">Active / Open Queue</th>
          <th class="num">Value / Exposure</th>
          <th class="num">Outstanding / Risk</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Wholesale B2B Orders</strong></td>
          <td class="num">${pulse.wholesale.orderCount} orders (${pulse.wholesale.totalMetersOrRolls.toFixed(1)} u)</td>
          <td class="num">${pulse.wholesale.activePipelineCount} in pipeline</td>
          <td class="num">${currency}${pulse.wholesale.totalValue.toFixed(2)}</td>
          <td class="num pay">${currency}${pulse.wholesale.outstandingBalance.toFixed(2)} due</td>
        </tr>
        <tr>
          <td><strong>Custom Tailoring &amp; Stitching</strong></td>
          <td class="num">${pulse.tailoring.orderCount} jobs (${pulse.tailoring.readyCount} ready)</td>
          <td class="num">${pulse.tailoring.activeWorkshopCount} in stitching (${pulse.tailoring.overdueCount} overdue)</td>
          <td class="num">${currency}${pulse.tailoring.totalValue.toFixed(2)}</td>
          <td class="num pay">${currency}${pulse.tailoring.balanceDue.toFixed(2)} due</td>
        </tr>
        <tr>
          <td><strong>Post-Dated &amp; Clearing Cheques</strong></td>
          <td class="num">${pulse.cheques.totalCount} cheques</td>
          <td class="num">${pulse.cheques.receivedPendingCount} Rx / ${pulse.cheques.issuedPendingCount} Issued</td>
          <td class="num collect">${currency}${pulse.cheques.clearedValue.toFixed(2)} cleared</td>
          <td class="num pay">${pulse.cheques.bouncedCount} bounced (${currency}${pulse.cheques.bouncedValue.toFixed(2)})</td>
        </tr>
        <tr>
          <td><strong>Hand Exchanges &amp; Temporary Float</strong></td>
          <td class="num">${pulse.handExchanges.totalCount} entries</td>
          <td class="num">${pulse.handExchanges.openCount} unsettled</td>
          <td class="num">Given: ${currency}${pulse.handExchanges.givenPendingBalance.toFixed(2)}</td>
          <td class="num">Taken: ${currency}${pulse.handExchanges.takenPendingBalance.toFixed(2)}</td>
        </tr>
        <tr>
          <td><strong>POS Cashier Shifts &amp; Z-Reports</strong></td>
          <td class="num">${pulse.shifts.totalShifts} shifts</td>
          <td class="num">${pulse.shifts.openShiftsCount} active · ${pulse.shifts.shortageShiftsCount} short</td>
          <td class="num">${currency}${pulse.shifts.totalCashDiscrepancy.toFixed(2)} net diff</td>
          <td class="num pay">${pulse.shifts.unresolvedFloatAlertsCount} alerts (${currency}${pulse.shifts.floatDiscrepancyTotal.toFixed(2)})</td>
        </tr>
        <tr>
          <td><strong>Inter-Branch Transfers &amp; Remnants</strong></td>
          <td class="num">${pulse.transfers.totalTransfersCount} transfers (${pulse.transfers.totalTransferredMeters.toFixed(1)}m)</td>
          <td class="num">${pulse.transfers.inTransitCount} in-transit · ${pulse.remnants.availableCount} remnants</td>
          <td class="num collect">Remnants sold: ${currency}${pulse.remnants.soldRecoveredValue.toFixed(2)}</td>
          <td class="num">${pulse.transfers.discrepancyTransfersCount} transfer variances</td>
        </tr>
        <tr>
          <td><strong>Storefront Live Chats &amp; Returns</strong></td>
          <td class="num">${pulse.chats.totalCount} chats · ${pulse.returnsSummary.totalReturns} returns</td>
          <td class="num">${pulse.chats.pendingCashierCount} pending reply</td>
          <td class="num">${pulse.chats.responseRatePercent.toFixed(0)}% chat reply rate</td>
          <td class="num pay">Net return outflow: ${currency}${pulse.returnsSummary.netOutflow.toFixed(2)}</td>
        </tr>
      </tbody>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'All-Operations Enterprise Pulse Statement',
    subtitle: 'Wholesale, Tailoring, Cheques, Hand Exchanges, Shifts, Transfers, Remnants & Returns Audit',
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Generates printable Deferred Return Credit Voucher Slip with scannable Code-128 SVG barcode.
 * Valid for redemption at ANY branch (same branch or cross-branch).
 */
export function generateReturnVoucherSlipHtml(
  voucher: ReturnVoucher,
  settings: StoreSettings,
  location?: Location
): string {
  const storeName = escapeHtml((settings as any).storeName || settings.businessName || 'Textile Hub');
  const currency = getCurrencySymbol(settings);
  const barcodeSvg = generateBarcodeSvg(voucher.barcode || voucher.voucherNumber, 240, 56, false);

  const itemsHtml = (voucher.returnedItems || [])
    .map(
      (item, idx) => `
      <tr style="border-bottom: 1px dashed #cbd5e1;">
        <td style="padding: 6px 4px; color: #0f172a;">
          <div style="font-weight: 700;">${idx + 1}. ${escapeHtml(item.fabricName)}</div>
          <div style="font-size: 10px; color: #475569; font-family: monospace;">
            ${escapeHtml(item.fabricCode)}${
              item.variantColor || item.variantSize
                ? ` · Variant: ${escapeHtml([item.variantColor, item.variantSize].filter(Boolean).join(' / '))}`
                : ''
            }
          </div>
        </td>
        <td style="padding: 6px 4px; text-align: center; font-family: monospace; font-weight: 600;">
          ${Number(item.quantity || 0)} ${escapeHtml(item.unit || 'm')}
        </td>
        <td style="padding: 6px 4px; text-align: right; font-family: monospace;">
          ${currency}${Number(item.unitPrice || 0).toFixed(2)}
        </td>
        <td style="padding: 6px 4px; text-align: right; font-family: monospace; font-weight: 700;">
          ${currency}${Number(item.refundSubtotal || 0).toFixed(2)}
        </td>
      </tr>
    `
    )
    .join('');

  const rvPaper = resolveDocumentPaperProfile(settings, 'returnVoucher', location);

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Return_Credit_Voucher_${escapeHtml(voucher.voucherNumber)}</title>
        <style>
          @page { size: ${rvPaper.pageCssSize}; margin: ${rvPaper.pageMarginCss}; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            margin: 0 auto;
            padding: ${rvPaper.isThermal ? '6px 4px' : '12px'};
            background: #ffffff;
            font-size: ${rvPaper.baseFontSizePx}px;
            max-width: ${rvPaper.isThermal ? rvPaper.containerWidthCss : '100%'};
          }
          .slip {
            max-width: ${rvPaper.isThermal ? rvPaper.containerWidthCss : rvPaper.isA5 ? '520px' : '680px'};
            margin: 0 auto;
            border: 2px solid #0f172a;
            border-radius: 6px;
            padding: ${rvPaper.is58mm ? '8px' : '14px'};
          }
          .header {
            text-align: center;
            border-bottom: 1.5px dashed #0f172a;
            padding-bottom: 10px;
            margin-bottom: 10px;
          }
          .store { font-size: 16px; font-weight: 900; letter-spacing: 0.4px; text-transform: uppercase; }
          .badge {
            display: inline-block;
            margin-top: 5px;
            padding: 3px 10px;
            background: #0f172a;
            color: #fff;
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 0.8px;
            text-transform: uppercase;
            border-radius: 4px;
          }
          .barcode-box {
            text-align: center;
            padding: 10px 8px;
            margin: 10px 0;
            border: 1.5px solid #0f172a;
            border-radius: 6px;
            background: #f8fafc;
          }
          .voucher-code {
            font-family: monospace;
            font-size: 15px;
            font-weight: 900;
            letter-spacing: 1.2px;
            margin-top: 4px;
            color: #0f172a;
          }
          .meta {
            font-size: 10.5px;
            line-height: 1.45;
            margin-bottom: 10px;
            border-bottom: 1px dashed #cbd5e1;
            padding-bottom: 8px;
          }
          .meta-row { display: flex; justify-content: space-between; gap: 8px; }
          table { width: 100%; border-collapse: collapse; font-size: 10.5px; margin-bottom: 10px; }
          th {
            background: #f1f5f9;
            color: #0f172a;
            text-align: left;
            padding: 5px 4px;
            font-size: 9.5px;
            text-transform: uppercase;
            border-bottom: 1.5px solid #0f172a;
          }
          .credit-box {
            border-top: 2px solid #0f172a;
            border-bottom: 2px solid #0f172a;
            padding: 8px 4px;
            margin: 8px 0;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 14px;
            font-weight: 900;
          }
          .cross-branch-note {
            background: #f1f5f9;
            border: 1px dashed #475569;
            padding: 7px 8px;
            font-size: 9.5px;
            line-height: 1.35;
            text-align: center;
            font-weight: 700;
            margin-top: 8px;
          }
          @media print {
            body { padding: 0; }
            .slip { border-width: 1.5px; }
          }
          ${buildAdaptiveDocumentCss(rvPaper)}
        </style>
      </head>
      <body>
        <div class="slip">
          <div class="header">
            <div class="store">${storeName}</div>
            <div style="font-size: 10px; color: #475569; margin-top: 2px;">
              ${escapeHtml(location?.name || voucher.originLocationName)}
            </div>
            <div class="badge">RETURN CREDIT VOUCHER</div>
          </div>

          <div class="barcode-box">
            <div style="display: flex; justify-content: center;">${barcodeSvg}</div>
            <div class="voucher-code">${escapeHtml(voucher.voucherNumber)}</div>
            <div style="font-size: 9px; color: #475569; margin-top: 2px;">
              Scan at any POS counter to view items & redeem credit
            </div>
          </div>

          <div class="meta">
            <div class="meta-row"><span>Issued Date:</span><strong>${escapeHtml(voucher.issuedDate)}</strong></div>
            <div class="meta-row"><span>Issued Branch:</span><strong>${escapeHtml(voucher.originLocationName)} (${escapeHtml(voucher.originBranchCode)})</strong></div>
            <div class="meta-row"><span>Customer:</span><strong>${escapeHtml(voucher.customerName)}</strong></div>
            ${voucher.customerPhone ? `<div class="meta-row"><span>Phone:</span><strong>${escapeHtml(voucher.customerPhone)}</strong></div>` : ''}
            ${voucher.originalInvoiceNumber ? `<div class="meta-row"><span>Original Bill:</span><strong>#${escapeHtml(voucher.originalInvoiceNumber)}</strong></div>` : ''}
            <div class="meta-row"><span>Processed By:</span><strong>${escapeHtml(voucher.issuedBy)}</strong></div>
            ${voucher.expiresAt ? `<div class="meta-row"><span>Valid Until:</span><strong>${escapeHtml(voucher.expiresAt)}</strong></div>` : ''}
          </div>

          <table>
            <thead>
              <tr>
                <th>Returned Item</th>
                <th style="text-align: center;">Qty</th>
                <th style="text-align: right;">Rate</th>
                <th style="text-align: right;">Value</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <div class="credit-box">
            <span>STORE CREDIT VALUE</span>
            <span style="font-family: monospace;">${currency}${Number(voucher.totalCreditAmount || 0).toFixed(2)}</span>
          </div>
          <div class="meta-row" style="font-size: 11px; font-weight: 700; padding: 0 4px;">
            <span>Remaining Redeemable Balance:</span>
            <span style="font-family: monospace;">${currency}${Number(voucher.remainingBalance || 0).toFixed(2)}</span>
          </div>

          ${
            voucher.notes
              ? `<div style="margin-top: 6px; font-size: 9.5px; color: #334155;"><strong>Notes:</strong> ${escapeHtml(voucher.notes)}</div>`
              : ''
          }

          <div class="cross-branch-note">
            ✦ REDEEMABLE AT ANY BRANCH ✦<br/>
            Returned goods have been restocked. Present this barcode at any branch checkout to redeem full or partial value against future purchases.
          </div>
        </div>
      </body>
    </html>
  `;
}

/**
 * Printable Statement: Enterprise System Alerts & Risk Audit Ledger
 */
export function generateSystemAlertsStatementHtml(params: {
  rows: SystemAlertRecord[];
  summary: {
    total: number;
    active: number;
    resolved: number;
    cleared: number;
    criticalActive: number;
    securityActive: number;
    floatActive: number;
    operationalActive: number;
  };
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { rows, summary, settings, filterSummary } = params;

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Total DB Alerts (Scoped)</div>
      <div class="kpi-val">${summary.total}</div>
      <div class="kpi-sub">${summary.active} Active · ${summary.resolved} Resolved · ${summary.cleared} Cleared</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Critical Active Alerts</div>
      <div class="kpi-val ${summary.criticalActive > 0 ? 'pay' : 'collect'}">${summary.criticalActive}</div>
      <div class="kpi-sub">Immediate managerial audit focus</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Security &amp; Float Risks</div>
      <div class="kpi-val ${summary.securityActive + summary.floatActive > 0 ? 'pay' : ''}">${summary.securityActive + summary.floatActive}</div>
      <div class="kpi-sub">Security: ${summary.securityActive} · Float: ${summary.floatActive}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Operational Exposure</div>
      <div class="kpi-val">${summary.operationalActive}</div>
      <div class="kpi-sub">Low stock, dues, receivables &amp; cheques</div>
    </div>
  `;

  const bodyRows = rows
    .slice(0, 300)
    .map(
      (r) => `
      <tr>
        <td style="font-family:monospace;font-size:9px;">${escapeHtml((r.createdAt || '').replace('T', ' ').slice(0, 16))}</td>
        <td><span style="text-transform:uppercase;font-weight:700;">${escapeHtml(r.sourceType.replace('_', ' '))}</span><br/><span style="color:#64748b;font-size:9px;">${escapeHtml(getAlertCategoryLabel(r.category))}</span></td>
        <td style="text-transform:uppercase;font-weight:700;color:${r.severity === 'critical' ? '#b91c1c' : r.severity === 'warning' ? '#b45309' : '#334155'};">${escapeHtml(r.severity)}</td>
        <td style="text-transform:uppercase;font-weight:700;color:${r.status === 'active' ? '#b91c1c' : r.status === 'resolved' ? '#047857' : '#64748b'};">${escapeHtml(r.status)}</td>
        <td><strong>${escapeHtml(r.title)}</strong><br/><span style="color:#475569;font-size:9px;">${escapeHtml(r.summary)}</span></td>
        <td>${escapeHtml(r.locationName || r.locationId)}</td>
        <td>${escapeHtml(r.operatorName || 'System')}</td>
        <td class="num">${escapeHtml(r.metricPrimary || '-')}</td>
        <td>${escapeHtml(r.resolvedBy || r.clearedBy || '-')}${r.resolutionNotes ? `<br/><span style="color:#475569;font-size:8.5px;">${escapeHtml(r.resolutionNotes)}</span>` : ''}</td>
      </tr>
    `
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th>Timestamp</th>
          <th>Source / Category</th>
          <th>Severity</th>
          <th>Status</th>
          <th>Headline &amp; Summary</th>
          <th>Branch</th>
          <th>Staff / Origin</th>
          <th class="num">Metric</th>
          <th>Resolution / Audit Notes</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="9" style="text-align:center;color:#64748b;padding:18px;">No database alerts match selected filters.</td></tr>'}
      </tbody>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Enterprise Alerts & Risk Audit DB Statement',
    subtitle: 'Unified Database Record of Security Anomalies, Float Variances & Operational Risks',
    settings,
    filterSummary,
    landscape: true,
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Customer Statement (Single Customer Ledger or All Customers Summary)
 */
export function generateCustomerStatementHtml(params: {
  report: CustomerStatementReport;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));
  const isSingle = Boolean(report.selectedCustomerId !== 'all' && (report.selectedCustomer || report.selectedCreditAccount));
  const custName = report.selectedCustomer?.name || report.selectedCreditAccount?.customerName || 'Customer';
  const custPhone = report.selectedCustomer?.phone || report.selectedCreditAccount?.customerPhone || '';

  const kpiHtml = isSingle
    ? `
      <div class="kpi-card">
        <div class="kpi-label">Opening Receivable</div>
        <div class="kpi-val">${currency}${report.openingBalance.toFixed(2)}</div>
        <div class="kpi-sub">${escapeHtml(custName)}${custPhone ? ` · ${escapeHtml(custPhone)}` : ''}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Billed in Period</div>
        <div class="kpi-val">${currency}${report.periodBilled.toFixed(2)}</div>
        <div class="kpi-sub">Credit Billed: ${currency}${report.periodCreditBilled.toFixed(2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Payments &amp; Returns</div>
        <div class="kpi-val collect">${currency}${(report.periodCollected + report.periodReturns).toFixed(2)}</div>
        <div class="kpi-sub">Paid: ${currency}${report.periodCollected.toFixed(2)} · Ret: ${currency}${report.periodReturns.toFixed(2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Closing Balance Due</div>
        <div class="kpi-val ${report.closingBalance > 0 ? 'pay' : 'collect'}">${currency}${report.closingBalance.toFixed(2)}</div>
        <div class="kpi-sub">${report.entries.length} transaction(s) in scope</div>
      </div>
    `
    : `
      <div class="kpi-card">
        <div class="kpi-label">Customer Accounts</div>
        <div class="kpi-val">${report.totals.customersCount}</div>
        <div class="kpi-sub">Period: ${escapeHtml(report.dateRangeLabel)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Billed in Period</div>
        <div class="kpi-val">${currency}${report.totals.totalBilled.toFixed(2)}</div>
        <div class="kpi-sub">Opening: ${currency}${report.totals.totalOpening.toFixed(2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Collected</div>
        <div class="kpi-val collect">${currency}${report.totals.totalCollected.toFixed(2)}</div>
        <div class="kpi-sub">Returns: ${currency}${report.totals.totalReturns.toFixed(2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Closing Receivable Due</div>
        <div class="kpi-val ${report.totals.totalClosingReceivable > 0 ? 'pay' : 'collect'}">${currency}${report.totals.totalClosingReceivable.toFixed(2)}</div>
        <div class="kpi-sub">Collectible AR Balance</div>
      </div>
    `;

  const tableHtml = isSingle
    ? `
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Reference #</th>
            <th>Type</th>
            <th>Mode / Branch</th>
            <th>Particulars</th>
            <th class="num">Billed (+)</th>
            <th class="num">Paid / Ret (-)</th>
            <th class="num">Running Bal</th>
          </tr>
        </thead>
        <tbody>
          ${
            report.entries
              .map(
                (e) => `
              <tr>
                <td style="font-family:monospace;">${escapeHtml(String(e.date).slice(0, 10))}</td>
                <td style="font-family:monospace;font-weight:700;">${escapeHtml(e.referenceNumber)}</td>
                <td>${escapeHtml(e.typeLabel)}</td>
                <td>${escapeHtml(e.paymentMethod)}<div class="muted">${escapeHtml(e.branchName)}</div></td>
                <td>${escapeHtml(e.particulars)}</td>
                <td class="num">${e.debitAmount > 0 ? `${currency}${e.debitAmount.toFixed(2)}` : '-'}</td>
                <td class="num collect">${e.creditAmount > 0 ? `${currency}${e.creditAmount.toFixed(2)}` : '-'}</td>
                <td class="num ${e.runningBalance > 0 ? 'pay' : ''}">${currency}${e.runningBalance.toFixed(2)}</td>
              </tr>`
              )
              .join('') ||
            '<tr><td colspan="8" class="center">No ledger entries found for this customer in selected dates.</td></tr>'
          }
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5">CLOSING CUSTOMER STATEMENT BALANCE (${escapeHtml(custName)})</td>
            <td class="num">${currency}${report.periodBilled.toFixed(2)}</td>
            <td class="num collect">${currency}${(report.periodCollected + report.periodReturns).toFixed(2)}</td>
            <td class="num ${report.closingBalance > 0 ? 'pay' : 'collect'}">${currency}${report.closingBalance.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
    `
    : `
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Customer Name &amp; Tier</th>
            <th>Phone &amp; City</th>
            <th class="num">Opening Bal</th>
            <th class="num">Billed</th>
            <th class="num">Collected</th>
            <th class="num">Returns</th>
            <th class="num">Closing Bal</th>
            <th class="center">Status</th>
          </tr>
        </thead>
        <tbody>
          ${
            report.summaryRows
              .map(
                (r, idx) => `
              <tr>
                <td class="center">${idx + 1}</td>
                <td><strong>${escapeHtml(r.name)}</strong><div class="muted">${escapeHtml(r.loyaltyTier)}</div></td>
                <td>${escapeHtml(r.phone)}<div class="muted">${escapeHtml(r.city)}</div></td>
                <td class="num">${currency}${r.openingBalance.toFixed(2)}</td>
                <td class="num">${currency}${r.billedInPeriod.toFixed(2)}</td>
                <td class="num collect">${currency}${r.collectedInPeriod.toFixed(2)}</td>
                <td class="num">${currency}${r.returnsInPeriod.toFixed(2)}</td>
                <td class="num ${r.closingBalance > 0 ? 'pay' : 'collect'}">${currency}${r.closingBalance.toFixed(2)}</td>
                <td class="center">${escapeHtml(r.status.toUpperCase())}</td>
              </tr>`
              )
              .join('') ||
            '<tr><td colspan="9" class="center">No matching customer accounts found.</td></tr>'
          }
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3">CONSOLIDATED CUSTOMER STATEMENT TOTALS (${report.summaryRows.length} CUSTOMERS)</td>
            <td class="num">${currency}${report.totals.totalOpening.toFixed(2)}</td>
            <td class="num">${currency}${report.totals.totalBilled.toFixed(2)}</td>
            <td class="num collect">${currency}${report.totals.totalCollected.toFixed(2)}</td>
            <td class="num">${currency}${report.totals.totalReturns.toFixed(2)}</td>
            <td class="num pay">${currency}${report.totals.totalClosingReceivable.toFixed(2)}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    `;

  return buildStatementShellHtml({
    title: isSingle ? `Customer Statement — ${custName}` : 'Consolidated Customer Statements',
    subtitle: 'Accounts Receivable Ledger, Billing, Payments & Aging Summary',
    settings,
    filterSummary,
    landscape: true,
    paperSection: 'ledgers',
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Supplier Statement (Single Vendor Ledger or All Suppliers Summary)
 */
export function generateSupplierStatementHtml(params: {
  report: SupplierStatementReport;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));
  const stmt = report.statement;
  const isSingle = Boolean(report.selectedSupplierId !== 'all' && report.selectedSupplier && stmt);
  const supName = report.selectedSupplier?.name || 'Supplier';

  const kpiHtml =
    isSingle && stmt
      ? `
      <div class="kpi-card">
        <div class="kpi-label">Opening Payable</div>
        <div class="kpi-val">${currency}${stmt.openingBalance.toFixed(2)}</div>
        <div class="kpi-sub">${escapeHtml(supName)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Purchases in Period</div>
        <div class="kpi-val">${currency}${stmt.periodPurchases.toFixed(2)}</div>
        <div class="kpi-sub">Bills &amp; Reversals</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Payments &amp; RTV Debit Notes</div>
        <div class="kpi-val collect">${currency}${(stmt.periodPayments + stmt.periodReturns).toFixed(2)}</div>
        <div class="kpi-sub">Paid: ${currency}${stmt.periodPayments.toFixed(2)} · RTV: ${currency}${stmt.periodReturns.toFixed(2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Closing Payable Due</div>
        <div class="kpi-val ${stmt.closingBalance > 0 ? 'pay' : 'collect'}">${currency}${stmt.closingBalance.toFixed(2)}</div>
        <div class="kpi-sub">${stmt.rows.length} ledger entry(s)</div>
      </div>
    `
      : `
      <div class="kpi-card">
        <div class="kpi-label">Suppliers / Mills</div>
        <div class="kpi-val">${report.totals.suppliersCount}</div>
        <div class="kpi-sub">Period: ${escapeHtml(report.dateRangeLabel)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Purchases in Period</div>
        <div class="kpi-val">${currency}${report.totals.totalPurchases.toFixed(2)}</div>
        <div class="kpi-sub">Opening: ${currency}${report.totals.totalOpeningPayable.toFixed(2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Payments &amp; Debit Notes</div>
        <div class="kpi-val collect">${currency}${(report.totals.totalPayments + report.totals.totalReturns).toFixed(2)}</div>
        <div class="kpi-sub">Paid: ${currency}${report.totals.totalPayments.toFixed(2)} · RTV: ${currency}${report.totals.totalReturns.toFixed(2)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Closing Payable</div>
        <div class="kpi-val ${report.totals.totalClosingPayable > 0 ? 'pay' : 'collect'}">${currency}${report.totals.totalClosingPayable.toFixed(2)}</div>
        <div class="kpi-sub">Vendor AP Liability</div>
      </div>
    `;

  const tableHtml =
    isSingle && stmt
      ? `
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Reference #</th>
            <th>Type</th>
            <th>Method</th>
            <th>Particulars</th>
            <th class="num">Purchase (+)</th>
            <th class="num">Paid / RTV (-)</th>
            <th class="num">Running Payable</th>
          </tr>
        </thead>
        <tbody>
          ${
            stmt.rows
              .map(
                (r) => `
              <tr>
                <td style="font-family:monospace;">${escapeHtml(r.date)}</td>
                <td style="font-family:monospace;font-weight:700;">${escapeHtml(r.referenceNumber)}</td>
                <td>${escapeHtml(r.typeLabel)}</td>
                <td>${escapeHtml(r.paymentMethodLabel)}</td>
                <td>${escapeHtml(r.particulars)}</td>
                <td class="num">${r.purchaseAmount > 0 ? `${currency}${r.purchaseAmount.toFixed(2)}` : '-'}</td>
                <td class="num collect">${r.creditOrPaidAmount > 0 ? `${currency}${r.creditOrPaidAmount.toFixed(2)}` : '-'}</td>
                <td class="num ${r.runningBalance > 0 ? 'pay' : ''}">${currency}${r.runningBalance.toFixed(2)}</td>
              </tr>`
              )
              .join('') ||
            '<tr><td colspan="8" class="center">No vendor transactions found for this period.</td></tr>'
          }
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5">CLOSING SUPPLIER STATEMENT (${escapeHtml(supName)})</td>
            <td class="num">${currency}${stmt.periodPurchases.toFixed(2)}</td>
            <td class="num collect">${currency}${(stmt.periodPayments + stmt.periodReturns).toFixed(2)}</td>
            <td class="num ${stmt.closingBalance > 0 ? 'pay' : 'collect'}">${currency}${stmt.closingBalance.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
    `
      : `
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Supplier / Mill</th>
            <th>Contact &amp; City</th>
            <th class="num">Opening AP</th>
            <th class="num">Purchases</th>
            <th class="num">Payments</th>
            <th class="num">RTV Returns</th>
            <th class="num">Closing Payable</th>
            <th class="center">Status</th>
          </tr>
        </thead>
        <tbody>
          ${
            report.summaryRows
              .map(
                (r, idx) => `
              <tr>
                <td class="center">${idx + 1}</td>
                <td><strong>${escapeHtml(r.name)}</strong><div class="muted">${escapeHtml(r.companyName)} · ${escapeHtml(r.category)}</div></td>
                <td>${escapeHtml(r.phone)}<div class="muted">${escapeHtml(r.city)}</div></td>
                <td class="num">${currency}${r.openingPayable.toFixed(2)}</td>
                <td class="num">${currency}${r.purchasesInPeriod.toFixed(2)}</td>
                <td class="num collect">${currency}${r.paymentsInPeriod.toFixed(2)}</td>
                <td class="num">${currency}${r.returnsInPeriod.toFixed(2)}</td>
                <td class="num ${r.closingPayable > 0 ? 'pay' : 'collect'}">${currency}${r.closingPayable.toFixed(2)}</td>
                <td class="center">${escapeHtml(r.status.toUpperCase())}</td>
              </tr>`
              )
              .join('') ||
            '<tr><td colspan="9" class="center">No matching suppliers found.</td></tr>'
          }
        </tbody>
        <tfoot>
          <tr>
            <td colspan="3">CONSOLIDATED SUPPLIER STATEMENT (${report.summaryRows.length} SUPPLIERS)</td>
            <td class="num">${currency}${report.totals.totalOpeningPayable.toFixed(2)}</td>
            <td class="num">${currency}${report.totals.totalPurchases.toFixed(2)}</td>
            <td class="num collect">${currency}${report.totals.totalPayments.toFixed(2)}</td>
            <td class="num">${currency}${report.totals.totalReturns.toFixed(2)}</td>
            <td class="num pay">${currency}${report.totals.totalClosingPayable.toFixed(2)}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    `;

  return buildStatementShellHtml({
    title: isSingle ? `Supplier Statement — ${supName}` : 'Consolidated Supplier Statements',
    subtitle: 'Accounts Payable Ledger, Purchase Bills, Payments & RTV Debit Notes',
    settings,
    filterSummary,
    landscape: true,
    paperSection: 'ledgers',
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Expense & Cash Outflow Audit Report
 */
export function generateExpenseReportHtml(params: {
  report: ExpenseReportResult;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Operating Expenses (P&amp;L OpEx)</div>
      <div class="kpi-val pay">${currency}${report.totals.operatingExpenseTotal.toFixed(2)}</div>
      <div class="kpi-sub">${report.totals.entryCount} voucher(s) listed</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Direct Store Expenses</div>
      <div class="kpi-val">${currency}${report.totals.directExpenseTotal.toFixed(2)}</div>
      <div class="kpi-sub">Rent, payroll, utilities &amp; overhead</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Petty Cash Expenses</div>
      <div class="kpi-val">${currency}${report.totals.pettyCashTotal.toFixed(2)}</div>
      <div class="kpi-sub">Counter till petty payouts</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Non-OpEx Outflows (Memo)</div>
      <div class="kpi-val">${currency}${report.totals.nonOpexOutflowsTotal.toFixed(2)}</div>
      <div class="kpi-sub">Supplier pays, bank deposits, refunds</div>
    </div>
  `;

  const bodyRows = report.rows
    .map(
      (r, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td style="font-family:monospace;">${escapeHtml(String(r.date).slice(0, 16).replace('T', ' '))}</td>
        <td><strong>${escapeHtml(r.categoryLabel)}</strong></td>
        <td>${escapeHtml(r.description)}</td>
        <td>${escapeHtml(r.paidTo)}</td>
        <td>${escapeHtml(r.branchName)}<div class="muted">${escapeHtml(r.handledBy)}</div></td>
        <td style="font-family:monospace;">${escapeHtml(r.referenceId)}</td>
        <td class="num pay">${currency}${r.amount.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center">#</th>
          <th>Date</th>
          <th>Category</th>
          <th>Description / Memo</th>
          <th>Paid To</th>
          <th>Branch &amp; Staff</th>
          <th>Ref #</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="8" class="center">No expense vouchers found for the selected filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="7">TOTAL SCOPED EXPENSES (${report.rows.length} VOUCHERS)</td>
          <td class="num pay">${currency}${report.totals.grandTotalOutflow.toFixed(2)}</td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Expense Audit Statement',
    subtitle: 'Operating Expenses, Petty Cash & Treasury Disbursement Log',
    settings,
    filterSummary,
    landscape: true,
    paperSection: 'reports',
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Sale Return & Exchange Report
 */
export function generateSaleReturnReportHtml(params: {
  report: SaleReturnReportResult;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Total Return Documents</div>
      <div class="kpi-val">${report.totals.returnCount}</div>
      <div class="kpi-sub">${report.totals.returnedQty.toFixed(1)} total units returned</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Gross Return / Refund Value</div>
      <div class="kpi-val pay">${currency}${report.totals.totalRefundValue.toFixed(2)}</div>
      <div class="kpi-sub">Cash: ${report.totals.cashRefundCount} · Credit/Voucher: ${report.totals.creditOrVoucherCount}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Exchange Sales Recovered</div>
      <div class="kpi-val collect">${currency}${report.totals.exchangeRecoveredValue.toFixed(2)}</div>
      <div class="kpi-sub">${report.totals.exchangeCount} exchange(s)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Return Outflow</div>
      <div class="kpi-val pay">${currency}${report.totals.netRefundOutflow.toFixed(2)}</div>
      <div class="kpi-sub">Cross-branch: ${report.totals.crossBranchCount}</div>
    </div>
  `;

  const bodyRows = report.rows
    .map(
      (r, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td style="font-family:monospace;">${escapeHtml(String(r.date).slice(0, 10))}</td>
        <td style="font-family:monospace;font-weight:700;">${escapeHtml(r.returnNumber)}<div class="muted">Orig: ${escapeHtml(r.originalInvoiceNumber)}</div></td>
        <td><strong>${escapeHtml(r.customerName)}</strong><div class="muted">${escapeHtml(r.customerPhone || '')}</div></td>
        <td>${escapeHtml(r.returnType.replace(/_/g, ' ').toUpperCase())}<div class="muted">${escapeHtml(r.settlementMethod.replace(/_/g, ' '))}</div></td>
        <td>${escapeHtml(r.branchName)}<div class="muted">${escapeHtml(r.processedBy)}</div></td>
        <td>${escapeHtml(r.reason)}</td>
        <td class="num">${r.returnedQty.toFixed(1)}</td>
        <td class="num pay">${currency}${r.totalRefundValue.toFixed(2)}</td>
        <td class="num collect">${r.exchangeRecoveredValue > 0 ? `${currency}${r.exchangeRecoveredValue.toFixed(2)}` : '-'}</td>
      </tr>`
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center">#</th>
          <th>Date</th>
          <th>Return # / Inv #</th>
          <th>Customer</th>
          <th>Return Type &amp; Mode</th>
          <th>Branch &amp; Staff</th>
          <th>Items / Reason</th>
          <th class="num">Qty</th>
          <th class="num">Refund Value</th>
          <th class="num">Exch Recovered</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="10" class="center">No sale return records found for selected filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="7">CONSOLIDATED SALE RETURN TOTALS (${report.rows.length} RETURNS)</td>
          <td class="num">${report.totals.returnedQty.toFixed(1)}</td>
          <td class="num pay">${currency}${report.totals.totalRefundValue.toFixed(2)}</td>
          <td class="num collect">${currency}${report.totals.exchangeRecoveredValue.toFixed(2)}</td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Sale Return & Exchange Statement',
    subtitle: 'Customer Refunds, Counter Return Invoices & Exchange Recovery Audit',
    settings,
    filterSummary,
    landscape: true,
    paperSection: 'reports',
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Purchase Orders, GRNs & Supplier Invoices Report
 */
export function generatePurchaseReportHtml(params: {
  report: PurchaseReportResult;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Purchase Documents</div>
      <div class="kpi-val">${report.totals.documentCount}</div>
      <div class="kpi-sub">${report.totals.totalUnitsPurchased.toFixed(1)} units purchased</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total Purchase Spend</div>
      <div class="kpi-val">${currency}${report.totals.totalPurchaseSpend.toFixed(2)}</div>
      <div class="kpi-sub">Tax: ${currency}${report.totals.totalTax.toFixed(2)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Paid / Settled</div>
      <div class="kpi-val collect">${currency}${report.totals.totalPaid.toFixed(2)}</div>
      <div class="kpi-sub">Subtotal: ${currency}${report.totals.totalSubtotal.toFixed(2)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Payable Balance Due</div>
      <div class="kpi-val ${report.totals.totalBalanceDue > 0 ? 'pay' : 'collect'}">${currency}${report.totals.totalBalanceDue.toFixed(2)}</div>
      <div class="kpi-sub">Open Supplier Dues</div>
    </div>
  `;

  const bodyRows = report.rows
    .map(
      (r, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td style="font-family:monospace;">${escapeHtml(String(r.date).slice(0, 10))}</td>
        <td style="font-family:monospace;font-weight:700;">${escapeHtml(r.docNumber)}<div class="muted">${escapeHtml(r.docTypeLabel)}</div></td>
        <td><strong>${escapeHtml(r.supplierName)}</strong></td>
        <td>${escapeHtml(r.branchName)}</td>
        <td>${escapeHtml(r.itemSummary)}</td>
        <td class="num">${r.qtyUnits.toFixed(1)}</td>
        <td class="num">${currency}${r.grandTotal.toFixed(2)}</td>
        <td class="num collect">${currency}${r.paidAmount.toFixed(2)}</td>
        <td class="num ${r.balanceDue > 0 ? 'pay' : ''}">${currency}${r.balanceDue.toFixed(2)}</td>
        <td class="center">${escapeHtml(r.status.toUpperCase())}</td>
      </tr>`
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center">#</th>
          <th>Date</th>
          <th>Doc # &amp; Type</th>
          <th>Supplier</th>
          <th>Branch</th>
          <th>Items / Summary</th>
          <th class="num">Qty</th>
          <th class="num">Total</th>
          <th class="num">Paid</th>
          <th class="num">Balance Due</th>
          <th class="center">Status</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="11" class="center">No purchase documents found for selected filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="6">CONSOLIDATED PURCHASE TOTALS (${report.rows.length} DOCUMENTS)</td>
          <td class="num">${report.totals.totalUnitsPurchased.toFixed(1)}</td>
          <td class="num">${currency}${report.totals.totalPurchaseSpend.toFixed(2)}</td>
          <td class="num collect">${currency}${report.totals.totalPaid.toFixed(2)}</td>
          <td class="num pay">${currency}${report.totals.totalBalanceDue.toFixed(2)}</td>
          <td></td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Inward Purchase & Procurement Statement',
    subtitle: 'Supplier Bills, Purchase Orders & Posted Three-Way Invoices',
    settings,
    filterSummary,
    landscape: true,
    paperSection: 'reports',
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Product Movement & Stock Flow Report
 */
export function generateProductMovementReportHtml(params: {
  report: ProductMovementReportResult;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Tracked SKUs</div>
      <div class="kpi-val">${report.totals.skuCount}</div>
      <div class="kpi-sub">Closing Stock: ${report.totals.totalClosingStock.toFixed(1)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Inward Flow (Purch + Xfer + Ret)</div>
      <div class="kpi-val collect">+${(report.totals.totalPurchasedIn + report.totals.totalTransfersIn + report.totals.totalReturnedIn).toFixed(1)}</div>
      <div class="kpi-sub">Purch: ${report.totals.totalPurchasedIn.toFixed(1)} · Ret: ${report.totals.totalReturnedIn.toFixed(1)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Outward Flow (Sold + Xfer Out)</div>
      <div class="kpi-val pay">-${(report.totals.totalSoldOut + report.totals.totalTransfersOut).toFixed(1)}</div>
      <div class="kpi-sub">Sold: ${report.totals.totalSoldOut.toFixed(1)} · Xfer Out: ${report.totals.totalTransfersOut.toFixed(1)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Period Sales &amp; Gross Profit</div>
      <div class="kpi-val collect">${currency}${report.totals.totalSalesRevenue.toFixed(2)}</div>
      <div class="kpi-sub">GP: ${currency}${report.totals.totalGrossProfit.toFixed(2)}</div>
    </div>
  `;

  const bodyRows = report.rows
    .map(
      (r, idx) => `
      <tr>
        <td class="center">${idx + 1}</td>
        <td><strong>${escapeHtml(r.name)}</strong><div class="muted">${escapeHtml(r.code)} · ${escapeHtml(r.category)}</div></td>
        <td>${escapeHtml(r.vendorName)}</td>
        <td class="num">${r.estimatedOpeningStock.toFixed(1)}</td>
        <td class="num collect">${r.purchasedInQty > 0 ? `+${r.purchasedInQty.toFixed(1)}` : '0.0'}</td>
        <td class="num">${r.transfersInQty > 0 ? `+${r.transfersInQty.toFixed(1)}` : '0.0'}</td>
        <td class="num">${r.returnedInQty > 0 ? `+${r.returnedInQty.toFixed(1)}` : '0.0'}</td>
        <td class="num pay">${r.soldOutQty > 0 ? `-${r.soldOutQty.toFixed(1)}` : '0.0'}</td>
        <td class="num">${r.transfersOutQty > 0 ? `-${r.transfersOutQty.toFixed(1)}` : '0.0'}</td>
        <td class="num"><strong>${r.closingStock.toFixed(1)}</strong> ${escapeHtml(r.unit)}</td>
        <td class="num collect">${currency}${r.salesRevenue.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center">#</th>
          <th>Product &amp; SKU</th>
          <th>Vendor</th>
          <th class="num">Est Open</th>
          <th class="num">Purch (+)</th>
          <th class="num">Xfer In (+)</th>
          <th class="num">Ret (+)</th>
          <th class="num">Sold (-)</th>
          <th class="num">Xfer Out (-)</th>
          <th class="num">Closing</th>
          <th class="num">Sales Rev</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || '<tr><td colspan="11" class="center">No product movement records match the selected filters.</td></tr>'}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="4">CONSOLIDATED PRODUCT MOVEMENT TOTALS (${report.rows.length} SKUs)</td>
          <td class="num collect">+${report.totals.totalPurchasedIn.toFixed(1)}</td>
          <td class="num">+${report.totals.totalTransfersIn.toFixed(1)}</td>
          <td class="num">+${report.totals.totalReturnedIn.toFixed(1)}</td>
          <td class="num pay">-${report.totals.totalSoldOut.toFixed(1)}</td>
          <td class="num">-${report.totals.totalTransfersOut.toFixed(1)}</td>
          <td class="num">${report.totals.totalClosingStock.toFixed(1)}</td>
          <td class="num collect">${currency}${report.totals.totalSalesRevenue.toFixed(2)}</td>
        </tr>
      </tfoot>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Product Movement & Stock Flow Statement',
    subtitle: 'SKU-Level Inward Receipts, Branch Transfers, Sales Velocity & Closing Balance',
    settings,
    filterSummary,
    landscape: true,
    paperSection: 'reports',
    kpiHtml,
    tableHtml,
  });
}

/**
 * Printable Statement: Profit & Loss (Income Statement)
 */
export function generateProfitAndLossStatementHtml(params: {
  report: ProfitAndLossReportResult;
  settings: StoreSettings;
  filterSummary: string;
}): string {
  const { report, settings, filterSummary } = params;
  const currency = escapeHtml(getCurrencySymbol(settings));
  const m = report.metrics;

  const kpiHtml = `
    <div class="kpi-card">
      <div class="kpi-label">Net Sales (Excl. Tax)</div>
      <div class="kpi-val">${currency}${m.netSalesExclTax.toFixed(2)}</div>
      <div class="kpi-sub">Gross: ${currency}${m.grossSales.toFixed(2)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net COGS</div>
      <div class="kpi-val">${currency}${m.netCogs.toFixed(2)}</div>
      <div class="kpi-sub">Sold: ${currency}${m.soldCogs.toFixed(2)} · Ret: -${currency}${m.returnedCogs.toFixed(2)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Gross Profit (${m.grossMarginPercent.toFixed(1)}%)</div>
      <div class="kpi-val ${m.grossProfit >= 0 ? 'collect' : 'pay'}">${currency}${m.grossProfit.toFixed(2)}</div>
      <div class="kpi-sub">OpEx: -${currency}${m.operatingExpenses.toFixed(2)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Operating Profit (${m.netMarginPercent.toFixed(1)}%)</div>
      <div class="kpi-val ${m.netProfit >= 0 ? 'collect' : 'pay'}">${currency}${m.netProfit.toFixed(2)}</div>
      <div class="kpi-sub">Branch: ${escapeHtml(report.branchName)}</div>
    </div>
  `;

  const bodyRows = report.lines
    .map((ln) => {
      const isSummary = ln.section === 'summary';
      const isMemo = ln.section === 'memo';
      const style = isSummary
        ? 'font-weight:800;background:#eef2ff;'
        : isMemo
        ? 'color:#64748b;font-style:italic;'
        : '';
      return `
        <tr style="${style}">
          <td style="font-family:monospace;">${escapeHtml(ln.code)}</td>
          <td>${escapeHtml(ln.label)}${ln.note ? `<div class="muted">${escapeHtml(ln.note)}</div>` : ''}</td>
          <td class="center">${escapeHtml(ln.section.toUpperCase())}</td>
          <td class="num ${ln.amount < 0 ? 'pay' : isSummary && ln.code === '9000' ? (ln.amount >= 0 ? 'collect' : 'pay') : ''}">
            ${ln.amount < 0 ? '-' : ''}${currency}${Math.abs(ln.amount).toFixed(2)}
          </td>
        </tr>
      `;
    })
    .join('');

  const tableHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:14%;">Account Code</th>
          <th style="width:52%;">Income Statement Line Item</th>
          <th class="center" style="width:14%;">Section</th>
          <th class="num" style="width:20%;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows}
      </tbody>
    </table>
  `;

  return buildStatementShellHtml({
    title: 'Profit & Loss Statement (Income Statement)',
    subtitle: `Accrual Revenue, Net COGS & Operating Expense Margin — ${report.branchName}`,
    settings,
    filterSummary,
    landscape: false,
    paperSection: 'reports',
    kpiHtml,
    tableHtml,
  });
}




