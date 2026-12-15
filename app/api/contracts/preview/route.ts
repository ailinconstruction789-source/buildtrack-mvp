import {
  ContractApiError,
  jsonErrorResponse,
  requireContractManager,
} from '@/lib/contracts/contractServerAuth';
import {
  buildContractTemplateVariables,
  validateContractDraftPayload,
} from '@/lib/contracts/contractValidation';
import { generateContractPdf } from '@/lib/contracts/contractGenerator';
import type {
  ContractorEmployer,
  ContractDraftPayload,
  ProjectContractProfile,
  ProjectLandDeed,
  WorkType,
} from '@/types/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const actor = await requireContractManager(request);
    const body = (await request.json()) as Partial<ContractDraftPayload>;

    const check = validateContractDraftPayload(body, { requireDeeds: false });
    if (!check.valid) {
      const firstErr = Object.values(check.errors)[0] || 'ข้อมูลสัญญาไม่ครบถ้วน';
      throw new ContractApiError(400, 'VALIDATION_ERROR', firstErr);
    }

    const [empRes, wtRes, profRes, deedsRes] = await Promise.all([
      actor.client
        .from('contractor_employers')
        .select('*')
        .eq('id', body.employer_id!)
        .single(),
      actor.client
        .from('contractor_work_types')
        .select('*')
        .eq('id', body.work_type_id!)
        .single(),
      actor.client
        .from('project_contract_profiles')
        .select('*')
        .eq('project_name', body.project_name!)
        .maybeSingle(),
      body.selected_deed_ids && body.selected_deed_ids.length > 0
        ? actor.client
            .from('project_land_deeds')
            .select('*')
            .eq('project_name', body.project_name!)
            .in('id', body.selected_deed_ids)
        : Promise.resolve({ data: [] as ProjectLandDeed[], error: null }),
    ]);

    if (empRes.error || !empRes.data) {
      throw new ContractApiError(404, 'EMPLOYER_NOT_FOUND', 'ไม่พบข้อมูลนายจ้างที่เลือก');
    }
    if (wtRes.error || !wtRes.data) {
      throw new ContractApiError(404, 'WORK_TYPE_NOT_FOUND', 'ไม่พบข้อมูลประเภทงานที่เลือก');
    }
    if (profRes.error || !profRes.data) {
      throw new ContractApiError(
        400,
        'PROJECT_PROFILE_REQUIRED',
        'โครงการนี้ยังไม่ได้ตั้งค่าข้อมูลที่ตั้งสำหรับทำสัญญา กรุณากรอกข้อมูลโครงการก่อน'
      );
    }
    if (deedsRes.error) {
      throw new ContractApiError(500, 'DEED_LOAD_ERROR', deedsRes.error.message);
    }

    // Preserve requested deed order & ensure all deeds belong strictly to selected project
    const deedMap = new Map((deedsRes.data || []).map((d: ProjectLandDeed) => [d.id, d]));
    const orderedDeeds: ProjectLandDeed[] = (body.selected_deed_ids || [])
      .map((id) => deedMap.get(id))
      .filter((d): d is ProjectLandDeed => Boolean(d));

    const vars = buildContractTemplateVariables({
      employer: empRes.data as ContractorEmployer,
      workType: wtRes.data as WorkType,
      projectProfile: profRes.data as ProjectContractProfile,
      deeds: orderedDeeds,
      contractDate: body.contract_date!,
      contractLocation: body.contract_location!,
      startDate: body.start_date!,
      endDate: body.end_date!,
      durationDays: Number(body.duration_days!),
    });

    const pdfResult = await generateContractPdf(vars);

    return Response.json(
      {
        data: {
          pdfBase64: pdfResult.buffer.toString('base64'),
          pageCount: pdfResult.pageCount,
          sha256: pdfResult.sha256,
          warnings: pdfResult.warnings,
          variables: vars,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return jsonErrorResponse(error);
  }
}
