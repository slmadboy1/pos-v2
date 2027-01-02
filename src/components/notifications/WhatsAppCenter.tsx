import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCheck,
  Clock,
  CloudOff,
  ExternalLink,
  Megaphone,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Trash2,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DEFAULT_WHATSAPP_AUTOMATION_SETTINGS } from '../../data/initialData';
import {
  WhatsAppCampaignAudience,
  WhatsAppCrmRule,
  WhatsAppCrmTriggerType,
} from '../../types';
import {
  buildCampaignAudience,
  evaluateCrmRuleCandidates,
  formatReadableTimestamp,
  generateWaLink,
} from '../../services/whatsappService';

interface WhatsAppCenterProps {
  isOpen: boolean;
  onClose: () => void;
}

type HubTab = 'stream' | 'campaigns' | 'crm';

const AUDIENCE_SEGMENTS: Array<{ id: WhatsAppCampaignAudience; label: string; desc: string }> = [
  { id: 'all_customers', label: 'All Customers', desc: 'Every saved customer with a valid phone number' },
  { id: 'vip_loyalty', label: 'VIP Loyalty Members', desc: 'Gold/Platinum tiers, 300+ pts, or top spenders' },
  { id: 'overdue_credit', label: 'Overdue Credit (Khata)', desc: 'Customers carrying an unpaid balance' },
  { id: 'dormant_30d', label: 'Inactive 30+ Days', desc: 'Win-back customers with no recent orders' },
  { id: 'tailoring_customers', label: 'Tailoring Clients', desc: 'Customers with bespoke tailoring orders' },
  { id: 'wholesale_buyers', label: 'Wholesale Buyers', desc: 'Trade and bulk showroom accounts' },
];

const CRM_TRIGGERS: Array<{ id: WhatsAppCrmTriggerType; label: string }> = [
  { id: 'credit_overdue', label: 'Overdue Customer Khata Reminder' },
  { id: 'cheque_due_soon', label: 'Cheque Maturity Pre-Alert' },
  { id: 'cheque_bounced', label: 'Bounced Cheque Immediate Alert' },
  { id: 'tailoring_ready', label: 'Tailoring Order Ready for Pickup' },
  { id: 'supplier_payment_due', label: 'Supplier Scheduled Payment Due' },
  { id: 'loyalty_tier_vip', label: 'VIP Loyalty Milestone' },
  { id: 'winback_inactive', label: 'Win-Back Inactive Customer' },
];

