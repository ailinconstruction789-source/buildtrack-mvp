export type ContractorStatus = 'pending_contract' | 'active' | 'inactive';

export type ContractStatus = 'pending_signature' | 'signed' | 'completed' | 'cancelled';

export type ContractTimingStatus = 'normal' | 'expiring_soon' | 'overdue' | 'closed';

export type ContractFlowType = 'new_contractor' | 'existing_contractor' | 'additional_contract';

export type DraftStatus = 'draft' | 'finalizing' | 'finalized' | 'abandoned';

export type EmployerDocumentType = 'id_doc' | 'employer_doc' | 'other';

export type HiringCompanyDocumentType = 'company_cert' | 'signatory_id' | 'vat_cert' | 'other';

export type AttachmentSourceKind = 'hiring_company' | 'employer' | 'project';

export type ProjectDocumentCategory =
  | 'land_deed'
  | 'site_plan'
  | 'house_plan'
  | 'construction_std'
  | 'material_spec'
  | 'work_procedure'
  | 'quotation'
  | 'other';

export type ContractDocumentKind =
  | 'generated_docx'
  | 'generated_pdf'
  | 'bundled_pdf'
  | 'signed_pdf'
  | 'amended_doc';

export interface ContractorRecord {
  id: number;
  name: string;
  phone: string | null;
  is_legacy: boolean;
  status: ContractorStatus;
  primary_work_type_id: string | null;
  current_employer_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at?: string | null;
  deactivated_at?: string | null;
  deactivated_by?: string | null;
}

