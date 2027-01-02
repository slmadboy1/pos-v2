import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudOff,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Wifi,
  AlertTriangle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DEFAULT_WHATSAPP_AUTOMATION_SETTINGS } from '../../data/initialData';
import {
  StoreSettings,
  WhatsAppApiProvider,
  WhatsAppAutomationSettings,
  WhatsAppTemplateKey,
} from '../../types';
import { getActiveDatabaseProvider } from '../../lib/databaseRouter';
import { renderWhatsAppTemplate } from '../../services/whatsappService';

interface WhatsAppSettingsTabProps {
  formSettings: StoreSettings;
  onUpdateLegacyField: <K extends keyof StoreSettings>(field: K, value: StoreSettings[K]) => void;
  onSaveLegacySettings: (customSettings?: StoreSettings) => Promise<boolean | void> | void;
  onNotify?: (msg: string) => void;
}

const PROVIDER_CARDS: Array<{
  id: WhatsAppApiProvider;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'wa_link',
    label: 'WhatsApp Web (wa.me)',
    subtitle: 'One-click WhatsApp Web links · zero API cost',
  },
  {
    id: 'meta_cloud',
    label: 'Meta Cloud API v21.0',
    subtitle: 'Official WhatsApp Business Platform Graph API',
  },
  {
    id: 'twilio',
    label: 'Twilio WhatsApp',
    subtitle: 'Programmable Messaging API via Twilio SID',
  },
  {
    id: 'custom_webhook',
    label: 'Custom HTTPS Webhook',
    subtitle: 'HMAC-SHA256 signed server webhook dispatch',
  },
];

const TEMPLATE_META: Record<
  WhatsAppTemplateKey,
  { label: string; vars: string[]; sample: Record<string, string> }
> = {
  pos_invoice: {
    label: 'POS Receipt',
    vars: ['customerName', 'storeName', 'invoiceNumber', 'currency', 'amount'],
    sample: {
      customerName: 'Aarav Silva',
      storeName: 'Royal Silk Mills',
      invoiceNumber: 'INV-2026-0142',
      currency: 'Rs.',
      amount: '14,500.00',
    },
  },
  credit_overdue: {
    label: 'Credit Due',
    vars: ['customerName', 'storeName', 'currency', 'amount', 'dueDate'],
    sample: {
      customerName: 'Nadia Perera',
      storeName: 'Royal Silk Mills',
      currency: 'Rs.',
      amount: '28,000.00',
      dueDate: '2026-05-10',
    },
  },
  cheque_due: {
    label: 'Cheque Due',
    vars: ['customerName', 'storeName', 'chequeNumber', 'currency', 'amount', 'bankName', 'dueDate'],
    sample: {
      customerName: 'Colombo Fabrics Ltd',
      storeName: 'Royal Silk Mills',
      chequeNumber: '482910',
      currency: 'Rs.',
      amount: '75,000.00',
      bankName: 'Commercial Bank',
      dueDate: '2026-05-18',
    },
  },
  cheque_bounced: {
    label: 'Cheque Bounced',
    vars: ['customerName', 'storeName', 'chequeNumber', 'currency', 'amount', 'bankName', 'dueDate'],
    sample: {
      customerName: 'Lanka Textiles',
      storeName: 'Royal Silk Mills',
      chequeNumber: '774120',
      currency: 'Rs.',
      amount: '42,000.00',
      bankName: 'Sampath Bank',
      dueDate: '2026-05-04',
    },
  },
  tailoring_ready: {
    label: 'Tailoring Ready',
    vars: ['customerName', 'storeName', 'orderNumber', 'garmentType', 'currency', 'balanceDue'],
    sample: {
      customerName: 'Kavi Fernando',
      storeName: 'Royal Silk Mills',
      orderNumber: 'TLR-089',
      garmentType: 'Bridal Saree Blouse',
      currency: 'Rs.',
      balanceDue: '4,500.00',
    },
  },
  supplier_remittance: {
    label: 'Supplier Remittance',
    vars: ['supplierName', 'storeName', 'currency', 'amount', 'reference'],
    sample: {
      supplierName: 'Surat Looms Pvt Ltd',
      storeName: 'Royal Silk Mills',
      currency: 'Rs.',
      amount: '120,000.00',
      reference: 'NEFT-99381',
    },
  },
  transfer_dispatch: {
    label: 'Branch Dispatch',
    vars: ['storeName', 'stnNumber', 'totalMeters', 'fromLocation', 'toLocation'],
    sample: {
      storeName: 'Royal Silk Mills',
      stnNumber: 'STN-044',
      totalMeters: '320',
      fromLocation: 'Main Warehouse',
      toLocation: 'Kandy Showroom',
    },
  },
  loyalty_milestone: {
    label: 'VIP Loyalty',
    vars: ['customerName', 'storeName', 'points', 'tier'],
    sample: {
      customerName: 'Rohan Jayawardena',
      storeName: 'Royal Silk Mills',
      points: '1,250',
      tier: 'Gold',
    },
  },
  promo_campaign: {
    label: 'Marketing Promo',
    vars: ['customerName', 'storeName', 'city', 'loyaltyPoints', 'outstandingAmount'],
    sample: {
      customerName: 'Dilani Rajapaksa',
      storeName: 'Royal Silk Mills',
      city: 'Colombo',
      loyaltyPoints: '640',
      outstandingAmount: 'Rs.0.00',
    },
  },
};

