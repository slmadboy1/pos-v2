import { LocalStorageEstimate, OfflineQueueItem } from '../types';

const DB_NAME = 'TextilePOS_Enterprise_DB';
const DB_VERSION = 1;

export const STORES = {
  KEYVAL: 'keyval',
  IMAGES: 'images',
  OFFLINE_QUEUE: 'offline_queue',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export const isIndexedDBSupported = (): boolean => {
  return typeof window !== 'undefined' && 'indexedDB' in window;
};

export const getIndexedDB = (): Promise<IDBDatabase> => {
  if (!isIndexedDBSupported()) {
    return Promise.reject(new Error('IndexedDB is not supported in this environment'));
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // 1. General key-value store for large collections
      if (!db.objectStoreNames.contains(STORES.KEYVAL)) {
        db.createObjectStore(STORES.KEYVAL);
      }

      // 2. High-capacity Image store (fabric photos, swatches, receipt bitmaps)
      if (!db.objectStoreNames.contains(STORES.IMAGES)) {
        const imageStore = db.createObjectStore(STORES.IMAGES, { keyPath: 'id' });
        imageStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }

      // 3. Offline transactional queue (pending sales, inventory changes, credit entries)
      if (!db.objectStoreNames.contains(STORES.OFFLINE_QUEUE)) {
        const queueStore = db.createObjectStore(STORES.OFFLINE_QUEUE, { keyPath: 'id' });
        queueStore.createIndex('status', 'status', { unique: false });
        queueStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
};

// -------------------------------------------------------------
// Generic Store Accessors
// -------------------------------------------------------------
export const idbGet = async <T>(storeName: string, key: IDBValidKey): Promise<T | null> => {
  if (!isIndexedDBSupported()) return null;
  try {
    const db = await getIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Error reading key "${String(key)}" from ${storeName}:`, err);
    return null;
  }
};

export const idbSet = async (storeName: string, key: IDBValidKey, val: any): Promise<void> => {
  if (!isIndexedDBSupported()) return;
  try {
    const db = await getIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(val, key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Error writing key "${String(key)}" to ${storeName}:`, err);
  }
};

export const idbDelete = async (storeName: string, key: IDBValidKey): Promise<void> => {
  if (!isIndexedDBSupported()) return;
  try {
    const db = await getIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Error deleting key "${String(key)}" from ${storeName}:`, err);
  }
};

export const idbGetAll = async <T>(storeName: string): Promise<T[]> => {
  if (!isIndexedDBSupported()) return [];
  try {
    const db = await getIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Error getting all from ${storeName}:`, err);
    return [];
  }
};

export const idbClear = async (storeName: string): Promise<void> => {
  if (!isIndexedDBSupported()) return;
  try {
    const db = await getIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Error clearing store ${storeName}:`, err);
  }
};

// -------------------------------------------------------------
// Image Storage (Fabric Photos & High-Res Swatches)
// -------------------------------------------------------------
export interface CachedFabricImage {
  id: string;
  name: string;
  dataUrl: string;
  sizeBytes: number;
  updatedAt: string;
}

export const saveImageToIndexedDB = async (
  id: string,
  name: string,
  dataUrl: string
): Promise<void> => {
  if (!isIndexedDBSupported()) return;
  try {
    const db = await getIndexedDB();
    const sizeBytes = Math.round((dataUrl.length * 3) / 4);
    const record: CachedFabricImage = {
      id,
      name,
      dataUrl,
      sizeBytes,
      updatedAt: new Date().toISOString(),
    };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.IMAGES, 'readwrite');
      const store = tx.objectStore(STORES.IMAGES);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn(`[IndexedDB] Failed to cache image "${id}":`, err);
  }
};

export const getImageFromIndexedDB = async (id: string): Promise<string | null> => {
  if (!isIndexedDBSupported()) return null;
  try {
    const db = await getIndexedDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORES.IMAGES, 'readonly');
      const store = tx.objectStore(STORES.IMAGES);
      const req = store.get(id);
      req.onsuccess = () => {
        const item = req.result as CachedFabricImage | undefined;
        resolve(item?.dataUrl || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

// -------------------------------------------------------------
// Offline Transactional Queue
// -------------------------------------------------------------
export const enqueueOfflineAction = async (
  action: Omit<OfflineQueueItem, 'id' | 'timestamp' | 'status' | 'retries'>
): Promise<OfflineQueueItem> => {
  const item: OfflineQueueItem = {
    ...action,
    id: `offq_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toISOString(),
    status: 'pending',
    retries: 0,
  };

  if (isIndexedDBSupported()) {
    try {
      const db = await getIndexedDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORES.OFFLINE_QUEUE, 'readwrite');
        const store = tx.objectStore(STORES.OFFLINE_QUEUE);
        const req = store.put(item);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('[IndexedDB] Offline queue enqueue error:', e);
    }
  }

  // Backup mirror to localStorage in case IndexedDB has an issue
  try {
    const existingRaw = localStorage.getItem('textile_offline_queue');
    const existing: OfflineQueueItem[] = existingRaw ? JSON.parse(existingRaw) : [];
    localStorage.setItem('textile_offline_queue', JSON.stringify([item, ...existing.slice(0, 49)]));
  } catch {
    // Ignore localStorage quota errors gracefully
  }

  return item;
};