export const WhatsAppCenter: React.FC<WhatsAppCenterProps> = ({ isOpen, onClose }) => {
  const {
    storeSettings,
    currentUser,
    isOnline,
    navigateTo,
    customers,
    customerCreditAccounts,
    cheques,
    tailoringOrders,
    wholesaleOrders,
    suppliers,
    supplierPaymentReminders,
    sales,
    operationalLocationId,
    whatsAppNotifications,
    whatsAppCampaigns,
    whatsAppCrmRules,
    whatsAppOutbox,
    isFlushingWhatsAppOutbox,
    sendWhatsAppMessageWithApi,
    launchWhatsAppCampaign,
    saveWhatsAppCrmRule,
    deleteWhatsAppCrmRule,
    runWhatsAppCrmAutomation,
    flushWhatsAppOutbox,
    deleteWhatsAppNotification,
    clearWhatsAppNotifications,
  } = useApp();

  const [hubTab, setHubTab] = useState<HubTab>('stream');

  // Stream filters & quick message composer
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'delivered' | 'queued_offline' | 'failed'>('all');
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('');
  const [quickMessage, setQuickMessage] = useState('');
  const [isSendingQuick, setIsSendingQuick] = useState(false);
  const [streamFeedback, setStreamFeedback] = useState<string | null>(null);

  // Campaign builder state
  const [campaignName, setCampaignName] = useState('');
  const [audienceSegment, setAudienceSegment] = useState<WhatsAppCampaignAudience>('all_customers');
  const [targetCity, setTargetCity] = useState('');
  const [minPurchases, setMinPurchases] = useState('');
  const [campaignTemplate, setCampaignTemplate] = useState(
    storeSettings.whatsAppSettings?.templates?.promo_campaign ||
      DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates.promo_campaign
  );
  const [ignoreCampaignQuietHours, setIgnoreCampaignQuietHours] = useState(false);
  const [isLaunchingCampaign, setIsLaunchingCampaign] = useState(false);
  const [campaignFeedback, setCampaignFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // CRM runner & rule editor state
  const [ignoreCrmQuietHours, setIgnoreCrmQuietHours] = useState(false);
  const [isRunningCrm, setIsRunningCrm] = useState(false);
  const [crmRunFeedback, setCrmRunFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [showNewRuleForm, setShowNewRuleForm] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleTrigger, setNewRuleTrigger] = useState<WhatsAppCrmTriggerType>('credit_overdue');
  const [newRuleDaysOffset, setNewRuleDaysOffset] = useState(3);
  const [newRuleCooldownHours, setNewRuleCooldownHours] = useState(48);
  const [newRuleMinAmount, setNewRuleMinAmount] = useState(0);
  const [newRuleTemplate, setNewRuleTemplate] = useState(
    DEFAULT_WHATSAPP_AUTOMATION_SETTINGS.templates.credit_overdue
  );

  const defaultCountryCode = storeSettings.whatsAppSettings?.defaultCountryCode || '+94';
  const activeProvider = storeSettings.whatsAppSettings?.provider || 'wa_link';
  const userRole = currentUser?.role || '';
  const canManageLogs = ['super_admin', 'branch_admin', 'store_manager'].includes(userRole);
  const canLaunchCampaigns = ['super_admin', 'branch_admin', 'store_manager'].includes(userRole);
  const canManageCrmRules = ['super_admin', 'branch_admin', 'store_manager', 'accountant'].includes(userRole);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return whatsAppNotifications.filter((n) => {
      if (statusFilter === 'delivered' && n.status !== 'delivered' && n.status !== 'sent' && n.status !== 'read') {
        return false;
      }
      if (statusFilter === 'queued_offline' && n.status !== 'queued_offline') {
        return false;
      }
      if (statusFilter === 'failed' && n.status !== 'failed') {
        return false;
      }
      if (!q) return true;
      return (
        n.recipientName.toLowerCase().includes(q) ||
        n.recipientPhone.toLowerCase().includes(q) ||
        n.message.toLowerCase().includes(q) ||
        n.type.toLowerCase().includes(q)
      );
    });
  }, [whatsAppNotifications, searchQuery, statusFilter]);

  const audiencePreview = useMemo(() => {
    return buildCampaignAudience({
      segment: audienceSegment,
      customers,
      creditAccounts: customerCreditAccounts,
      tailoringOrders,
      wholesaleOrders,
      sales,
      targetCity: targetCity.trim() || undefined,
      minPurchases: minPurchases ? Number(minPurchases) : undefined,
      defaultCountryCode,
    });
  }, [
    audienceSegment,
    customers,
    customerCreditAccounts,
    tailoringOrders,
    wholesaleOrders,
    sales,
    targetCity,
    minPurchases,
    defaultCountryCode,
  ]);

  const crmReadyCandidates = useMemo(() => {
    return evaluateCrmRuleCandidates({
      rules: whatsAppCrmRules,
      settings: storeSettings,
      customers,
      creditAccounts: customerCreditAccounts,
      cheques,
      tailoringOrders,
      suppliers,
      supplierPaymentReminders,
      sales,
      existingNotifications: whatsAppNotifications,
    });
  }, [
    whatsAppCrmRules,
    storeSettings,
    customers,
    customerCreditAccounts,
    cheques,
    tailoringOrders,
    suppliers,
    supplierPaymentReminders,
    sales,
    whatsAppNotifications,
  ]);

  if (!isOpen) return null;

  const handleOpenSettings = () => {
    navigateTo('settings', { subTab: 'whatsapp' });
    onClose();
  };

  const handleSendQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPhone.trim() || !quickMessage.trim()) return;
    setIsSendingQuick(true);
    setStreamFeedback(null);
    try {
      const res = await sendWhatsAppMessageWithApi({
        recipientName: quickName.trim() || 'Customer',
        recipientPhone: quickPhone.trim(),
        type: 'marketing_campaign',
        message: quickMessage.trim(),
        bypassQuietHours: true,
        openWaLink: activeProvider === 'wa_link' && isOnline,
      });
      if (res.success) {
        setStreamFeedback(
          res.queuedOffline
            ? 'Queued offline — will send automatically when internet reconnects.'
            : 'Message dispatched and logged.'
        );
        setQuickName('');
        setQuickPhone('');
        setQuickMessage('');
      } else {
        setStreamFeedback(res.error || 'Dispatch failed.');
      }
    } finally {
      setIsSendingQuick(false);
    }
  };

  const handleLaunchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaignName.trim() || !campaignTemplate.trim()) {
      setCampaignFeedback({ ok: false, text: 'Enter a campaign name and message template.' });
      return;
    }
    setIsLaunchingCampaign(true);
    setCampaignFeedback(null);
    try {
      const res = await launchWhatsAppCampaign({
        name: campaignName.trim(),
        audienceSegment,
        targetCity: targetCity.trim() || undefined,
        minPurchases: minPurchases ? Number(minPurchases) : undefined,
        messageTemplate: campaignTemplate.trim(),
        ignoreQuietHours: ignoreCampaignQuietHours,
      });
      if (res.success && res.campaign) {
        setCampaignFeedback({
          ok: true,
          text:
            res.campaign.queuedCount > 0
              ? `Campaign "${res.campaign.name}" queued ${res.campaign.queuedCount} offline messages for auto-delivery upon reconnect.`
              : `Campaign "${res.campaign.name}" processed ${res.campaign.sentCount} sent / ${res.campaign.failedCount} failed.`,
        });
        setCampaignName('');
      } else {
        setCampaignFeedback({ ok: false, text: res.error || 'Failed to launch campaign.' });
      }
    } finally {
      setIsLaunchingCampaign(false);
    }
  };

  const handleRunCrmNow = async () => {
    setIsRunningCrm(true);
    setCrmRunFeedback(null);
    try {
      const res = await runWhatsAppCrmAutomation(ignoreCrmQuietHours);
      if (res.success) {
        setCrmRunFeedback({
          ok: true,
          text: `CRM run complete: ${res.dispatchedCount} sent, ${res.queuedCount} queued offline, ${res.skippedCooldownCount} skipped by cooldown.`,
        });
      } else {
        setCrmRunFeedback({ ok: false, text: res.error || 'CRM run paused or failed.' });
      }
    } finally {
      setIsRunningCrm(false);
    }
  };

  const handleToggleRule = async (rule: WhatsAppCrmRule) => {
    await saveWhatsAppCrmRule({ ...rule, enabled: !rule.enabled });
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRuleName.trim() || !newRuleTemplate.trim()) return;
    const rule: WhatsAppCrmRule = {
      id: `crm_rule_${Date.now().toString(36)}`,
      name: newRuleName.trim(),
      triggerType: newRuleTrigger,
      enabled: true,
      daysOffset: Number(newRuleDaysOffset || 0),
      minAmountThreshold: Number(newRuleMinAmount || 0),
      cooldownHours: Math.max(1, Number(newRuleCooldownHours || 48)),
      templateText: newRuleTemplate.trim(),
      locationId: operationalLocationId || 'all',
    };
    await saveWhatsAppCrmRule(rule);
    setNewRuleName('');
    setShowNewRuleForm(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-emerald-700 dark:bg-emerald-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 dark:bg-emerald-800 flex items-center justify-center">
              <MessageSquare className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="font-semibold text-base leading-tight">
                WhatsApp Marketing &amp; Automated CRM Hub
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-100 mt-0.5">
                <span>Provider: {activeProvider.replace('_', ' ')}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  {isOnline ? <Wifi className="w-3 h-3" /> : <CloudOff className="w-3 h-3" />}
                  <span>{isOnline ? 'Connected' : 'Offline — Auto-Queue Active'}</span>
                </span>
                {whatsAppOutbox.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{whatsAppOutbox.length} queued for reconnect</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {whatsAppOutbox.length > 0 && isOnline && (
              <button
                type="button"
                disabled={isFlushingWhatsAppOutbox}
                onClick={() => void flushWhatsAppOutbox()}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFlushingWhatsAppOutbox ? 'animate-spin' : ''}`} />
                <span>Flush Outbox ({whatsAppOutbox.length})</span>
              </button>
            )}
            {currentUser?.role === 'super_admin' && (
              <button
                type="button"
                onClick={handleOpenSettings}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium flex items-center gap-1.5"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>API Settings</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-emerald-600/60 transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Segmented Control */}
        <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setHubTab('stream')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${
                hubTab === 'stream'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Message Stream &amp; Outbox ({whatsAppNotifications.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setHubTab('campaigns')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${
                hubTab === 'campaigns'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>Marketing Campaigns ({whatsAppCampaigns.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setHubTab('crm')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${
                hubTab === 'crm'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>Automated CRM ({crmReadyCandidates.length} ready)</span>
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-5 bg-slate-50 dark:bg-slate-950/50">
          {hubTab === 'stream' && (
            <div className="space-y-4">
              {/* Quick Dispatch Form */}
              <form
                onSubmit={(e) => void handleSendQuick(e)}
                className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
              >
                <div className="font-semibold text-slate-900 dark:text-white">Quick Direct WhatsApp Dispatch</div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    placeholder="Customer / Party Name"
                    className="sm:col-span-3 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                  />
                  <input
                    type="text"
                    value={quickPhone}
                    onChange={(e) => setQuickPhone(e.target.value)}
                    placeholder="Phone (+94...)"
                    className="sm:col-span-3 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono"
                    required
                  />
                  <input
                    type="text"
                    value={quickMessage}
                    onChange={(e) => setQuickMessage(e.target.value)}
                    placeholder="Message text..."
                    className="sm:col-span-4 px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                    required
                  />
                  <button
                    type="submit"
                    disabled={isSendingQuick}
                    className="sm:col-span-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isOnline ? 'Send' : 'Queue'}</span>
                  </button>
                </div>
                {streamFeedback && (
                  <div className="text-xs text-emerald-700 dark:text-emerald-400">{streamFeedback}</div>
                )}
              </form>

              {/* Offline Outbox Summary */}
              {whatsAppOutbox.length > 0 && (
                <div className="bg-amber-50/70 dark:bg-amber-950/30 p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                      <CloudOff className="w-4 h-4" />
                      <span>Offline Reconnect Outbox ({whatsAppOutbox.length} pending)</span>
                    </div>
                    {isOnline && (
                      <button
                        type="button"
                        disabled={isFlushingWhatsAppOutbox}
                        onClick={() => void flushWhatsAppOutbox()}
                        className="px-3 py-1 bg-amber-700 hover:bg-amber-800 text-white rounded-md font-medium"
                      >
                        Retry All Now
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-amber-200/70 dark:divide-amber-900/40">
                    {whatsAppOutbox.slice(0, 6).map((item) => (
                      <div key={item.id} className="py-1.5 flex items-center justify-between gap-3">
                        <div className="truncate text-amber-950 dark:text-amber-200">
                          <strong>{item.recipientName}</strong> ({item.recipientPhone}) — {item.message}
                        </div>
                        <span className="text-[11px] text-amber-700 dark:text-amber-400 shrink-0">
                          Retries: {item.retries}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Search & Status Filters */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by recipient, phone, type, or message..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-xs">
                  {(['all', 'delivered', 'queued_offline', 'failed'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 rounded-md font-medium ${
                        statusFilter === st
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {st === 'all'
                        ? 'All'
                        : st === 'delivered'
                        ? 'Sent'
                        : st === 'queued_offline'
                        ? 'Queued'
                        : 'Failed'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Notification Stream */}
              {filteredNotifications.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                  No WhatsApp logs match the selected filter.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredNotifications.map((msg) => {
                    const waUrl = generateWaLink(msg.recipientPhone, msg.message, defaultCountryCode);
                    const statusLabel =
                      msg.status === 'queued_offline'
                        ? 'Queued Offline'
                        : msg.status === 'failed'
                        ? 'Failed'
                        : msg.status === 'sent'
                        ? 'Sent via API'
                        : 'Delivered';
                    const statusColor =
                      msg.status === 'queued_offline'
                        ? 'text-amber-600 dark:text-amber-400'
                        : msg.status === 'failed'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400';

                    return (
                      <div
                        key={msg.id}
                        className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-white text-sm">
                              {msg.recipientName}
                            </span>
                            <span className="text-slate-500 ml-2 font-mono text-[11px]">
                              {msg.recipientPhone}
                            </span>
                          </div>
                          <div className={`flex items-center gap-1 font-medium text-[11px] ${statusColor}`}>
                            {msg.status === 'queued_offline' ? (
                              <Clock className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCheck className="w-3.5 h-3.5" />
                            )}
                            <span>{statusLabel}</span>
                          </div>
                        </div>

                        <div className="p-2.5 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-lg border border-emerald-100 dark:border-emerald-900/40 text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                          {msg.message}
                        </div>

                        {msg.errorMessage && (
                          <div className="text-[11px] text-rose-600 dark:text-rose-400">
                            Error: {msg.errorMessage}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{msg.type.replace(/_/g, ' ')}</span>
                            {msg.provider && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{msg.provider}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{formatReadableTimestamp(msg.timestamp)}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Open WhatsApp Web</span>
                            </a>
                            {canManageLogs && (
                              <button
                                type="button"
                                onClick={() => deleteWhatsAppNotification(msg.id)}
                                className="text-slate-400 hover:text-rose-600 p-1 transition-colors"
                                title="Delete log"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {hubTab === 'campaigns' && (
            <div className="space-y-5">
              {/* Campaign Composer */}
              <form
                onSubmit={(e) => void handleLaunchCampaign(e)}
                className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      New Broadcast Marketing Campaign
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Segment customers cleanly and personalize every message using customer variables.
                    </p>
                  </div>
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Users className="w-4 h-4" />
                    <span>{audiencePreview.length} Matched Recipients</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                      Campaign Title
                    </label>
                    <input
                      type="text"
                      value={campaignName}
                      onChange={(e) => setCampaignName(e.target.value)}
                      placeholder="Festive Silk Arrivals May 2026"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                      City Filter (Optional)
                    </label>
                    <input
                      type="text"
                      value={targetCity}
                      onChange={(e) => setTargetCity(e.target.value)}
                      placeholder="e.g. Colombo, Kandy"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                      Minimum Total Spend (Optional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={minPurchases}
                      onChange={(e) => setMinPurchases(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono"
                    />
                  </div>
                </div>

                {/* Segment Selector */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {AUDIENCE_SEGMENTS.map((seg) => {
                    const active = audienceSegment === seg.id;
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setAudienceSegment(seg.id)}
                        className={`text-left p-3 rounded-lg border transition-colors ${
                          active
                            ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                        }`}
                      >
                        <div className="font-semibold text-slate-900 dark:text-white">{seg.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{seg.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Message Template */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-medium text-slate-700 dark:text-slate-300">
                      Campaign Message Template
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {['customerName', 'storeName', 'city', 'loyaltyPoints', 'outstandingAmount'].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setCampaignTemplate((prev) => `${prev} {{${v}}}`.trim())}
                          className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[10px]"
                        >
                          {`{{${v}}}`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={4}
                    value={campaignTemplate}
                    onChange={(e) => setCampaignTemplate(e.target.value)}
                    className="w-full p-3 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg text-xs"
                    required
                  />
                </div>

                {/* Matched Recipient Preview */}
                {audiencePreview.length > 0 && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2.5">
                    Sample recipients:{' '}
                    {audiencePreview
                      .slice(0, 6)
                      .map((r) => `${r.name} (${r.phone})`)
                      .join(', ')}
                    {audiencePreview.length > 6 ? ` + ${audiencePreview.length - 6} more` : ''}
                  </div>
                )}

                {campaignFeedback && (
                  <div
                    className={`p-3 rounded-lg border text-xs ${
                      campaignFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    {campaignFeedback.text}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ignoreCampaignQuietHours}
                      onChange={(e) => setIgnoreCampaignQuietHours(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded border-slate-300"
                    />
                    <span>Override quiet hours for urgent broadcast</span>
                  </label>
                  <button
                    type="submit"
                    disabled={isLaunchingCampaign || audiencePreview.length === 0 || !canLaunchCampaigns}
                    title={!canLaunchCampaigns ? 'Only Store Managers and Admins can launch broadcasts.' : undefined}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold rounded-lg flex items-center gap-1.5"
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    <span>
                      {isLaunchingCampaign
                        ? 'Dispatching...'
                        : isOnline
                        ? `Launch Broadcast (${Math.min(50, audiencePreview.length)})`
                        : `Queue Offline (${Math.min(50, audiencePreview.length)})`}
                    </span>
                  </button>
                </div>
              </form>

              {/* Campaign History */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="p-4 text-xs font-semibold text-slate-900 dark:text-white">
                  Recent Campaign History ({whatsAppCampaigns.length})
                </div>
                {whatsAppCampaigns.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No marketing broadcasts launched yet.
                  </div>
                ) : (
                  whatsAppCampaigns.map((c) => (
                    <div key={c.id} className="p-4 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white text-sm">{c.name}</span>
                        <span className="text-[11px] text-slate-500">
                          {c.status.replace(/_/g, ' ')} · {new Date(c.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 line-clamp-2">{c.messageTemplate}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>Segment: {c.audienceSegment.replace(/_/g, ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span>Recipients: {c.recipientCount}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-600">Sent: {c.sentCount}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-600">Queued: {c.queuedCount}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-rose-600">Failed: {c.failedCount}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {hubTab === 'crm' && (
            <div className="space-y-4">
              {/* CRM Runner Toolbar */}
              <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Automated CRM Trigger Engine ({crmReadyCandidates.length} eligible alerts ready)
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Scans overdue credit, approaching/bounced cheques, ready tailoring orders, and scheduled supplier payments with cooldown protection.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer mr-2">
                    <input
                      type="checkbox"
                      checked={ignoreCrmQuietHours}
                      onChange={(e) => setIgnoreCrmQuietHours(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded border-slate-300"
                    />
                    <span>Bypass quiet hours</span>
                  </label>
                  {canManageCrmRules && (
                    <button
                      type="button"
                      onClick={() => setShowNewRuleForm((s) => !s)}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Rule</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRunningCrm || !canManageCrmRules}
                    title={!canManageCrmRules ? 'Only Accountants, Managers, and Admins can run CRM automation.' : undefined}
                    onClick={() => void handleRunCrmNow()}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold rounded-lg flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isRunningCrm ? 'Running...' : `Run CRM Automation (${crmReadyCandidates.length})`}</span>
                  </button>
                </div>
              </div>

              {crmRunFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    crmRunFeedback.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {crmRunFeedback.text}
                </div>
              )}

              {/* New Rule Form */}
              {showNewRuleForm && (
                <form
                  onSubmit={(e) => void handleCreateRule(e)}
                  className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
                >
                  <div className="font-semibold text-slate-900 dark:text-white">Create Automated CRM Trigger Rule</div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className="font-medium block mb-1">Rule Name</label>
                      <input
                        type="text"
                        value={newRuleName}
                        onChange={(e) => setNewRuleName(e.target.value)}
                        placeholder="7-Day Win-Back Reminder"
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                        required
                      />
                    </div>
                    <div>
                      <label className="font-medium block mb-1">Trigger Event</label>
                      <select
                        value={newRuleTrigger}
                        onChange={(e) => setNewRuleTrigger(e.target.value as WhatsAppCrmTriggerType)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                      >
                        {CRM_TRIGGERS.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="font-medium block mb-1">Cooldown (Hours)</label>
                      <input
                        type="number"
                        min={1}
                        value={newRuleCooldownHours}
                        onChange={(e) => setNewRuleCooldownHours(Number(e.target.value) || 48)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="font-medium block mb-1">Days Offset</label>
                      <input
                        type="number"
                        value={newRuleDaysOffset}
                        onChange={(e) => setNewRuleDaysOffset(Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="font-medium block mb-1">Min Amount Threshold</label>
                      <input
                        type="number"
                        min={0}
                        value={newRuleMinAmount}
                        onChange={(e) => setNewRuleMinAmount(Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-end justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewRuleForm(false)}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg"
                      >
                        Save CRM Rule
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={newRuleTemplate}
                    onChange={(e) => setNewRuleTemplate(e.target.value)}
                    className="w-full p-3 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg"
                    required
                  />
                </form>
              )}

              {/* Rules List */}
              <div className="space-y-2.5">
                {whatsAppCrmRules.map((rule) => {
                  const candidateCount = crmReadyCandidates.filter((c) => c.ruleId === rule.id).length;
                  return (
                    <div
                      key={rule.id}
                      className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            disabled={!canManageCrmRules}
                            onChange={() => void handleToggleRule(rule)}
                            className="w-4 h-4 text-emerald-600 rounded border-slate-300 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                          <span className="font-semibold text-sm text-slate-900 dark:text-white">
                            {rule.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{rule.triggerType.replace(/_/g, ' ')}</span>
                          <span aria-hidden="true">·</span>
                          <span>Cooldown: {rule.cooldownHours}h</span>
                          <span aria-hidden="true">·</span>
                          <span className={candidateCount > 0 ? 'text-emerald-600 font-semibold' : ''}>
                            {candidateCount} ready
                          </span>
                          {canManageCrmRules && (
                            <button
                              type="button"
                              onClick={() => void deleteWhatsAppCrmRule(rule.id)}
                              className="text-slate-400 hover:text-rose-600 p-1"
                              title="Delete rule"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800">
                        {rule.templateText}
                      </p>
                      {rule.lastRunAt && (
                        <div className="text-[11px] text-slate-400">
                          Last run: {new Date(rule.lastRunAt).toLocaleString()} · Dispatched: {rule.lastDispatchedCount ?? 0}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>
            Sent Logs: <strong className="text-slate-900 dark:text-white tabular-nums">{whatsAppNotifications.length}</strong>
            {' · '}Campaigns: <strong className="text-slate-900 dark:text-white tabular-nums">{whatsAppCampaigns.length}</strong>
            {' · '}CRM Rules: <strong className="text-slate-900 dark:text-white tabular-nums">{whatsAppCrmRules.length}</strong>
          </span>
          <div className="flex items-center gap-2">
            {canManageLogs && whatsAppNotifications.length > 0 && (
              <button
                type="button"
                onClick={clearWhatsAppNotifications}
                className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-100 font-semibold rounded-lg border border-rose-200 dark:border-rose-900/60 transition-colors cursor-pointer text-xs"
              >
                Clear All Logs
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 dark:bg-slate-700 text-white font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Close Hub
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
