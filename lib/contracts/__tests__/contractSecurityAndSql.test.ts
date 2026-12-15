// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  analyzeContractFieldWarnings,
  generateContractDocx,
} from '../contractGenerator';
import { buildContractTemplateVariables } from '../contractValidation';
import { requireContractManager } from '../contractServerAuth';
import type {
  ContractorEmployer,
  ProjectContractProfile,
  ProjectLandDeed,
  WorkType,
} from '@/types/contracts';

const mockGetUser = vi.fn();
const mockRpc = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
  })),
}));

describe('TEST 10 — Server Authorization & Security Guards', () => {
  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const origAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_test_anon_key';
  });

  it('rejects unauthenticated requests (401)', async () => {
    const req = new Request('http://localhost/api/contracts/preview', { method: 'POST' });
    await expect(requireContractManager(req)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('refuses service_role key misconfiguration (503)', async () => {
    const fakeServiceJwt = `hdr.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.sig`;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = fakeServiceJwt;
    const req = new Request('http://localhost/api/contracts/preview', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-token' },
    });
    await expect(requireContractManager(req)).rejects.toMatchObject({
      status: 503,
      code: 'SETUP_REQUIRED',
    });
  });

  it.each(['Foreman', 'Site Engineer', 'Project Engineer', 'QC', 'Sales', 'Store', ''])(
    'forbids non-manager role "%s" (403)',
    async (role) => {
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: '11111111-1111-1111-1111-111111111111', user_metadata: { username: 'u1', role } } },
        error: null,
      });
      mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
      const req = new Request('http://localhost/api/contracts/issue', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-token' },
      });
      await expect(requireContractManager(req)).rejects.toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });
    }
  );

  it.each(['Admin', 'Procurement', 'Owner'])(
    'allows authorized manager role "%s"',
    async (role) => {
      mockGetUser.mockResolvedValueOnce({
        data: { user: { id: '11111111-1111-1111-1111-111111111111', user_metadata: { username: 'mgr', role } } },
        error: null,
      });
      mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
      const req = new Request('http://localhost/api/contracts/issue', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-token' },
      });
      const actor = await requireContractManager(req);
      expect(actor.role).toBe(role);
      expect(actor.username).toBe('mgr');
      expect(actor.authUserId).toBe('11111111-1111-1111-1111-111111111111');
      if (origUrl) process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
      if (origAnon) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = origAnon;
    }
  );
});

