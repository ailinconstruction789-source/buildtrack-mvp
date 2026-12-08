import { formatThaiShortDate } from './bangkokDate';
import type { DailySummaryPhotoFeed, DailySummaryPhotoItem } from './dailySummaryTypes';
import type { LineFlexMessage } from './lineMessagingClient';

const BLOCKED_MEDIA_EXT_REGEX = /\.(pdf|heic|heif|mp4|mov|avi|mkv|webm|doc|docx|xls|xlsx|zip|rar)(\?.*)?$/i;
const MAX_LINE_CAROUSEL_BUBBLES = 12;
const MAX_SUMMARY_PHOTO_CARDS = 10;

/**
 * Extracts and normalizes valid HTTPS image URLs safe for LINE Messaging API Flex/Image messages.
 * Supports comma-separated strings, JSON arrays, or string arrays.
 */
export function extractValidLinePhotoUrls(raw: unknown): string[] {
  if (!raw) return [];

  let candidates: string[] = [];
  if (Array.isArray(raw)) {
    candidates = raw.map((item) => String(item ?? '').trim());
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          candidates = parsed.map((item) => String(item ?? '').trim());
        }
      } catch {
        candidates = trimmed.split(',').map((s) => s.trim());
      }
    } else {
      candidates = trimmed.split(',').map((s) => s.trim());
    }
  } else {
    return [];
  }

  const seen = new Set<string>();
  const valid: string[] = [];

  for (const item of candidates) {
    if (!item || !/^https:\/\//i.test(item)) continue;
    if (BLOCKED_MEDIA_EXT_REGEX.test(item)) continue;

    try {
      // Encode spaces or non-ASCII characters (e.g. Thai project names in storage paths) safely
      const normalized = new URL(encodeURI(decodeURI(item))).toString();
      if (normalized.length > 2000) continue;
      if (!seen.has(normalized)) {
        seen.add(normalized);
        valid.push(normalized);
      }
    } catch {
      try {
        const fallback = new URL(encodeURI(item)).toString();
        if (fallback.length <= 2000 && !seen.has(fallback)) {
          seen.add(fallback);
          valid.push(fallback);
        }
      } catch {
        // Ignore malformed URLs so LINE API never fails with HTTP 400
      }
    }
  }

  return valid;
}

/**
 * Formats an ISO timestamp into Asia/Bangkok HH:mm น. (e.g. "14:25 น.").
 */
export function formatBangkokTimeLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    const hhmm = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
    return `${hhmm} น.`;
  } catch {
    return null;
  }
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '-';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function safeAltText(text: string): string {
  return truncateText(text, 390);
}

/**
 * Builds a LINE Flex Message Carousel for today's site / QC / handover-defect photos attached to `/สรุป`.
 * Returns `null` if no valid photos exist today.
 */
export function buildDailyPhotosFlexMessage(
  feed: DailySummaryPhotoFeed | undefined,
  reportDate: string,
  appUrl?: string | null,
): LineFlexMessage | null {
  if (!feed || feed.items.length === 0) return null;

  const thaiDate = formatThaiShortDate(reportDate, true);
  const selected = feed.items.slice(0, MAX_SUMMARY_PHOTO_CARDS);
  const remainingCount = Math.max(0, feed.totalPhotosToday - selected.length);

  const bubbles: Record<string, unknown>[] = selected.map((item: DailySummaryPhotoItem) => {
    const titleLine =
      item.progressPct !== null
        ? `${truncateText(item.title, 36)} • ${Math.round(item.progressPct)}%`
        : truncateText(item.title, 44);

    const metaParts: string[] = [];
    if (item.actorName) metaParts.push(truncateText(item.actorName, 22));
    if (item.timeLabel) metaParts.push(item.timeLabel);
    const metaText = metaParts.length > 0 ? metaParts.join(' • ') : thaiDate;

    return {
      type: 'bubble',
      size: 'kilo',
      hero: {
        type: 'image',
        url: item.url,
        size: 'full',
        aspectRatio: '4:3',
        aspectMode: 'cover',
        action: {
          type: 'uri',
          label: 'ดูรูปเต็ม',
          uri: item.url,
        },
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'xs',
        paddingAll: '12px',
        contents: [
          {
            type: 'text',
            text: item.badgeLabel,
            size: 'xs',
            weight: 'bold',
            color: item.badgeColor,
          },
          {
            type: 'text',
            text: truncateText(`[${item.projectName}] แปลง ${item.plotLabel}`, 34),
            size: 'sm',
            weight: 'bold',
            color: '#111827',
            wrap: true,
          },
          {
            type: 'text',
            text: titleLine,
            size: 'xs',
            color: '#374151',
            wrap: true,
            maxLines: 2,
          },
          {
            type: 'text',
            text: metaText,
            size: 'xxs',
            color: '#6B7280',
            margin: 'sm',
            wrap: true,
          },
        ],
      },
    };
  });

  if (remainingCount > 0 && bubbles.length < MAX_LINE_CAROUSEL_BUBBLES) {
    const cleanUrl = appUrl ? appUrl.replace(/\/+$/, '') : null;
    const ctaContents: Record<string, unknown>[] = [
      {
        type: 'text',
        text: `📸 +${remainingCount} รูป`,
        size: 'xl',
        weight: 'bold',
        color: '#1D4ED8',
        align: 'center',
      },
      {
        type: 'text',
        text: `วันนี้มีการอัปเดตทั้งหมด ${feed.totalPhotosToday} รูป จาก ${feed.uniquePlotsCount} แปลง`,
        size: 'xs',
        color: '#4B5563',
        align: 'center',
        wrap: true,
        margin: 'sm',
      },
    ];

    const footer: Record<string, unknown> | undefined = cleanUrl
      ? {
          type: 'box',
          layout: 'vertical',
          contents: [
            {
              type: 'button',
              style: 'primary',
              color: '#2563EB',
              height: 'sm',
              action: {
                type: 'uri',
                label: 'ดูทั้งหมดใน BuildTrack',
                uri: cleanUrl,
              },
            },
          ],
        }
      : undefined;

    bubbles.push({
      type: 'bubble',
      size: 'kilo',
      body: {
        type: 'box',
        layout: 'vertical',
        justifyContent: 'center',
        paddingAll: '20px',
        contents: ctaContents,
      },
      ...(footer ? { footer } : {}),
    });
  }

  return {
    type: 'flex',
    altText: safeAltText(
      `📸 รูปอัปเดตหน้างานวันนี้ (${feed.totalPhotosToday} รูป จาก ${feed.uniquePlotsCount} แปลง) | ${thaiDate}`,
    ),
    contents: {
      type: 'carousel',
      contents: bubbles,
    },
  };
}

