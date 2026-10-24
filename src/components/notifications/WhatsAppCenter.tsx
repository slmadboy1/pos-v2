import React from 'react';
import { useApp } from '../../context/AppContext';
import { MessageSquare, ExternalLink, CheckCheck, Clock, X, PhoneCall } from 'lucide-react';

interface WhatsAppCenterProps {
  isOpen: boolean;
  onClose: () => void;
}

export const WhatsAppCenter: React.FC<WhatsAppCenterProps> = ({ isOpen, onClose }) => {
  const { whatsAppNotifications, deleteWhatsAppNotification, clearWhatsAppNotifications } = useApp();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in duration-150">
        {/* Header */}
        <div className="p-4 bg-emerald-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-emerald-600 flex items-center justify-center">
              <MessageSquare className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-sm">WhatsApp Business Gateway & Message Stream</h3>
              <p className="text-[11px] text-emerald-100">
                Automated order updates, digital invoices, and customer inquiries
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-emerald-100 hover:text-white hover:bg-emerald-600/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Message List */}
        <div className="p-4 overflow-y-auto flex-1 space-y-3 bg-slate-50">
          {whatsAppNotifications.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs">
              No WhatsApp messages logged yet. Complete a POS checkout or wholesale order to generate automated notifications.
            </div>
          ) : (
            whatsAppNotifications.map((msg) => (
              <div
                key={msg.id}
                className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-900 text-sm">{msg.recipientName}</span>
                    <span className="text-slate-500 ml-2 font-mono text-[11px]">{msg.recipientPhone}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-emerald-600 font-medium text-[11px]">
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Delivered</span>
                  </div>
                </div>

                <div className="p-2.5 bg-emerald-50/50 rounded-lg border border-emerald-100 text-slate-800 whitespace-pre-line font-sans text-xs leading-relaxed">
                  {msg.message}
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                  <span>Type: <strong className="text-slate-600 uppercase">{msg.type.replace('_', ' ')}</strong></span>
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {msg.timestamp}
                    </span>
                    <a
                      href={`https://wa.me/${msg.recipientPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(msg.message)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-700 hover:text-emerald-800 font-bold flex items-center gap-1 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open in WhatsApp Web
                    </a>
                    <button
                      type="button"
                      onClick={() => deleteWhatsAppNotification(msg.id)}
                      className="text-slate-400 hover:text-rose-600 p-1 transition-colors cursor-pointer"
                      title="Delete log"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-white border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>Total Messages Sent: <strong className="text-slate-900">{whatsAppNotifications.length}</strong></span>
          <div className="flex items-center gap-2">
            {whatsAppNotifications.length > 0 && (
              <button
                type="button"
                onClick={clearWhatsAppNotifications}
                className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold rounded-lg border border-rose-200 transition-colors cursor-pointer text-xs"
              >
                Clear All Logs
              </button>
            )}
            <button
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 text-white font-bold rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Close Stream
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
