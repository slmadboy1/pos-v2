import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { WhatsAppApiProvider, WhatsAppAutomationSettings } from '../types';

export interface WhatsAppProviderSecretBundle {
  metaAccessToken: string;
  twilioAuthToken: string;
  customWebhookSecret: string;
}

export interface WhatsAppDispatchResult {
  ok: boolean;
  status: 'sent' | 'failed';
  provider: WhatsAppApiProvider;
  normalizedPhone: string;
  waLinkUrl: string;
  externalMessageId?: string;
  errorMessage?: string;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 "This host on this network"
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  const v4MappedMatch = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4MappedMatch) {
    return isPrivateOrReservedIpv4(v4MappedMatch[1]);
  }
  const family = net.isIP(ip);
  if (family === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (family === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7 ULA
    if (/^fe[89ab][0-9a-f]/i.test(ip)) return true; // fe80::/10 link-local
    if (ip.startsWith('ff')) return true; // multicast
    return false;
  }
  return false;
}

/**
 * Synchronous SSRF validator for custom WhatsApp webhook URLs.
 * Enforces HTTPS, forbids embedded credentials, non-standard local domains, and private/metadata IPs.
 */
export function assertSafeWebhookUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Custom webhook URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid custom webhook URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Custom webhook URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook URL must not contain embedded username or password.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, error: 'Webhook URL host is empty.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return { ok: false, error: `Blocked restricted local/internal webhook host "${host}".` };
  }

  if (net.isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    return { ok: false, error: `Blocked private or reserved webhook IP "${host}".` };
  }

  return { ok: true, url: parsed };
}

/**
 * Async SSRF validator that also resolves DNS records to block DNS-rebinding to private/loopback IPs.
 */
export async function assertSafeWebhookUrlAsync(
  rawUrl: string
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const syncCheck = assertSafeWebhookUrl(rawUrl);
  if (!syncCheck.ok) return syncCheck;

  const host = syncCheck.url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(host) !== 0) {
    return syncCheck;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, error: `Unable to resolve webhook host "${host}".` };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          ok: false,
          error: `Blocked webhook host "${host}" because it resolves to a private or reserved IP address.`,
        };
      }
    }
  } catch {
    return { ok: false, error: `DNS lookup failed for webhook host "${host}".` };
  }

  return syncCheck;
}

export function normalizeWhatsAppPhone(phone: string, defaultCountryCode = '+91'): string {
  const raw = String(phone || '').trim();
  if (!raw) return '';
  const ccDigits = String(defaultCountryCode || '+91').replace(/[^0-9]/g, '') || '91';
  if (raw.startsWith('+')) {
    const digits = raw.replace(/[^0-9]/g, '');
    return digits ? `+${digits}` : '';
  }
  if (raw.startsWith('00')) {
    const digits = raw.slice(2).replace(/[^0-9]/g, '');
    return digits ? `+${digits}` : '';
  }
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length >= 9) {
    return `+${ccDigits}${digits.slice(1)}`;
  }
  if (digits.length === 10) {
    return `+${ccDigits}${digits}`;
  }
  return `+${digits}`;
}

