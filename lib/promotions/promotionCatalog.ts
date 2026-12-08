import type {
  FurnitureOptionMode,
  PlotPromotionInsertRow,
  PromotionFloorScope,
  PromotionScheduleStatus,
  PromotionSet,
  PromotionSetItem,
  PromotionSetType,
  SelectedFreebieItem,
  SpecialItemChoice,
} from '@/types/promotions';

// ============================================================================
// 🏷️ Set Type Metadata (กลุ่มเซ็ตของแถม: ของแถมเริ่มต้น / ประจำเดือน / แคมเปญ / กำหนดเอง)
// ============================================================================
export const PROMOTION_SET_TYPE_META: Record<
  PromotionSetType,
  { label: string; shortLabel: string; icon: string; badgeClass: string; description: string }
> = {
  base: {
    label: 'ของแถมเริ่มต้น (Base Set)',
    shortLabel: 'ของแถมเริ่มต้น',
    icon: '🏠',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    description: 'ชุดของแถมและโปรโมชั่นหลักประจำโครงการ เช่น โปรเริ่มต้น ไอลิน 4 / ไอลิน 6',
  },
  monthly: {
    label: 'ของแถมประจำเดือน (Monthly)',
    shortLabel: 'ประจำเดือน',
    icon: '📅',
    badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300',
    description: 'โปรโมชั่นเสริมเฉพาะเดือน สามารถใช้ซ้อนเพิ่มจากของแถมเริ่มต้นได้',
  },
  campaign: {
    label: 'แคมเปญพิเศษ / เร่งโอน',
    shortLabel: 'แคมเปญพิเศษ',
    icon: '🔥',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    description: 'โปรโมชั่นพิเศษตามช่วงเทศกาล ปิดโครงการ หรือเงื่อนไขโอนด่วน',
  },
  custom: {
    label: 'เซ็ตกำหนดเอง (Custom)',
    shortLabel: 'กำหนดเอง',
    icon: '✨',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    description: 'ชุดของแถมเฉพาะกิจหรือสำหรับแปลง/ลูกค้ากลุ่มพิเศษ',
  },
};

export const PROMOTION_ITEM_CATEGORIES = [
  'เครื่องใช้ไฟฟ้า',
  'ครัว & เฟอร์นิเจอร์',
  'ทั้งหลัง',
  'ห้องโถง / Living Room',
  'ห้องนอนมาสเตอร์',
  'ห้องนอน 2',
  'ภายนอกบ้าน & ของแถมพิเศษ',
  'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
  'ส่วนลดโปรโมชั่น',
] as const;

export const FRIDGE_SIZE_BY_FLOOR: Record<1 | 2, string> = {
  1: '8.3 คิว',
  2: '13.1 คิว',
};

