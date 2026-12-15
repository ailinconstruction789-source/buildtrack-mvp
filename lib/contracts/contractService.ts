import { supabase } from '@/lib/supabase';
import type {
  ContractActivityLog,
  ContractAttachment,
  ContractDocument,
  ContractDraft,
  ContractDraftPayload,
  ContractLayoutWarning,
  ContractorContract,
  ContractorEmployer,
  ContractorEmployerHistory,
  ContractorRecord,
  ContractTemplateVariables,
  EmployerDocument,
  EmployerDocumentType,
  HiringCompanyDocument,
  HiringCompanyDocumentType,
  ProjectContractDocument,
  ProjectContractProfile,
  ProjectDocumentCategory,
  ProjectLandDeed,
  WorkType,
  WorkTypeGroup,
  WorkTypeMapping,
} from '@/types/contracts';
import {
  buildContractTitle,
  normalizeContractTitle,
  normalizeContractWorkName,
  normalizeThaiText,
} from './contractValidation';

async function getBearerHeaders(): Promise<Record<string, string>> {
  const { data, error } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (error || !token) {
    throw new Error('เซสชันการเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
  }
  return { Authorization: `Bearer ${token}` };
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || `เกิดข้อผิดพลาด (${res.status})`;
    throw new Error(msg);
  }
  return json.data as T;
}

export interface ContractHubData {
  contractors: ContractorRecord[];
  employers: ContractorEmployer[];
  employerDocuments: EmployerDocument[];
  hiringCompanyDocuments: HiringCompanyDocument[];
  employerHistory: ContractorEmployerHistory[];
  workTypeGroups: WorkTypeGroup[];
  workTypes: WorkType[];
  workTypeMappings: WorkTypeMapping[];
  projectProfiles: ProjectContractProfile[];
  landDeeds: ProjectLandDeed[];
  projectDocuments: ProjectContractDocument[];
  drafts: ContractDraft[];
  contracts: ContractorContract[];
  contractDocuments: ContractDocument[];
  contractAttachments: ContractAttachment[];
  activityLogs: ContractActivityLog[];
}