export const WhatsAppSettingsTab: React.FC<WhatsAppSettingsTabProps> = ({
  formSettings,
  onUpdateLegacyField,
  onSaveLegacySettings,
  onNotify,
}) => {
  const {
    currentUser,
    isOnline,
    whatsAppOutbox,
    isFlushingWhatsAppOutbox,
    flushWhatsAppOutbox,
    saveWhatsAppApiConfig,
    sendWhatsAppTestMessage,
  } = useApp();

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const dbProvider = getActiveDatabaseProvider();

  const initialWa = useMemo<WhatsAppAutomationSettings>(() => {
    const incoming = formSettings.whatsAppSettings;
    return {
      ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS,
      ...(incoming || {}),
      templates: {
        ...DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates,
        ...(incoming?.templates || {}),
      },
    };
  }, [formSettings.whatsAppSettings]);

  const [waConfig, setWaConfig] = useState<WhatsAppAutomationSettings>(initialWa);
  useEffect(() => {
    setWaConfig(initialWa);
  }, [initialWa]);

  // Write-only server secrets (never hydrated to browser state)
  const [metaTokenInput, setMetaTokenInput] = useState('');
  const [twilioTokenInput, setTwilioTokenInput] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');
  const [clearFlags, setClearFlags] = useState({
    metaAccessToken: false,
    twilioAuthToken: false,
    customWebhookSecret: false,
  });
  const [showSecrets, setShowSecrets] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  // Live connectivity test state
  const [testPhone, setTestPhone] = useState(formSettings.whatsAppBusinessPhone || '');
  const [testMessage, setTestMessage] = useState(
    `Hello from ${formSettings.businessName || formSettings.storeName || 'our store'}! WhatsApp gateway test verified.`
  );
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string; waLinkUrl?: string } | null>(null);

  // Template studio state
  const [activeTemplateKey, setActiveTemplateKey] = useState<WhatsAppTemplateKey>('pos_invoice');
  const templateTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const updateWa = <K extends keyof WhatsAppAutomationSettings>(
    key: K,
    value: WhatsAppAutomationSettings[K]
  ) => {
    setWaConfig((prev) => ({ ...prev, [key]: value }));
  };

  const handleSaveAll = async () => {
    setSaveError(null);
    setSaveSuccess(null);
    if (!isSuperAdmin) {
      setSaveError('Only Super Admin accounts can modify WhatsApp API credentials and gateway settings.');
      return;
    }

    setIsSaving(true);
    try {
      const mergedFormSettings: StoreSettings = {
        ...formSettings,
        whatsAppSettings: waConfig,
      };
      const legacyOk = await onSaveLegacySettings(mergedFormSettings);
      if (legacyOk === false) {
        setSaveError(
          `Failed to save store settings to ${dbProvider.toUpperCase()}. Please check database connectivity and try again.`
        );
        return;
      }

      const res = await saveWhatsAppApiConfig({
        whatsAppSettings: waConfig,
        secrets: {
          ...(metaTokenInput.trim() ? { metaAccessToken: metaTokenInput.trim() } : {}),
          ...(twilioTokenInput.trim() ? { twilioAuthToken: twilioTokenInput.trim() } : {}),
          ...(webhookSecretInput.trim() ? { customWebhookSecret: webhookSecretInput.trim() } : {}),
        },
        clearSecrets: clearFlags,
      });

      if (!res.success) {
        setSaveError(res.error || 'Failed to save WhatsApp API configuration.');
        return;
      }

      setMetaTokenInput('');
      setTwilioTokenInput('');
      setWebhookSecretInput('');
      setClearFlags({ metaAccessToken: false, twilioAuthToken: false, customWebhookSecret: false });
      const okMsg = `WhatsApp configuration saved (${dbProvider.toUpperCase()} vaulted)`;
      setSaveSuccess(okMsg);
      if (onNotify) onNotify(okMsg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!testPhone.trim()) {
      setTestResult({ ok: false, text: 'Enter a valid recipient phone number with country code.' });
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await sendWhatsAppTestMessage({
        phoneNumber: testPhone.trim(),
        messageText: testMessage.trim() || 'WhatsApp gateway verification ping.',
        whatsAppSettings: waConfig,
        secrets: {
          ...(metaTokenInput.trim() ? { metaAccessToken: metaTokenInput.trim() } : {}),
          ...(twilioTokenInput.trim() ? { twilioAuthToken: twilioTokenInput.trim() } : {}),
          ...(webhookSecretInput.trim() ? { customWebhookSecret: webhookSecretInput.trim() } : {}),
        },
      });
      if (res.success) {
        setTestResult({
          ok: true,
          text:
            waConfig.provider === 'wa_link'
              ? 'WhatsApp Web link generated and logged successfully.'
              : 'Gateway dispatch succeeded and logged to WhatsApp Stream.',
          waLinkUrl: res.waLinkUrl,
        });
      } else {
        setTestResult({
          ok: false,
          text: res.error || 'Gateway returned an error during live test.',
        });
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleInsertVariable = (varName: string) => {
    const token = `{{${varName}}}`;
    const el = templateTextareaRef.current;
    const current = waConfig.templates[activeTemplateKey] || '';
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
      updateWa('templates', { ...waConfig.templates, [activeTemplateKey]: next });
      window.setTimeout(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      }, 0);
    } else {
      updateWa('templates', { ...waConfig.templates, [activeTemplateKey]: `${current} ${token}`.trim() });
    }
  };

  const handleResetTemplate = () => {
    updateWa('templates', {
      ...waConfig.templates,
      [activeTemplateKey]: DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates[activeTemplateKey],
    });
  };

  const activeMeta = TEMPLATE_META[activeTemplateKey];
  const templatePreview = useMemo(
    () => renderWhatsAppTemplate(waConfig.templates[activeTemplateKey] || '', activeMeta.sample),
    [waConfig.templates, activeTemplateKey, activeMeta]
  );

  return (
    <div className="space-y-6 text-slate-900 dark:text-slate-100">
      {/* Header & Live Sync Metadata */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>WhatsApp Business API &amp; CRM Automation</span>
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Authority: {dbProvider.toUpperCase()}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                {isOnline ? (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Online</span>
                  </>
                ) : (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-amber-600" />
                    <span>Offline Queue Mode</span>
                  </>
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span>Outbox Pending: {whatsAppOutbox.length}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {whatsAppOutbox.length > 0 && isOnline && (
              <button
                type="button"
                disabled={isFlushingWhatsAppOutbox}
                onClick={() => void flushWhatsAppOutbox()}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFlushingWhatsAppOutbox ? 'animate-spin' : ''}`} />
                <span>Flush Outbox ({whatsAppOutbox.length})</span>
              </button>
            )}
            <button
              type="button"
              disabled={isSaving || !isSuperAdmin}
              onClick={() => void handleSaveAll()}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold rounded-lg text-xs flex items-center gap-1.5 transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Gateway & Vault'}</span>
            </button>
          </div>
        </div>

        {!isSuperAdmin && (
          <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>View-only mode: Super Admin privileges are required to edit WhatsApp API credentials or save secrets.</span>
          </div>
        )}

        {saveError && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{saveError}</span>
          </div>
        )}

        {saveSuccess && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveSuccess}</span>
          </div>
        )}

        {/* Section 1: Provider Selection */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              1. Active Messaging Gateway Provider
            </h4>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={waConfig.enabled}
                disabled={!isSuperAdmin}
                onChange={(e) => updateWa('enabled', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
              />
              <span>Enable WhatsApp Engine</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {PROVIDER_CARDS.map((card) => {
              const selected = waConfig.provider === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={!isSuperAdmin}
                  onClick={() => updateWa('provider', card.id)}
                  className={`text-left p-3.5 rounded-lg border transition-colors ${
                    selected
                      ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 dark:border-emerald-500'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">{card.label}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                    {card.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: Sender Identity & Provider API Vault */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>2. Sender Identity &amp; Server-Vaulted API Credentials</span>
            </h4>
            {waConfig.provider !== 'wa_link' && (
              <button
                type="button"
                onClick={() => setShowSecrets((s) => !s)}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1"
              >
                {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showSecrets ? 'Hide Token Inputs' : 'Reveal Token Inputs'}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Business Sender Name
              </label>
              <input
                type="text"
                value={formSettings.whatsAppSenderName || ''}
                onChange={(e) => onUpdateLegacyField('whatsAppSenderName', e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                placeholder="Royal Silk Mills Desk"
              />
            </div>

            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Registered Business Phone
              </label>
              <input
                type="text"
                value={formSettings.whatsAppBusinessPhone || ''}
                onChange={(e) => onUpdateLegacyField('whatsAppBusinessPhone', e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                placeholder="+94 77 123 4567"
              />
            </div>

            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Default Country Code
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={waConfig.defaultCountryCode || '+94'}
                onChange={(e) => updateWa('defaultCountryCode', e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                placeholder="+94"
              />
            </div>
          </div>

          {/* Provider-Specific Credentials */}
          {waConfig.provider === 'meta_cloud' && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Meta Phone Number ID
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={waConfig.metaPhoneNumberId || ''}
                  onChange={(e) => updateWa('metaPhoneNumberId', e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                  placeholder="109283746501293"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Meta Business Account ID &amp; API Version
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    disabled={!isSuperAdmin}
                    value={waConfig.metaBusinessAccountId || ''}
                    onChange={(e) => updateWa('metaBusinessAccountId', e.target.value)}
                    className="col-span-2 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                    placeholder="WABA ID"
                  />
                  <input
                    type="text"
                    disabled={!isSuperAdmin}
                    value={waConfig.metaApiVersion || 'v21.0'}
                    onChange={(e) => updateWa('metaApiVersion', e.target.value)}
                    className="px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                    placeholder="v21.0"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                    <span>Meta Permanent Access Token (Stored Server-Side Only)</span>
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {clearFlags.metaAccessToken
                      ? 'Pending removal on save'
                      : waConfig.hasMetaAccessToken
                      ? 'Stored securely on server'
                      : 'Not configured'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    disabled={!isSuperAdmin}
                    value={metaTokenInput}
                    onChange={(e) => {
                      setMetaTokenInput(e.target.value);
                      if (clearFlags.metaAccessToken) {
                        setClearFlags((prev) => ({ ...prev, metaAccessToken: false }));
                      }
                    }}
                    className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                    placeholder={
                      waConfig.hasMetaAccessToken
                        ? 'Enter new token only to rotate existing secret'
                        : 'EAAGm0PX4ZCps...'
                    }
                  />
                  {waConfig.hasMetaAccessToken && isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => setClearFlags((prev) => ({ ...prev, metaAccessToken: !prev.metaAccessToken }))}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {clearFlags.metaAccessToken ? 'Undo Clear' : 'Clear Secret'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {waConfig.provider === 'twilio' && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Twilio Account SID
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={waConfig.twilioAccountSid || ''}
                  onChange={(e) => updateWa('twilioAccountSid', e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                  placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Twilio WhatsApp From Number
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={waConfig.twilioFromNumber || ''}
                  onChange={(e) => updateWa('twilioFromNumber', e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                  placeholder="+14155238886"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                    <span>Twilio Auth Token (Stored Server-Side Only)</span>
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {clearFlags.twilioAuthToken
                      ? 'Pending removal on save'
                      : waConfig.hasTwilioAuthToken
                      ? 'Stored securely on server'
                      : 'Not configured'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    disabled={!isSuperAdmin}
                    value={twilioTokenInput}
                    onChange={(e) => {
                      setTwilioTokenInput(e.target.value);
                      if (clearFlags.twilioAuthToken) {
                        setClearFlags((prev) => ({ ...prev, twilioAuthToken: false }));
                      }
                    }}
                    className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                    placeholder={
                      waConfig.hasTwilioAuthToken
                        ? 'Enter new token only to rotate existing secret'
                        : 'Twilio Auth Token'
                    }
                  />
                  {waConfig.hasTwilioAuthToken && isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => setClearFlags((prev) => ({ ...prev, twilioAuthToken: !prev.twilioAuthToken }))}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {clearFlags.twilioAuthToken ? 'Undo Clear' : 'Clear Secret'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {waConfig.provider === 'custom_webhook' && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-slate-500" />
                  <span>HTTPS Gateway Webhook URL (SSRF-Protected Public Endpoint)</span>
                </label>
                <input
                  type="url"
                  disabled={!isSuperAdmin}
                  value={waConfig.customWebhookUrl || ''}
                  onChange={(e) => updateWa('customWebhookUrl', e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                  placeholder="https://api.your-whatsapp-gateway.com/v1/messages"
                />
              </div>
              <div>
                <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  HMAC Signature Header Name
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={waConfig.customWebhookHeaderName || 'X-Webhook-Signature'}
                  onChange={(e) => updateWa('customWebhookHeaderName', e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                  placeholder="X-Webhook-Signature"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-medium text-slate-700 dark:text-slate-300">
                    Webhook Signing Secret
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {clearFlags.customWebhookSecret
                      ? 'Pending removal'
                      : waConfig.hasCustomWebhookSecret
                      ? 'Stored securely on server'
                      : 'Optional'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    disabled={!isSuperAdmin}
                    value={webhookSecretInput}
                    onChange={(e) => setWebhookSecretInput(e.target.value)}
                    className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-mono"
                    placeholder={waConfig.hasCustomWebhookSecret ? 'Leave blank to keep existing' : 'Signing secret'}
                  />
                  {waConfig.hasCustomWebhookSecret && isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        setClearFlags((prev) => ({ ...prev, customWebhookSecret: !prev.customWebhookSecret }))
                      }
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                    >
                      {clearFlags.customWebhookSecret ? 'Undo' : 'Clear'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Live Test Box */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Live Gateway Dispatch Test
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                type="text"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="+94 77 000 0000"
                className="sm:col-span-4 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono"
              />
              <input
                type="text"
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                placeholder="Test message..."
                className="sm:col-span-5 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
              />
              <button
                type="button"
                disabled={isTesting}
                onClick={() => void handleTestConnection()}
                className="sm:col-span-3 px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white font-semibold rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isTesting ? 'Testing...' : 'Send Test'}</span>
              </button>
            </div>
            {testResult && (
              <div
                className={`text-xs flex flex-wrap items-center justify-between gap-2 pt-1 ${
                  testResult.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                <span>{testResult.text}</span>
                {testResult.waLinkUrl && (
                  <a
                    href={testResult.waLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline hover:text-emerald-800"
                  >
                    Open Generated wa.me Link
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Section 3: Offline Outbox, Rate Limits & Quiet Hours */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            3. Offline Outbox Queue, Rate Throttling &amp; Quiet Hours
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Max Messages / Minute
              </label>
              <input
                type="number"
                min={1}
                max={200}
                value={waConfig.maxMessagesPerMinute}
                onChange={(e) => updateWa('maxMessagesPerMinute', Number(e.target.value) || 25)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                CRM Cooldown (Hours)
              </label>
              <input
                type="number"
                min={1}
                max={720}
                value={waConfig.crmCooldownHours}
                onChange={(e) => updateWa('crmCooldownHours', Number(e.target.value) || 48)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Quiet Hours Start
              </label>
              <input
                type="time"
                disabled={!waConfig.quietHoursEnabled}
                value={waConfig.quietHoursStart}
                onChange={(e) => updateWa('quietHoursStart', e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono disabled:opacity-50"
              />
            </div>

            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Quiet Hours End
              </label>
              <input
                type="time"
                disabled={!waConfig.quietHoursEnabled}
                value={waConfig.quietHoursEnd}
                onChange={(e) => updateWa('quietHoursEnd', e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono disabled:opacity-50"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            <label className="p-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  Queue Messages When Offline
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Stores outbound WhatsApp alerts &amp; campaigns safely in browser outbox whenever internet disconnects
                </div>
              </div>
              <input
                type="checkbox"
                checked={waConfig.queueWhenOffline}
                onChange={(e) => updateWa('queueWhenOffline', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  Auto-Flush Queued Outbox on Internet Reconnect
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Automatically dispatches queued messages via {dbProvider.toUpperCase()} server gateway once internet connectivity restores
                </div>
              </div>
              <input
                type="checkbox"
                checked={waConfig.autoRetryOfflineOnReconnect}
                onChange={(e) => updateWa('autoRetryOfflineOnReconnect', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  Enforce Quiet Hours Window
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Blocks automated CRM &amp; marketing broadcasts during non-business hours
                </div>
              </div>
              <input
                type="checkbox"
                checked={waConfig.quietHoursEnabled}
                onChange={(e) => updateWa('quietHoursEnabled', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  Fall Back to wa.me Link When API Gateway Is Down
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Provides a direct WhatsApp Web link whenever the configured API provider fails to deliver
                </div>
              </div>
              <input
                type="checkbox"
                checked={waConfig.fallbackToWaLinkWhenGatewayDown}
                onChange={(e) => updateWa('fallbackToWaLinkWhenGatewayDown', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">
                  Auto-Run CRM Automation on App Launch
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Runs one cooldown-protected CRM scan after data loads for managers and accountants
                </div>
              </div>
              <input
                type="checkbox"
                checked={waConfig.autoRunCrmOnLoad}
                onChange={(e) => updateWa('autoRunCrmOnLoad', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>
          </div>
        </div>

        {/* Section 4: Event & CRM Automation Toggles */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            4. Automated POS &amp; CRM Alert Triggers
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>Auto-send POS invoice receipt on checkout</span>
              <input
                type="checkbox"
                checked={Boolean(formSettings.autoSendInvoiceOnCheckout)}
                onChange={(e) => onUpdateLegacyField('autoSendInvoiceOnCheckout', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>Auto-send branch stock transfer dispatch alert</span>
              <input
                type="checkbox"
                checked={Boolean(formSettings.autoSendTransferDispatchAlert)}
                onChange={(e) => onUpdateLegacyField('autoSendTransferDispatchAlert', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>Auto-send supplier remittance confirmation</span>
              <input
                type="checkbox"
                checked={Boolean(formSettings.autoSendSupplierPaymentVoucher)}
                onChange={(e) => onUpdateLegacyField('autoSendSupplierPaymentVoucher', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>CRM: Overdue customer Khata reminders</span>
              <input
                type="checkbox"
                checked={waConfig.autoSendCreditReminder}
                onChange={(e) => updateWa('autoSendCreditReminder', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>CRM: Upcoming cheque maturity alerts</span>
              <input
                type="checkbox"
                checked={waConfig.autoSendChequeDueAlert}
                onChange={(e) => updateWa('autoSendChequeDueAlert', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>CRM: Immediate bounced cheque alerts</span>
              <input
                type="checkbox"
                checked={waConfig.autoSendChequeBounceAlert}
                onChange={(e) => updateWa('autoSendChequeBounceAlert', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>CRM: Tailoring garment ready for pickup</span>
              <input
                type="checkbox"
                checked={waConfig.autoSendTailoringReady}
                onChange={(e) => updateWa('autoSendTailoringReady', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>CRM: Mill / supplier payment due alerts</span>
              <input
                type="checkbox"
                checked={waConfig.autoSendSupplierDueAlert}
                onChange={(e) => updateWa('autoSendSupplierDueAlert', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>CRM: VIP loyalty tier milestone greetings</span>
              <input
                type="checkbox"
                checked={waConfig.autoSendLoyaltyMilestone}
                onChange={(e) => updateWa('autoSendLoyaltyMilestone', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>

            <label className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
              <span>CRM: Win-back alerts for inactive customers</span>
              <input
                type="checkbox"
                checked={waConfig.autoSendWinbackAlert}
                onChange={(e) => updateWa('autoSendWinbackAlert', e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
            </label>
          </div>
        </div>

        {/* Section 5: Editable Message Template Studio */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              5. Message Template Studio
            </h4>
            <button
              type="button"
              onClick={handleResetTemplate}
              className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Template Default</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(Object.keys(TEMPLATE_META) as WhatsAppTemplateKey[]).map((key) => {
              const active = activeTemplateKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTemplateKey(key)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {TEMPLATE_META[key].label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Insert variable:</span>
                {activeMeta.vars.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => handleInsertVariable(v)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 hover:border-emerald-500"
                  >
                    {`{{${v}}}`}
                  </button>
                ))}
              </div>
              <textarea
                ref={templateTextareaRef}
                rows={5}
                value={waConfig.templates[activeTemplateKey] || ''}
                onChange={(e) =>
                  updateWa('templates', {
                    ...waConfig.templates,
                    [activeTemplateKey]: e.target.value,
                  })
                }
                className="w-full p-3 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-sans text-xs leading-relaxed focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Live Rendered Preview ({activeMeta.label})
              </div>
              <div className="p-3.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed min-h-[120px]">
                {templatePreview}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
