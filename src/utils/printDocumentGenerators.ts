import { StockTransferNote, DayClosingZReport, TailoringOrder, FabricRemnant, FabricItem, Location, StoreSettings } from '../types';
import { getCurrencySymbol } from './currencyUtils';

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

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>GatePass_${escapeHtml(stn.stnNumber)}</title>
        <style>
          @page { size: A4 portrait; margin: 15mm; }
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

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>ZReport_${escapeHtml(report.reportNumber)}</title>
        <style>
          @page { size: 80mm auto; margin: 3mm; }
          body {
            font-family: 'Courier New', Courier, monospace;
            font-size: 11px;
            color: #000;
            background: #fff;
            width: 74mm;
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

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>GRN_${escapeHtml(grn.grnNumber)}</title>
        <style>
          @page { size: A4 portrait; margin: 15mm; }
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

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>JobCard_${escapeHtml(order.orderNumber)}</title>
        <style>
          @page { size: A4 portrait; margin: 15mm; }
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

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Inventory_Valuation_Sheet</title>
        <style>
          @page { size: A4 landscape; margin: 10mm; }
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
