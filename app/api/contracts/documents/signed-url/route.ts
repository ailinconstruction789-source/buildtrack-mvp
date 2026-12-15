import {
  ContractApiError,
  jsonErrorResponse,
  requireContractManager,
} from '@/lib/contracts/contractServerAuth';
import {
  createPrivateSignedUrl,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
} from '@/lib/contracts/contractStorage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const actor = await requireContractManager(request);
    const body = (await request.json()) as {
      storagePath?: string;
      downloadFileName?: string;
      expiresIn?: number;
    };

    const storagePath = (body.storagePath || '').trim();
    if (!storagePath || storagePath.includes('..') || storagePath.startsWith('/')) {
      throw new ContractApiError(400, 'INVALID_PATH', 'ตำแหน่งเอกสารไม่ถูกต้อง');
    }

    // Verify record exists under caller's RLS scope across private document tables
    const [cdRes, pdRes, edRes] = await Promise.all([
      actor.client
        .from('contract_documents')
        .select('id, storage_path')
        .eq('storage_path', storagePath)
        .maybeSingle(),
      actor.client
        .from('project_contract_documents')
        .select('id, storage_path')
        .eq('storage_path', storagePath)
        .maybeSingle(),
      actor.client
        .from('employer_documents')
        .select('id, storage_path')
        .eq('storage_path', storagePath)
        .maybeSingle(),
    ]);

    if (!cdRes.data && !pdRes.data && !edRes.data) {
      throw new ContractApiError(404, 'DOCUMENT_NOT_FOUND', 'ไม่พบเอกสารหรือไม่มีสิทธิ์เข้าถึง');
    }

    const ttl = Math.min(Math.max(Number(body.expiresIn) || DEFAULT_SIGNED_URL_TTL_SECONDS, 60), 900);
    const signedUrl = await createPrivateSignedUrl(
      actor.client,
      storagePath,
      ttl,
      body.downloadFileName
    );

    return Response.json(
      { data: { signedUrl, expiresIn: ttl } },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