export const getPendingOfflineQueue = async (): Promise<OfflineQueueItem[]> => {
  if (isIndexedDBSupported()) {
    try {
      const all = await idbGetAll<OfflineQueueItem>(STORES.OFFLINE_QUEUE);
      return all.filter((i) => i.status === 'pending');
    } catch {
      // Fallback to localStorage
    }
  }
  try {
    const raw = localStorage.getItem('textile_offline_queue');
    if (raw) {
      const parsed: OfflineQueueItem[] = JSON.parse(raw);
      return parsed.filter((i) => i.status === 'pending');
    }
  } catch {
    // fallback
  }
  return [];
};

export const markOfflineActionSynced = async (id: string): Promise<void> => {
  if (isIndexedDBSupported()) {
    try {
      const db = await getIndexedDB();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORES.OFFLINE_QUEUE, 'readwrite');
        const store = tx.objectStore(STORES.OFFLINE_QUEUE);
        const getReq = store.get(id);
        getReq.onsuccess = () => {
          const item = getReq.result as OfflineQueueItem | undefined;
          if (item) {
            item.status = 'synced';
            store.put(item);
          }
          resolve();
        };
        getReq.onerror = () => resolve();
      });
    } catch (e) {
      console.warn('[IndexedDB] markOfflineActionSynced error:', e);
    }
  }

  // Also update localStorage mirror
  try {
    const raw = localStorage.getItem('textile_offline_queue');
    if (raw) {
      const parsed: OfflineQueueItem[] = JSON.parse(raw);
      const updated = parsed.map((item) => (item.id === id ? { ...item, status: 'synced' as const } : item));
      localStorage.setItem('textile_offline_queue', JSON.stringify(updated));
    }
  } catch {
    // ignore
  }
};

