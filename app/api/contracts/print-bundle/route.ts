import {
  ContractApiError,
  jsonErrorResponse,
  requireContractManager,
} from '@/lib/contracts/contractServerAuth';
import {
  bundleContractWithAttachments,
  type AttachmentBufferInput,
} from '@/lib/contracts/contractGenerator';
import { downloadPrivateContractFile } from '@/lib/contracts/contractStorage';
import { normalizeThaiText } from '@/lib/contracts/contractValidation';
import type {
  ContractAttachment,
  EmployerDocument,
  HiringCompanyDocument,
} from '@/types/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface PrintBundleRequest {
  contract_id: string;
  include_hiring_company?: boolean;
  include_employer?: boolean;
  include_project_attachments?: boolean;
}

export async function POST(request: Request) {
  try {
    const actor = await requireContractManager(request);
    const body = (await request.json()) as PrintBundleRequest;

    const contractId = normalizeThaiText(body.contract_id);
    if (!contractId) {
      throw new ContractApiError(400, 'CONTRACT_REQUIRED', 'กรุณาระบุสัญญาที่ต้องการพิมพ์');
    }

    const includeHiringCompany = body.include_hiring_company !== false;
    const includeEmployer = body.include_employer !== false;
    const includeProjectAttachments = body.include_project_attachments !== false;

    // 1. Load contract + immutable generated_pdf (NEVER modifies contract snapshot or files)
    const [contractRes, pdfDocRes, attachmentsRes] = await Promise.all([
      actor.client
        .from('contractor_contracts')
        .select('id, contract_number, employer_id, project_name')
        .eq('id', contractId)
        .single(),
      actor.client
        .from('contract_documents')
        .select('storage_path, file_name')
        .eq('contract_id', contractId)
        .eq('doc_kind', 'generated_pdf')
        .order('version_number', { ascending: false })
        .limit(1)
        .maybeSingle(),
      includeProjectAttachments
        ? actor.client
            .from('contract_attachments')
            .select('*')
            .eq('contract_id', contractId)
            .order('sort_order', { ascending: true })
        : Promise.resolve({ data: [] as ContractAttachment[], error: null }),
    ]);

    if (contractRes.error || !contractRes.data) {
      throw new ContractApiError(404, 'CONTRACT_NOT_FOUND', 'ไม่พบข้อมูลสัญญา');
    }
    if (pdfDocRes.error || !pdfDocRes.data?.storage_path) {
      throw new ContractApiError(404, 'CONTRACT_PDF_NOT_FOUND', 'ไม่พบไฟล์ PDF ต้นฉบับของสัญญานี้');
    }

    const contractPdfBuffer = await downloadPrivateContractFile(
      actor.client,
      pdfDocRes.data.storage_path
    );

    // 2. Load current Hiring Company docs (optional, graceful if table not migrated yet)
    let hiringCompanyDocs: HiringCompanyDocument[] = [];
    if (includeHiringCompany) {
      const hcRes = await actor.client
        .from('hiring_company_documents')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (!hcRes.error && hcRes.data) {
        hiringCompanyDocs = hcRes.data as HiringCompanyDocument[];
      }
    }

    // 3. Load current Employer docs for this contract's employer (optional)
    let employerDocs: EmployerDocument[] = [];
    if (includeEmployer && contractRes.data.employer_id) {
      const empDocsRes = await actor.client
        .from('employer_documents')
        .select('*')
        .eq('employer_id', contractRes.data.employer_id)
        .order('created_at', { ascending: true });
      if (!empDocsRes.error && empDocsRes.data) {
        employerDocs = empDocsRes.data as EmployerDocument[];
      }
    }

    // 4. Filter project attachments (exclude old hiring_company/employer snapshots so we don't duplicate)
    const projectAttachments = ((attachmentsRes.data || []) as ContractAttachment[]).filter((a) => {
      const kind = a.document_snapshot?.source_kind;
      if (kind === 'hiring_company' || kind === 'employer') return false;
      return Boolean(a.document_snapshot?.storage_path);
    });

    // 5. Download all attachment buffers in clean print order:
    //    Hiring Company -> Employer -> Project & Deeds
    const attachmentBuffers: AttachmentBufferInput[] = [];

    for (const hc of hiringCompanyDocs) {
      const buf = await downloadPrivateContractFile(actor.client, hc.storage_path);
      attachmentBuffers.push({
        title: `เอกสารผู้ว่าจ้าง: ${hc.title}`,
        category: hc.doc_type,
        deedNumber: null,
        mimeType: hc.mime_type,
        buffer: buf,
      });
    }

    for (const ed of employerDocs) {
      const buf = await downloadPrivateContractFile(actor.client, ed.storage_path);
      attachmentBuffers.push({
        title: `เอกสารนายจ้าง: ${ed.title}`,
        category: ed.doc_type,
        deedNumber: null,
        mimeType: ed.mime_type,
        buffer: buf,
      });
    }

    for (const pa of projectAttachments) {
      const snap = pa.document_snapshot;
      const buf = await downloadPrivateContractFile(actor.client, snap.storage_path);
      attachmentBuffers.push({
        title: snap.title,
        category: snap.category,
        deedNumber: snap.deed_number || null,
        mimeType: snap.mime_type,
        buffer: buf,
      });
    }

    // If there are NO attachments at all, return the contract PDF cleanly so user can always print!
    let finalBuffer: Buffer = contractPdfBuffer;
    let totalPages = 3;

    if (attachmentBuffers.length > 0) {
      const bundled = await bundleContractWithAttachments(contractPdfBuffer, attachmentBuffers);
      finalBuffer = bundled.buffer;
      totalPages = bundled.totalPages;
    }

    return new Response(new Uint8Array(finalBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${encodeURIComponent(contractRes.data.contract_number)}_print_bundle.pdf"`,
        'Cache-Control': 'no-store',
        'X-Bundled-Attachments-Count': String(attachmentBuffers.length),
        'X-Total-Pages': String(totalPages),
      },
    });
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
