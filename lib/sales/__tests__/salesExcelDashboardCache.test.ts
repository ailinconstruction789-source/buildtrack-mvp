import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearSalesExcelCache,
  getSalesExcelMemoryCache,
  readSalesExcelDeviceCache,
  SALES_EXCEL_CACHE_TTL_MS,
  writeSalesExcelCache,
  type SalesExcelDashboardPayload,
} from '../salesExcelDashboardCache';

const SAMPLE_EXCEL_PAYLOAD: SalesExcelDashboardPayload = {
  plots: [{ id: 'p-1', plot_name: 'A1', project_name: 'ไอลิน6' }],
  sales: [{ saleId: 's-1', projectName: 'ไอลิน6' }],
  fallbackSales: [],
  leads: [],
  rentalContracts: [],
  projects: [{ name: 'ไอลิน6', is_closed: false }],
  houseTypes: [],
  evidence: [],
};

describe('salesExcelDashboardCache (Memory + Device Cache SWR)', () => {
  beforeEach(async () => {
    await clearSalesExcelCache();
  });

  it('scopes cache strictly by user, workspace mode, and project, and bypasses when blocked or unscoped', async () => {
    const t0 = 1_700_000_000_000;
    await writeSalesExcelCache('user-1', 'legacy', null, SAMPLE_EXCEL_PAYLOAD, t0);

    const hit = getSalesExcelMemoryCache('user-1', 'legacy', null, t0 + 1000);
    expect(hit).not.toBeNull();
    expect((hit?.data.plots[0] as { plot_name?: string })?.plot_name).toBe('A1');

    // Isolation checks
    expect(getSalesExcelMemoryCache('user-2', 'legacy', null, t0 + 1000)).toBeNull();
    expect(getSalesExcelMemoryCache('user-1', 'central', null, t0 + 1000)).toBeNull();
    expect(getSalesExcelMemoryCache('user-1', 'legacy', 'ไอลิน6', t0 + 1000)).toBeNull();

    // Fail-closed checks: blocked mode or missing userScope must never read/write cache
    expect(await writeSalesExcelCache('user-1', 'blocked', null, SAMPLE_EXCEL_PAYLOAD, t0)).toBeNull();
    expect(getSalesExcelMemoryCache('user-1', 'blocked', null, t0 + 1000)).toBeNull();
    expect(await writeSalesExcelCache(undefined, 'legacy', null, SAMPLE_EXCEL_PAYLOAD, t0)).toBeNull();
  });

  it('expires after TTL and clears completely on logout', async () => {
    const t0 = 1_700_000_000_000;
    await writeSalesExcelCache('user-1', 'legacy', null, SAMPLE_EXCEL_PAYLOAD, t0);

    expect(
      await readSalesExcelDeviceCache('user-1', 'legacy', null, t0 + SALES_EXCEL_CACHE_TTL_MS + 1)
    ).toBeNull();

    await writeSalesExcelCache('user-1', 'legacy', null, SAMPLE_EXCEL_PAYLOAD, t0);
    await clearSalesExcelCache();
    expect(getSalesExcelMemoryCache('user-1', 'legacy', null, t0 + 100)).toBeNull();
  });
});
