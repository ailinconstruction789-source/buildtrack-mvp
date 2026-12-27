import type {
  PlotPromotionInsertRow,
  ProjectPromotion,
  PromotionBookingChoice,
  PromotionFloorScope,
  PromotionScheduleStatus,
  PromotionTier,
  SelectedFreebieItem,
} from '@/types/promotions';
import { VACANT_PLOT_SALE_STATUSES } from '@/lib/sales/plotAvailability';
import { isExternalProject } from '@/lib/projectUtils';
import { formatConditionLabel, isWithinBookingWindow } from './conditionBuilder';

// ============================================================================
// 🏛️ 3-Column Tier Metadata
// ============================================================================
export const PROMOTION_TIER_META: Record<
  PromotionTier,
  {
    columnNumber: number;
    title: string;
    shortTitle: string;
    subtitle: string;
    icon: string;
    headerBg: string;
    badgeClass: string;
    borderClass: string;
    accentText: string;
  }
> = {
  main: {
    columnNumber: 1,
    title: 'โปรโมชั่นหลัก',
    shortTitle: 'โปรหลัก',
    subtitle: 'ของแถมมาตรฐานที่ลูกค้าได้รับทุกคนในโครงการนี้',
    icon: '🏠',
    headerBg: 'bg-slate-900 text-white',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    borderClass: 'border-emerald-200',
    accentText: 'text-emerald-700',
  },
  secondary: {
    columnNumber: 2,
    title: 'โปรโมชั่นรอง (แลกส่วนลดได้)',
    shortTitle: 'โปรรอง',
    subtitle: 'ลูกค้าเลือกได้ว่าจะรับของแถม หรือไม่รับเพื่อแลกเป็นส่วนลด',
    icon: '🛋️',
    headerBg: 'bg-amber-900 text-white',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    borderClass: 'border-amber-200',
    accentText: 'text-amber-800',
  },
  special: {
    columnNumber: 3,
    title: 'โปรพิเศษ / โปรประจำเดือน',
    shortTitle: 'โปรพิเศษ',
    subtitle: 'โปรจองด่วน 72 ชม., โปรเร่งโอน และโปรโมชั่นประจำเดือน',
    icon: '🔥',
    headerBg: 'bg-rose-900 text-white',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    borderClass: 'border-rose-200',
    accentText: 'text-rose-700',
  },
};

// ============================================================================
// 🚪 Room Options & Freebie Name Suggestions (ใช้เลือกห้องและแนะนำชื่อของแถม)
// ============================================================================
export const PROMOTION_ROOM_OPTIONS = [
  'ทั้งหลัง',
  'ห้องโถง / Living Room',
  'ห้องนอนมาสเตอร์',
  'ห้องนอน 2',
  'ห้องนอน 3',
  'ห้องครัว',
  'ห้องน้ำ',
  'เครื่องใช้ไฟฟ้า',
  'ภายนอกบ้าน & ของแถมพิเศษ',
  'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
] as const;

