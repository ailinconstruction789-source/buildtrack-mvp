export type PromotionSetType = 'base' | 'monthly' | 'campaign' | 'custom';

export type PromotionSection = 'standard' | 'furniture' | 'special';

export type PromotionFloorScope = 'all' | '1' | '2';

export type PromotionRewardType = 'item' | 'discount' | 'item_or_cash';

export type PromotionDiscountTiming = 'booking' | 'transfer';

export type PromotionScheduleStatus = 'active' | 'upcoming' | 'expired' | 'inactive';

export type FurnitureOptionMode = 'with_furniture' | 'no_furniture_discount' | 'legacy_full_cash';

export type SpecialItemChoice = 'item' | 'cash' | 'none';

// ============================================================================
// 🏗️ 3-Column Project Promotion Board Types (รุ่นใหม่ตามโครงสร้าง 3 คอลัมน์)
// ============================================================================
export type PromotionTier = 'main' | 'secondary' | 'special';

export type PromotionRewardMode = 'items_only' | 'items_or_discount' | 'discount_only';

/** Choice made during booking for a promotion card */
export type PromotionBookingChoice = 'items' | 'discount' | 'none';

// ============================================================================
// 🧩 Structured Condition Builder Types (ตั้งระดับโปรโมชั่น ไม่ต้องพิมพ์เอง)
// ============================================================================
export type ConditionAction =
  | 'book'
  | 'contract'
  | 'transfer'
  | 'none'
  | 'custom';

export type ConditionRuleType =
  | 'within_after_visit'
  | 'within_after_booking'
  | 'within_after_contract'
  | 'within_after_loan_approved'
  | 'before_date'
  | 'payment_method'
  | 'custom';

export type ConditionDurationUnit = 'hours' | 'days' | 'months';

export interface PromotionConditionConfig {
  action: ConditionAction;
  rule: ConditionRuleType;
  duration_value?: number | null;
  duration_unit?: ConditionDurationUnit | null;
  deadline_date?: string | null; // YYYY-MM-DD
  payment_method?: 'cash' | 'mortgage' | null;
  custom_text?: string | null;
}

/**
 * Simple 3-field freebie item inside a Promotion (ชื่อของแถม + ชื่อห้อง + จำนวน)
 * Date range, floor scope, and conditions live ONCE at the Promotion level.
 */
export interface PromotionFreebieItem {
  id: string;
  item_name: string;
  room_name: string;
  quantity: number;
}

/**
 * A single Promotion Card belonging to a Project and sitting in one of 3 columns:
 * 1. 'main'      = โปรโมชั่นหลัก (ของแถมมาตรฐาน)
 * 2. 'secondary' = โปรโมชั่นรอง (แลกเป็นส่วนลดได้)
 * 3. 'special'   = โปรโมชั่นพิเศษ / โปรประจำเดือน
 */
export interface ProjectPromotion {
  id: string;
  code?: string | null;
  /** Project name (e.g. 'ไอลิน6', 'ไอลิน 4') or 'ALL' for universal fallback */
  project_name: string;
  tier: PromotionTier;
  name: string;
  start_date?: string | null; // YYYY-MM-DD
  end_date?: string | null; // YYYY-MM-DD (null = no expiry)
  is_active: boolean;
  /** Applies once to the whole promotion card */
  floor_scope: PromotionFloorScope;
  /** Structured condition applied once to the whole promotion card */
  condition_config?: PromotionConditionConfig | null;
  condition_label?: string | null;
  /** Reward behavior: items_only | items_or_discount | discount_only */
  reward_mode: PromotionRewardMode;
  /** Discount or cash-in-lieu value (THB) */
  discount_amount: number;
  /** 'booking' = deduct immediately on booking day; 'transfer' = transfer condition */
  discount_timing: PromotionDiscountTiming;
  /** Freebies inside this promotion (only item_name + room_name + quantity) */
  items: PromotionFreebieItem[];
  remarks?: string | null;
  sort_order: number;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

// ============================================================================
// Legacy / Shared Types (kept for backward compatibility across modules)
// ============================================================================
export type BookingWindowRule = 'within_after_visit' | 'same_day_visit' | 'before_date' | 'custom';

export interface BookingWindowConfig {
  enabled: boolean;
  rule: BookingWindowRule;
  duration_value: number;
  duration_unit: 'hours' | 'days';
  deadline_date?: string | null;
  custom_label?: string | null;
}

export interface PromotionRewardItemEntry {
  item_name: string;
  category: string;
  quantity: number;
}

export interface CommonFeeConfig {
  rate_per_sqw: number;
  free_until_date: string;
}

export interface PromotionSetItem {
  id: string;
  set_id?: string;
  section: PromotionSection;
  floor_scope: PromotionFloorScope;
  category: string;
  item_name: string;
  quantity: number;
  condition_label?: string | null;
  condition_config?: PromotionConditionConfig | null;
  reward_items?: PromotionRewardItemEntry[] | null;
  common_fee_config?: CommonFeeConfig | null;
  reward_type: PromotionRewardType;
  cash_value: number;
  discount_timing: PromotionDiscountTiming;
  remarks?: string | null;
  sort_order: number;
}

export interface PromotionSet {
  id: string;
  code?: string | null;
  name: string;
  set_type: PromotionSetType;
  description?: string | null;
  project_names: string[];
  start_date?: string | null;
  end_date?: string | null;
  is_active: boolean;
  is_default: boolean;
  booking_72h_discount: number;
  booking_72h_label: string;
  booking_window_config?: BookingWindowConfig | null;
  furniture_option_enabled: boolean;
  furniture_1f_label: string;
  furniture_2f_label: string;
  furniture_1f_discount: number;
  furniture_2f_discount: number;
  items: PromotionSetItem[];
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SelectedFreebieItem {
  category: string;
  item_name: string;
  quantity: number;
  section?: PromotionSection | 'discount';
  condition_label?: string | null;
  cash_value?: number | null;
  claim_mode?: 'item' | 'cash' | 'discount';
  remarks?: string | null;
  promotion_set_id?: string | null;
  promotion_set_name?: string | null;
}

export interface PlotPromotionInsertRow {
  plot_id: string;
  category: string;
  item_name: string;
  quantity: number;
  status: 'pending' | 'delivered' | 'installed';
  delivery_date?: string | null;
  remarks?: string | null;
  promotion_set_id?: string | null;
  promotion_set_name?: string | null;
  section?: string | null;
  condition_label?: string | null;
  cash_value?: number | null;
  claim_mode?: string | null;
  created_at?: string;
  updated_at?: string;
}