export const getAllOfflineQueue = async (): Promise<OfflineQueueItem[]> => {
  if (isIndexedDBSupported()) {
    try {
      return await idbGetAll<OfflineQueueItem>(STORES.OFFLINE_QUEUE);
    } catch {}
  }
  try {
    const raw = localStorage.getItem('textile_offline_queue');
    return raw ? (JSON.parse(raw) as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
};

export const saveOfflineQueueState = async (items: OfflineQueueItem[]): Promise<void> => {
  if (isIndexedDBSupported()) {
    try {
      const db = await getIndexedDB();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORES.OFFLINE_QUEUE, 'readwrite');
        const store = tx.objectStore(STORES.OFFLINE_QUEUE);
        store.clear();
        for (const item of items) {
          store.put(item);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (e) {
      console.warn('[IndexedDB] saveOfflineQueueState error:', e);
    }
  }
  try {
    localStorage.setItem('textile_offline_queue', JSON.stringify(items.slice(0, 100)));
  } catch {}
};

export const clearSyncedOfflineQueue = async (): Promise<void> => {
  if (isIndexedDBSupported()) {
    try {
      const all = await idbGetAll<OfflineQueueItem>(STORES.OFFLINE_QUEUE);
      const db = await getIndexedDB();
      const tx = db.transaction(STORES.OFFLINE_QUEUE, 'readwrite');
      const store = tx.objectStore(STORES.OFFLINE_QUEUE);
      for (const item of all) {
        if (item.status === 'synced') {
          store.delete(item.id);
        }
      }
    } catch (e) {
      console.warn('[IndexedDB] clearSyncedOfflineQueue error:', e);
    }
  }
  try {
    const raw = localStorage.getItem('textile_offline_queue');
    if (raw) {
      const parsed: OfflineQueueItem[] = JSON.parse(raw);
      const pendingOnly = parsed.filter((item) => item.status === 'pending');
      localStorage.setItem('textile_offline_queue', JSON.stringify(pendingOnly));
    }
  } catch {
    // ignore
  }
};

// -------------------------------------------------------------
// Storage Quota & Health Inspector
// -------------------------------------------------------------
export const getStorageUsageEstimate = async (): Promise<LocalStorageEstimate> => {
  let usageBytes = 0;
  let quotaBytes = 50 * 1024 * 1024 * 1024; // 50GB default fallback estimate
  let isPersistent = false;

  // 1. Browser Storage Manager API
  if (typeof navigator !== 'undefined' && navigator.storage) {
    if (navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage || 0;
        quotaBytes = est.quota || quotaBytes;
      } catch (e) {
        console.warn('Storage estimate failed:', e);
      }
    }
    if (navigator.storage.persisted) {
      try {
        isPersistent = await navigator.storage.persisted();
      } catch {
        // ignore
      }
    }
  }

  // 2. Count items in stores
  let salesCount = 0;
  let fabricsCount = 0;
  let customersCount = 0;
  let imagesCount = 0;
  let queueCount = 0;
  let logsCount = 0;
  let shiftsCount = 0;

  try {
    const cachedSales = await idbGet<any[]>(STORES.KEYVAL, 'textile_sales');
    salesCount = cachedSales ? cachedSales.length : 0;
  } catch {
    //
  }

  try {
    const cachedFabrics = await idbGet<any[]>(STORES.KEYVAL, 'textile_fabrics');
    fabricsCount = cachedFabrics ? cachedFabrics.length : 0;
  } catch {
    //
  }

  try {
    const allImages = await idbGetAll<CachedFabricImage>(STORES.IMAGES);
    imagesCount = allImages.length;
  } catch {
    //
  }

  try {
    const allQueue = await idbGetAll<OfflineQueueItem>(STORES.OFFLINE_QUEUE);
    queueCount = allQueue.filter((q) => q.status === 'pending').length;
  } catch {
    //
  }

  // Fallback to localStorage counts if IndexedDB is still initial
  if (salesCount === 0 && typeof localStorage !== 'undefined') {
    try {
      salesCount = JSON.parse(localStorage.getItem('textile_sales') || '[]').length;
    } catch {}
  }
  if (fabricsCount === 0 && typeof localStorage !== 'undefined') {
    try {
      fabricsCount = JSON.parse(localStorage.getItem('textile_fabrics') || '[]').length;
    } catch {}
  }
  if (typeof localStorage !== 'undefined') {
    try {
      customersCount = JSON.parse(localStorage.getItem('textile_customers') || '[]').length;
      logsCount = JSON.parse(localStorage.getItem('textile_activity_logs') || '[]').length;
      shiftsCount = JSON.parse(localStorage.getItem('textile_shifts') || '[]').length;
    } catch {}
  }

  // Calculate local storage bytes as part of usage if estimate is 0
  if (usageBytes === 0 && typeof localStorage !== 'undefined') {
    let lsBytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) {
        lsBytes += (key.length + (localStorage.getItem(key)?.length || 0)) * 2;
      }
    }
    usageBytes = lsBytes;
  }

  const usagePercent = quotaBytes > 0 ? (usageBytes / quotaBytes) * 100 : 0;

  return {
    usageBytes,
    quotaBytes,
    usagePercent: Number(usagePercent.toFixed(2)),
    isPersistent,
    indexedDBAvailable: isIndexedDBSupported(),
    cachedCollectionsCount: {
      sales: salesCount,
      fabrics: fabricsCount,
      images: imagesCount,
      customers: customersCount,
      offlineQueue: queueCount,
      activityLogs: logsCount,
      shifts: shiftsCount,
    },
  };
};

export const requestPersistentStorage = async (): Promise<boolean> => {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    try {
      const isPersisted = await navigator.storage.persist();
      return isPersisted;
    } catch (e) {
      console.warn('requestPersistentStorage error:', e);
      return false;
    }
  }
  return false;
};

// -------------------------------------------------------------
// Auto-Migration from localStorage to IndexedDB
// -------------------------------------------------------------
export const migrateLocalStorageToIndexedDB = async (): Promise<{
  migratedKeys: string[];
  bytesSaved: number;
}> => {
  if (!isIndexedDBSupported()) {
    return { migratedKeys: [], bytesSaved: 0 };
  }

  const criticalKeys = [
    'textile_sales',
    'textile_fabrics',
    'textile_customers',
    'textile_shifts',
    'textile_cash_tx',
    'textile_activity_logs',
    'textile_customer_credit_accounts',
    'textile_customer_credit_txs',
    'textile_inward_purchase_orders',
    'textile_goods_received_notes',
    'textile_stock_transfers',
    'textile_branch_chats',
    'textile_fabric_remnants',
    'textile_tailoring_orders',
    'textile_day_closing_reports',
    'textile_settings',
    'textile_locations',
    'textile_suppliers',
    'textile_supplier_transactions',
    'textile_bank_accounts',
    'textile_returns',
    'textile_system_alerts',
    'textile_float_discrepancy_alerts',
  ];

  const migratedKeys: string[] = [];
  let bytesSaved = 0;

  for (const key of criticalKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        await idbSet(STORES.KEYVAL, key, parsed);
        migratedKeys.push(key);
        bytesSaved += raw.length * 2;
      }
    } catch (err) {
      console.warn(`[IndexedDB Migration] Failed to migrate ${key}:`, err);
    }
  }

  return { migratedKeys, bytesSaved };
};
