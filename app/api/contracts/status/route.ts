import {
  ContractApiError,
  jsonErrorResponse,
  requireContractManager,
} from '@/lib/contracts/contractServerAuth';
import { normalizeThaiText } from '@/lib/contracts/contractValidation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const actor = await requireContractManager(request);
    const body = (await request.json()) as {
      contract_id?: string;
      status?: 'completed' | 'cancelled';
      cancel_reason?: string;
    };

    const contractId = normalizeThaiText(body.contract_id);
    if (!contractId) {
      throw new ContractApiError(400, 'CONTRACT_REQUIRED', 'กรุณาระบุสัญญา');
    }
    if (body.status !== 'completed' && body.status !== 'cancelled') {
      throw new ContractApiError(400, 'INVALID_STATUS', 'สถานะที่ต้องการเปลี่ยนไม่ถูกต้อง');
    }

    const cancelReason = normalizeThaiText(body.cancel_reason);
    if (body.status === 'cancelled' && !cancelReason) {
      throw new ContractApiError(400, 'CANCEL_REASON_REQUIRED', 'กรุณาระบุเหตุผลในการยกเลิกสัญญา');
    }

    const { data: contract, error: fetchErr } = await actor.client
      .from('contractor_contracts')
      .select('id, status, contractor_id, employer_id, contract_number')
      .eq('id', contractId)
      .single();

    if (fetchErr || !contract) {
      throw new ContractApiError(404, 'CONTRACT_NOT_FOUND', 'ไม่พบสัญญาที่ระบุ');
    }

    if (contract.status === 'cancelled') {
      throw new ContractApiError(400, 'ALREADY_CANCELLED', 'สัญญานี้ถูกยกเลิกไปแล้ว');
    }

    const patch =
      body.status === 'cancelled'
        ? {
            status: 'cancelled',
            cancel_reason: cancelReason,
            cancelled_at: new Date().toISOString(),
            cancelled_by: actor.username,
          }
        : {
            status: 'completed',
          };

    const { data: updated, error: updErr } = await actor.client
      .from('contractor_contracts')
      .update(patch)
      .eq('id', contractId)
      .select('*')
      .single();

    if (updErr) throw updErr;

    await actor.client.from('contract_activity_logs').insert({
      contract_id: contractId,
      contractor_id: contract.contractor_id,
      employer_id: contract.employer_id,
      action: body.status === 'cancelled' ? 'CONTRACT_CANCELLED' : 'CONTRACT_COMPLETED',
      actor_username: actor.username,
      actor_role: actor.role,
      details: {
        previous_status: contract.status,
        new_status: body.status,
        cancel_reason: cancelReason || null,
      },
    });

    return Response.json({ data: updated }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
