import React, { useState } from 'react';
import {
  Printer,
  X,
  Copy,
  Check,
  Download,
  Share2,
  FileText,
  Receipt,
  Smartphone,
  ExternalLink,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  ReceiptPrintData,
  generateReceiptHtml,
  generateReceiptPlainText,
  executePrintReceipt,
  executePrintReceiptWithResult,
  downloadHtmlDocument,
} from '../../utils/printReceipt';
import { getCurrencySymbol } from '../../utils/currencyUtils';

interface ReceiptPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: ReceiptPrintData | null;
  onPrintSuccess?: () => void;
}

export const ReceiptPrintModal: React.FC<ReceiptPrintModalProps> = ({
  isOpen,
  onClose,
  data,
  onPrintSuccess,
}) => {
  const { storeSettings, currentLocation, sendWhatsAppNotification } = useApp();

  const [paperFormat, setPaperFormat] = useState<'80mm' | '58mm' | 'a4'>(
    storeSettings.receiptPaperSize === 'thermal_58mm' ? '58mm' : '80mm'
  );
  const [copied, setCopied] = useState(false);
  const [printStatus, setPrintStatus] = useState<string | null>(null);
  const [popupBlobUrl, setPopupBlobUrl] = useState<string | null>(null);

  if (!isOpen || !data) return null;

  const currency = getCurrencySymbol(storeSettings);

  const effectiveSettings = {
    ...storeSettings,
    receiptPaperSize:
      paperFormat === '58mm'
        ? ('thermal_58mm' as const)
        : paperFormat === 'a4'
        ? ('a4_standard' as const)
        : ('thermal_80mm' as const),
  };

  const handlePrint = () => {
    try {
      const res = executePrintReceiptWithResult(data, effectiveSettings, currentLocation);
      if (res.blobUrl) {
        setPopupBlobUrl(res.blobUrl);
      }
      if (res.openedPopup) {
        setPrintStatus('Receipt print popup window opened with printer dialog!');
        if (onPrintSuccess) onPrintSuccess();
      } else {
        setPrintStatus('Browser blocked the automatic popup window. Click below to open:');
      }
      setTimeout(() => setPrintStatus(null), 6000);
    } catch (err) {
      console.error('Print trigger error:', err);
      const html = generateReceiptHtml(data, effectiveSettings, currentLocation);
      downloadHtmlDocument(html, `Receipt_${data.invoiceNumber || 'INV'}.html`);
      setPrintStatus('Downloaded printable HTML receipt file!');
      setTimeout(() => setPrintStatus(null), 4000);
    }
  };

  const handleDownload = () => {
    try {
      const html = generateReceiptHtml(data, effectiveSettings, currentLocation);
      const filename = `Receipt_${data.invoiceNumber || 'INV'}_${paperFormat}.html`;
      downloadHtmlDocument(html, filename);
      setPrintStatus('Receipt HTML downloaded successfully!');
      setTimeout(() => setPrintStatus(null), 2500);
    } catch (err) {
      console.error('Download error:', err);
    }
  };

  const handleCopyText = () => {
    try {
      const text = generateReceiptPlainText(data, effectiveSettings, currentLocation);
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Copy error:', err);
    }
  };

  const handleWhatsApp = () => {
    const hasTax = (data.taxTotal || 0) > 0;
    const taxTxt = hasTax ? `\nTax: ${currency} ${data.taxTotal.toFixed(2)}` : '';
    const message = `*${(storeSettings.posHeading || storeSettings.businessName || 'TAKKUFY POS').toUpperCase()} RECEIPT*\n*Invoice: ${data.invoiceNumber}*\nCustomer: ${data.customerName}\nTotal Amount: ${currency} ${data.grandTotal.toFixed(2)}${taxTxt}\nThank you for shopping with us!`;
    sendWhatsAppNotification(
      data.customerName,
      data.customerPhone || '',
      'invoice',
      message,
      data.invoiceNumber,
      true
    );
  };

  // Calculations for display
  const items = data.items || [];
  const hasReturns = items.some((it) => it.isReturn);
  const grossSales = items
    .filter((it) => !it.isReturn)
    .reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
  const grossReturns = items
    .filter((it) => it.isReturn)
    .reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);

  const storeName =
    storeSettings.posHeading || storeSettings.businessName || 'TAKKUFY POS';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl max-w-lg w-full p-4 sm:p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shadow-2xs">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  Receipt Print & Preview Popup
                </h3>
                <span className="text-[10px] font-mono bg-indigo-100 text-indigo-800 font-extrabold px-1.5 py-0.5 rounded">
                  #{data.invoiceNumber}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Direct computer print dialog, thermal spooler & paper size controller
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            title="Close popup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Paper Format Selector Tabs */}
        <div className="flex items-center justify-between gap-2 bg-slate-100 p-1 rounded-xl text-xs font-bold text-slate-600">
          <button
            type="button"
            onClick={() => setPaperFormat('80mm')}
            className={`flex-1 py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              paperFormat === '80mm'
                ? 'bg-white text-indigo-600 shadow-xs'
                : 'hover:text-slate-900'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>80mm Thermal (Standard)</span>
          </button>
          <button
            type="button"
            onClick={() => setPaperFormat('58mm')}
            className={`flex-1 py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              paperFormat === '58mm'
                ? 'bg-white text-indigo-600 shadow-xs'
                : 'hover:text-slate-900'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>58mm Mini (Compact)</span>
          </button>
          <button
            type="button"
            onClick={() => setPaperFormat('a4')}
            className={`flex-1 py-1.5 px-2 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              paperFormat === 'a4'
                ? 'bg-white text-indigo-600 shadow-xs'
                : 'hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>A4 Full Invoice</span>
          </button>
        </div>

        {/* Scrollable Receipt Slip Preview */}
        <div className="flex-1 overflow-y-auto pr-1">
          <div
            className={`mx-auto bg-amber-50/20 border border-slate-300 rounded-xl p-4 shadow-xs font-mono text-[11px] space-y-2 text-slate-900 transition-all ${
              paperFormat === '58mm'
                ? 'max-w-[270px]'
                : paperFormat === 'a4'
                ? 'max-w-full bg-white text-xs'
                : 'max-w-[340px]'
            }`}
          >
            {/* Header info */}
            <div className="text-center border-b border-dashed border-black pb-2 space-y-0.5 text-black">
              <div className="font-black text-sm tracking-wide text-black">
                {storeName.toUpperCase()}
              </div>
              {storeSettings.posSubheading && (
                <div className="text-[10px] text-black font-medium">
                  {storeSettings.posSubheading}
                </div>
              )}
              {storeSettings.address && (
                <div className="text-[10px] text-black">{storeSettings.address}</div>
              )}
              <div className="text-[10px] text-black font-semibold flex items-center justify-center gap-2 flex-wrap">
                {storeSettings.gstinTaxId && (
                  <span>Tax ID: {storeSettings.gstinTaxId}</span>
                )}
                {storeSettings.phone && <span>Ph: {storeSettings.phone}</span>}
              </div>
              <div className="text-[10px] text-black pt-0.5 font-medium">
                Terminal: {currentLocation.name}
              </div>
            </div>

            {/* Bill & Customer Meta */}
            <div className="border-b border-dashed border-black pb-1.5 space-y-0.5 text-[10px] text-black">
              <div className="flex justify-between">
                <span>Bill No: <strong className="font-bold text-black">{data.invoiceNumber}</strong></span>
                <span className="font-medium text-black">{data.date}</span>
              </div>
              <div className="flex justify-between">
                <span>Customer: <strong className="font-bold text-black">{data.customerName || 'Walk-in'}</strong></span>
                <span>Pay: <strong className="font-bold text-black">{(data.paymentMethod || 'CASH').toUpperCase()}</strong></span>
              </div>
              {data.customerPhone && (
                <div className="text-black font-medium">Ph: {data.customerPhone}</div>
              )}
            </div>

            {/* Items list */}
            <div className="border-b border-dashed border-black pb-2 space-y-1.5 text-black">
              <div className="flex justify-between font-bold text-[10px] text-black pb-1 border-b-2 border-black">
                <span className="w-1/2">Item</span>
                <span className="w-1/4 text-center">Qty x Rate</span>
                <span className="w-1/4 text-right">Net</span>
              </div>
              {items.map((it, idx) => {
                if (it.isReturn) {
                  const retTotal = it.quantity * it.unitPrice;
                  return (
                    <div
                      key={idx}
                      className="flex justify-between items-start text-black py-0.5 border-b border-dashed border-slate-200 text-[10px] gap-1"
                    >
                      <div className="w-1/2 break-words pr-1">
                        <span className="font-black text-[9px] mr-1 text-black">
                          [RET]
                        </span>
                        <span className="font-bold text-black">{it.fabric?.name || 'Returned Item'}</span>
                      </div>
                      <div className="w-1/4 text-center text-black font-medium text-[9.5px]">
                        {it.quantity} x {currency}{it.unitPrice.toFixed(0)}
                      </div>
                      <div className="w-1/4 font-extrabold text-black text-right text-[10px]">
                        -{currency}{retTotal.toFixed(2)}
                      </div>
                    </div>
                  );
                }

                const lineGross = it.quantity * it.unitPrice;
                const disc =
                  it.discountType === 'fixed'
                    ? Math.min(lineGross, it.discountAmount || 0)
                    : lineGross * ((it.discountPercent || 0) / 100);
                const addl = it.allocatedAdditionalDiscount || 0;
                const net = Math.max(0, lineGross - disc - addl);

                return (
                  <div key={idx} className="flex justify-between items-start text-[10px] py-0.5 border-b border-dashed border-slate-200 gap-1 text-black">
                    <div className="w-1/2 break-words pr-1">
                      <div className="font-bold text-black">{it.fabric?.name || 'Item'}</div>
                      {(disc > 0 || addl > 0) && (
                        <div className="text-[9px] text-black font-semibold">
                          (Disc: -{currency}{(disc + addl).toFixed(2)})
                        </div>
                      )}
                    </div>
                    <div className="w-1/4 text-center text-black font-medium text-[9.5px]">
                      {it.quantity}{it.fabric?.unit === 'pieces' ? 'p' : 'm'} x {it.unitPrice.toFixed(0)}
                    </div>
                    <div className="w-1/4 font-bold text-black text-right text-[10px]">
                      {currency}{net.toFixed(2)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Totals */}
            <div className="space-y-0.5 text-[10px] text-black">
              {hasReturns ? (
                <>
                  <div className="flex justify-between text-black">
                    <span>Gross Sales:</span>
                    <span>{currency}{grossSales.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-black font-bold">
                    <span>Returned Deducted:</span>
                    <span>-{currency}{grossReturns.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-black font-bold border-t border-dashed border-black pt-0.5">
                    <span>Net Subtotal:</span>
                    <span>{currency}{(grossSales - grossReturns).toFixed(2)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between text-black">
                  <span>Subtotal:</span>
                  <span>{currency}{data.subtotal.toFixed(2)}</span>
                </div>
              )}

              {data.discountTotal !== undefined && data.discountTotal > 0 && (
                <div className="flex justify-between text-black font-bold border border-black px-1 py-0.5 rounded">
                  <span>★ Total Saved:</span>
                  <span>-{currency}{data.discountTotal.toFixed(2)}</span>
                </div>
              )}

              {data.additionalDiscount && (
                <div className="flex justify-between text-black">
                  <span>Additional Discount:</span>
                  <span>-{currency}{(data.additionalDiscount.amount ?? 0).toFixed(2)}</span>
                </div>
              )}

              {(data.taxTotal || 0) > 0 && (
                <div className="flex justify-between text-black">
                  <span>Tax / GST:</span>
                  <span>{currency}{data.taxTotal.toFixed(2)}</span>
                </div>
              )}

              <div className="flex justify-between font-black text-xs text-black pt-1 border-t-2 border-black">
                <span>{data.grandTotal < 0 ? 'NET REFUND DUE:' : 'NET TOTAL:'}</span>
                <span className="font-black text-black">
                  {data.grandTotal < 0
                    ? `-${currency}${Math.abs(data.grandTotal).toFixed(2)}`
                    : `${currency}${data.grandTotal.toFixed(2)}`}
                </span>
              </div>

              {data.totalPaidAmount !== undefined && data.totalPaidAmount > 0 && (
                <div className="flex justify-between text-black pt-0.5 font-medium">
                  <span>Paid:</span>
                  <span>{currency}{data.totalPaidAmount.toFixed(2)}</span>
                </div>
              )}

              {data.balanceGiven !== undefined && data.balanceGiven > 0 && (
                <div className="flex justify-between text-black font-bold">
                  <span>Change Given:</span>
                  <span>{currency}{data.balanceGiven.toFixed(2)}</span>
                </div>
              )}

              {data.returnedInvoiceRef && (
                <div className="p-1.5 mt-1 bg-white text-black rounded border border-black text-[9.5px] text-center font-bold">
                  ✦ Linked Previous Bill: #{data.returnedInvoiceRef} ✦
                </div>
              )}

              {(data.customNotes || (data.notes && !data.notes.includes('POS Terminal Sale') && !data.notes.includes('Draft POS Receipt'))) && (
                <div className="p-1.5 mt-1 bg-white text-black rounded border border-black text-[9.5px]">
                  <div className="font-extrabold uppercase text-[9px] mb-0.5">📝 Notes / Remarks:</div>
                  <div className="font-semibold break-words leading-tight">{data.customNotes || data.notes}</div>
                </div>
              )}

              {data.creditDueDate && (
                <div className="p-1 mt-1 bg-white text-black rounded border border-black text-[9px] text-center font-bold">
                  Payment Due Date: {data.creditDueDate}
                </div>
              )}
            </div>

            {/* Barcode & Footer */}
            <div className="border-t border-dashed border-slate-400 pt-2 text-center space-y-1">
              <div className="font-mono text-[9px] tracking-widest text-slate-500">
                ||||| | |||| ||| |||| | ||||| |||
              </div>
              <div className="text-[9px] font-mono text-slate-600 font-bold">
                *{data.invoiceNumber}*
              </div>
              <div className="text-[9px] text-slate-500 italic pt-1">
                {storeSettings.tagline || 'Thank you for your visit! Goods once sold can be exchanged within 7 days.'}
              </div>
            </div>
          </div>
        </div>

        {/* Status notification toast */}
        {printStatus && (
          <div className="text-center py-2 px-3 bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold rounded-xl animate-in fade-in space-y-1.5">
            <div>{printStatus}</div>
            {popupBlobUrl && (
              <div className="pt-0.5 flex items-center justify-center gap-2 flex-wrap">
                <a
                  href={popupBlobUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-[11px] shadow-xs transition-all"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Open Printable Popup</span>
                </a>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-bold rounded-lg text-[11px]"
                >
                  <Download className="w-3 h-3 text-slate-600" />
                  <span>Download HTML</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Action Buttons Toolbar */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 min-w-[130px] py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md shadow-indigo-200 transition-all cursor-pointer active:scale-[0.98]"
            title="Launch print popup window & computer printer dialog"
          >
            <Printer className="w-4 h-4 text-white" />
            <span>Print Receipt</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs border border-slate-300 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            title="Download receipt HTML document"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span className="hidden sm:inline">Download</span>
            <span className="sm:hidden">HTML</span>
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-800 font-bold rounded-xl text-xs border border-slate-300 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            title="Copy formatted plain text receipt to clipboard"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-600" />
                <span>Copy</span>
              </>
            )}
          </button>

          {data.customerPhone && (
            <button
              type="button"
              onClick={handleWhatsApp}
              className="py-2.5 px-3 bg-emerald-50 hover:bg-emerald-100 active:bg-emerald-200 text-emerald-800 font-bold rounded-xl text-xs border border-emerald-300 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              title="Share via WhatsApp"
            >
              <Share2 className="w-3.5 h-3.5 text-emerald-600" />
              <span className="hidden sm:inline">WhatsApp</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="py-2.5 px-4 bg-slate-900 hover:bg-black text-white font-bold rounded-xl text-xs transition-all cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
