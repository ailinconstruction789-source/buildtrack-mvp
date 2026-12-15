import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearAllDeviceCaches,
  DEFAULT_DEVICE_SWR_TTL_MS,
  getDeviceSwrMemory,
  invalidateDeviceSwrNamespace,
  readDeviceSwrCache,
  writeDeviceSwrCache,
} from '../deviceSwrCache';
import {
  getTransferMatrixMemoryCache,
  writeTransferMatrixCache,
} from '@/lib/sales/transferMatrixCache';
import {
  getSalesExcelMemoryCache,
  writeSalesExcelCache,
} from '@/lib/sales/salesExcelDashboardCache';

describe('deviceSwrCache (Centralized Per-Device SWR Cache)', () => {
  beforeEach(async () => {
    await clearAllDeviceCaches();
  });

  it('isolates cached entries by namespace, userScope, and subKey', async () => {
    const t0 = 1_700_000_000_000;
    await writeDeviceSwrCache('contractor_hub', 'u-admin', 'all', { count: 12 }, { now: t0 });

    expect(getDeviceSwrMemory<{ count: number }>('contractor_hub', 'u-admin', 'all', t0 + 500)?.data.count).toBe(12);
    expect(getDeviceSwrMemory('contractor_hub', 'u-other', 'all', t0 + 500)).toBeNull();
    expect(getDeviceSwrMemory('qc_performance', 'u-admin', 'all', t0 + 500)).toBeNull();
    expect(getDeviceSwrMemory('contractor_hub', 'u-admin', 'other-key', t0 + 500)).toBeNull();
  });

  it('expires entries after configured TTL and supports namespace invalidation', async () => {
    const t0 = 1_700_000_000_000;
    await writeDeviceSwrCache('owner_analytics', 'u-owner', 'all', { ok: true }, { now: t0, ttlMs: 5_000 });
    expect(await readDeviceSwrCache('owner_analytics', 'u-owner', 'all', t0 + 5_001)).toBeNull();

    await writeDeviceSwrCache('planner_scoring', 'u-owner', 'all', { ok: true }, { now: t0 });
    expect(await readDeviceSwrCache('planner_scoring', 'u-owner', 'all', t0 + DEFAULT_DEVICE_SWR_TTL_MS + 1)).toBeNull();

    await writeDeviceSwrCache('planner_scoring', 'u-owner', 'all', { ok: true }, { now: t0 });
    await writeDeviceSwrCache('qc_performance', 'u-owner', 'all', { ok: true }, { now: t0 });
    invalidateDeviceSwrNamespace('planner_scoring');
    expect(getDeviceSwrMemory('planner_scoring', 'u-owner', 'all', t0 + 100)).toBeNull();
    expect(getDeviceSwrMemory('qc_performance', 'u-owner', 'all', t0 + 100)).not.toBeNull();
  });

  it('clearAllDeviceCaches wipes unified SWR store, Transfer Matrix cache, and Sales Excel cache together', async () => {
    const t0 = 1_700_000_000_000;
    await writeDeviceSwrCache('contractor_hub', 'u-1', 'all', { ok: true }, { now: t0 });
    await writeTransferMatrixCache(
      'u-1',
      'all',
      {
        plots: [{ id: 'p1' }],
        sales: [],
        leads: [],
        taskAssignments: [],
        taskTemplates: [],
        defects: [],
        promotions: [],
        plotOverallProgress: [],
        rentalContracts: [],
      },
      t0
    );
    await writeSalesExcelCache(
      'u-1',
      'legacy',
      null,
      {
        plots: [{ id: 'p1' }],
        sales: [],
        fallbackSales: [],
        leads: [],
        projects: [],
        houseTypes: [],
        evidence: [],
      },
      t0
    );

    await clearAllDeviceCaches();

    expect(getDeviceSwrMemory('contractor_hub', 'u-1', 'all', t0 + 100)).toBeNull();
    expect(getTransferMatrixMemoryCache('u-1', 'all', t0 + 100)).toBeNull();
    expect(getSalesExcelMemoryCache('u-1', 'legacy', null, t0 + 100)).toBeNull();
  });
});
