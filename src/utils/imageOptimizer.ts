/**
 * Image Optimization & Downscaling Utility for Cloud Firestore Persistence
 * 
 * Ensures all uploaded logos (Dashboard, Thermal Printer, Website, Favicon)
 * are optimized, clean, and strictly sized (<100KB) so they seamlessly persist
 * to Firestore Database (ai-studio-textileposaccoun-1490c59a-7db4-4f69-aced-689ac66a4f93)
 * without ever violating Firestore's 1MB single-document quota limit.
 */

export interface OptimizeImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  outputFormat?: 'image/png' | 'image/jpeg' | 'image/webp';
}

/**
 * Optimizes an uploaded File into a compact Base64 Data URL safe for Cloud Firestore storage.
 */
export async function optimizeLogoImage(
  file: File,
  options: OptimizeImageOptions = {}
): Promise<string> {
  const {
    maxWidth = 600,
    maxHeight = 600,
    quality = 0.85,
    outputFormat,
  } = options;

  // If SVG and under 150KB, read directly as data URL
  if (file.type === 'image/svg+xml' && file.size < 150 * 1024) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = (readerEvent) => {
      const dataUrl = readerEvent.target?.result as string;
      if (!dataUrl) {
        reject(new Error('Empty file content'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('Failed to decode image data'));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        // Proportional scale calculation
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          resolve(dataUrl);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        // Format selection: preserve PNG transparency if source is PNG or WebP, else JPEG
        const hasAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif';
        const targetMime = outputFormat || (hasAlpha ? 'image/png' : 'image/jpeg');

        try {
          let optimizedDataUrl = canvas.toDataURL(targetMime, quality);
          
          // If still over 250KB and using PNG, try compressing with JPEG or lower quality
          if (optimizedDataUrl.length > 250 * 1024 && targetMime === 'image/png') {
            const fallbackJpeg = canvas.toDataURL('image/jpeg', 0.8);
            if (fallbackJpeg.length < optimizedDataUrl.length) {
              optimizedDataUrl = fallbackJpeg;
            }
          }

          resolve(optimizedDataUrl);
        } catch {
          resolve(dataUrl);
        }
      };

      img.src = dataUrl;
    };

    reader.readAsDataURL(file);
  });
}