// ============================================================================
// 📦 Built-in Default Promotion Sets (ตรงตามใบโปรโมชั่น + แก้ขนาดตู้เย็นแล้ว)
//    - บ้านชั้นเดียว: ตู้เย็น 8.3 คิว
//    - บ้านสองชั้น: ตู้เย็น 13.1 คิว
//    - ส่วนลด 50,000 บาท จองภายใน 72 ชม. ลดทันทีตั้งแต่วันที่จอง
// ============================================================================
export const DEFAULT_PROMOTION_SETS: PromotionSet[] = [
  {
    id: 'builtin-ailin4-base',
    code: 'ailin4-base-2026-10',
    name: 'ของแถมเริ่มต้น ไอลิน สันทราย 4',
    set_type: 'base',
    description:
      'เงื่อนไขของแถมเป็นไปตามที่บริษัทกำหนด ขอสงวนสิทธิ์ในการเปลี่ยนแปลงโดยมิต้องแจ้งให้ทราบล่วงหน้า',
    project_names: ['ไอลิน 4', 'ไอลิน สันทราย 4'],
    start_date: '2026-10-21',
    end_date: null,
    is_active: true,
    is_default: true,
    booking_72h_discount: 50000,
    booking_72h_label: 'จองบ้านหลังมาดูภายใน 72 ชั่วโมง',
    furniture_option_enabled: true,
    furniture_1f_label: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_2f_label: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_1f_discount: 100000,
    furniture_2f_discount: 150000,
    created_by: 'System',
    items: [
      {
        id: 'al4-std-1',
        section: 'standard',
        floor_scope: 'all',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'แอร์ ขนาด 12,000 BTU',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 1,
      },
      {
        id: 'al4-std-2',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 2,
      },
      {
        id: 'al4-std-3',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        remarks: 'ปิดการขายโดยใช้ไทรเกาหลี 15-20 ต้น ขึ้นอยู่กับความเหมาะสมของบ้าน',
        sort_order: 3,
      },
      {
        id: 'al4-std-4',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'เคลือบทรายล้าง',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 4,
      },
      {
        id: 'al4-std-5',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 5,
      },
      {
        id: 'al4-std-6',
        section: 'standard',
        floor_scope: 'all',
        category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
        item_name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2570',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 6,
      },
      // Special: บ้านชั้นเดียว (1 ชั้น)
      {
        id: 'al4-sp-1f-1',
        section: 'special',
        floor_scope: '1',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'แอร์ ขนาด 12,000 BTU (1 ตัว)',
        quantity: 1,
        condition_label: 'โอนภายใน 30 วันหลังจอง',
        reward_type: 'item_or_cash',
        cash_value: 10000,
        discount_timing: 'transfer',
        remarks: 'ตีเป็นเงินได้ 10,000 บาท',
        sort_order: 10,
      },
      {
        id: 'al4-sp-1f-2',
        section: 'special',
        floor_scope: '1',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'Smart TV 55 นิ้ว + ตู้เย็น ขนาด 8.3 คิว',
        quantity: 1,
        condition_label: 'โอนหลังจากอนุมัติภายใน 7 วัน',
        reward_type: 'item_or_cash',
        cash_value: 15000,
        discount_timing: 'transfer',
        remarks: 'บ้านชั้นเดียว ตู้เย็น 8.3 คิว | ตีเป็นเงินได้ 15,000 บาท',
        sort_order: 11,
      },
      // Special: บ้านสองชั้น (2 ชั้น)
      {
        id: 'al4-sp-2f-1',
        section: 'special',
        floor_scope: '2',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'แอร์ ขนาด 12,000 BTU (1 ตัว)',
        quantity: 1,
        condition_label: 'โอนภายใน 30 วันหลังจอง',
        reward_type: 'item_or_cash',
        cash_value: 10000,
        discount_timing: 'transfer',
        remarks: 'ตีเป็นเงินได้ 10,000 บาท',
        sort_order: 20,
      },
      {
        id: 'al4-sp-2f-2',
        section: 'special',
        floor_scope: '2',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'Smart TV 55 นิ้ว + ตู้เย็น ขนาด 13.1 คิว',
        quantity: 1,
        condition_label: 'โอนหลังจากอนุมัติภายใน 7 วัน',
        reward_type: 'item_or_cash',
        cash_value: 15000,
        discount_timing: 'transfer',
        remarks: 'บ้านสองชั้น ตู้เย็น 13.1 คิว | ตีเป็นเงินได้ 15,000 บาท',
        sort_order: 21,
      },
    ],
  },
  {
    id: 'builtin-ailin6-base',
    code: 'ailin6-base-2026-11',
    name: 'ของแถมเริ่มต้น ไอลิน 6 สันพระเนตร',
    set_type: 'base',
    description:
      'เงื่อนไขของแถมเป็นไปตามที่บริษัทกำหนด ขอสงวนสิทธิ์ในการเปลี่ยนแปลงโดยมิต้องแจ้งให้ทราบล่วงหน้า',
    project_names: ['ไอลิน6', 'ไอลิน 6', 'ไอลิน 6 สันพระเนตร'],
    start_date: '2026-11-22',
    end_date: null,
    is_active: true,
    is_default: true,
    booking_72h_discount: 50000,
    booking_72h_label: 'จองบ้านหลังมาดูภายใน 72 ชั่วโมง',
    furniture_option_enabled: true,
    furniture_1f_label: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_2f_label: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_1f_discount: 100000,
    furniture_2f_discount: 150000,
    created_by: 'System',
    items: [
      {
        id: 'al6-std-1',
        section: 'standard',
        floor_scope: 'all',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'แอร์ ขนาด 12,000 BTU',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 1,
      },
      {
        id: 'al6-std-2',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 2,
      },
      {
        id: 'al6-std-3',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        remarks: 'ปิดการขายโดยใช้ไทรเกาหลี 15-20 ต้น ขึ้นอยู่กับความเหมาะสมของบ้าน',
        sort_order: 3,
      },
      {
        id: 'al6-std-4',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'เคลือบทรายล้าง',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 4,
      },
      {
        id: 'al6-std-5',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 5,
      },
      {
        id: 'al6-std-6',
        section: 'standard',
        floor_scope: 'all',
        category: 'ครัว & เฟอร์นิเจอร์',
        item_name: 'เตาแก๊ส + เครื่องดูดควัน Hafele',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 6,
      },
      {
        id: 'al6-std-7',
        section: 'standard',
        floor_scope: 'all',
        category: 'ครัว & เฟอร์นิเจอร์',
        item_name: 'เคาน์เตอร์ครัว',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 7,
      },
      {
        id: 'al6-std-8',
        section: 'standard',
        floor_scope: 'all',
        category: 'ค่าใช้จ่ายวันโอน & ส่วนกลาง',
        item_name: 'ฟรีค่าส่วนกลาง 10 บาท/ตร.ว. ถึง 31 ธันวาคม 2571',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 8,
      },
      // Special: บ้านชั้นเดียว (1 ชั้น)
      {
        id: 'al6-sp-1f-1',
        section: 'special',
        floor_scope: '1',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'แอร์ 18,000 BTU (1 ตัว) + แอร์ 12,000 BTU (1 ตัว)',
        quantity: 1,
        condition_label: 'โอนภายใน 30 วันหลังจอง',
        reward_type: 'item_or_cash',
        cash_value: 30000,
        discount_timing: 'transfer',
        remarks: 'ตีเป็นเงินได้ 30,000 บาท',
        sort_order: 10,
      },
      {
        id: 'al6-sp-1f-2',
        section: 'special',
        floor_scope: '1',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'Smart TV 55 นิ้ว + ตู้เย็น ขนาด 8.3 คิว',
        quantity: 1,
        condition_label: 'โอนหลังจากอนุมัติภายใน 7 วัน',
        reward_type: 'item_or_cash',
        cash_value: 15000,
        discount_timing: 'transfer',
        remarks: 'บ้านชั้นเดียว ตู้เย็น 8.3 คิว | ตีเป็นเงินได้ 15,000 บาท',
        sort_order: 11,
      },
      {
        id: 'al6-sp-1f-3',
        section: 'special',
        floor_scope: '1',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'ส่วนลดโอนกรรมสิทธิ์บ้านภายใน 31 ธันวาคม 2569',
        quantity: 1,
        condition_label: 'โอนกรรมสิทธิ์บ้านภายใน 31 ธันวาคม 2569',
        reward_type: 'discount',
        cash_value: 50000,
        discount_timing: 'transfer',
        remarks: 'รับส่วนลด 50,000 บาท',
        sort_order: 12,
      },
      // Special: บ้านสองชั้น (2 ชั้น)
      {
        id: 'al6-sp-2f-1',
        section: 'special',
        floor_scope: '2',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'แอร์ 18,000 BTU (1 ตัว) + แอร์ 12,000 BTU (2 ตัว)',
        quantity: 1,
        condition_label: 'โอนภายใน 30 วันหลังจอง',
        reward_type: 'item_or_cash',
        cash_value: 40000,
        discount_timing: 'transfer',
        remarks: 'ตีเป็นเงินได้ 40,000 บาท',
        sort_order: 20,
      },
      {
        id: 'al6-sp-2f-2',
        section: 'special',
        floor_scope: '2',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'Smart TV 55 นิ้ว + ตู้เย็น ขนาด 13.1 คิว',
        quantity: 1,
        condition_label: 'โอนหลังจากอนุมัติภายใน 7 วัน',
        reward_type: 'item_or_cash',
        cash_value: 20000,
        discount_timing: 'transfer',
        remarks: 'บ้านสองชั้น ตู้เย็น 13.1 คิว | ตีเป็นเงินได้ 20,000 บาท',
        sort_order: 21,
      },
      {
        id: 'al6-sp-2f-3',
        section: 'special',
        floor_scope: '2',
        category: 'ส่วนลดโปรโมชั่น',
        item_name: 'ส่วนลดโอนกรรมสิทธิ์บ้านภายใน 31 ธันวาคม 2569',
        quantity: 1,
        condition_label: 'โอนกรรมสิทธิ์บ้านภายใน 31 ธันวาคม 2569',
        reward_type: 'discount',
        cash_value: 50000,
        discount_timing: 'transfer',
        remarks: 'รับส่วนลด 50,000 บาท',
        sort_order: 22,
      },
    ],
  },
  {
    id: 'builtin-universal-base',
    code: 'universal-base-default',
    name: 'ของแถมเริ่มต้นมาตรฐาน (ใช้ได้ทุกโครงการ)',
    set_type: 'base',
    description:
      'ชุดของแถมมาตรฐานกลางสำหรับโครงการที่ยังไม่ได้กำหนดเซ็ตเฉพาะ (ตู้เย็นชั้นเดียว 8.3 คิว / สองชั้น 13.1 คิว)',
    project_names: ['ALL'],
    start_date: null,
    end_date: null,
    is_active: true,
    is_default: false,
    booking_72h_discount: 50000,
    booking_72h_label: 'จองบ้านหลังมาดูภายใน 72 ชั่วโมง',
    furniture_option_enabled: true,
    furniture_1f_label: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_2f_label: 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_1f_discount: 100000,
    furniture_2f_discount: 150000,
    created_by: 'System',
    items: [
      {
        id: 'univ-std-1',
        section: 'standard',
        floor_scope: 'all',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'แอร์ ขนาด 12,000 BTU',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 1,
      },
      {
        id: 'univ-std-2',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'ปั๊มน้ำ + แทงก์น้ำพร้อมติดตั้ง',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 2,
      },
      {
        id: 'univ-std-3',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'สนามหญ้า (ไทรเกาหลี 15-20 ต้น)',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        remarks: 'ปิดการขายโดยใช้ไทรเกาหลี 15-20 ต้น ขึ้นอยู่กับความเหมาะสมของบ้าน',
        sort_order: 3,
      },
      {
        id: 'univ-std-4',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'เคลือบทรายล้าง',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 4,
      },
      {
        id: 'univ-std-5',
        section: 'standard',
        floor_scope: 'all',
        category: 'ภายนอกบ้าน & ของแถมพิเศษ',
        item_name: 'ตู้ไปรษณีย์พร้อมเลขที่บ้าน',
        quantity: 1,
        reward_type: 'item',
        cash_value: 0,
        discount_timing: 'transfer',
        sort_order: 5,
      },
      {
        id: 'univ-sp-1f-1',
        section: 'special',
        floor_scope: '1',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'Smart TV 55 นิ้ว + ตู้เย็น ขนาด 8.3 คิว',
        quantity: 1,
        condition_label: 'โอนหลังจากอนุมัติภายใน 7 วัน',
        reward_type: 'item_or_cash',
        cash_value: 15000,
        discount_timing: 'transfer',
        remarks: 'บ้านชั้นเดียว ตู้เย็น 8.3 คิว | ตีเป็นเงินได้ 15,000 บาท',
        sort_order: 10,
      },
      {
        id: 'univ-sp-2f-1',
        section: 'special',
        floor_scope: '2',
        category: 'เครื่องใช้ไฟฟ้า',
        item_name: 'Smart TV 55 นิ้ว + ตู้เย็น ขนาด 13.1 คิว',
        quantity: 1,
        condition_label: 'โอนหลังจากอนุมัติภายใน 7 วัน',
        reward_type: 'item_or_cash',
        cash_value: 20000,
        discount_timing: 'transfer',
        remarks: 'บ้านสองชั้น ตู้เย็น 13.1 คิว | ตีเป็นเงินได้ 20,000 บาท',
        sort_order: 20,
      },
    ],
  },
];