export async function fetchContractHubData(): Promise<ContractHubData> {
  const [
    contractorsRes,
    employersRes,
    empDocsRes,
    hiringDocsRes,
    empHistRes,
    groupsRes,
    workTypesRes,
    mappingsRes,
    profilesRes,
    deedsRes,
    projDocsRes,
    draftsRes,
    contractsRes,
    contractDocsRes,
    contractAttsRes,
    logsRes,
  ] = await Promise.all([
    supabase.from('contractors').select('*').order('created_at', { ascending: false }),
    supabase.from('contractor_employers').select('*').order('created_at', { ascending: false }),
    supabase.from('employer_documents').select('*').order('created_at', { ascending: false }),
    supabase
      .from('hiring_company_documents')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false }),
    supabase.from('contractor_employer_history').select('*').order('effective_from', { ascending: false }),
    supabase.from('contractor_work_type_groups').select('*').order('sort_order', { ascending: true }),
    supabase.from('contractor_work_types').select('*').order('sort_order', { ascending: true }),
    supabase.from('contractor_work_type_mappings').select('*'),
    supabase.from('project_contract_profiles').select('*').order('project_name', { ascending: true }),
    supabase.from('project_land_deeds').select('*').order('deed_number', { ascending: true }),
    supabase.from('project_contract_documents').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: false }),
    supabase.from('contract_drafts').select('*').in('status', ['draft', 'finalizing']).order('updated_at', { ascending: false }),
    supabase.from('contractor_contracts').select('*').order('issued_at', { ascending: false }),
    supabase.from('contract_documents').select('*').order('version_number', { ascending: false }),
    supabase.from('contract_attachments').select('*').order('sort_order', { ascending: true }),
    supabase.from('contract_activity_logs').select('*').order('created_at', { ascending: false }).limit(200),
  ]);

  // Gracefully ignore missing hiring_company_documents table before the user runs its additive SQL migration
  const hiringDocsMissing =
    hiringDocsRes.error &&
    (hiringDocsRes.error.code === '42P01' ||
      hiringDocsRes.error.code === 'PGRST205' ||
      /hiring_company_documents/i.test(hiringDocsRes.error.message || ''));

  const firstError = [
    contractorsRes.error,
    employersRes.error,
    empDocsRes.error,
    hiringDocsMissing ? null : hiringDocsRes.error,
    empHistRes.error,
    groupsRes.error,
    workTypesRes.error,
    mappingsRes.error,
    profilesRes.error,
    deedsRes.error,
    projDocsRes.error,
    draftsRes.error,
    contractsRes.error,
    contractDocsRes.error,
    contractAttsRes.error,
    logsRes.error,
  ].find(Boolean);

  if (firstError) {
    throw new Error(firstError.message || 'ไม่สามารถโหลดข้อมูลระบบจัดการช่างและสัญญาได้');
  }

  return {
    contractors: (contractorsRes.data || []) as ContractorRecord[],
    employers: (employersRes.data || []) as ContractorEmployer[],
    employerDocuments: (empDocsRes.data || []) as EmployerDocument[],
    hiringCompanyDocuments: hiringDocsMissing
      ? []
      : ((hiringDocsRes.data || []) as HiringCompanyDocument[]),
    employerHistory: (empHistRes.data || []) as ContractorEmployerHistory[],
    workTypeGroups: (groupsRes.data || []) as WorkTypeGroup[],
    workTypes: (workTypesRes.data || []) as WorkType[],
    workTypeMappings: (mappingsRes.data || []) as WorkTypeMapping[],
    projectProfiles: (profilesRes.data || []) as ProjectContractProfile[],
    landDeeds: (deedsRes.data || []) as ProjectLandDeed[],
    projectDocuments: (projDocsRes.data || []) as ProjectContractDocument[],
    drafts: (draftsRes.data || []) as ContractDraft[],
    contracts: (contractsRes.data || []) as ContractorContract[],
    contractDocuments: (contractDocsRes.data || []) as ContractDocument[],
    contractAttachments: (contractAttsRes.data || []) as ContractAttachment[],
    activityLogs: (logsRes.data || []) as ContractActivityLog[],
  };
}

// ==============================================================================
// CONTRACTOR OPERATIONS (Update / Soft Deactivate / Sync Name)
// ==============================================================================

