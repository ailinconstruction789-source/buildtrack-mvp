export type TransferMatrixRecord = Record<string, unknown>;

export interface TransferMatrixCachePayload {
  plots: TransferMatrixRecord[];
  sales: TransferMatrixRecord[];
  leads: TransferMatrixRecord[];
  taskAssignments: TransferMatrixRecord[];
  taskTemplates: TransferMatrixRecord[];
  defects: TransferMatrixRecord[];
  promotions: TransferMatrixRecord[];
  plotOverallProgress: TransferMatrixRecord[];
  rentalContracts: TransferMatrixRecord[];
}

export interface TransferMatrixCacheEntry {
  cacheKey: string;
  userScope: string;
  projectKey: string;
  updatedAt: number;
  data: TransferMatrixCachePayload;
}

const IDB_NAME = 'buildtrack_device_cache_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'transfer_matrix';
export const TRANSFER_MATRIX_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const memoryCache = new Map<string, TransferMatrixCacheEntry>();

export function buildTransferMatrixCacheKey(userScope: string, projectKey: string): string {
  const safeUser = (userScope || 'anonymous').trim();
  const safeProj = (projectKey || 'all').trim();
  return `${safeUser}::${safeProj}`;
}

function isExpired(entry: TransferMatrixCacheEntry, now = Date.now()): boolean {
  return !entry || typeof entry.updatedAt !== 'number' || now - entry.updatedAt > TRANSFER_MATRIX_CACHE_TTL_MS;
}

function openCacheDb(): Promise<IDBDatabase | null> {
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

async function idbGet(cacheKey: string): Promise<TransferMatrixCacheEntry | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(cacheKey);
      req.onsuccess = () => resolve((req.result as TransferMatrixCacheEntry) || null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbPut(entry: TransferMatrixCacheEntry): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(entry);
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

async function idbClearAll(): Promise<void> {
  const db = await openCacheDb();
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

export function getTransferMatrixMemoryCache(
  userScope: string,
  projectKey: string,
  now = Date.now()
): TransferMatrixCacheEntry | null {
  const key = buildTransferMatrixCacheKey(userScope, projectKey);
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (isExpired(entry, now)) {
    memoryCache.delete(key);
    return null;
  }
  return entry;
}

export async function readTransferMatrixDeviceCache(
  userScope: string,
  projectKey: string,
  now = Date.now()
): Promise<TransferMatrixCacheEntry | null> {
  const mem = getTransferMatrixMemoryCache(userScope, projectKey, now);
  if (mem) return mem;

  const key = buildTransferMatrixCacheKey(userScope, projectKey);
  const stored = await idbGet(key);
  if (!stored || isExpired(stored, now)) {
    return null;
  }
  memoryCache.set(key, stored);
  return stored;
}

export async function writeTransferMatrixCache(
  userScope: string,
  projectKey: string,
  data: TransferMatrixCachePayload,
  now = Date.now()
): Promise<TransferMatrixCacheEntry> {
  const cacheKey = buildTransferMatrixCacheKey(userScope, projectKey);
  const entry: TransferMatrixCacheEntry = {
    cacheKey,
    userScope: (userScope || 'anonymous').trim(),
    projectKey: (projectKey || 'all').trim(),
    updatedAt: now,
    data,
  };
  memoryCache.set(cacheKey, entry);
  await idbPut(entry);
  return entry;
}

export function patchTransferMatrixCachedPlot(
  userScope: string,
  projectKey: string,
  plotId: string,
  patch: Record<string, unknown>
): void {
  const key = buildTransferMatrixCacheKey(userScope, projectKey);
  const existing = memoryCache.get(key);
  if (!existing) return;
  const updatedEntry: TransferMatrixCacheEntry = {
    ...existing,
    data: {
      ...existing.data,
      plots: existing.data.plots.map((p) =>
        String(p.id) === String(plotId) ? { ...p, ...patch } : p
      ),
    },
  };
  memoryCache.set(key, updatedEntry);
  void idbPut(updatedEntry);
}

export async function clearTransferMatrixCache(): Promise<void> {
  memoryCache.clear();
  await idbClearAll();
}
