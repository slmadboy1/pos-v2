import { FabricItem, BulkImageSettings } from '../types';

export interface ImageMatchResult {
  file: File;
  previewUrl: string;
  originalFilename: string;
  cleanFilename: string;
  matchedFabric: FabricItem | null;
  matchType: 'exact_name' | 'sku_code' | 'barcode' | 'partial_name' | 'unmatched';
  confidence: number;
  hasExistingImage: boolean;
  manualOverrideFabricId?: string;
  status: 'matched' | 'unmatched' | 'skipped' | 'applied';
}

/**
 * Strips file extension and normalizes filename based on store configuration
 */
export function normalizeImageFilename(filename: string, settings?: Partial<BulkImageSettings>): string {
  // Strip file extension (.jpg, .jpeg, .png, .webp, .avif, .gif, .bmp)
  let clean = filename.replace(/\.(jpe?g|png|webp|avif|gif|bmp|svg)$/i, '').trim();

  const normalizeSpecialChars = settings?.normalizeSpecialChars ?? true;
  const caseSensitive = settings?.caseSensitive ?? false;

  if (normalizeSpecialChars) {
    // Replace hyphens, underscores, dots, and pluses with space
    clean = clean.replace(/[-_+.]/g, ' ');
    // Remove other punctuation characters (parentheses, brackets, quotes)
    clean = clean.replace(/[()[\]{}'"!@#$%^&*~`=<>?/:;\\]/g, ' ');
    // Collapse multiple spaces into one
    clean = clean.replace(/\s+/g, ' ').trim();
  }

  return caseSensitive ? clean : clean.toLowerCase();
}

/**
 * Normalizes text for product field comparisons
 */
function normalizeText(text: string, caseSensitive = false): string {
  if (!text) return '';
  let clean = text.replace(/[-_+.]/g, ' ');
  clean = clean.replace(/[()[\]{}'"!@#$%^&*~`=<>?/:;\\]/g, ' ');
  clean = clean.replace(/\s+/g, ' ').trim();
  return caseSensitive ? clean : clean.toLowerCase();
}

/**
 * Finds the best product match for an image filename according to configured rules
 */
export function findProductMatch(
  filename: string,
  fabrics: FabricItem[],
  settings: BulkImageSettings
): {
  matchedFabric: FabricItem | null;
  matchType: 'exact_name' | 'sku_code' | 'barcode' | 'partial_name' | 'unmatched';
  confidence: number;
} {
  const cleanName = normalizeImageFilename(filename, settings);
  const rawCleanWithoutExt = filename.replace(/\.(jpe?g|png|webp|avif|gif|bmp|svg)$/i, '').trim();
  const caseSensitive = settings.caseSensitive;

  // 1. Exact Name Matching Rule
  const matchExactName = (): FabricItem | null => {
    return (
      fabrics.find((f) => {
        const normFabName = normalizeText(f.name, caseSensitive);
        return normFabName === cleanName;
      }) || null
    );
  };

  // 2. Exact SKU / Fabric Code Matching Rule
  const matchSkuCode = (): FabricItem | null => {
    return (
      fabrics.find((f) => {
        const normCode = normalizeText(f.code, caseSensitive);
        const normRoll = f.rollId ? normalizeText(f.rollId, caseSensitive) : '';
        const normBatch = f.batchNumber ? normalizeText(f.batchNumber, caseSensitive) : '';
        return normCode === cleanName || normRoll === cleanName || normBatch === cleanName;
      }) || null
    );
  };

  // 3. Exact Barcode Matching Rule
  const matchBarcode = (): FabricItem | null => {
    const numericOnly = rawCleanWithoutExt.replace(/\D/g, '');
    return (
      fabrics.find((f) => {
        if (!f.barcode) return false;
        const normBarcode = f.barcode.trim();
        return (
          normBarcode.toLowerCase() === rawCleanWithoutExt.toLowerCase() ||
          (numericOnly.length >= 6 && normBarcode === numericOnly)
        );
      }) || null
    );
  };

  // 4. Partial / Fuzzy Token Matching Rule
  const matchPartialName = (): FabricItem | null => {
    if (!settings.matchByPartialWords) return null;
    const cleanTokens = cleanName.split(' ').filter((t) => t.length > 2);
    if (cleanTokens.length === 0) return null;

    let bestFabric: FabricItem | null = null;
    let maxOverlapScore = 0;

    for (const f of fabrics) {
      const fTokens = normalizeText(f.name, caseSensitive)
        .split(' ')
        .filter((t) => t.length > 2);
      if (fTokens.length === 0) continue;

      // Count token overlap
      let matchesCount = 0;
      for (const t of cleanTokens) {
        if (fTokens.includes(t)) {
          matchesCount++;
        }
      }

      const score = (matchesCount * 2) / (cleanTokens.length + fTokens.length);
      // Require at least 65% overlap
      if (score >= 0.65 && score > maxOverlapScore) {
        maxOverlapScore = score;
        bestFabric = f;
      }
    }

    return bestFabric;
  };

  // Execute matching strategy
  const rule = settings.defaultMatchRule || 'smart_cascade';

  if (rule === 'exact_name') {
    const f = matchExactName();
    if (f) return { matchedFabric: f, matchType: 'exact_name', confidence: 100 };
  } else if (rule === 'sku_code') {
    const f = matchSkuCode();
    if (f) return { matchedFabric: f, matchType: 'sku_code', confidence: 100 };
  } else if (rule === 'barcode') {
    const f = matchBarcode();
    if (f) return { matchedFabric: f, matchType: 'barcode', confidence: 100 };
  } else {
    // Smart Cascade: Priority 1: Exact Name -> Priority 2: SKU -> Priority 3: Barcode -> Priority 4: Partial Name
    const nameMatch = matchExactName();
    if (nameMatch) return { matchedFabric: nameMatch, matchType: 'exact_name', confidence: 100 };

    const skuMatch = matchSkuCode();
    if (skuMatch) return { matchedFabric: skuMatch, matchType: 'sku_code', confidence: 95 };

    const barcodeMatch = matchBarcode();
    if (barcodeMatch) return { matchedFabric: barcodeMatch, matchType: 'barcode', confidence: 90 };

    const partialMatch = matchPartialName();
    if (partialMatch) return { matchedFabric: partialMatch, matchType: 'partial_name', confidence: 75 };
  }

  return { matchedFabric: null, matchType: 'unmatched', confidence: 0 };
}

/**
 * Compresses an image file client-side using HTML5 Canvas to optimize performance and storage
 */
export function compressImageFile(
  file: File,
  maxDimension = 800,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    // If not an image, reject
    if (!file.type.startsWith('image/')) {
      return reject(new Error('File is not an image'));
    }

    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Scale down if either dimension exceeds maxDimension
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return resolve(readerEvent.target?.result as string);
        }

        // Draw image on canvas with high-quality smoothing
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        // Attempt WebP first, fallback to JPEG
        let dataUrl: string;
        try {
          dataUrl = canvas.toDataURL('image/webp', quality);
          // If browser doesn't support webp export, it will fallback to png
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
        } catch {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        resolve(dataUrl);
      };

      img.onerror = () => {
        // Fallback to original raw reader result if Image constructor fails
        resolve(readerEvent.target?.result as string);
      };

      img.src = readerEvent.target?.result as string;
    };

    reader.onerror = (err) => reject(err);
    reader.readAsDataURL(file);
  });
}
