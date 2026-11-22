import { describe, it, expect, vi } from 'vitest';
import { isDynamicImportError, retryDynamicImport } from '../utils/lazyWithRetry';

describe('lazyWithRetry Dynamic Import Recovery', () => {
  it('identifies browser dynamic import and chunk fetch errors', () => {
    expect(isDynamicImportError(new TypeError('Failed to fetch dynamically imported module: /src/components/inventory/InventoryManager.tsx'))).toBe(true);
    expect(isDynamicImportError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isDynamicImportError(new Error('Loading chunk 14 failed.'))).toBe(true);
    expect(isDynamicImportError(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('retries transient dynamic import failures and resolves when fetch recovers', async () => {
    let attempts = 0;
    const importer = vi.fn(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new TypeError('Failed to fetch dynamically imported module');
      }
      return { default: () => null };
    });

    const mod = await retryDynamicImport(importer, { retries: 2, delayMs: 1 });
    expect(attempts).toBe(3);
    expect(mod.default).toBeTypeOf('function');
  });

  it('does not retry non-import runtime errors', async () => {
    const importer = vi.fn(async () => {
      throw new Error('Syntax or component error');
    });

    await expect(retryDynamicImport(importer, { retries: 2, delayMs: 1 })).rejects.toThrow('Syntax or component error');
    expect(importer).toHaveBeenCalledTimes(1);
  });
});