export interface MeterPhotoCardInput {
  projectName: string;
  plotLabel: string;
  meterType: 'water_meter' | 'electric_meter';
  statusLabel: string;
  meterNo: string | null;
  docDate: string | null;
  isHouseCompleted: boolean;
  actualPct: number;
  imageUrl: string;
}

/**
 * Builds a LINE Flex Message Carousel for `/มิเตอร์น้ำ` and `/มิเตอร์ไฟ` meter installation photos.
 * Returns `null` if no plots have valid meter photos.
 */
export function buildMeterPhotosFlexMessage(
  items: MeterPhotoCardInput[],
  projectName: string,
  meterType: 'water_meter' | 'electric_meter',
): LineFlexMessage | null {
  if (items.length === 0) return null;

  const isWater = meterType === 'water_meter';
  const meterTitle = isWater ? 'มิเตอร์น้ำ' : 'มิเตอร์ไฟฟ้า';
  const badgeIcon = isWater ? '💧' : '⚡';
  const badgeColor = isWater ? '#0284C7' : '#D97706';
  const commandHint = isWater ? '/มิเตอร์น้ำ' : '/มิเตอร์ไฟ';

  const hasOverflow = items.length > MAX_LINE_CAROUSEL_BUBBLES;
  const displayItems = hasOverflow ? items.slice(0, MAX_LINE_CAROUSEL_BUBBLES - 1) : items;
  const remainingCount = items.length - displayItems.length;

  const bubbles: Record<string, unknown>[] = displayItems.map((item) => {
    const constructionLine = item.isHouseCompleted
      ? 'บ้านเสร็จ 100% ✅'
      : `ก่อสร้าง ${Math.round(item.actualPct)}%`;
    const datePart = item.docDate ? formatThaiShortDate(item.docDate, false) : null;
    const subParts: string[] = [];
    if (datePart) subParts.push(`วันที่ ${datePart}`);
    subParts.push(constructionLine);

    const bodyContents: Record<string, unknown>[] = [
      {
        type: 'text',
        text: `${badgeIcon} ${meterTitle} • ${truncateText(item.statusLabel, 20)}`,
        size: 'xs',
        weight: 'bold',
        color: badgeColor,
      },
      {
        type: 'text',
        text: truncateText(`[${item.projectName}] แปลง ${item.plotLabel}`, 34),
        size: 'sm',
        weight: 'bold',
        color: '#111827',
        wrap: true,
      },
    ];

    if (item.meterNo) {
      bodyContents.push({
        type: 'text',
        text: truncateText(`เลขมิเตอร์: ${item.meterNo}`, 34),
        size: 'xs',
        color: '#1F2937',
        wrap: true,
      });
    }

    bodyContents.push({
      type: 'text',
      text: subParts.join(' • '),
      size: 'xxs',
      color: '#6B7280',
      margin: 'sm',
      wrap: true,
    });

    return {
      type: 'bubble',
      size: 'kilo',
      hero: {
        type: 'image',
        url: item.imageUrl,
        size: 'full',
        aspectRatio: '4:3',
        aspectMode: 'cover',
        action: {
          type: 'uri',
          label: 'ดูรูปมิเตอร์เต็ม',
          uri: item.imageUrl,
        },
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'xs',
        paddingAll: '12px',
        contents: bodyContents,
      },
    };
  });

  if (remainingCount > 0) {
    bubbles.push({
      type: 'bubble',
      size: 'kilo',
      body: {
        type: 'box',
        layout: 'vertical',
        justifyContent: 'center',
        paddingAll: '20px',
        contents: [
          {
            type: 'text',
            text: `${badgeIcon} +${remainingCount} แปลง`,
            size: 'xl',
            weight: 'bold',
            color: badgeColor,
            align: 'center',
          },
          {
            type: 'text',
            text: `มีรูป${meterTitle}ทั้งหมด ${items.length} แปลงในโครงการ ${projectName}`,
            size: 'xs',
            color: '#374151',
            align: 'center',
            wrap: true,
            margin: 'sm',
          },
          {
            type: 'text',
            text: `พิมพ์ ${commandHint} ${projectName} เลขแปลง เพื่อดูเฉพาะแปลงที่ต้องการ`,
            size: 'xxs',
            color: '#6B7280',
            align: 'center',
            wrap: true,
            margin: 'md',
          },
        ],
      },
    });
  }

  return {
    type: 'flex',
    altText: safeAltText(`📸 รูป${meterTitle} โครงการ ${projectName} (${items.length} แปลง)`),
    contents: {
      type: 'carousel',
      contents: bubbles,
    },
  };
}