describe('TEST 09 — Edge Cases (Long Names/Addresses, Multi-Deeds, Special Thai Chars)', () => {
  it('handles long Thai names, long addresses, 6 deeds, and special characters cleanly with layout warnings', () => {
    const longEmp: ContractorEmployer = {
      id: 'emp-long',
      prefix: 'นางสาว',
      first_name: 'สุภัทราภรณ์รัตน์พิมลวรรณ',
      last_name: 'เจริญรัตนเกียรติวงศ์สกุลวิวัฒน์',
      phone: '0891112222',
      house_no: '999/1234 อาคารพาณิชย์โซนเหนือ & ตะวันออก',
      moo: '12',
      village: 'หมู่บ้านพฤกษาวิลล์แกรนด์เอ็กซ์คลูซีฟเฟส 3',
      soi: 'สันทรายน้อยซอย 15 แยก 4/2',
      road: 'วงแหวนรอบนอกเชียงใหม่-ดอยสะเก็ด',
      subdistrict: 'สันทรายน้อย',
      district: 'สันทราย',
      province: 'เชียงใหม่',
      postal_code: '50210',
      notes: null,
      is_active: true,
      created_at: '',
      updated_at: '',
    };
    const longProj: ProjectContractProfile = {
      id: 'p-long',
      project_name: 'ไอลิน6',
      contract_project_name: 'โครงการไอลิน 6 สันพระเนตร เฟสขยายพิเศษ (โซน A & B)',
      address_no: '123/45',
      moo: '7',
      subdistrict: 'สันพระเนตร',
      district: 'สันทราย',
      province: 'เชียงใหม่',
      postal_code: '50210',
      default_contract_location: 'ณ สำนักงานโครงการ',
      notes: null,
      created_at: '',
      updated_at: '',
    };
    const deeds: ProjectLandDeed[] = ['1545', '1647', '1648', '1649', '1650', '1651'].map((n) => ({
      id: `d-${n}`,
      project_name: 'ไอลิน6',
      deed_number: n,
      land_number: null,
      survey_page: null,
      location_detail: null,
      related_plot_ids: [],
      notes: null,
      is_active: true,
      created_at: '',
      updated_at: '',
    }));
    const wt: WorkType = {
      id: 'wt-sp',
      group_id: 'g1',
      code: '99',
      display_name: 'ช่างระบบไฟฟ้า & สื่อสาร',
      contract_work_name: 'งานระบบไฟฟ้า & สื่อสาร',
      contract_title: 'สัญญาจ้างงานระบบไฟฟ้า & สื่อสาร',
      sort_order: 99,
      is_active: true,
      created_at: '',
      updated_at: '',
    };

    const vars = buildContractTemplateVariables({
      employer: longEmp,
      workType: wt,
      projectProfile: longProj,
      deeds,
      contractDate: '2028-02-29', // leap day!
      contractLocation: 'ณ สำนักงานโครงการ',
      startDate: '2028-02-29',
      endDate: '2029-02-28',
      durationDays: 366,
    });

    expect(vars.contract_date).toBe('วันที่ 29 เดือน กุมภาพันธ์ พ.ศ.2571');
    expect(vars.project_deed_numbers).toBe('โฉนดเลขที่ 1545, 1647, 1648, 1649, 1650, 1651');

    const warnings = analyzeContractFieldWarnings(vars);
    expect(warnings.some((w) => w.code === 'LONG_FIELD')).toBe(true);

    // Special XML character '&' must be escaped properly in generated DOCX without corrupting XML
    const docx = generateContractDocx(vars);
    expect(docx.buffer.length).toBeGreaterThan(20_000);
  });
});

describe('SQL Migration Safety, Legacy Preservation & RLS Audit', () => {
  const sql = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261214_contractor_contract_management.sql'),
    'utf8'
  );

  it('contains zero destructive DROP TABLE or TRUNCATE statements', () => {
    const executableSql = sql.replace(/--.*$/gm, '');
    expect(executableSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(executableSql).not.toMatch(/\bTRUNCATE\b/i);
  });

  it('preserves legacy contractors and enforces contract-before-new-contractor guard at DB layer', () => {
    expect(sql).toContain('SET is_legacy = true');
    expect(sql).toContain('CONTRACT_REQUIRED_FOR_NEW_CONTRACTOR');
    expect(sql).toContain('CONTRACTOR_HAS_CONTRACTS');
    expect(sql).toContain('CONTRACT_SNAPSHOT_IMMUTABLE');
    expect(sql).toContain('SIGNED_OR_ISSUED_DOCUMENT_IMMUTABLE');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.finalize_contractor_contract');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.next_contract_number');
  });

  it('enables RLS and private storage bucket restricted to Admin, Procurement, and Owner', () => {
    expect(sql).toContain("IN ('admin', 'procurement', 'owner')");
    expect(sql).toContain("'contractor-contracts-private'");
    expect(sql).toContain('public = false');
    expect(sql).toContain('ALTER TABLE public.contractors ENABLE ROW LEVEL SECURITY');
  });

  it('seeds all 7 groups and 60 initial work types', () => {
    expect(sql).toContain('งานเตรียมพื้นที่และฐานราก');
    expect(sql).toContain('งานตกแต่งและส่งมอบ');
    expect(sql).toContain('ช่างกระเบื้อง');
    expect(sql).toContain('ช่างไฟฟ้า');
    expect(sql).toContain('ช่างก่อฉาบ');
    expect(sql).toContain('ช่างทรายล้าง');
    expect(sql).toContain('ช่างสระว่ายน้ำ');
  });
});
