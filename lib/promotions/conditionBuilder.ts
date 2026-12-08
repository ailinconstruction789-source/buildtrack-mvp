import type {
  BookingWindowConfig,
  BookingWindowRule,
  CommonFeeConfig,
  ConditionAction,
  ConditionDurationUnit,
  ConditionRuleType,
  PromotionConditionConfig,
  PromotionRewardItemEntry,
  PromotionSet,
  PromotionSetItem,
} from '@/types/promotions';

// ============================================================================
// 📅 Thai Date Helpers (shared without circular deps)
// ============================================================================
const THAI_SHORT_MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

const THAI_FULL_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

export function formatThaiDateLabel(dateStr?: string | null, fullMonth = false): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return dateStr;
  const monthList = fullMonth ? THAI_FULL_MONTHS : THAI_SHORT_MONTHS;
  return `${day} ${monthList[month - 1] || ''} ${year + 543}`;
}

// ============================================================================
// 🧩 1. Structured Condition Builder (การกระทำ + ข้อกำหนด + ค่า/ปฏิทิน)
// ============================================================================
export const CONDITION_ACTION_OPTIONS: { value: ConditionAction; label: string }[] = [
  { value: 'transfer', label: 'โอนกรรมสิทธิ์' },
  { value: 'book', label: 'จองบ้าน' },
  { value: 'contract', label: 'ทำสัญญา' },
  { value: 'none', label: 'ไม่มีเงื่อนไข (ได้ทันที)' },
  { value: 'custom', label: 'กำหนดเอง (พิมพ์ข้อความ)' },
];

export const CONDITION_RULE_OPTIONS: {
  value: ConditionRuleType;
  label: string;
  inputMode: 'duration' | 'date' | 'payment' | 'custom';
  defaultUnit?: ConditionDurationUnit;
  defaultValue?: number;
}[] = [
  {
    value: 'within_after_booking',
    label: 'ภายใน ... หลังวันจอง',
    inputMode: 'duration',
    defaultUnit: 'days',
    defaultValue: 30,
  },
  {
    value: 'within_after_loan_approved',
    label: 'ภายใน ... หลังสินเชื่ออนุมัติ',
    inputMode: 'duration',
    defaultUnit: 'days',
    defaultValue: 7,
  },
  {
    value: 'within_after_visit',
    label: 'ภายใน ... หลังเข้าชมโครงการ',
    inputMode: 'duration',
    defaultUnit: 'hours',
    defaultValue: 72,
  },
  {
    value: 'within_after_contract',
    label: 'ภายใน ... หลังวันทำสัญญา',
    inputMode: 'duration',
    defaultUnit: 'days',
    defaultValue: 15,
  },
  {
    value: 'before_date',
    label: 'ภายในวันที่กำหนด (เลือกปฏิทิน)',
    inputMode: 'date',
  },
  {
    value: 'payment_method',
    label: 'เฉพาะวิธีชำระเงิน',
    inputMode: 'payment',
  },
  {
    value: 'custom',
    label: 'กำหนดเอง (พิมพ์ข้อความ)',
    inputMode: 'custom',
  },
];

export const CONDITION_UNIT_OPTIONS: { value: ConditionDurationUnit; label: string }[] = [
  { value: 'hours', label: 'ชั่วโมง' },
  { value: 'days', label: 'วัน' },
  { value: 'months', label: 'เดือน' },
];

export function formatConditionLabel(config?: PromotionConditionConfig | null): string {
  if (!config) return '';
  if (config.action === 'none') return '';
  if (config.action === 'custom' || config.rule === 'custom') {
    return (config.custom_text || '').trim();
  }

  const actionLabel =
    CONDITION_ACTION_OPTIONS.find((a) => a.value === config.action)?.label || 'โอนกรรมสิทธิ์';

  if (config.rule === 'before_date') {
    if (!config.deadline_date) return `${actionLabel}ภายในวันที่กำหนด`;
    return `${actionLabel}ภายในวันที่ ${formatThaiDateLabel(config.deadline_date, true)}`;
  }

  if (config.rule === 'payment_method') {
    const methodLabel = config.payment_method === 'cash' ? 'ซื้อเงินสด' : 'กู้ธนาคาร';
    return `${actionLabel} (เฉพาะ${methodLabel})`;
  }

  const val = Math.max(1, Number(config.duration_value) || 1);
  const unitLabel =
    CONDITION_UNIT_OPTIONS.find((u) => u.value === config.duration_unit)?.label || 'วัน';

  const anchorMap: Record<string, string> = {
    within_after_visit: 'หลังเข้าชมโครงการ',
    within_after_booking: 'หลังวันจอง',
    within_after_contract: 'หลังวันทำสัญญา',
    within_after_loan_approved: 'หลังสินเชื่ออนุมัติ',
  };
  const anchor = anchorMap[config.rule] || 'หลังวันจอง';
  return `${actionLabel}ภายใน ${val} ${unitLabel}${anchor}`;
}

