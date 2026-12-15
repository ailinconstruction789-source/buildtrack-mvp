import { BuildingStageName, HousePlot } from './types';

/**
 * Pure 4D Construction Time-Lapse engine for BuildTrack 3D LivingSite.
 * Derives chronological milestone dates from real `allUpdatesRecord` (or synthetic demo milestones)
 * and computes every house plot's historical progress, construction stage, and landscaping state
 * at any selected milestone date without mutating source data.
 */

export interface TimeLapseMilestone {
  dateStr: string;       // YYYY-MM-DD
  label: string;         // Concise Thai/short display label
  updatesCount: number;
}

export interface TimeLapseSummary {
  dateStr: string;
  completedCount: number;
  inProgressCount: number;
  notStartedCount: number;
  averageProgress: number;
}

const GRASS_TASK_RE = /ปูหญ้า|ปลูกหญ้า|จัดสวน|สนามหญ้า|landscape|turf|grass/i;

function toDateKey(raw: any): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const direct = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (direct) return direct[1];
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  // Convert to Asia/Bangkok (UTC+7) YYYY-MM-DD
  const bkk = new Date(d.getTime() + 7 * 3600 * 1000);
  return bkk.toISOString().slice(0, 10);
}

function formatShortThaiDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const y = Number(parts[0]) + 543;
  const mIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  const d = Number(parts[2]);
  return `${d} ${months[mIdx]} ${String(y).slice(-2)}`;
}

export function deriveStageFromProgress(progress: number): BuildingStageName {
  if (progress >= 100) return 'completed';
  if (progress >= 82) return 'finishing';
  if (progress >= 65) return 'roofing';
  if (progress >= 40) return 'masonry';
  if (progress >= 18) return 'structure';
  return 'foundation';
}

/**
 * Extracts ordered chronological milestone dates from real `allUpdatesRecord`.
 * If `allUpdatesRecord` is empty (e.g. Demo Mode), produces 10 smooth chronological steps
 * ending on `selectedDate` so the 4D scrubber always works seamlessly.
 */
export function buildTimeLapseMilestones(
  allUpdatesRecord: any[],
  selectedDate: string,
  isDemoMode = false
): TimeLapseMilestone[] {
  const endDate = toDateKey(selectedDate) || new Date().toISOString().slice(0, 10);

  if (!isDemoMode && Array.isArray(allUpdatesRecord) && allUpdatesRecord.length > 0) {
    const countsByDate = new Map<string, number>();
    for (const u of allUpdatesRecord) {
      const key = toDateKey(u?.created_at || u?.updated_at || u?.date);
      if (!key) continue;
      countsByDate.set(key, (countsByDate.get(key) || 0) + 1);
    }

    const sortedDates = Array.from(countsByDate.keys()).sort();
    if (sortedDates.length >= 2) {
      // Ensure endDate is included as final present-day frame
      if (sortedDates[sortedDates.length - 1] < endDate) {
        sortedDates.push(endDate);
      }
      // Cap milestone resolution to <= 36 smooth stops while always keeping first & last dates
      const step = sortedDates.length > 36 ? Math.ceil(sortedDates.length / 36) : 1;
      const picked: string[] = [];
      for (let i = 0; i < sortedDates.length; i += step) {
        picked.push(sortedDates[i]);
      }
      if (picked[picked.length - 1] !== sortedDates[sortedDates.length - 1]) {
        picked.push(sortedDates[sortedDates.length - 1]);
      }

      return picked.map(d => ({
        dateStr: d,
        label: formatShortThaiDate(d),
        updatesCount: countsByDate.get(d) || 0
      }));
    }
  }

  // Fallback / Demo Mode: 10 chronological milestones spanning 90 days ending on selectedDate
  const endMs = new Date(`${endDate}T12:00:00Z`).getTime();
  const milestones: TimeLapseMilestone[] = [];
  const totalSteps = 10;
  for (let i = 0; i < totalSteps; i++) {
    const daysAgo = Math.round(((totalSteps - 1 - i) / (totalSteps - 1)) * 90);
    const dt = new Date(endMs - daysAgo * 86400 * 1000);
    const dateStr = dt.toISOString().slice(0, 10);
    milestones.push({
      dateStr,
      label: formatShortThaiDate(dateStr),
      updatesCount: i === 0 ? 1 : i + 2
    });
  }
  return milestones;
}

/**
 * Projects all `houses` to their historical construction state on `targetDateStr`.
 * - For real projects with `allUpdatesRecord`: computes each plot's true historical progress
 *   as a monotonic proportion of task updates recorded on or before `targetDateStr`, scaled
 *   faithfully against the plot's current `overallProgress` so the final frame matches 100% live truth.
 * - For Demo Mode (or plots without dated update logs): smoothly interpolates construction growth
 *   deterministically per plot so houses rise organically across the timeline.
 */