export interface ContractorEmployer {
  id: string;
  prefix: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  house_no: string;
  moo: string | null;
  village: string | null;
  soi: string | null;
  road: string | null;
  subdistrict: string;
  district: string;
  province: string;
  postal_code: string | null;
  notes: string | null;
  is_active: boolean;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmployerDocument {
  id: string;
  employer_id: string;
  doc_type: EmployerDocumentType;
  title: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  uploaded_by: string | null;
  created_at: string;
}

export interface HiringCompanyDocument {
  id: string;
  doc_type: HiringCompanyDocumentType;
  title: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  sort_order: number;
  is_active: boolean;
  uploaded_by: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ContractorEmployerHistory {
  id: string;
  contractor_id: number;
  employer_id: string;
  effective_from: string;
  effective_to: string | null;
  change_reason: string | null;
  changed_by: string | null;
  created_at: string;
  employer?: ContractorEmployer | null;
}

export interface WorkTypeGroup {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WorkType {
  id: string;
  group_id: string;
  code: string | null;
  display_name: string;
  contract_work_name: string;
  contract_title: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  group?: WorkTypeGroup | null;
  usage_count?: number;
  mapped_task_names?: string[];
}

export interface WorkTypeMapping {
  id: string;
  work_type_id: string;
  task_template_id: string | null;
  task_name_pattern: string | null;
  created_at: string;
}

export interface ProjectContractProfile {
  id: string;
  project_name: string;
  contract_project_name: string;
  address_no: string | null;
  moo: string | null;
  subdistrict: string;
  district: string;
  province: string;
  postal_code: string | null;
  default_contract_location: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectLandDeed {
  id: string;
  project_name: string;
  deed_number: string;
  land_number: string | null;
  survey_page: string | null;
  location_detail: string | null;
  related_plot_ids: string[];
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectContractDocument {
  id: string;
  project_name: string;
  land_deed_id: string | null;
  category: ProjectDocumentCategory;
  title: string;
  file_name: string;
  version_number: number;
  parent_document_id: string | null;
  is_current: boolean;
  storage_path: string;
  mime_type: string;
  file_size: number;
  sha256_hash: string | null;
  sort_order: number;
  uploaded_by: string | null;
  created_at: string;
}

export interface ContractTemplateVariables {
  contract_date: string;
  contract_location: string;
  work_type_name: string;
  contract_title: string;
  employer_prefix: string;
  employer_full_name: string;
  employer_address: string;
  project_name: string;
  project_deed_numbers: string;
  project_address: string;
  project_moo: string;
  project_subdistrict: string;
  project_district: string;
  project_province: string;
  start_date: string;
  end_date: string;
  duration_days: string;
  employer_signature_name: string;
}

export interface ContractAttachmentSnapshot {
  source_kind?: AttachmentSourceKind;
  project_document_id: string | null;
  employer_document_id?: string | null;
  hiring_company_document_id?: string | null;
  land_deed_id: string | null;
  deed_number: string | null;
  category: ProjectDocumentCategory | EmployerDocumentType | HiringCompanyDocumentType;
  title: string;
  file_name: string;
  version_number: number;
  storage_path: string;
  mime_type: string;
  file_size: number;
  sha256_hash: string | null;
  sort_order: number;
}

export interface ContractSnapshotData {
  hiring_company: {
    legal_name: string;
    authorized_signatory: string;
    address: string;
    signature_display_name: string;
  };
  worker: {
    contractor_id: number | null;
    name: string;
    phone: string;
    notes: string | null;
  };
  employer: {
    employer_id: string;
    prefix: string;
    first_name: string;
    last_name: string;
    full_name: string;
    phone: string | null;
    formatted_address: string;
    house_no: string;
    moo: string | null;
    village: string | null;
    soi: string | null;
    road: string | null;
    subdistrict: string;
    district: string;
    province: string;
    postal_code: string | null;
  };
  work_type: {
    work_type_id: string;
    display_name: string;
    contract_work_name: string;
    contract_title: string;
  };
  project: {
    project_name: string;
    contract_project_name: string;
    plot_ids: string[];
    address_no: string | null;
    moo: string | null;
    subdistrict: string;
    district: string;
    province: string;
    postal_code: string | null;
    deed_ids: string[];
    deed_numbers: string[];
    formatted_deed_numbers: string;
  };
  terms: {
    contract_date: string;
    contract_location: string;
    start_date: string;
    end_date: string;
    duration_days: number;
  };
  template_variables: ContractTemplateVariables;
  attachments: ContractAttachmentSnapshot[];
  template_meta: {
    template_key: string;
    template_version: number;
    template_sha256: string;
  };
  generated_files?: {
    docx_path?: string;
    docx_sha256?: string;
    pdf_path?: string;
    pdf_sha256?: string;
    bundled_pdf_path?: string;
    bundled_pdf_sha256?: string;
  };
  issued_by: string;
  issued_at: string;
}

export interface ContractDraftPayload {
  flow_type: ContractFlowType;
  contractor_id?: number | null;
  worker_name: string;
  worker_phone: string;
  worker_notes?: string | null;
  primary_work_type_id: string;
  employer_id: string;
  project_name: string;
  plot_ids: string[];
  selected_deed_ids: string[];
  selected_document_ids: string[];
  selected_employer_document_ids?: string[];
  selected_hiring_company_document_ids?: string[];
  work_type_id: string;
  contract_date: string;
  contract_location: string;
  start_date: string;
  end_date: string;
  duration_days: number;
  date_input_mode?: 'start_end' | 'start_duration';
  parent_contract_id?: string | null;
}

export interface ContractDraft {
  id: string;
  flow_type: ContractFlowType;
  contractor_id: number | null;
  idempotency_key: string;
  current_step: number;
  payload: Partial<ContractDraftPayload>;
  status: DraftStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ContractDocument {
  id: string;
  contract_id: string;
  doc_kind: ContractDocumentKind;
  version_number: number;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  sha256_hash: string | null;
  is_immutable: boolean;
  uploaded_by: string | null;
  notes?: string | null;
  created_at: string;
}

export interface ContractAttachment {
  id: string;
  contract_id: string;
  project_document_id: string | null;
  land_deed_id: string | null;
  sort_order: number;
  document_snapshot: ContractAttachmentSnapshot;
  created_at: string;
}

export interface ContractorContract {
  id: string;
  contract_number: string;
  contractor_id: number;
  employer_id: string;
  project_name: string;
  plot_ids: string[];
  work_type_id: string;
  template_key: string;
  template_version: number;
  version_number: number;
  parent_contract_id: string | null;
  contract_date: string;
  contract_location: string;
  start_date: string;
  end_date: string;
  duration_days: number;
  actual_signed_date: string | null;
  signed_at: string | null;
  signed_uploaded_by: string | null;
  status: ContractStatus;
  cancel_reason: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  snapshot_data: ContractSnapshotData;
  idempotency_key: string;
  created_by: string;
  issued_at: string;
  created_at: string;
  updated_at: string;
  documents?: ContractDocument[];
  attachments?: ContractAttachment[];
}

export interface ContractActivityLog {
  id: string;
  contract_id: string | null;
  contractor_id: number | null;
  employer_id: string | null;
  action: string;
  actor_username: string;
  actor_role: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ContractLayoutWarning {
  code: 'PAGE_OVERFLOW' | 'SIGNATURE_SPLIT' | 'LONG_FIELD' | 'FONT_FALLBACK';
  severity: 'warning' | 'error';
  message: string;
}

export interface ContractSummaryMetrics {
  totalContractors: number;
  contractorsWithoutContract: number;
  draftContracts: number;
  pendingSignatureContracts: number;
  signedContracts: number;
  expiringSoonContracts: number;
  overdueContracts: number;
}
