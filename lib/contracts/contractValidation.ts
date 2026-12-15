import type {
  ContractorEmployer,
  ContractorRecord,
  ContractDraftPayload,
  ContractTemplateVariables,
  ProjectContractProfile,
  ProjectLandDeed,
  WorkType,
} from '@/types/contracts';
import {
  calculateInclusiveDurationDays,
  formatThaiContractDate,
  parseIsoDate,
} from './contractDateUtils';

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

export const MAX_UPLOAD_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export function normalizeThaiText(value: string | null | undefined): string {
  return (value || '').trim().replace(/\s+/g, ' ');
}

export function normalizePhoneDigits(phone: string | null | undefined): string {
  return (phone || '').replace(/\D/g, '');
}

/**
 * Prevents duplicate Thai prefixes like "งานงานไฟฟ้า" or "สัญญาจ้างงานงานไฟฟ้า"
 * or "สัญญาจ้างช่างงานกระเบื้อง".
 */
export function normalizeContractWorkName(raw: string): string {
  let clean = normalizeThaiText(raw);
  clean = clean.replace(/^สัญญาจ้าง\s*/u, '');
  clean = clean.replace(/^ช่าง\s*/u, '');
  clean = clean.replace(/^(งาน\s*)+/u, 'งาน');
  if (!clean.startsWith('งาน')) {
    clean = `งาน${clean}`;
  }
  return clean;
}

export function buildContractTitle(contractWorkName: string): string {
  const workName = normalizeContractWorkName(contractWorkName);
  return `สัญญาจ้าง${workName}`;
}

export function normalizeContractTitle(rawTitle: string | null | undefined, contractWorkName: string): string {
  const clean = normalizeThaiText(rawTitle);
  if (!clean) return buildContractTitle(contractWorkName);
  // Prevent accidental "สัญญาจ้างงานงาน..." or "สัญญาจ้างช่างงาน..."
  if (/สัญญาจ้าง\s*(งาน\s*งาน|ช่าง\s*งาน)/u.test(clean)) {
    return buildContractTitle(contractWorkName);
  }
  return clean;
}

export function formatProjectContractName(raw: string): string {
  const clean = normalizeThaiText(raw);
  if (!clean) return '';
  if (clean.startsWith('โครงการ')) return clean;
  return `โครงการ${clean}`;
}

export function formatThaiSubdistrict(val: string | null | undefined): string {
  const clean = normalizeThaiText(val);
  if (!clean) return '';
  if (/^(ตำบล|ต\.|แขวง)/u.test(clean)) return clean;
  return `ตำบล${clean}`;
}

export function formatThaiDistrict(val: string | null | undefined): string {
  const clean = normalizeThaiText(val);
  if (!clean) return '';
  if (/^(อำเภอ|อ\.|เขต)/u.test(clean)) return clean;
  return `อำเภอ${clean}`;
}

export function formatThaiProvince(val: string | null | undefined): string {
  const clean = normalizeThaiText(val);
  if (!clean) return '';
  if (/^(จังหวัด|จ\.|กรุงเทพมหานคร)/u.test(clean)) return clean;
  return `จังหวัด${clean}`;
}

export function formatThaiMoo(val: string | null | undefined): string {
  const clean = normalizeThaiText(val);
  if (!clean) return '';
  if (/^(หมู่ที่|หมู่|ม\.)/u.test(clean)) return clean;
  return `หมู่ที่ ${clean}`;
}

export function formatDeedNumbers(deeds: Pick<ProjectLandDeed, 'deed_number'>[]): string {
  const numbers = Array.from(
    new Set(
      deeds
        .map((d) => normalizeThaiText(d.deed_number).replace(/^โฉนดเลขที่\s*/u, ''))
        .filter(Boolean)
    )
  );
  if (numbers.length === 0) return '';
  return `โฉนดเลขที่ ${numbers.join(', ')}`;
}

/**
 * Formats employer address placed after "อยู่บ้านเลขที่ " in Paragraph 4 of the master contract.
 * Example matching original: "455 หมู่ที่ 5 ตำบลเมืองเล็น อำเภอสันทราย จังหวัดเชียงใหม่"
 */
export function formatEmployerAddress(
  employer: Pick<
    ContractorEmployer,
    'house_no' | 'moo' | 'village' | 'soi' | 'road' | 'subdistrict' | 'district' | 'province' | 'postal_code'
  >
): string {
  const parts: string[] = [];
  const houseNo = normalizeThaiText(employer.house_no).replace(/^บ้านเลขที่\s*/u, '');
  if (houseNo) parts.push(houseNo);
  if (normalizeThaiText(employer.moo)) parts.push(formatThaiMoo(employer.moo));
  if (normalizeThaiText(employer.village)) {
    const v = normalizeThaiText(employer.village);
    parts.push(/^หมู่บ้าน/u.test(v) ? v : `หมู่บ้าน${v}`);
  }
  if (normalizeThaiText(employer.soi)) {
    const s = normalizeThaiText(employer.soi);
    parts.push(/^ซอย/u.test(s) ? s : `ซอย${s}`);
  }
  if (normalizeThaiText(employer.road)) {
    const r = normalizeThaiText(employer.road);
    parts.push(/^ถนน/u.test(r) ? r : `ถนน${r}`);
  }
  if (normalizeThaiText(employer.subdistrict)) parts.push(formatThaiSubdistrict(employer.subdistrict));
  if (normalizeThaiText(employer.district)) parts.push(formatThaiDistrict(employer.district));
  if (normalizeThaiText(employer.province)) parts.push(formatThaiProvince(employer.province));
  if (normalizeThaiText(employer.postal_code)) parts.push(normalizeThaiText(employer.postal_code));
  return parts.join(' ');
}

