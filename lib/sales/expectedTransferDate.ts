import { supabase } from '@/lib/supabase';
import { customerBusinessDay, customerExpectedTransferDay } from '@/lib/sales/customerBusinessDate';
import { updateExpectedTransferDateInNotes } from '@/lib/sales/customerDealDetails';
import { broadcastSalesSync } from '@/lib/sales/salesSyncBroadcast';

export interface SaveExpectedTransferDateParams {
  saleId?: string | null;
  leadId?: string | null;
  newDate: string;
  currentNotes?: string | null;
}

export interface SaveExpectedTransferDateResult {
  saleId: string | null;
  leadId: string | null;
  expectedTransferDate: string | null;
  updatedNotes: string;
}

export function formatExpectedTransferError(err: unknown): string {
  const rawMsg = err instanceof Error ? err.message : 'กรุณาลองใหม่';
  if (rawMsg.includes('CRM_FORECAST_FORBIDDEN')) {
    return 'ไม่มีสิทธิ์แก้ไขวันคาดโอน (อนุญาตเฉพาะ Sales และ Admin)';
  }
  if (rawMsg.includes('CRM_BOOKING_CONFLICT')) {
    return 'ไม่สามารถแก้ไขวันคาดโอนของรายการที่ยกเลิกแล้วได้';
  }
  if (rawMsg.includes('CRM_SOURCE_RETIRED') || rawMsg.includes('CRM_SALE_NOT_FOUND')) {
    return 'ไม่พบรายการจองที่ใช้งานอยู่สำหรับอัปเดตวันคาดโอน';
  }
  return rawMsg;
}

/**
 * Shared expected transfer date persistence used by both SalesKanban and MySalesWorkspace.
 * Always writes to sales.expected_transfer_date via update_sale_expected_transfer_date RPC
 * and syncs leads.notes + cross-view sales sync broadcast.
 */
export async function saveExpectedTransferDate(
  params: SaveExpectedTransferDateParams
): Promise<SaveExpectedTransferDateResult> {
  const day = customerBusinessDay(params.newDate);
  if (params.newDate && !day) {
    throw new Error('รูปแบบวันคาดโอนไม่ถูกต้อง');
  }

  let saleId = params.saleId || null;
  const leadId = params.leadId || null;

  // 1. If saleId is missing, try resolving an existing non-cancelled sale by lead_id
  if (!saleId && leadId) {
    try {
      const { data: existingSale } = await supabase
        .from('sales')
        .select('id, crm_stage, contract_status')
        .eq('lead_id', leadId)
        .order('updated_at', { ascending: false })
        .limit(5);
      const rows = Array.isArray(existingSale) ? existingSale : [];
      const activeRow = rows.find(
        (r: any) =>
          String(r.crm_stage || '').toLowerCase() !== 'cancelled' &&
          String(r.contract_status || '').toLowerCase() !== 'cancelled'
      );
      if (activeRow?.id) {
        saleId = activeRow.id;
      }
    } catch (e) {
      console.warn('Could not query sales table by lead_id', e);
    }
  }

  // 2. Update sales record via RPC if saleId exists (works for native, CRM v2, and external cutover sales)
  if (saleId) {
    const { data, error } = await supabase.rpc('update_sale_expected_transfer_date', {
      p_sale_id: saleId,
      p_expected_transfer_date: day || null,
    });
    if (error) {
      throw new Error(formatExpectedTransferError(new Error(error.message || 'ไม่สามารถบันทึกวันคาดโอนได้')));
    }
    const saved = data as { id?: string; expected_transfer_date?: string | null } | null;
    if (!saved || saved.id !== saleId || customerExpectedTransferDay(saved) !== (day || null)) {
      throw new Error('ไม่พบวันคาดโอนที่บันทึกได้ในรายการจองนี้');
    }
  }

  // 3. Sync leads.notes if leadId exists
  let updatedNotes = updateExpectedTransferDateInNotes(params.currentNotes || '', day);
  if (leadId) {
    try {
      const { data: currentLead } = await supabase
        .from('leads')
        .select('notes')
        .eq('id', leadId)
        .maybeSingle();
      const baseNotes = currentLead?.notes ?? params.currentNotes ?? '';
      updatedNotes = updateExpectedTransferDateInNotes(baseNotes, day);
      const { error: leadError } = await supabase
        .from('leads')
        .update({ notes: updatedNotes })
        .eq('id', leadId);
      if (leadError) console.warn('Leads update warning:', leadError.message);
    } catch (leadErr) {
      console.warn('Failed to update leads notes:', leadErr);
    }
  }

  if (!saleId && !leadId) {
    throw new Error('ไม่พบรหัสอ้างอิงรายการจองสำหรับบันทึกวันคาดโอน');
  }

  broadcastSalesSync({
    type: 'expected_transfer_updated',
    saleId,
    leadId,
  });

  return {
    saleId,
    leadId,
    expectedTransferDate: day || null,
    updatedNotes,
  };
}
