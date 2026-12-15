import {
  ContractApiError,
  jsonErrorResponse,
  requireContractManager,
} from '@/lib/contracts/contractServerAuth';
import {
  buildContractTemplateVariables,
  formatEmployerAddress,
  formatEmployerDisplayName,
  formatDeedNumbers,
  normalizeThaiText,
  validateContractDraftPayload,
} from '@/lib/contracts/contractValidation';
import {
  calculateInclusiveDurationDays,
  formatThaiContractDate,
} from '@/lib/contracts/contractDateUtils';
import {
  bundleContractWithAttachments,
  generateContractDocx,
  generateContractPdf,
  type AttachmentBufferInput,
} from '@/lib/contracts/contractGenerator';
import {
  getMasterDocxTemplateBuffer,
  LOCKED_HIRING_COMPANY,
  MASTER_TEMPLATE_KEY,
  MASTER_TEMPLATE_VERSION,
} from '@/lib/contracts/contractTemplate';
import {
  downloadPrivateContractFile,
  removePrivateContractFiles,
  sanitizeStorageSegment,
  uploadPrivateContractFile,
} from '@/lib/contracts/contractStorage';
import type {
  ContractAttachmentSnapshot,
  ContractorEmployer,
  ContractDraftPayload,
  ContractSnapshotData,
  EmployerDocument,
  HiringCompanyDocument,
  ProjectContractDocument,
  ProjectContractProfile,
  ProjectLandDeed,
  WorkType,
} from '@/types/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface IssueContractRequestBody extends ContractDraftPayload {
  idempotency_key: string;
  draft_id?: string | null;
}