export async function updateContractorRecord(
  id: number,
  patch: {
    name: string;
    phone: string;
    primary_work_type_id?: string | null;
    current_employer_id?: string | null;
    notes?: string | null;
    syncAssignmentName?: boolean;
    previousName?: string;
    employerChangeReason?: string;
    actorUsername?: string;
    actorRole?: string;
  }
): Promise<ContractorRecord> {
  const cleanName = normalizeThaiText(patch.name);
  const cleanPhone = normalizeThaiText(patch.phone);

  const { data: beforeRow } = await supabase
    .from('contractors')
    .select('current_employer_id, name')
    .eq('id', id)
    .single();

  const { data, error } = await supabase
    .from('contractors')
    .update({
      name: cleanName,
      phone: cleanPhone || null,
      primary_work_type_id: patch.primary_work_type_id ?? undefined,
      current_employer_id: patch.current_employer_id ?? undefined,
      notes: patch.notes ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(error.message);

  // Track employer history when employer changes (never mutates past contract snapshots)
  if (
    patch.current_employer_id !== undefined &&
    beforeRow &&
    beforeRow.current_employer_id !== patch.current_employer_id
  ) {
    await supabase
      .from('contractor_employer_history')
      .update({ effective_to: new Date().toISOString() })
      .eq('contractor_id', id)
      .is('effective_to', null);

    if (patch.current_employer_id) {
      await supabase.from('contractor_employer_history').insert({
        contractor_id: id,
        employer_id: patch.current_employer_id,
        effective_from: new Date().toISOString(),
        change_reason: patch.employerChangeReason || 'เปลี่ยนนายจ้างจากหน้าจัดการช่าง',
        changed_by: patch.actorUsername || 'system',
      });
    }
  }

  // Optionally sync plot_task_assignments when worker name/phone changes so legacy views stay aligned
  if (patch.syncAssignmentName && patch.previousName && patch.previousName !== cleanName) {
    await supabase
      .from('plot_task_assignments')
      .update({
        contractor_name: cleanName,
        contractor_phone: cleanPhone || null,
        contractor_id: id,
      })
      .eq('contractor_name', patch.previousName);
  }

  if (patch.actorUsername) {
    await supabase.from('contract_activity_logs').insert({
      contractor_id: id,
      action: 'CONTRACTOR_UPDATED',
      actor_username: patch.actorUsername,
      actor_role: patch.actorRole || 'Admin',
      details: { previous_name: beforeRow?.name || null, new_name: cleanName },
    });
  }

  return data as ContractorRecord;
}

export async function toggleContractorActiveStatus(
  id: number,
  active: boolean,
  actorUsername: string,
  actorRole: string
): Promise<void> {
  const { error } = await supabase
    .from('contractors')
    .update({
      status: active ? 'active' : 'inactive',
      deactivated_at: active ? null : new Date().toISOString(),
      deactivated_by: active ? null : actorUsername,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);

  if (error) throw new Error(error.message);

  await supabase.from('contract_activity_logs').insert({
    contractor_id: id,
    action: active ? 'CONTRACTOR_REACTIVATED' : 'CONTRACTOR_DEACTIVATED',
    actor_username: actorUsername,
    actor_role: actorRole,
    details: { status: active ? 'active' : 'inactive' },
  });
}

// ==============================================================================
// EMPLOYER OPERATIONS
// ==============================================================================

export async function saveEmployerRecord(
  input: Omit<ContractorEmployer, 'id' | 'created_at' | 'updated_at'>,
  existingId?: string | null
): Promise<ContractorEmployer> {
  const payload = {
    prefix: normalizeThaiText(input.prefix),
    first_name: normalizeThaiText(input.first_name),
    last_name: normalizeThaiText(input.last_name),
    phone: normalizeThaiText(input.phone) || null,
    house_no: normalizeThaiText(input.house_no),
    moo: normalizeThaiText(input.moo) || null,
    village: normalizeThaiText(input.village) || null,
    soi: normalizeThaiText(input.soi) || null,
    road: normalizeThaiText(input.road) || null,
    subdistrict: normalizeThaiText(input.subdistrict),
    district: normalizeThaiText(input.district),
    province: normalizeThaiText(input.province),
    postal_code: normalizeThaiText(input.postal_code) || null,
    notes: normalizeThaiText(input.notes) || null,
    is_active: input.is_active ?? true,
    updated_at: new Date().toISOString(),
  };

  if (existingId) {
    const { data, error } = await supabase
      .from('contractor_employers')
      .update(payload)
      .eq('id', existingId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as ContractorEmployer;
  }

  const { data, error } = await supabase
    .from('contractor_employers')
    .insert({ ...payload, created_by: input.created_by || null })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as ContractorEmployer;
}

export async function toggleEmployerActive(id: string, isActive: boolean): Promise<void> {
  const { error } = await supabase
    .from('contractor_employers')
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// ==============================================================================
// WORK TYPE & GROUP OPERATIONS
// ==============================================================================

export async function saveWorkTypeGroup(
  input: { name: string; sort_order: number; is_active?: boolean },
  existingId?: string | null
): Promise<WorkTypeGroup> {
  const payload = {
    name: normalizeThaiText(input.name),
    sort_order: Number(input.sort_order) || 0,
    is_active: input.is_active ?? true,
    updated_at: new Date().toISOString(),
  };
  if (existingId) {
    const { data, error } = await supabase
      .from('contractor_work_type_groups')
      .update(payload)
      .eq('id', existingId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as WorkTypeGroup;
  }
  const { data, error } = await supabase
    .from('contractor_work_type_groups')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as WorkTypeGroup;
}

export async function saveWorkType(
  input: {
    group_id: string;
    code?: string | null;
    display_name: string;
    contract_work_name: string;
    contract_title?: string;
    sort_order: number;
    is_active?: boolean;
  },
  existingId?: string | null
): Promise<WorkType> {
  const workName = normalizeContractWorkName(input.contract_work_name);
  const contractTitle = normalizeContractTitle(
    input.contract_title || buildContractTitle(workName),
    workName
  );
  const payload = {
    group_id: input.group_id,
    code: normalizeThaiText(input.code) || null,
    display_name: normalizeThaiText(input.display_name),
    contract_work_name: workName,
    contract_title: contractTitle,
    sort_order: Number(input.sort_order) || 0,
    is_active: input.is_active ?? true,
    updated_at: new Date().toISOString(),
  };
  if (existingId) {
    const { data, error } = await supabase
      .from('contractor_work_types')
      .update(payload)
      .eq('id', existingId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as WorkType;
  }
  const { data, error } = await supabase
    .from('contractor_work_types')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as WorkType;
}

export async function deleteUnusedWorkType(id: string): Promise<void> {
  const { error } = await supabase.from('contractor_work_types').delete().eq('id', id);
  if (error) {
    if (error.code === '23503') {
      throw new Error('ประเภทงานนี้ถูกใช้งานในสัญญาหรือช่างแล้ว ไม่สามารถลบได้ กรุณาปิดการใช้งานแทน');
    }
    throw new Error(error.message);
  }
}

export async function saveWorkTypeMappings(
  workTypeId: string,
  taskNamePatterns: string[]
): Promise<void> {
  const { error: delErr } = await supabase
    .from('contractor_work_type_mappings')
    .delete()
    .eq('work_type_id', workTypeId);
  if (delErr) throw new Error(delErr.message);

  const uniquePatterns = Array.from(new Set(taskNamePatterns.map((p) => normalizeThaiText(p)).filter(Boolean)));
  if (uniquePatterns.length > 0) {
    const { error: insErr } = await supabase
      .from('contractor_work_type_mappings')
      .insert(uniquePatterns.map((p) => ({ work_type_id: workTypeId, task_name_pattern: p })));
    if (insErr) throw new Error(insErr.message);
  }
}

// ==============================================================================
// PROJECT CONTRACT PROFILE, LAND DEEDS & DOCUMENTS
// ==============================================================================

export async function saveProjectContractProfile(
  input: Omit<ProjectContractProfile, 'id' | 'created_at' | 'updated_at'>
): Promise<ProjectContractProfile> {
  const payload = {
    project_name: input.project_name,
    contract_project_name: normalizeThaiText(input.contract_project_name),
    address_no: normalizeThaiText(input.address_no) || null,
    moo: normalizeThaiText(input.moo) || null,
    subdistrict: normalizeThaiText(input.subdistrict),
    district: normalizeThaiText(input.district),
    province: normalizeThaiText(input.province),
    postal_code: normalizeThaiText(input.postal_code) || null,
    default_contract_location: normalizeThaiText(input.default_contract_location) || 'ณ สำนักงานโครงการ',
    notes: normalizeThaiText(input.notes) || null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('project_contract_profiles')
    .upsert(payload, { onConflict: 'project_name' })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as ProjectContractProfile;
}

export async function saveLandDeed(
  input: Omit<ProjectLandDeed, 'id' | 'created_at' | 'updated_at'>,
  existingId?: string | null
): Promise<ProjectLandDeed> {
  const payload = {
    project_name: input.project_name,
    deed_number: normalizeThaiText(input.deed_number),
    land_number: normalizeThaiText(input.land_number) || null,
    survey_page: normalizeThaiText(input.survey_page) || null,
    location_detail: normalizeThaiText(input.location_detail) || null,
    related_plot_ids: input.related_plot_ids || [],
    notes: normalizeThaiText(input.notes) || null,
    is_active: input.is_active ?? true,
    updated_at: new Date().toISOString(),
  };

  if (existingId) {
    const { data, error } = await supabase
      .from('project_land_deeds')
      .update(payload)
      .eq('id', existingId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as ProjectLandDeed;
  }

  const { data, error } = await supabase
    .from('project_land_deeds')
    .insert(payload)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as ProjectLandDeed;
}

export async function deleteLandDeed(id: string): Promise<void> {
  const { error } = await supabase
    .from('project_land_deeds')
    .delete()
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function updateProjectDocumentMeta(
  id: string,
  patch: { title?: string; sort_order?: number; land_deed_id?: string | null }
): Promise<void> {
  const { error } = await supabase
    .from('project_contract_documents')
    .update(patch)
    .eq('id', id);
  if (error) throw new Error(error.message);
}

// ==============================================================================
// DRAFTS, PREVIEW, ISSUANCE, SIGNED UPLOADS & SIGNED URLS
// ==============================================================================

export async function saveContractDraft(input: {
  id?: string | null;
  flow_type: ContractDraft['flow_type'];
  contractor_id?: number | null;
  idempotency_key: string;
  current_step: number;
  payload: Partial<ContractDraftPayload>;
  created_by: string;
}): Promise<ContractDraft> {
  const row = {
    flow_type: input.flow_type,
    contractor_id: input.contractor_id ?? null,
    idempotency_key: input.idempotency_key,
    current_step: input.current_step,
    payload: input.payload,
    status: 'draft' as const,
    created_by: input.created_by,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await supabase
      .from('contract_drafts')
      .update(row)
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as ContractDraft;
  }

  const { data, error } = await supabase
    .from('contract_drafts')
    .upsert(row, { onConflict: 'idempotency_key' })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return data as ContractDraft;
}

export async function deleteContractDraft(id: string): Promise<void> {
  const { error } = await supabase
    .from('contract_drafts')
    .update({ status: 'abandoned', updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function requestContractPreview(payload: Partial<ContractDraftPayload>): Promise<{
  pdfBase64: string;
  pageCount: number;
  sha256: string;
  warnings: ContractLayoutWarning[];
  variables: ContractTemplateVariables;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/contracts/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function issueContractorContract(
  payload: ContractDraftPayload & { idempotency_key: string; draft_id?: string | null }
): Promise<{
  contract_id: string;
  contract_number: string;
  contractor_id: number;
  idempotent_hit: boolean;
  docx_path?: string;
  pdf_path?: string;
  bundled_pdf_path?: string | null;
  warnings?: ContractLayoutWarning[];
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/contracts/issue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function uploadProjectContractDocument(input: {
  file: File;
  project_name: string;
  category: ProjectDocumentCategory;
  title: string;
  land_deed_id?: string | null;
  replace_document_id?: string | null;
  sort_order?: number;
}): Promise<ProjectContractDocument> {
  const headers = await getBearerHeaders();
  const fd = new FormData();
  fd.append('kind', 'project_document');
  fd.append('file', input.file);
  fd.append('project_name', input.project_name);
  fd.append('category', input.category);
  fd.append('title', input.title);
  if (input.land_deed_id) fd.append('land_deed_id', input.land_deed_id);
  if (input.replace_document_id) fd.append('replace_document_id', input.replace_document_id);
  if (input.sort_order !== undefined) fd.append('sort_order', String(input.sort_order));

  const res = await fetch('/api/contracts/upload', {
    method: 'POST',
    headers,
    body: fd,
  });
  return parseApiJson(res);
}

export async function uploadEmployerDocument(input: {
  file: File;
  employer_id: string;
  doc_type: EmployerDocument['doc_type'];
  title: string;
}): Promise<EmployerDocument> {
  const headers = await getBearerHeaders();
  const fd = new FormData();
  fd.append('kind', 'employer_document');
  fd.append('file', input.file);
  fd.append('employer_id', input.employer_id);
  fd.append('doc_type', input.doc_type);
  fd.append('title', input.title);

  const res = await fetch('/api/contracts/upload', {
    method: 'POST',
    headers,
    body: fd,
  });
  return parseApiJson(res);
}

export async function updateEmployerDocumentMeta(
  id: string,
  patch: { title?: string; doc_type?: EmployerDocumentType }
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) payload.title = normalizeThaiText(patch.title);
  if (patch.doc_type !== undefined) payload.doc_type = patch.doc_type;
  const { error } = await supabase.from('employer_documents').update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteEmployerDocument(id: string): Promise<void> {
  const { error } = await supabase.from('employer_documents').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function uploadHiringCompanyDocument(input: {
  file: File;
  doc_type: HiringCompanyDocumentType;
  title: string;
  sort_order?: number;
}): Promise<HiringCompanyDocument> {
  const headers = await getBearerHeaders();
  const fd = new FormData();
  fd.append('kind', 'hiring_company_document');
  fd.append('file', input.file);
  fd.append('doc_type', input.doc_type);
  fd.append('title', input.title);
  if (input.sort_order !== undefined) fd.append('sort_order', String(input.sort_order));

  const res = await fetch('/api/contracts/upload', {
    method: 'POST',
    headers,
    body: fd,
  });
  return parseApiJson(res);
}

export async function updateHiringCompanyDocumentMeta(
  id: string,
  patch: { title?: string; doc_type?: HiringCompanyDocumentType; sort_order?: number }
): Promise<void> {
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.title !== undefined) payload.title = normalizeThaiText(patch.title);
  if (patch.doc_type !== undefined) payload.doc_type = patch.doc_type;
  if (patch.sort_order !== undefined) payload.sort_order = patch.sort_order;
  const { error } = await supabase.from('hiring_company_documents').update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteHiringCompanyDocument(id: string): Promise<void> {
  const { error } = await supabase.from('hiring_company_documents').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function fetchLatestContractPrintBundlePdf(
  contractId: string,
  options?: {
    includeHiringCompany?: boolean;
    includeEmployer?: boolean;
    includeProjectAttachments?: boolean;
  }
): Promise<{ blobUrl: string; attachmentsCount: number; totalPages: number }> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/contracts/print-bundle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      contract_id: contractId,
      include_hiring_company: options?.includeHiringCompany ?? true,
      include_employer: options?.includeEmployer ?? true,
      include_project_attachments: options?.includeProjectAttachments ?? true,
    }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json?.error?.message || `ไม่สามารถสร้างชุดเอกสารสำหรับพิมพ์ได้ (${res.status})`);
  }
  const attachmentsCount = Number(res.headers.get('X-Bundled-Attachments-Count') || '0') || 0;
  const totalPages = Number(res.headers.get('X-Total-Pages') || '3') || 3;
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  return { blobUrl, attachmentsCount, totalPages };
}

export async function uploadSignedContractDocument(input: {
  file: File;
  contract_id: string;
  actual_signed_date: string;
  notes?: string;
}): Promise<ContractDocument> {
  const headers = await getBearerHeaders();
  const fd = new FormData();
  fd.append('kind', 'signed_contract');
  fd.append('file', input.file);
  fd.append('contract_id', input.contract_id);
  fd.append('actual_signed_date', input.actual_signed_date);
  if (input.notes) fd.append('notes', input.notes);

  const res = await fetch('/api/contracts/upload', {
    method: 'POST',
    headers,
    body: fd,
  });
  return parseApiJson(res);
}

export async function getPrivateDocumentSignedUrl(
  storagePath: string,
  downloadFileName?: string
): Promise<string> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/contracts/documents/signed-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ storagePath, downloadFileName }),
  });
  const data = await parseApiJson<{ signedUrl: string; expiresIn: number }>(res);
  return data.signedUrl;
}

export async function updateContractStatus(input: {
  contract_id: string;
  status: 'completed' | 'cancelled';
  cancel_reason?: string;
}): Promise<ContractorContract> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/contracts/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(input),
  });
  return parseApiJson(res);
}