export function deriveHousesAtTimeLapseDate(params: {
  houses: HousePlot[];
  allUpdatesRecord: any[];
  taskTemplates?: any[];
  milestones: TimeLapseMilestone[];
  milestoneIndex: number;
  isDemoMode?: boolean;
}): { houses: HousePlot[]; summary: TimeLapseSummary } {
  const { houses, allUpdatesRecord, taskTemplates = [], milestones, milestoneIndex, isDemoMode = false } = params;
  const clampedIdx = Math.max(0, Math.min(Math.max(0, milestones.length - 1), milestoneIndex));
  const targetDate = milestones[clampedIdx]?.dateStr || new Date().toISOString().slice(0, 10);
  const progressFraction = milestones.length > 1 ? clampedIdx / (milestones.length - 1) : 1;

  // At the final milestone (100% present day), return live houses untouched for exact parity
  if (clampedIdx >= milestones.length - 1) {
    return {
      houses,
      summary: computeTimeLapseSummary(houses, targetDate)
    };
  }

  // Index updates per plot (both by plot_id and plot_name)
  const tplNameById = new Map<string, string>();
  for (const t of taskTemplates) {
    if (t?.id) tplNameById.set(String(t.id), String(t.task_name || ''));
  }

  const updatesByPlot = new Map<string, Array<{ dateStr: string; taskKey: string; progress: number; isGrass: boolean }>>();
  if (!isDemoMode && Array.isArray(allUpdatesRecord) && allUpdatesRecord.length > 0) {
    for (const u of allUpdatesRecord) {
      const dKey = toDateKey(u?.created_at || u?.updated_at || u?.date);
      if (!dKey) continue;
      const pKey = String(u?.plot_id || u?.plot_name || '');
      if (!pKey) continue;
      const tId = String(u?.task_template_id || u?.action || 'task');
      const tName = tplNameById.get(String(u?.task_template_id || '')) || String(u?.action || '');
      const prog = Math.max(0, Math.min(100, Number(u?.progress ?? u?.current_progress ?? 0)));
      const entry = {
        dateStr: dKey,
        taskKey: tId,
        progress: prog,
        isGrass: GRASS_TASK_RE.test(tName)
      };
      if (!updatesByPlot.has(pKey)) updatesByPlot.set(pKey, []);
      updatesByPlot.get(pKey)!.push(entry);
    }
  }

  const derivedHouses = houses.map((house, idx) => {
    const liveProgress = Math.max(0, Math.min(100, Number(house.overallProgress || 0)));
    const plotLogs = updatesByPlot.get(house.id) || updatesByPlot.get(house.plotName) || [];

    let historicalProgress = 0;
    let historicalGrass = false;

    if (plotLogs.length > 0) {
      // Compare sum of max-progress-per-task up to targetDate vs total max-progress-per-task overall
      const totalByTask = new Map<string, number>();
      const uptoByTask = new Map<string, number>();

      for (const log of plotLogs) {
        totalByTask.set(log.taskKey, Math.max(totalByTask.get(log.taskKey) || 0, log.progress));
        if (log.dateStr <= targetDate) {
          uptoByTask.set(log.taskKey, Math.max(uptoByTask.get(log.taskKey) || 0, log.progress));
          if (log.isGrass && log.progress >= 100) {
            historicalGrass = true;
          }
        }
      }

      let totalSum = 0;
      totalByTask.forEach(v => { totalSum += v; });
      let uptoSum = 0;
      uptoByTask.forEach(v => { uptoSum += v; });

      if (totalSum > 0) {
        const ratio = Math.max(0, Math.min(1, uptoSum / totalSum));
        historicalProgress = Math.round(liveProgress * ratio);
      } else {
        historicalProgress = 0;
      }
    } else {
      // Deterministic staggered growth fallback (Demo mode or plots with no dated log history)
      const stagger = (idx % 5) * 0.08;
      const localT = Math.max(0, Math.min(1, (progressFraction - stagger) / Math.max(0.25, 1 - stagger)));
      historicalProgress = Math.round(liveProgress * localT);
      historicalGrass = Boolean(house.hasGrassLandscaped && historicalProgress >= 95);
    }

    const stage = deriveStageFromProgress(historicalProgress);
    const isCompletedAtDate = stage === 'completed' && historicalProgress >= 100;

    return {
      ...house,
      overallProgress: historicalProgress,
      currentStage: stage,
      hasGrassLandscaped: Boolean(house.hasGrassLandscaped && historicalGrass),
      // Occupancy cars/residents only appear once the house was actually completed on that historical date
      occupancyStatus: isCompletedAtDate
        ? house.occupancyStatus
        : house.occupancyStatus === 'transferred' || house.occupancyStatus === 'handover' || house.occupancyStatus === 'rented'
        ? 'booked'
        : house.occupancyStatus
    };
  });

  return {
    houses: derivedHouses,
    summary: computeTimeLapseSummary(derivedHouses, targetDate)
  };
}

function computeTimeLapseSummary(houses: HousePlot[], dateStr: string): TimeLapseSummary {
  let completedCount = 0;
  let inProgressCount = 0;
  let notStartedCount = 0;
  let sum = 0;

  for (const h of houses) {
    const p = Number(h.overallProgress || 0);
    sum += p;
    if (p >= 100 || h.currentStage === 'completed') {
      completedCount++;
    } else if (p > 0) {
      inProgressCount++;
    } else {
      notStartedCount++;
    }
  }

  return {
    dateStr,
    completedCount,
    inProgressCount,
    notStartedCount,
    averageProgress: houses.length > 0 ? Math.round(sum / houses.length) : 0
  };
}
