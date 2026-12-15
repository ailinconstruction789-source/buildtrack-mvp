import { clearTransferMatrixCache } from '@/lib/sales/transferMatrixCache';
import { clearSalesExcelCache } from '@/lib/sales/salesExcelDashboardCache';

export interface DeviceSwrEntry<T> {
  cacheKey: string;
  namespace: string;
  userScope: string;
  subKey: string;
  updatedAt: number;
  ttlMs: number;
  data: T;
}

const IDB_NAME = 'buildtrack_swr_device_cache_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'entries';
export const DEFAULT_DEVICE_SWR_TTL_MS = 30 * 60 * 1000; // 30 minutes

const memoryStore = new Map<string, DeviceSwrEntry<unknown>>();

export function buildDeviceSwrKey(
  namespace: string,
  userScope: string,
  subKey = 'default'
): string {
  return `${namespace.trim()}::${userScope.trim()}::${(subKey || 'default').trim()}`;
}

function isEntryExpired(entry: DeviceSwrEntry<unknown>, now = Date.now()): boolean {
  const ttl = typeof entry.ttlMs === 'number' && entry.ttlMs > 0 ? entry.ttlMs : DEFAULT_DEVICE_SWR_TTL_MS;
  return !entry || typeof entry.updatedAt !== 'number' || now - entry.updatedAt > ttl;
}

function openSwrDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'cacheKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(cacheKey: string): Promise<DeviceSwrEntry<T> | null> {
  const db = await openSwrDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(cacheKey);
      req.onsuccess = () => resolve((req.result as DeviceSwrEntry<T>) || null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbPut<T>(entry: DeviceSwrEntry<T>): Promise<void> {
  const db = await openSwrDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function idbClear(): Promise<void> {
  const db = await openSwrDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function getDeviceSwrMemory<T>(
  namespace: string,
  userScope: string | null | undefined,
  subKey = 'default',
  now = Date.now()
): DeviceSwrEntry<T> | null {
  if (!userScope || !userScope.trim()) return null;
  const key = buildDeviceSwrKey(namespace, userScope, subKey);
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (isEntryExpired(entry, now)) {
    memoryStore.delete(key);
    return null;
  }
  return entry as DeviceSwrEntry<T>;
}

export async function readDeviceSwrCache<T>(
  namespace: string,
  userScope: string | null | undefined,
  subKey = 'default',
  now = Date.now()
): Promise<DeviceSwrEntry<T> | null> {
  if (!userScope || !userScope.trim()) return null;
  const mem = getDeviceSwrMemory<T>(namespace, userScope, subKey, now);
  if (mem) return mem;

  const key = buildDeviceSwrKey(namespace, userScope, subKey);
  const stored = await idbGet<T>(key);
  if (!stored || isEntryExpired(stored as DeviceSwrEntry<unknown>, now)) {
    return null;
  }
  memoryStore.set(key, stored as DeviceSwrEntry<unknown>);
  return stored;
}

export async function writeDeviceSwrCache<T>(
  namespace: string,
  userScope: string | null | undefined,
  subKey: string,
  data: T,
  options?: { ttlMs?: number; now?: number }
): Promise<DeviceSwrEntry<T> | null> {
  if (!userScope || !userScope.trim()) return null;
  const cacheKey = buildDeviceSwrKey(namespace, userScope, subKey);
  const entry: DeviceSwrEntry<T> = {
    cacheKey,
    namespace: namespace.trim(),
    userScope: userScope.trim(),
    subKey: (subKey || 'default').trim(),
    updatedAt: options?.now ?? Date.now(),
    ttlMs: options?.ttlMs ?? DEFAULT_DEVICE_SWR_TTL_MS,
    data,
  };
  memoryStore.set(cacheKey, entry as DeviceSwrEntry<unknown>);
  await idbPut(entry);
  return entry;
}

export function invalidateDeviceSwrNamespace(namespace: string): void {
  const prefix = `${namespace.trim()}::`;
  for (const key of memoryStore.keys()) {
    if (key.startsWith(prefix)) {
      memoryStore.delete(key);
    }
  }
}

export async function clearAllDeviceCaches(): Promise<void> {
  memoryStore.clear();
  await Promise.all([
    idbClear(),
    clearTransferMatrixCache(),
    clearSalesExcelCache(),
  ]);
}
