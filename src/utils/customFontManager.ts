import React from 'react';
import { CustomUploadedFont, ReceiptFontSource, StoreSettings, ReceiptElementFontSettings } from '../types';

export interface PresetFontOption {
  id: string;
  name: string;
  family: string;
  category: 'Luxury Serif' | 'Imperial Display' | 'Artisan Script' | 'Modern Sans' | 'Monospace / Retro' | 'High Impact';
  description: string;
  cssFamily: string;
  recommendedFor: 'org' | 'branch' | 'title' | 'all';
}

export const PRESET_RECEIPT_FONTS: PresetFontOption[] = [
  {
    id: 'Playfair Display',
    name: 'Playfair Display',
    family: 'Playfair Display',
    category: 'Luxury Serif',
    description: 'Bespoke European luxury serif, ideal for silk houses & haute couture ateliers',
    cssFamily: "'Playfair Display', Georgia, 'Times New Roman', serif",
    recommendedFor: 'org',
  },
  {
    id: 'Cinzel',
    name: 'Cinzel',
    family: 'Cinzel',
    category: 'Imperial Display',
    description: 'Aristocratic Roman capitals, ideal for regal badges and grand store titles',
    cssFamily: "'Cinzel', 'Trajan Pro', 'Palatino Linotype', serif",
    recommendedFor: 'all',
  },
  {
    id: 'Great Vibes',
    name: 'Great Vibes',
    family: 'Great Vibes',
    category: 'Artisan Script',
    description: 'Flowing calligraphy signature, gives an artisanal bespoke look to brand names',
    cssFamily: "'Great Vibes', 'Brush Script MT', cursive",
    recommendedFor: 'org',
  },
  {
    id: 'Outfit',
    name: 'Outfit',
    family: 'Outfit',
    category: 'Modern Sans',
    description: 'Clean, high-fashion geometric sans with excellent clarity on thermal paper',
    cssFamily: "'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    recommendedFor: 'all',
  },
  {
    id: 'Plus Jakarta Sans',
    name: 'Plus Jakarta Sans',
    family: 'Plus Jakarta Sans',
    category: 'Modern Sans',
    description: 'Sharp contemporary boutique typeface, high legibility on 58mm & 80mm rolls',
    cssFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    recommendedFor: 'branch',
  },
  {
    id: 'Courier Prime',
    name: 'Courier Prime',
    family: 'Courier Prime',
    category: 'Monospace / Retro',
    description: 'Authentic mechanical typewriter cash register typeface for vintage receipts',
    cssFamily: "'Courier Prime', 'Courier New', Courier, monospace",
    recommendedFor: 'all',
  },
  {
    id: 'Impact',
    name: 'Impact Headline',
    family: 'Impact',
    category: 'High Impact',
    description: 'Ultra-bold condensed headline, commanding high-visibility on retail bills',
    cssFamily: "Impact, 'Arial Black', sans-serif",
    recommendedFor: 'title',
  },
  {
    id: 'Georgia',
    name: 'Georgia Warm Serif',
    family: 'Georgia',
    category: 'Luxury Serif',
    description: 'Warm, refined heritage serif built into all operating systems',
    cssFamily: "Georgia, 'Times New Roman', serif",
    recommendedFor: 'org',
  },
  {
    id: 'System Monospace',
    name: 'System POS Standard',
    family: "'Courier New', Courier, monospace",
    category: 'Monospace / Retro',
    description: 'Direct ESC/POS dot-matrix thermal printer default',
    cssFamily: "'Courier New', Courier, monospace",
    recommendedFor: 'all',
  },
];

const VALID_FONT_FORMATS = new Set(['truetype', 'opentype', 'woff', 'woff2']);

export function sanitizeFontFormat(format?: string): 'truetype' | 'opentype' | 'woff' | 'woff2' {
  return format && VALID_FONT_FORMATS.has(format) ? (format as 'truetype' | 'opentype' | 'woff' | 'woff2') : 'truetype';
}

