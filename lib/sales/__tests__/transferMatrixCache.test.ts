import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearTransferMatrixCache,
  getTransferMatrixMemoryCache,
  patchTransferMatrixCachedPlot,
  readTransferMatrixDeviceCache,
  TRANSFER_MATRIX_CACHE_TTL_MS,
  writeTransferMatrixCache,
  type TransferMatrixCachePayload,
} from '../transferMatrixCache';

const SAMPLE_PAYLOAD: TransferMatrixCachePayload = {
  plots: [{ id: 'p-65', plot_name: '65', project_name: 'ไอลิน 3', handover_notes: '' }],
  sales: [],
  leads: [],
  taskAssignments: [],
  taskTemplates: [],
  defects: [],
  promotions: [],
  plotOverallProgress: [],
  rentalContracts: [],
};

describe('transferMatrixCache (Memory + Device Cache SWR)', () => {
  beforeEach(async () => {
    await clearTransferMatrixCache();
  });

  it('stores and reads cache scoped by user and project without cross-user leakage', async () => {
    const t0 = 1_700_000_000_000;
    await writeTransferMatrixCache('user-a', 'all', SAMPLE_PAYLOAD, t0);

    const hitA = getTransferMatrixMemoryCache('user-a', 'all', t0 + 1000);
    expect(hitA).not.toBeNull();
    expect(hitA?.data.plots[0].plot_name).toBe('65');

    // Different user or different project must NOT see user-a's cached rows
    expect(getTransferMatrixMemoryCache('user-b', 'all', t0 + 1000)).toBeNull();
    expect(getTransferMatrixMemoryCache('user-a', 'ไอลิน 3', t0 + 1000)).toBeNull();
  });

  it('expires cached entries cleanly after TTL', async () => {
    const t0 = 1_700_000_000_000;
    await writeTransferMatrixCache('user-a', 'all', SAMPLE_PAYLOAD, t0);

    expect(
      await readTransferMatrixDeviceCache('user-a', 'all', t0 + TRANSFER_MATRIX_CACHE_TTL_MS + 1)
    ).toBeNull();
  });

  it('patches cached plot immediately when toggling checklist tags and clears on logout', async () => {
    const t0 = 1_700_000_000_000;
    await writeTransferMatrixCache('user-a', 'all', SAMPLE_PAYLOAD, t0);

    patchTransferMatrixCachedPlot('user-a', 'all', 'p-65', {
      handover_notes: '[task_sanitary:done]',
    });

    const patched = getTransferMatrixMemoryCache('user-a', 'all', t0 + 500);
    expect(patched?.data.plots[0].handover_notes).toBe('[task_sanitary:done]');

    await clearTransferMatrixCache();
    expect(getTransferMatrixMemoryCache('user-a', 'all', t0 + 500)).toBeNull();
  });
});
