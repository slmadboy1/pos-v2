import React, { useRef, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  BellRing,
  CheckCircle2,
  FileText,
  History,
  Paperclip,
  Printer,
  RotateCcw,
  Trash2,
  Upload,
  X,
  XCircle,
  AlertTriangle,
  Eye,
  RefreshCw,
} from 'lucide-react';
import { BankAccount, ChequeAttachment, ChequeManagerSettings, ChequeRecord, ChequeStatus } from '../../types';
import {
  buildChequeAttachmentFromDataUrl,
  buildDepositSlipHtml,
  buildHandoverReceiptHtml,
  formatMoney,
  getChequeExpiryInfo,
  getChequeStatusMeta,
  getEffectiveReminderConfig,
  printHtmlInHiddenIframe,
  validateChequeAttachment,
} from '../../utils/chequeManagerUtils';
import { isChequeAvailableForThirdPartyEndorsement } from '../../utils/chequeAccountingUtils';

interface ChequeDetailModalProps {
  cheque: ChequeRecord;
  bankAccounts: BankAccount[];
  businessName: string;
  currencySymbol: string;
  actorName: string;
  settings: ChequeManagerSettings;
  onClose: () => void;
  onStatusAction: (cheque: ChequeRecord, status: ChequeStatus) => void;
  onOpenEndorse: (cheque: ChequeRecord) => void;
  onReturnToHand: (cheque: ChequeRecord) => void;
  onOpenReminder: (cheque: ChequeRecord) => void;
  onUpdateCheque: (id: string, updates: Partial<ChequeRecord>) => void;
  onArchiveToggle: (cheque: ChequeRecord, archive: boolean) => void;
  onDeleteRequest: (cheque: ChequeRecord) => void;
}