export function buildWaMeLink(phone: string, message: string, defaultCountryCode = '+91'): string {
  const normalized = normalizeWhatsAppPhone(phone, defaultCountryCode);
  const digits = normalized.replace(/[^0-9]/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(String(message || ''))}`;
}

export function interpolateWhatsAppTemplate(
  template: string,
  variables: Record<string, string | number | undefined | null>
): string {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
    const val = variables[key];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function isWithinQuietHours(
  settings: Partial<WhatsAppAutomationSettings> | undefined | null,
  now: Date = new Date()
): boolean {
  if (!settings?.quietHoursEnabled) return false;
  const parseMin = (hhmm: string | undefined, fallback: number): number => {
    const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return fallback;
    const h = Math.min(23, Math.max(0, Number(m[1])));
    const min = Math.min(59, Math.max(0, Number(m[2])));
    return h * 60 + min;
  };
  const start = parseMin(settings.quietHoursStart, 21 * 60);
  const end = parseMin(settings.quietHoursEnd, 9 * 60);
  const cur = now.getHours() * 60 + now.getMinutes();
  if (start === end) return false;
  if (start < end) {
    return cur >= start && cur < end;
  }
  // Overnight quiet window (e.g. 21:00 -> 09:00)
  return cur >= start || cur < end;
}

export function stripWhatsAppSecretsFromSettings(settings: Record<string, any>): Record<string, any> {
  if (!settings || typeof settings !== 'object') return settings;
  const copy: Record<string, any> = { ...settings };
  if (copy.whatsAppSettings && typeof copy.whatsAppSettings === 'object' && !Array.isArray(copy.whatsAppSettings)) {
    const waCopy: Record<string, any> = { ...copy.whatsAppSettings };
    delete waCopy.metaAccessToken;
    delete waCopy.twilioAuthToken;
    delete waCopy.customWebhookSecret;
    copy.whatsAppSettings = waCopy;
  }
  return copy;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: 'error',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchViaWhatsAppProvider(params: {
  settings?: Partial<WhatsAppAutomationSettings> | null;
  secrets?: Partial<WhatsAppProviderSecretBundle> | null;
  phoneNumber: string;
  customerName?: string;
  messageText: string;
  metadata?: Record<string, any>;
}): Promise<WhatsAppDispatchResult> {
  const settings = params.settings || {};
  const secrets = params.secrets || {};
  const provider: WhatsAppApiProvider =
    settings.provider && ['wa_link', 'meta_cloud', 'twilio', 'custom_webhook'].includes(settings.provider)
      ? settings.provider
      : 'wa_link';
  const defaultCountryCode = settings.defaultCountryCode || '+91';
  const normalizedPhone = normalizeWhatsAppPhone(params.phoneNumber, defaultCountryCode);
  const digits = normalizedPhone.replace(/[^0-9]/g, '');
  const waLinkUrl = buildWaMeLink(params.phoneNumber, params.messageText, defaultCountryCode);

  if (!digits) {
    return {
      ok: false,
      status: 'failed',
      provider,
      normalizedPhone: '',
      waLinkUrl: '',
      errorMessage: 'Recipient phone number is empty or invalid.',
    };
  }

  if (provider === 'wa_link') {
    return {
      ok: true,
      status: 'sent',
      provider: 'wa_link',
      normalizedPhone,
      waLinkUrl,
      externalMessageId: `walink_${Date.now().toString(36)}`,
    };
  }

  if (provider === 'meta_cloud') {
    const phoneNumberId = String(settings.metaPhoneNumberId || '').trim();
    const accessToken = String(secrets.metaAccessToken || '').trim();
    const rawApiVersion = String(settings.metaApiVersion || 'v21.0').trim();
    const apiVersion = /^v\d+\.\d+$/.test(rawApiVersion) ? rawApiVersion : 'v21.0';
    if (!phoneNumberId || !accessToken) {
      return {
        ok: false,
        status: 'failed',
        provider: 'meta_cloud',
        normalizedPhone,
        waLinkUrl,
        errorMessage: 'Meta Cloud API requires both Phone Number ID and server-vaulted Access Token.',
      };
    }
    try {
      const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
      const resp = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: digits,
          type: 'text',
          text: {
            preview_url: false,
            body: String(params.messageText || '').slice(0, 4096),
          },
        }),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          status: 'failed',
          provider: 'meta_cloud',
          normalizedPhone,
          waLinkUrl,
          errorMessage: json?.error?.message || `Meta Cloud API HTTP ${resp.status}`,
        };
      }
      return {
        ok: true,
        status: 'sent',
        provider: 'meta_cloud',
        normalizedPhone,
        waLinkUrl,
        externalMessageId: String(json?.messages?.[0]?.id || `meta_${Date.now().toString(36)}`),
      };
    } catch (err: any) {
      return {
        ok: false,
        status: 'failed',
        provider: 'meta_cloud',
        normalizedPhone,
        waLinkUrl,
        errorMessage: err?.name === 'AbortError' ? 'Meta Cloud API request timed out.' : String(err?.message || 'Meta Cloud request failed.'),
      };
    }
  }

  if (provider === 'twilio') {
    const accountSid = String(settings.twilioAccountSid || '').trim();
    const fromNumber = normalizeWhatsAppPhone(String(settings.twilioFromNumber || ''), defaultCountryCode);
    const authToken = String(secrets.twilioAuthToken || '').trim();
    if (!accountSid || !fromNumber || !authToken) {
      return {
        ok: false,
        status: 'failed',
        provider: 'twilio',
        normalizedPhone,
        waLinkUrl,
        errorMessage: 'Twilio WhatsApp requires Account SID, From Number, and server-vaulted Auth Token.',
      };
    }
    try {
      const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
      const formBody = new URLSearchParams({
        To: `whatsapp:${normalizedPhone}`,
        From: `whatsapp:${fromNumber}`,
        Body: String(params.messageText || '').slice(0, 1600),
      }).toString();
      const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
      const resp = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formBody,
      });
      const json: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          status: 'failed',
          provider: 'twilio',
          normalizedPhone,
          waLinkUrl,
          errorMessage: json?.message || `Twilio API HTTP ${resp.status}`,
        };
      }
      return {
        ok: true,
        status: 'sent',
        provider: 'twilio',
        normalizedPhone,
        waLinkUrl,
        externalMessageId: String(json?.sid || `twilio_${Date.now().toString(36)}`),
      };
    } catch (err: any) {
      return {
        ok: false,
        status: 'failed',
        provider: 'twilio',
        normalizedPhone,
        waLinkUrl,
        errorMessage: err?.name === 'AbortError' ? 'Twilio API request timed out.' : String(err?.message || 'Twilio request failed.'),
      };
    }
  }

  // custom_webhook
  const webhookUrl = String(settings.customWebhookUrl || '').trim();
  const safeUrl = await assertSafeWebhookUrlAsync(webhookUrl);
  if (safeUrl.ok === false) {
    return {
      ok: false,
      status: 'failed',
      provider: 'custom_webhook',
      normalizedPhone,
      waLinkUrl,
      errorMessage: safeUrl.error,
    };
  }

  const payloadStr = JSON.stringify({
    event: 'whatsapp.message',
    timestamp: new Date().toISOString(),
    recipientPhone: normalizedPhone,
    recipientName: params.customerName || '',
    messageText: params.messageText,
    metadata: params.metadata || {},
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (secrets.customWebhookSecret) {
    const hmac = crypto
      .createHmac('sha256', String(secrets.customWebhookSecret))
      .update(payloadStr)
      .digest('hex');
    const rawHeaderName = String(settings.customWebhookHeaderName || 'X-Webhook-Signature').trim();
    const safeHeaderName = /^[A-Za-z0-9-]+$/.test(rawHeaderName) ? rawHeaderName : 'X-Webhook-Signature';
    headers[safeHeaderName] = `sha256=${hmac}`;
  }

  try {
    const resp = await fetchWithTimeout(safeUrl.url.toString(), {
      method: 'POST',
      headers,
      body: payloadStr,
    });
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        ok: false,
        status: 'failed',
        provider: 'custom_webhook',
        normalizedPhone,
        waLinkUrl,
        errorMessage: json?.error || json?.message || `Custom Webhook HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      status: 'sent',
      provider: 'custom_webhook',
      normalizedPhone,
      waLinkUrl,
      externalMessageId: String(json?.messageId || json?.id || `wh_${Date.now().toString(36)}`),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 'failed',
      provider: 'custom_webhook',
      normalizedPhone,
      waLinkUrl,
      errorMessage: err?.name === 'AbortError' ? 'Custom webhook request timed out.' : String(err?.message || 'Custom webhook request failed.'),
    };
  }
}