export async function POST(request: Request) {
  let uploadedPaths: string[] = [];
  let lockedDraftId: string | null = null;
  let actorClientRef: Awaited<ReturnType<typeof requireContractManager>>['client'] | null = null;

  try {
    const actor = await requireContractManager(request);
    actorClientRef = actor.client;
    const body = (await request.json()) as IssueContractRequestBody;

    const idempotencyKey = normalizeThaiText(body.idempotency_key);
    if (!idempotencyKey || idempotencyKey.length < 8) {
      throw new ContractApiError(400, 'INVALID_IDEMPOTENCY_KEY', 'ไม่พบรหัสอ้างอิงป้องกันการสร้างซ้ำ');
    }

    // 1. Fast idempotency hit check before generating any files
    const { data: existingContract } = await actor.client
      .from('contractor_contracts')
      .select('id, contract_number, contractor_id')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existingContract) {
      return Response.json(
        {
          data: {
            contract_id: existingContract.id,
            contract_number: existingContract.contract_number,
            contractor_id: existingContract.contractor_id,
            idempotent_hit: true,
          },
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // 2. Strict server-side payload validation
    const check = validateContractDraftPayload(body, { requireDeeds: false });
    if (!check.valid) {
      const firstErr = Object.values(check.errors)[0] || 'ข้อมูลไม่ครบถ้วน';
      throw new ContractApiError(400, 'VALIDATION_ERROR', firstErr);
    }

    const computedDays = calculateInclusiveDurationDays(body.start_date, body.end_date);
    if (!computedDays || computedDays < 1) {
      throw new ContractApiError(400, 'INVALID_DATES', 'ช่วงวันที่เริ่มงานและวันสิ้นสุดงานไม่ถูกต้อง');
    }

    // 3. Lock draft if provided to prevent concurrent double submission
    if (body.draft_id) {
      const { data: lockRow, error: lockErr } = await actor.client
        .from('contract_drafts')
        .update({ status: 'finalizing', updated_at: new Date().toISOString() })
        .eq('id', body.draft_id)
        .in('status', ['draft'])
        .select('id')
        .maybeSingle();

      if (lockErr) {
        throw new ContractApiError(500, 'DRAFT_LOCK_ERROR', lockErr.message);
      }
      if (!lockRow) {
        throw new ContractApiError(
          409,
          'DRAFT_ALREADY_PROCESSING',
          'ฉบับร่างนี้กำลังดำเนินการสร้างสัญญาอยู่หรือออกสัญญาไปแล้ว กรุณารอสักครู่แล้วตรวจสอบรายการสัญญา'
        );
      }
      lockedDraftId = lockRow.id;
    }

    // 4. Load authoritative records from DB (strictly scoped to selected project & employer!)
    const selectedEmpDocIds = Array.isArray(body.selected_employer_document_ids)
      ? body.selected_employer_document_ids.filter(Boolean)
      : [];
    const selectedCompanyDocIds = Array.isArray(body.selected_hiring_company_document_ids)
      ? body.selected_hiring_company_document_ids.filter(Boolean)
      : [];

    const [empRes, wtRes, profRes, deedsRes, docsRes, empDocsRes, companyDocsRes] = await Promise.all([
      actor.client.from('contractor_employers').select('*').eq('id', body.employer_id).single(),
      actor.client.from('contractor_work_types').select('*').eq('id', body.work_type_id).single(),
      actor.client
        .from('project_contract_profiles')
        .select('*')
        .eq('project_name', body.project_name)
        .maybeSingle(),
      body.selected_deed_ids?.length
        ? actor.client
            .from('project_land_deeds')
            .select('*')
            .eq('project_name', body.project_name)
            .in('id', body.selected_deed_ids)
        : Promise.resolve({ data: [] as ProjectLandDeed[], error: null }),
      body.selected_document_ids?.length
        ? actor.client
            .from('project_contract_documents')
            .select('*')
            .eq('project_name', body.project_name)
            .in('id', body.selected_document_ids)
        : Promise.resolve({ data: [] as ProjectContractDocument[], error: null }),
      selectedEmpDocIds.length > 0
        ? actor.client
            .from('employer_documents')
            .select('*')
            .eq('employer_id', body.employer_id)
            .in('id', selectedEmpDocIds)
        : Promise.resolve({ data: [] as EmployerDocument[], error: null }),
      selectedCompanyDocIds.length > 0
        ? actor.client
            .from('hiring_company_documents')
            .select('*')
            .eq('is_active', true)
            .in('id', selectedCompanyDocIds)
        : Promise.resolve({ data: [] as HiringCompanyDocument[], error: null }),
    ]);

    if (empRes.error || !empRes.data) {
      throw new ContractApiError(404, 'EMPLOYER_NOT_FOUND', 'ไม่พบข้อมูลนายจ้าง');
    }
    if (wtRes.error || !wtRes.data) {
      throw new ContractApiError(404, 'WORK_TYPE_NOT_FOUND', 'ไม่พบข้อมูลประเภทงาน');
    }
    if (profRes.error || !profRes.data) {
      throw new ContractApiError(
        400,
        'PROJECT_PROFILE_REQUIRED',
        'กรุณาตั้งค่าข้อมูลที่ตั้งโครงการสำหรับทำสัญญาก่อนยืนยัน'
      );
    }

    const employer = empRes.data as ContractorEmployer;
    const workType = wtRes.data as WorkType;
    const projectProfile = profRes.data as ProjectContractProfile;

    // Cross-project contamination guard: reject if any selected deed/doc wasn't in this project
    const deedMap = new Map((deedsRes.data || []).map((d: ProjectLandDeed) => [d.id, d]));
    const orderedDeeds = (body.selected_deed_ids || [])
      .map((id) => deedMap.get(id))
      .filter((d): d is ProjectLandDeed => Boolean(d));
    if (orderedDeeds.length !== (body.selected_deed_ids || []).length) {
      throw new ContractApiError(
        400,
        'CROSS_PROJECT_DEED_REJECTED',
        'พบเลขโฉนดที่ไม่ตรงกับโครงการที่เลือก กรุณาเลือกโฉนดใหม่อีกครั้ง'
      );
    }

    const docMap = new Map((docsRes.data || []).map((d: ProjectContractDocument) => [d.id, d]));
    const orderedDocs = (body.selected_document_ids || [])
      .map((id) => docMap.get(id))
      .filter((d): d is ProjectContractDocument => Boolean(d));
    if (orderedDocs.length !== (body.selected_document_ids || []).length) {
      throw new ContractApiError(
        400,
        'CROSS_PROJECT_DOCUMENT_REJECTED',
        'พบเอกสารแนบที่ไม่ตรงกับโครงการที่เลือก กรุณาเลือกเอกสารแนบใหม่อีกครั้ง'
      );
    }

    // 5. Build variables & generate DOCX + PDF (+ Bundled PDF with attachments)
    const vars = buildContractTemplateVariables({
      employer,
      workType,
      projectProfile,
      deeds: orderedDeeds,
      contractDate: body.contract_date,
      contractLocation: body.contract_location,
      startDate: body.start_date,
      endDate: body.end_date,
      durationDays: computedDays,
    });

    const { sha256: templateSha256 } = getMasterDocxTemplateBuffer();
    const docxResult = generateContractDocx(vars);
    const pdfResult = await generateContractPdf(vars);

    // Download attachments and bundle PDF if any documents selected:
    // Order: 1) Hiring Company Docs -> 2) Employer Docs -> 3) Project & Deed Docs
    const attachmentSnapshots: ContractAttachmentSnapshot[] = [];
    const attachmentBuffers: AttachmentBufferInput[] = [];
    let attachSort = 1;

    const companyDocMap = new Map(
      ((companyDocsRes.data || []) as HiringCompanyDocument[]).map((d) => [d.id, d])
    );
    const orderedCompanyDocs = selectedCompanyDocIds
      .map((id) => companyDocMap.get(id))
      .filter((d): d is HiringCompanyDocument => Boolean(d));

    for (const cd of orderedCompanyDocs) {
      attachmentSnapshots.push({
        source_kind: 'hiring_company',
        project_document_id: null,
        hiring_company_document_id: cd.id,
        land_deed_id: null,
        deed_number: null,
        category: cd.doc_type,
        title: `เอกสารผู้ว่าจ้าง: ${cd.title}`,
        file_name: cd.file_name,
        version_number: 1,
        storage_path: cd.storage_path,
        mime_type: cd.mime_type,
        file_size: cd.file_size,
        sha256_hash: null,
        sort_order: attachSort++,
      });
      const buf = await downloadPrivateContractFile(actor.client, cd.storage_path);
      attachmentBuffers.push({
        title: `เอกสารผู้ว่าจ้าง: ${cd.title}`,
        category: cd.doc_type,
        deedNumber: null,
        mimeType: cd.mime_type,
        buffer: buf,
      });
    }

    const empDocMap = new Map(
      ((empDocsRes.data || []) as EmployerDocument[]).map((d) => [d.id, d])
    );
    const orderedEmpDocs = selectedEmpDocIds
      .map((id) => empDocMap.get(id))
      .filter((d): d is EmployerDocument => Boolean(d));
    if (orderedEmpDocs.length !== selectedEmpDocIds.length) {
      throw new ContractApiError(
        400,
        'CROSS_EMPLOYER_DOCUMENT_REJECTED',
        'พบเอกสารนายจ้างที่ไม่ตรงกับนายจ้างที่เลือก กรุณาตรวจสอบรายการเอกสารใหม่อีกครั้ง'
      );
    }

    for (const ed of orderedEmpDocs) {
      attachmentSnapshots.push({
        source_kind: 'employer',
        project_document_id: null,
        employer_document_id: ed.id,
        land_deed_id: null,
        deed_number: null,
        category: ed.doc_type,
        title: `เอกสารนายจ้าง: ${ed.title}`,
        file_name: ed.file_name,
        version_number: 1,
        storage_path: ed.storage_path,
        mime_type: ed.mime_type,
        file_size: ed.file_size,
        sha256_hash: null,
        sort_order: attachSort++,
      });
      const buf = await downloadPrivateContractFile(actor.client, ed.storage_path);
      attachmentBuffers.push({
        title: `เอกสารนายจ้าง: ${ed.title}`,
        category: ed.doc_type,
        deedNumber: null,
        mimeType: ed.mime_type,
        buffer: buf,
      });
    }

    for (let i = 0; i < orderedDocs.length; i++) {
      const d = orderedDocs[i];
      const deed = d.land_deed_id ? deedMap.get(d.land_deed_id) : null;
      attachmentSnapshots.push({
        source_kind: 'project',
        project_document_id: d.id,
        land_deed_id: d.land_deed_id,
        deed_number: deed?.deed_number || null,
        category: d.category,
        title: d.title,
        file_name: d.file_name,
        version_number: d.version_number,
        storage_path: d.storage_path,
        mime_type: d.mime_type,
        file_size: d.file_size,
        sha256_hash: d.sha256_hash,
        sort_order: attachSort++,
      });
      const buf = await downloadPrivateContractFile(actor.client, d.storage_path);
      attachmentBuffers.push({
        title: d.title,
        category: d.category,
        deedNumber: deed?.deed_number || null,
        mimeType: d.mime_type,
        buffer: buf,
      });
    }

    const bundledResult =
      attachmentBuffers.length > 0
        ? await bundleContractWithAttachments(pdfResult.buffer, attachmentBuffers)
        : null;

    // 6. Upload generated documents to Private Storage Bucket
    const contractBeYear = formatThaiContractDate(body.contract_date).beYear;
    const safeKey = sanitizeStorageSegment(idempotencyKey);
    const folder = `contracts/${contractBeYear}/${safeKey}`;

    const docxStoragePath = `${folder}/contract-v1.docx`;
    const pdfStoragePath = `${folder}/contract-v1.pdf`;
    const bundledStoragePath = bundledResult ? `${folder}/contract-bundled-v1.pdf` : null;

    await uploadPrivateContractFile(
      actor.client,
      docxStoragePath,
      docxResult.buffer,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    uploadedPaths.push(docxStoragePath);

    await uploadPrivateContractFile(
      actor.client,
      pdfStoragePath,
      pdfResult.buffer,
      'application/pdf'
    );
    uploadedPaths.push(pdfStoragePath);

    if (bundledResult && bundledStoragePath) {
      await uploadPrivateContractFile(
        actor.client,
        bundledStoragePath,
        bundledResult.buffer,
        'application/pdf'
      );
      uploadedPaths.push(bundledStoragePath);
    }

    // 7. Build complete immutable Snapshot (Section 17)
    const employerNames = formatEmployerDisplayName(employer);
    const issuedAtIso = new Date().toISOString();
    const snapshot: ContractSnapshotData = {
      hiring_company: { ...LOCKED_HIRING_COMPANY },
      worker: {
        contractor_id: body.contractor_id ?? null,
        name: normalizeThaiText(body.worker_name),
        phone: normalizeThaiText(body.worker_phone),
        notes: body.worker_notes ? normalizeThaiText(body.worker_notes) : null,
      },
      employer: {
        employer_id: employer.id,
        prefix: employer.prefix,
        first_name: employer.first_name,
        last_name: employer.last_name,
        full_name: employerNames.fullName,
        phone: employer.phone,
        formatted_address: formatEmployerAddress(employer),
        house_no: employer.house_no,
        moo: employer.moo,
        village: employer.village,
        soi: employer.soi,
        road: employer.road,
        subdistrict: employer.subdistrict,
        district: employer.district,
        province: employer.province,
        postal_code: employer.postal_code,
      },
      work_type: {
        work_type_id: workType.id,
        display_name: workType.display_name,
        contract_work_name: workType.contract_work_name,
        contract_title: workType.contract_title,
      },
      project: {
        project_name: projectProfile.project_name,
        contract_project_name: projectProfile.contract_project_name,
        plot_ids: body.plot_ids || [],
        address_no: projectProfile.address_no,
        moo: projectProfile.moo,
        subdistrict: projectProfile.subdistrict,
        district: projectProfile.district,
        province: projectProfile.province,
        postal_code: projectProfile.postal_code,
        deed_ids: orderedDeeds.map((d) => d.id),
        deed_numbers: orderedDeeds.map((d) => d.deed_number),
        formatted_deed_numbers: formatDeedNumbers(orderedDeeds),
      },
      terms: {
        contract_date: body.contract_date,
        contract_location: normalizeThaiText(body.contract_location),
        start_date: body.start_date,
        end_date: body.end_date,
        duration_days: computedDays,
      },
      template_variables: vars,
      attachments: attachmentSnapshots,
      template_meta: {
        template_key: MASTER_TEMPLATE_KEY,
        template_version: MASTER_TEMPLATE_VERSION,
        template_sha256: templateSha256,
      },
      generated_files: {
        docx_path: docxStoragePath,
        docx_sha256: docxResult.sha256,
        pdf_path: pdfStoragePath,
        pdf_sha256: pdfResult.sha256,
        ...(bundledResult && bundledStoragePath
          ? { bundled_pdf_path: bundledStoragePath, bundled_pdf_sha256: bundledResult.sha256 }
          : {}),
      },
      issued_by: actor.username,
      issued_at: issuedAtIso,
    };

    const documentRecords = [
      {
        doc_kind: 'generated_docx',
        version_number: 1,
        file_name: `${vars.contract_title}_${normalizeThaiText(body.worker_name)}.docx`,
        storage_path: docxStoragePath,
        mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        file_size: docxResult.buffer.length,
        sha256_hash: docxResult.sha256,
      },
      {
        doc_kind: 'generated_pdf',
        version_number: 1,
        file_name: `${vars.contract_title}_${normalizeThaiText(body.worker_name)}.pdf`,
        storage_path: pdfStoragePath,
        mime_type: 'application/pdf',
        file_size: pdfResult.buffer.length,
        sha256_hash: pdfResult.sha256,
      },
      ...(bundledResult && bundledStoragePath
        ? [
            {
              doc_kind: 'bundled_pdf',
              version_number: 1,
              file_name: `${vars.contract_title}_${normalizeThaiText(body.worker_name)}_พร้อมเอกสารแนบ.pdf`,
              storage_path: bundledStoragePath,
              mime_type: 'application/pdf',
              file_size: bundledResult.buffer.length,
              sha256_hash: bundledResult.sha256,
            },
          ]
        : []),
    ];

    // 8. Execute Atomic DB Transaction RPC (creates/activates contractor + issues contract)
    const { data: rpcResult, error: rpcError } = await actor.client.rpc(
      'finalize_contractor_contract',
      {
        p_flow_type: body.flow_type,
        p_idempotency_key: idempotencyKey,
        p_draft_id: body.draft_id || null,
        p_contractor_id: body.flow_type === 'new_contractor' ? null : body.contractor_id ?? null,
        p_worker_name: normalizeThaiText(body.worker_name),
        p_worker_phone: normalizeThaiText(body.worker_phone),
        p_worker_notes: body.worker_notes ? normalizeThaiText(body.worker_notes) : null,
        p_employer_id: employer.id,
        p_project_name: projectProfile.project_name,
        p_plot_ids: body.plot_ids || [],
        p_work_type_id: workType.id,
        p_contract_date: body.contract_date,
        p_contract_location: normalizeThaiText(body.contract_location),
        p_start_date: body.start_date,
        p_end_date: body.end_date,
        p_duration_days: computedDays,
        p_be_year: contractBeYear,
        p_parent_contract_id: body.parent_contract_id || null,
        p_snapshot_data: snapshot,
        p_documents: documentRecords,
        p_attachments: attachmentSnapshots,
        p_actor_username: actor.username,
      }
    );

    if (rpcError || !rpcResult) {
      throw new ContractApiError(
        500,
        'FINALIZE_RPC_FAILED',
        rpcError?.message || 'บันทึกสัญญาลงฐานข้อมูลไม่สำเร็จ'
      );
    }

    // Success! Do not clean up uploaded files
    uploadedPaths = [];
    lockedDraftId = null;

    return Response.json(
      {
        data: {
          ...rpcResult,
          docx_path: docxStoragePath,
          pdf_path: pdfStoragePath,
          bundled_pdf_path: bundledStoragePath,
          warnings: pdfResult.warnings,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    // COMPENSATION ROLLBACK:
    // If Storage succeeded but DB RPC failed, delete orphaned Storage files and unlock draft so user can retry cleanly!
    if (actorClientRef && uploadedPaths.length > 0) {
      await removePrivateContractFiles(actorClientRef, uploadedPaths);
    }
    if (actorClientRef && lockedDraftId) {
      await actorClientRef
        .from('contract_drafts')
        .update({ status: 'draft', updated_at: new Date().toISOString() })
        .eq('id', lockedDraftId)
        .eq('status', 'finalizing');
    }
    return jsonErrorResponse(error);
  }
}