// ============================================================================
// 📅 Date & Project Matching Helpers
// ============================================================================

/** Returns YYYY-MM-DD in Asia/Bangkok timezone */
export function getBangkokDateString(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/** Formats YYYY-MM-DD into readable Thai Buddhist Era date (e.g. 21 ต.ค. 2569) */
export function formatThaiPromoDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return dateStr;
  const thaiMonths = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
  ];
  return `${day} ${thaiMonths[month - 1] || ''} ${year + 543}`;
}

export function getPromotionSetScheduleStatus(
  set: Pick<PromotionSet, 'is_active' | 'start_date' | 'end_date'>,
  todayDateStr: string = getBangkokDateString()
): PromotionScheduleStatus {
  if (!set.is_active) return 'inactive';
  const start = set.start_date ? set.start_date.split('T')[0] : null;
  const end = set.end_date ? set.end_date.split('T')[0] : null;
  if (start && todayDateStr < start) return 'upcoming';
  if (end && todayDateStr > end) return 'expired';
  return 'active';
}

export function isPromotionSetActiveOnDate(
  set: Pick<PromotionSet, 'is_active' | 'start_date' | 'end_date'>,
  todayDateStr: string = getBangkokDateString()
): boolean {
  return getPromotionSetScheduleStatus(set, todayDateStr) === 'active';
}

