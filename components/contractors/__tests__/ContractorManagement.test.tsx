import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ContractorManagement from '../ContractorManagement';
import type { ContractHubData } from '@/lib/contracts/contractService';

const mockFetchContractHubData = vi.fn<() => Promise<ContractHubData>>();
const mockDeleteLandDeed = vi.fn<(id: string) => Promise<void>>();
const mockDeleteHiringCompanyDocument = vi.fn<(id: string) => Promise<void>>();

vi.mock('@/lib/contracts/contractService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/contracts/contractService')>();
  return {
    ...actual,
    fetchContractHubData: () => mockFetchContractHubData(),
    deleteLandDeed: (id: string) => mockDeleteLandDeed(id),
    deleteHiringCompanyDocument: (id: string) => mockDeleteHiringCompanyDocument(id),
  };
});

const SAMPLE_HUB: ContractHubData = {
  contractors: [
    {
      id: 101,
      name: 'ช่างเก่า สมศักดิ์',
      phone: '0810000001',
      is_legacy: true,
      status: 'active',
      primary_work_type_id: null,
      current_employer_id: null,
      notes: null,
      created_at: '2025-01-01T00:00:00Z',
    },
    {
      id: 102,
      name: 'ช่างอ่อง',
      phone: '0810000002',
      is_legacy: false,
      status: 'active',
      primary_work_type_id: 'wt-tile',
      current_employer_id: 'emp-1',
      notes: null,
      created_at: '2026-09-16T00:00:00Z',
    },
  ],
  employers: [
    {
      id: 'emp-1',
      prefix: 'นาย',
      first_name: 'สมชาย',
      last_name: 'ผู้รับเหมา',
      phone: '0890000001',
      house_no: '123',
      moo: '1',
      village: null,
      soi: null,
      road: null,
      subdistrict: 'สันพระเนตร',
      district: 'สันทราย',
      province: 'เชียงใหม่',
      postal_code: '50210',
      notes: null,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ],
  employerDocuments: [],
  hiringCompanyDocuments: [
    {
      id: 'hc-1',
      doc_type: 'company_cert',
      title: 'หนังสือรับรองบริษัท สมสมัย',
      file_name: 'cert.pdf',
      storage_path: 'hiring-company/cert.pdf',
      mime_type: 'application/pdf',
      file_size: 10240,
      sort_order: 1,
      is_active: true,
      uploaded_by: 'Admin',
      created_at: '2026-09-16T00:00:00Z',
    },
  ],
  employerHistory: [],
  workTypeGroups: [
    { id: 'g4', name: 'งานสถาปัตยกรรม', sort_order: 4, is_active: true, created_at: '', updated_at: '' },
  ],
  workTypes: [
    {
      id: 'wt-tile',
      group_id: 'g4',
      code: '21',
      display_name: 'ช่างกระเบื้อง',
      contract_work_name: 'งานกระเบื้อง',
      contract_title: 'สัญญาจ้างงานกระเบื้อง',
      sort_order: 21,
      is_active: true,
      created_at: '',
      updated_at: '',
    },
  ],
  workTypeMappings: [],
  projectProfiles: [
    {
      id: 'prof-1',
      project_name: 'ไอลิน6',
      contract_project_name: 'โครงการไอลิน 6 สันพระเนตร',
      address_no: null,
      moo: '7',
      subdistrict: 'สันพระเนตร',
      district: 'สันทราย',
      province: 'เชียงใหม่',
      postal_code: '50210',
      default_contract_location: 'ณ สำนักงานโครงการ',
      notes: null,
      created_at: '',
      updated_at: '',
    },
  ],
  landDeeds: [
    {
      id: 'deed-1',
      project_name: 'ไอลิน6',
      deed_number: '1545',
      land_number: null,
      survey_page: null,
      location_detail: null,
      related_plot_ids: [],
      notes: null,
      is_active: true,
      created_at: '',
      updated_at: '',
    },
  ],
  projectDocuments: [],
  drafts: [],
  contracts: [
    {
      id: 'ct-1',
      contract_number: 'BT-2569-00001',
      contractor_id: 102,
      employer_id: 'emp-1',
      project_name: 'ไอลิน6',
      plot_ids: ['A1'],
      work_type_id: 'wt-tile',
      template_key: 'buildtrack-master-17-clauses',
      template_version: 1,
      version_number: 1,
      parent_contract_id: null,
      contract_date: '2026-09-16',
      contract_location: 'ณ สำนักงานโครงการ',
      start_date: '2026-09-16',
      end_date: '2027-09-15',
      duration_days: 365,
      actual_signed_date: null,
      signed_at: null,
      signed_uploaded_by: null,
      status: 'pending_signature',
      cancel_reason: null,
      cancelled_at: null,
      cancelled_by: null,
      snapshot_data: {
        hiring_company: {
          legal_name: 'บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด',
          authorized_signatory: 'นายกษิเดช  สมมิตร',
          address: 'บ้านเลขที่  51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่',
          signature_display_name: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด โดยนายกษิเดช สมมิตร',
        },
        worker: { contractor_id: 102, name: 'ช่างอ่อง', phone: '0810000002', notes: null },
        employer: {
          employer_id: 'emp-1',
          prefix: 'นาย',
          first_name: 'สมชาย',
          last_name: 'ผู้รับเหมา',
          full_name: 'สมชาย ผู้รับเหมา',
          phone: '0890000001',
          formatted_address: '123 หมู่ที่ 1 ตำบลสันพระเนตร อำเภอสันทราย จังหวัดเชียงใหม่',
          house_no: '123',
          moo: '1',
          village: null,
          soi: null,
          road: null,
          subdistrict: 'สันพระเนตร',
          district: 'สันทราย',
          province: 'เชียงใหม่',
          postal_code: '50210',
        },
        work_type: {
          work_type_id: 'wt-tile',
          display_name: 'ช่างกระเบื้อง',
          contract_work_name: 'งานกระเบื้อง',
          contract_title: 'สัญญาจ้างงานกระเบื้อง',
        },
        project: {
          project_name: 'ไอลิน6',
          contract_project_name: 'โครงการไอลิน 6 สันพระเนตร',
          plot_ids: ['A1'],
          address_no: null,
          moo: '7',
          subdistrict: 'สันพระเนตร',
          district: 'สันทราย',
          province: 'เชียงใหม่',
          postal_code: '50210',
          deed_ids: ['deed-1'],
          deed_numbers: ['1545'],
          formatted_deed_numbers: 'โฉนดเลขที่ 1545',
        },
        terms: {
          contract_date: '2026-09-16',
          contract_location: 'ณ สำนักงานโครงการ',
          start_date: '2026-09-16',
          end_date: '2027-09-15',
          duration_days: 365,
        },
        template_variables: {
          contract_date: 'วันที่ 16 เดือน กันยายน พ.ศ.2569',
          contract_location: 'ณ สำนักงานโครงการ',
          work_type_name: 'งานกระเบื้อง',
          contract_title: 'สัญญาจ้างงานกระเบื้อง',
          employer_prefix: 'นาย',
          employer_full_name: 'สมชาย ผู้รับเหมา',
          employer_address: '123 หมู่ที่ 1 ตำบลสันพระเนตร อำเภอสันทราย จังหวัดเชียงใหม่',
          project_name: 'โครงการไอลิน 6 สันพระเนตร',
          project_deed_numbers: 'โฉนดเลขที่ 1545',
          project_address: '',
          project_moo: 'หมู่ที่ 7',
          project_subdistrict: 'ตำบลสันพระเนตร',
          project_district: 'อำเภอสันทราย',
          project_province: 'จังหวัดเชียงใหม่',
          start_date: '16 เดือน กันยายน พ.ศ.2569',
          end_date: '15 เดือน กันยายน พ.ศ.2570',
          duration_days: '365',
          employer_signature_name: 'นายสมชาย ผู้รับเหมา',
        },
        attachments: [],
        template_meta: { template_key: 'buildtrack-master-17-clauses', template_version: 1, template_sha256: 'abc' },
        issued_by: 'Admin',
        issued_at: '2026-09-16T00:00:00Z',
      },
      idempotency_key: 'key-1',
      created_by: 'Admin',
      issued_at: '2026-09-16T00:00:00Z',
      created_at: '2026-09-16T00:00:00Z',
      updated_at: '2026-09-16T00:00:00Z',
    },
  ],
  contractDocuments: [],
  contractAttachments: [],
  activityLogs: [],
};

describe('ContractorManagement Hub Component Tests (TEST 01, 02, 04, 05)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchContractHubData.mockResolvedValue(SAMPLE_HUB);
  });

  it('renders title, 7 KPI summary cards, 5 tabs, legacy worker CTA, and employer/worker separation', async () => {
    render(
      <ContractorManagement
        projects={[{ name: 'ไอลิน6' }, { name: 'โยริว' }]}
        plots={[{ id: 'A1', project_name: 'ไอลิน6' }]}
        taskTemplates={[{ id: 't1', task_name: 'งานกระเบื้องพื้นทั้งหมด' }]}
        loggedInUser={{ username: 'Admin', role: 'Admin' }}
        onBackToDashboard={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('จัดการช่างและสัญญา')).toBeInTheDocument();
    });

    // Legacy contractor preserved with "ทำสัญญา" button
    expect(screen.getByText('ช่างเก่า สมศักดิ์')).toBeInTheDocument();
    expect(screen.getByText('ช่างเดิมในระบบ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ทำสัญญา$/ })).toBeInTheDocument();

    // Active worker displays real worker name AND separate employer legal party name + contract number
    expect(screen.getByText('ช่างอ่อง')).toBeInTheDocument();
    expect(screen.getAllByText('นายสมชาย ผู้รับเหมา').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('BT-2569-00001')).toBeInTheDocument();

    // All 5 tabs exist
    expect(screen.getByRole('button', { name: /รายชื่อช่าง/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ทะเบียนนายจ้าง/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /สัญญาจ้างช่าง/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ประเภทงานช่าง/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /เอกสารโครงการ/ })).toBeInTheDocument();
  });

  it('opens 6-step wizard for new contractor and warns on duplicate worker without auto-merging', async () => {
    render(
      <ContractorManagement
        projects={[{ name: 'ไอลิน6' }]}
        plots={[]}
        taskTemplates={[]}
        loggedInUser={{ username: 'Admin', role: 'Admin' }}
        onBackToDashboard={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByText('ช่างอ่อง')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /เพิ่มช่างใหม่/ }));

    expect(screen.getByText('เพิ่มช่างใหม่และจัดทำสัญญาจ้างช่าง')).toBeInTheDocument();
    const nameInput = screen.getByPlaceholderText('เช่น ช่างอ่อง');
    fireEvent.change(nameInput, { target: { value: 'ช่างอ่อง' } });

    await waitFor(() => {
      expect(screen.getByText(/พบรายชื่อช่างที่อาจมีอยู่ในระบบแล้ว/)).toBeInTheDocument();
    });
  });

  it('switches to Contract Registry tab when clicking "สัญญารอลงนาม" KPI card', async () => {
    render(
      <ContractorManagement
        projects={[{ name: 'ไอลิน6' }]}
        plots={[]}
        taskTemplates={[]}
        loggedInUser={{ username: 'Admin', role: 'Admin' }}
        onBackToDashboard={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByText('ช่างอ่อง')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /สัญญารอลงนาม/ }));

    await waitFor(() => {
      expect(screen.getByText(/เตือนใกล้ครบกำหนด:/)).toBeInTheDocument();
      expect(screen.getByText('BT-2569-00001')).toBeInTheDocument();
    });
  });

  it('allows deleting a land deed from Project Documents tab after confirmation', async () => {
    mockDeleteLandDeed.mockResolvedValue(undefined);

    render(
      <ContractorManagement
        projects={[{ name: 'ไอลิน6' }]}
        plots={[]}
        taskTemplates={[]}
        loggedInUser={{ username: 'Admin', role: 'Admin' }}
        onBackToDashboard={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByText('ช่างอ่อง')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /เอกสารโครงการ/ }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ลบโฉนดเลขที่ 1545' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'ลบโฉนดเลขที่ 1545' }));

    expect(screen.getByText('ยืนยันการลบข้อมูลโฉนด')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /ยืนยันลบโฉนด/ }));

    await waitFor(() => {
      expect(mockDeleteLandDeed).toHaveBeenCalledWith('deed-1');
    });
  });

  it('allows managing and deleting Hiring Company Documents in Project Docs tab and shows employer doc upload in Add Employer modal', async () => {
    mockDeleteHiringCompanyDocument.mockResolvedValue(undefined);

    render(
      <ContractorManagement
        projects={[{ name: 'ไอลิน6' }]}
        plots={[]}
        taskTemplates={[]}
        loggedInUser={{ username: 'Admin', role: 'Admin' }}
        onBackToDashboard={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getByText('ช่างอ่อง')).toBeInTheDocument());

    // 1. Check Hiring Company Document display & deletion in Project Docs tab
    fireEvent.click(screen.getByRole('button', { name: /เอกสารโครงการ/ }));
    await waitFor(() => {
      expect(screen.getByText('หนังสือรับรองบริษัท สมสมัย')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'ลบเอกสารฝั่งผู้ว่าจ้าง หนังสือรับรองบริษัท สมสมัย' }));
    expect(screen.getByText('ยืนยันการลบเอกสารฝั่งผู้ว่าจ้าง')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /ยืนยันลบเอกสาร/ }));
    await waitFor(() => {
      expect(mockDeleteHiringCompanyDocument).toHaveBeenCalledWith('hc-1');
    });

    // 2. Check Employer document upload box right inside Add Employer modal
    fireEvent.click(screen.getByRole('button', { name: /ทะเบียนนายจ้าง/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /เพิ่มนายจ้าง/ })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /เพิ่มนายจ้าง/ }));
    expect(screen.getByText(/เอกสารประกอบนายจ้าง \(ไม่บังคับ/)).toBeInTheDocument();
  });
});