export const ChequeDetailModal: React.FC<ChequeDetailModalProps> = ({
  cheque,
  bankAccounts,
  businessName,
  currencySymbol,
  actorName,
  settings,
  onClose,
  onStatusAction,
  onOpenEndorse,
  onReturnToHand,
  onOpenReminder,
  onUpdateCheque,
  onArchiveToggle,
  onDeleteRequest,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [replaceAttachmentId, setReplaceAttachmentId] = useState<string | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<ChequeAttachment | null>(null);

  const meta = getChequeStatusMeta(cheque.status);
  const expiry = getChequeExpiryInfo(cheque, settings);
  const remCfg = getEffectiveReminderConfig(cheque);
  const attachments = Array.isArray(cheque.attachments) ? cheque.attachments : [];
  const history = [...(cheque.statusHistory || [])].reverse();
  const canEndorse = isChequeAvailableForThirdPartyEndorsement(cheque) && !cheque.isArchived;
  const canReturnToHand =
    Boolean(cheque.isThirdPartyEndorsed || cheque.status === 'endorsed') &&
    meta.isOpen &&
    !cheque.isArchived;
  const bankObj = bankAccounts.find((b) => b.id === cheque.bankAccountId);

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAttachError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateChequeAttachment({ name: file.name, type: file.type, size: file.size });
    if (!check.ok) {
      setAttachError(check.error || 'Invalid file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const att = buildChequeAttachmentFromDataUrl({
        name: file.name,
        mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
        size: file.size,
        dataUrl,
        uploadedBy: actorName,
      });
      const nextList = replaceAttachmentId
        ? attachments.map((a) => (a.id === replaceAttachmentId ? att : a))
        : [...attachments, att];
      onUpdateCheque(cheque.id, { attachments: nextList });
      setReplaceAttachmentId(null);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAttachment = (attId: string) => {
    const nextList = attachments.filter((a) => a.id !== attId);
    onUpdateCheque(cheque.id, { attachments: nextList });
    if (previewAttachment?.id === attId) setPreviewAttachment(null);
  };

  const handlePrintDepositSlip = () => {
    const html = buildDepositSlipHtml({
      cheques: [cheque],
      bankAccountLabel: bankObj ? `${bankObj.bankName} — ${bankObj.accountNumber}` : 'Business Bank Account',
      businessName,
      currencySymbol,
    });
    printHtmlInHiddenIframe(html);
  };

  const handlePrintHandoverReceipt = () => {
    const html = buildHandoverReceiptHtml({
      cheque,
      recipientName: cheque.endorsedToSupplierName || cheque.partyName,
      businessName,
      currencySymbol,
    });
    printHtmlInHiddenIframe(html);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4 border-b border-slate-200 bg-slate-50 gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-extrabold text-slate-900">
                Cheque #{cheque.chequeNumber}
              </h3>
              <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${meta.badgeClass}`}>
                {meta.label}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                  cheque.type === 'received'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-sky-50 text-sky-700 border border-sky-200'
                }`}
              >
                {cheque.type === 'received' ? 'Received' : 'Issued'}
              </span>
              {cheque.isArchived && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-200 text-slate-700">
                  Archived
                </span>
              )}
              {expiry.state === 'expired' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-100 text-red-700 border border-red-200">
                  <AlertTriangle className="w-3 h-3" /> Expired
                </span>
              )}
              {expiry.state === 'expiring_soon' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                  <AlertTriangle className="w-3 h-3" /> Expires in {expiry.daysUntilExpiry}d
                </span>
              )}
            </div>
            <p className="text-sm font-semibold text-slate-700 mt-1">
              {cheque.partyName} • {formatMoney(cheque.amount, currencySymbol)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Action Strip */}
          {!cheque.isArchived && (
            <div className="flex flex-wrap gap-2">
              {meta.isOpen && (
                <>
                  {cheque.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => onStatusAction(cheque, 'deposited')}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                    >
                      Mark Deposited
                    </button>
                  )}
                  {(cheque.status === 'pending' || cheque.status === 'deposited' || cheque.status === 'on_hold') && (
                    <button
                      type="button"
                      onClick={() => onStatusAction(cheque, 'presented')}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
                    >
                      Mark Presented
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onStatusAction(cheque, 'cleared')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => onStatusAction(cheque, 'bounced')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Bounce
                  </button>
                  {cheque.status !== 'on_hold' && (
                    <button
                      type="button"
                      onClick={() => onStatusAction(cheque, 'on_hold')}
                      className="px-3 py-1.5 rounded-lg bg-orange-100 hover:bg-orange-200 text-orange-800 text-xs font-bold border border-orange-200"
                    >
                      Put On Hold
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onStatusAction(cheque, 'returned')}
                    className="px-3 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold border border-rose-200"
                  >
                    Mark Returned
                  </button>
                  <button
                    type="button"
                    onClick={() => onStatusAction(cheque, 'replaced')}
                    className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold"
                  >
                    Mark Replaced
                  </button>
                  {cheque.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => onStatusAction(cheque, 'cancelled')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  )}
                </>
              )}
              {canEndorse && (
                <button
                  type="button"
                  onClick={() => onOpenEndorse(cheque)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" /> Pass On / Endorse
                </button>
              )}
              {canReturnToHand && (
                <button
                  type="button"
                  onClick={() => onReturnToHand(cheque)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-900 text-xs font-bold"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Return to Hand
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenReminder(cheque)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold"
              >
                <BellRing className="w-3.5 h-3.5" />
                {remCfg?.enabled ? 'Manage Alarm' : 'Set Alarm'}
              </button>
            </div>
          )}

          {/* Print & Safety Row */}
          <div className="flex flex-wrap items-center gap-2 border-y border-slate-100 py-3">
            <button
              type="button"
              onClick={handlePrintDepositSlip}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
            >
              <Printer className="w-3.5 h-3.5" /> Print Deposit Slip
            </button>
            <button
              type="button"
              onClick={handlePrintHandoverReceipt}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
            >
              <FileText className="w-3.5 h-3.5" /> Print Handover Receipt
            </button>
            <div className="flex-1" />
            <button
              type="button"
              onClick={() => onArchiveToggle(cheque, !cheque.isArchived)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
            >
              <Archive className="w-3.5 h-3.5" />
              {cheque.isArchived ? 'Restore from Archive' : 'Archive'}
            </button>
            <button
              type="button"
              onClick={() => onDeleteRequest(cheque)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>

          {/* Details Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
              <div className="text-slate-500">Bank &amp; Branch</div>
              <div className="font-bold text-slate-900 mt-0.5">{cheque.bankName || '-'}</div>
              {cheque.branchName && <div className="text-slate-600">{cheque.branchName}</div>}
            </div>
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
              <div className="text-slate-500">Account / Ref No.</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {cheque.accountReference || cheque.relatedInvoiceOrPo || '-'}
              </div>
            </div>
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
              <div className="text-slate-500">Cheque Ownership</div>
              <div className="font-bold text-slate-900 mt-0.5">
                {cheque.isOwnCheque === false ? 'Third-Party Cheque' : 'Own Cheque'}
              </div>
              {cheque.isOwnCheque === false && cheque.originalOwnerName && (
                <div className="text-slate-600 mt-0.5">
                  Owner: {cheque.originalOwnerName}
                  {cheque.originalOwnerAccount ? ` (${cheque.originalOwnerAccount})` : ''}
                </div>
              )}
            </div>
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
              <div className="text-slate-500">Cheque Date</div>
              <div className="font-bold text-slate-900 mt-0.5">{cheque.issueDate || '-'}</div>
            </div>
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
              <div className="text-slate-500">Due / Maturity Date</div>
              <div className="font-bold text-slate-900 mt-0.5">{cheque.dueDate || '-'}</div>
            </div>
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
              <div className="text-slate-500">Validity Expiry</div>
              <div className="font-bold text-slate-900 mt-0.5">{expiry.expiryDate}</div>
              <div className="text-slate-600">
                {meta.isOpen
                  ? expiry.daysUntilExpiry < 0
                    ? `${Math.abs(expiry.daysUntilExpiry)}d overdue`
                    : `${expiry.daysUntilExpiry}d left`
                  : 'Closed'}
              </div>
            </div>
            {cheque.receivedOrIssuedDate && (
              <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
                <div className="text-slate-500">
                  {cheque.type === 'received' ? 'Received Date' : 'Issued Date'}
                </div>
                <div className="font-bold text-slate-900 mt-0.5">{cheque.receivedOrIssuedDate}</div>
              </div>
            )}
            {cheque.expectedDepositDate && (
              <div className="bg-slate-50 rounded-lg p-3 border border-slate-200">
                <div className="text-slate-500">Expected Deposit</div>
                <div className="font-bold text-slate-900 mt-0.5">{cheque.expectedDepositDate}</div>
              </div>
            )}
            {cheque.isThirdPartyEndorsed && (
              <div className="bg-purple-50 rounded-lg p-3 border border-purple-200 col-span-2 sm:col-span-3">
                <div className="text-purple-700 font-bold">Endorsed / Passed On To</div>
                <div className="text-purple-900 mt-0.5">
                  {cheque.endorsedToSupplierName || 'Supplier'}
                  {cheque.endorsedDate ? ` on ${cheque.endorsedDate}` : ''}
                  {cheque.endorsedBy ? ` by ${cheque.endorsedBy}` : ''}
                </div>
                {cheque.endorsedNotes && (
                  <div className="text-purple-800 mt-0.5 italic">{cheque.endorsedNotes}</div>
                )}
              </div>
            )}
          </div>

          {cheque.notes && (
            <div className="bg-slate-50 rounded-lg p-3 border border-slate-200 text-xs text-slate-700">
              <div className="font-bold text-slate-800 mb-0.5">Notes</div>
              {cheque.notes}
            </div>
          )}

          {/* Attachments */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                Cheque Scans &amp; Attachments ({attachments.length})
              </h4>
              <button
                type="button"
                onClick={() => {
                  setReplaceAttachmentId(null);
                  fileInputRef.current?.click();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
              >
                <Upload className="w-3.5 h-3.5" /> Attach Scan / PDF
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,image/jpeg,image/png,image/webp,image/gif,application/pdf"
                onChange={handleFileSelected}
                className="hidden"
              />
            </div>

            {attachError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {attachError}
              </div>
            )}

            {attachments.length === 0 ? (
              <p className="text-xs text-slate-400 italic">
                No scans attached yet. Supported formats: JPG, PNG, WebP, GIF, or PDF (max 2 MB).
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-800 truncate">{att.name}</p>
                      <p className="text-[10px] text-slate-500">
                        {(att.size / 1024).toFixed(1)} KB • {att.mimeType}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewAttachment(att)}
                        title="View"
                        className="p-1.5 rounded hover:bg-slate-100 text-slate-600"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplaceAttachmentId(att.id);
                          fileInputRef.current?.click();
                        }}
                        title="Replace"
                        className="p-1.5 rounded hover:bg-slate-100 text-slate-600"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(att.id)}
                        title="Remove"
                        className="p-1.5 rounded hover:bg-red-50 text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {previewAttachment && (
              <div className="rounded-xl border border-slate-300 bg-slate-100 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 truncate">
                    Preview: {previewAttachment.name}
                  </span>
                  <div className="flex items-center gap-2">
                    <a
                      href={previewAttachment.dataUrl}
                      download={previewAttachment.name}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Download
                    </a>
                    <button
                      type="button"
                      onClick={() => setPreviewAttachment(null)}
                      className="text-xs text-slate-500 hover:text-slate-800"
                    >
                      Close
                    </button>
                  </div>
                </div>
                {previewAttachment.mimeType === 'application/pdf' ? (
                  <iframe
                    src={previewAttachment.dataUrl}
                    title={previewAttachment.name}
                    className="w-full h-72 rounded bg-white border border-slate-200"
                  />
                ) : (
                  <img
                    src={previewAttachment.dataUrl}
                    alt={previewAttachment.name}
                    className="max-h-72 mx-auto rounded border border-slate-200 object-contain bg-white"
                  />
                )}
              </div>
            )}
          </div>

          {/* Timestamped Status History */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-slate-500" />
              Status History ({history.length})
            </h4>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No status transitions recorded.</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {history.map((h, idx) => (
                  <div
                    key={`${h.timestamp}_${idx}`}
                    className="flex items-start justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase mr-2 ${getChequeStatusMeta(h.status).badgeClass}`}
                      >
                        {getChequeStatusMeta(h.status).shortLabel}
                      </span>
                      <span className="text-slate-700">{h.notes || '-'}</span>
                      {h.actor && <span className="text-slate-400 ml-1.5">• {h.actor}</span>}
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                      {h.timestamp}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