export function sanitizeFontDataUrl(dataUrl?: string): string {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  const trimmed = dataUrl.trim();
  if (!/^data:(?:font|application)\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return '';
  }
  return trimmed.replace(/['"\\<>]/g, '');
}

export function sanitizeFontFamilyName(family?: string): string {
  return String(family || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Dynamically injects uploaded fonts into document.head as @font-face rules
 * so they instantly render in both the live DOM preview and modal windows.
 */
export function injectCustomReceiptFonts(fonts?: CustomUploadedFont[]): void {
  if (typeof document === 'undefined' || !fonts || !Array.isArray(fonts)) return;

  fonts.forEach((font) => {
    if (!font || !font.id || !font.family || !font.dataUrl) return;
    const safeUrl = sanitizeFontDataUrl(font.dataUrl);
    const safeFamily = sanitizeFontFamilyName(font.family);
    if (!safeUrl || !safeFamily) return;

    const styleId = `custom-receipt-font-${String(font.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;

    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }

    styleEl.textContent = `
      @font-face {
        font-family: '${safeFamily}';
        src: url('${safeUrl}') format('${sanitizeFontFormat(font.format)}');
        font-weight: normal;
        font-style: normal;
        font-display: swap;
      }
    `;
  });
}

/**
 * Processes a user-selected font file (.ttf, .otf, .woff, .woff2)
 * into a Base64-encoded CustomUploadedFont payload.
 */
export async function processFontFileUpload(file: File, customDisplayName?: string): Promise<CustomUploadedFont> {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  const validExtensions = ['ttf', 'otf', 'woff', 'woff2'];

  if (!validExtensions.includes(extension)) {
    throw new Error(`Unsupported font file format (.${extension}). Please upload .ttf, .otf, .woff, or .woff2.`);
  }

  // Guard against excessively large fonts (over 2.5MB) to ensure snappy sync & storage
  if (file.size > 2.5 * 1024 * 1024) {
    throw new Error(`Font file is too large (${(file.size / (1024 * 1024)).toFixed(1)}MB). Please upload a font under 2.5MB for fast printing.`);
  }

  const formatMap: Record<string, CustomUploadedFont['format']> = {
    ttf: 'truetype',
    otf: 'opentype',
    woff: 'woff',
    woff2: 'woff2',
  };

  const format = formatMap[extension] || 'truetype';

  // Generate safe sanitized CSS family name
  const rawBaseName = file.name.replace(/\.[^/.]+$/, '');
  const sanitizedFamily = rawBaseName.replace(/[^a-zA-Z0-9]/g, '') + '_f' + Math.floor(Math.random() * 10000);
  const prettyName =
    customDisplayName?.trim() ||
    rawBaseName
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read font file as base64 data.'));
      }
    };
    reader.onerror = () => reject(new Error('Error reading font file.'));
    reader.readAsDataURL(file);
  });

  const fontRecord: CustomUploadedFont = {
    id: `font_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: prettyName,
    family: sanitizedFamily,
    fileName: file.name,
    dataUrl,
    format,
    uploadedAt: Date.now(),
    fileSizeBytes: file.size,
  };

  // Register in current document immediately
  injectCustomReceiptFonts([fontRecord]);

  return fontRecord;
}

/**
 * Returns the CSS font-family string resolving either custom uploaded font or preset.
 */
export function resolveFontFamilyCss(
  family: string | undefined,
  customFonts?: CustomUploadedFont[],
  fallback = "'Courier New', Courier, monospace"
): string {
  if (!family) return fallback;

  // Check if it's one of our custom uploaded fonts
  const matchedCustom = customFonts?.find((f) => f.family === family || f.name === family);
  if (matchedCustom) {
    return `'${matchedCustom.family}', ${fallback}`;
  }

  // Check preset list
  const matchedPreset = PRESET_RECEIPT_FONTS.find((p) => p.family === family || p.id === family);
  if (matchedPreset) {
    return matchedPreset.cssFamily;
  }

  return `'${family}', ${fallback}`;
}

/**
 * Retrieves the active organization / brand name font configuration from store settings.
 */
export function getOrgNameFontSettings(settings?: StoreSettings | null): ReceiptElementFontSettings {
  return (
    settings?.invoiceHeader?.orgNameFont ||
    settings?.receiptOrgNameFont || {
      fontFamily: 'Playfair Display',
      fontSource: 'preset',
      fontSizePercent: 130,
      fontWeight: 'extra_bold',
      letterSpacing: '0.5px',
      textTransform: 'uppercase',
      fontStyle: 'normal',
    }
  );
}

/**
 * Returns React inline CSS properties so the configured Organization / Brand font
 * instantly reflects on any HTML/JSX element across the application.
 */
export function getOrgNameFontCssStyle(
  settings?: StoreSettings | null,
  options?: {
    includeSize?: boolean;
    includeWeight?: boolean;
    includeTransform?: boolean;
    includeSpacing?: boolean;
    includeStyle?: boolean;
  }
): React.CSSProperties {
  const orgFont = getOrgNameFontSettings(settings);
  const customFonts = settings?.customReceiptFonts || [];
  const cssFamily = resolveFontFamilyCss(orgFont.fontFamily, customFonts, "'Playfair Display', Georgia, serif");

  const style: React.CSSProperties = {
    fontFamily: cssFamily,
  };

  if (options?.includeSpacing !== false && orgFont.letterSpacing) {
    style.letterSpacing = orgFont.letterSpacing;
  }
  if (options?.includeTransform !== false && orgFont.textTransform && orgFont.textTransform !== 'none') {
    style.textTransform = orgFont.textTransform;
  }
  if (options?.includeStyle !== false && orgFont.fontStyle) {
    style.fontStyle = orgFont.fontStyle;
  }
  if (options?.includeWeight !== false && orgFont.fontWeight) {
    const weightMap: Record<string, number> = {
      normal: 400,
      '500': 500,
      '600': 600,
      bold: 700,
      extra_bold: 800,
    };
    style.fontWeight = weightMap[orgFont.fontWeight] || 800;
  }
  if (options?.includeSize && orgFont.fontSizePercent) {
    style.fontSize = `${orgFont.fontSizePercent}%`;
  }

  return style;
}

/**
 * Returns an inline CSS style string for HTML generation (printing, invoices, PDF templates).
 */
export function getOrgNameFontInlineCssString(settings?: StoreSettings | null): string {
  const orgFont = getOrgNameFontSettings(settings);
  const customFonts = settings?.customReceiptFonts || [];
  const cssFamily = resolveFontFamilyCss(orgFont.fontFamily, customFonts, "'Playfair Display', Georgia, serif");
  const weightMap: Record<string, string> = {
    normal: '400',
    '500': '500',
    '600': '600',
    bold: '700',
    extra_bold: '800',
  };
  const weight = weightMap[orgFont.fontWeight || 'extra_bold'] || '800';
  const spacing = orgFont.letterSpacing || '0.5px';
  const transform = orgFont.textTransform || 'uppercase';
  const fStyle = orgFont.fontStyle || 'normal';

  return `font-family: ${cssFamily}; font-weight: ${weight}; letter-spacing: ${spacing}; text-transform: ${transform}; font-style: ${fStyle};`;
}
