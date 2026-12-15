import type { ContractStatus, ContractTimingStatus } from '@/types/contracts';

export const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

export const THAI_SHORT_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export interface ParsedDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  utcMs: number;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function parseIsoDate(iso: string | null | undefined): ParsedDateParts | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2500 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, utcMs: d.getTime() };
}

export function toIsoDateFromUtcMs(utcMs: number): string {
  const d = new Date(utcMs);
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Inclusive day count matching Thai construction contract convention:
 * Example: 2026-09-16 to 2027-09-15 => 365 days.
 */
export function calculateInclusiveDurationDays(startIso: string, endIso: string): number | null {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  if (!s || !e) return null;
  if (e.utcMs < s.utcMs) return null;
  return Math.round((e.utcMs - s.utcMs) / MS_PER_DAY) + 1;
}

/**
 * Given start date and inclusive duration days (>= 1), computes end date:
 * Example: 2026-09-16 + 365 days => 2027-09-15.
 */
export function calculateEndDateFromDuration(startIso: string, durationDays: number): string | null {
  const s = parseIsoDate(startIso);
  if (!s) return null;
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 36500) {
    return null;
  }
  return toIsoDateFromUtcMs(s.utcMs + (durationDays - 1) * MS_PER_DAY);
}

/**
 * Formats an ISO date (YYYY-MM-DD) into the exact Thai Buddhist Era format
 * used in the master contract template:
 * - fullWithPrefix: "วันที่ 16 เดือน กันยายน พ.ศ.2569"
 * - withoutPrefix: "16 เดือน กันยายน พ.ศ.2569"
 * - shortThai: "16 ก.ย. 2569"
 */
export function formatThaiContractDate(iso: string): {
  fullWithPrefix: string;
  withoutPrefix: string;
  shortThai: string;
  beYear: number;
} {
  const parts = parseIsoDate(iso);
  if (!parts) {
    throw new Error(`รูปแบบวันที่ไม่ถูกต้อง: ${iso}`);
  }
  const beYear = parts.year + 543;
  const monthName = THAI_MONTHS[parts.month - 1];
  const shortMonth = THAI_SHORT_MONTHS[parts.month - 1];
  return {
    fullWithPrefix: `วันที่ ${parts.day} เดือน ${monthName} พ.ศ.${beYear}`,
    withoutPrefix: `${parts.day} เดือน ${monthName} พ.ศ.${beYear}`,
    shortThai: `${parts.day} ${shortMonth} ${beYear}`,
    beYear,
  };
}

export function formatThaiDateSafe(iso: string | null | undefined): string {
  if (!iso) return '-';
  const parts = parseIsoDate(iso.slice(0, 10));
  if (!parts) return iso;
  return `${parts.day} ${THAI_SHORT_MONTHS[parts.month - 1]} ${parts.year + 543}`;
}

export function getTodayBangkokIso(now: Date = new Date()): string {
  // Format explicitly in Asia/Bangkok (UTC+7) so server UTC clock never drifts date by 1 day
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

export function getCurrentBangkokBeYear(now: Date = new Date()): number {
  const iso = getTodayBangkokIso(now);
  const parts = parseIsoDate(iso);
  return (parts ? parts.year : now.getFullYear()) + 543;
}

export interface ContractTimingEvaluation {
  timingStatus: ContractTimingStatus;
  daysRemaining: number | null;
  isExpiringSoon: boolean;
  isOverdue: boolean;
}

/**
 * Computes time-based contract status independently from signature status.
 * Completed or cancelled contracts are always 'closed' (not overdue/expiring).
 */
export function computeContractTiming(
  endIso: string,
  status: ContractStatus,
  expiringThresholdDays = 30,
  todayIso?: string
): ContractTimingEvaluation {
  if (status === 'completed' || status === 'cancelled') {
    return {
      timingStatus: 'closed',
      daysRemaining: null,
      isExpiringSoon: false,
      isOverdue: false,
    };
  }
  const endParts = parseIsoDate(endIso);
  const todayParts = parseIsoDate(todayIso || getTodayBangkokIso());
  if (!endParts || !todayParts) {
    return {
      timingStatus: 'normal',
      daysRemaining: null,
      isExpiringSoon: false,
      isOverdue: false,
    };
  }
  const diffDays = Math.round((endParts.utcMs - todayParts.utcMs) / MS_PER_DAY);
  if (diffDays < 0) {
    return {
      timingStatus: 'overdue',
      daysRemaining: diffDays,
      isExpiringSoon: false,
      isOverdue: true,
    };
  }
  if (diffDays <= expiringThresholdDays) {
    return {
      timingStatus: 'expiring_soon',
      daysRemaining: diffDays,
      isExpiringSoon: true,
      isOverdue: false,
    };
  }
  return {
    timingStatus: 'normal',
    daysRemaining: diffDays,
    isExpiringSoon: false,
    isOverdue: false,
  };
}
