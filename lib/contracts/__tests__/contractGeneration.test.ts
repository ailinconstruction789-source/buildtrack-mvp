// @vitest-environment node
import { describe, it, expect } from 'vitest';
import PizZip from 'pizzip';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import {
  calculateEndDateFromDuration,
  calculateInclusiveDurationDays,
  computeContractTiming,
  formatThaiContractDate,
  parseIsoDate,
} from '../contractDateUtils';
import {
  buildContractTemplateVariables,
  buildContractTitle,
  findDuplicateContractors,
  formatDeedNumbers,
  formatEmployerAddress,
  normalizeContractWorkName,
  validateContractDraftPayload,
} from '../contractValidation';
import {
  bundleContractWithAttachments,
  generateContractDocx,
  generateContractPdf,
} from '../contractGenerator';
import { LOCKED_HIRING_COMPANY } from '../contractTemplate';
import type {
  ContractorEmployer,
  ProjectContractProfile,
  ProjectLandDeed,
  WorkType,
} from '@/types/contracts';

function extractDocxPlainText(buf: Buffer): string {
  const zip = new PizZip(buf);
  const xml = zip.file('word/document.xml')?.asText() || '';
  return [...xml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)]
    .map((m) =>
      m[1]
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
    )
    .join('');
}

const SYNTHETIC_EMPLOYER: ContractorEmployer = {
  id: 'emp-test-001',
  prefix: 'นาย',
  first_name: 'สมชาย',
  last_name: 'ทดสอบระบบ',
  phone: '0812345678',
  house_no: '99/12',
  moo: '4',
  village: 'หมู่บ้านทดสอบ',
  soi: null,
  road: 'เชียงใหม่-ดอยสะเก็ด',
  subdistrict: 'สันปูเลย',
  district: 'ดอยสะเก็ด',
  province: 'ลำพูน',
  postal_code: '50220',
  notes: null,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const SYNTHETIC_PROJECT: ProjectContractProfile = {
  id: 'proj-prof-001',
  project_name: 'โครงการทดสอบ',
  contract_project_name: 'โครงการไอลิน ทดสอบ 9',
  address_no: '88/8',
  moo: '3',
  subdistrict: 'ป่าแดด',
  district: 'เมืองลำพูน',
  province: 'ลำพูน',
  postal_code: '51000',
  default_contract_location: 'ณ สำนักงานขายโครงการทดสอบ',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

const SYNTHETIC_DEEDS: ProjectLandDeed[] = [
  {
    id: 'deed-1',
    project_name: 'โครงการทดสอบ',
    deed_number: '9001',
    land_number: '12',
    survey_page: '34',
    location_detail: null,
    related_plot_ids: ['A1'],
    notes: null,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'deed-2',
    project_name: 'โครงการทดสอบ',
    deed_number: '9002',
    land_number: '13',
    survey_page: '35',
    location_detail: null,
    related_plot_ids: ['A2'],
    notes: null,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

function makeWorkType(displayName: string, contractWorkName: string, title: string): WorkType {
  return {
    id: `wt-${contractWorkName}`,
    group_id: 'grp-1',
    code: '01',
    display_name: displayName,
    contract_work_name: contractWorkName,
    contract_title: title,
    sort_order: 1,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

describe('Contract Date Utils & Validation', () => {
  it('calculates inclusive duration days accurately including leap years', () => {
    // Master contract example: 16 Sep 2569 (2026) -> 15 Sep 2570 (2027) = 365 days
    expect(calculateInclusiveDurationDays('2026-09-16', '2027-09-15')).toBe(365);
    expect(calculateEndDateFromDuration('2026-09-16', 365)).toBe('2027-09-15');

    // Leap year span crossing Feb 29, 2028 => 366 days
    expect(calculateInclusiveDurationDays('2027-09-16', '2028-09-15')).toBe(366);
    expect(calculateEndDateFromDuration('2027-09-16', 366)).toBe('2028-09-15');

    // Invalid dates & end before start
    expect(parseIsoDate('2026-02-29')).toBeNull();
    expect(parseIsoDate('2028-02-29')).not.toBeNull();
    expect(calculateInclusiveDurationDays('2026-09-16', '2026-09-15')).toBeNull();
  });

  it('formats Thai Buddhist Era dates accurately', () => {
    const fmt = formatThaiContractDate('2026-09-16');
    expect(fmt.fullWithPrefix).toBe('วันที่ 16 เดือน กันยายน พ.ศ.2569');
    expect(fmt.withoutPrefix).toBe('16 เดือน กันยายน พ.ศ.2569');
    expect(fmt.beYear).toBe(2569);
  });

  it('separates timing status from signature status accurately', () => {
    const overduePending = computeContractTiming('2026-10-01', 'pending_signature', 30, '2026-10-10');
    expect(overduePending.isOverdue).toBe(true);
    expect(overduePending.daysRemaining).toBe(-9);

    const expiringSigned = computeContractTiming('2026-10-25', 'signed', 30, '2026-10-10');
    expect(expiringSigned.isExpiringSoon).toBe(true);
    expect(expiringSigned.daysRemaining).toBe(15);

    const completedOld = computeContractTiming('2025-01-01', 'completed', 30, '2026-10-10');
    expect(completedOld.timingStatus).toBe('closed');
    expect(completedOld.isOverdue).toBe(false);
  });

  it('prevents duplicate Thai prefixes in work types, titles, addresses, and deeds', () => {
    expect(normalizeContractWorkName('งานงานไฟฟ้า')).toBe('งานไฟฟ้า');
    expect(normalizeContractWorkName('ช่างกระเบื้อง')).toBe('งานกระเบื้อง');
    expect(buildContractTitle('งานก่อฉาบ')).toBe('สัญญาจ้างงานก่อฉาบ');
    expect(formatDeedNumbers(SYNTHETIC_DEEDS)).toBe('โฉนดเลขที่ 9001, 9002');
    expect(formatEmployerAddress(SYNTHETIC_EMPLOYER)).toContain('99/12 หมู่ที่ 4 หมู่บ้านทดสอบ');
  });

  it('detects duplicate contractors without auto-merging', () => {
    const existing = [
      {
        id: 1,
        name: 'ช่างอ่อง',
        phone: '089-999-8888',
        is_legacy: true,
        status: 'active' as const,
        primary_work_type_id: null,
        current_employer_id: null,
        notes: null,
        created_at: '2026-01-01T00:00:00Z',
      },
    ];
    const dup = findDuplicateContractors(existing, 'ช่างอ่อง', '0899998888');
    expect(dup.exactMatch).toHaveLength(1);
    const sameNameDiffPhone = findDuplicateContractors(existing, 'ช่างอ่อง', '0811112222');
    expect(sameNameDiffPhone.exactMatch).toHaveLength(0);
    expect(sameNameDiffPhone.possibleMatches).toHaveLength(1);
  });

  it('validates contract draft payload strictly', () => {
    const bad = validateContractDraftPayload({
      worker_name: '',
      worker_phone: '123',
      start_date: '2026-10-10',
      end_date: '2026-10-01',
    });
    expect(bad.valid).toBe(false);
    expect(bad.errors.worker_name).toBeTruthy();
    expect(bad.errors.worker_phone).toBeTruthy();
    expect(bad.errors.end_date).toBeTruthy();
  });
});

describe('TEST 08 — Variable Replacement & Locked Clauses Across Work Types', () => {
  it.each([
    ['ช่างกระเบื้อง', 'งานกระเบื้อง', 'สัญญาจ้างงานกระเบื้อง'],
    ['ช่างไฟฟ้า', 'งานไฟฟ้า', 'สัญญาจ้างงานไฟฟ้า'],
    ['ช่างก่อฉาบ', 'งานก่อฉาบ', 'สัญญาจ้างงานก่อฉาบ'],
  ])('generates clean DOCX for %s with all 17 locked clauses intact', (display, workName, title) => {
    const vars = buildContractTemplateVariables({
      employer: SYNTHETIC_EMPLOYER,
      workType: makeWorkType(display, workName, title),
      projectProfile: SYNTHETIC_PROJECT,
      deeds: SYNTHETIC_DEEDS,
      contractDate: '2026-10-01',
      contractLocation: 'สำนักงานขายโครงการทดสอบ',
      startDate: '2026-10-05',
      endDate: '2027-10-04',
      durationDays: 365,
    });

    const { buffer, sha256 } = generateContractDocx(vars);
    expect(buffer.length).toBeGreaterThan(20_000);
    expect(sha256).toHaveLength(64);

    const text = extractDocxPlainText(buffer);

    // No unreplaced placeholders
    expect(text).not.toContain('{{');
    expect(text).not.toContain('}}');

    // No duplicate prefixes
    expect(text).not.toContain('งานงาน');
    expect(text).not.toContain('สัญญาจ้างช่างงาน');

    // Dynamic fields replaced accurately
    expect(text).toContain(title);
    expect(text).toContain(`ตกลงรับจ้างก่อสร้าง ${workName} โครงการไอลิน ทดสอบ 9 โฉนดเลขที่ 9001, 9002 88/8 หมู่ที่ 3 ตำบลป่าแดด อำเภอเมืองลำพูน จังหวัดลำพูน`);
    expect(text).toContain('นายสมชาย ทดสอบระบบ');
    expect(text).toContain('( นายสมชาย ทดสอบระบบ )');

    // No residual tiling text when work type is electrical or masonry
    if (workName !== 'งานกระเบื้อง') {
      expect(text).not.toContain('กระเบื้อง');
    }

    // Locked Hiring Company & All 17 Clauses intact
    expect(text).toContain(LOCKED_HIRING_COMPANY.legal_name);
    expect(text).toContain('โดยนายกษิเดช  สมมิตร');
    expect(text).toContain('วันละ 1000.00 บาท');
    expect(text).toContain('จำนวนร้อยละ - ของเงินสุทธิ');
    expect(text).toContain('ไม่ต่ำกว่า 12 เดือน');
    expect(text).toContain('3 วันล่วงหน้า');
    expect(text).toContain('ภายใน 15 วัน');
    // Clause 17 MUST remain Chiang Mai even though employer & project are in Lamphun!
    expect(text).toContain('ต่อศาลจังหวัดเชียงใหม่');

    for (let i = 1; i <= 17; i++) {
      expect(text).toContain(`ข้อ ${i}.`);
    }
  });

  it('generates PDF and bundles portrait + landscape deed images on new pages without altering contract pages', async () => {
    const vars = buildContractTemplateVariables({
      employer: SYNTHETIC_EMPLOYER,
      workType: makeWorkType('ช่างไฟฟ้า', 'งานไฟฟ้า', 'สัญญาจ้างงานไฟฟ้า'),
      projectProfile: SYNTHETIC_PROJECT,
      deeds: SYNTHETIC_DEEDS,
      contractDate: '2026-10-01',
      contractLocation: 'สำนักงานขายโครงการทดสอบ',
      startDate: '2026-10-05',
      endDate: '2027-10-04',
      durationDays: 365,
    });

    const pdfRes = await generateContractPdf(vars);
    expect(pdfRes.buffer.length).toBeGreaterThan(20_000);
    expect(pdfRes.pageCount).toBe(3);

    const portraitImg = await sharp({
      create: { width: 600, height: 900, channels: 3, background: { r: 240, g: 245, b: 255 } },
    })
      .jpeg()
      .toBuffer();
    const landscapeImg = await sharp({
      create: { width: 900, height: 600, channels: 3, background: { r: 245, g: 255, b: 240 } },
    })
      .png()
      .toBuffer();

    const bundled = await bundleContractWithAttachments(pdfRes.buffer, [
      { title: 'โฉนดด้านหน้า', category: 'land_deed', deedNumber: '9001', mimeType: 'image/jpeg', buffer: portraitImg },
      { title: 'โฉนดด้านหลัง', category: 'land_deed', deedNumber: '9001', mimeType: 'image/png', buffer: landscapeImg },
    ]);

    expect(bundled.totalPages).toBe(pdfRes.pageCount + 2);
    const bundledDoc = await PDFDocument.load(bundled.buffer);
    const p4 = bundledDoc.getPage(pdfRes.pageCount).getSize();
    const p5 = bundledDoc.getPage(pdfRes.pageCount + 1).getSize();
    expect(p4.height).toBeGreaterThan(p4.width); // portrait A4
    expect(p5.width).toBeGreaterThan(p5.height); // landscape A4
  }, 60_000);
});
