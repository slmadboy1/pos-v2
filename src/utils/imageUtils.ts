/**
 * Sanitizes an image URL / data URI before passing to an <img> src attribute.
 * Returns `undefined` when empty, whitespace-only, 'null', or 'undefined' so
 * React omits the DOM `src` attribute instead of setting `src=""` (which triggers
 * a redundant browser page re-download).
 */
export function safeImageSrc(src?: string | null): string | undefined {
  if (typeof src !== 'string') return undefined;
  const trimmed = src.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') {
    return undefined;
  }
  return trimmed;
}