/**
 * Parses a Thai Buddhist Era date string inside legacy text (e.g. "31 ธันวาคม 2569") to YYYY-MM-DD.
 */
function parseThaiDateFromText(text: string): string | null {
  const allMonthPatterns = [
    ...THAI_FULL_MONTHS.map((m, idx) => ({ name: m, month: idx + 1 })),
    ...THAI_SHORT_MONTHS.map((m, idx) => ({ name: m, month: idx + 1 })),
  ];
  for (const { name, month } of allMonthPatterns) {
    const escaped = name.replace(/\./g, '\\.');
    const regex = new RegExp(`(\\d{1,2})\\s*${escaped}\\s*(\\d{4})`);
    const match = text.match(regex);
    if (match) {
      const day = Number(match[1]);
      const rawYear = Number(match[2]);
      const adYear = rawYear > 2400 ? rawYear - 543 : rawYear;
      if (day >= 1 && day <= 31 && adYear >= 2000 && adYear <= 2100) {
        return `${adYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }
  return null;
}

/**
 * Converts legacy free-text `condition_label` into a structured `PromotionConditionConfig`
 * so existing promotion sets open seamlessly in the structured picker.
 */
export function parseConditionLabelToConfig(label?: string | null): PromotionConditionConfig {
  const raw = (label || '').trim();
  if (!raw) {
    return { action: 'none', rule: 'within_after_booking', duration_value: 30, duration_unit: 'days' };
  }

  let action: ConditionAction = 'transfer';
  if (raw.startsWith('จอง')) action = 'book';
  else if (raw.startsWith('ทำสัญญา')) action = 'contract';
  else if (raw.startsWith('โอน')) action = 'transfer';

  // Check for Thai calendar date (e.g. "โอนกรรมสิทธิ์บ้านภายใน 31 ธันวาคม 2569")
  const parsedDate = parseThaiDateFromText(raw);
  if (parsedDate) {
    return {
      action,
      rule: 'before_date',
      deadline_date: parsedDate,
    };
  }

  // Check for payment method
  if (raw.includes('เงินสด')) {
    return { action, rule: 'payment_method', payment_method: 'cash' };
  }
  if (raw.includes('กู้ธนาคาร')) {
    return { action, rule: 'payment_method', payment_method: 'mortgage' };
  }

  // Check for duration + unit + anchor
  const numMatch = raw.match(/(\d+)\s*(ชั่วโมง|ชม\.?|วัน|เดือน)/);
  if (numMatch) {
    const duration_value = Math.max(1, Number(numMatch[1]) || 1);
    const unitRaw = numMatch[2];
    const duration_unit: ConditionDurationUnit = unitRaw.startsWith('ช')
      ? 'hours'
      : unitRaw === 'เดือน'
      ? 'months'
      : 'days';

    let rule: ConditionRuleType = 'within_after_booking';
    if (raw.includes('อนุมัติ')) rule = 'within_after_loan_approved';
    else if (raw.includes('เข้าชม') || raw.includes('มาดู')) rule = 'within_after_visit';
    else if (raw.includes('ทำสัญญา')) rule = 'within_after_contract';
    else if (raw.includes('จอง')) rule = 'within_after_booking';

    return {
      action,
      rule,
      duration_value,
      duration_unit,
    };
  }

  return {
    action: 'custom',
    rule: 'custom',
    custom_text: raw,
  };
}

// ============================================================================
// ⏱️ 2. Structured Booking Quick-Discount Window (ส่วนลดจองด่วน ลดวันจอง)
// ============================================================================
export const BOOKING_WINDOW_RULE_OPTIONS: { value: BookingWindowRule; label: string }[] = [
  { value: 'within_after_visit', label: 'จองภายในระยะเวลาหลังเข้าชมโครงการ' },
  { value: 'same_day_visit', label: 'จองภายในวันที่เข้าชมโครงการ (Same-Day)' },
  { value: 'before_date', label: 'จองภายในวันที่กำหนด (เลือกปฏิทิน)' },
  { value: 'custom', label: 'กำหนดข้อความเอง' },
];

export function formatBookingWindowLabel(config: BookingWindowConfig): string {
  if (config.rule === 'same_day_visit') {
    return 'จองบ้านภายในวันที่เข้าชมโครงการ';
  }
  if (config.rule === 'before_date') {
    return config.deadline_date
      ? `จองบ้านภายในวันที่ ${formatThaiDateLabel(config.deadline_date, true)}`
      : 'จองบ้านภายในวันที่กำหนด';
  }
  if (config.rule === 'custom') {
    return (config.custom_label || '').trim() || 'โปรพิเศษส่วนลดวันจอง';
  }
  const val = Math.max(1, Number(config.duration_value) || 72);
  const unitLabel = config.duration_unit === 'days' ? 'วัน' : 'ชั่วโมง';
  return `จองบ้านหลังมาดูภายใน ${val} ${unitLabel}`;
}

export function getBookingWindowConfigFromSet(
  set?: Pick<PromotionSet, 'booking_72h_discount' | 'booking_72h_label' | 'booking_window_config'> | null
): BookingWindowConfig {
  if (set?.booking_window_config) {
    return { ...set.booking_window_config };
  }
  const discount = Number(set?.booking_72h_discount) || 0;
  const label = (set?.booking_72h_label || '').trim();

  if (label.includes('วันที่เข้าชม')) {
    return {
      enabled: discount > 0,
      rule: 'same_day_visit',
      duration_value: 24,
      duration_unit: 'hours',
    };
  }
  const parsedDate = parseThaiDateFromText(label);
  if (parsedDate) {
    return {
      enabled: discount > 0,
      rule: 'before_date',
      duration_value: 72,
      duration_unit: 'hours',
      deadline_date: parsedDate,
    };
  }
  const numMatch = label.match(/(\d+)\s*(ชั่วโมง|ชม\.?|วัน)/);
  if (numMatch) {
    return {
      enabled: discount > 0,
      rule: 'within_after_visit',
      duration_value: Math.max(1, Number(numMatch[1]) || 72),
      duration_unit: numMatch[2] === 'วัน' ? 'days' : 'hours',
    };
  }
  return {
    enabled: discount > 0,
    rule: 'within_after_visit',
    duration_value: 72,
    duration_unit: 'hours',
    custom_label: label || undefined,
  };
}

/**
 * Dynamically checks whether a customer's booking qualifies for the set's quick-booking discount window.
 */
export function isWithinBookingWindow(
  visitDateIso?: string | null,
  windowConfig?: BookingWindowConfig | null,
  bookingDate: Date = new Date()
): { eligible: boolean; hoursElapsed: number | null } {
  const cfg: BookingWindowConfig = windowConfig || {
    enabled: true,
    rule: 'within_after_visit',
    duration_value: 72,
    duration_unit: 'hours',
  };

  if (!cfg.enabled) return { eligible: false, hoursElapsed: null };

  if (cfg.rule === 'before_date') {
    if (!cfg.deadline_date) return { eligible: false, hoursElapsed: null };
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const bookingDay = formatter.format(bookingDate);
    return { eligible: bookingDay <= cfg.deadline_date, hoursElapsed: null };
  }

  if (!visitDateIso) return { eligible: false, hoursElapsed: null };
  const visitTime = new Date(visitDateIso).getTime();
  if (Number.isNaN(visitTime)) return { eligible: false, hoursElapsed: null };

  const diffMs = bookingDate.getTime() - visitTime;
  const hoursElapsed = Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10;

  if (cfg.rule === 'same_day_visit') {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return {
      eligible: diffMs >= 0 && formatter.format(new Date(visitTime)) === formatter.format(bookingDate),
      hoursElapsed,
    };
  }

  const maxHours =
    cfg.duration_unit === 'days'
      ? Math.max(1, cfg.duration_value || 1) * 24
      : Math.max(1, cfg.duration_value || 72);

  return {
    eligible: diffMs >= 0 && diffMs <= maxHours * 60 * 60 * 1000,
    hoursElapsed,
  };
}

// ============================================================================
// 🛋️ 3. Furniture Option 1 Presets
// ============================================================================
export const FURNITURE_LABEL_PRESETS = [
  'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
  'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (รวมแอร์)',
  'เฉพาะผ้าม่านกัน UV ทั้งหลัง',
  'เฉพาะชุดเฟอร์นิเจอร์ทั้งหลัง (ไม่มีผ้าม่าน)',
] as const;

export const PROMO_DISCLAIMER_PRESETS = [
  'เงื่อนไขของแถมเป็นไปตามที่บริษัทกำหนด ขอสงวนสิทธิ์ในการเปลี่ยนแปลงโดยมิต้องแจ้งให้ทราบล่วงหน้า',
  'โปรโมชั่นนี้สำหรับลูกค้าที่จองและโอนภายในระยะเวลาที่กำหนดเท่านั้น เงื่อนไขเป็นไปตามที่บริษัทกำหนด',
] as const;

// ============================================================================
// 🎁 4. Master Freebies Quick-Pick Catalog & Common Fee Builder
// ============================================================================
export interface FreebieCatalogPreset {
  item_name: string;
  category: string;
  defaultQty: number;
  floorHint?: 'all' | '1' | '2';
  unitLabel?: string;
  isCommonFee?: boolean;
  defaultRemarks?: string;
}

export const FREEBIE_CATALOG_PRESETS: FreebieCatalogPreset[] = [
  // เครื่องใช้ไฟฟ้า
  { item_name: 'แอร์ ขนาด 12,000 BTU', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, unitLabel: 'ตัว' },
  { item_name: 'แอร์ ขนาด 18,000 BTU', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, unitLabel: 'ตัว' },
  { item_name: 'แอร์ ขนาด 24,000 BTU', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, unitLabel: 'ตัว' },
  { item_name: 'Smart TV 55 นิ้ว', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, unitLabel: 'เครื่อง' },
  { item_name: 'ตู้เย็น ขนาด 8.3 คิว', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, floorHint: '1', unitLabel: 'เครื่อง' },
  { item_name: 'ตู้เย็น ขนาด 13.1 คิว', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, floorHint: '2', unitLabel: 'เครื่อง' },
  { item_name: 'เครื่องทำน้ำอุ่น', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, unitLabel: 'เครื่อง' },
  { item_name: 'เครื่องซักผ้า', category: 'เครื่องใช้ไฟฟ้า', defaultQty: 1, unitLabel: 'เครื่อง' },
  // ครัว & เฟอร์นิเจอร์
  { item_name: 'เตาแก๊ส + เครื่องดูดควัน Hafele', category: 'ครัว & เฟอร์นิเจอร์', defaultQty: 1, unitLabel: 'ชุด' },
  { item_name: 'เคาน์เตอร์ครัว', category: 'ครัว & เฟอร์นิเจอร์', defaultQty: 1, unitLabel: 'ชุด' },
  { item_name: 'ผ้าม่านกัน UV ทั้งหลัง', category: 'ทั้งหลัง', defaultQty: 1, unitLabel: 'ชุด' },
  // ภายนอกบ้าน & งานระบบ
  { item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', category: 'ภายนอกบ้าน & ของแถมพิเศษ', defaultQty: 1, unitLabel: 'ชุด' },
  {
    item_name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)',
    category: 'ภายนอกบ้าน & ของแถมพิเศษ',
    defaultQty: 1,
    unitLabel: 'ชุด',
    defaultRemarks: 'ปิดการขายโดยใช้ไทรเกาหลี 15-20 ต้น ขึ้นอยู่กับความเหมาะสมของบ้าน',
  },
  { item_name: 'เคลือบทรายล้าง', category: 'ภายนอกบ้าน & ของแถมพิเศษ', defaultQty: 1, unitLabel: 'รายการ' },
  { item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', category: 'ภายนอกบ้าน & ของแถมพิเศษ', defaultQty: 1, unitLabel: 'ชุด' },
  { item_name: 'กล้องวงจรปิด (CCTV)', category: 'ภายนอกบ้าน & ของแถมพิเศษ', defaultQty: 1, unitLabel: 'ชุด' },
  // ค่าใช้จ่ายวันโอน & ส่วนกลาง
  {
    item_name: 'ฟรีค่าส่วนกลาง',
    category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
    defaultQty: 1,
    isCommonFee: true,
  },
  { item_name: 'ฟรีค่าธรรมเนียมการโอนกรรมสิทธิ์', category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', defaultQty: 1 },
  { item_name: 'ฟรีค่าติดตั้งมิเตอร์น้ำ - มิเตอร์ไฟ', category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', defaultQty: 1 },
  { item_name: 'ฟรีค่าจดจำนอง', category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', defaultQty: 1 },
];

export function formatCommonFeeItemName(config: CommonFeeConfig): string {
  const rate = Number(config.rate_per_sqw) || 10;
  const datePart = config.free_until_date
    ? ` ถึง ${formatThaiDateLabel(config.free_until_date, true)}`
    : '';
  return `ฟรีค่าส่วนกลาง ${rate} บาท/ตร.ว.${datePart}`;
}

export function parseCommonFeeFromName(itemName?: string | null): CommonFeeConfig | null {
  const raw = (itemName || '').trim();
  if (!raw.includes('ฟรีค่าส่วนกลาง')) return null;
  const rateMatch = raw.match(/(\d+(?:\.\d+)?)\s*บาท/);
  const rate_per_sqw = rateMatch ? Number(rateMatch[1]) : 10;
  const parsedDate = parseThaiDateFromText(raw) || '2028-12-31';
  return {
    rate_per_sqw,
    free_until_date: parsedDate,
  };
}

// ============================================================================
// 📦 5. Multi-Item Reward Bundle Builder & Parser (ชุดคอมโบในโปรพิเศษ)
// ============================================================================
export function formatRewardBundleName(entries: PromotionRewardItemEntry[]): string {
  const valid = entries.filter((e) => e.item_name.trim().length > 0);
  if (valid.length === 0) return '';
  return valid
    .map((entry) => {
      const preset = FREEBIE_CATALOG_PRESETS.find((p) => p.item_name === entry.item_name);
      const unit = preset?.unitLabel || 'ชิ้น';
      const showQty = entry.quantity > 1 || entry.item_name.includes('แอร์');
      return showQty ? `${entry.item_name} (${entry.quantity} ${unit})` : entry.item_name;
    })
    .join(' + ');
}

export function parseRewardBundleFromItem(item: PromotionSetItem): PromotionRewardItemEntry[] {
  if (Array.isArray(item.reward_items) && item.reward_items.length > 0) {
    return item.reward_items.map((r) => ({ ...r }));
  }
  const raw = (item.item_name || '').trim();
  if (!raw || item.reward_type === 'discount') return [];

  // Split legacy combined names by '+' (avoid splitting "ปั๊มน้ำ + แทงก์น้ำ" or "เตาแก๊ส + เครื่องดูดควัน")
  const keepTogether = ['ปั๊มน้ำ', 'เตาแก๊ส'];
  const shouldSplit = raw.includes('+') && !keepTogether.some((kw) => raw.includes(kw));

  const parts = shouldSplit ? raw.split('+').map((p) => p.trim()).filter(Boolean) : [raw];
  return parts.map((part) => {
    const qtyMatch = part.match(/\((\d+)\s*(ตัว|เครื่อง|ชุด|ชิ้น)\)/);
    const quantity = qtyMatch ? Math.max(1, Number(qtyMatch[1]) || 1) : Math.max(1, item.quantity || 1);
    const cleanName = part.replace(/\(\d+\s*(ตัว|เครื่อง|ชุด|ชิ้น)\)/g, '').trim();

    // Snap to closest catalog preset name if recognizable
    const matchedPreset = FREEBIE_CATALOG_PRESETS.find(
      (p) =>
        p.item_name === cleanName ||
        (cleanName.includes('18,000') && p.item_name === 'แอร์ ขนาด 18,000 BTU') ||
        (cleanName.includes('12,000') && p.item_name === 'แอร์ ขนาด 12,000 BTU') ||
        (cleanName.includes('TV 55') && p.item_name === 'Smart TV 55 นิ้ว') ||
        (cleanName.includes('8.3 คิว') && p.item_name === 'ตู้เย็น ขนาด 8.3 คิว') ||
        (cleanName.includes('13.1 คิว') && p.item_name === 'ตู้เย็น ขนาด 13.1 คิว')
    );

    return {
      item_name: matchedPreset ? matchedPreset.item_name : cleanName,
      category: matchedPreset ? matchedPreset.category : item.category || 'เครื่องใช้ไฟฟ้า',
      quantity,
    };
  });
}

// ============================================================================
// 📆 6. Quick Date Range Presets (ปุ่มลัดช่วงเวลาโปรโมชั่น)
// ============================================================================
export type DateRangePresetKey = 'this_month' | 'next_month' | 'until_year_end' | 'no_expiry';

export function getDateRangePreset(
  preset: DateRangePresetKey,
  now: Date = new Date()
): { start_date: string; end_date: string | null } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [yStr, mStr, dStr] = formatter.format(now).split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const todayStr = `${yStr}-${mStr}-${dStr}`;

  const lastDayOfMonth = (y: number, m: number) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  };

  if (preset === 'this_month') {
    return {
      start_date: `${year}-${String(month).padStart(2, '0')}-01`,
      end_date: lastDayOfMonth(year, month),
    };
  }
  if (preset === 'next_month') {
    const nextYear = month === 12 ? year + 1 : year;
    const nextMonth = month === 12 ? 1 : month + 1;
    return {
      start_date: `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`,
      end_date: lastDayOfMonth(nextYear, nextMonth),
    };
  }
  if (preset === 'until_year_end') {
    return {
      start_date: todayStr,
      end_date: `${year}-12-31`,
    };
  }
  return {
    start_date: todayStr,
    end_date: null,
  };
}
