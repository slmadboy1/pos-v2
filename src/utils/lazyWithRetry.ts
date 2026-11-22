import React, { ComponentType } from 'react';

const RELOAD_STORAGE_KEY = 'textile_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 10_000;

export function isDynamicImportError(error: unknown): boolean {
  if (!error) return false;
  const msg = String(
    typeof error === 'object' && error !== null && 'message' in error
      ? (error as { message?: unknown }).message
      : error
  ).toLowerCase();

  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk')
  );
}

export function clearDynamicImportReloadFlag(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(RELOAD_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access restriction
  }
}

export async function retryDynamicImport<T>(
  importer: () => Promise<T>,
  options: {
    retries?: number;
    delayMs?: number;
    triggerReload?: () => void;
    now?: number;
  } = {}
): Promise<T> {
  const retries = options.retries ?? 2;
  const delayMs = options.delayMs ?? 250;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const mod = await importer();
      return mod;
    } catch (err) {
      lastError = err;
      if (!isDynamicImportError(err)) {
        throw err;
      }
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
      }
    }
  }

  // If dynamic module fetch still fails (e.g. stale Vite optimize-dep hash after dev server update),
  // reload the window at most once per cooldown window while preserving active tab in localStorage.
  if (typeof window !== 'undefined' && isDynamicImportError(lastError)) {
    const now = options.now ?? Date.now();
    let lastReload = 0;
    try {
      lastReload = Number(sessionStorage.getItem(RELOAD_STORAGE_KEY) || 0);
    } catch {
      lastReload = 0;
    }

    if (!lastReload || now - lastReload > RELOAD_COOLDOWN_MS) {
      try {
        sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
      } catch {
        // Ignore storage restriction
      }
      if (options.triggerReload) {
        options.triggerReload();
      } else {
        window.location.reload();
        // Hold Suspense fallback briefly while browser navigates
        return new Promise<T>(() => {});
      }
    }
  }

  throw lastError;
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(() => retryDynamicImport(importer));
}
