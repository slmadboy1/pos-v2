/**
 * Global Currency & Financial Formatting Utilities
 * Guarantees unified currency presentation across all tabs, reports, POS screens, and receipts.
 */

import { StoreSettings } from '../types';

/**
 * Returns the configured currency symbol or defaults to '$'
 */
export function getCurrencySymbol(storeSettings?: Partial<StoreSettings> | null): string {
  if (!storeSettings?.currencySymbol) return 'Rs';
  // Strip dangerous HTML/script characters to prevent Stored XSS injection across printouts & UI
  const cleaned = storeSettings.currencySymbol.replace(/[<>"'&`/\\]/g, '').trim();
  return cleaned || 'Rs';
}

/**
 * Formats a monetary amount with the specified currency symbol.
 * Resilient against null, undefined, NaN, and strings.
 *
 * Examples:
 *   formatCurrency(1250.5, '$') -> "$1,250.50"
 *   formatCurrency(-450, 'Rs.') -> "-Rs. 450.00"
 *   formatCurrency(0, '₹') -> "₹0.00"
 */
export function formatCurrency(
  amount: number | string | undefined | null,
  currencySymbol: string = 'Rs',
  decimals: number = 2
): string {
  const sym = currencySymbol ? currencySymbol.trim() : 'Rs';
  
  if (amount === undefined || amount === null || amount === '') {
    return `${sym}0.00`;
  }

  const num = typeof amount === 'number' ? amount : parseFloat(String(amount));
  if (isNaN(num)) {
    return `${sym}0.00`;
  }

  const isNegative = num < 0;
  const absFormatted = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  // For symbols like "Rs." or "AED", add a small space; for single glyphs like "$", "₹", "€", "£", standard spacing
  const needsSpace = sym.length > 1;
  const symbolFormatted = needsSpace ? `${sym} ` : sym;

  if (isNegative) {
    return `-${symbolFormatted}${absFormatted}`;
  }
  return `${symbolFormatted}${absFormatted}`;
}

/**
 * Formats difference amounts with explicit sign (+ or -)
 */
export function formatCurrencyWithSign(
  amount: number | string | undefined | null,
  currencySymbol: string = 'Rs',
  decimals: number = 2
): string {
  const num = typeof amount === 'number' ? amount : parseFloat(String(amount || 0));
  if (isNaN(num) || num === 0) {
    return formatCurrency(0, currencySymbol, decimals);
  }
  if (num > 0) {
    return `+${formatCurrency(num, currencySymbol, decimals)}`;
  }
  return formatCurrency(num, currencySymbol, decimals);
}