/** Normalize Thai project names for flexible comparison (e.g. "ไอลิน6" <-> "ไอลิน 6 สันพระเนตร") */
function normalizeProjectKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '');
}

function getProjectCanonicalGroup(name: string): string {
  const key = normalizeProjectKey(name);
  if (key.includes('ไอลิน4') || key.includes('ไอลินสันทราย4') || key === 'al4') return 'ailin4';
  if (key.includes('ไอลิน6') || key.includes('สันพระเนตร') || key === 'al6') return 'ailin6';
  if (key.includes('ไอลิน3') || key === 'al3') return 'ailin3';
  if (key.includes('ไอลิน2') || key === 'al2') return 'ailin2';
  if (key.includes('สันทราย2') || key === 'st2' || key === 'alst2') return 'ailinst2';
  if (key.includes('กานต์รวี4') || key === 'k4') return 'k4';
  if (key.includes('กานต์รวี2') || key === 'k2') return 'k2';
  return key;
}

export function doesPromotionSetMatchProject(
  set: Pick<PromotionSet, 'project_names'>,
  projectName?: string | null
): boolean {
  if (!projectName || !projectName.trim()) return true;
  const targets = set.project_names || [];
  if (targets.length === 0 || targets.includes('ALL') || targets.includes('ทุกโครงการ')) {
    return true;
  }
  const normalizedTarget = normalizeProjectKey(projectName);
  const canonicalTarget = getProjectCanonicalGroup(projectName);

  return targets.some((proj) => {
    const norm = normalizeProjectKey(proj);
    if (norm === 'all' || norm === 'ทุกโครงการ') return true;
    if (norm === normalizedTarget) return true;
    return getProjectCanonicalGroup(proj) === canonicalTarget;
  });
}

