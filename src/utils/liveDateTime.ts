import { useState, useEffect } from 'react';
import { StoreSettings, Location } from '../types';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats a Date (or timestamp string) cleanly with both date and real-time clock,
 * e.g. "15-Nov-2026 01:32:18 PM"
 */
export function formatLiveReceiptDateTime(dateInput: Date | string = new Date(), includeSeconds = true): string {
  const d = dateInput instanceof Date ? dateInput : parseReceiptDate(dateInput);
  if (!d || isNaN(d.getTime())) {
    return typeof dateInput === 'string' && dateInput.trim() ? dateInput : formatLiveReceiptDateTime(new Date(), includeSeconds);
  }
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();

  let hours = d.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hh = String(hours).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');

  return includeSeconds
    ? `${day}-${mon}-${year} ${hh}:${mm}:${ss} ${ampm}`
    : `${day}-${mon}-${year} ${hh}:${mm} ${ampm}`;
}

function parseReceiptDate(raw: string): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // Try standard ISO or "YYYY-MM-DD HH:mm:ss"
  const normalized = trimmed.includes(' ') && !trimmed.includes('T') ? trimmed.replace(' ', 'T') : trimmed;
  const parsed = new Date(normalized);
  if (!isNaN(parsed.getTime())) return parsed;
  return null;
}

/**
 * React hook returning a live-ticking Date synced in real time (default every 1 second)
 * so all receipt previews always display live date & time rather than static dates.
 */
export function useLiveClock(intervalMs = 1000): Date {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}

export interface ResolvedReceiptFontSizes {
  basePx: number;
  tablePx: number;
  metaPx: number;
  totalsPx: number;
}

/**
 * Resolves effective receipt font sizes in pixels, honoring branch custom profile overrides,
 * then global store settings, with crisp paper-size fallbacks.
 */
export function resolveReceiptFontSizes(
  settings: StoreSettings,
  location?: Location,
  paperOverride?: '80mm' | '58mm' | 'a4',
  numCols = 5
): ResolvedReceiptFontSizes {
  const bSettings = location?.branchSettings?.useCustomReceiptProfile ? location.branchSettings : undefined;

  const is58mm =
    paperOverride === '58mm' ||
    (!paperOverride &&
      (bSettings?.branchPaperSize === 'thermal_58mm' ||
        (!bSettings?.branchPaperSize && settings.receiptPaperSize === 'thermal_58mm') ||
        settings.selectedReceiptPrinterId === 'xprinter_pos58'));

  const isA4 =
    paperOverride === 'a4' ||
    (!paperOverride &&
      !is58mm &&
      (bSettings?.branchPaperSize === 'a4_standard' ||
        (!bSettings?.branchPaperSize &&
          (settings.receiptPaperSize === 'a4_standard' || settings.receiptPaperSize === 'a5_landscape')) ||
        settings.selectedReceiptPrinterId === 'standard_laser_a4'));

  const defaultBase = is58mm ? 10 : isA4 ? 12 : 11;
  const defaultTable = isA4 ? 11.5 : numCols >= 6 ? (is58mm ? 8.5 : 9) : numCols >= 5 ? (is58mm ? 9 : 9.5) : is58mm ? 9.5 : 10.5;
  const defaultMeta = is58mm ? 9 : isA4 ? 11 : 10;
  const defaultTotals = is58mm ? 11 : isA4 ? 13 : 12;

  const clamp = (val: unknown, fallback: number, min = 7, max = 24): number => {
    const num = Number(val);
    return Number.isFinite(num) && num >= min && num <= max ? num : fallback;
  };

  const basePx = clamp(
    bSettings?.branchBaseFontSizePx ?? settings.receiptBaseFontSizePx,
    defaultBase
  );
  const tablePx = clamp(
    bSettings?.branchTableFontSizePx ?? settings.receiptTableFontSizePx,
    defaultTable
  );
  const metaPx = clamp(
    bSettings?.branchMetaFontSizePx ?? settings.receiptMetaFontSizePx,
    defaultMeta
  );
  const totalsPx = clamp(
    bSettings?.branchTotalsFontSizePx ?? settings.receiptTotalsFontSizePx,
    defaultTotals
  );

  return { basePx, tablePx, metaPx, totalsPx };
}
