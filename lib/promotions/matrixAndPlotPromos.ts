import type { ProjectPromotion, PromotionBookingChoice, PromotionTier } from '@/types/promotions';
import { getPromotionsForProject } from './projectPromotions';
import {
  extractCashValueFromPromoRow,
  isLegacyFullCashPromoRow,
  partitionPlotPromotions,
  type EvaluatedTransferPromotion,
  type TransferDateAnchors,
  type TransferPromoRowLike,
} from './transferPromotions';
import { isPartialPromoDiscountRow } from './promotionCatalog';

export interface MatrixMasterItem {
  category: string;
  item_name: string;
  quantity: number;
  room: string;
  icon: string;
  isLastInRoom: boolean;
  tierHint?: PromotionTier | null;
}

export interface MatrixRoomGroup {
  room: string;
  icon: string;
  items: {
    category: string;
    item_name: string;
    quantity: number;
    tierHint?: PromotionTier | null;
  }[];
}

export const ROOM_ICON_MAP: Record<string, string> = {
  'ทั้งหลัง': '🪟',
  'ครัว & เฟอร์นิเจอร์': '🍳',
  'ห้องครัว': '🍳',
  'ห้องโถง / Living Room': '🛋️',
  'ห้องนอนมาสเตอร์': '🛏️',
  'ห้องนอน 2': '🛏️',
  'ห้องนอน 3': '🛏️',
  'ห้องน้ำ': '🚿',
  'เครื่องใช้ไฟฟ้า': '⚡',
  'ภายนอกบ้าน & ของแถมพิเศษ': '🌳',
  'ค่าใช้จ่ายวันโอน & ส่วนกลาง': '🎁',
};

export function getRoomIcon(roomName: string): string {
  return ROOM_ICON_MAP[roomName] || '📦';
}

/**
 * Builds dynamic room-grouped columns for both the Project Overview Matrix
 * and the Single Plot Checklist/Tracker by merging:
 * 1. Base canonical room groups (preserving legacy compatibility & standard items)
 * 2. All physical items configured in this project's 3-column promotions
 * 3. Any custom physical freebies already recorded on plots in this project
 */
export function buildDynamicMatrixRoomGroups(params: {
  baseRoomGroups: MatrixRoomGroup[];
  projectPromotions: ProjectPromotion[];
  selectedProjectName: string;
  allProjectPlotPromotions: Record<string, TransferPromoRowLike[]>;
  normalizeFn: (rawCat?: string | null, rawName?: string | null) => { category: string; item_name: string };
}): {
  roomGroups: MatrixRoomGroup[];
  flatItems: MatrixMasterItem[];
} {
  const {
    baseRoomGroups,
    projectPromotions,
    selectedProjectName,
    allProjectPlotPromotions,
    normalizeFn,
  } = params;

  const groupMap = new Map<string, MatrixRoomGroup>();
  const itemKeySet = new Set<string>();

  const ensureGroup = (roomName: string): MatrixRoomGroup => {
    const existing = groupMap.get(roomName);
    if (existing) return existing;
    const created: MatrixRoomGroup = {
      room: roomName,
      icon: getRoomIcon(roomName),
      items: [],
    };
    groupMap.set(roomName, created);
    return created;
  };

  const addItem = (
    rawRoom: string | null | undefined,
    rawName: string | null | undefined,
    qty: number,
    tierHint?: PromotionTier | null
  ) => {
    const cleanName = String(rawName || '').trim();
    if (!cleanName) return;
    const norm = normalizeFn(rawRoom, cleanName);
    const roomName = norm.category || 'ภายนอกบ้าน & ของแถมพิเศษ';
    const itemName = norm.item_name || cleanName;
    const key = `${roomName}___${itemName}`;
    const group = ensureGroup(roomName);

    if (itemKeySet.has(key)) {
      if (tierHint) {
        const existingItem = group.items.find((i) => i.item_name === itemName);
        if (existingItem && !existingItem.tierHint) {
          existingItem.tierHint = tierHint;
        }
      }
      return;
    }

    itemKeySet.add(key);
    group.items.push({
      category: roomName,
      item_name: itemName,
      quantity: Math.max(1, qty || 1),
      tierHint: tierHint || null,
    });
  };

  // 1. Seed base room groups
  baseRoomGroups.forEach((g) => {
    ensureGroup(g.room);
    g.items.forEach((it) => {
      addItem(g.room, it.item_name, it.quantity, it.tierHint);
    });
  });

  // 2. Merge physical items from this project's 3-column promotions
  if (selectedProjectName) {
    const projPromos = getPromotionsForProject(projectPromotions, selectedProjectName);
    projPromos.forEach((promo) => {
      if (promo.reward_mode === 'discount_only') return;
      (promo.items || []).forEach((it) => {
        addItem(it.room_name, it.item_name, it.quantity, promo.tier);
      });
    });
  }

  // 3. Merge any custom physical items saved on plots in this project
  Object.values(allProjectPlotPromotions || {}).forEach((rows) => {
    (rows || []).forEach((row) => {
      if (isLegacyFullCashPromoRow(row) || isPartialPromoDiscountRow(row)) return;
      if (String(row.status || '').toLowerCase() === 'forfeited') return;
      addItem(row.category, row.item_name, row.quantity || 1, null);
    });
  });

  const roomGroups = Array.from(groupMap.values()).filter((g) => g.items.length > 0);
  const flatItems: MatrixMasterItem[] = roomGroups.flatMap((g) =>
    g.items.map((it, idx) => ({
      ...it,
      room: g.room,
      icon: g.icon,
      isLastInRoom: idx === g.items.length - 1,
    }))
  );

  return { roomGroups, flatItems };
}