const SET_TYPE_SORT_PRIORITY: Record<PromotionSetType, number> = {
  base: 1,
  monthly: 2,
  campaign: 3,
  custom: 4,
};

/**
 * Returns active promotion sets applicable to a given project and date,
 * ordered with project-specific default base sets first.
 */
export function getApplicablePromotionSets(
  sets: PromotionSet[],
  projectName?: string | null,
  todayDateStr: string = getBangkokDateString()
): PromotionSet[] {
  return sets
    .filter((s) => isPromotionSetActiveOnDate(s, todayDateStr) && doesPromotionSetMatchProject(s, projectName))
    .sort((a, b) => {
      const aSpecific = !(a.project_names.includes('ALL') || a.project_names.includes('ทุกโครงการ'));
      const bSpecific = !(b.project_names.includes('ALL') || b.project_names.includes('ทุกโครงการ'));
      if (aSpecific !== bSpecific) return aSpecific ? -1 : 1;
      if (a.is_default !== b.is_default) return a.is_default ? -1 : 1;
      const typeDiff = (SET_TYPE_SORT_PRIORITY[a.set_type] || 9) - (SET_TYPE_SORT_PRIORITY[b.set_type] || 9);
      if (typeDiff !== 0) return typeDiff;
      return a.name.localeCompare(b.name, 'th');
    });
}

// ============================================================================
// 🏠 Floor Count & 72-Hour Visit Window Detection
// ============================================================================

