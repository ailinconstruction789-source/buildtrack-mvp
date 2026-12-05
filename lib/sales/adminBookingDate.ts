import { supabase } from '@/lib/supabase';
import { broadcastSalesSync } from '@/lib/sales/salesSyncBroadcast';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isStrictAdminRole(role?: string | null): boolean {
  return String(role || '').trim().toLowerCase() === 'admin';
}

export function normalizeUuid(val?: string | null): string | null {
  const s = String(val || '').trim();
  return UUID_RE.test(s) ? s : null;
}

export interface AdminUpdateBookingDateResult {
  sale_id: string | null;
  lead_id: string | null;
  booking_date: string;
  booked_at: string;
}

export async function adminUpdateBookingDate(params: {
  bookingDate: string;
  saleId?: string | null;
  leadId?: string | null;
}): Promise<AdminUpdateBookingDateResult> {
  const bookingDate = String(params.bookingDate || '').trim();
  if (!DATE_RE.test(bookingDate)) {
    throw new Error('รูปแบบวันที่จองไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)');
  }

  const validSaleId = normalizeUuid(params.saleId);
  const validLeadId = normalizeUuid(params.leadId);
  if (!validSaleId && !validLeadId) {
    throw new Error('ไม่พบรหัสอ้างอิงรายการจองสำหรับบันทึกวันที่');
  }

  const { data, error } = await supabase.rpc('admin_update_booking_date', {
    p_booking_date: bookingDate,
    p_sale_id: validSaleId,
    p_lead_id: validLeadId,
  });

  if (error) {
    const msg = String(error.message || '');
    if (msg.includes('ADMIN_BOOKING_DATE_FORBIDDEN')) {
      throw new Error('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถแก้ไขวันที่จองได้');
    }
    if (msg.includes('ADMIN_BOOKING_DATE_INVALID')) {
      throw new Error('วันที่จองไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง');
    }
    if (msg.includes('ADMIN_BOOKING_TARGET_NOT_FOUND')) {
      throw new Error('ไม่พบข้อมูลรายการจองในระบบ');
    }
    if (msg.includes('Could not find the function') || msg.includes('admin_update_booking_date')) {
      throw new Error('กรุณารันไฟล์ Migration 20261205_admin_update_booking_date_rpc.sql บน Supabase ก่อนใช้งาน');
    }
    throw new Error(msg || 'ไม่สามารถบันทึกวันที่จองได้');
  }

  broadcastSalesSync({
    type: 'booking_date_updated',
    saleId: validSaleId,
    leadId: validLeadId,
  });
  return (data as AdminUpdateBookingDateResult) || {
    sale_id: validSaleId,
    lead_id: validLeadId,
    booking_date: bookingDate,
    booked_at: `${bookingDate}T05:00:00+00:00`,
  };
}