export interface PlotMatrixPromoSummary {
  isLegacyFullCash: boolean;
  legacyFullCashAmount: number;
  regularFreebies: TransferPromoRowLike[];
  bookingDayDiscounts: Array<{
    row: TransferPromoRowLike;
    amount: number;
    shortLabel: string;
  }>;
  transferConditioned: EvaluatedTransferPromotion[];
  forfeitedCount: number;
  totalDiscountAmount: number;
  installedCount: number;
  deliveredCount: number;
  pendingCount: number;
  totalPhysicalCount: number;
  progressPercent: number;
}

/**
 * Summarizes a single plot's promotions for both Project Overview Matrix rows
 * and Single Plot Summary headers without mixing booking discounts or forfeited rows
 * into physical installation %.
 */
export function summarizePlotPromosForMatrix(
  plotPromos: TransferPromoRowLike[] = [],
  anchors: TransferDateAnchors = {}
): PlotMatrixPromoSummary {
  const parted = partitionPlotPromotions(plotPromos, anchors);
  const legacyCashRow = parted.legacyFullCashRow;
  const isLegacyFullCash = Boolean(legacyCashRow);
  let legacyFullCashAmount = 0;
  if (legacyCashRow?.remarks) {
    const parsed = Number(String(legacyCashRow.remarks).replace(/[^0-9.-]+/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) legacyFullCashAmount = parsed;
  }

  const bookingDayDiscounts = parted.bookingDayDiscounts.map((row) => {
    const amount = extractCashValueFromPromoRow(row);
    const name = String(row.item_name || 'ส่วนลดโปรโมชั่น').trim();
    const shortLabel = name
      .replace(/^ส่วนลดไม่รับ\s*/i, 'ไม่รับ ')
      .replace(/\(บ้าน(ชั้นเดียว|สองชั้น)\)/g, '')
      .trim();
    return { row, amount, shortLabel };
  });

  const approvedTransferCashTotal = parted.transferConditioned
    .filter((tp) => tp.isCashOrDiscount && tp.eligibility === 'approved')
    .reduce((sum, tp) => sum + tp.cashValue, 0);

  const totalDiscountAmount =
    bookingDayDiscounts.reduce((sum, d) => sum + d.amount, 0) +
    approvedTransferCashTotal +
    (isLegacyFullCash ? legacyFullCashAmount : 0);

  // Physical items counted for delivery/install progress:
  // regularFreebies + approved physical transfer-conditioned items (never unapproved/forfeited/discount rows!)
  const approvedPhysicalTransferItems = parted.transferConditioned
    .filter((tp) => !tp.isCashOrDiscount && tp.eligibility === 'approved')
    .map((tp) => tp.row);

  const physicalItems = [...parted.regularFreebies, ...approvedPhysicalTransferItems];
  const totalPhysicalCount = physicalItems.length;
  const installedCount = physicalItems.filter((p) => p.status === 'installed').length;
  const deliveredCount = physicalItems.filter((p) => p.status === 'delivered').length;
  const pendingCount = Math.max(0, totalPhysicalCount - installedCount - deliveredCount);
  const progressPercent =
    totalPhysicalCount > 0
      ? Math.round(((installedCount + deliveredCount * 0.5) / totalPhysicalCount) * 100)
      : 0;

  return {
    isLegacyFullCash,
    legacyFullCashAmount,
    regularFreebies: parted.regularFreebies,
    bookingDayDiscounts,
    transferConditioned: parted.transferConditioned,
    forfeitedCount: parted.forfeitedRows.length,
    totalDiscountAmount,
    installedCount,
    deliveredCount,
    pendingCount,
    totalPhysicalCount,
    progressPercent,
  };
}

/**
 * Infers per-promotion choices ('items' | 'discount' | 'none') for Secondary and Special
 * promotions from a plot's already-saved `plot_promotions` rows.
 */
export function inferPlotPromoChoicesFromRows(params: {
  secondaryPromos: ProjectPromotion[];
  specialPromos: ProjectPromotion[];
  existingRows: TransferPromoRowLike[];
  normalizeFn: (rawCat?: string | null, rawName?: string | null) => { category: string; item_name: string };
}): Record<string, PromotionBookingChoice> {
  const { secondaryPromos, specialPromos, existingRows, normalizeFn } = params;
  const choices: Record<string, PromotionBookingChoice> = {};
  const activeRows = (existingRows || []).filter(
    (r) => !isLegacyFullCashPromoRow(r) && String(r.status || '').toLowerCase() !== 'forfeited'
  );

  const rowMatchesPromoDiscount = (row: TransferPromoRowLike, promo: ProjectPromotion): boolean => {
    if (!isPartialPromoDiscountRow(row)) return false;
    const itemName = String(row.item_name || '').trim();
    const setName = String(row.promotion_set_name || '').trim();
    const remarks = String(row.remarks || '').trim();
    if (setName && setName === promo.name) return true;
    if (itemName === promo.name || itemName === `ส่วนลดไม่รับ ${promo.name}`) return true;
    if (promo.tier === 'secondary' && (itemName.includes('ไม่เอาเฟอร์') || itemName.includes('ชุดเฟอร์นิเจอร์'))) {
      return true;
    }
    if (promo.name.includes('72') && (itemName.includes('72') || remarks.includes('72'))) {
      return true;
    }
    return false;
  };

  const rowMatchesPromoItems = (promo: ProjectPromotion): boolean => {
    if (!promo.items || promo.items.length === 0) return false;
    return promo.items.some((pit) => {
      const targetNorm = normalizeFn(pit.room_name, pit.item_name);
      return activeRows.some((r) => {
        if (isPartialPromoDiscountRow(r)) return false;
        const rSet = String(r.promotion_set_name || '').trim();
        if (rSet && rSet === promo.name) return true;
        const rNorm = normalizeFn(r.category, r.item_name);
        return (
          (rNorm.category === targetNorm.category && rNorm.item_name === targetNorm.item_name) ||
          String(r.item_name || '').trim() === pit.item_name.trim()
        );
      });
    });
  };

  [...secondaryPromos, ...specialPromos].forEach((promo) => {
    const hasDiscount = activeRows.some((r) => rowMatchesPromoDiscount(r, promo));
    if (hasDiscount) {
      choices[promo.id] = 'discount';
      return;
    }
    if (promo.reward_mode !== 'discount_only' && rowMatchesPromoItems(promo)) {
      choices[promo.id] = 'items';
      return;
    }
    choices[promo.id] = 'none';
  });

  return choices;
}

/**
 * Infers a human-readable promotion tier badge ('โปรหลัก' | 'โปรรอง' | 'โปรพิเศษ')
 * for a saved `plot_promotions` row.
 */
export function inferPromoRowTierBadge(
  row: TransferPromoRowLike
): { tier: PromotionTier; label: string; badgeClass: string } | null {
  const sec = String(row.section || '').toLowerCase();
  const remarks = String(row.remarks || '');
  const setName = String(row.promotion_set_name || '');
  const itemName = String(row.item_name || '');

  if (sec === 'special' || remarks.includes('เงื่อนไข:') || remarks.includes('เงื่อนไขวันโอน') || setName.includes('โปรโอน') || setName.includes('โปรจอง') || setName.includes('โปรประจำเดือน')) {
    return {
      tier: 'special',
      label: '🔥 โปรพิเศษ',
      badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    };
  }
  if (sec === 'secondary' || setName.includes('เฟอร์นิเจอร์') || itemName.includes('เฟอร์นิเจอร์ + ผ้าม่าน')) {
    return {
      tier: 'secondary',
      label: '🛋️ โปรรอง',
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    };
  }
  if (sec === 'main' || sec === 'standard' || setName.includes('มาตรฐาน')) {
    return {
      tier: 'main',
      label: '🏠 โปรหลัก',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  return null;
}

/**
 * Checks whether a matrix column belongs to the Secondary Promotion group
 * (Furniture & Curtains) so plots that swapped Secondary for a discount can display
 * a clear non-clickable "แลกส่วนลด" badge instead of looking blank/forgotten.
 */
export function isFurnitureOrCurtainMatrixItem(item: {
  room?: string;
  category?: string;
  item_name?: string;
}): boolean {
  const room = String(item.room || item.category || '').trim();
  const name = String(item.item_name || '').trim();

  if (room === 'ทั้งหลัง') return true;
  if (/ผ้าม่าน|เฟอร์นิเจอร์|โซฟา|ไซด์บอร์ด|โต๊ะอาหาร|เตียง|ตู้เสื้อผ้า|โต๊ะเครื่องแป้ง/.test(name)) {
    return true;
  }
  if (
    (room === 'ห้องโถง / Living Room' || room === 'ห้องนอนมาสเตอร์' || room === 'ห้องนอน 2' || room === 'ห้องนอน 3') &&
    !/แอร์|TV|ทีวี|ตู้เย็น/.test(name)
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if this plot chose to swap Secondary Promotion (Furniture & Curtains)
 * for a cash/booking discount (e.g. ฿100,000 / ฿150,000).
 */
export function hasSecondaryFurnitureDiscount(summary: PlotMatrixPromoSummary): boolean {
  return summary.bookingDayDiscounts.some((d) => {
    const name = String(d.row.item_name || '');
    const setName = String(d.row.promotion_set_name || '');
    const section = String(d.row.section || '').toLowerCase();
    return (
      section === 'secondary' ||
      /เฟอร์นิเจอร์|ไม่เอาเฟอร์|ผ้าม่าน/.test(name) ||
      /เฟอร์นิเจอร์/.test(setName)
    );
  });
}

/**
 * Filters dynamic matrix room groups down to ONLY columns used by at least one plot
 * in the current project (with safe fallback when no plot has freebies yet).
 */
export function filterNonEmptyMatrixColumns(params: {
  roomGroups: MatrixRoomGroup[];
  plotIds: string[];
  allProjectPlotPromotions: Record<string, TransferPromoRowLike[]>;
  normalizeFn: (rawCat?: string | null, rawName?: string | null) => { category: string; item_name: string };
}): {
  roomGroups: MatrixRoomGroup[];
  flatItems: MatrixMasterItem[];
} {
  const { roomGroups, plotIds, allProjectPlotPromotions, normalizeFn } = params;
  const usedKeys = new Set<string>();
  const usedNames = new Set<string>();

  plotIds.forEach((pid) => {
    const rows = allProjectPlotPromotions[pid] || [];
    rows.forEach((row) => {
      if (isLegacyFullCashPromoRow(row) || isPartialPromoDiscountRow(row)) return;
      const norm = normalizeFn(row.category, row.item_name);
      usedKeys.add(`${norm.category}___${norm.item_name}`);
      if (row.item_name) usedNames.add(row.item_name.trim());
    });
  });

  if (usedKeys.size === 0) {
    const fallbackFlat: MatrixMasterItem[] = roomGroups.flatMap((g) =>
      g.items.map((it, idx) => ({
        ...it,
        room: g.room,
        icon: g.icon,
        isLastInRoom: idx === g.items.length - 1,
      }))
    );
    return { roomGroups, flatItems: fallbackFlat };
  }

  const filteredGroups = roomGroups
    .map((g) => ({
      ...g,
      items: g.items.filter((it) => {
        const key = `${it.category || g.room}___${it.item_name}`;
        return usedKeys.has(key) || usedNames.has(it.item_name.trim());
      }),
    }))
    .filter((g) => g.items.length > 0);

  const flatItems: MatrixMasterItem[] = filteredGroups.flatMap((g) =>
    g.items.map((it, idx) => ({
      ...it,
      room: g.room,
      icon: g.icon,
      isLastInRoom: idx === g.items.length - 1,
    }))
  );

  return { roomGroups: filteredGroups, flatItems };
}

/**
 * Checks whether a plot is currently booked/contracted/waiting/transferred (has a customer).
 */
export function isPlotBookedOrAssigned(plot: any): boolean {
  if (!plot) return false;
  if (plot.has_customer === true) return true;
  if (typeof plot.highlight_note === 'string' && /^(จอง:|โอนแล้ว)/i.test(plot.highlight_note.trim())) {
    return true;
  }
  const st = String(plot.sale_status || '').trim().toLowerCase();
  return ['booked', 'contracted', 'waiting', 'transferred', 'handover', 'sold', 'reserved'].includes(st);
}