export function getItemsForFloor(items: PromotionSetItem[], floorCount: 1 | 2): PromotionSetItem[] {
  const floorKey: PromotionFloorScope = floorCount === 1 ? '1' : '2';
  return items
    .filter((item) => item.floor_scope === 'all' || item.floor_scope === floorKey)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

export function detectFloorCountFromPlot(plot?: {
  house_types?: { type_name?: string | null; floor_count?: number | null } | null;
  house_model?: string | null;
  type?: string | null;
} | null): { floorCount: 1 | 2; source: 'database' | 'inferred' | 'default' } {
  const dbFloor = plot?.house_types?.floor_count;
  if (dbFloor === 1 || dbFloor === 2) {
    return { floorCount: dbFloor, source: 'database' };
  }
  const typeLabel = `${plot?.house_types?.type_name || ''} ${plot?.house_model || ''} ${plot?.type || ''}`;
  if (/สองชั้น|2\s*ชั้น|2f|2-storey|two\s*storey/i.test(typeLabel)) {
    return { floorCount: 2, source: 'inferred' };
  }
  if (/ชั้นเดียว|1\s*ชั้น|1f|1-storey|single\s*storey/i.test(typeLabel)) {
    return { floorCount: 1, source: 'inferred' };
  }
  return { floorCount: 1, source: 'default' };
}

/**
 * Checks whether booking time is within 72 hours of customer's actual site visit.
 */
export function isWithin72HoursOfVisit(
  visitDateIso?: string | null,
  bookingDate: Date = new Date()
): { eligible: boolean; hoursElapsed: number | null } {
  if (!visitDateIso) return { eligible: false, hoursElapsed: null };
  const visitTime = new Date(visitDateIso).getTime();
  if (Number.isNaN(visitTime)) return { eligible: false, hoursElapsed: null };
  const diffMs = bookingDate.getTime() - visitTime;
  const hoursElapsed = Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10;
  return {
    eligible: diffMs >= 0 && diffMs <= 72 * 60 * 60 * 1000,
    hoursElapsed,
  };
}

// ============================================================================
// 💰 Promotion & Discount Calculation Engine (Booking-Day vs Transfer-Day)
// ============================================================================

export interface BookingPromoCalculationInput {
  primarySet: PromotionSet | null;
  addonSets?: PromotionSet[];
  floorCount: 1 | 2;
  furnitureMode: FurnitureOptionMode;
  apply72hDiscount: boolean;
  /** Manual override for 72h discount if desired, defaults to primarySet.booking_72h_discount */
  booking72hOverrideAmount?: number | null;
  /** Legacy full-cash discount amount (when furnitureMode === 'legacy_full_cash') */
  legacyFullCashAmount?: number;
  /** Checked standard items (including custom items) */
  selectedStandardItems: SelectedFreebieItem[];
  /** Choices for special items keyed by item.id */
  specialChoices: Record<string, SpecialItemChoice>;
  /** Manual extra general discount entered in the discount input */
  extraManualDiscount?: number;
}

export interface BookingPromoCalculationResult {
  booking72hDiscount: number;
  furnitureDiscount: number;
  immediateSpecialDiscount: number;
  legacyFullCashDiscount: number;
  extraManualDiscount: number;
  /** Total discount applied IMMEDIATELY on booking day (deducted from list price) */
  totalBookingDayDiscount: number;
  /** Conditional transfer-day cash/discount bonuses (tracked separately from booking-day deduction) */
  totalTransferConditionDiscount: number;
  /** Rows ready to insert into plot_promotions */
  promoRows: Omit<PlotPromotionInsertRow, 'plot_id' | 'created_at' | 'updated_at'>[];
  /** Human-readable Thai summary lines for CRM notes */
  summaryLines: string[];
}

export function calculateBookingPromotions(
  input: BookingPromoCalculationInput
): BookingPromoCalculationResult {
  const {
    primarySet,
    addonSets = [],
    floorCount,
    furnitureMode,
    apply72hDiscount,
    booking72hOverrideAmount,
    legacyFullCashAmount = 0,
    selectedStandardItems,
    specialChoices,
    extraManualDiscount = 0,
  } = input;

  const activeSets = [primarySet, ...addonSets].filter((s): s is PromotionSet => Boolean(s));
  const setNamesLabel = activeSets.map((s) => s.name).join(' + ');
  const floorLabel = floorCount === 1 ? 'บ้านชั้นเดียว' : 'บ้านสองชั้น';

  const promoRows: Omit<PlotPromotionInsertRow, 'plot_id' | 'created_at' | 'updated_at'>[] = [];
  const summaryLines: string[] = [];

  if (setNamesLabel) {
    summaryLines.push(`• เซ็ตโปรโมชั่นที่เลือก: ${setNamesLabel} (${floorLabel})`);
  }

  // 1. Immediate 72-hour booking discount (ลดทันทีตั้งแต่วันที่จอง!)
  const configured72h =
    booking72hOverrideAmount !== undefined && booking72hOverrideAmount !== null
      ? Math.max(0, booking72hOverrideAmount)
      : Math.max(0, primarySet?.booking_72h_discount ?? 50000);

  const booking72hDiscount = apply72hDiscount ? configured72h : 0;

  if (booking72hDiscount > 0) {
    const label72h = primarySet?.booking_72h_label || 'จองบ้านหลังมาดูภายใน 72 ชั่วโมง';
    promoRows.push({
      category: 'ส่วนลดโปรโมชั่น',
      item_name: `ส่วนลดโปรพิเศษ ${label72h}`,
      quantity: 1,
      status: 'installed',
      remarks: `ลดทันทีตั้งแต่วันที่จอง ฿${booking72hDiscount.toLocaleString('th-TH')} บาท`,
      promotion_set_id: primarySet?.id?.startsWith('builtin-') ? null : primarySet?.id ?? null,
      promotion_set_name: primarySet?.name ?? null,
      section: 'discount',
      condition_label: label72h,
      cash_value: booking72hDiscount,
      claim_mode: 'discount',
    });
    summaryLines.push(
      `• 🔥 ส่วนลดจองภายใน 72 ชม. (ลดทันทีวันจอง): ฿${booking72hDiscount.toLocaleString('th-TH')} บาท`
    );
  }

  // 2. Legacy full cash mode (ไม่รับของแถมทุกรายการ เปลี่ยนเป็นส่วนลดเงินสด)
  if (furnitureMode === 'legacy_full_cash') {
    const cleanLegacyCash = Math.max(0, legacyFullCashAmount);
    promoRows.push({
      category: 'เปลี่ยนเป็นเงินสด',
      item_name: 'ไม่รับของแถม เปลี่ยนเป็นส่วนลดเงินสด',
      quantity: 1,
      status: 'installed',
      remarks: String(cleanLegacyCash),
      promotion_set_id: primarySet?.id?.startsWith('builtin-') ? null : primarySet?.id ?? null,
      promotion_set_name: primarySet?.name ?? null,
      section: 'discount',
      cash_value: cleanLegacyCash,
      claim_mode: 'cash',
    });
    summaryLines.push(
      `• โปรโมชั่นของแถม: ไม่รับของแถมทุกรายการ — เปลี่ยนเป็นส่วนลดเงินสด ฿${cleanLegacyCash.toLocaleString('th-TH')} บาท`
    );

    return {
      booking72hDiscount,
      furnitureDiscount: 0,
      immediateSpecialDiscount: 0,
      legacyFullCashDiscount: cleanLegacyCash,
      extraManualDiscount: Math.max(0, extraManualDiscount),
      totalBookingDayDiscount: booking72hDiscount + cleanLegacyCash + Math.max(0, extraManualDiscount),
      totalTransferConditionDiscount: 0,
      promoRows,
      summaryLines,
    };
  }

  // 3. Furniture Option: แบบที่ 1 (เอาเฟอร์) vs แบบที่ 2 (ไม่เอาเฟอร์รับส่วนลด)
  let furnitureDiscount = 0;
  if (primarySet?.furniture_option_enabled !== false) {
    if (furnitureMode === 'with_furniture') {
      const furnLabel =
        floorCount === 1
          ? primarySet?.furniture_1f_label || 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)'
          : primarySet?.furniture_2f_label || 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)';
      promoRows.push({
        category: 'ทั้งหลัง',
        item_name: furnLabel,
        quantity: 1,
        status: 'pending',
        remarks: `แบบที่ 1 กรณีเอาเฟอร์ (${floorLabel})`,
        promotion_set_id: primarySet?.id?.startsWith('builtin-') ? null : primarySet?.id ?? null,
        promotion_set_name: primarySet?.name ?? null,
        section: 'furniture',
        condition_label: 'แบบที่ 1 กรณีเอาเฟอร์',
        cash_value: 0,
        claim_mode: 'item',
      });
      summaryLines.push(`• แบบที่ 1 (กรณีเอาเฟอร์): ${furnLabel}`);
    } else if (furnitureMode === 'no_furniture_discount') {
      furnitureDiscount =
        floorCount === 1
          ? Math.max(0, primarySet?.furniture_1f_discount ?? 100000)
          : Math.max(0, primarySet?.furniture_2f_discount ?? 150000);
      promoRows.push({
        category: 'ส่วนลดโปรโมชั่น',
        item_name: `ส่วนลดไม่เอาเฟอร์และผ้าม่าน (${floorLabel})`,
        quantity: 1,
        status: 'installed',
        remarks: `แบบที่ 2 ไม่เอาเฟอร์และผ้าม่าน — ส่วนลด ฿${furnitureDiscount.toLocaleString('th-TH')} บาท`,
        promotion_set_id: primarySet?.id?.startsWith('builtin-') ? null : primarySet?.id ?? null,
        promotion_set_name: primarySet?.name ?? null,
        section: 'discount',
        condition_label: 'แบบที่ 2 กรณีไม่เอาเฟอร์และผ้าม่าน',
        cash_value: furnitureDiscount,
        claim_mode: 'discount',
      });
      summaryLines.push(
        `• แบบที่ 2 (ไม่เอาเฟอร์และผ้าม่าน — ${floorLabel}): รับส่วนลด ฿${furnitureDiscount.toLocaleString('th-TH')} บาท`
      );
    }
  }

  // 4. Standard Freebies & Custom Freebies
  if (selectedStandardItems.length > 0) {
    summaryLines.push(`• ของแถมมาตรฐาน/เพิ่มเติม (${selectedStandardItems.length} รายการ):`);
    selectedStandardItems.forEach((item) => {
      promoRows.push({
        category: item.category || 'ของแถมมาตรฐาน',
        item_name: item.item_name,
        quantity: Math.max(1, item.quantity || 1),
        status: 'pending',
        remarks: item.remarks || null,
        promotion_set_id:
          item.promotion_set_id && !item.promotion_set_id.startsWith('builtin-')
            ? item.promotion_set_id
            : primarySet?.id?.startsWith('builtin-')
            ? null
            : primarySet?.id ?? null,
        promotion_set_name: item.promotion_set_name || primarySet?.name || null,
        section: item.section || 'standard',
        condition_label: item.condition_label || null,
        cash_value: item.cash_value ?? 0,
        claim_mode: item.claim_mode || 'item',
      });
      summaryLines.push(`  - [${item.category}] ${item.item_name} (x${item.quantity || 1})`);
    });
  }

  // 5. Special Transfer / Campaign Items from primarySet + addonSets
  let immediateSpecialDiscount = 0;
  let totalTransferConditionDiscount = 0;
  const allSpecialItems = activeSets.flatMap((s) =>
    getItemsForFloor(
      (s.items || []).filter((i) => i.section === 'special'),
      floorCount
    ).map((item) => ({ item, set: s }))
  );

  const selectedSpecialSummary: string[] = [];

  allSpecialItems.forEach(({ item, set }) => {
    const choice = specialChoices[item.id] ?? 'none';
    if (choice === 'none') return;

    const isDiscountOnly = item.reward_type === 'discount';
    const isCashSelected = choice === 'cash' || isDiscountOnly;
    const cashVal = Math.max(0, Number(item.cash_value) || 0);
    const condText = item.condition_label ? `[${item.condition_label}] ` : '';

    if (isCashSelected) {
      if (item.discount_timing === 'booking') {
        immediateSpecialDiscount += cashVal;
      } else {
        totalTransferConditionDiscount += cashVal;
      }

      promoRows.push({
        category: 'ส่วนลดโปรโมชั่น',
        item_name: isDiscountOnly
          ? item.item_name
          : `${item.item_name} (ตีเป็นเงินสด ฿${cashVal.toLocaleString('th-TH')})`,
        quantity: 1,
        status: item.discount_timing === 'booking' ? 'installed' : 'pending',
        remarks: `${condText}${item.discount_timing === 'booking' ? 'ลดวันจอง' : 'เงื่อนไขวันโอน'} มูลค่า ฿${cashVal.toLocaleString('th-TH')} บาท`,
        promotion_set_id: set.id.startsWith('builtin-') ? null : set.id,
        promotion_set_name: set.name,
        section: 'special',
        condition_label: item.condition_label || null,
        cash_value: cashVal,
        claim_mode: isDiscountOnly ? 'discount' : 'cash',
      });

      selectedSpecialSummary.push(
        `  - ${condText}${isDiscountOnly ? item.item_name : `${item.item_name} → ตีเป็นเงินสด`} (฿${cashVal.toLocaleString('th-TH')} ${item.discount_timing === 'booking' ? 'ลดวันจอง' : 'เงื่อนไขวันโอน'})`
      );
    } else {
      const bundleEntries =
        Array.isArray(item.reward_items) && item.reward_items.length > 0
          ? item.reward_items.filter((e) => e.item_name.trim().length > 0)
          : null;

      const sharedRemarks = item.condition_label
        ? `เงื่อนไข: ${item.condition_label}${cashVal > 0 ? ` (หรือตีเป็นเงินสด ฿${cashVal.toLocaleString('th-TH')})` : ''}`
        : item.remarks || null;

      if (bundleEntries && bundleEntries.length > 0) {
        bundleEntries.forEach((entry) => {
          promoRows.push({
            category: entry.category || item.category || 'เครื่องใช้ไฟฟ้า',
            item_name: entry.item_name,
            quantity: Math.max(1, entry.quantity || 1),
            status: 'pending',
            remarks: sharedRemarks,
            promotion_set_id: set.id.startsWith('builtin-') ? null : set.id,
            promotion_set_name: set.name,
            section: 'special',
            condition_label: item.condition_label || null,
            cash_value: cashVal,
            claim_mode: 'item',
          });
        });
      } else {
        promoRows.push({
          category: item.category || 'เครื่องใช้ไฟฟ้า',
          item_name: item.item_name,
          quantity: Math.max(1, item.quantity || 1),
          status: 'pending',
          remarks: sharedRemarks,
          promotion_set_id: set.id.startsWith('builtin-') ? null : set.id,
          promotion_set_name: set.name,
          section: 'special',
          condition_label: item.condition_label || null,
          cash_value: cashVal,
          claim_mode: 'item',
        });
      }

      selectedSpecialSummary.push(
        `  - ${condText}รับของแถม: ${item.item_name} (x${item.quantity || 1})`
      );
    }
  });

  if (selectedSpecialSummary.length > 0) {
    summaryLines.push(`• โปรพิเศษเพิ่มเติม (${selectedSpecialSummary.length} รายการ):`);
    summaryLines.push(...selectedSpecialSummary);
  }

  const cleanExtraDiscount = Math.max(0, extraManualDiscount);
  const totalBookingDayDiscount =
    booking72hDiscount + furnitureDiscount + immediateSpecialDiscount + cleanExtraDiscount;

  return {
    booking72hDiscount,
    furnitureDiscount,
    immediateSpecialDiscount,
    legacyFullCashDiscount: 0,
    extraManualDiscount: cleanExtraDiscount,
    totalBookingDayDiscount,
    totalTransferConditionDiscount,
    promoRows,
    summaryLines,
  };
}

/**
 * Helper to detect if a plot_promotions row is a partial promotion discount line
 * (e.g., 72h booking discount or no-furniture discount) rather than a physical item
 * or legacy full-cash-in-lieu-of-all-freebies.
 */
export function isPartialPromoDiscountRow(p: any): boolean {
  if (!p) return false;
  return (
    p.category === 'ส่วนลดโปรโมชั่น' ||
    p.section === 'discount' ||
    p.claim_mode === 'discount'
  );
}
