import crypto from 'crypto';
import {
  ContractApiError,
  jsonErrorResponse,
  requireContractManager,
} from '@/lib/contracts/contractServerAuth';
import {
  removePrivateContractFiles,
  sanitizeStorageSegment,
  uploadPrivateContractFile,
} from '@/lib/contracts/contractStorage';
import {
  normalizeThaiText,
  validateUploadFile,
} from '@/lib/contracts/contractValidation';
import { parseIsoDate } from '@/lib/contracts/contractDateUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  let uploadedPath: string | null = null;
  let actorClientRef: Awaited<ReturnType<typeof requireContractManager>>['client'] | null = null;

  try {
    const actor = await requireContractManager(request);
    actorClientRef = actor.client;

    const formData = await request.formData();
    const kind = String(formData.get('kind') || '');
    const file = formData.get('file');

    if (!(file instanceof File)) {
      throw new ContractApiError(400, 'FILE_REQUIRED', 'กรุณาเลือกไฟล์ที่ต้องการอัปโหลด');
    }

    const fileCheck = validateUploadFile({
      name: file.name,
      type: file.type,
      size: file.size,
    });
    if (!fileCheck.valid) {
      throw new ContractApiError(400, 'INVALID_FILE', fileCheck.error || 'ไฟล์ไม่รองรับ');
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const safeName = sanitizeStorageSegment(file.name);
    const uniquePrefix = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const mimeType = file.type || (safeName.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');

    if (kind === 'project_document') {
      const projectName = normalizeThaiText(String(formData.get('project_name') || ''));
      const category = normalizeThaiText(String(formData.get('category') || 'other'));
      const title = normalizeThaiText(String(formData.get('title') || file.name));
      const landDeedId = normalizeThaiText(String(formData.get('land_deed_id') || '')) || null;
      const replaceDocumentId = normalizeThaiText(String(formData.get('replace_document_id') || '')) || null;
      const sortOrder = Number(formData.get('sort_order') || 0) || 0;

      if (!projectName) {
        throw new ContractApiError(400, 'PROJECT_REQUIRED', 'กรุณาระบุชื่อโครงการ');
      }

      let versionNumber = 1;
      let parentDocumentId: string | null = null;

      if (replaceDocumentId) {
        const { data: oldDoc, error: oldErr } = await actor.client
          .from('project_contract_documents')
          .select('id, version_number, parent_document_id')
          .eq('id', replaceDocumentId)
          .eq('project_name', projectName)
          .single();
        if (oldErr || !oldDoc) {
          throw new ContractApiError(404, 'OLD_DOC_NOT_FOUND', 'ไม่พบเอกสารต้นฉบับที่ต้องการอัปเดตเวอร์ชัน');
        }
        versionNumber = (oldDoc.version_number || 1) + 1;
        parentDocumentId = oldDoc.parent_document_id || oldDoc.id;
      }

      const storagePath = `projects/${sanitizeStorageSegment(projectName)}/${category}/${uniquePrefix}_v${versionNumber}_${safeName}`;
      await uploadPrivateContractFile(actor.client, storagePath, buffer, mimeType);
      uploadedPath = storagePath;

      if (replaceDocumentId) {
        await actor.client
          .from('project_contract_documents')
          .update({ is_current: false })
          .eq('id', replaceDocumentId);
      }

      const { data: inserted, error: insErr } = await actor.client
        .from('project_contract_documents')
        .insert({
          project_name: projectName,
          land_deed_id: landDeedId,
          category,
          title,
          file_name: file.name,
          version_number: versionNumber,
          parent_document_id: parentDocumentId,
          is_current: true,
          storage_path: storagePath,
          mime_type: mimeType,
          file_size: buffer.length,
          sha256_hash: sha256,
          sort_order: sortOrder,
          uploaded_by: actor.username,
        })
        .select('*')
        .single();

      if (insErr) throw insErr;
      uploadedPath = null;
      return Response.json({ data: inserted }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (kind === 'employer_document') {
      const employerId = normalizeThaiText(String(formData.get('employer_id') || ''));
      const docType = normalizeThaiText(String(formData.get('doc_type') || 'other'));
      const title = normalizeThaiText(String(formData.get('title') || file.name));

      if (!employerId) {
        throw new ContractApiError(400, 'EMPLOYER_REQUIRED', 'กรุณาระบุนายจ้าง');
      }

      const storagePath = `employers/${sanitizeStorageSegment(employerId)}/${uniquePrefix}_${safeName}`;
      await uploadPrivateContractFile(actor.client, storagePath, buffer, mimeType);
      uploadedPath = storagePath;

      const { data: inserted, error: insErr } = await actor.client
        .from('employer_documents')
        .insert({
          employer_id: employerId,
          doc_type: docType,
          title,
          file_name: file.name,
          storage_path: storagePath,
          mime_type: mimeType,
          file_size: buffer.length,
          uploaded_by: actor.username,
        })
        .select('*')
        .single();

      if (insErr) throw insErr;
      uploadedPath = null;
      return Response.json({ data: inserted }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (kind === 'hiring_company_document') {
      const docType = normalizeThaiText(String(formData.get('doc_type') || 'other'));
      const title = normalizeThaiText(String(formData.get('title') || file.name));
      const sortOrder = Number(formData.get('sort_order') || 0) || 0;

      const allowedTypes = new Set(['company_cert', 'signatory_id', 'vat_cert', 'other']);
      const safeDocType = allowedTypes.has(docType) ? docType : 'other';

      const storagePath = `hiring-company/${uniquePrefix}_${safeName}`;
      await uploadPrivateContractFile(actor.client, storagePath, buffer, mimeType);
      uploadedPath = storagePath;

      const { data: inserted, error: insErr } = await actor.client
        .from('hiring_company_documents')
        .insert({
          doc_type: safeDocType,
          title,
          file_name: file.name,
          storage_path: storagePath,
          mime_type: mimeType,
          file_size: buffer.length,
          sort_order: sortOrder,
          is_active: true,
          uploaded_by: actor.username,
        })
        .select('*')
        .single();

      if (insErr) throw insErr;
      uploadedPath = null;
      return Response.json({ data: inserted }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (kind === 'signed_contract') {
      const contractId = normalizeThaiText(String(formData.get('contract_id') || ''));
      const actualSignedDate = normalizeThaiText(String(formData.get('actual_signed_date') || ''));
      const notes = normalizeThaiText(String(formData.get('notes') || '')) || null;

      if (!contractId) {
        throw new ContractApiError(400, 'CONTRACT_REQUIRED', 'กรุณาระบุสัญญา');
      }
      if (!parseIsoDate(actualSignedDate)) {
        throw new ContractApiError(400, 'SIGNED_DATE_REQUIRED', 'กรุณาระบุวันที่ลงนามจริงที่ถูกต้อง');
      }

      const { data: contract, error: cErr } = await actor.client
        .from('contractor_contracts')
        .select('id, contract_number, contractor_id, employer_id, status')
        .eq('id', contractId)
        .single();

      if (cErr || !contract) {
        throw new ContractApiError(404, 'CONTRACT_NOT_FOUND', 'ไม่พบข้อมูลสัญญา');
      }
      if (contract.status === 'cancelled') {
        throw new ContractApiError(400, 'CONTRACT_CANCELLED', 'ไม่สามารถอัปโหลดเอกสารลงนามให้สัญญาที่ถูกยกเลิกแล้ว');
      }

      // Never overwrite an existing signed document; always create a new immutable version!
      const { data: prevSigned } = await actor.client
        .from('contract_documents')
        .select('version_number')
        .eq('contract_id', contractId)
        .eq('doc_kind', 'signed_pdf')
        .order('version_number', { ascending: false })
        .limit(1);

      const nextVer = ((prevSigned?.[0]?.version_number as number) || 0) + 1;
      const storagePath = `signed/${sanitizeStorageSegment(contract.contract_number)}/${uniquePrefix}_signed_v${nextVer}_${safeName}`;
      await uploadPrivateContractFile(actor.client, storagePath, buffer, mimeType);
      uploadedPath = storagePath;

      const { data: docRow, error: docErr } = await actor.client
        .from('contract_documents')
        .insert({
          contract_id: contractId,
          doc_kind: 'signed_pdf',
          version_number: nextVer,
          file_name: file.name,
          storage_path: storagePath,
          mime_type: mimeType,
          file_size: buffer.length,
          sha256_hash: sha256,
          is_immutable: true,
          uploaded_by: actor.username,
          notes,
        })
        .select('*')
        .single();

      if (docErr) throw docErr;

      // Update contract status to signed & record actual signed date separately from created_at/contract_date
      const updatePayload: Record<string, unknown> = {
        actual_signed_date: actualSignedDate,
        signed_at: new Date().toISOString(),
        signed_uploaded_by: actor.username,
      };
      if (contract.status === 'pending_signature') {
        updatePayload.status = 'signed';
      }

      const { error: updErr } = await actor.client
        .from('contractor_contracts')
        .update(updatePayload)
        .eq('id', contractId);

      if (updErr) throw updErr;

      await actor.client.from('contract_activity_logs').insert({
        contract_id: contractId,
        contractor_id: contract.contractor_id,
        employer_id: contract.employer_id,
        action: 'SIGNED_DOCUMENT_UPLOADED',
        actor_username: actor.username,
        actor_role: actor.role,
        details: {
          version_number: nextVer,
          actual_signed_date: actualSignedDate,
          file_name: file.name,
          sha256_hash: sha256,
        },
      });

      uploadedPath = null;
      return Response.json({ data: docRow }, { headers: { 'Cache-Control': 'no-store' } });
    }

    throw new ContractApiError(400, 'UNSUPPORTED_UPLOAD_KIND', 'ประเภทการอัปโหลดไม่รองรับ');
  } catch (error) {
    if (actorClientRef && uploadedPath) {
      await removePrivateContractFiles(actorClientRef, [uploadedPath]);
    }
    return jsonErrorResponse(error);
  }
}