export function formatEmployerDisplayName(
  employer: Pick<ContractorEmployer, 'prefix' | 'first_name' | 'last_name'>
): { prefix: string; fullName: string; signatureName: string } {
  const prefix = normalizeThaiText(employer.prefix);
  const fullName = `${normalizeThaiText(employer.first_name)} ${normalizeThaiText(employer.last_name)}`.trim();
  const signatureName = `${prefix}${fullName}`.trim();
  return { prefix, fullName, signatureName };
}

export function buildContractTemplateVariables(input: {
  employer: ContractorEmployer;
  workType: WorkType;
  projectProfile: ProjectContractProfile;
  deeds: ProjectLandDeed[];
  contractDate: string;
  contractLocation: string;
  startDate: string;
  endDate: string;
  durationDays: number;
}): ContractTemplateVariables {
  const contractDateFmt = formatThaiContractDate(input.contractDate);
  const startDateFmt = formatThaiContractDate(input.startDate);
  const endDateFmt = formatThaiContractDate(input.endDate);
  const employerNames = formatEmployerDisplayName(input.employer);
  const workName = normalizeContractWorkName(input.workType.contract_work_name);
  const contractTitle = normalizeContractTitle(input.workType.contract_title, workName);
  const locationRaw = normalizeThaiText(input.contractLocation);
  const contractLocation = locationRaw.startsWith('ณ ') ? locationRaw : `ณ ${locationRaw}`;

  return {
    contract_date: contractDateFmt.fullWithPrefix,
    contract_location: contractLocation,
    work_type_name: workName,
    contract_title: contractTitle,
    employer_prefix: employerNames.prefix,
    employer_full_name: employerNames.fullName,
    employer_address: formatEmployerAddress(input.employer),
    project_name: formatProjectContractName(input.projectProfile.contract_project_name),
    project_deed_numbers: formatDeedNumbers(input.deeds),
    project_address: normalizeThaiText(input.projectProfile.address_no),
    project_moo: formatThaiMoo(input.projectProfile.moo),
    project_subdistrict: formatThaiSubdistrict(input.projectProfile.subdistrict),
    project_district: formatThaiDistrict(input.projectProfile.district),
    project_province: formatThaiProvince(input.projectProfile.province),
    start_date: startDateFmt.withoutPrefix,
    end_date: endDateFmt.withoutPrefix,
    duration_days: String(input.durationDays),
    employer_signature_name: employerNames.signatureName,
  };
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateContractDraftPayload(
  payload: Partial<ContractDraftPayload>,
  options: { requireDeeds?: boolean } = {}
): ValidationResult {
  const errors: Record<string, string> = {};

  if (!normalizeThaiText(payload.worker_name)) {
    errors.worker_name = 'กรุณาระบุชื่อช่างผู้ปฏิบัติงานจริง';
  }
  const phoneDigits = normalizePhoneDigits(payload.worker_phone);
  if (!phoneDigits || phoneDigits.length < 9 || phoneDigits.length > 15) {
    errors.worker_phone = 'กรุณาระบุเบอร์โทรศัพท์ช่างที่ถูกต้อง (9–15 หลัก)';
  }
  if (!payload.employer_id) {
    errors.employer_id = 'กรุณาเลือกนายจ้าง (ผู้รับจ้างตามสัญญา)';
  }
  if (!normalizeThaiText(payload.project_name)) {
    errors.project_name = 'กรุณาเลือกโครงการก่อสร้าง';
  }
  if (options.requireDeeds && (!payload.selected_deed_ids || payload.selected_deed_ids.length === 0)) {
    errors.selected_deed_ids = 'กรุณาเลือกโฉนดที่ดินอย่างน้อย 1 ฉบับ';
  }
  if (!payload.work_type_id) {
    errors.work_type_id = 'กรุณาเลือกประเภทงาน';
  }
  if (!parseIsoDate(payload.contract_date)) {
    errors.contract_date = 'กรุณาระบุวันที่ทำสัญญาที่ถูกต้อง';
  }
  if (!normalizeThaiText(payload.contract_location)) {
    errors.contract_location = 'กรุณาระบุสถานที่ทำสัญญา';
  }
  const startValid = parseIsoDate(payload.start_date);
  const endValid = parseIsoDate(payload.end_date);
  if (!startValid) {
    errors.start_date = 'กรุณาระบุวันที่เริ่มงานที่ถูกต้อง';
  }
  if (!endValid) {
    errors.end_date = 'กรุณาระบุวันที่สิ้นสุดงานที่ถูกต้อง';
  }
  if (startValid && endValid) {
    const computedDays = calculateInclusiveDurationDays(payload.start_date!, payload.end_date!);
    if (computedDays === null || computedDays < 1) {
      errors.end_date = 'วันที่สิ้นสุดงานต้องไม่ก่อนวันที่เริ่มงาน';
    } else if (
      payload.duration_days !== undefined &&
      Number(payload.duration_days) !== computedDays
    ) {
      errors.duration_days = `จำนวนวันตามสัญญาไม่สอดคล้องกับช่วงวันที่ (ควรเป็น ${computedDays} วัน)`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateEmployerInput(
  input: Partial<ContractorEmployer>
): ValidationResult {
  const errors: Record<string, string> = {};
  if (!normalizeThaiText(input.prefix)) errors.prefix = 'กรุณาระบุคำนำหน้าชื่อ';
  if (!normalizeThaiText(input.first_name)) errors.first_name = 'กรุณาระบุชื่อนายจ้าง';
  if (!normalizeThaiText(input.last_name)) errors.last_name = 'กรุณาระบุนามสกุลนายจ้าง';
  if (input.phone && normalizePhoneDigits(input.phone).length > 0 && normalizePhoneDigits(input.phone).length < 9) {
    errors.phone = 'รูปแบบเบอร์โทรศัพท์ไม่ถูกต้อง';
  }
  if (!normalizeThaiText(input.house_no)) errors.house_no = 'กรุณาระบุบ้านเลขที่';
  if (!normalizeThaiText(input.subdistrict)) errors.subdistrict = 'กรุณาระบุตำบล/แขวง';
  if (!normalizeThaiText(input.district)) errors.district = 'กรุณาระบุอำเภอ/เขต';
  if (!normalizeThaiText(input.province)) errors.province = 'กรุณาระบุจังหวัด';
  return { valid: Object.keys(errors).length === 0, errors };
}

export function findDuplicateContractors(
  contractors: ContractorRecord[],
  name: string,
  phone: string,
  excludeId?: number | null
): { exactMatch: ContractorRecord[]; possibleMatches: ContractorRecord[] } {
  const normName = normalizeThaiText(name).toLowerCase();
  const normPhone = normalizePhoneDigits(phone);
  const exactMatch: ContractorRecord[] = [];
  const possibleMatches: ContractorRecord[] = [];

  for (const c of contractors) {
    if (excludeId && c.id === excludeId) continue;
    if (c.status === 'pending_contract') continue;
    const cName = normalizeThaiText(c.name).toLowerCase();
    const cPhone = normalizePhoneDigits(c.phone);
    const sameName = Boolean(normName && cName === normName);
    const samePhone = Boolean(normPhone && normPhone.length >= 9 && cPhone === normPhone);
    if (sameName && samePhone) {
      exactMatch.push(c);
    } else if (sameName || samePhone) {
      possibleMatches.push(c);
    }
  }
  return { exactMatch, possibleMatches };
}

export function findDuplicateEmployers(
  employers: ContractorEmployer[],
  firstName: string,
  lastName: string,
  phone?: string | null,
  excludeId?: string | null
): ContractorEmployer[] {
  const normFull = `${normalizeThaiText(firstName)} ${normalizeThaiText(lastName)}`.toLowerCase();
  const normPhone = normalizePhoneDigits(phone);
  return employers.filter((e) => {
    if (excludeId && e.id === excludeId) return false;
    const eFull = `${normalizeThaiText(e.first_name)} ${normalizeThaiText(e.last_name)}`.toLowerCase();
    const ePhone = normalizePhoneDigits(e.phone);
    const sameName = Boolean(normFull.trim() && eFull === normFull);
    const samePhone = Boolean(normPhone && normPhone.length >= 9 && ePhone === normPhone);
    return sameName || samePhone;
  });
}

export function validateUploadFile(file: {
  name: string;
  type: string;
  size: number;
}): { valid: boolean; error?: string } {
  if (file.size <= 0) {
    return { valid: false, error: 'ไฟล์ว่างเปล่าไม่สามารถอัปโหลดได้' };
  }
  if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
    return { valid: false, error: 'ขนาดไฟล์เกิน 15 MB กรุณาลดขนาดไฟล์ก่อนอัปโหลด' };
  }
  const ext = file.name.toLowerCase().split('.').pop() || '';
  const allowedExt = ['pdf', 'jpg', 'jpeg', 'png'];
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.type.toLowerCase()) && !allowedExt.includes(ext)) {
    return { valid: false, error: 'รองรับเฉพาะไฟล์ PDF, JPG, JPEG และ PNG เท่านั้น' };
  }
  return { valid: true };
}
