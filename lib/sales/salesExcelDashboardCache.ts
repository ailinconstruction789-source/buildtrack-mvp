export interface SalesExcelDashboardPayload {
  plots: unknown[];
  sales: unknown[];
  fallbackSales: unknown[];
  leads: unknown[];
  rentalContracts?: unknown[];
  projects: unknown[];
  houseTypes: unknown[];
  evidence: unknown[];
  canonical?: boolean;
}

export interface SalesExcelCacheEntry {
  cacheKey: string;
  userScope: string;
  workspaceMode: string;
  projectKey: string;
  updatedAt: number;
  data: SalesExcelDashboardPayload;
}

const IDB_NAME = 'buildtrack_excel_dashboard_cache_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'excel_dashboard';
export const SALES_EXCEL_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const memoryCache = new Map<string, SalesExcelCacheEntry>();

export function buildSalesExcelCacheKey(
  userScope: string,
  workspaceMode: string,
  projectName: string | null
): string {
  const safeUser = userScope.trim();
  const safeMode = (workspaceMode || 'legacy').trim();
  const safeProj = (projectName || 'all').trim();
  return `${safeUser}::${safeMode}::${safeProj}`;
}

function isExpired(entry: SalesExcelCacheEntry, now = Date.now()): boolean {
  return !entry || typeof entry.updatedAt !== 'number' || now - entry.updatedAt > SALES_EXCEL_CACHE_TTL_MS;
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

async function idbGet(cacheKey: string): Promise<SalesExcelCacheEntry | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(cacheKey);
      req.onsuccess = () => resolve((req.result as SalesExcelCacheEntry) || null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbPut(entry: SalesExcelCacheEntry): Promise<void> {
  const db = await openCacheDb();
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

export function getSalesExcelMemoryCache(
  userScope: string | undefined,
  workspaceMode: string,
  projectName: string | null,
  now = Date.now()
): SalesExcelCacheEntry | null {
  if (!userScope || !userScope.trim() || workspaceMode === 'blocked') return null;
  const key = buildSalesExcelCacheKey(userScope, workspaceMode, projectName);
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (isExpired(entry, now)) {
    memoryCache.delete(key);
    return null;
  }
  return entry;
}

export async function readSalesExcelDeviceCache(
  userScope: string | undefined,
  workspaceMode: string,
  projectName: string | null,
  now = Date.now()
): Promise<SalesExcelCacheEntry | null> {
  if (!userScope || !userScope.trim() || workspaceMode === 'blocked') return null;
  const mem = getSalesExcelMemoryCache(userScope, workspaceMode, projectName, now);
  if (mem) return mem;

  const key = buildSalesExcelCacheKey(userScope, workspaceMode, projectName);
  const stored = await idbGet(key);
  if (!stored || isExpired(stored, now)) {
    return null;
  }
  memoryCache.set(key, stored);
  return stored;
}

export async function writeSalesExcelCache(
  userScope: string | undefined,
  workspaceMode: string,
  projectName: string | null,
  data: SalesExcelDashboardPayload,
  now = Date.now()
): Promise<SalesExcelCacheEntry | null> {
  if (!userScope || !userScope.trim() || workspaceMode === 'blocked') return null;
  const cacheKey = buildSalesExcelCacheKey(userScope, workspaceMode, projectName);
  const entry: SalesExcelCacheEntry = {
    cacheKey,
    userScope: userScope.trim(),
    workspaceMode: (workspaceMode || 'legacy').trim(),
    projectKey: (projectName || 'all').trim(),
    updatedAt: now,
    data,
  };
  memoryCache.set(cacheKey, entry);
  await idbPut(entry);
  return entry;
}

export async function clearSalesExcelCache(): Promise<void> {
  memoryCache.clear();
  await idbClearAll();
}