export const FREEBIE_NAME_SUGGESTIONS: { name: string; defaultRoom: string }[] = [
  { name: 'แอร์ ขนาด 12,000 BTU', defaultRoom: 'ห้องนอนมาสเตอร์' },
  { name: 'แอร์ ขนาด 18,000 BTU', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'แอร์ ขนาด 24,000 BTU', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'Smart TV 55 นิ้ว', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'ทีวี 65 นิ้ว', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'ทีวี 75 นิ้ว', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'TV', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'ตู้เย็น', defaultRoom: 'ห้องครัว' },
  { name: 'ตู้เย็น ขนาด 8.3 คิว', defaultRoom: 'ห้องครัว' },
  { name: 'ตู้เย็น ขนาด 13.1 คิว', defaultRoom: 'ห้องครัว' },
  { name: 'บิ้วอินทั้งหลัง', defaultRoom: 'ทั้งหลัง' },
  { name: 'เฟอร์นิเจอร์ทุกห้อง', defaultRoom: 'ทั้งหลัง' },
  { name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', defaultRoom: 'ทั้งหลัง' },
  { name: 'ผ้าม่านทั้งหลัง', defaultRoom: 'ทั้งหลัง' },
  { name: 'จัดสวน', defaultRoom: 'ภายนอกบ้าน & ของแถมพิเศษ' },
  { name: 'ผ้าม่านกัน UV ทั้งหลัง', defaultRoom: 'ทั้งหลัง' },
  { name: 'ชุดโซฟาห้องโถง + โต๊ะกลาง', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'ไซด์บอร์ดวาง TV', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'ชุดโต๊ะอาหาร 4-6 ที่นั่ง', defaultRoom: 'ห้องโถง / Living Room' },
  { name: 'เตียง 6 ฟุต + ฟูกที่นอน', defaultRoom: 'ห้องนอนมาสเตอร์' },
  { name: 'เตียง 5 ฟุต + ฟูกที่นอน', defaultRoom: 'ห้องนอน 2' },
  { name: 'เตาแก๊ส + เครื่องดูดควัน Hafele', defaultRoom: 'ห้องครัว' },
  { name: 'เคาน์เตอร์ครัว', defaultRoom: 'ห้องครัว' },
  { name: 'เครื่องทำน้ำอุ่น', defaultRoom: 'ห้องน้ำ' },
  { name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', defaultRoom: 'ภายนอกบ้าน & ของแถมพิเศษ' },
  { name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)', defaultRoom: 'ภายนอกบ้าน & ของแถมพิเศษ' },
  { name: 'เคลือบทรายล้าง', defaultRoom: 'ภายนอกบ้าน & ของแถมพิเศษ' },
  { name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', defaultRoom: 'ภายนอกบ้าน & ของแถมพิเศษ' },
  { name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2571', defaultRoom: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง' },
  { name: 'ฟรีค่าธรรมเนียมการโอนกรรมสิทธิ์', defaultRoom: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง' },
  { name: 'ฟรีค่าติดตั้งมิเตอร์น้ำ - มิเตอร์ไฟ', defaultRoom: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง' },
];

// ============================================================================
// 📦 Built-in Seed Promotions (3-Column Structure: ไอลิน 4, ไอลิน 6, กลาง)
//    - บ้านชั้นเดียว: ตู้เย็น 8.3 คิว | บ้านสองชั้น: ตู้เย็น 13.1 คิว
//    - ส่วนลด 50,000 จองภายใน 72 ชม. ลดทันทีตั้งแต่วันที่จอง
// ============================================================================
export const DEFAULT_PROJECT_PROMOTIONS: ProjectPromotion[] = [
  // ===================== ไอลิน 4 (สันทราย 4) =====================
  {
    id: 'builtin-al4-main-std',
    code: 'al4-main-std',
    project_name: 'ไอลิน 4',
    tier: 'main',
    name: 'ของแถมมาตรฐาน ไอลิน สันทราย 4',
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_only',
    discount_amount: 0,
    discount_timing: 'transfer',
    sort_order: 1,
    created_by: 'System',
    items: [
      { id: 'al4-m-1', item_name: 'แอร์ ขนาด 12,000 BTU', room_name: 'ห้องนอนมาสเตอร์', quantity: 1 },
      { id: 'al4-m-2', item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al4-m-3', item_name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al4-m-4', item_name: 'เคลือบทรายล้าง', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al4-m-5', item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al4-m-6', item_name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570', room_name: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al4-sec-1f',
    code: 'al4-sec-furn-1f',
    project_name: 'ไอลิน 4',
    tier: 'secondary',
    name: 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านชั้นเดียว)',
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    floor_scope: '1',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_or_discount',
    discount_amount: 100000,
    discount_timing: 'booking',
    sort_order: 1,
    created_by: 'System',
    items: [
      { id: 'al4-s1-1', item_name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', room_name: 'ทั้งหลัง', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al4-sec-2f',
    code: 'al4-sec-furn-2f',
    project_name: 'ไอลิน 4',
    tier: 'secondary',
    name: 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านสองชั้น)',
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    floor_scope: '2',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_or_discount',
    discount_amount: 150000,
    discount_timing: 'booking',
    sort_order: 2,
    created_by: 'System',
    items: [
      { id: 'al4-s2-1', item_name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', room_name: 'ทั้งหลัง', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al4-sp-72h',
    code: 'al4-sp-72h',
    project_name: 'ไอลิน 4',
    tier: 'special',
    name: 'โปรจองด่วน 72 ชม.',
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'book', rule: 'within_after_visit', duration_value: 72, duration_unit: 'hours' },
    condition_label: 'จองบ้านภายใน 72 ชั่วโมงหลังเข้าชมโครงการ',
    reward_mode: 'discount_only',
    discount_amount: 50000,
    discount_timing: 'booking',
    sort_order: 1,
    created_by: 'System',
    items: [],
  },
  {
    id: 'builtin-al4-sp-30d',
    code: 'al4-sp-30d',
    project_name: 'ไอลิน 4',
    tier: 'special',
    name: 'โปรโอนไว 30 วัน',
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'transfer', rule: 'within_after_booking', duration_value: 30, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
    reward_mode: 'items_or_discount',
    discount_amount: 10000,
    discount_timing: 'transfer',
    sort_order: 2,
    created_by: 'System',
    items: [
      { id: 'al4-sp30-1', item_name: 'แอร์ ขนาด 12,000 BTU', room_name: 'ห้องนอน 2', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al4-sp-7d-1f',
    code: 'al4-sp-7d-1f',
    project_name: 'ไอลิน 4',
    tier: 'special',
    name: 'โปรโอนหลังอนุมัติ 7 วัน (บ้านชั้นเดียว)',
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    floor_scope: '1',
    condition_config: { action: 'transfer', rule: 'within_after_loan_approved', duration_value: 7, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
    reward_mode: 'items_or_discount',
    discount_amount: 15000,
    discount_timing: 'transfer',
    sort_order: 3,
    created_by: 'System',
    items: [
      { id: 'al4-sp7-1f-1', item_name: 'Smart TV 55 นิ้ว', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al4-sp7-1f-2', item_name: 'ตู้เย็น ขนาด 8.3 คิว', room_name: 'ห้องครัว', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al4-sp-7d-2f',
    code: 'al4-sp-7d-2f',
    project_name: 'ไอลิน 4',
    tier: 'special',
    name: 'โปรโอนหลังอนุมัติ 7 วัน (บ้านสองชั้น)',
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    floor_scope: '2',
    condition_config: { action: 'transfer', rule: 'within_after_loan_approved', duration_value: 7, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
    reward_mode: 'items_or_discount',
    discount_amount: 15000,
    discount_timing: 'transfer',
    sort_order: 4,
    created_by: 'System',
    items: [
      { id: 'al4-sp7-2f-1', item_name: 'Smart TV 55 นิ้ว', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al4-sp7-2f-2', item_name: 'ตู้เย็น ขนาด 13.1 คิว', room_name: 'ห้องครัว', quantity: 1 },
    ],
  },

  // ===================== ไอลิน6 (สันพระเนตร) =====================
  {
    id: 'builtin-al6-main-std',
    code: 'al6-main-std',
    project_name: 'ไอลิน6',
    tier: 'main',
    name: 'ของแถมมาตรฐาน ไอลิน 6 สันพระเนตร',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_only',
    discount_amount: 0,
    discount_timing: 'transfer',
    sort_order: 1,
    created_by: 'System',
    items: [
      { id: 'al6-m-1', item_name: 'แอร์ ขนาด 12,000 BTU', room_name: 'ห้องนอนมาสเตอร์', quantity: 1 },
      { id: 'al6-m-2', item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al6-m-3', item_name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al6-m-4', item_name: 'เคลือบทรายล้าง', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al6-m-5', item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al6-m-6', item_name: 'เตาแก๊ส + เครื่องดูดควัน Hafele', room_name: 'ห้องครัว', quantity: 1 },
      { id: 'al6-m-7', item_name: 'เคาน์เตอร์ครัว', room_name: 'ห้องครัว', quantity: 1 },
      { id: 'al6-m-8', item_name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2571', room_name: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al6-sec-1f',
    code: 'al6-sec-furn-1f',
    project_name: 'ไอลิน6',
    tier: 'secondary',
    name: 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านชั้นเดียว)',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: '1',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_or_discount',
    discount_amount: 100000,
    discount_timing: 'booking',
    sort_order: 1,
    created_by: 'System',
    items: [
      { id: 'al6-s1-1', item_name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', room_name: 'ทั้งหลัง', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al6-sec-2f',
    code: 'al6-sec-furn-2f',
    project_name: 'ไอลิน6',
    tier: 'secondary',
    name: 'ชุดเฟอร์นิเจอร์ + ผ้าม่าน (บ้านสองชั้น)',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: '2',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_or_discount',
    discount_amount: 150000,
    discount_timing: 'booking',
    sort_order: 2,
    created_by: 'System',
    items: [
      { id: 'al6-s2-1', item_name: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)', room_name: 'ทั้งหลัง', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al6-sp-72h',
    code: 'al6-sp-72h',
    project_name: 'ไอลิน6',
    tier: 'special',
    name: 'โปรจองด่วน 72 ชม.',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'book', rule: 'within_after_visit', duration_value: 72, duration_unit: 'hours' },
    condition_label: 'จองบ้านภายใน 72 ชั่วโมงหลังเข้าชมโครงการ',
    reward_mode: 'discount_only',
    discount_amount: 50000,
    discount_timing: 'booking',
    sort_order: 1,
    created_by: 'System',
    items: [],
  },
  {
    id: 'builtin-al6-sp-30d-1f',
    code: 'al6-sp-30d-1f',
    project_name: 'ไอลิน6',
    tier: 'special',
    name: 'โปรโอนไว 30 วัน (บ้านชั้นเดียว)',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: '1',
    condition_config: { action: 'transfer', rule: 'within_after_booking', duration_value: 30, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
    reward_mode: 'items_or_discount',
    discount_amount: 30000,
    discount_timing: 'transfer',
    sort_order: 2,
    created_by: 'System',
    items: [
      { id: 'al6-sp30-1f-1', item_name: 'แอร์ ขนาด 18,000 BTU', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al6-sp30-1f-2', item_name: 'แอร์ ขนาด 12,000 BTU', room_name: 'ห้องนอน 2', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al6-sp-30d-2f',
    code: 'al6-sp-30d-2f',
    project_name: 'ไอลิน6',
    tier: 'special',
    name: 'โปรโอนไว 30 วัน (บ้านสองชั้น)',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: '2',
    condition_config: { action: 'transfer', rule: 'within_after_booking', duration_value: 30, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 30 วันหลังวันจอง',
    reward_mode: 'items_or_discount',
    discount_amount: 40000,
    discount_timing: 'transfer',
    sort_order: 3,
    created_by: 'System',
    items: [
      { id: 'al6-sp30-2f-1', item_name: 'แอร์ ขนาด 18,000 BTU', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al6-sp30-2f-2', item_name: 'แอร์ ขนาด 12,000 BTU', room_name: 'ห้องนอน 2', quantity: 2 },
    ],
  },
  {
    id: 'builtin-al6-sp-7d-1f',
    code: 'al6-sp-7d-1f',
    project_name: 'ไอลิน6',
    tier: 'special',
    name: 'โปรโอนหลังอนุมัติ 7 วัน (บ้านชั้นเดียว)',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: '1',
    condition_config: { action: 'transfer', rule: 'within_after_loan_approved', duration_value: 7, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
    reward_mode: 'items_or_discount',
    discount_amount: 15000,
    discount_timing: 'transfer',
    sort_order: 4,
    created_by: 'System',
    items: [
      { id: 'al6-sp7-1f-1', item_name: 'Smart TV 55 นิ้ว', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al6-sp7-1f-2', item_name: 'ตู้เย็น ขนาด 8.3 คิว', room_name: 'ห้องครัว', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al6-sp-7d-2f',
    code: 'al6-sp-7d-2f',
    project_name: 'ไอลิน6',
    tier: 'special',
    name: 'โปรโอนหลังอนุมัติ 7 วัน (บ้านสองชั้น)',
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    floor_scope: '2',
    condition_config: { action: 'transfer', rule: 'within_after_loan_approved', duration_value: 7, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
    reward_mode: 'items_or_discount',
    discount_amount: 20000,
    discount_timing: 'transfer',
    sort_order: 5,
    created_by: 'System',
    items: [
      { id: 'al6-sp7-2f-1', item_name: 'Smart TV 55 นิ้ว', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al6-sp7-2f-2', item_name: 'ตู้เย็น ขนาด 13.1 คิว', room_name: 'ห้องครัว', quantity: 1 },
    ],
  },
  {
    id: 'builtin-al6-sp-dec',
    code: 'al6-sp-dec-2569',
    project_name: 'ไอลิน6',
    tier: 'special',
    name: 'โปรประจำเดือน ธ.ค. 69 (โอนภายในสิ้นปี)',
    start_date: '2026-11-22',
    end_date: '2026-12-31',
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'transfer', rule: 'before_date', deadline_date: '2026-12-31' },
    condition_label: 'โอนกรรมสิทธิ์ภายในวันที่ 31 ธันวาคม 2569',
    reward_mode: 'discount_only',
    discount_amount: 50000,
    discount_timing: 'transfer',
    sort_order: 6,
    created_by: 'System',
    items: [],
  },
  // ===================== โยริว (หมู่บ้านจัดสรรโยริว) =====================
  {
    id: 'builtin-yr-main-std',
    code: 'yr-main-std',
    project_name: 'โยริว',
    tier: 'main',
    name: 'ของแถมมาตรฐาน โยริว',
    start_date: null,
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_only',
    discount_amount: 0,
    discount_timing: 'transfer',
    remarks: 'คิดเป็นเดือน เก็บเป็นปี',
    sort_order: 1,
    created_by: 'System',
    items: [
      {
        id: 'yr-m-1',
        item_name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570',
        room_name: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
        quantity: 1,
      },
    ],
  },
  {
    id: 'builtin-yr-sp-60d',
    code: 'yr-sp-60d',
    project_name: 'โยริว',
    tier: 'special',
    name: 'โปรโอนไว 60 วัน',
    start_date: null,
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'transfer', rule: 'within_after_booking', duration_value: 60, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 60 วันหลังวันจอง',
    reward_mode: 'discount_only',
    discount_amount: 100000,
    discount_timing: 'transfer',
    sort_order: 1,
    created_by: 'System',
    items: [],
  },
  {
    id: 'builtin-yr-sp-7d',
    code: 'yr-sp-7d',
    project_name: 'โยริว',
    tier: 'special',
    name: 'โปรพิเศษ โอนภายใน 7 วันหลังอนุมัติ',
    start_date: null,
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'transfer', rule: 'within_after_loan_approved', duration_value: 7, duration_unit: 'days' },
    condition_label: 'โอนกรรมสิทธิ์ภายใน 7 วันหลังสินเชื่ออนุมัติ',
    reward_mode: 'items_only',
    discount_amount: 0,
    discount_timing: 'transfer',
    sort_order: 2,
    created_by: 'System',
    items: [
      { id: 'yr-sp7-1', item_name: 'TV', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'yr-sp7-2', item_name: 'ตู้เย็น', room_name: 'ห้องครัว', quantity: 1 },
    ],
  },

  // ===================== ไอลิน 3 (ไอลิน สันทราย 2) =====================
  {
    id: 'builtin-al3-main-std',
    code: 'al3-main-std',
    project_name: 'ไอลิน 3',
    tier: 'main',
    name: 'ของแถมมาตรฐาน ไอลิน สันทราย 2 (บ้านเปล่า)',
    start_date: null,
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_only',
    discount_amount: 0,
    discount_timing: 'transfer',
    remarks: 'จอง 20,000 บาท • หลังจอง 7 วันทำสัญญา 100,000 บาท (ไม่มีการแบ่งชำระ)',
    sort_order: 1,
    created_by: 'System',
    items: [
      { id: 'al3-m-1', item_name: 'แอร์ ขนาด 12,000 BTU', room_name: 'ห้องนอนมาสเตอร์', quantity: 2 },
      { id: 'al3-m-2', item_name: 'ปั๊มน้ำ + แทงก์น้ำ', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al3-m-3', item_name: 'จัดสวน', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      {
        id: 'al3-m-4',
        item_name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570',
        room_name: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
        quantity: 1,
      },
    ],
  },
  {
    id: 'builtin-al3-sec-showhouse',
    code: 'al3-sec-showhouse',
    project_name: 'ไอลิน 3',
    tier: 'secondary',
    name: 'ชุดบ้านตัวอย่าง / Pool Villa (บ้าน + บิ้วอิน และเฟอร์นิเจอร์ + สระว่ายน้ำ)',
    start_date: null,
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_only',
    discount_amount: 0,
    discount_timing: 'booking',
    remarks: 'สำหรับบ้านตัวอย่าง / Pool Villa • ยังไม่เปิดแลกเป็นส่วนลด',
    sort_order: 1,
    created_by: 'System',
    items: [
      { id: 'al3-sh-1', item_name: 'แอร์', room_name: 'ทั้งหลัง', quantity: 5 },
      { id: 'al3-sh-2', item_name: 'ปั๊มน้ำ + แทงก์น้ำ', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'al3-sh-3', item_name: 'บิ้วอินทั้งหลัง', room_name: 'ทั้งหลัง', quantity: 1 },
      { id: 'al3-sh-4', item_name: 'เฟอร์นิเจอร์ทุกห้อง', room_name: 'ทั้งหลัง', quantity: 1 },
      { id: 'al3-sh-5', item_name: 'ทีวี 65 นิ้ว', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al3-sh-6', item_name: 'ทีวี 75 นิ้ว', room_name: 'ห้องโถง / Living Room', quantity: 1 },
      { id: 'al3-sh-7', item_name: 'ผ้าม่านทั้งหลัง', room_name: 'ทั้งหลัง', quantity: 1 },
      { id: 'al3-sh-8', item_name: 'จัดสวน', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
    ],
  },

  // ===================== Fallback กลาง (สำหรับโครงการที่ยังไม่ได้ตั้งโปรเฉพาะ) =====================
  {
    id: 'builtin-all-main-std',
    code: 'all-main-std',
    project_name: 'ALL',
    tier: 'main',
    name: 'ของแถมมาตรฐานเริ่มต้น (กลาง)',
    start_date: null,
    end_date: null,
    is_active: true,
    floor_scope: 'all',
    condition_config: { action: 'none', rule: 'within_after_booking' },
    condition_label: null,
    reward_mode: 'items_only',
    discount_amount: 0,
    discount_timing: 'transfer',
    sort_order: 1,
    created_by: 'System',
    items: [
      { id: 'all-m-1', item_name: 'แอร์ ขนาด 12,000 BTU', room_name: 'ห้องนอนมาสเตอร์', quantity: 1 },
      { id: 'all-m-2', item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'all-m-3', item_name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
      { id: 'all-m-4', item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน', room_name: 'ภายนอกบ้าน & ของแถมพิเศษ', quantity: 1 },
    ],
  },
];

// ============================================================================
// 🏘️ Available Plots per Project Helper (เฉพาะโครงการที่มีบ้านว่าง)
// ============================================================================
export interface ProjectAvailabilityCardSummary {
  projectName: string;
  totalPlots: number;
  availablePlots: number;
  hasAvailable: boolean;
}

export function isPlotVacantForPromoLobby(plot: any): boolean {
  if (!plot) return false;
  if (plot.house_types?.is_infrastructure) return false;
  if (plot.has_customer === true) return false;
  if (plot.current_tenant_name || plot.rental_program) return false;
  if (typeof plot.highlight_note === 'string' && /^(จอง:|เช่า:|โอนแล้ว)/i.test(plot.highlight_note.trim())) {
    return false;
  }
  const normalizedStatus = String(plot.sale_status || '').trim().toLowerCase().replace(/[\s_-]+/g, '_');
  const rawCompact = String(plot.sale_status || '').trim().toLowerCase().replace(/\s+/g, '');
  if (VACANT_PLOT_SALE_STATUSES.has(normalizedStatus) || VACANT_PLOT_SALE_STATUSES.has(rawCompact)) {
    return true;
  }
  // Treat missing sale_status on un-booked plots as available
  if (!plot.sale_status) return true;
  return false;
}

export function buildProjectAvailabilityCards(
  plots: any[] = [],
  projects: any[] = []
): ProjectAvailabilityCardSummary[] {
  const projectNames = Array.from(
    new Set([
      ...(projects || []).map((p: any) => (typeof p === 'string' ? p : p?.name || p?.project_name)).filter(Boolean),
      ...(plots || []).map((p: any) => p?.project_name || p?.project).filter(Boolean),
    ])
  ).filter((name) => !isExternalProject(name, projects));

  return projectNames
    .map((projectName) => {
      const projPlots = (plots || []).filter(
        (p: any) => (p?.project_name || p?.project) === projectName && !p?.house_types?.is_infrastructure
      );
      const availablePlots = projPlots.filter(isPlotVacantForPromoLobby).length;
      return {
        projectName,
        totalPlots: projPlots.length,
        availablePlots,
        hasAvailable: availablePlots > 0,
      };
    })
    .sort((a, b) => {
      if (a.hasAvailable !== b.hasAvailable) return a.hasAvailable ? -1 : 1;
      if (b.availablePlots !== a.availablePlots) return b.availablePlots - a.availablePlots;
      return a.projectName.localeCompare(b.projectName, 'th');
    });
}

// ============================================================================
// 📅 Schedule, Project Matching & Lifecycle Helpers
// ============================================================================
export function getBangkokTodayDateString(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

export function getProjectPromotionStatus(
  promo: Pick<ProjectPromotion, 'is_active' | 'start_date' | 'end_date'>,
  todayDateStr: string = getBangkokTodayDateString()
): PromotionScheduleStatus {
  if (!promo.is_active) return 'inactive';
  const start = promo.start_date ? promo.start_date.split('T')[0] : null;
  const end = promo.end_date ? promo.end_date.split('T')[0] : null;
  if (start && todayDateStr < start) return 'upcoming';
  if (end && todayDateStr > end) return 'expired';
  return 'active';
}

function normalizeProjectKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '');
}

function getCanonicalProjectAlias(name: string): string {
  const key = normalizeProjectKey(name);
  if (key.includes('ไอลิน4') || key.includes('ไอลินสันทราย4') || key === 'al4') return 'ailin4';
  if (key.includes('ไอลิน6') || key.includes('สันพระเนตร') || key === 'al6') return 'ailin6';
  if (key.includes('ไอลิน3') || key === 'al3') return 'ailin3';
  if (key.includes('ไอลิน2') || key === 'al2') return 'ailin2';
  if (key.includes('สันทราย2') || key === 'st2' || key === 'alst2') return 'ailinst2';
  if (key.includes('โยริว') || key.includes('yoryu') || key === 'yr') return 'yoryu';
  if (key.includes('กานต์รวี4') || key === 'k4') return 'k4';
  if (key.includes('กานต์รวี2') || key === 'k2') return 'k2';
  return key;
}

export function doesProjectPromotionMatch(
  promo: Pick<ProjectPromotion, 'project_name'>,
  projectName?: string | null
): boolean {
  if (!projectName || !projectName.trim()) return true;
  const p = (promo.project_name || '').trim();
  if (!p || p === 'ALL' || p === 'ทุกโครงการ') return true;
  if (normalizeProjectKey(p) === normalizeProjectKey(projectName)) return true;
  return getCanonicalProjectAlias(p) === getCanonicalProjectAlias(projectName);
}

export function getPromotionsForProject(
  allPromotions: ProjectPromotion[],
  projectName: string
): ProjectPromotion[] {
  return allPromotions
    .filter((p) => {
      const raw = (p.project_name || '').trim();
      if (raw === 'ALL' || raw === 'ทุกโครงการ') return false;
      return doesProjectPromotionMatch(p, projectName);
    })
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

export function getActivePromotionsForBooking(
  allPromotions: ProjectPromotion[],
  projectName: string,
  floorCount: 1 | 2,
  todayDateStr: string = getBangkokTodayDateString()
): {
  main: ProjectPromotion[];
  secondary: ProjectPromotion[];
  special: ProjectPromotion[];
} {
  const floorKey: PromotionFloorScope = floorCount === 1 ? '1' : '2';

  const projectSpecific = allPromotions.filter(
    (p) =>
      p.project_name !== 'ALL' &&
      doesProjectPromotionMatch(p, projectName) &&
      getProjectPromotionStatus(p, todayDateStr) === 'active' &&
      (p.floor_scope === 'all' || p.floor_scope === floorKey)
  );

  // If project has its own configured promotions, use them; otherwise fall back to ALL-project promos if any
  const source =
    projectSpecific.length > 0
      ? projectSpecific
      : allPromotions.filter(
          (p) =>
            p.project_name === 'ALL' &&
            getProjectPromotionStatus(p, todayDateStr) === 'active' &&
            (p.floor_scope === 'all' || p.floor_scope === floorKey)
        );

  const byOrder = (a: ProjectPromotion, b: ProjectPromotion) => (a.sort_order ?? 0) - (b.sort_order ?? 0);

  return {
    main: source.filter((p) => p.tier === 'main').sort(byOrder),
    secondary: source.filter((p) => p.tier === 'secondary').sort(byOrder),
    special: source.filter((p) => p.tier === 'special').sort(byOrder),
  };
}

/**
 * Checks whether a booking-day condition promotion (e.g. 72h after visit) is automatically eligible
 * based on customer's actual_visit_date.
 */
export function isPromotionAutoEligibleAtBooking(
  promo: ProjectPromotion,
  visitDateIso?: string | null,
  bookingDate: Date = new Date()
): boolean {
  const cfg = promo.condition_config;
  if (!cfg || cfg.action !== 'book') return false;

  if (cfg.rule === 'within_after_visit') {
    const unit = cfg.duration_unit === 'days' ? 'days' : 'hours';
    return isWithinBookingWindow(
      visitDateIso,
      {
        enabled: true,
        rule: 'within_after_visit',
        duration_value: Math.max(1, Number(cfg.duration_value) || 72),
        duration_unit: unit,
      },
      bookingDate
    ).eligible;
  }

  if (cfg.rule === 'before_date' && cfg.deadline_date) {
    return isWithinBookingWindow(
      visitDateIso,
      {
        enabled: true,
        rule: 'before_date',
        duration_value: 72,
        duration_unit: 'hours',
        deadline_date: cfg.deadline_date,
      },
      bookingDate
    ).eligible;
  }

  return false;
}

// ============================================================================
// 💰 Booking Calculation & Frozen Snapshot Engine
// ============================================================================
export interface ProjectBookingCalcInput {
  /** All active promotions for this project & floor */
  promotions: ProjectPromotion[];
  /** Selection per promotion ID: 'items' | 'discount' | 'none' */
  promoChoices: Record<string, PromotionBookingChoice>;
  /** Editable main freebie items (user can toggle/adjust qty or add custom items) */
  selectedMainFreebies: SelectedFreebieItem[];
  /** Legacy full-cash mode (ไม่รับของแถมทุกรายการ) */
  legacyFullCashMode?: boolean;
  legacyFullCashAmount?: number;
  /** Manual extra discount entered by Sales */
  extraManualDiscount?: number;
  floorCount: 1 | 2;
}

export interface ProjectBookingCalcResult {
  bookingDayDiscountsBreakdown: Array<{ label: string; amount: number; tier: PromotionTier | 'manual' }>;
  totalBookingDayDiscount: number;
  totalTransferConditionDiscount: number;
  /** Frozen Snapshot rows ready to write into plot_promotions */
  promoRows: Omit<PlotPromotionInsertRow, 'plot_id' | 'created_at' | 'updated_at'>[];
  summaryLines: string[];
}

export function calculateProjectPromotionsBooking(
  input: ProjectBookingCalcInput
): ProjectBookingCalcResult {
  const {
    promotions,
    promoChoices,
    selectedMainFreebies,
    legacyFullCashMode = false,
    legacyFullCashAmount = 0,
    extraManualDiscount = 0,
    floorCount,
  } = input;

  const floorLabel = floorCount === 1 ? 'บ้านชั้นเดียว' : 'บ้านสองชั้น';
  const promoRows: Omit<PlotPromotionInsertRow, 'plot_id' | 'created_at' | 'updated_at'>[] = [];
  const summaryLines: string[] = [];
  const bookingDayDiscountsBreakdown: Array<{ label: string; amount: number; tier: PromotionTier | 'manual' }> = [];

  let totalBookingDayDiscount = 0;
  let totalTransferConditionDiscount = 0;

  // 1. Always evaluate booking-day discount_only promotions (such as 72h booking discount) even in legacy cash mode
  const specialBookingDiscounts = promotions.filter(
    (p) => p.tier === 'special' && p.reward_mode === 'discount_only' && p.discount_timing === 'booking'
  );

  if (legacyFullCashMode) {
    specialBookingDiscounts.forEach((promo) => {
      if ((promoChoices[promo.id] ?? 'none') === 'discount' && promo.discount_amount > 0) {
        const condText = promo.condition_label || formatConditionLabel(promo.condition_config);
        totalBookingDayDiscount += promo.discount_amount;
        bookingDayDiscountsBreakdown.push({
          label: promo.name,
          amount: promo.discount_amount,
          tier: promo.tier,
        });
        promoRows.push({
          category: 'ส่วนลดโปรโมชั่น',
          item_name: promo.name,
          quantity: 1,
          status: 'installed',
          remarks: `${condText ? `${condText} — ` : ''}ลดทันทีตั้งแต่วันจอง ฿${promo.discount_amount.toLocaleString('th-TH')} บาท`,
          promotion_set_id: promo.id.startsWith('builtin-') ? null : promo.id,
          promotion_set_name: promo.name,
          section: 'discount',
          condition_label: condText || null,
          cash_value: promo.discount_amount,
          claim_mode: 'discount',
        });
        summaryLines.push(`• 🔥 ${promo.name} (ลดทันทีวันจอง): ฿${promo.discount_amount.toLocaleString('th-TH')} บาท`);
      }
    });

    const cleanLegacyCash = Math.max(0, legacyFullCashAmount);
    totalBookingDayDiscount += cleanLegacyCash;
    if (cleanLegacyCash > 0) {
      bookingDayDiscountsBreakdown.push({
        label: 'ไม่รับของแถมทั้งหมด (ส่วนลดเงินสด)',
        amount: cleanLegacyCash,
        tier: 'secondary',
      });
    }
    promoRows.push({
      category: 'เปลี่ยนเป็นเงินสด',
      item_name: 'ไม่รับของแถม เปลี่ยนเป็นส่วนลดเงินสด',
      quantity: 1,
      status: 'installed',
      remarks: String(cleanLegacyCash),
      section: 'discount',
      cash_value: cleanLegacyCash,
      claim_mode: 'cash',
    });
    summaryLines.push(
      `• โปรโมชั่นของแถม: ไม่รับของแถมทุกรายการ — เปลี่ยนเป็นส่วนลดเงินสด ฿${cleanLegacyCash.toLocaleString('th-TH')} บาท`
    );

    const cleanManual = Math.max(0, extraManualDiscount);
    if (cleanManual > 0) {
      totalBookingDayDiscount += cleanManual;
      bookingDayDiscountsBreakdown.push({ label: 'ส่วนลดเพิ่มเติม', amount: cleanManual, tier: 'manual' });
    }

    return {
      bookingDayDiscountsBreakdown,
      totalBookingDayDiscount,
      totalTransferConditionDiscount: 0,
      promoRows,
      summaryLines,
    };
  }

  // 2. Main Promotion Freebies (Snapshot with item_name + room_name + quantity)
  if (selectedMainFreebies.length > 0) {
    summaryLines.push(`• 🏠 โปรโมชั่นหลัก / ของแถมมาตรฐาน (${selectedMainFreebies.length} รายการ):`);
    selectedMainFreebies.forEach((f) => {
      promoRows.push({
        category: f.category || 'ทั้งหลัง',
        item_name: f.item_name,
        quantity: Math.max(1, f.quantity || 1),
        status: 'pending',
        remarks: f.remarks || null,
        promotion_set_id:
          f.promotion_set_id && !f.promotion_set_id.startsWith('builtin-') ? f.promotion_set_id : null,
        promotion_set_name: f.promotion_set_name || null,
        section: 'main',
        condition_label: f.condition_label || null,
        cash_value: 0,
        claim_mode: 'item',
      });
      summaryLines.push(`  - [${f.category}] ${f.item_name} (x${f.quantity || 1})`);
    });
  }

  // 3. Secondary (แลกส่วนลดได้) & Special (โปรพิเศษ / ประจำเดือน) Promotions
  const secondaryAndSpecial = promotions.filter((p) => p.tier === 'secondary' || p.tier === 'special');

  secondaryAndSpecial.forEach((promo) => {
    const choice = promoChoices[promo.id] ?? 'none';
    if (choice === 'none') return;

    const condText = promo.condition_label || formatConditionLabel(promo.condition_config);
    const promoSetId = promo.id.startsWith('builtin-') ? null : promo.id;

    if (choice === 'discount' || promo.reward_mode === 'discount_only') {
      const amt = Math.max(0, Number(promo.discount_amount) || 0);
      if (promo.discount_timing === 'booking') {
        totalBookingDayDiscount += amt;
        if (amt > 0) {
          bookingDayDiscountsBreakdown.push({
            label: `${promo.name}${promo.tier === 'secondary' ? ` (${floorLabel})` : ''}`,
            amount: amt,
            tier: promo.tier,
          });
        }
      } else {
        totalTransferConditionDiscount += amt;
      }

      const timingText = promo.discount_timing === 'booking' ? 'ลดทันทีวันจอง' : 'เงื่อนไขวันโอน';
      promoRows.push({
        category: 'ส่วนลดโปรโมชั่น',
        item_name:
          promo.reward_mode === 'discount_only'
            ? promo.name
            : `ส่วนลดไม่รับ ${promo.name}`,
        quantity: 1,
        status: promo.discount_timing === 'booking' ? 'installed' : 'pending',
        remarks: `${condText ? `${condText} | ` : ''}${timingText} ฿${amt.toLocaleString('th-TH')} บาท`,
        promotion_set_id: promoSetId,
        promotion_set_name: promo.name,
        section: 'discount',
        condition_label: condText || null,
        cash_value: amt,
        claim_mode: promo.reward_mode === 'discount_only' ? 'discount' : 'cash',
      });

      const icon = promo.tier === 'secondary' ? '🛋️' : '🔥';
      summaryLines.push(
        `• ${icon} ${promo.name}${promo.reward_mode === 'items_or_discount' ? ' (เลือกแลกเป็นส่วนลด)' : ''}: ฿${amt.toLocaleString('th-TH')} บาท (${timingText})${condText ? ` [${condText}]` : ''}`
      );
    } else if (choice === 'items') {
      const items = (promo.items || []).filter((it) => it.item_name.trim().length > 0);
      if (items.length > 0) {
        const icon = promo.tier === 'secondary' ? '🛋️' : '⚡';
        summaryLines.push(
          `• ${icon} ${promo.name}${condText ? ` [${condText}]` : ''} (รับของแถม ${items.length} รายการ):`
        );
        items.forEach((it) => {
          promoRows.push({
            category: it.room_name || 'ทั้งหลัง',
            item_name: it.item_name,
            quantity: Math.max(1, it.quantity || 1),
            status: 'pending',
            remarks: condText
              ? `โปร: ${promo.name} | เงื่อนไข: ${condText}`
              : `โปร: ${promo.name}`,
            promotion_set_id: promoSetId,
            promotion_set_name: promo.name,
            section: promo.tier,
            condition_label: condText || null,
            cash_value: promo.discount_amount || 0,
            claim_mode: 'item',
          });
          summaryLines.push(`  - [${it.room_name}] ${it.item_name} (x${it.quantity || 1})`);
        });
      }
    }
  });

  // 4. Extra Manual Discount
  const cleanManual = Math.max(0, extraManualDiscount);
  if (cleanManual > 0) {
    totalBookingDayDiscount += cleanManual;
    bookingDayDiscountsBreakdown.push({
      label: 'ส่วนลดโปรโมชั่นเพิ่มเติม',
      amount: cleanManual,
      tier: 'manual',
    });
  }

  return {
    bookingDayDiscountsBreakdown,
    totalBookingDayDiscount,
    totalTransferConditionDiscount,
    promoRows,
    summaryLines,
  };
}
